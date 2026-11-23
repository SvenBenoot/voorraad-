# ---- Dante en AES67
# Zonder Audinate-software: we luisteren mee op het netwerk.
#  - Dante-toestellen vinden via mDNS (_netaudio-*), met kanalen en samplerate uit de advertenties.
#  - PTP-klok volgen (Dante: PTPv1, AES67: PTPv2): wie is leader, hoe vaak komt de sync?
#  - IGMP-querier zoeken (nodig voor multicast op een switch met IGMP snooping).
#  - AES67-streams vinden via SAP-aankondigingen.
#  - Een gezondheidscheck die dat allemaal samenvat, plus de link (1 Gbit/s, EEE uit).
import ipaddress
import re
import select
import socket
import struct
import threading
import time

from ..config import MOCK
from ..util import log
from . import mock

DANTE_TYPES = ["_netaudio-arc._udp.local.", "_netaudio-cmc._udp.local.", "_netaudio-dbc._udp.local.",
               "_netaudio-chan._udp.local."]
PTP_GROUPS = ["224.0.1.129", "224.0.1.130", "224.0.1.131", "224.0.1.132"]
SAP_GROUP = "239.255.255.255"

V1_CONTROL = {0: "Sync", 1: "Delay_Req", 2: "Follow_Up", 3: "Delay_Resp", 4: "Management"}
V2_TYPE = {0: "Sync", 1: "Delay_Req", 2: "Pdelay_Req", 3: "Pdelay_Resp", 8: "Follow_Up", 9: "Delay_Resp",
           0xB: "Announce", 0xC: "Signaling", 0xD: "Management"}


def _mreq(group, ifindex):
    return struct.pack("4s4si", socket.inet_aton(group), b"\0" * 4, ifindex)


class Dante:
    def __init__(self):
        self.devices = {}      # naam -> info
        self.channels = {}     # apparaat -> {kanaalnaam: txt}
        self.clocks = {}       # (ip, versie, domein) -> info
        self.igmp = {"querier": None, "last_query": None, "interval": None, "version": None}
        self.streams = {}      # sap-hash -> info
        self.lock = threading.Lock()
        self.zc = None
        self.ifname = None
        self.started = False
        self.errors = {}

    # ---- opstarten

    def start(self, ifname_fn):
        if self.started or MOCK:
            return
        self.started = True
        self.ifname_fn = ifname_fn
        threading.Thread(target=self._mdns, daemon=True, name="dante-mdns").start()
        threading.Thread(target=self._listen_loop, args=("ptp",), daemon=True, name="dante-ptp").start()
        threading.Thread(target=self._listen_loop, args=("igmp",), daemon=True, name="dante-igmp").start()
        threading.Thread(target=self._listen_loop, args=("sap",), daemon=True, name="dante-sap").start()

    # ---- mDNS

    def _mdns(self):
        try:
            from zeroconf import ServiceBrowser, Zeroconf
        except ImportError:
            self.errors["mdns"] = "python-zeroconf ontbreekt"
            return
        import queue
        todo = queue.Queue()

        def handler(zeroconf, service_type, name, state_change):
            todo.put((service_type, name, state_change.name))

        while True:
            try:
                self.zc = Zeroconf()
                ServiceBrowser(self.zc, DANTE_TYPES, handlers=[handler])
                break
            except OSError as e:
                self.errors["mdns"] = str(e)
                time.sleep(10)
        while True:
            stype, name, state = todo.get()
            try:
                self._resolve(stype, name, state)
            except Exception as e:  # een rare advertentie mag de rest niet stoppen
                self.errors["mdns"] = str(e)

    def _resolve(self, stype, name, state):
        short = stype.split(".")[0].replace("_netaudio-", "")
        inst = name[: -len(stype) - 1] if name.endswith(stype) else name.split(".")[0]
        if state == "Removed":
            return
        info = self.zc.get_service_info(stype, name, timeout=3000)
        if not info:
            return
        txt = {k.decode(errors="replace"): (v.decode(errors="replace") if v is not None else "")
               for k, v in (info.properties or {}).items()}
        addrs = info.parsed_addresses() if hasattr(info, "parsed_addresses") else []
        ip = next((a for a in addrs if ":" not in a), addrs[0] if addrs else None)
        with self.lock:
            if short == "chan":
                ch, _, dev = inst.partition("@")
                self.channels.setdefault(dev, {})[ch] = txt
                d = self.devices.setdefault(dev, {"name": dev, "services": [], "txt": {}})
                d["last_seen"] = time.time()
                if txt.get("rate"):
                    d["rate"] = f"{int(txt['rate']) // 1000} kHz" if txt["rate"].isdigit() else txt["rate"]
                if txt.get("latency_ns", "").isdigit():
                    d["latency"] = f"{int(txt['latency_ns']) / 1e6:g} ms"
                d.setdefault("ip", ip)
                return
            d = self.devices.setdefault(inst, {"name": inst, "services": [], "txt": {}})
            if short not in d["services"]:
                d["services"].append(short)
            d["txt"].update(txt)
            d["ip"] = ip or d.get("ip")
            d["port_" + short] = info.port
            d["last_seen"] = time.time()
            d["manufacturer"] = txt.get("mf") or d.get("manufacturer")
            d["model"] = txt.get("model") or d.get("model")
            if txt.get("rate", "").isdigit():
                d["rate"] = f"{int(txt['rate']) // 1000} kHz"
            if txt.get("latency_ns", "").isdigit():
                d["latency"] = f"{int(txt['latency_ns']) / 1e6:g} ms"
            new = not d.get("logged")
            d["logged"] = True
        if new:
            log.add("dante", f"Toestel gevonden: {inst} ({ip})", tone="blue")

    # ---- PTP, IGMP en SAP

    def _ifindex(self):
        name = self.ifname_fn() if self.ifname_fn else None
        if not name:
            raise OSError("geen LAN-poort")
        return name, socket.if_nametoindex(name)

    def _listen_loop(self, what):
        while True:
            socks = []
            try:
                name, idx = self._ifindex()
                if what == "ptp":
                    for port in (319, 320):
                        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
                        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                        s.bind(("", port))
                        for g in PTP_GROUPS:
                            s.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, _mreq(g, idx))
                        socks.append(s)
                elif what == "sap":
                    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
                    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                    s.bind(("", 9875))
                    s.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, _mreq(SAP_GROUP, idx))
                    socks.append(s)
                else:
                    s = socket.socket(socket.AF_INET, socket.SOCK_RAW, socket.IPPROTO_IGMP)
                    s.setsockopt(socket.SOL_SOCKET, socket.SO_BINDTODEVICE, name.encode())
                    socks.append(s)
                self.errors.pop(what, None)
                handle = getattr(self, "_on_" + what)
                # Om de minuut opnieuw aanmelden: kabel uit en in, nieuw IP-adres...
                end = time.monotonic() + 60
                while time.monotonic() < end:
                    ready, _, _ = select.select(socks, [], [], 1.0)
                    for s in ready:
                        data, addr = s.recvfrom(4096)
                        handle(data, addr[0])
            except OSError as e:
                self.errors[what] = str(e)
                time.sleep(5)
            finally:
                for s in socks:
                    s.close()

    def _on_ptp(self, b, ip):
        if len(b) < 34:
            return
        ver = b[1] & 0x0F
        now = time.time()
        if ver == 1:
            if len(b) < 36:
                return
            msg = V1_CONTROL.get(b[32], f"type {b[32]}")
            domain = b[4:20].split(b"\0")[0].decode(errors="replace") or "?"
            clock = ":".join(f"{x:02x}" for x in b[22:28])
        elif ver == 2:
            msg = V2_TYPE.get(b[0] & 0x0F, f"type {b[0] & 0x0F}")
            domain = str(b[4])
            clock = ":".join(f"{x:02x}" for x in b[20:28])
        else:
            return
        key = (ip, ver, domain)
        with self.lock:
            c = self.clocks.setdefault(key, {"ip": ip, "version": ver, "domain": domain, "clock_id": clock,
                                             "messages": 0, "sync": False, "role": "follower", "interval": None,
                                             "first_seen": now})
            c["messages"] += 1
            c["last_seen"] = now
            if msg in ("Sync", "Follow_Up", "Announce"):
                c["role"] = "leader"
                if msg == "Sync":
                    if c.get("last_sync"):
                        dt = now - c["last_sync"]
                        if 0 < dt < 10:
                            c["interval"] = round(dt if not c["interval"] else c["interval"] * 0.8 + dt * 0.2, 3)
                    c["last_sync"] = now
                    c["sync"] = True
            if msg == "Announce" and ver == 2 and len(b) >= 61:
                c["priority1"], c["clock_class"], c["priority2"] = b[47], b[48], b[52]
                c["grandmaster"] = ":".join(f"{x:02x}" for x in b[53:61])

    def _on_igmp(self, b, ip):
        ihl = (b[0] & 0x0F) * 4
        if len(b) < ihl + 8 or b[ihl] != 0x11:
            return
        now = time.time()
        igmp_len = len(b) - ihl
        version = 3 if igmp_len >= 12 else (2 if b[ihl + 1] else 1)
        with self.lock:
            q = self.igmp
            if q["last_query"] and q["querier"] == ip and b[ihl + 4:ihl + 8] == b"\0\0\0\0":
                dt = now - q["last_query"]
                if dt > 5:
                    q["interval"] = round(dt)
            if b[ihl + 4:ihl + 8] == b"\0\0\0\0" or not q["querier"]:
                new = q["querier"] != ip
                q.update(querier=ip, last_query=now, version=version)
                if new:
                    log.add("dante", f"IGMP-querier gevonden: {ip} (IGMPv{version})", tone="blue")

    def _on_sap(self, b, ip):
        if len(b) < 8:
            return
        flags, authlen = b[0], b[1]
        delete = bool(flags & 0x04)
        ipv6 = bool(flags & 0x10)
        msgid = struct.unpack("!H", b[2:4])[0]
        off = 4 + (16 if ipv6 else 4) + authlen * 4
        body = b[off:]
        if body.startswith(b"application/sdp\0"):
            body = body[16:]
        sdp = body.decode(errors="replace")
        key = f"{ip}-{msgid}"
        with self.lock:
            if delete:
                self.streams.pop(key, None)
                return
            s = {"origin": ip, "last_seen": time.time(), "name": None, "multicast": None, "port": None, "format": None}
            for line in sdp.splitlines():
                if line.startswith("s="):
                    s["name"] = line[2:].strip()
                elif line.startswith("c="):
                    m = re.search(r"IN IP4 ([\d.]+)", line)
                    s["multicast"] = m.group(1) if m else None
                elif line.startswith("m="):
                    parts = line[2:].split()
                    s["port"] = int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else None
                elif line.startswith("a=rtpmap:"):
                    s["format"] = line.split(" ", 1)[1].strip() if " " in line else None
            self.streams[key] = s

    # ---- overzicht

    def snapshot(self):
        if MOCK:
            return {"devices": mock.dante_devices(), "clocks": mock.ptp(), "igmp": mock.igmp(), "streams": mock.sap(),
                    "errors": {}}
        now = time.time()
        with self.lock:
            devs = []
            for name, d in self.devices.items():
                if now - d.get("last_seen", 0) > 600:
                    continue
                item = {k: v for k, v in d.items() if k != "logged"}
                item["tx"] = len(self.channels.get(name, {})) or None
                item["channel_names"] = sorted(self.channels.get(name, {}).keys())
                devs.append(item)
            clocks = [dict(c) for c in self.clocks.values() if now - c["last_seen"] < 30]
            streams = [dict(s) for s in self.streams.values() if now - s["last_seen"] < 900]
            return {"devices": sorted(devs, key=lambda d: d["name"].lower()), "clocks": clocks,
                    "igmp": dict(self.igmp), "streams": streams, "errors": dict(self.errors)}

    def health(self, snap, lan):
        """Controlelijst. lan: info van de LAN-poort (snelheid, EEE, adressen)."""
        checks = []

        def add(id_, title, status, text):
            checks.append({"id": id_, "title": title, "status": status, "text": text})

        if not lan or not lan.get("carrier"):
            add("link", "Netwerkkabel", "bad", "Geen link op de LAN-poort. Steek de kabel in een Dante-switchpoort.")
        else:
            sp = lan.get("speed")
            if sp and sp >= 1000:
                add("link", "Linksnelheid", "ok", f"{sp // 1000 if sp >= 1000 else sp} Gbit/s, {lan.get('duplex') or ''} duplex")
            elif sp:
                add("link", "Linksnelheid", "warn", f"Slechts {sp} Mbit/s. Dante werkt best op gigabit (verplicht bij secundair/AES67 en veel kanalen).")
            eee = lan.get("eee")
            if eee is True:
                add("eee", "Energy Efficient Ethernet", "warn", "EEE staat aan op de testpc. Zet EEE (802.3az) uit op de switchpoorten voor Dante.")
            elif eee is False:
                add("eee", "Energy Efficient Ethernet", "ok", "Uit op de testpc. Controleer ook de switch.")
        devs = snap["devices"]
        add("devices", "Dante-toestellen", "ok" if devs else "warn",
            f"{len(devs)} gevonden via mDNS." if devs else "Geen toestellen gevonden. Zelfde VLAN? Staat mDNS/multicast toe?")
        leaders_v1 = [c for c in snap["clocks"] if c["version"] == 1 and c["role"] == "leader"]
        leaders_v2 = [c for c in snap["clocks"] if c["version"] == 2 and c["role"] == "leader"]
        if leaders_v1:
            domains = {}
            for c in leaders_v1:
                domains.setdefault(c["domain"], []).append(c["ip"])
            many = {d: ips for d, ips in domains.items() if len(ips) > 1}
            if many:
                add("ptp", "PTP-klok (Dante)", "warn", "Meer dan één leader in hetzelfde domein: " +
                    "; ".join(f"{d}: {', '.join(ips)}" for d, ips in many.items()))
            else:
                c = leaders_v1[0]
                iv = f", sync elke {c['interval'] * 1000:.0f} ms" if c.get("interval") else ""
                add("ptp", "PTP-klok (Dante)", "ok", f"Leader {c['ip']}{iv}.")
        elif devs:
            add("ptp", "PTP-klok (Dante)", "warn", "Geen PTPv1-sync gezien. Wacht enkele seconden of controleer multicast 224.0.1.129.")
        else:
            add("ptp", "PTP-klok (Dante)", "info", "Nog geen klokverkeer gezien.")
        if leaders_v2:
            gm = leaders_v2[0]
            add("ptp2", "PTPv2-klok (AES67)", "ok", f"Leader {gm['ip']} (domein {gm['domain']}).")
        q = snap["igmp"]
        if q.get("querier") and q.get("last_query") and time.time() - q["last_query"] < 400:
            add("igmp", "IGMP-querier", "ok", f"{q['querier']} (IGMPv{q.get('version') or '?'})" +
                (f", query elke {q['interval']} s" if q.get("interval") else "") + ".")
        else:
            add("igmp", "IGMP-querier", "info", "Nog geen IGMP-query gezien (queries komen meestal elke 60-125 s). "
                "Zonder querier kan multicast wegvallen als IGMP snooping aan staat.")
        if lan and lan.get("ipv4") and devs:
            mine = ipaddress.ip_interface(f"{lan['ipv4'][0]['address']}/{lan['ipv4'][0]['prefix']}").network
            other = [d["name"] for d in devs if d.get("ip") and ":" not in d["ip"]
                     and ipaddress.ip_address(d["ip"]) not in mine]
            if other:
                add("subnet", "IP-adressen", "warn", f"{len(other)} toestel(len) in een ander subnet dan de testpc "
                    f"({mine}): {', '.join(other[:5])}{'…' if len(other) > 5 else ''}. Link-local (169.254) en DHCP door elkaar?")
            else:
                add("subnet", "IP-adressen", "ok", f"Alle toestellen in {mine}.")
        names = [d["name"].lower() for d in devs]
        dup = sorted({n for n in names if names.count(n) > 1})
        if dup:
            add("names", "Toestelnamen", "bad", "Dubbele namen: " + ", ".join(dup))
        return checks


dante = Dante()

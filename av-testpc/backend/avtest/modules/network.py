# ---- Netwerk: poorten, IP-instellingen, LLDP, ping, scan, DHCP en snelheid
import asyncio
import ipaddress
import json
import os
import random
import re
import socket
import struct
import time
from pathlib import Path

from ..config import MOCK, settings
from ..util import log, read, run, which
from . import mock

NM_LAN = "avtest-lan"
NM_HOTSPOT = "avtest-hotspot"


def _kind(name):
    if Path(f"/sys/class/net/{name}/wireless").exists() or Path(f"/sys/class/net/{name}/phy80211").exists():
        return "wifi"
    if Path(f"/sys/class/net/{name}/device").exists():
        return "ethernet"
    return "virtual"


def _int(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


async def _eee(name):
    rc, out, _ = await run("ethtool", "--show-eee", name, timeout=3)
    if rc != 0:
        return None
    m = re.search(r"EEE status:\s*(.+)", out)
    if not m:
        return None
    s = m.group(1).lower()
    return "enabled" in s and "disabled" not in s


async def _nm_device(name):
    rc, out, _ = await run("nmcli", "-t", "-f", "GENERAL.CONNECTION,IP4.GATEWAY,IP4.DNS", "device", "show", name, timeout=3)
    info = {"connection": None, "gateway": None, "dns": []}
    for line in out.splitlines():
        k, _, v = line.partition(":")
        if k == "GENERAL.CONNECTION":
            info["connection"] = v or None
        elif k == "IP4.GATEWAY":
            info["gateway"] = v or None
        elif k.startswith("IP4.DNS") and v:
            info["dns"].append(v)
    if info["connection"]:
        rc, out, _ = await run("nmcli", "-t", "-f", "ipv4.method,802-11-wireless.mode", "connection", "show",
                               info["connection"], timeout=3)
        for line in out.splitlines():
            k, _, v = line.partition(":")
            if k == "ipv4.method":
                info["method"] = {"auto": "dhcp", "manual": "static", "link-local": "link-local", "shared": "hotspot"}.get(v, v)
    return info


async def interfaces():
    if MOCK:
        return mock.interfaces()
    rc, out, _ = await run("ip", "-j", "addr")
    addrs = json.loads(out) if rc == 0 and out else []
    rc, rout, _ = await run("ip", "-j", "route")
    routes = json.loads(rout) if rc == 0 and rout else []
    result = []
    for a in addrs:
        name = a["ifname"]
        if name == "lo" or _kind(name) == "virtual":
            continue
        base = f"/sys/class/net/{name}"
        kind = _kind(name)
        carrier = read(f"{base}/carrier") == "1"
        speed = _int(read(f"{base}/speed")) if carrier else None
        item = {"name": name, "kind": kind, "label": "LAN" if kind == "ethernet" else "Wifi", "mac": a.get("address"),
                "state": a.get("operstate", "").lower(), "carrier": carrier,
                "speed": speed if speed and speed > 0 else None,
                "duplex": (read(f"{base}/duplex") or None) if carrier else None, "mtu": a.get("mtu"),
                "driver": os.path.basename(os.path.realpath(f"{base}/device/driver")) if kind != "virtual" else None,
                "ipv4": [{"address": i["local"], "prefix": i["prefixlen"]} for i in a.get("addr_info", []) if i["family"] == "inet"],
                "ipv6": [{"address": i["local"], "prefix": i["prefixlen"]} for i in a.get("addr_info", []) if i["family"] == "inet6"],
                "stats": {k: _int(read(f"{base}/statistics/{k}")) for k in
                          ("rx_bytes", "tx_bytes", "rx_errors", "tx_errors", "rx_dropped")}}
        gw = [r.get("gateway") for r in routes if r.get("dst") == "default" and r.get("dev") == name]
        item["gateway"] = gw[0] if gw else None
        nm = await _nm_device(name)
        item["method"] = nm.get("method") or ("dhcp" if item["ipv4"] else None)
        item["dns"] = nm["dns"]
        item["connection"] = nm["connection"]
        if kind == "ethernet":
            item["eee"] = await _eee(name)
        if item["method"] == "hotspot":
            item["label"] = "Wifi-hotspot"
            item["hotspot"] = {"ssid": settings.get("hotspot", {}).get("ssid")}
        result.append(item)
    return result


def lan_name(ifs):
    want = settings.get("lan_interface", "auto")
    eth = [i["name"] for i in ifs if i["kind"] == "ethernet"]
    if want != "auto" and want in eth:
        return want
    return eth[0] if eth else None


async def lldp():
    if MOCK:
        return mock.lldp()
    rc, out, _ = await run("lldpcli", "-f", "json0", "show", "neighbors", "details", timeout=5)
    if rc != 0 or not out:
        return []
    try:
        data = json.loads(out)
    except ValueError:
        return []
    res = []
    for iface in data.get("lldp", [{}])[0].get("interface", []):
        def val(x):
            if isinstance(x, list):
                x = x[0] if x else {}
            return x.get("value") if isinstance(x, dict) else x
        ch = (iface.get("chassis") or [{}])[0]
        port = (iface.get("port") or [{}])[0]
        vlan = (iface.get("vlan") or [{}])
        vlan = vlan[0] if vlan else {}
        caps = [c.get("type") for c in ch.get("capability", []) if c.get("enabled")]
        res.append({"interface": iface.get("name"), "via": iface.get("via"), "system": val(ch.get("name")),
                    "description": val(ch.get("descr")), "mgmt_ip": val(ch.get("mgmt-ip")),
                    "port_id": val(port.get("id")), "port_desc": val(port.get("descr")),
                    "vlan": _int(vlan.get("vlan-id")), "vlan_name": vlan.get("value"),
                    "capabilities": caps, "ttl": _int(val(port.get("ttl")))})
    return res


# ---- IP-instellingen

async def set_ip(iface, method, address=None, prefix=24, gateway=None, dns=None):
    """method: dhcp, static of link-local. De hotspot blijft altijd aan, zodat je de verbinding niet kwijtraakt."""
    if method == "static":
        ipaddress.ip_interface(f"{address}/{prefix}")
        if gateway:
            ipaddress.ip_address(gateway)
        for d in dns or []:
            ipaddress.ip_address(d)
    if MOCK:
        log.add("netwerk", f"IP-instelling {iface}: {method} {address or ''}")
        return True, "Voorbeeldmodus: niets gewijzigd"
    base = ["nmcli", "connection"]
    rc, out, _ = await run(*base, "show", NM_LAN)
    if rc != 0:
        await run(*base, "add", "type", "ethernet", "ifname", iface, "con-name", NM_LAN, "autoconnect", "yes")
    args = ["connection.interface-name", iface]
    if method == "dhcp":
        args += ["ipv4.method", "auto", "ipv4.addresses", "", "ipv4.gateway", "", "ipv4.dns", ""]
    elif method == "link-local":
        args += ["ipv4.method", "link-local", "ipv4.addresses", "", "ipv4.gateway", "", "ipv4.dns", ""]
    else:
        args += ["ipv4.method", "manual", "ipv4.addresses", f"{address}/{prefix}", "ipv4.gateway", gateway or "",
                 "ipv4.dns", " ".join(dns or [])]
    rc, _, err = await run(*base, "modify", NM_LAN, *args)
    if rc != 0:
        return False, err.strip()
    rc, _, err = await run(*base, "up", NM_LAN, timeout=40)
    msg = {"dhcp": "DHCP", "link-local": "link-local (169.254.x.x)", "static": f"vast {address}/{prefix}"}[method]
    log.add("netwerk", f"IP-instelling {iface}: {msg}", tone="blue")
    if rc != 0 and method == "dhcp":
        return True, "DHCP gevraagd; nog geen adres ontvangen (geen DHCP-server?)"
    return rc == 0, err.strip() if rc else "Ingesteld"


async def set_hotspot(enabled, ssid, password):
    if len(password) < 8:
        return False, "Wachtwoord moet minstens 8 tekens hebben"
    settings.update(hotspot={"enabled": enabled, "ssid": ssid, "password": password})
    if MOCK:
        return True, "Voorbeeldmodus: niets gewijzigd"
    rc, _, err = await run("nmcli", "connection", "modify", NM_HOTSPOT, "802-11-wireless.ssid", ssid,
                           "wifi-sec.psk", password, "connection.autoconnect", "yes" if enabled else "no")
    if rc != 0:
        return False, err.strip()
    rc, _, err = await run("nmcli", "connection", "up" if enabled else "down", NM_HOTSPOT, timeout=30)
    log.add("netwerk", f"Hotspot {'aan' if enabled else 'uit'}: {ssid}")
    return rc == 0, err.strip() if rc else "Ingesteld"


# ---- tools

async def ping(host, count=5):
    count = max(1, min(int(count), 50))
    if MOCK:
        times = [round(random.uniform(0.3, 1.8), 2) for _ in range(count)]
        lines = [f"64 bytes from {host}: icmp_seq={i + 1} ttl=64 time={t} ms" for i, t in enumerate(times)]
        res = {"host": host, "sent": count, "received": count, "loss": 0, "min": min(times), "avg": round(sum(times) / count, 2),
               "max": max(times), "lines": lines, "ok": True}
    else:
        rc, out, err = await run("ping", "-n", "-c", str(count), "-i", "0.3", "-W", "2", host, timeout=count + 10)
        m = re.search(r"(\d+) packets transmitted, (\d+) received", out)
        rtt = re.search(r"= ([\d.]+)/([\d.]+)/([\d.]+)", out)
        sent, recv = (int(m.group(1)), int(m.group(2))) if m else (count, 0)
        res = {"host": host, "sent": sent, "received": recv, "loss": round(100 * (sent - recv) / sent) if sent else 100,
               "min": float(rtt.group(1)) if rtt else None, "avg": float(rtt.group(2)) if rtt else None,
               "max": float(rtt.group(3)) if rtt else None, "lines": (out or err).strip().splitlines()[-count - 5:], "ok": recv > 0}
    log.add("netwerk", f"Ping {host}: {res['received']}/{res['sent']}" + (f", gem. {res['avg']} ms" if res["avg"] else ""),
            data=res, tone="green" if res["loss"] == 0 else "orange" if res["received"] else "red")
    return res


async def traceroute(host):
    if MOCK:
        lines = [" 1  192.168.10.1  0.512 ms", " 2  10.0.0.1  2.104 ms", f" 3  {host}  3.900 ms"]
        return {"host": host, "lines": lines, "ok": True}
    tool = "traceroute" if which("traceroute") else "tracepath"
    args = [tool, "-n", "-w", "1", "-q", "1", "-m", "20", host] if tool == "traceroute" else [tool, "-n", host]
    rc, out, err = await run(*args, timeout=45)
    log.add("netwerk", f"Traceroute {host}")
    return {"host": host, "lines": (out or err).strip().splitlines(), "ok": rc == 0}


async def dns(name):
    t = time.monotonic()
    try:
        infos = await asyncio.wait_for(asyncio.get_running_loop().getaddrinfo(name, None), 6)
        addrs = sorted({i[4][0] for i in infos})
        res = {"name": name, "addresses": addrs, "ms": round((time.monotonic() - t) * 1000, 1), "ok": True}
    except (OSError, asyncio.TimeoutError) as e:
        res = {"name": name, "addresses": [], "error": "Niet gevonden" if isinstance(e, OSError) else "Geen antwoord",
               "ok": False}
    try:
        rev = (await asyncio.wait_for(asyncio.to_thread(socket.gethostbyaddr, name), 4))[0] if _is_ip(name) else None
        res["reverse"] = rev
    except (OSError, asyncio.TimeoutError):
        pass
    log.add("netwerk", f"DNS {name}: {', '.join(res['addresses']) or res.get('error')}", tone="green" if res["ok"] else "red")
    return res


def _is_ip(s):
    try:
        ipaddress.ip_address(s)
        return True
    except ValueError:
        return False


COMMON_PORTS = {
    22: "SSH", 23: "Telnet", 80: "HTTP", 443: "HTTPS", 161: "SNMP", 554: "RTSP", 1515: "Samsung MDC",
    1688: "Q-SYS", 1702: "Q-SYS QRC", 1710: "Q-SYS", 4352: "PJLink", 5000: "Biamp / diverse",
    9090: "AMX", 41794: "Crestron CIP", 41795: "Crestron CTP", 2001: "diverse besturing",
    8080: "HTTP alt.", 10500: "Kramer", 5004: "RTP / AES67", 8700: "Dante",
}


async def port_check(host, ports):
    async def one(p):
        t = time.monotonic()
        try:
            if MOCK:
                await asyncio.sleep(0.05)
                if p not in (80, 443, 22, 23, 41794, 4352):
                    raise ConnectionRefusedError
            else:
                _, w = await asyncio.wait_for(asyncio.open_connection(host, p), 3)
                w.close()
            return {"port": p, "open": True, "ms": round((time.monotonic() - t) * 1000, 1), "service": COMMON_PORTS.get(p)}
        except asyncio.TimeoutError:
            return {"port": p, "open": False, "state": "geen antwoord", "service": COMMON_PORTS.get(p)}
        except OSError:
            return {"port": p, "open": False, "state": "geweigerd", "service": COMMON_PORTS.get(p)}
    ports = [int(p) for p in ports if 0 < int(p) < 65536][:64]
    res = await asyncio.gather(*(one(p) for p in ports))
    log.add("netwerk", f"Poorten {host}: open {', '.join(str(r['port']) for r in res if r['open']) or 'geen'}", data=res)
    return {"host": host, "results": res}


# ---- netwerkscan

_oui = None


def oui_lookup(mac):
    global _oui
    if _oui is None:
        _oui = {}
        for path in ("/usr/share/arp-scan/ieee-oui.txt", "/usr/share/ieee-data/oui.txt"):
            try:
                with open(path, errors="replace") as f:
                    for line in f:
                        m = re.match(r"([0-9A-F]{6})\s+(?:\(base 16\)\s+)?(.+)", line.strip())
                        if m:
                            _oui[m.group(1)] = m.group(2).strip()
                if _oui:
                    break
            except OSError:
                continue
    return _oui.get(mac.replace(":", "").upper()[:6]) if mac else None


async def scan(iface=None):
    if MOCK:
        await asyncio.sleep(1.2)
        res = mock.scan()
        log.add("netwerk", f"Netwerkscan: {len(res)} toestellen", data=res, tone="blue")
        return {"interface": "eno1", "subnet": "192.168.10.0/24", "devices": res}
    ifs = await interfaces()
    iface = iface or lan_name(ifs)
    me = next((i for i in ifs if i["name"] == iface), None)
    if not me or not me["ipv4"]:
        return {"interface": iface, "devices": [], "error": "Geen IPv4-adres op deze poort"}
    net = ipaddress.ip_interface(f"{me['ipv4'][0]['address']}/{me['ipv4'][0]['prefix']}").network
    if net.prefixlen < 22:
        net = ipaddress.ip_interface(f"{me['ipv4'][0]['address']}/24").network
    devices = {}
    if which("arp-scan"):
        rc, out, _ = await run("arp-scan", "-q", "-x", "-I", iface, str(net), timeout=60)
        for line in out.splitlines():
            parts = line.split("\t")
            if len(parts) >= 2:
                devices[parts[0]] = {"ip": parts[0], "mac": parts[1].lower(), "vendor": None}
    else:
        # Zonder arp-scan: iedereen pingen, dan de ARP-tabel lezen.
        sem = asyncio.Semaphore(64)

        async def p(ip):
            async with sem:
                await run("ping", "-n", "-c", "1", "-W", "1", str(ip), timeout=3)
        await asyncio.gather(*(p(ip) for ip in net.hosts()))
    rc, out, _ = await run("ip", "-j", "neigh", "show", "dev", iface)
    for n in json.loads(out) if rc == 0 and out else []:
        if n.get("lladdr") and n.get("state") and "FAILED" not in n["state"] and ":" not in n["dst"]:
            devices.setdefault(n["dst"], {"ip": n["dst"], "mac": n["lladdr"].lower(), "vendor": None})
    for d in devices.values():
        d["vendor"] = d["vendor"] or oui_lookup(d["mac"])
        d["name"] = None

    async def name(d):
        try:
            d["name"] = (await asyncio.wait_for(asyncio.to_thread(socket.gethostbyaddr, d["ip"]), 2))[0]
        except (OSError, asyncio.TimeoutError):
            pass
    await asyncio.gather(*(name(d) for d in devices.values()))
    res = sorted(devices.values(), key=lambda d: ipaddress.ip_address(d["ip"]))
    log.add("netwerk", f"Netwerkscan {net}: {len(res)} toestellen", data=res, tone="blue")
    return {"interface": iface, "subnet": str(net), "devices": res}


# ---- DHCP-servers zoeken (ook ongewenste/dubbele DHCP-servers)

def _dhcp_discover(iface, mac, wait=4.0):
    xid = random.getrandbits(32)
    hw = bytes.fromhex(mac.replace(":", ""))
    pkt = struct.pack("!BBBBIHH4s4s4s4s16s64s128s", 1, 1, 6, 0, xid, 0, 0x8000, b"\0" * 4, b"\0" * 4, b"\0" * 4,
                      b"\0" * 4, hw.ljust(16, b"\0"), b"\0" * 64, b"\0" * 128)
    pkt += b"\x63\x82\x53\x63" + bytes([53, 1, 1, 55, 4, 1, 3, 6, 15, 255])
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_BINDTODEVICE, iface.encode())
    s.bind(("", 68))
    s.settimeout(0.5)
    s.sendto(pkt, ("255.255.255.255", 67))
    offers = {}
    end = time.monotonic() + wait
    while time.monotonic() < end:
        try:
            data, addr = s.recvfrom(2048)
        except socket.timeout:
            continue
        if len(data) < 240 or struct.unpack("!I", data[4:8])[0] != xid:
            continue
        offer = {"server": addr[0], "offered_ip": socket.inet_ntoa(data[16:20])}
        i = 240
        while i < len(data) and data[i] != 255:
            if data[i] == 0:
                i += 1
                continue
            code, ln = data[i], data[i + 1]
            v = data[i + 2:i + 2 + ln]
            if code == 1 and ln == 4:
                offer["netmask"] = socket.inet_ntoa(v)
            elif code == 3 and ln >= 4:
                offer["router"] = socket.inet_ntoa(v[:4])
            elif code == 6:
                offer["dns"] = [socket.inet_ntoa(v[j:j + 4]) for j in range(0, ln - 3, 4)]
            elif code == 51 and ln == 4:
                offer["lease_s"] = struct.unpack("!I", v)[0]
            elif code == 54 and ln == 4:
                offer["server"] = socket.inet_ntoa(v)
            elif code == 15:
                offer["domain"] = v.decode(errors="replace")
            i += 2 + ln
        offers[offer["server"]] = offer
    s.close()
    return list(offers.values())


async def dhcp_test(iface=None):
    if MOCK:
        await asyncio.sleep(1.5)
        res = {"interface": "eno1", "offers": [{"server": "192.168.10.1", "offered_ip": "192.168.10.77",
                                               "netmask": "255.255.255.0", "router": "192.168.10.1",
                                               "dns": ["192.168.10.1"], "lease_s": 86400}]}
    else:
        ifs = await interfaces()
        iface = iface or lan_name(ifs)
        me = next((i for i in ifs if i["name"] == iface), None)
        if not me:
            return {"interface": iface, "offers": [], "error": "Geen netwerkpoort"}
        try:
            offers = await asyncio.to_thread(_dhcp_discover, iface, me["mac"])
            res = {"interface": iface, "offers": offers}
        except OSError as e:
            res = {"interface": iface, "offers": [], "error": f"Kon niet zoeken: {e}"}
    n = len(res["offers"])
    log.add("netwerk", f"DHCP-test: {n} server(s)" + (" — let op, meer dan één!" if n > 1 else ""), data=res,
            tone="green" if n == 1 else "orange" if n > 1 else "red")
    return res


async def iperf_status():
    if MOCK:
        return {"running": True, "port": 5201}
    rc, out, _ = await run("systemctl", "is-active", "iperf3")
    return {"running": out.strip() == "active", "port": 5201}

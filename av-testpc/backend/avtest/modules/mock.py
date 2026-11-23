# ---- Voorbeeldgegevens voor AVTEST_MOCK=1
# Zo kan je het dashboard op een gewone pc uitproberen; op de NUC wordt dit nooit gebruikt.
import random
import struct
import time

from .. import edid


def _make_edid():
    b = bytearray(256)
    b[0:8] = b"\x00\xff\xff\xff\xff\xff\xff\x00"
    m = ((ord("A") - 64) << 10) | ((ord("V") - 64) << 5) | (ord("T") - 64)
    b[8:10] = struct.pack(">H", m)
    b[10:12] = struct.pack("<H", 0x6543)
    b[12:16] = struct.pack("<I", 123456)
    b[16], b[17], b[18], b[19] = 12, 2023 - 1990, 1, 3
    b[20], b[21], b[22] = 0x80, 121, 68

    def dtd(clock_khz10, ha, hb, va, vb):
        d = bytearray(18)
        d[0:2] = struct.pack("<H", clock_khz10)
        d[2], d[3], d[4] = ha & 0xFF, hb & 0xFF, ((ha >> 8) << 4) | (hb >> 8)
        d[5], d[6], d[7] = va & 0xFF, vb & 0xFF, ((va >> 8) << 4) | (vb >> 8)
        d[17] = 0x1E
        return d

    def text(tag, s):
        d = bytearray(18)
        d[3] = tag
        d[5:18] = (s + "\n").encode().ljust(13, b" ")[:13]
        return d

    b[54:72] = dtd(59400, 3840, 560, 2160, 90)
    b[72:90] = dtd(14850, 1920, 280, 1080, 45)
    b[90:108] = text(0xFC, "AV Monitor 55")
    b[108:126] = text(0xFF, "SN55AV2023")
    b[126] = 1
    b[127] = (-sum(b[:127])) % 256
    e = bytearray(128)
    e[0], e[1], e[3] = 0x02, 3, 0xF0
    blocks = bytearray()
    vics = [16, 31, 4, 19, 97, 96, 95, 94, 93, 63, 64]
    blocks += bytes([(2 << 5) | len(vics)]) + bytes([0x80 | 16] + vics[1:])
    sad = bytes([(1 << 3) | 7, 0x7F, 0x07, (2 << 3) | 5, 0x07, 0x50, (10 << 3) | 7, 0x06, 0x00])
    blocks += bytes([(1 << 5) | len(sad)]) + sad
    blocks += bytes([(4 << 5) | 3, 0x4F, 0, 0])
    vsdb = bytes([0x03, 0x0C, 0x00, 0x10, 0x00, 0x78, 0x3C])
    blocks += bytes([(3 << 5) | len(vsdb)]) + vsdb
    hf = bytes([0xD8, 0x5D, 0xC4, 0x01, 0x78, 0x80, 0x00])
    blocks += bytes([(3 << 5) | len(hf)]) + hf
    hdr = bytes([0x06, 0x0D, 0x01, 0x80])
    blocks += bytes([(7 << 5) | len(hdr)]) + hdr
    e[4:4 + len(blocks)] = blocks
    e[2] = 4 + len(blocks)
    e[127] = (-sum(e[:127])) % 256
    b[128:256] = e
    return bytes(b)


EDID = _make_edid()


def connectors():
    return [
        {"name": "HDMI-A-1", "connected": True, "enabled": True,
         "modes": ["3840x2160", "1920x1080", "1280x720", "720x576", "720x480", "640x480"],
         "edid": edid.parse(EDID), "edid_raw": EDID.hex()},
        {"name": "DP-1", "connected": False, "enabled": False, "modes": [], "edid": None, "edid_raw": None},
        {"name": "DP-2", "connected": False, "enabled": False, "modes": [], "edid": None, "edid_raw": None},
    ]


def audio_outputs():
    return [
        {"id": "alsa/plughw:CARD=PCH,DEV=0", "type": "analog", "label": "Jack (analoog)", "card": "PCH", "dev": 0,
         "detail": "HDA Intel PCH · ALC233 Analog", "max_channels": 2},
        {"id": "alsa/plughw:CARD=PCH,DEV=1", "type": "optical", "label": "Optisch (TOSLINK)", "card": "PCH", "dev": 1,
         "detail": "HDA Intel PCH · ALC233 Digital", "max_channels": 2},
        {"id": "alsa/plughw:CARD=PCH,DEV=3", "type": "hdmi", "label": "HDMI 1", "card": "PCH", "dev": 3,
         "detail": "AV Monitor 55 aangesloten", "monitor": "AV Monitor 55", "max_channels": 8,
         "eld": [{"format": "LPCM", "channels": 8, "rates": "32-192 kHz"}, {"format": "AC-3", "channels": 6, "rates": "32-48 kHz"}]},
        {"id": "alsa/plughw:CARD=PCH,DEV=7", "type": "hdmi", "label": "HDMI 2", "card": "PCH", "dev": 7,
         "detail": "Geen scherm", "max_channels": 8},
        {"id": "alsa/plughw:CARD=Interface,DEV=0", "type": "usb", "label": "USB-audio-interface", "card": "Interface", "dev": 0,
         "detail": "USB Audio · 2 in / 4 uit", "max_channels": 4},
    ]


def interfaces():
    return [
        {"name": "eno1", "kind": "ethernet", "label": "LAN", "mac": "94:c6:91:a1:b2:c3", "state": "up", "carrier": True,
         "speed": 1000, "duplex": "full", "mtu": 1500, "driver": "e1000e", "eee": False,
         "ipv4": [{"address": "192.168.10.50", "prefix": 24}], "ipv6": [{"address": "fe80::96c6:91ff:fea1:b2c3", "prefix": 64}],
         "method": "dhcp", "gateway": "192.168.10.1", "dns": ["192.168.10.1"],
         "stats": {"rx_bytes": 1_532_000_000, "tx_bytes": 182_000_000, "rx_errors": 0, "tx_errors": 0, "rx_dropped": 3}},
        {"name": "wlp1s0", "kind": "wifi", "label": "Wifi-hotspot", "mac": "a4:34:d9:11:22:33", "state": "up", "carrier": True,
         "speed": None, "duplex": None, "mtu": 1500, "driver": "iwlwifi", "eee": None,
         "ipv4": [{"address": "10.42.0.1", "prefix": 24}], "ipv6": [], "method": "hotspot", "gateway": None, "dns": [],
         "hotspot": {"ssid": "AV-TESTPC", "clients": 1},
         "stats": {"rx_bytes": 22_000_000, "tx_bytes": 95_000_000, "rx_errors": 0, "tx_errors": 0, "rx_dropped": 0}},
    ]


def lldp():
    return [{"interface": "eno1", "via": "LLDP", "system": "SW-RACK-01", "description": "Managed Gigabit Switch 24p",
             "mgmt_ip": "192.168.10.2", "port_id": "Gi1/0/14", "port_desc": "Rack A - poort 14", "vlan": 10,
             "vlan_name": "AV-DANTE", "poe": None, "capabilities": ["Bridge"], "ttl": 120}]


def scan():
    rows = [("192.168.10.1", "00:11:32:aa:bb:01", "Synology / router"), ("192.168.10.2", "e0:63:da:12:34:56", "Switch"),
            ("192.168.10.21", "00:1d:c1:10:20:30", "Audinate (Dante)"), ("192.168.10.22", "00:1d:c1:10:20:31", "Audinate (Dante)"),
            ("192.168.10.30", "00:10:7f:55:66:77", "Crestron Electronics"), ("192.168.10.31", "00:60:74:01:02:03", "QSC"),
            ("192.168.10.40", "70:b3:d5:aa:00:01", "Extron / IEEE registratie"), ("192.168.10.60", "8c:85:90:11:22:33", "Apple")]
    return [{"ip": ip, "mac": mac, "vendor": v, "name": None} for ip, mac, v in rows]


def dante_devices():
    rows = [
        ("FOH-Console", "192.168.10.21", "Audinate", "Brooklyn II", 64, 64, "48 kHz", "1 ms"),
        ("Stagebox-A", "192.168.10.22", "Audinate", "Broadway", 32, 16, "48 kHz", "1 ms"),
        ("AVIO-USB-PC", "169.254.12.7", "Audinate", "DAI2-USB", 2, 2, "48 kHz", "2 ms"),
        ("Amp-Zaal-1", "192.168.10.23", "Audinate", "Ultimo", 2, 4, "48 kHz", "1 ms"),
    ]
    out = []
    for name, ip, mf, model, tx, rx, rate, lat in rows:
        out.append({"name": name, "ip": ip, "manufacturer": mf, "model": model, "tx": tx, "rx": rx, "rate": rate,
                    "latency": lat, "services": ["arc", "cmc", "dbc", "chan"], "last_seen": time.time() - random.random() * 4,
                    "txt": {"mf": mf, "model": model, "router_vers": "4.2.3.1", "rate": rate}})
    return out


def ptp():
    now = time.time()
    return [
        {"ip": "192.168.10.21", "version": 1, "domain": "_DFLT", "role": "leader", "sync": True, "last_seen": now - 0.2,
         "interval": 0.25, "clock_id": "00:1d:c1:10:20:30", "messages": 1234},
        {"ip": "192.168.10.22", "version": 1, "domain": "_DFLT", "role": "follower", "sync": False, "last_seen": now - 1.1,
         "interval": None, "clock_id": "00:1d:c1:10:20:31", "messages": 310},
    ]


def igmp():
    return {"querier": "192.168.10.2", "last_query": time.time() - 42, "interval": 125, "version": 2}


def sap():
    return [{"name": "AES67 Stagebox 1-8", "origin": "192.168.10.22", "multicast": "239.69.10.22", "port": 5004,
             "format": "L24/48000/8", "last_seen": time.time() - 12}]

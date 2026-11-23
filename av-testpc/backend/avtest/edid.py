# ---- EDID uitlezen
# Wat een scherm over zichzelf vertelt: merk, model, serienummer, bouwjaar, resoluties, HDMI-versie, HDR en audio.
import struct

# Veelgebruikte CTA-861 VIC-codes (videoformaten) -> (breedte, hoogte, Hz, interlaced)
VIC = {
    1: (640, 480, 60, False), 2: (720, 480, 60, False), 3: (720, 480, 60, False), 4: (1280, 720, 60, False),
    5: (1920, 1080, 60, True), 16: (1920, 1080, 60, False), 17: (720, 576, 50, False), 18: (720, 576, 50, False),
    19: (1280, 720, 50, False), 20: (1920, 1080, 50, True), 31: (1920, 1080, 50, False), 32: (1920, 1080, 24, False),
    33: (1920, 1080, 25, False), 34: (1920, 1080, 30, False), 60: (1280, 720, 24, False), 61: (1280, 720, 25, False),
    62: (1280, 720, 30, False), 63: (1920, 1080, 120, False), 64: (1920, 1080, 100, False),
    93: (3840, 2160, 24, False), 94: (3840, 2160, 25, False), 95: (3840, 2160, 30, False), 96: (3840, 2160, 50, False),
    97: (3840, 2160, 60, False), 98: (4096, 2160, 24, False), 99: (4096, 2160, 25, False), 100: (4096, 2160, 30, False),
    101: (4096, 2160, 50, False), 102: (4096, 2160, 60, False), 103: (3840, 2160, 24, False), 104: (3840, 2160, 25, False),
    105: (3840, 2160, 30, False), 106: (3840, 2160, 50, False), 107: (3840, 2160, 60, False),
    117: (3840, 2160, 100, False), 118: (3840, 2160, 120, False),
}

AUDIO_FORMATS = {1: "LPCM", 2: "AC-3", 3: "MPEG-1", 4: "MP3", 5: "MPEG-2", 6: "AAC", 7: "DTS", 8: "ATRAC",
                 9: "DSD", 10: "Dolby Digital+", 11: "DTS-HD", 12: "Dolby TrueHD", 13: "DST", 14: "WMA Pro"}
RATES = [32, 44.1, 48, 88.2, 96, 176.4, 192]


def _dtd(b):
    """Detailed Timing Descriptor (18 bytes)."""
    clock = struct.unpack("<H", b[0:2])[0] * 10_000
    if not clock:
        return None
    ha = b[2] | ((b[4] & 0xF0) << 4)
    hb = b[3] | ((b[4] & 0x0F) << 8)
    va = b[5] | ((b[7] & 0xF0) << 4)
    vb = b[6] | ((b[7] & 0x0F) << 8)
    interlaced = bool(b[17] & 0x80)
    hz = clock / ((ha + hb) * (va + vb)) if (ha + hb) and (va + vb) else 0
    if interlaced:
        va *= 2
        hz *= 2
    return {"w": ha, "h": va, "hz": round(hz, 2), "interlaced": interlaced, "clock_mhz": round(clock / 1e6, 2)}


def _text(b):
    return b[5:18].split(b"\n")[0].decode("ascii", "replace").strip()


def parse(data: bytes):
    if len(data) < 128 or data[:8] != b"\x00\xff\xff\xff\xff\xff\xff\x00":
        return None
    out = {"valid_checksum": sum(data[:128]) % 256 == 0}
    m = struct.unpack(">H", data[8:10])[0]
    out["manufacturer"] = "".join(chr(((m >> s) & 0x1F) + 64) for s in (10, 5, 0))
    out["product_code"] = f"{struct.unpack('<H', data[10:12])[0]:04X}"
    serial = struct.unpack("<I", data[12:16])[0]
    out["serial_number"] = str(serial) if serial else None
    week, year = data[16], data[17] + 1990
    out["year"] = year
    out["week"] = week if 0 < week <= 54 else None
    out["edid_version"] = f"{data[18]}.{data[19]}"
    digital = bool(data[20] & 0x80)
    out["input"] = "digitaal" if digital else "analoog"
    if digital and data[19] >= 4:
        depth = (data[20] >> 4) & 7
        out["bit_depth"] = {1: 6, 2: 8, 3: 10, 4: 12, 5: 14, 6: 16}.get(depth)
        out["interface"] = {1: "DVI", 2: "HDMI-a", 3: "HDMI-b", 4: "MDDI", 5: "DisplayPort"}.get(data[20] & 0xF)
    if data[21] and data[22]:
        out["size_cm"] = [data[21], data[22]]
        out["diagonal_inch"] = round(((data[21] ** 2 + data[22] ** 2) ** 0.5) / 2.54, 1)
    modes = []
    for i in range(4):
        d = data[54 + i * 18: 72 + i * 18]
        if d[0] or d[1]:
            t = _dtd(d)
            if t:
                modes.append(t)
            continue
        tag = d[3]
        if tag == 0xFC:
            out["name"] = _text(d)
        elif tag == 0xFF:
            out["serial"] = _text(d)
        elif tag == 0xFE:
            out.setdefault("texts", []).append(_text(d))
        elif tag == 0xFD:
            out["range"] = {"v_min": d[5], "v_max": d[6], "h_min_khz": d[7], "h_max_khz": d[8],
                            "pixel_clock_max_mhz": d[9] * 10}
    out["preferred"] = modes[0] if modes else None
    out["timings"] = modes
    out["extensions"] = data[126]
    out["vics"] = []
    out["audio"] = []
    out["hdr"] = None
    out["hdmi"] = None
    out["speakers"] = None
    for e in range(1, min(data[126], 3) + 1):
        block = data[128 * e: 128 * (e + 1)]
        if len(block) == 128 and block[0] == 0x02:
            _cta(block, out)
    return out


def _cta(b, out):
    out["cta_version"] = b[1]
    if b[1] >= 2:
        out["underscan"] = bool(b[3] & 0x80)
        out["basic_audio"] = bool(b[3] & 0x40)
        out["ycbcr444"] = bool(b[3] & 0x20)
        out["ycbcr422"] = bool(b[3] & 0x10)
    end = b[2]
    i = 4
    while i < end and i < 127:
        tag, length = b[i] >> 5, b[i] & 0x1F
        p = b[i + 1: i + 1 + length]
        if tag == 2:  # video
            for v in p:
                native = v & 0x80 and (v & 0x7F) <= 64
                code = v & 0x7F if (v & 0x7F) <= 64 else v
                if code in VIC:
                    w, h, hz, il = VIC[code]
                    out["vics"].append({"vic": code, "w": w, "h": h, "hz": hz, "interlaced": il, "native": bool(native)})
        elif tag == 1:  # audio
            for j in range(0, len(p) - 2, 3):
                fmt = (p[j] >> 3) & 0xF
                ch = (p[j] & 7) + 1
                rates = [r for k, r in enumerate(RATES) if p[j + 1] & (1 << k)]
                item = {"format": AUDIO_FORMATS.get(fmt, f"type {fmt}"), "channels": ch, "rates_khz": rates}
                if fmt == 1:
                    item["bits"] = [x for k, x in enumerate((16, 20, 24)) if p[j + 2] & (1 << k)]
                out["audio"].append(item)
        elif tag == 4 and p:  # speaker allocation
            names = ["FL/FR", "LFE", "FC", "RL/RR", "RC", "FLC/FRC", "RLC/RRC"]
            out["speakers"] = [n for k, n in enumerate(names) if p[0] & (1 << k)]
        elif tag == 3 and len(p) >= 3:  # vendor specific
            oui = (p[2] << 16) | (p[1] << 8) | p[0]
            if oui == 0x000C03:
                hd = out["hdmi"] or {}
                hd["version"] = hd.get("version", "1.x")
                if len(p) >= 5:
                    hd["physical_address"] = f"{p[3] >> 4}.{p[3] & 15}.{p[4] >> 4}.{p[4] & 15}"
                if len(p) >= 7 and p[6]:
                    hd["max_tmds_mhz"] = p[6] * 5
                if len(p) >= 6:
                    hd["deep_color"] = [x for k, x in ((4, 30), (5, 36), (6, 48)) if p[5] & (1 << k)]
                out["hdmi"] = hd
            elif oui == 0xC45DD8:
                hd = out["hdmi"] or {}
                hd["version"] = "2.x"
                if len(p) >= 5 and p[4]:
                    hd["max_tmds_mhz"] = p[4] * 5
                if len(p) >= 7:
                    frl = p[6] >> 4
                    if frl:
                        hd["frl"] = {1: "3G×3", 2: "6G×3", 3: "6G×4", 4: "8G×4", 5: "10G×4", 6: "12G×4"}.get(frl)
                        hd["version"] = "2.1"
                out["hdmi"] = hd
        elif tag == 7 and p:  # extended
            ext = p[0]
            if ext == 6 and len(p) >= 3:
                eotf = [n for k, n in enumerate(["SDR", "HDR (traditioneel)", "HDR10 (PQ)", "HLG"]) if p[1] & (1 << k)]
                out["hdr"] = {"eotf": eotf}
                if len(p) >= 4 and p[3]:
                    out["hdr"]["max_luminance"] = round(50 * 2 ** (p[3] / 32))
            elif ext == 5 and len(p) >= 2:
                out["colorimetry"] = [n for k, n in enumerate(["xvYCC601", "xvYCC709", "sYCC601", "opYCC601",
                                                               "opRGB", "BT2020cYCC", "BT2020YCC", "BT2020RGB"])
                                      if p[1] & (1 << k)]
            elif ext == 0x0E:
                out["ycbcr420_only"] = True
        i += 1 + length
    i = end
    while i + 18 <= 127:
        t = _dtd(b[i:i + 18])
        if not t:
            break
        out["timings"].append(t)
        i += 18


def summary(e):
    if not e:
        return None
    name = e.get("name") or f"{e['manufacturer']} {e['product_code']}"
    pref = e.get("preferred")
    return {"name": name, "manufacturer": e["manufacturer"],
            "preferred": f"{pref['w']}×{pref['h']} @ {pref['hz']:g} Hz" if pref else None}

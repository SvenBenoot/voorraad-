# ---- Testpatronen
# Alle patronen worden hier getekend in de echte resolutie van het scherm (pixel voor pixel, geen schalen).
# Elk patroon: id, naam, groep, uitleg en een functie (breedte, hoogte, parameters) -> PIL-afbeelding.
import hashlib
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from .config import CACHE

FONT_FILES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
]
_fonts = {}


def font(size):
    size = max(8, int(size))
    if size not in _fonts:
        f = None
        for path in FONT_FILES:
            if Path(path).exists():
                f = ImageFont.truetype(path, size)
                break
        if f is None:
            try:
                f = ImageFont.load_default(size=size)
            except TypeError:
                f = ImageFont.load_default()
        _fonts[size] = f
    return _fonts[size]


def pct(p):
    """Percentage (0-100) naar 8-bit waarde, volledig bereik."""
    return int(round(p * 255 / 100))


def hexcolor(s, default=(0, 0, 0)):
    try:
        s = str(s).lstrip("#")
        return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))
    except (ValueError, IndexError):
        return default


def text_center(d, xy, txt, size, fill, anchor="mm", stroke=None):
    kw = {}
    if stroke:
        kw = {"stroke_width": max(1, size // 14), "stroke_fill": stroke}
    d.text(xy, txt, font=font(size), fill=fill, anchor=anchor, **kw)


def label_size(w, h):
    return max(10, min(w, h) // 36)


# ---- kleur

def bars(w, h, p, level=75):
    v = pct(level)
    colors = [(v, v, v), (v, v, 0), (0, v, v), (0, v, 0), (v, 0, v), (v, 0, 0), (0, 0, v)]
    img = Image.new("RGB", (w, h))
    d = ImageDraw.Draw(img)
    top = int(h * 0.67)
    mid = int(h * 0.75)
    xs = [round(i * w / 7) for i in range(8)]
    for i, c in enumerate(colors):
        d.rectangle([xs[i], 0, xs[i + 1] - 1, top - 1], fill=c)
    rev = [(0, 0, v), (0, 0, 0), (v, 0, v), (0, 0, 0), (0, v, v), (0, 0, 0), (v, v, v)]
    for i, c in enumerate(rev):
        d.rectangle([xs[i], top, xs[i + 1] - 1, mid - 1], fill=c)
    # Onderaan: 100% wit, zwart en PLUGE (0, 2 en 4%) om de helderheid af te regelen.
    f = [0, 5 / 28, 10 / 28, 15 / 28, 5 / 7, 5 / 7 + 1 / 21, 5 / 7 + 2 / 21, 6 / 7, 1]
    bx = [round(x * w) for x in f]
    fills = [(16, 50, 90), (255, 255, 255), (50, 0, 106), (0, 0, 0), (0, 0, 0), (pct(2),) * 3, (pct(4),) * 3, (0, 0, 0)]
    for i, c in enumerate(fills):
        d.rectangle([bx[i], mid, bx[i + 1] - 1, h - 1], fill=c)
    return img


def solid(w, h, p):
    return Image.new("RGB", (w, h), hexcolor(p.get("color", "#ffffff")))


# ---- grijs en niveaus

def grayscale(w, h, p):
    steps = int(p.get("steps", 11))
    img = Image.new("RGB", (w, h))
    d = ImageDraw.Draw(img)
    s = label_size(w, h)
    for i in range(steps):
        x0, x1 = round(i * w / steps), round((i + 1) * w / steps)
        v = round(i * 255 / (steps - 1))
        d.rectangle([x0, 0, x1 - 1, h - 1], fill=(v, v, v))
        c = (255, 255, 255) if v < 128 else (0, 0, 0)
        text_center(d, ((x0 + x1) / 2, h - s * 2), f"{round(i * 100 / (steps - 1))}%", s, c)
    return img


def ramp(w, h, p):
    x = np.linspace(0, 255, w).round().astype(np.uint8)
    rows = []
    for mask in [(1, 1, 1), (1, 0, 0), (0, 1, 0), (0, 0, 1)]:
        band = np.zeros((h // 4, w, 3), np.uint8)
        for c in range(3):
            if mask[c]:
                band[:, :, c] = x
        rows.append(band)
    arr = np.vstack(rows)
    if arr.shape[0] < h:
        arr = np.vstack([arr, np.repeat(arr[-1:], h - arr.shape[0], axis=0)])
    return Image.fromarray(arr, "RGB")


def black_level(w, h, p):
    img = Image.new("RGB", (w, h), (0, 0, 0))
    d = ImageDraw.Draw(img)
    s = label_size(w, h)
    n = 10
    pw, ph = w / (n + 2), h / 3
    for i in range(n):
        v = pct(i + 1)
        x0 = round((i + 1) * pw)
        d.rectangle([x0, round(ph), round(x0 + pw * 0.85), round(2 * ph)], fill=(v, v, v))
        text_center(d, (x0 + pw * 0.42, 2 * ph + s * 1.6), f"{i + 1}%", s, (90, 90, 90))
    text_center(d, (w / 2, ph / 2), "Zwartniveau: 2% moet nog net zichtbaar zijn, 1% mag wegvallen", s, (110, 110, 110))
    return img


def white_level(w, h, p):
    img = Image.new("RGB", (w, h), (255, 255, 255))
    d = ImageDraw.Draw(img)
    s = label_size(w, h)
    n = 10
    pw, ph = w / (n + 2), h / 3
    for i in range(n):
        v = pct(90 + i)
        x0 = round((i + 1) * pw)
        d.rectangle([x0, round(ph), round(x0 + pw * 0.85), round(2 * ph)], fill=(v, v, v))
        text_center(d, (x0 + pw * 0.42, 2 * ph + s * 1.6), f"{90 + i}%", s, (150, 150, 150))
    text_center(d, (w / 2, ph / 2), "Witniveau: alle vakjes tot 98% moeten van elkaar te onderscheiden zijn", s, (140, 140, 140))
    return img


# ---- geometrie

def grid(w, h, p):
    img = Image.new("RGB", (w, h), (0, 0, 0))
    d = ImageDraw.Draw(img)
    cols = int(p.get("cols", 16))
    step = w / cols
    rows = max(2, round(h / step))
    sy = h / rows
    white = (235, 235, 235)
    for i in range(cols + 1):
        x = min(w - 1, round(i * step))
        d.line([(x, 0), (x, h - 1)], fill=white)
    for j in range(rows + 1):
        y = min(h - 1, round(j * sy))
        d.line([(0, y), (w - 1, y)], fill=white)
    cx, cy = w // 2, h // 2
    r = min(w, h) * 0.45
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=white, width=2)
    d.line([(cx - 20, cy), (cx + 20, cy)], fill=(255, 60, 60), width=2)
    d.line([(cx, cy - 20), (cx, cy + 20)], fill=(255, 60, 60), width=2)
    return img


def safe_area(w, h, p):
    img = Image.new("RGB", (w, h), (24, 24, 24))
    d = ImageDraw.Draw(img)
    s = label_size(w, h)
    for frac, col, name in [(1.0, (255, 255, 255), "100%"), (0.95, (80, 200, 255), "95% actie"),
                            (0.9, (80, 230, 140), "90% titel"), (0.8, (255, 190, 60), "80%")]:
        mx, my = round(w * (1 - frac) / 2), round(h * (1 - frac) / 2)
        d.rectangle([mx, my, w - 1 - mx, h - 1 - my], outline=col, width=1)
        if frac < 1:
            d.text((mx + 6, my + 4), name, font=font(s * 0.8), fill=col)
    # Pijlen naar de randen: zie je de punt niet, dan valt er beeld weg (overscan).
    a = s * 2
    for (x, y, pts) in [
        (w // 2, 0, [(0, 0), (-a / 2, a), (a / 2, a)]), (w // 2, h - 1, [(0, 0), (-a / 2, -a), (a / 2, -a)]),
        (0, h // 2, [(0, 0), (a, -a / 2), (a, a / 2)]), (w - 1, h // 2, [(0, 0), (-a, -a / 2), (-a, a / 2)]),
    ]:
        d.polygon([(x + dx, y + dy) for dx, dy in pts], fill=(255, 255, 255))
    text_center(d, (w / 2, h / 2 - s), f"{w} × {h}", s * 2, (255, 255, 255))
    text_center(d, (w / 2, h / 2 + s * 1.4), "Zie je de witte rand en alle pijlpunten? Dan is er geen overscan.", s, (190, 190, 190))
    return img


def circles(w, h, p):
    img = Image.new("RGB", (w, h), (0, 0, 0))
    d = ImageDraw.Draw(img)
    col = (240, 240, 240)
    cx, cy = w / 2, h / 2
    r = h * 0.46
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=col, width=3)
    rc = h * 0.16
    for x, y in [(rc + 4, rc + 4), (w - rc - 5, rc + 4), (rc + 4, h - rc - 5), (w - rc - 5, h - rc - 5)]:
        d.ellipse([x - rc, y - rc, x + rc, y + rc], outline=col, width=2)
    d.rectangle([0, 0, w - 1, h - 1], outline=col)
    s = label_size(w, h)
    text_center(d, (cx, cy), "Cirkels moeten rond zijn", s, col)
    text_center(d, (cx, cy + s * 1.5), f"beeldverhouding {w / math.gcd(w, h):.0f}:{h / math.gcd(w, h):.0f}", s * 0.8, (160, 160, 160))
    return img


# ---- scherpte

def checker(w, h, p):
    size = max(1, int(p.get("size", 1)))
    y, x = np.indices((h, w))
    v = (((x // size) + (y // size)) % 2 * 255).astype(np.uint8)
    return Image.fromarray(np.dstack([v, v, v]), "RGB")


def lines(w, h, p):
    size = max(1, int(p.get("size", 1)))
    vertical = p.get("dir", "v") == "v"
    idx = np.arange(w if vertical else h)
    v = ((idx // size) % 2 * 255).astype(np.uint8)
    arr = np.tile(v, (h, 1)) if vertical else np.tile(v[:, None], (1, w))
    return Image.fromarray(np.dstack([arr, arr, arr]), "RGB")


def multiburst(w, h, p):
    periods = [2, 3, 4, 6, 8, 12, 16]
    arr = np.zeros((h, w), np.uint8)
    xs = np.arange(w)
    band_h = h // len(periods)
    for i, per in enumerate(periods):
        row = ((np.sin(2 * np.pi * xs / per) * 0.5 + 0.5) * 255).astype(np.uint8)
        arr[i * band_h:(i + 1) * band_h] = row
    arr[len(periods) * band_h:] = arr[(len(periods) - 1) * band_h]
    img = Image.fromarray(np.dstack([arr, arr, arr]), "RGB")
    d = ImageDraw.Draw(img)
    s = label_size(w, h)
    for i, per in enumerate(periods):
        y = i * band_h + band_h / 2
        d.rectangle([8, y - s * 0.8, 8 + s * 6.2, y + s * 0.8], fill=(0, 0, 0))
        d.text((14, y), f"{per} px", font=font(s), fill=(255, 255, 255), anchor="lm")
    return img


def zoneplate(w, h, p):
    y, x = np.indices((h, w), dtype=np.float32)
    x -= w / 2
    y -= h / 2
    k = np.pi / max(w, h)
    v = ((np.cos(k * (x * x + y * y)) * 0.5 + 0.5) * 255).astype(np.uint8)
    return Image.fromarray(np.dstack([v, v, v]), "RGB")


def contrast(w, h, p):
    n = int(p.get("n", 4))
    y, x = np.indices((h, w))
    v = ((((x * n) // w) + ((y * n) // h)) % 2 * 255).astype(np.uint8)
    return Image.fromarray(np.dstack([v, v, v]), "RGB")


# ---- tekst en info

def message(w, h, p):
    bg = hexcolor(p.get("bg", "#0b1a20"))
    fg = hexcolor(p.get("fg", "#ffffff"), (255, 255, 255))
    img = Image.new("RGB", (w, h), bg)
    d = ImageDraw.Draw(img)
    txt = str(p.get("text") or "AV Testpc")[:200]
    lines_ = txt.split("\n")
    size = min(h / (len(lines_) + 1) * 0.8, w / max(6, max(len(x) for x in lines_)) * 1.6)
    for i, line in enumerate(lines_):
        y = h / 2 + (i - (len(lines_) - 1) / 2) * size * 1.2
        text_center(d, (w / 2, y), line, size, fg)
    return img


def brand_background(w, h):
    """Donkere achtergrond met de merkgloed (blauw rechtsboven, groen linksonder), zoals de app."""
    y, x = np.indices((h, w), dtype=np.float32)
    base = np.array([16, 22, 26], np.float32)
    d1 = np.sqrt((x - w) ** 2 + y ** 2) / (0.75 * max(w, h))
    d2 = np.sqrt(x ** 2 + (y - h) ** 2) / (0.75 * max(w, h))
    g1 = np.clip(1 - d1, 0, 1)[..., None] ** 2 * 0.35
    g2 = np.clip(1 - d2, 0, 1)[..., None] ** 2 * 0.30
    arr = base + g1 * (np.array([48, 169, 206]) - base) + g2 * (np.array([48, 207, 138]) - base)
    return Image.fromarray(arr.clip(0, 255).astype(np.uint8), "RGB")


def info(w, h, p):
    """Startscherm: naam, adressen en een QR-code om het dashboard op je gsm te openen."""
    img = brand_background(w, h)
    d = ImageDraw.Draw(img)
    s = label_size(w, h)
    d.rectangle([0, 0, w, max(3, h // 220)], fill=(48, 169, 206))
    d.text((w * 0.08, h * 0.16), p.get("name", "AV Testpc"), font=font(s * 3.2), fill=(240, 246, 248))
    d.text((w * 0.08, h * 0.16 + s * 4.2), "Testtoestel voor beeld, geluid, netwerk en Dante", font=font(s * 1.2),
           fill=(170, 190, 200))
    y = h * 0.42
    rows = p.get("rows") or []
    for label, value in rows:
        d.text((w * 0.08, y), label.upper(), font=font(s * 0.85), fill=(120, 150, 165))
        d.text((w * 0.08, y + s * 1.2), value, font=font(s * 1.7), fill=(235, 242, 245))
        y += s * 3.6
    qrs = p.get("qrs") or ([("Scan om het dashboard te openen", p["url"])] if p.get("url") else [])
    if qrs:
        try:
            import qrcode
            size = int(min(w, h) * (0.42 if len(qrs) == 1 else 0.3))
            gap = s * 2
            x = w * 0.92 - len(qrs) * size - (len(qrs) - 1) * gap
            for i, (label, data) in enumerate(qrs):
                qr = qrcode.QRCode(border=2, box_size=10)
                qr.add_data(data)
                qr.make(fit=True)
                q = qr.make_image(fill_color="black", back_color="white").convert("RGB").resize((size, size), Image.NEAREST)
                qx, qy = int(x + i * (size + gap)), int(h * 0.42 - s)
                img.paste(q, (qx, qy))
                text_center(d, (qx + size / 2, qy + size + s * 1.6), label, s * (1 if len(qrs) == 1 else 0.85), (170, 190, 200))
        except ImportError:
            pass
    d.text((w * 0.08, h - s * 2.5), f"{w} × {h}" + (f"  ·  {p['hz']} Hz" if p.get("hz") else "") +
           (f"  ·  {p['connector']}" if p.get("connector") else ""), font=font(s), fill=(120, 150, 165))
    return img


def identify(w, h, p):
    img = Image.new("RGB", (w, h), hexcolor(p.get("bg", "#30a9ce")))
    d = ImageDraw.Draw(img)
    text_center(d, (w / 2, h / 2), p.get("text", "Hier ben ik"), min(w, h) / 6, (255, 255, 255), stroke=(0, 0, 0))
    return img


# ---- register

PATTERNS = [
    # id, naam, groep, uitleg, functie, standaardparameters
    ("bars75", "Kleurbalken 75%", "Kleur", "Klassieke kleurbalken met PLUGE onderaan voor helderheid.", lambda w, h, p: bars(w, h, p, 75), {}),
    ("bars100", "Kleurbalken 100%", "Kleur", "Volle verzadiging: controle op kleurweergave en clipping.", lambda w, h, p: bars(w, h, p, 100), {}),
    ("solid", "Volle kleur", "Kleur", "Eén kleur over het hele scherm: dode pixels, uniformiteit.", solid, {"color": "#ffffff"}),
    ("gray11", "Grijstrappen", "Grijs en niveaus", "11 stappen van zwart naar wit, gamma en kleurzweem.", grayscale, {"steps": 11}),
    ("ramp", "Verlopen", "Grijs en niveaus", "Grijs, rood, groen en blauw van 0 tot 100%: banding.", ramp, {}),
    ("black", "Zwartniveau", "Grijs en niveaus", "Vlakjes van 1 tot 10% op zwart (helderheid).", black_level, {}),
    ("white", "Witniveau", "Grijs en niveaus", "Vlakjes van 90 tot 99% op wit (contrast).", white_level, {}),
    ("grid", "Raster", "Geometrie", "Raster met cirkel en middenkruis: convergentie, keystone, uitlijnen.", grid, {"cols": 16}),
    ("safe", "Overscan", "Geometrie", "Randen, veilige zones en pijlen: wordt er beeld afgesneden?", safe_area, {}),
    ("circles", "Cirkels", "Geometrie", "Beeldverhouding: de cirkels moeten rond zijn.", circles, {}),
    ("checker1", "Pixelraster 1 px", "Scherpte", "Dambord van 1 pixel: wordt het beeld 1-op-1 getoond?", checker, {"size": 1}),
    ("linesv", "Lijnen verticaal", "Scherpte", "Afwisselend zwarte en witte kolommen van 1 pixel.", lines, {"size": 1, "dir": "v"}),
    ("linesh", "Lijnen horizontaal", "Scherpte", "Afwisselend zwarte en witte rijen van 1 pixel.", lines, {"size": 1, "dir": "h"}),
    ("multiburst", "Frequentiebanden", "Scherpte", "Fijne tot grove strepen: scherpte en schaling.", multiburst, {}),
    ("zoneplate", "Zoneplaat", "Scherpte", "Ringen die steeds fijner worden: schaling en moiré.", zoneplate, {}),
    ("contrast", "Dambord 4×4", "Scherpte", "ANSI-contrast en uniformiteit.", contrast, {"n": 4}),
    ("message", "Eigen tekst", "Tekst", "Toon een boodschap, bv. de naam van het scherm.", message, {"text": "Scherm 1", "bg": "#0b1a20", "fg": "#ffffff"}),
    ("info", "Infoscherm", "Tekst", "Naam, IP-adres en QR-code van het dashboard.", info, {}),
]
BY_ID = {p[0]: p for p in PATTERNS}

QUICK_COLORS = [
    ("Wit", "#ffffff"), ("Zwart", "#000000"), ("Rood", "#ff0000"), ("Groen", "#00ff00"), ("Blauw", "#0000ff"),
    ("Cyaan", "#00ffff"), ("Magenta", "#ff00ff"), ("Geel", "#ffff00"), ("Grijs 50%", "#808080"), ("Grijs 18%", "#2e2e2e"),
]


def catalog():
    return [{"id": i, "name": n, "group": g, "info": t, "params": dp} for i, n, g, t, _, dp in PATTERNS]


def render(pid, w, h, params=None):
    if pid == "identify":
        return identify(w, h, params or {})
    _, _, _, _, fn, dp = BY_ID[pid]
    p = {**dp, **(params or {})}
    return fn(w, h, p)


def render_file(pid, w, h, params=None):
    """Tekent (of hergebruikt) het patroon als PNG in de cache en geeft het pad terug."""
    key = hashlib.sha1(json.dumps([pid, w, h, params or {}], sort_keys=True).encode()).hexdigest()[:16]
    path = CACHE / "patterns" / f"{pid}-{w}x{h}-{key}.png"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        img = render(pid, w, h, params)
        tmp = path.with_suffix(".tmp.png")
        img.save(tmp, compress_level=1)
        tmp.replace(path)
    return path

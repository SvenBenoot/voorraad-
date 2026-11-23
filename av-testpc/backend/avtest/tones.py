# ---- Testgeluiden
# Alles wordt hier berekend en als WAV (48 kHz, 24 bit) in de cache bewaard. Niveaus in dBFS:
# een sinus van -20 dBFS heeft een piek van 10% van het maximum; ruis wordt op RMS-niveau gezet.
import hashlib
import json
import struct
import subprocess
import wave

import numpy as np

from .config import CACHE
from .util import which

SR = 48000

# Kanaalvolgorde zoals WAVE_FORMAT_EXTENSIBLE ze vastlegt; mpv zet ze juist op HDMI of een USB-interface.
LAYOUTS = {
    "stereo": {"mask": 0x3, "channels": [("FL", "Links"), ("FR", "Rechts")]},
    "5.1": {"mask": 0x60F, "channels": [("FL", "Links voor"), ("FR", "Rechts voor"), ("FC", "Midden"),
                                         ("LFE", "Subwoofer"), ("SL", "Links surround"), ("SR", "Rechts surround")]},
    "7.1": {"mask": 0x63F, "channels": [("FL", "Links voor"), ("FR", "Rechts voor"), ("FC", "Midden"),
                                         ("LFE", "Subwoofer"), ("BL", "Links achter"), ("BR", "Rechts achter"),
                                         ("SL", "Links zijkant"), ("SR", "Rechts zijkant")]},
}


def db(level):
    return 10 ** (float(level) / 20)


def write_wav(path, data, mask=None):
    """data: float-array (samples, kanalen) tussen -1 en 1. Schrijft 24-bit PCM, met kanaalmasker als er meer dan 2 zijn."""
    data = np.clip(data, -1, 1 - 1 / 8388608)
    if data.ndim == 1:
        data = data[:, None]
    n, ch = data.shape
    ints = (data * 8388607).astype("<i4")
    raw = ints.view(np.uint8).reshape(-1, 4)[:, :3].tobytes()
    if mask is None and ch <= 2:
        with wave.open(str(path), "wb") as w:
            w.setnchannels(ch)
            w.setsampwidth(3)
            w.setframerate(SR)
            w.writeframes(raw)
        return
    mask = mask if mask is not None else (1 << ch) - 1
    block = ch * 3
    guid = bytes.fromhex("0100000000001000800000aa00389b71")  # KSDATAFORMAT_SUBTYPE_PCM
    fmt = struct.pack("<HHIIHHHHI", 0xFFFE, ch, SR, SR * block, block, 24, 22, 24, mask) + guid
    with open(path, "wb") as f:
        f.write(b"RIFF" + struct.pack("<I", 4 + 8 + len(fmt) + 8 + len(raw)) + b"WAVE")
        f.write(b"fmt " + struct.pack("<I", len(fmt)) + fmt)
        f.write(b"data" + struct.pack("<I", len(raw)) + raw)


def fade(x, ms=10):
    n = min(len(x) // 2, int(SR * ms / 1000))
    if n:
        r = np.linspace(0, 1, n)
        x[:n] *= r[:, None] if x.ndim == 2 else r
        x[-n:] *= r[::-1, None] if x.ndim == 2 else r[::-1]
    return x


def sine(freq, seconds=10.0, level=-20.0):
    # Een geheel aantal periodes per seconde: de lus sluit naadloos aan.
    t = np.arange(int(SR * seconds)) / SR
    return np.sin(2 * np.pi * float(freq) * t) * db(level)


def pink(n, rng):
    """Roze ruis (-3 dB per octaaf) via FFT; periodiek, dus naadloos in een lus."""
    spec = np.fft.rfft(rng.standard_normal(n))
    f = np.fft.rfftfreq(n, 1 / SR)
    f[0] = f[1]
    spec /= np.sqrt(f)
    spec[f < 20] *= (f[f < 20] / 20) ** 2
    x = np.fft.irfft(spec, n)
    return x / np.sqrt(np.mean(x ** 2))


def white(n, rng):
    x = rng.standard_normal(n)
    return x / np.sqrt(np.mean(x ** 2))


def noise(kind, n, level, seed=1):
    rng = np.random.default_rng(seed)
    x = pink(n, rng) if kind == "pink" else white(n, rng)
    return np.clip(x * db(level), -1, 1)


def place(mono, channels, ch_count):
    out = np.zeros((len(mono), ch_count))
    for c in channels:
        out[:, c] = mono
    return out


def stereo_channels(which_):
    return {"left": [0], "right": [1]}.get(which_, [0, 1])


def voice(text):
    """Gesproken kanaalnaam (espeak-ng, offline). None als espeak-ng er niet is."""
    if not which("espeak-ng"):
        return None
    path = CACHE / "voice" / (hashlib.sha1(text.encode()).hexdigest()[:12] + ".wav")
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            subprocess.run(["espeak-ng", "-v", "nl", "-s", "150", "-w", str(path), text], check=True, timeout=10,
                           capture_output=True)
        except (subprocess.SubprocessError, OSError):
            return None
    try:
        with wave.open(str(path)) as w:
            sr, raw, width = w.getframerate(), w.readframes(w.getnframes()), w.getsampwidth()
        x = np.frombuffer(raw, "<i2").astype(np.float64) / 32768 if width == 2 else None
        if x is None:
            return None
        # Herbemonsteren naar 48 kHz (lineair is goed genoeg voor spraak).
        t = np.arange(int(len(x) * SR / sr)) * sr / SR
        x = np.interp(t, np.arange(len(x)), x)
        return x / (np.max(np.abs(x)) or 1) * db(-12)
    except (OSError, wave.Error):
        return None


def beeps(count, freq=1000):
    parts = []
    for _ in range(count):
        b = fade(sine(freq, 0.15, -12)[:, None].copy(), 5)[:, 0]
        parts += [b, np.zeros(int(SR * 0.12))]
    return np.concatenate(parts)


def announce(name, idx):
    v = voice(name)
    return v if v is not None else beeps(idx + 1)


# ---- de signalen

def gen_tone(p):
    x = sine(p.get("freq", 1000), 10, p.get("level", -20))
    return place(x, stereo_channels(p.get("channels")), 2), None


def gen_sweep(p):
    f1, f2 = float(p.get("from", 20)), float(p.get("to", 20000))
    sec = float(p.get("seconds", 10))
    t = np.arange(int(SR * sec)) / SR
    k = np.log(f2 / f1)
    phase = 2 * np.pi * f1 * sec / k * (np.exp(t * k / sec) - 1)
    x = np.sin(phase) * db(p.get("level", -20))
    x = fade(x[:, None].copy(), 20)[:, 0]
    x = np.concatenate([x, np.zeros(SR)])
    return place(x, stereo_channels(p.get("channels")), 2), None


def gen_noise(p):
    lvl = min(float(p.get("level", -20)), -6)
    x = noise(p.get("noise", "pink"), 2 ** 18, lvl, seed=3)
    return place(x, stereo_channels(p.get("channels")), 2), None


def gen_channel(p):
    """Roze ruis op één kanaal, eerst de naam van het kanaal (of piepjes)."""
    lay = LAYOUTS[p.get("layout", "stereo")]
    idx = int(p.get("channel", 0))
    code, name = lay["channels"][idx]
    n = len(lay["channels"])
    lvl = float(p.get("level", -20))
    x = noise("pink", int(SR * 2.5), lvl, seed=idx + 5)
    if code == "LFE":
        # Subwoofer: lage band (40-120 Hz) zodat je die herkent.
        spec = np.fft.rfft(x)
        f = np.fft.rfftfreq(len(x), 1 / SR)
        spec[(f < 30) | (f > 120)] = 0
        x = np.fft.irfft(spec, len(x))
        x = x / (np.sqrt(np.mean(x ** 2)) or 1) * db(lvl)
    x = fade(x[:, None].copy(), 30)[:, 0]
    seq = np.concatenate([announce(name, idx), np.zeros(int(SR * 0.3)), x, np.zeros(int(SR * 0.7))])
    return place(seq, [idx], n), lay["mask"] if n > 2 else None


def gen_walk(p):
    """Alle kanalen om beurt (kanaalwandeling)."""
    lay = LAYOUTS[p.get("layout", "stereo")]
    n = len(lay["channels"])
    parts = []
    for i in range(n):
        x, _ = gen_channel({**p, "channel": i})
        parts.append(x)
    return np.vstack(parts), lay["mask"] if n > 2 else None


def gen_lr(p):
    """'Links' op links, 'Rechts' op rechts: snel bekabeling nakijken."""
    l, _ = gen_channel({"layout": "stereo", "channel": 0, "level": p.get("level", -20)})
    r, _ = gen_channel({"layout": "stereo", "channel": 1, "level": p.get("level", -20)})
    return np.vstack([l, r]), None


def gen_polarity(p):
    """Asymmetrische pulsen (halve sinus, enkel positief): voor een polariteitstester, op beide kanalen."""
    per = int(SR / 2)
    one = np.zeros(per)
    pulse = np.sin(np.linspace(0, np.pi, int(SR / 500)))
    one[:len(pulse)] = pulse * db(p.get("level", -10))
    x = np.tile(one, 20)
    return place(x, stereo_channels(p.get("channels")), 2), None


def gen_phase(p):
    """Roze ruis op links en rechts, in fase of rechts omgekeerd. In fase: klank in het midden. Omgekeerd: hol en breed."""
    x = noise("pink", 2 ** 18, float(p.get("level", -20)), seed=9)
    sign = -1 if p.get("mode") == "out" else 1
    return np.stack([x, x * sign], axis=1), None


GENERATORS = {
    "tone": ("Sinustoon", gen_tone), "sweep": ("Sweep", gen_sweep), "noise": ("Ruis", gen_noise),
    "channel": ("Kanaaltest", gen_channel), "walk": ("Kanaalwandeling", gen_walk), "lr": ("Links / rechts", gen_lr),
    "polarity": ("Polariteit", gen_polarity), "phase": ("Fase", gen_phase),
}


def describe(p):
    k = p.get("kind")
    lvl = f"{float(p.get('level', -20)):g} dBFS"
    ch = {"left": " · links", "right": " · rechts"}.get(p.get("channels"), "")
    if k == "tone":
        f = float(p.get("freq", 1000))
        return f"Sinus {f / 1000:g} kHz · {lvl}{ch}" if f >= 1000 else f"Sinus {f:g} Hz · {lvl}{ch}"
    if k == "sweep":
        return f"Sweep {float(p.get('from', 20)):g} Hz - {float(p.get('to', 20000)) / 1000:g} kHz · {lvl}{ch}"
    if k == "noise":
        return ("Witte" if p.get("noise") == "white" else "Roze") + f" ruis · {lvl}{ch}"
    if k == "channel":
        lay = LAYOUTS[p.get("layout", "stereo")]
        return f"Kanaaltest {p.get('layout', 'stereo')} · {lay['channels'][int(p.get('channel', 0))][1]}"
    if k == "walk":
        return f"Kanaalwandeling {p.get('layout', 'stereo')}"
    if k == "lr":
        return "Links / rechts"
    if k == "polarity":
        return "Polariteitspulsen"
    if k == "phase":
        return "Fasetest · " + ("rechts omgekeerd" if p.get("mode") == "out" else "in fase")
    return GENERATORS.get(k, ("Geluid",))[0]


def render_file(p):
    """Maakt (of hergebruikt) het WAV-bestand voor deze parameters; geeft (pad, kanalen) terug."""
    kind = p.get("kind")
    key = hashlib.sha1(json.dumps(p, sort_keys=True).encode()).hexdigest()[:16]
    path = CACHE / "audio" / f"{kind}-{key}.wav"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        data, mask = GENERATORS[kind][1](p)
        tmp = path.with_suffix(".tmp")
        write_wav(tmp, data, mask)
        tmp.replace(path)
    with open(path, "rb") as f:
        head = f.read(24)
    return path, struct.unpack("<H", head[22:24])[0]

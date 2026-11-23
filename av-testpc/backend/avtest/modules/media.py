# ---- Media: eigen video's, muziek en afbeeldingen (op de testpc of op een USB-stick)
import asyncio
import json
import os
import re
import time
from pathlib import Path

from ..config import CACHE, MEDIA_DIRS, MOCK, USB_ROOTS
from ..util import log, run

EXT = {
    "video": {".mp4", ".mkv", ".mov", ".m4v", ".avi", ".webm", ".ts", ".m2ts", ".mxf", ".mpg", ".mpeg", ".wmv"},
    "music": {".mp3", ".flac", ".wav", ".m4a", ".aac", ".ogg", ".opus", ".aif", ".aiff", ".wma", ".alac"},
    "images": {".png", ".jpg", ".jpeg", ".bmp", ".webp", ".tif", ".tiff", ".gif"},
}
_probe_cache_path = CACHE / "probe.json"
try:
    _probe = json.loads(_probe_cache_path.read_text())
except (OSError, ValueError):
    _probe = {}


def kind_of(path):
    ext = Path(path).suffix.lower()
    for k, exts in EXT.items():
        if ext in exts:
            return k
    return None


def usb_mounts():
    out = []
    for root in USB_ROOTS:
        if not root.is_dir():
            continue
        for p in root.iterdir():
            try:
                if p.is_dir() and os.path.ismount(p):
                    out.append(p)
                elif p.is_dir():
                    out += [q for q in p.iterdir() if q.is_dir() and os.path.ismount(q)]
            except OSError:
                continue
    return out


def allowed(path):
    p = Path(path).resolve()
    roots = list(MEDIA_DIRS.values()) + usb_mounts() + [CACHE / "videos"]
    return any(p == r.resolve() or r.resolve() in p.parents for r in roots)


def _scan(root, kind, depth=3):
    items = []
    try:
        for entry in os.scandir(root):
            if entry.name.startswith("."):
                continue
            if entry.is_dir(follow_symlinks=False) and depth > 0:
                items += _scan(entry.path, kind, depth - 1)
            elif entry.is_file() and kind_of(entry.name) == kind:
                st = entry.stat()
                items.append({"path": entry.path, "name": Path(entry.name).stem, "file": entry.name,
                              "size": st.st_size, "mtime": st.st_mtime})
    except OSError:
        pass
    return items


async def probe(path):
    """Duur en formaat via ffprobe; bewaard zodat het maar één keer moet."""
    try:
        st = os.stat(path)
    except OSError:
        return {}
    key = f"{path}|{st.st_size}|{int(st.st_mtime)}"
    if key in _probe:
        return _probe[key]
    rc, out, _ = await run("ffprobe", "-v", "error", "-show_entries",
                           "format=duration:stream=codec_type,codec_name,width,height,r_frame_rate,channels,sample_rate",
                           "-of", "json", path, timeout=10)
    info = {}
    if rc == 0:
        try:
            j = json.loads(out)
            info["duration"] = float(j.get("format", {}).get("duration") or 0) or None
            for s in j.get("streams", []):
                if s.get("codec_type") == "video" and "w" not in info:
                    num, _, den = (s.get("r_frame_rate") or "0/1").partition("/")
                    fps = float(num) / float(den or 1) if float(den or 1) else None
                    info.update(w=s.get("width"), h=s.get("height"), vcodec=s.get("codec_name"),
                                fps=round(fps, 2) if fps else None)
                elif s.get("codec_type") == "audio" and "channels" not in info:
                    info.update(channels=s.get("channels"), acodec=s.get("codec_name"),
                                rate=int(s.get("sample_rate") or 0) or None)
        except (ValueError, ZeroDivisionError):
            pass
    _probe[key] = info
    try:
        _probe_cache_path.write_text(json.dumps(_probe))
    except OSError:
        pass
    return info


async def library(kind):
    items = []
    for it in _scan(MEDIA_DIRS[kind], kind):
        it["source"] = "library"
        items.append(it)
    for m in usb_mounts():
        for it in _scan(m, kind):
            it["source"] = "usb"
            it["usb"] = m.name
            items.append(it)
    if MOCK and not items:
        items = _mock(kind)
    if kind != "images":
        infos = await asyncio.gather(*(probe(i["path"]) for i in items if not i.get("mock")))
        for i, info in zip([i for i in items if not i.get("mock")], infos):
            i.update(info)
    return sorted(items, key=lambda i: (i["source"] != "library", i["name"].lower()))


def _mock(kind):
    rows = {"video": [("Demo trailer 4K HDR", 3840, 2160, 125.0), ("Klantlogo loop", 1920, 1080, 30.0)],
            "music": [("Referentie - akoestisch", None, None, 214.0), ("Referentie - elektronisch", None, None, 245.0),
                      ("Spraak - mannenstem", None, None, 62.0), ("Spraak - vrouwenstem", None, None, 58.0)],
            "images": [("Logo klant", None, None, None)]}[kind]
    return [{"path": f"/demo/{kind}/{n}", "name": n, "file": n, "size": 12_000_000, "mtime": time.time(), "w": w, "h": h,
             "duration": d, "source": "library", "mock": True} for n, w, h, d in rows]


SAFE = re.compile(r"[^\w\-. ()\[\]]+", re.UNICODE)


def safe_name(name):
    name = SAFE.sub("_", Path(name).name).strip(" .") or "bestand"
    return name[:120]


async def save_upload(upload, kind=None):
    name = safe_name(upload.filename or "bestand")
    kind = kind or kind_of(name)
    if kind not in MEDIA_DIRS:
        raise ValueError("Dit bestandstype wordt niet ondersteund")
    dest = MEDIA_DIRS[kind] / name
    i = 1
    while dest.exists():
        dest = MEDIA_DIRS[kind] / f"{Path(name).stem} ({i}){Path(name).suffix}"
        i += 1
    tmp = dest.with_name("." + dest.name + ".upload")
    size = 0
    with open(tmp, "wb") as f:
        while chunk := await upload.read(1024 * 1024):
            f.write(chunk)
            size += len(chunk)
    tmp.replace(dest)
    log.add("media", f"Opgeladen: {dest.name} ({size / 1e6:.1f} MB)")
    return {"path": str(dest), "name": dest.stem, "size": size, "kind": kind}


def delete(path):
    p = Path(path).resolve()
    if not any(r.resolve() in p.parents for r in MEDIA_DIRS.values()):
        raise PermissionError("Enkel bestanden in de eigen bibliotheek kunnen gewist worden")
    p.unlink()
    log.add("media", f"Gewist: {p.name}")


def disk():
    st = os.statvfs(next(iter(MEDIA_DIRS.values())))
    return {"free": st.f_bavail * st.f_frsize, "total": st.f_blocks * st.f_frsize}

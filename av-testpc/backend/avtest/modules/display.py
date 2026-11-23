# ---- Beeld: uitgangen, EDID, resolutie, patronen, video's en afbeeldingen
import asyncio
import glob
import os
import time
from pathlib import Path

from .. import edid, patterns
from ..config import CACHE, MOCK, settings
from ..player import video as player
from ..util import log, read
from . import mock

THUMBS = CACHE / "thumbs"
BUILTIN_VIDEOS = CACHE / "videos"


class Display:
    def __init__(self):
        self.current = {"kind": "info", "title": "Infoscherm", "since": time.time()}
        self.size = (1920, 1080)
        self.hz = None
        self.connector = None
        self._restore = None
        self.audio_hook = None   # wordt gezet door main: video met geluid stopt de geluidstest
        self.info_rows = None    # functie die (rijen, url) teruggeeft, gezet door main

    # ---- uitgangen

    def connectors(self):
        if MOCK:
            return mock.connectors()
        out = []
        for path in sorted(glob.glob("/sys/class/drm/card*-*")):
            name = os.path.basename(path).split("-", 1)[1]
            if name.startswith("Writeback"):
                continue
            status = read(f"{path}/status")
            modes = []
            for m in read(f"{path}/modes").splitlines():
                if m and m not in modes:
                    modes.append(m)
            raw = b""
            try:
                raw = Path(f"{path}/edid").read_bytes()
            except OSError:
                pass
            e = edid.parse(raw) if raw else None
            out.append({"name": name, "connected": status == "connected", "enabled": read(f"{path}/enabled") == "enabled",
                        "modes": modes, "edid": e, "edid_raw": raw.hex() if raw else None})
        return out

    def pick_connector(self, conns=None):
        conns = conns if conns is not None else self.connectors()
        want = settings.get("display_connector", "auto")
        names = [c["name"] for c in conns]
        if want != "auto" and want in names:
            return want
        for c in conns:
            if c["connected"]:
                return c["name"]
        return names[0] if names else None

    def mode_options(self, conn):
        """Resoluties met verversingsfrequenties (uit de EDID), zo bruikbaar voor mpv --drm-mode."""
        e = conn.get("edid") or {}
        rates = {}
        for t in (e.get("timings") or []) + (e.get("vics") or []):
            if t.get("interlaced"):
                continue
            rates.setdefault((t["w"], t["h"]), set()).add(round(t["hz"]))
        opts = []
        for m in conn.get("modes") or []:
            try:
                w, h = (int(x) for x in m.rstrip("i").split("x"))
            except ValueError:
                continue
            hz = sorted(rates.get((w, h), []), reverse=True)
            for r in hz:
                v = f"{w}x{h}@{r}"
                if v not in [o["value"] for o in opts]:
                    opts.append({"value": v, "label": f"{w} × {h} @ {r} Hz", "w": w, "h": h, "hz": r})
            if not hz and f"{w}x{h}" not in [o["value"] for o in opts]:
                opts.append({"value": f"{w}x{h}", "label": f"{w} × {h}", "w": w, "h": h, "hz": None})
        return opts

    # ---- mpv

    def player_args(self):
        conn = self.pick_connector()
        self.connector = conn
        mode = settings.get("display_mode", "preferred")
        args = ["--force-window=yes", "--fullscreen", "--vo=gpu", "--gpu-context=drm", "--hwdec=auto-safe",
                "--image-display-duration=inf", "--keep-open=yes", "--osd-level=0", "--no-osc", "--no-input-default-bindings",
                "--cursor-autohide=always", "--no-border"]
        if conn:
            args.append(f"--drm-connector={conn}")
        if mode and mode != "preferred":
            args.append(f"--drm-mode={mode}")
        dev = settings.get("audio_output", "auto")
        if dev and dev != "auto":
            args.append(f"--audio-device={dev}")
        return args

    async def ensure_player(self):
        ok = await player.ensure(self.player_args())
        if ok:
            await self.read_size()
        return ok

    async def read_size(self):
        if MOCK:
            mode = settings.get("display_mode", "preferred")
            if "x" in mode:
                w, rest = mode.split("x")
                h, _, hz = rest.partition("@")
                self.size, self.hz = (int(w), int(h)), int(hz) if hz else 60
            else:
                self.size, self.hz = (3840, 2160), 60
            return
        for _ in range(20):
            w, h = await player.get("osd-width"), await player.get("osd-height")
            if w and h and w > 1:
                self.size = (int(w), int(h))
                break
            await asyncio.sleep(0.1)
        fps = await player.get("display-fps")
        self.hz = round(fps, 2) if fps else None

    async def restart(self):
        await player.quit()
        ok = await self.ensure_player()
        await self.reshow()
        return ok

    async def reshow(self):
        c = self.current
        if c["kind"] == "pattern":
            await self.show_pattern(c["id"], c.get("params"), quiet=True)
        elif c["kind"] in ("video", "image"):
            await self._load(c["path"], c["kind"], c["title"], quiet=True, loop=c.get("loop", True))
        else:
            await self.show_info(quiet=True)

    # ---- tonen

    async def show_pattern(self, pid, params=None, quiet=False):
        if pid not in patterns.BY_ID and pid != "identify":
            raise ValueError("Onbekend patroon")
        await self.ensure_player()
        w, h = self.size
        p = dict(params or {})
        if pid == "info":
            p.update(self.info_params())
        path = await asyncio.to_thread(patterns.render_file, pid, w, h, p)
        ok = await player.load(path)
        name = patterns.BY_ID[pid][1] if pid in patterns.BY_ID else "Identificeren"
        if pid == "solid":
            name = f"Volle kleur {p.get('color', '#ffffff').upper()}"
        elif pid == "message":
            name = f"Tekst: {p.get('text', '')[:40]}"
        self.current = {"kind": "pattern" if pid != "info" else "info", "id": pid, "params": params or {}, "title": name,
                        "since": time.time(), "ok": ok or MOCK}
        if not quiet and pid != "info":
            log.add("beeld", f"Patroon: {name} ({w}×{h})")
        return self.current

    def info_params(self):
        rows, extra = self.info_rows() if self.info_rows else ([], {})
        return {"name": settings.get("name", "AV Testpc"), "rows": rows, **extra, "hz": round(self.hz) if self.hz else None,
                "connector": self.connector}

    async def show_info(self, quiet=False):
        return await self.show_pattern("info", {}, quiet=quiet)

    async def show_video(self, path, title, loop=True):
        if self.audio_hook:
            await self.audio_hook()
        return await self._load(path, "video", title, loop=loop)

    async def show_image(self, path, title):
        return await self._load(path, "image", title)

    async def _load(self, path, kind, title, quiet=False, loop=True):
        await self.ensure_player()
        opts = {"loop-file": "inf" if loop else "no"} if kind == "video" else {}
        ok = await player.load(path, opts)
        self.current = {"kind": kind, "path": str(path), "title": title, "since": time.time(), "loop": loop, "ok": ok or MOCK}
        if not quiet:
            log.add("beeld", f"{'Video' if kind == 'video' else 'Afbeelding'}: {title}")
        return self.current

    async def stop(self):
        await self.show_info(quiet=True)
        log.add("beeld", "Beeld gestopt, infoscherm")
        return self.current

    async def identify(self, seconds=6):
        """Scherm knippert kort met 'Hier ben ik', daarna terug naar wat er was."""
        before = dict(self.current)
        name = settings.get("name", "AV Testpc")
        for bg in ("#30a9ce", "#30cf8a", "#30a9ce"):
            await self.show_pattern("identify", {"text": name, "bg": bg}, quiet=True)
            await asyncio.sleep(seconds / 3)
        self.current = before
        await self.reshow()

    async def pause(self, on=None):
        cur = await player.get("pause")
        val = (not cur) if on is None else bool(on)
        await player.set("pause", val)
        return val

    async def seek(self, seconds):
        await player.command("seek", float(seconds), "absolute")

    async def snapshot(self):
        """Wat er nu op het scherm staat, als PNG (voor de voorbeeldweergave in het dashboard)."""
        out = CACHE / "snapshot.png"
        c = self.current
        if MOCK or c["kind"] in ("pattern", "info"):
            if c["kind"] in ("pattern", "info"):
                p = dict(c.get("params") or {})
                if c["id"] == "info":
                    p.update(self.info_params())
                return await asyncio.to_thread(patterns.render_file, c["id"], *self.size, p)
            return None
        if c["kind"] == "image":
            return Path(c["path"])
        try:
            out.unlink()
        except FileNotFoundError:
            pass
        await player.command("screenshot-to-file", str(out), "video")
        return out if out.exists() else None

    async def status(self):
        pos = dur = paused = None
        if self.current["kind"] == "video":
            pos, dur, paused = await player.get("time-pos"), await player.get("duration"), await player.get("pause")
        return {**self.current, "w": self.size[0], "h": self.size[1], "hz": self.hz, "connector": self.connector,
                "position": pos, "duration": dur, "paused": paused, "player_error": player.error or None,
                "mode": settings.get("display_mode", "preferred")}

    # ---- lijsten

    def builtin_videos(self):
        from ..assets import VIDEOS
        out = []
        for vid in VIDEOS:
            path = BUILTIN_VIDEOS / f"{vid['id']}.mp4"
            out.append({"id": "builtin:" + vid["id"], "name": vid["name"], "info": vid["info"], "ready": path.exists() or MOCK,
                        "path": str(path), "duration": vid["seconds"], "source": "builtin"})
        return out

    def thumb(self, pid, params=None):
        p = dict(params or {})
        if pid == "info":
            p.update(self.info_params())
        return patterns.render_file(pid, 480, 270, p)


display = Display()

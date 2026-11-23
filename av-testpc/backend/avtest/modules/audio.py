# ---- Geluid: uitgangen (HDMI, jack, optisch, USB), testsignalen en muziek
import asyncio
import glob
import re
import time
from pathlib import Path

from .. import tones
from ..config import MOCK, settings
from ..player import audio as player, video as video_player
from ..util import log, read, run
from . import mock

TYPE_LABEL = {"hdmi": "HDMI", "analog": "Jack (analoog)", "optical": "Optisch (TOSLINK)", "usb": "USB-audio"}


def _eld():
    """Per geluidskaart de ELD-info van HDMI-schermen: is er iets aangesloten, welke naam, welke formaten."""
    out = {}
    for path in sorted(glob.glob("/proc/asound/card*/eld#*")):
        card = path.split("/")[3]
        info = {}
        sads = {}
        for line in read(path).splitlines():
            k, _, v = line.partition("\t")
            k, v = k.strip(), v.strip()
            info[k] = v
            m = re.match(r"sad(\d+)_(coding_type|channels|rates)", k)
            if m:
                sads.setdefault(m.group(1), {})[m.group(2)] = v
        formats = []
        for s in sads.values():
            fmt = re.sub(r"\[.*?\]\s*", "", s.get("coding_type", "")).strip()
            rates = [int(x) for x in re.findall(r"\d{5,6}", s.get("rates", ""))]
            formats.append({"format": fmt, "channels": int(s.get("channels", 0) or 0),
                            "rates": f"{min(rates) // 1000}-{max(rates) // 1000} kHz" if rates else ""})
        out.setdefault(card, []).append({"present": info.get("monitor_present") == "1" and info.get("eld_valid") == "1",
                                         "name": info.get("monitor_name"), "formats": formats})
    return out


def _usb_channels(card_index):
    txt = read(f"/proc/asound/card{card_index}/stream0")
    play = txt.split("Capture:")[0]
    ch = [int(x) for x in re.findall(r"Channels: (\d+)", play)]
    return max(ch) if ch else 2


async def outputs():
    if MOCK:
        return mock.audio_outputs()
    rc, out, _ = await run("aplay", "-l")
    if rc != 0:
        return []
    eld = _eld()
    result = []
    hdmi_seen = {}
    for line in out.splitlines():
        m = re.match(r"card (\d+): (\S+) \[(.*?)\], device (\d+): (.*?) \[(.*?)\]", line)
        if not m:
            continue
        idx, cid, cname, dev, dname, dlong = m.groups()
        usb = Path(f"/proc/asound/card{idx}/usbid").exists()
        low = (dname + " " + dlong).lower()
        if usb:
            typ = "usb"
        elif "hdmi" in low or "displayport" in low:
            typ = "hdmi"
        elif "digital" in low or "spdif" in low or "iec958" in low:
            typ = "optical"
        else:
            typ = "analog"
        item = {"id": f"alsa/plughw:CARD={cid},DEV={dev}", "type": typ, "card": cid, "dev": int(dev),
                "detail": f"{cname} · {dlong}", "max_channels": 2}
        if typ == "hdmi":
            n = hdmi_seen.get(idx, 0)
            hdmi_seen[idx] = n + 1
            item["label"] = f"HDMI {n + 1}"
            item["max_channels"] = 8
            card_eld = eld.get(f"card{idx}", [])
            if n < len(card_eld) and card_eld[n]["present"]:
                e = card_eld[n]
                item["monitor"] = e["name"]
                item["eld"] = e["formats"]
                item["detail"] = f"{e['name'] or 'Scherm'} aangesloten"
                item["max_channels"] = max([f["channels"] for f in e["formats"] if f["format"] == "LPCM"] or [2])
            else:
                item["detail"] = "Geen scherm"
        elif typ == "usb":
            item["label"] = cname
            item["max_channels"] = _usb_channels(idx)
        else:
            item["label"] = TYPE_LABEL[typ]
        result.append(item)
    return result


async def prepare_mixers():
    """Intel HDA zet optisch (IEC958) standaard uit; alles aanzetten en op 100%, het volume regelen we zelf."""
    if MOCK:
        return
    rc, out, _ = await run("aplay", "-l")
    cards = sorted(set(re.findall(r"card \d+: (\S+)", out)))
    for c in cards:
        rc, ctl, _ = await run("amixer", "-c", c, "scontrols")
        for name in re.findall(r"'(.*?)',(\d+)", ctl):
            n = f"{name[0]},{name[1]}"
            low = name[0].lower()
            if any(k in low for k in ("master", "pcm", "headphone", "speaker", "front", "iec958", "line out")):
                await run("amixer", "-q", "-c", c, "sset", n, "100%", "unmute")
                await run("amixer", "-q", "-c", c, "sset", n, "on")
            if "auto-mute" in low:
                await run("amixer", "-q", "-c", c, "sset", n, "Disabled")


class Audio:
    def __init__(self):
        self.current = None      # {"kind": "signal"|"music", "title", "params", "since"}
        self.playlist = []
        self._outputs = []

    async def resolve_output(self):
        dev = settings.get("audio_output", "auto")
        self._outputs = await outputs()
        ids = [o["id"] for o in self._outputs]
        if dev != "auto" and dev in ids:
            return dev
        for o in self._outputs:
            if o["type"] == "hdmi" and o.get("monitor"):
                return o["id"]
        for o in self._outputs:
            if o["type"] == "analog":
                return o["id"]
        return ids[0] if ids else None

    async def ensure_player(self):
        dev = await self.resolve_output()
        args = ["--no-video", "--audio-display=no", "--audio-channels=auto", "--volume-max=100", "--gapless-audio=no",
                f"--volume={settings.get('volume', 80)}", "--keep-open=no"]
        if dev:
            args.append(f"--audio-device={dev}")
        return await player.ensure(args), dev

    async def release_video_audio(self):
        """Eén geluidsbron tegelijk: een testsignaal neemt het over van het geluid van een video."""
        from .display import display
        if display.current.get("kind") == "video":
            await video_player.set("aid", "no")

    async def play_signal(self, params):
        kind = params.get("kind")
        if kind == "stop":
            return await self.stop()
        if kind not in tones.GENERATORS:
            raise ValueError("Onbekend signaal")
        p = {k: v for k, v in params.items() if v is not None}
        lay = p.get("layout")
        if lay and lay not in tones.LAYOUTS:
            raise ValueError("Onbekende kanaalindeling")
        path, ch = await asyncio.to_thread(tones.render_file, p)
        await self.release_video_audio()
        ok, dev = await self.ensure_player()
        loaded = await player.load(path, {"loop-file": "inf"})
        title = tones.describe(p)
        self.current = {"kind": "signal", "title": title, "params": p, "since": time.time(), "channels": ch,
                        "output": dev, "ok": loaded or MOCK}
        log.add("geluid", f"{title} → {self.output_label(dev)}")
        return self.current

    async def play_files(self, items, start=0, loop=True):
        """items: lijst van {"path", "title"}. Speelt af als afspeellijst."""
        if not items:
            raise ValueError("Niets om af te spelen")
        await self.release_video_audio()
        ok, dev = await self.ensure_player()
        await player.command("playlist-clear")
        first = True
        for it in items[start:] + items[:start]:
            await player.load(it["path"], mode="replace" if first else "append")
            first = False
        await player.set("loop-playlist", "inf" if loop else "no")
        await player.set("pause", False)
        self.playlist = items[start:] + items[:start]
        self.current = {"kind": "music", "title": self.playlist[0]["title"], "since": time.time(), "output": dev,
                        "count": len(items), "ok": True}
        log.add("geluid", f"Muziek: {self.playlist[0]['title']} → {self.output_label(dev)}")
        return self.current

    async def stop(self):
        await player.stop()
        if self.current:
            log.add("geluid", "Geluid gestopt")
        self.current = None
        return None

    async def pause(self):
        val = not await player.get("pause")
        await player.set("pause", val)
        return val

    async def next(self, step=1):
        await player.command("playlist-next" if step > 0 else "playlist-prev", "force")

    async def seek(self, seconds):
        await player.command("seek", float(seconds), "absolute")

    async def set_volume(self, vol):
        vol = max(0, min(100, int(vol)))
        settings.update(volume=vol)
        await player.set("volume", vol)
        await video_player.set("volume", vol)
        return vol

    async def set_output(self, dev):
        settings.update(audio_output=dev)
        params = self.current
        await player.quit()
        from .display import display
        await display.restart()  # video-uitgang krijgt ook het nieuwe geluidsapparaat
        if params and params["kind"] == "signal":
            await self.play_signal(params["params"])
        elif params and params["kind"] == "music" and self.playlist:
            await self.play_files(self.playlist)
        log.add("geluid", f"Uitgang: {self.output_label(dev) if dev != 'auto' else 'automatisch'}")

    def output_label(self, dev):
        for o in self._outputs:
            if o["id"] == dev:
                return o["label"]
        return dev or "geen uitgang"

    async def status(self):
        st = {"current": self.current, "volume": settings.get("volume", 80), "output": settings.get("audio_output", "auto")}
        if self.current:
            pos, dur, paused = await player.get("time-pos"), await player.get("duration"), await player.get("pause")
            st.update(position=pos, duration=dur, paused=bool(paused))
            if self.current["kind"] == "music":
                title = await player.get("media-title")
                if title:
                    self.current["title"] = title
                    st["current"] = self.current
        return st


audio = Audio()

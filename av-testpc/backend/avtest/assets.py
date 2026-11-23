# ---- Ingebouwde testvideo's
# Worden één keer gemaakt met ffmpeg (bij de installatie, of later via Systeem > Testvideo's maken).
# Daarna staat alles lokaal: geen internet nodig.
import asyncio
import sys

from .config import CACHE
from .util import run, which

OUT = CACHE / "videos"

# Gemeenschappelijk: H.264 (hardware-decodering op de NUC), 4:2:0, AAC 48 kHz.
ENC = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", "-g", "60",
       "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart"]

VIDEOS = [
    {"id": "bars1080", "name": "SMPTE-balken + 1 kHz", "seconds": 60, "w": 1920, "h": 1080, "fps": 60,
     "info": "HD-kleurbalken met een toon van 1 kHz op -20 dBFS (1080p60).",
     "v": "smptehdbars=s=1920x1080:r=60", "a": "sine=f=1000:r=48000,volume=0.1"},
    {"id": "lipsync", "name": "Lipsync (A/V-sync)", "seconds": 60, "w": 1920, "h": 1080, "fps": 60,
     "info": "Elke seconde een witte flits en een piep tegelijk. Loopt het geluid voor of achter?",
     "v": "color=c=black:s=1920x1080:r=60,drawbox=x=iw/2-300:y=ih/2-300:w=600:h=600:c=white:t=fill:enable='lt(mod(t\\,1)\\,0.034)',"
          "drawbox=x='(iw-40)*mod(t\\,1)':y=ih-120:w=40:h=80:c=0x30a9ce:t=fill,drawbox=x=iw/2-2:y=ih-140:w=4:h=120:c=white:t=fill",
     "a": "aevalsrc='0.5*sin(2*PI*1000*t)*lt(mod(t\\,1)\\,0.034)':s=48000"},
    {"id": "motion", "name": "Beweging en judder", "seconds": 30, "w": 1920, "h": 1080, "fps": 60,
     "info": "Schuivende balken: haperingen, tearing en bewegingsonscherpte (1080p60).",
     "v": "color=c=0x202020:s=1920x1080:r=60,drawbox=x='mod(t*960\\,iw+200)-200':y=0:w=200:h=ih/2:c=white:t=fill,"
          "drawbox=x='iw-mod(t*480\\,iw+100)':y=ih/2:w=100:h=ih/2:c=0x30cf8a:t=fill",
     "a": "anullsrc=r=48000:cl=stereo"},
    {"id": "testsrc", "name": "Testbeeld met teller", "seconds": 60, "w": 1920, "h": 1080, "fps": 60,
     "info": "Bewegend testbeeld met beeldteller: zie je verspringingen of bevroren beelden?",
     "v": "testsrc2=s=1920x1080:r=60", "a": "sine=f=440:r=48000,volume=0.1"},
    {"id": "bars2160", "name": "SMPTE-balken 4K", "seconds": 30, "w": 3840, "h": 2160, "fps": 30,
     "info": "Kleurbalken in 3840×2160 (4K30) met een toon van 1 kHz.",
     "v": "smptehdbars=s=3840x2160:r=30", "a": "sine=f=1000:r=48000,volume=0.1"},
    {"id": "motion2160", "name": "Beweging 4K60", "seconds": 20, "w": 3840, "h": 2160, "fps": 60,
     "info": "Schuivende balken in 3840×2160 op 60 Hz: haalt de keten echt 4K60?",
     "v": "color=c=0x202020:s=3840x2160:r=60,drawbox=x='mod(t*1920\\,iw+400)-400':y=0:w=400:h=ih:c=white:t=fill",
     "a": "anullsrc=r=48000:cl=stereo"},
]


async def make(vid, force=False):
    path = OUT / f"{vid['id']}.mp4"
    if path.exists() and not force:
        return True, "bestaat al"
    if not which("ffmpeg"):
        return False, "ffmpeg is niet geïnstalleerd"
    OUT.mkdir(parents=True, exist_ok=True)
    tmp = OUT / f"{vid['id']}.tmp.mp4"
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", vid["v"], "-f", "lavfi", "-i", vid["a"],
           "-t", str(vid["seconds"]), *ENC, "-shortest", str(tmp)]
    rc, _, err = await run(*cmd, timeout=1800)
    if rc != 0:
        return False, err.strip()[-300:]
    tmp.replace(path)
    return True, "klaar"


async def make_all(force=False, progress=None):
    results = {}
    for v in VIDEOS:
        if progress:
            progress(v)
        results[v["id"]] = await make(v, force)
    return results


if __name__ == "__main__":
    res = asyncio.run(make_all(force="--force" in sys.argv, progress=lambda v: print("Maken:", v["name"], flush=True)))
    for k, (ok, msg) in res.items():
        print(f"  {k}: {'ok' if ok else 'MISLUKT'} {msg}")

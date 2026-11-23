# ---- Instellingen en paden
# Op de NUC staat alles op vaste plaatsen; met AVTEST_MOCK=1 draait de app op een gewone pc
# (zonder scherm-, geluids- of netwerkhardware aan te raken) zodat je het dashboard kan uitproberen.
import json
import os
import threading
from pathlib import Path

MOCK = os.environ.get("AVTEST_MOCK") == "1"

ROOT = Path(__file__).resolve().parents[2]          # map av-testpc/
WEB = ROOT / "web"
_dev = ROOT / ".dev"

DATA = Path(os.environ.get("AVTEST_DATA", _dev / "data" if MOCK else "/var/lib/avtest"))
MEDIA = Path(os.environ.get("AVTEST_MEDIA", _dev / "media" if MOCK else "/srv/avtest/media"))
CACHE = Path(os.environ.get("AVTEST_CACHE", _dev / "cache" if MOCK else "/var/cache/avtest"))
RUN = Path(os.environ.get("AVTEST_RUN", _dev / "run" if MOCK else "/run/avtest"))

MEDIA_DIRS = {"video": MEDIA / "video", "music": MEDIA / "music", "images": MEDIA / "images"}
USB_ROOTS = [] if MOCK else [Path("/media")]  # USB-sticks worden onder /media aangekoppeld (zie system/)

for p in (DATA, CACHE, RUN, *MEDIA_DIRS.values()):
    p.mkdir(parents=True, exist_ok=True)

DEFAULTS = {
    "name": "AV Testpc",
    "pin": "",
    "audio_output": "auto",
    "volume": 80,
    "display_connector": "auto",
    "display_mode": "preferred",
    "lan_interface": "auto",
    "hotspot": {"enabled": True, "ssid": "AV-TESTPC", "password": "avtest1234"},
    "presets": [
        {"id": "basis", "name": "Basischeck", "icon": "circle-check",
         "display": {"pattern": "bars75"}, "audio": {"kind": "tone", "freq": 1000, "level": -20}},
        {"id": "lipsync", "name": "Lipsync", "icon": "film",
         "display": {"video": "builtin:lipsync"}},
        {"id": "kanalen", "name": "Kanaalwandeling 7.1", "icon": "speaker",
         "display": {"pattern": "grid"}, "audio": {"kind": "walk", "layout": "7.1"}},
        {"id": "zwart", "name": "Zwart scherm, stil", "icon": "monitor",
         "display": {"pattern": "solid", "params": {"color": "#000000"}}, "audio": {"kind": "stop"}},
    ],
}


class Settings:
    """Bewaard in settings.json; schrijven gebeurt meteen (ook bij stroomuitval in de rack blijft het bewaard)."""

    def __init__(self, path: Path):
        self.path = path
        self.lock = threading.Lock()
        self.data = json.loads(json.dumps(DEFAULTS))
        try:
            saved = json.loads(path.read_text())
            self.data.update(saved)
        except (OSError, ValueError):
            pass

    def get(self, key, default=None):
        return self.data.get(key, default)

    def update(self, **values):
        with self.lock:
            self.data.update(values)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.data, indent=2, ensure_ascii=False))
            os.replace(tmp, self.path)
            try:
                fd = os.open(self.path.parent, os.O_RDONLY)
                os.fsync(fd)
                os.close(fd)
            except OSError:
                pass

    def public(self):
        d = dict(self.data)
        d["pin_set"] = bool(d.pop("pin", ""))
        return d


settings = Settings(DATA / "settings.json")

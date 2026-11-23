# ---- mpv aansturen
# Eén mpv voor het scherm (beelden, patronen en video's, rechtstreeks via DRM: geen bureaublad nodig)
# en één mpv enkel voor geluid. Beide worden bediend via hun IPC-socket (JSON per regel).
import asyncio
import itertools
import json
import os
import time

from .config import MOCK, RUN
from .util import which


class Mpv:
    def __init__(self, name):
        self.name = name
        self.sock = str(RUN / f"mpv-{name}.sock")
        self.proc = None
        self.args = []
        self.ids = itertools.count(1)
        self.lock = asyncio.Lock()
        self.started = 0
        self.error = ""
        # In mock-modus houden we enkel bij wat er "speelt".
        self.fake = {"pause": False, "volume": 100, "time-pos": 0, "duration": None, "path": None}

    @property
    def available(self):
        return MOCK or bool(which("mpv"))

    def running(self):
        return self.proc is not None and self.proc.returncode is None

    async def start(self, args):
        await self.quit()
        self.args = args
        if MOCK:
            self.started = time.time()
            return True
        if not which("mpv"):
            self.error = "mpv is niet geïnstalleerd"
            return False
        try:
            os.unlink(self.sock)
        except FileNotFoundError:
            pass
        cmd = ["mpv", "--idle=yes", "--no-terminal", "--really-quiet", f"--input-ipc-server={self.sock}", *args]
        # Foutmeldingen naar een bestand (een pijp die niemand leest loopt na uren vol en blokkeert mpv).
        logfile = RUN / f"mpv-{self.name}.log"
        with open(logfile, "wb") as errf:
            self.proc = await asyncio.create_subprocess_exec(*cmd, stdout=asyncio.subprocess.DEVNULL, stderr=errf)
        self.started = time.time()
        for _ in range(60):
            if os.path.exists(self.sock):
                self.error = ""
                return True
            if self.proc.returncode is not None:
                break
            await asyncio.sleep(0.05)
        try:
            err = logfile.read_text(errors="replace").strip()[-400:]
        except OSError:
            err = ""
        self.error = err or "mpv start niet"
        return False

    async def ensure(self, args):
        if MOCK:
            return True
        if not self.running() or args != self.args:
            return await self.start(args)
        return True

    async def quit(self):
        if self.running():
            try:
                await self.command("quit", timeout=1)
            except Exception:
                pass
            try:
                await asyncio.wait_for(self.proc.wait(), 2)
            except asyncio.TimeoutError:
                self.proc.kill()
        self.proc = None

    async def command(self, *args, timeout=3):
        """Geeft het antwoord van mpv terug (of None)."""
        return (await self.call(*args, timeout=timeout))[1]

    async def call(self, *args, timeout=3):
        """Geeft (gelukt, antwoord) terug."""
        if MOCK:
            return True, self._fake(args)
        if not self.running():
            return False, None
        rid = next(self.ids)
        async with self.lock:
            try:
                reader, writer = await asyncio.wait_for(asyncio.open_unix_connection(self.sock), timeout)
            except (OSError, asyncio.TimeoutError):
                return False, None
            try:
                writer.write((json.dumps({"command": list(args), "request_id": rid}) + "\n").encode())
                await writer.drain()
                end = time.monotonic() + timeout
                while time.monotonic() < end:
                    line = await asyncio.wait_for(reader.readline(), end - time.monotonic())
                    if not line:
                        break
                    msg = json.loads(line)
                    if msg.get("request_id") == rid:
                        return msg.get("error") == "success", msg.get("data")
            except (OSError, ValueError, asyncio.TimeoutError):
                return False, None
            finally:
                writer.close()
        return False, None

    def _fake(self, args):
        cmd = args[0]
        if cmd == "loadfile":
            self.fake.update(path=args[1], pause=False, **{"time-pos": 0})
        elif cmd == "stop":
            self.fake["path"] = None
        elif cmd == "set_property":
            self.fake[args[1]] = args[2]
        elif cmd == "get_property":
            return self.fake.get(args[1])
        return None

    async def get(self, prop):
        return await self.command("get_property", prop, timeout=1)

    async def set(self, prop, value):
        return await self.command("set_property", prop, value)

    async def load(self, path, options=None, mode="replace"):
        """Laadt een bestand; geeft True als mpv het aanvaardde."""
        opts = ",".join(f"{k}={v}" for k, v in (options or {}).items())
        if not opts:
            return (await self.call("loadfile", str(path), mode))[0]
        # mpv 0.38 kreeg een extra 'index'-argument vóór de opties; probeer de nieuwe vorm, dan de oude.
        ok, _ = await self.call("loadfile", str(path), mode, -1, opts)
        if not ok:
            ok, _ = await self.call("loadfile", str(path), mode, opts)
        return ok

    async def stop(self):
        return await self.command("stop")


video = Mpv("video")
audio = Mpv("audio")

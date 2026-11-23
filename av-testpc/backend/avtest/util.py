# ---- Hulpjes: programma's uitvoeren, logboek
import asyncio
import json
import shutil
import time
from collections import deque

from .config import DATA


def which(name):
    return shutil.which(name)


async def run(*cmd, timeout=10, input=None):
    """Voert een programma uit; geeft (returncode, stdout, stderr) terug. Nooit een uitzondering bij timeout."""
    if not which(cmd[0]):
        return 127, "", f"{cmd[0]} niet gevonden"
    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd, stdin=asyncio.subprocess.PIPE if input else None,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
        out, err = await asyncio.wait_for(proc.communicate(input.encode() if input else None), timeout)
        return proc.returncode, out.decode(errors="replace"), err.decode(errors="replace")
    except asyncio.TimeoutError:
        try:
            proc.kill()
        except ProcessLookupError:
            pass
        return 124, "", "Duurde te lang"
    except OSError as e:
        return 126, "", str(e)


def read(path, default=""):
    try:
        with open(path) as f:
            return f.read().strip()
    except OSError:
        return default


class Log:
    """Logboek van acties en meetresultaten; wordt mee bewaard voor het testrapport."""

    def __init__(self, path, size=500):
        self.path = path
        self.items = deque(maxlen=size)
        try:
            for line in path.read_text().splitlines()[-size:]:
                self.items.append(json.loads(line))
        except (OSError, ValueError):
            pass

    def add(self, area, text, data=None, tone="gray"):
        item = {"t": time.time(), "area": area, "text": text, "tone": tone}
        if data is not None:
            item["data"] = data
        self.items.append(item)
        try:
            with open(self.path, "a") as f:
                f.write(json.dumps(item, ensure_ascii=False) + "\n")
            # Bestand klein houden.
            if self.path.stat().st_size > 2_000_000:
                self.path.write_text("".join(json.dumps(i, ensure_ascii=False) + "\n" for i in self.items))
        except OSError:
            pass
        return item

    def clear(self):
        self.items.clear()
        try:
            self.path.write_text("")
        except OSError:
            pass


log = Log(DATA / "logboek.jsonl")

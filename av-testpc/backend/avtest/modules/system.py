# ---- Systeem: status van de NUC, herstarten, uitschakelen, tijd, naam
import asyncio
import glob
import os
import platform
import re
import shutil
import socket
import time

from .. import VERSION
from ..config import MOCK, settings
from ..util import log, read, run


def cpu_temp():
    best = None
    for hw in glob.glob("/sys/class/hwmon/hwmon*"):
        if read(f"{hw}/name") in ("coretemp", "k10temp", "zenpower"):
            for f in glob.glob(f"{hw}/temp*_input"):
                v = int(read(f, "0") or 0) / 1000
                best = max(best or 0, v)
    if best is None:
        for z in glob.glob("/sys/class/thermal/thermal_zone*/temp"):
            v = int(read(z, "0") or 0) / 1000
            best = max(best or 0, v)
    return round(best, 1) if best else None


def fans():
    out = []
    for f in glob.glob("/sys/class/hwmon/hwmon*/fan*_input"):
        v = int(read(f, "0") or 0)
        if v:
            out.append(v)
    return out


_cpu_prev = None


def cpu_usage():
    global _cpu_prev
    parts = [int(x) for x in read("/proc/stat").splitlines()[0].split()[1:]] if os.path.exists("/proc/stat") else []
    if not parts:
        return None
    idle, total = parts[3] + parts[4], sum(parts)
    res = None
    if _cpu_prev:
        di, dt = idle - _cpu_prev[0], total - _cpu_prev[1]
        res = round(100 * (1 - di / dt)) if dt else None
    _cpu_prev = (idle, total)
    return res


def mem():
    info = {}
    for line in read("/proc/meminfo").splitlines():
        k, _, v = line.partition(":")
        info[k] = int(v.split()[0]) * 1024 if v.split() else 0
    return {"total": info.get("MemTotal"), "available": info.get("MemAvailable")}


def status():
    up = float(read("/proc/uptime", "0").split()[0] or 0)
    du = shutil.disk_usage("/")
    st = {
        "name": settings.get("name"), "hostname": socket.gethostname(), "version": VERSION, "mock": MOCK,
        "uptime": up, "load": os.getloadavg() if hasattr(os, "getloadavg") else None, "cpu": cpu_usage(),
        "temp": cpu_temp(), "fans": fans(), "mem": mem(), "disk": {"total": du.total, "free": du.free},
        "kernel": platform.release(), "time": time.time(),
        "model": read("/sys/class/dmi/id/product_name") or read("/sys/class/dmi/id/board_name") or None,
        "bios": read("/sys/class/dmi/id/bios_version") or None,
        "cpu_model": next((l.split(":", 1)[1].strip() for l in read("/proc/cpuinfo").splitlines()
                           if l.startswith("model name")), None),
    }
    if MOCK:
        st.update(model="NUC6i7KYK", bios="KYSKLi70.86A.0074.2021.0331.1650", cpu_model="Intel(R) Core(TM) i7-6770HQ CPU @ 2.60GHz",
                  temp=st["temp"] or 47.0, fans=st["fans"] or [1850], hostname="avtest")
    return st


async def services():
    names = ["NetworkManager", "avahi-daemon", "lldpd", "iperf3", "ssh"]
    if MOCK:
        return [{"name": n, "active": True} for n in names]
    res = []
    for n in names:
        rc, out, _ = await run("systemctl", "is-active", n)
        res.append({"name": n, "active": out.strip() == "active"})
    return res


async def power(action):
    log.add("systeem", "Herstarten" if action == "reboot" else "Uitschakelen", tone="orange")
    if MOCK:
        return
    await asyncio.sleep(1)
    await run("systemctl", "reboot" if action == "reboot" else "poweroff")


async def restart_app():
    log.add("systeem", "App herstart")
    if MOCK:
        return
    await asyncio.sleep(0.5)
    os._exit(3)  # systemd start de dienst opnieuw


async def set_time(epoch):
    """Geen internet = geen NTP: de klok gelijkzetten met die van je gsm (voor correcte tijden in het logboek)."""
    if MOCK:
        return True
    rc, _, err = await run("date", "-s", f"@{int(epoch)}")
    if rc == 0:
        await run("hwclock", "--systohc")
        log.add("systeem", "Klok gelijkgezet met dit toestel")
    return rc == 0


async def set_name(name, hostname=None):
    settings.update(name=name.strip()[:40] or "AV Testpc")
    if hostname and not MOCK:
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,30}", hostname):
            raise ValueError("Hostnaam: enkel kleine letters, cijfers en -")
        await run("hostnamectl", "set-hostname", hostname)
        await run("systemctl", "restart", "avahi-daemon")
    log.add("systeem", f"Naam: {name}" + (f", hostnaam {hostname}" if hostname else ""))

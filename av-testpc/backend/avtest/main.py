# ---- Webserver: dashboard en API
# Start met:  python -m avtest            (op de NUC via systemd, poort 80)
#             AVTEST_MOCK=1 python -m avtest --port 8080   (proberen op een gewone pc)
import asyncio
import hashlib
import json
import os
import socket
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles

from . import VERSION, assets, patterns, tones
from .config import CACHE, MOCK, WEB, settings
from .modules import media, network, system
from .modules.audio import audio, outputs as audio_outputs, prepare_mixers
from .modules.dante import dante
from .modules.display import display
from .util import log, run

cache = {"lan": None, "ifs": [], "info_key": None, "videos_job": None}


# ---- infoscherm actueel houden

def info_rows():
    ifs = cache["ifs"]
    rows, url, qrs = [], None, []
    host = "avtest" if MOCK else socket.gethostname()
    rows.append(("Dashboard", f"http://{host}.local"))
    lan = next((i for i in ifs if i["name"] == cache["lan"]), None)
    if lan and lan["ipv4"]:
        ip = lan["ipv4"][0]["address"]
        rows.append(("LAN" + (f" ({lan['speed'] // 1000 if lan['speed'] >= 1000 else lan['speed']}"
                              f"{' Gbit/s' if lan['speed'] >= 1000 else ' Mbit/s'})" if lan.get("speed") else ""), ip))
        url = f"http://{ip}"
    elif lan:
        rows.append(("LAN", "geen kabel" if not lan["carrier"] else "geen IP-adres"))
    hs = next((i for i in ifs if i.get("method") == "hotspot"), None)
    h = settings.get("hotspot", {})
    if hs and hs["ipv4"]:
        rows.append(("Wifi-hotspot", f"{h.get('ssid')}  ·  {hs['ipv4'][0]['address']}"))
        qrs.append(("1. Verbind met de wifi", f"WIFI:T:WPA;S:{h.get('ssid')};P:{h.get('password')};;"))
        qrs.append(("2. Open het dashboard", f"http://{hs['ipv4'][0]['address']}"))
        url = url or f"http://{hs['ipv4'][0]['address']}"
    elif url:
        qrs.append(("Scan om het dashboard te openen", url))
    return rows, {"url": url, "qrs": qrs}


async def refresh_network():
    try:
        cache["ifs"] = await network.interfaces()
        cache["lan"] = network.lan_name(cache["ifs"])
    except Exception as e:  # nooit de server laten vallen om een netwerkfout
        log.add("systeem", f"Netwerkstatus lezen mislukt: {e}", tone="red")


async def background():
    while True:
        await refresh_network()
        rows, extra = info_rows()
        key = json.dumps([rows, extra, settings.get("name")])
        if key != cache["info_key"]:
            cache["info_key"] = key
            if display.current.get("kind") == "info":
                try:
                    await display.show_info(quiet=True)
                except Exception:
                    pass
        await asyncio.sleep(8)


@asynccontextmanager
async def lifespan(app):
    await refresh_network()
    display.info_rows = info_rows
    display.audio_hook = audio.stop  # een video met geluid neemt het over van een testsignaal
    await prepare_mixers()
    try:
        await display.show_info(quiet=True)
    except Exception as e:
        log.add("beeld", f"Scherm starten mislukt: {e}", tone="red")
    dante.start(lambda: cache["lan"])
    task = asyncio.create_task(background())
    log.add("systeem", f"AV Testpc {VERSION} gestart" + (" (voorbeeldmodus)" if MOCK else ""))
    yield
    task.cancel()


app = FastAPI(title="AV Testpc", version=VERSION, lifespan=lifespan, docs_url="/api/docs", redoc_url=None)


# ---- pincode (optioneel)

def pin_token():
    pin = settings.get("pin") or ""
    return hashlib.sha256(("avtest:" + pin).encode()).hexdigest()[:32] if pin else None


OPEN = {"/api/auth", "/api/hello"}


@app.middleware("http")
async def pin_guard(request: Request, call_next):
    tok = pin_token()
    if tok and request.url.path.startswith("/api/") and request.url.path not in OPEN:
        if request.cookies.get("avpin") != tok and request.headers.get("x-pin-token") != tok:
            return JSONResponse({"detail": "Pincode nodig"}, status_code=401)
    return await call_next(request)


@app.exception_handler(ValueError)
async def value_error(request, exc):
    return JSONResponse({"detail": str(exc)}, status_code=400)


@app.get("/api/hello")
async def hello():
    return {"name": settings.get("name"), "version": VERSION, "pin": bool(settings.get("pin")), "mock": MOCK}


@app.post("/api/auth")
async def auth(body: dict):
    tok = pin_token()
    if tok and hashlib.sha256(("avtest:" + str(body.get("pin", ""))).encode()).hexdigest()[:32] != tok:
        raise HTTPException(403, "Verkeerde pincode")
    r = JSONResponse({"ok": True, "token": tok})
    if tok:
        r.set_cookie("avpin", tok, max_age=3600 * 24 * 365, samesite="lax")
    return r


# ---- totaalstatus (het dashboard vraagt dit elke 2 seconden)

@app.get("/api/state")
async def state():
    lan = next((i for i in cache["ifs"] if i["name"] == cache["lan"]), None)
    snap = dante.snapshot()
    st = system.status()
    return {
        "time": time.time(), "name": settings.get("name"), "version": VERSION, "mock": MOCK,
        "system": {k: st[k] for k in ("hostname", "uptime", "temp", "cpu", "load", "mem", "model")},
        "display": await display.status(),
        "audio": await audio.status(),
        "network": {"lan": lan, "interfaces": cache["ifs"]},
        "dante": {"devices": len(snap["devices"]),
                  "leader": next((c["ip"] for c in snap["clocks"] if c["role"] == "leader" and c["version"] == 1), None)},
        "jobs": {"videos": cache["videos_job"]},
    }


# ---- beeld

def _conn_public(c):
    d = {k: v for k, v in c.items() if k != "edid_raw"}
    d["mode_options"] = display.mode_options(c)
    d["has_edid"] = bool(c.get("edid_raw"))
    return d


@app.get("/api/display")
async def display_info():
    conns = display.connectors()
    return {"connectors": [_conn_public(c) for c in conns], "active": display.pick_connector(conns),
            "status": await display.status(), "patterns": patterns.catalog(), "colors": patterns.QUICK_COLORS,
            "videos": display.builtin_videos(), "settings": {"connector": settings.get("display_connector"),
                                                             "mode": settings.get("display_mode")}}


@app.get("/api/display/thumb/{pid}.png")
async def display_thumb(pid: str, p: str = ""):
    if pid not in patterns.BY_ID:
        raise HTTPException(404)
    params = json.loads(p) if p else None
    path = await asyncio.to_thread(display.thumb, pid, params)
    return FileResponse(path, headers={"Cache-Control": "no-cache" if pid == "info" else "max-age=86400"})


@app.post("/api/display/pattern")
async def display_pattern(body: dict):
    return await display.show_pattern(body["id"], body.get("params"))


def _media_path(path):
    if not media.allowed(path) or not os.path.isfile(path):
        if not (MOCK and str(path).startswith("/demo/")):
            raise HTTPException(404, "Bestand niet gevonden")
    return path


@app.post("/api/display/video")
async def display_video(body: dict):
    vid = body.get("id") or ""
    if vid.startswith("builtin:"):
        v = next((x for x in display.builtin_videos() if x["id"] == vid), None)
        if not v:
            raise HTTPException(404)
        if not v["ready"]:
            raise HTTPException(409, "Deze testvideo is nog niet gemaakt (Systeem > Testvideo's maken)")
        return await display.show_video(v["path"], v["name"], loop=body.get("loop", True))
    path = _media_path(body.get("path"))
    return await display.show_video(path, Path(path).stem, loop=body.get("loop", True))


@app.post("/api/display/image")
async def display_image(body: dict):
    path = _media_path(body.get("path"))
    return await display.show_image(path, Path(path).stem)


@app.post("/api/display/stop")
async def display_stop():
    return await display.stop()


@app.post("/api/display/identify")
async def display_identify():
    asyncio.create_task(display.identify())
    return {"ok": True}


@app.post("/api/display/pause")
async def display_pause():
    return {"paused": await display.pause()}


@app.post("/api/display/seek")
async def display_seek(body: dict):
    await display.seek(body.get("position", 0))
    return {"ok": True}


@app.post("/api/display/mode")
async def display_mode(body: dict):
    settings.update(display_connector=body.get("connector", "auto"), display_mode=body.get("mode", "preferred"))
    ok = await display.restart()
    log.add("beeld", f"Uitgang {body.get('connector', 'auto')}, resolutie {body.get('mode', 'preferred')}",
            tone="blue" if ok else "red")
    return {"ok": ok, "status": await display.status()}


@app.get("/api/display/snapshot")
async def display_snapshot():
    path = await display.snapshot()
    if not path or not Path(path).exists():
        raise HTTPException(404, "Geen beeld")
    return FileResponse(path, headers={"Cache-Control": "no-store"})


@app.get("/api/display/poster")
async def display_poster(id: str = "", path: str = ""):
    """Stilstaand beeld van een video voor de tegels (eenmalig gemaakt met ffmpeg)."""
    if MOCK and path.startswith("/demo/"):
        return FileResponse(await asyncio.to_thread(patterns.render_file, "message", 480, 270,
                                                    {"text": Path(path).name, "bg": "#141a22", "fg": "#94a1b2"}))
    out = CACHE / "posters" / (hashlib.sha1((id + "|" + path).encode()).hexdigest()[:16] + ".jpg")
    if not out.exists():
        out.parent.mkdir(parents=True, exist_ok=True)
        if id.startswith("builtin:"):
            v = next((x for x in assets.VIDEOS if x["id"] == id[8:]), None)
            if not v:
                raise HTTPException(404)
            src = ["-f", "lavfi", "-ss", "0.4", "-i", v["v"]]
        else:
            _media_path(path)
            src = ["-ss", "3", "-i", path]
        rc, _, _ = await run("ffmpeg", "-y", "-loglevel", "error", *src, "-frames:v", "1", "-vf", "scale=480:-2",
                             "-q:v", "4", str(out), timeout=20)
        if rc != 0 or not out.exists():
            if not id and path:  # te korte video: eerste beeld
                await run("ffmpeg", "-y", "-loglevel", "error", "-i", path, "-frames:v", "1", "-vf", "scale=480:-2",
                          str(out), timeout=20)
            if not out.exists():
                raise HTTPException(404)
    return FileResponse(out, headers={"Cache-Control": "max-age=86400"})


@app.get("/api/display/edid/{name}.bin")
async def display_edid(name: str):
    c = next((c for c in display.connectors() if c["name"] == name and c.get("edid_raw")), None)
    if not c:
        raise HTTPException(404)
    return Response(bytes.fromhex(c["edid_raw"]), media_type="application/octet-stream",
                    headers={"Content-Disposition": f'attachment; filename="edid-{name}.bin"'})


@app.post("/api/display/make-videos")
async def make_videos(body: dict = None):
    if cache["videos_job"] and cache["videos_job"].get("running"):
        return cache["videos_job"]
    job = cache["videos_job"] = {"running": True, "current": None, "done": [], "errors": {}}

    async def go():
        for v in assets.VIDEOS:
            job["current"] = v["name"]
            ok, msg = await assets.make(v, force=bool((body or {}).get("force")))
            (job["done"].append(v["id"]) if ok else job["errors"].__setitem__(v["id"], msg))
        job.update(running=False, current=None)
        log.add("beeld", f"Testvideo's gemaakt: {len(job['done'])} ok, {len(job['errors'])} mislukt",
                tone="green" if not job["errors"] else "orange")
    asyncio.create_task(go())
    return job


# ---- geluid

@app.get("/api/audio")
async def audio_info():
    outs = await audio_outputs()
    return {"outputs": outs, "status": await audio.status(),
            "layouts": {k: [c[1] for c in v["channels"]] for k, v in tones.LAYOUTS.items()},
            "codes": {k: [c[0] for c in v["channels"]] for k, v in tones.LAYOUTS.items()}}


@app.post("/api/audio/play")
async def audio_play(body: dict):
    return await audio.play_signal(body)


@app.post("/api/audio/music")
async def audio_music(body: dict):
    items = []
    for p in body.get("paths", []):
        _media_path(p)
        items.append({"path": p, "title": Path(p).stem})
    return await audio.play_files(items, int(body.get("start", 0)), bool(body.get("loop", True)))


@app.post("/api/audio/stop")
async def audio_stop():
    return await audio.stop()


@app.post("/api/audio/pause")
async def audio_pause():
    return {"paused": await audio.pause()}


@app.post("/api/audio/next")
async def audio_next(body: dict):
    await audio.next(int(body.get("step", 1)))
    return {"ok": True}


@app.post("/api/audio/seek")
async def audio_seek(body: dict):
    await audio.seek(body.get("position", 0))
    return {"ok": True}


@app.post("/api/audio/volume")
async def audio_volume(body: dict):
    return {"volume": await audio.set_volume(body.get("volume", 80))}


@app.post("/api/audio/output")
async def audio_output(body: dict):
    await audio.set_output(body.get("id", "auto"))
    return await audio.status()


# ---- netwerk

@app.get("/api/network")
async def network_info():
    await refresh_network()
    return {"interfaces": cache["ifs"], "lan": cache["lan"], "lldp": await network.lldp(),
            "iperf": await network.iperf_status(), "hotspot": settings.get("hotspot")}


@app.post("/api/network/ip")
async def network_ip(body: dict):
    ok, msg = await network.set_ip(body["iface"], body["method"], body.get("address"), int(body.get("prefix") or 24),
                                   body.get("gateway") or None, [d for d in body.get("dns", []) if d])
    await refresh_network()
    return {"ok": ok, "message": msg}


@app.post("/api/network/hotspot")
async def network_hotspot(body: dict):
    ok, msg = await network.set_hotspot(bool(body.get("enabled", True)), str(body.get("ssid", "AV-TESTPC"))[:32],
                                        str(body.get("password", "")))
    return {"ok": ok, "message": msg}


@app.post("/api/network/ping")
async def network_ping(body: dict):
    return await network.ping(body["host"].strip(), body.get("count", 5))


@app.post("/api/network/traceroute")
async def network_trace(body: dict):
    return await network.traceroute(body["host"].strip())


@app.post("/api/network/dns")
async def network_dns(body: dict):
    return await network.dns(body["name"].strip())


@app.post("/api/network/ports")
async def network_ports(body: dict):
    ports = body.get("ports") or sorted(network.COMMON_PORTS)
    return await network.port_check(body["host"].strip(), ports)


@app.post("/api/network/scan")
async def network_scan(body: dict = None):
    return await network.scan((body or {}).get("iface"))


@app.post("/api/network/dhcp")
async def network_dhcp(body: dict = None):
    return await network.dhcp_test((body or {}).get("iface"))


# Snelheidstest tussen jouw toestel en de testpc (werkt zonder internet).
_blob = os.urandom(1 << 20)


@app.get("/api/speed/down")
async def speed_down(mb: int = 25):
    mb = max(1, min(mb, 500))

    async def gen():
        for _ in range(mb):
            yield _blob
    return StreamingResponse(gen(), media_type="application/octet-stream",
                             headers={"Cache-Control": "no-store", "Content-Length": str(mb << 20)})


@app.post("/api/speed/up")
async def speed_up(request: Request):
    t = time.monotonic()
    n = 0
    async for chunk in request.stream():
        n += len(chunk)
    return {"bytes": n, "seconds": time.monotonic() - t}


@app.get("/api/speed/ping")
async def speed_ping():
    return {"t": time.time()}


@app.post("/api/speed/result")
async def speed_result(body: dict):
    log.add("netwerk", f"Snelheidstest: ↓ {body.get('down', 0):.0f} Mbit/s, ↑ {body.get('up', 0):.0f} Mbit/s, "
            f"ping {body.get('ping', 0):.1f} ms", data=body, tone="blue")
    return {"ok": True}


# ---- Dante

@app.get("/api/dante")
async def dante_info():
    snap = dante.snapshot()
    lan = next((i for i in cache["ifs"] if i["name"] == cache["lan"]), None)
    return {**snap, "health": dante.health(snap, lan), "lan": lan}


# ---- media

@app.get("/api/media/{kind}")
async def media_list(kind: str):
    if kind not in media.EXT:
        raise HTTPException(404)
    return {"items": await media.library(kind), "disk": media.disk(), "usb": [m.name for m in media.usb_mounts()]}


@app.post("/api/media/upload")
async def media_upload(file: UploadFile = File(...)):
    return await media.save_upload(file)


@app.delete("/api/media")
async def media_delete(path: str):
    try:
        media.delete(path)
    except PermissionError as e:
        raise HTTPException(403, str(e))
    except FileNotFoundError:
        raise HTTPException(404)
    return {"ok": True}


@app.get("/api/media/file")
async def media_file(path: str):
    _media_path(path)
    if MOCK and path.startswith("/demo/"):
        return FileResponse(await asyncio.to_thread(patterns.render_file, "message", 480, 270, {"text": Path(path).name}))
    return FileResponse(path)


# ---- systeem

@app.get("/api/system")
async def system_info():
    return {"status": system.status(), "services": await system.services(), "settings": settings.public(),
            "videos": display.builtin_videos(), "job": cache["videos_job"]}


@app.post("/api/system/{action}")
async def system_action(action: str, body: dict = None):
    body = body or {}
    if action in ("reboot", "poweroff"):
        asyncio.create_task(system.power(action))
        return {"ok": True}
    if action == "restart":
        asyncio.create_task(system.restart_app())
        return {"ok": True}
    if action == "time":
        return {"ok": await system.set_time(body["epoch"])}
    if action == "name":
        await system.set_name(body.get("name", ""), body.get("hostname") or None)
        return {"ok": True}
    if action == "pin":
        pin = str(body.get("pin", "")).strip()
        if pin and not (pin.isdigit() and 4 <= len(pin) <= 8):
            raise HTTPException(400, "Pincode: 4 tot 8 cijfers")
        settings.update(pin=pin)
        log.add("systeem", "Pincode ingesteld" if pin else "Pincode verwijderd")
        r = JSONResponse({"ok": True, "token": pin_token()})
        if pin:
            r.set_cookie("avpin", pin_token(), max_age=3600 * 24 * 365, samesite="lax")
        return r
    raise HTTPException(404)


@app.get("/api/log")
async def log_list(limit: int = 200):
    return {"items": list(log.items)[-limit:][::-1]}


@app.delete("/api/log")
async def log_clear():
    log.clear()
    return {"ok": True}


# ---- snelle tests (presets)

@app.get("/api/presets")
async def presets_list():
    return {"items": settings.get("presets", [])}


@app.put("/api/presets")
async def presets_save(body: dict):
    items = body.get("items", [])
    settings.update(presets=items[:24])
    return {"items": settings.get("presets")}


@app.post("/api/presets/{pid}/run")
async def presets_run(pid: str):
    p = next((x for x in settings.get("presets", []) if x["id"] == pid), None)
    if not p:
        raise HTTPException(404)
    d, a = p.get("display"), p.get("audio")
    if d:
        if d.get("pattern"):
            await display.show_pattern(d["pattern"], d.get("params"))
        elif d.get("video"):
            await display_video({"id": d["video"]})
    if a:
        if a.get("kind") == "stop":
            await audio.stop()
        else:
            await audio.play_signal(a)
    log.add("systeem", f"Snelle test: {p['name']}", tone="blue")
    return {"ok": True}


# ---- testrapport

@app.get("/api/report")
async def report():
    await refresh_network()
    snap = dante.snapshot()
    lan = next((i for i in cache["ifs"] if i["name"] == cache["lan"]), None)
    return {"time": time.time(), "system": system.status(),
            "connectors": [_conn_public(c) for c in display.connectors()], "display": await display.status(),
            "audio_outputs": await audio_outputs(), "interfaces": cache["ifs"], "lldp": await network.lldp(),
            "dante": {**snap, "health": dante.health(snap, lan)}, "log": list(log.items)[-150:][::-1]}


# ---- het dashboard zelf

class Web(StaticFiles):
    async def get_response(self, path, scope):
        r = await super().get_response(path, scope)
        r.headers["Cache-Control"] = "no-cache"
        return r


app.mount("/", Web(directory=WEB, html=True), name="web")

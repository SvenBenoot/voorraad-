// ---- Scanner
// Los onderdeel: een barcode scannen en het nummer naar het klembord, om te plakken in Excel of waar dan ook.
// Elke code in beeld krijgt een kader; tik op het kader om die code te nemen (handig als er meerdere boven elkaar staan).
// Reeks = meerdere codes na elkaar, daarna alles in één keer kopiëren. Er wordt niets bewaard behalve de instellingen;
// de reeks staat enkel in het geheugen en is weg als je het onderdeel verlaat.
// Tekst (1.40, herwerkt in 1.41): een vak om tekst te typen, te plakken of met de tekstscan van het toestel in te vullen,
// of een foto laten lezen door de eigen lezer (op het toestel). De foto blijft enkel in het geheugen.
import { html, useEffect, useRef, useState } from '../../lib/preact-htm.js';
import { prefs } from '../store.js';
import { usePrefs, BrandBar, IconButton, Button, FilterChip, StatusBanner, Dialog, DialogButtons, toast } from '../ui.js';
import { Icon } from '../icons.js';
import { go } from '../router.js';
import { tones } from '../scanner.js';
import { makeCodeReader } from '../barcodes.js';
import { readText, warmUp, stopOcr } from '../ocr.js';

const KEEP_MS = 450;
const OCR_MAX = 2400; // langste zijde van een foto voor de tekstlezer // zo lang blijft een kader staan nadat de code uit beeld is
const OK_TONE = [1568];
const DUP_TONE = [440, 440];

/** Naar het klembord. Moet rechtstreeks vanuit een tik gebeuren, anders laten sommige toestellen het niet toe. */
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* oudere manier proberen */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Waar komt een punt van het camerabeeld op het scherm (beeld vult het vak, de randen vallen weg). */
function viewOf(video) {
  const vw = video.videoWidth, vh = video.videoHeight, ew = video.clientWidth, eh = video.clientHeight;
  if (!vw || !vh || !ew || !eh) return null;
  const s = Math.max(ew / vw, eh / vh);
  const cw = ew / s, ch = eh / s;
  return { s, crop: { x: (vw - cw) / 2, y: (vh - ch) / 2, w: cw, h: ch } };
}

export function ScannerScreen() {
  const p = usePrefs();
  const [series, setSeries] = useState(false);
  const [list, setList] = useState([]); // de reeks: enkel in het geheugen
  const [codes, setCodes] = useState([]); // kaders in beeld
  const [last, setLast] = useState(null); // { text, ok } laatste kopie (enkel)
  const [pending, setPending] = useState(null); // automatisch gevonden, maar kopiëren vraagt een tik
  const [flash, setFlash] = useState(null); // 'ok' | 'dup', even een gekleurde rand
  const [torch, setTorch] = useState(false);
  const [caps, setCaps] = useState({});
  const [zoom, setZoom] = useState(1);
  const [picked, setPicked] = useState(null); // tekstvenster: { text, line } (leeg = zelf typen of scannen)
  const [closeStill, setCloseStill] = useState(0); // telt op = foto weg, terug naar de camera
  const [photo, setPhoto] = useState(null); // gekozen foto om te lezen (enkel in het geheugen)
  const photoInput = useRef(null);
  const state = useRef({});
  state.current = { series, list, p };

  const signal = (kind) => {
    const s = state.current.p;
    if (s.bcSound) tones(kind === 'ok' ? OK_TONE : DUP_TONE);
    if (s.bcVibrate) { try { navigator.vibrate?.(kind === 'ok' ? 60 : [40, 60, 40]); } catch { /* niet overal */ } }
    setFlash({ kind, at: Date.now() });
  };

  // Een code nemen: in Reeks toevoegen (of melden dat ze er al in zit), anders kopiëren.
  // [tap] = vanuit een tik (dan mag kopiëren altijd); automatisch kan kopiëren mislukken, dan vragen we een tik.
  const take = (track, tap) => {
    const { series: inSeries, list: cur } = state.current;
    if (inSeries) {
      if (cur.includes(track.text)) { track.state = 'dup'; signal('dup'); return; }
      track.state = 'ok';
      setList([...cur, track.text]);
      signal('ok');
      return;
    }
    track.state = 'ok';
    const run = copy(track.text);
    if (tap) { setPending(null); setLast({ text: track.text }); signal('ok'); return; }
    run.then((ok) => {
      if (ok) { setPending(null); setLast({ text: track.text }); signal('ok'); }
      else { track.state = null; track.held = true; setPending(track.text); tones(OK_TONE); }
    });
  };

  const tapPending = () => {
    const text = pending;
    copy(text);
    setPending(null);
    setLast({ text });
    signal('ok');
  };

  // Gelezen tekst (eventueel aangepast) nemen: kopiëren, of in de reeks.
  const takeText = (raw) => {
    const text = raw.trim();
    if (!text) return;
    setPicked(null);
    if (series) {
      if (list.includes(text)) { signal('dup'); toast('Al gescand'); return; }
      setList([...list, text]);
    } else {
      copy(text);
      setPending(null);
      setLast({ text });
    }
    signal('ok');
    setCloseStill((n) => n + 1);
  };

  useEffect(() => () => { stopOcr(); }, []);

  const copyAll = () => {
    const text = list.join(p.bcJoin === 'TAB' ? '\t' : '\n');
    copy(text).then((ok) => toast(ok ? `${list.length === 1 ? '1 code' : list.length + ' codes'} gekopieerd` : 'Kopiëren lukte niet'));
  };
  const clearAll = () => {
    const keep = list;
    setList([]);
    toast('Reeks gewist', { label: 'Ongedaan maken', onClick: () => setList(keep) });
  };

  // Kader-kleur kort laten zien.
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 500);
    return () => clearTimeout(t);
  }, [flash]);

  const formats = { linear: p.bcLinear, qr: p.bcQr, matrix: p.bcMatrix };

  return html`<div class="screen scr-codes">
    <${BrandBar} title="Scanner">
      ${caps.torch && html`<${IconButton} icon=${torch ? 'i_flash_on' : 'i_flash_off'} label=${torch ? 'Zaklamp uit' : 'Zaklamp aan'}
        cls=${torch ? 'accent' : ''} onClick=${() => setTorch(!torch)} />`}
      <${IconButton} icon="i_settings" label="Instellingen" onClick=${() => go('/instellingen')} />
    <//>
    <div class="codes-top">
      <div class="seg" role="group" aria-label="Manier van scannen">
        <button type="button" class=${!series ? 'on' : ''} aria-pressed=${!series} onClick=${() => { setSeries(false); setPending(null); }}>Enkel</button>
        <button type="button" class=${series ? 'on' : ''} aria-pressed=${series}
          onClick=${() => { setSeries(true); setPending(null); setLast(null); }}>Reeks${list.length ? ' · ' + list.length : ''}</button>
      </div>
      <button type="button" class="codes-textbtn" aria-label="Tekst" onClick=${() => setPicked({ text: '' })}>
        <${Icon} name="textscan" size=${22} /><span>Tekst</span></button>
      <input ref=${photoInput} type="file" accept="image/*" capture="environment" hidden
        onChange=${(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (f) setPhoto({ file: f, at: Date.now() }); }} />
    </div>

    <${CodeCamera} mode=${series} formats=${formats} auto=${p.bcAuto} torch=${torch} zoom=${zoom} onCaps=${setCaps}
      codes=${codes} onCodes=${setCodes} onTake=${take} flash=${flash?.kind} onText=${setPicked} closeStill=${closeStill} photo=${photo}
      hold=${!!picked}
      zoomButton=${caps.zoom && html`<button type="button" class="codes-zoom" aria-label="Zoom"
        onClick=${(e) => { e.stopPropagation(); setZoom(nextZoom(zoom, caps.zoom)); }}>${zoom}×</button>`} />

    <div class="codes-bottom">
      ${series ? html`<${SeriesCard} list=${list} onRemove=${(i) => setList(list.filter((_, j) => j !== i))}
          onCopyOne=${(t) => copy(t).then((ok) => ok && toast('Gekopieerd'))} onCopyAll=${copyAll} onClear=${clearAll} join=${p.bcJoin} />`
        : pending ? html`<${StatusBanner} tone="blue" icon="i_copy" title="Tik om te kopiëren" text=${html`<span class="mono codes-num">${pending}</span>`}
            onClick=${tapPending} trailing=${html`<${Button} kind="primary" onClick=${(e) => { e.stopPropagation(); tapPending(); }}>Kopiëren<//>`} />`
        : last ? html`<${StatusBanner} tone="green" icon="i_check_circle" title="Gekopieerd" text=${html`<span class="mono codes-num">${last.text}</span>`} />`
        : html`<${StatusBanner} tone="gray" icon="barcode" title="Klaar om te scannen"
            text=${p.bcAuto ? 'Richt op een code.' : 'Tik op een code om ze te kopiëren.'} />`}
    </div>
    ${picked && html`<${TextDialog} key=${picked.text + '|' + (picked.line ?? '')} init=${picked} series=${series} onTake=${takeText}
      onDismiss=${() => setPicked(null)}
      onPhoto=${() => { warmUp(); setPicked(null); photoInput.current?.click(); }} />`}
  </div>`;
}

/**
 * Tekst nemen: typen, plakken, de tekstscan van het toestel gebruiken (menu van het vak), of een foto laten lezen.
 * Komt de tekst van een foto, dan kan je ze nakijken (O of 0, I of 1) of de hele regel nemen.
 */
function TextDialog({ init, series, onTake, onDismiss, onPhoto }) {
  const [value, setValue] = useState(init.text);
  const fromPhoto = !!init.text;
  const line = init.line && init.line !== init.text ? init.line : null;
  return html`<${Dialog} onDismiss=${onDismiss} sticky>
    <div class="dialog-body">
      <div class="card-title">${fromPhoto ? 'Gelezen tekst' : 'Tekst'}</div>
      <input class="codes-edit mono-in" type="text" value=${value} aria-label="Tekst" placeholder="Typ of scan tekst"
        autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done"
        onInput=${(e) => setValue(e.currentTarget.value)}
        onKeyDown=${(e) => { if (e.key === 'Enter' && value.trim()) onTake(value); }} />
      ${line && html`<div class="chip-row tight wrap">
        <${FilterChip} selected=${value === init.text} onClick=${() => setValue(init.text)}>Woord<//>
        <${FilterChip} selected=${value === line} onClick=${() => setValue(line)}>Hele regel<//>
      </div>`}
      <p class="small faint">${fromPhoto ? 'Kijk het na en pas aan waar nodig.' : 'Tip: tik nog eens in het vak en kies Tekst scannen.'}</p>
      <${Button} icon="camera_alt" onClick=${onPhoto}>${fromPhoto ? 'Andere foto…' : 'Foto lezen…'}<//>
    </div>
    <${DialogButtons}>
      <${Button} onClick=${onDismiss}>Annuleren<//>
      <${Button} kind="primary" icon=${series ? 'i_add' : 'i_copy'} disabled=${!value.trim()} onClick=${() => onTake(value)}>${series ? 'Toevoegen' : 'Kopiëren'}<//>
    <//>
  <//>`;
}

function nextZoom(z, cap) {
  const steps = [1, 2, 3, 5].filter((v) => v >= cap.min && v <= cap.max);
  if (!steps.length) return 1;
  const i = steps.indexOf(z);
  return steps[(i + 1) % steps.length];
}

/** De reeks: wat je al scande, met kopiëren (alles of één) en wissen. */
function SeriesCard({ list, onRemove, onCopyOne, onCopyAll, onClear, join }) {
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [list.length]);
  if (!list.length) {
    return html`<${StatusBanner} tone="gray" icon="i_checklist" title="Nog niets gescand"
      text=${join === 'TAB' ? 'Alles kopiëren zet de codes naast elkaar.' : 'Alles kopiëren zet de codes onder elkaar.'} />`;
  }
  return html`<div class="card codes-series">
    <div class="codes-list">
      ${list.map((t, i) => html`<div class="codes-row" key=${t}>
        <span class="codes-i">${i + 1}</span>
        <button type="button" class="codes-text mono" title="Kopiëren" onClick=${() => onCopyOne(t)}>${t}</button>
        <${IconButton} icon="i_close" size=${20} label="Weghalen" onClick=${() => onRemove(i)} />
      </div>`)}
      <div ref=${end}></div>
    </div>
    <div class="btn-row">
      <${Button} onClick=${onClear}>Wissen<//>
      <${Button} kind="primary" icon="i_copy" onClick=${onCopyAll}>Alles kopiëren<//>
    </div>
  </div>`;
}

/**
 * Camerabeeld met een kader rond elke code. Tik op een kader = die code nemen; tik ergens in het beeld als er
 * maar één code is = die nemen. [auto]: neemt zelf de code als er precies één in beeld is (één keer per keer in beeld).
 */
function CodeCamera({ mode, formats, auto, torch, zoom, onCaps, codes, onCodes, onTake, flash, zoomButton, onText, closeStill, photo, hold }) {
  const video = useRef(null);
  const tracks = useRef([]);
  const trackRef = useRef(null);
  const opts = useRef({});
  // Stilstaand beeld om tekst te lezen: { url, busy, words, failed }. Enkel in het geheugen.
  const [still, setStill] = useState(null);
  opts.current = { formats, auto, onCodes, onTake, paused: !!still, torch, zoom };
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  // [hold]: het tekstvak is open. Camera dan loslaten, zodat de tekstscan van het toestel ze kan gebruiken.
  useEffect(() => {
    if (hold) return undefined;
    let stopped = false;
    let stream;
    let timer;
    let nextId = 1;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('geen camera'), { name: 'NotSupported' });
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          // Full HD: kleine serienummers hebben veel pixels nodig.
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = video.current;
        v.srcObject = stream;
        await v.play().catch(() => {});
        const track = stream.getVideoTracks()[0];
        trackRef.current = track;
        const c = track.getCapabilities?.() ?? {};
        if (c.focusMode?.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
        onCaps({ torch: !!c.torch, zoom: c.zoom && c.zoom.max >= 2 ? { min: c.zoom.min, max: c.zoom.max } : null });
        // Na een herstart (tekstvak dicht, terug in de app): zaklamp en zoom zoals ze stonden.
        const o0 = opts.current;
        if (c.torch && o0.torch) track.applyConstraints({ advanced: [{ torch: true }] }).catch(() => {});
        if (c.zoom && o0.zoom !== 1) track.applyConstraints({ advanced: [{ zoom: o0.zoom }] }).catch(() => {});
        const reader = await makeCodeReader();
        const tick = async () => {
          if (stopped) return;
          const o = opts.current;
          try {
            const view = v.readyState >= 2 && !document.hidden && !o.paused ? viewOf(v) : null;
            if (view && (o.formats.linear || o.formats.qr || o.formats.matrix)) {
              const found = await reader.read(v, view.crop, o.formats);
              if (stopped) return;
              update(found, view);
            } else if (o.paused) {
              // tekst lezen: geen barcodes zoeken
            } else if (track.readyState === 'ended') {
              setAttempt((n) => n + 1); // camera viel weg (app even weg geweest): opnieuw starten
              return;
            }
          } catch { /* volgende beeld */ }
          timer = setTimeout(tick, 40);
        };
        tick();
      } catch (e) {
        setError(e?.name === 'NotAllowedError' ? 'denied' : 'failed');
      }
    })();

    // Nieuwe vondsten koppelen aan de kaders die er al waren (zelfde code, dichtstbij), zodat een kader rustig meebeweegt.
    function update(found, view) {
      const now = performance.now();
      const list = tracks.current;
      const { s, crop } = view;
      for (const f of found) {
        const box = { x: (f.x - crop.x) * s, y: (f.y - crop.y) * s, w: f.w * s, h: f.h * s };
        const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
        let best = null, dist = Infinity;
        for (const t of list) {
          if (t.text !== f.text || t.seen === now) continue;
          const d = Math.hypot(t.x + t.w / 2 - cx, t.y + t.h / 2 - cy);
          if (d < dist) { dist = d; best = t; }
        }
        if (best && dist < 200) {
          const k = 0.6; // naar de nieuwe plaats schuiven, niet springen
          best.x += (box.x - best.x) * k; best.y += (box.y - best.y) * k; best.w += (box.w - best.w) * k; best.h += (box.h - best.h) * k;
          best.seen = now; best.hits++;
        } else {
          list.push({ id: nextId++, text: f.text, kind: f.kind, ...box, seen: now, hits: 1, state: null });
        }
      }
      tracks.current = list.filter((t) => now - t.seen < KEEP_MS);
      const o = opts.current;
      // Automatisch: precies één code in beeld, minstens twee keer gezien (geen toevallige vondst), nog niet genomen.
      if (o.auto) {
        const live = tracks.current.filter((t) => now - t.seen < 200);
        if (live.length === 1 && live[0].hits >= 2 && !live[0].state && !live[0].held) o.onTake(live[0], false);
      }
      o.onCodes(tracks.current.map((t) => ({ ...t })));
    }

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      trackRef.current = null;
      tracks.current = [];
      onCodes([]);
    };
  }, [attempt, hold]);

  // Andere manier gekozen (Enkel/Reeks): wat in beeld staat, mag opnieuw genomen worden.
  useEffect(() => {
    for (const t of tracks.current) { t.state = null; t.held = false; }
    onCodes(tracks.current.map((x) => ({ ...x })));
  }, [mode]);

  // Terug naar de app na een andere app: camera kan gestopt zijn.
  useEffect(() => {
    const onVis = () => { if (!document.hidden && trackRef.current?.readyState === 'ended') setAttempt((n) => n + 1); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    const t = trackRef.current;
    if (t?.getCapabilities?.()?.torch) t.applyConstraints({ advanced: [{ torch }] }).catch(() => {});
  }, [torch]);
  useEffect(() => {
    const t = trackRef.current;
    if (t?.getCapabilities?.()?.zoom) t.applyConstraints({ advanced: [{ zoom }] }).catch(() => {});
  }, [zoom]);

  // ---- foto lezen
  // De foto (volle resolutie, enkel in het geheugen) tonen en op het toestel lezen; de woorden krijgen een kader.
  const stillRef = useRef(null);
  const readPhoto = async (file) => {
    const id = Date.now();
    const url = URL.createObjectURL(file);
    tracks.current = [];
    onCodes([]);
    setStill({ id, url, busy: true, words: [] });
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      // Grote foto's verkleinen: sneller, en scherp genoeg voor een label (getest tot 12 MP).
      const sc = Math.min(1, OCR_MAX / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * sc); canvas.height = Math.round(img.naturalHeight * sc);
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const words = await readText(canvas);
      setStill((st) => (st?.id === id ? { ...st, busy: false, iw: canvas.width, ih: canvas.height, words } : st));
    } catch {
      setStill((st) => (st?.id === id ? { ...st, busy: false, failed: true } : st));
    }
  };
  useEffect(() => { if (photo) readPhoto(photo.file); }, [photo]);
  useEffect(() => { if (closeStill) setStill(null); }, [closeStill]);
  // Foto uit het geheugen halen zodra ze niet meer getoond wordt.
  useEffect(() => () => { if (still?.url) URL.revokeObjectURL(still.url); }, [still?.url]);
  // Waar komt de foto in het vak: ingezoomd op het stuk met tekst (groter om op te tikken), anders heel de foto.
  const fit = (() => {
    const el = stillRef.current;
    if (!still?.iw || !el) return null;
    const ew = el.clientWidth, eh = el.clientHeight;
    let r = { x: 0, y: 0, w: still.iw, h: still.ih };
    if (still.words.length) {
      const x1 = Math.min(...still.words.map((w) => w.x)), y1 = Math.min(...still.words.map((w) => w.y));
      const x2 = Math.max(...still.words.map((w) => w.x + w.w)), y2 = Math.max(...still.words.map((w) => w.y + w.h));
      const m = Math.max(x2 - x1, y2 - y1) * 0.12;
      const x = Math.max(0, x1 - m), y = Math.max(0, y1 - m);
      r = { x, y, w: Math.min(still.iw, x2 + m) - x, h: Math.min(still.ih, y2 + m) - y };
    }
    const s = Math.min(ew / r.w, eh / r.h);
    return { s, ox: (ew - r.w * s) / 2 - r.x * s, oy: (eh - r.h * s) / 2 - r.y * s, iw: still.iw * s, ih: still.ih * s };
  })();

  const pick = (id) => {
    const t = tracks.current.find((x) => x.id === id);
    if (t) { onTake(t, true); onCodes(tracks.current.map((x) => ({ ...x }))); }
  };
  // Tik naast een kader: als er maar één code in beeld is, die nemen.
  const tapView = () => {
    if (tracks.current.length === 1) pick(tracks.current[0].id);
  };

  if (error) {
    return html`<div class="scanner scanner-error codes-cam">
      <div class="empty-icon"><${Icon} name="videocam_off" size=${32} /></div>
      <div class="empty-title">Geen toegang tot de camera</div>
      <div class="empty-text">${error === 'denied' ? 'Geef de app toegang tot de camera en probeer opnieuw.' : 'De camera kon niet starten.'}</div>
      <button type="button" class="btn btn-secondary" onClick=${() => { setError(null); setAttempt((n) => n + 1); }}><span>Opnieuw proberen</span></button>
    </div>`;
  }

  const multi = codes.length > 1;
  return html`<div class=${'scanner codes-cam' + (flash ? ' flash-' + flash : '')} onClick=${still ? null : tapView}>
    <video ref=${video} playsinline muted autoplay></video>
    ${still && html`<div class="codes-still" ref=${stillRef} onClick=${(e) => e.stopPropagation()}>
      <img src=${still.url} alt="" class=${fit ? 'placed' : ''}
        style=${fit ? `left:${fit.ox}px;top:${fit.oy}px;width:${fit.iw}px;height:${fit.ih}px` : null} />
      ${fit && still.words.map((w, i) => {
        const x = fit.ox + w.x * fit.s, y = fit.oy + w.y * fit.s, bw = w.w * fit.s, bh = w.h * fit.s, h = Math.max(bh + 6, 28);
        return html`<button type="button" key=${i} class=${'codes-word' + (w.likely ? ' likely' : '')}
          style=${`left:${x - 4}px;top:${y + bh / 2 - h / 2}px;width:${bw + 8}px;height:${h}px`}
          aria-label=${'Kiezen: ' + w.text} onClick=${() => onText({ text: w.text, line: w.line })}></button>`;
      })}
      ${still.busy ? html`<div class="codes-busy"><span class="spinner"></span>Tekst lezen…</div>`
        : html`<div class="codes-hint">${still.failed ? 'Tekst lezen lukte niet' : still.words.length ? 'Tik op het nummer' : 'Geen tekst gevonden'}</div>`}
      <button type="button" class="codes-close" aria-label="Terug naar de camera" onClick=${() => setStill(null)}><${Icon} name="i_close" size=${22} /></button>
    </div>`}
    <div class="codes-layer">
      ${codes.map((c) => {
        // Minstens een vingertop groot, ook voor een dunne barcode.
        const w = Math.max(c.w, 56), h = Math.max(c.h, 44);
        const x = c.x - (w - c.w) / 2, y = c.y - (h - c.h) / 2;
        return html`<button type="button" key=${c.id} class=${'codes-box' + (c.state ? ' ' + c.state : '')}
          style=${`left:${x}px;top:${y}px;width:${w}px;height:${h}px`} aria-label=${'Kopiëren: ' + c.text}
          onClick=${(e) => { e.stopPropagation(); pick(c.id); }}>
          <span class="codes-tag">${c.state === 'ok' ? html`<${Icon} name="i_check" size=${14} />` : c.state === 'dup' ? 'Al gescand · ' : ''}<span class="mono">${c.text}</span></span>
        </button>`;
      })}
    </div>
    ${!still && multi && !codes.some((c) => c.state) && html`<div class="codes-hint">Tik op de juiste code</div>`}
    ${!still && zoomButton}
  </div>`;
}

// ---- Scanner
// Los onderdeel: een barcode scannen en het nummer naar het klembord, om te plakken in Excel of waar dan ook.
// Elke code in beeld krijgt een kader; tik op het kader om die code te nemen (handig als er meerdere boven elkaar staan).
// Reeks = meerdere codes na elkaar, daarna alles in één keer kopiëren. De reeks zelf staat enkel in het geheugen.
// Geschiedenis (1.42, uit te zetten in Instellingen): elke scan met een eigen beschrijving, per dag, om later te kopiëren.
// Die wordt bewaard zoals de rest van de app (op het toestel en online), los van de andere onderdelen.
// Tekst (1.40, herwerkt in 1.41): een vak om tekst te typen, te plakken of met de tekstscan van het toestel in te vullen,
// of een foto laten lezen door de eigen lezer (op het toestel). De foto blijft enkel in het geheugen.
import { html, useEffect, useRef, useState } from '../../lib/preact-htm.js';
import { store, liveScans } from '../store.js';
import { usePrefs, useData, BrandBar, IconButton, Button, FilterChip, StatusBanner, Dialog, DialogButtons, ConfirmDialog, SearchField, SwipeRow, Footer,
  toast, plural, fmtDate } from '../ui.js';
import { Icon } from '../icons.js';
import { go } from '../router.js';
import { tones } from '../scanner.js';
import { makeCodeReader } from '../barcodes.js';
import { readImage, warmUp, stopOcr } from '../ocr.js';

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

let lastTab = 'scan'; // tabblad onthouden zolang de app open is

export function ScannerScreen() {
  const p = usePrefs();
  const d = useData();
  const [tab, setTabState] = useState(lastTab);
  const setTab = (t) => { lastTab = t; setTabState(t); };
  const [series, setSeries] = useState(false);
  const [list, setList] = useState([]); // de reeks: [{ text, id }] (id = regel in de geschiedenis)
  const [codes, setCodes] = useState([]); // kaders in beeld
  const [last, setLast] = useState(null); // { text, id } laatste kopie (enkel)
  const [pending, setPending] = useState(null); // automatisch gevonden, maar kopiëren vraagt een tik
  const [flash, setFlash] = useState(null); // 'ok' | 'dup', even een gekleurde rand
  const [torch, setTorch] = useState(false);
  const [caps, setCaps] = useState({});
  const [zoom, setZoom] = useState(1);
  const [picked, setPicked] = useState(null); // tekstvenster: { text, line } (leeg = zelf typen of scannen)
  const [editing, setEditing] = useState(null); // { id, focus } scan waarvan je de beschrijving wijzigt
  const [closeStill, setCloseStill] = useState(0); // telt op = foto weg, terug naar de camera
  const [photo, setPhoto] = useState(null); // gekozen foto om te lezen (enkel in het geheugen)
  const photoInput = useRef(null);
  const state = useRef({});
  state.current = { series, list, p };

  const scans = liveScans(d);
  const byId = new Map(scans.map((x) => [x.id, x]));
  const todo = scans.filter((x) => !x.copied).length;
  const showTabs = p.bcHistory || scans.length > 0;
  const onHistory = showTabs && tab === 'history';

  const signal = (kind) => {
    const s = state.current.p;
    if (s.scanSound) tones(kind === 'ok' ? OK_TONE : DUP_TONE);
    if (s.bcVibrate) { try { navigator.vibrate?.(kind === 'ok' ? 60 : [40, 60, 40]); } catch { /* niet overal */ } }
    setFlash({ kind, at: Date.now() });
  };

  // In de geschiedenis zetten (als die aan staat). Geeft de regel terug, of null.
  const remember = (text, opts) => (state.current.p.bcHistory ? store.addScan(text, opts).catch(() => null) : Promise.resolve(null));
  // Laatste kopie tonen en koppelen aan de regel in de geschiedenis (voor de beschrijving).
  const showLast = (text, opts) => {
    setPending(null);
    setLast({ text });
    remember(text, { copied: true, ...opts }).then((s) => s && setLast((l) => (l?.text === text ? { text, id: s.id } : l)));
  };
  // In de reeks zetten en koppelen aan de geschiedenis.
  const addToList = (text, opts) => {
    const item = { text, id: null };
    setList((l) => [...l, item]);
    remember(text, opts).then((s) => s && setList((l) => l.map((x) => (x === item ? { ...x, id: s.id } : x))));
  };

  // Een code nemen: in Reeks toevoegen (of melden dat ze er al in zit), anders kopiëren.
  // [tap] = vanuit een tik (dan mag kopiëren altijd); automatisch kan kopiëren mislukken, dan vragen we een tik.
  const take = (track, tap) => {
    const { series: inSeries, list: cur } = state.current;
    if (inSeries) {
      if (cur.some((x) => x.text === track.text)) { track.state = 'dup'; signal('dup'); return; }
      track.state = 'ok';
      addToList(track.text);
      signal('ok');
      return;
    }
    track.state = 'ok';
    const run = copy(track.text);
    if (tap) { showLast(track.text); signal('ok'); return; }
    run.then((ok) => {
      if (ok) { showLast(track.text); signal('ok'); }
      else {
        track.state = null; track.held = true; setPending(track.text); tones(OK_TONE);
        remember(track.text, { copied: false }); // al bewaren: ook als je niet tikt, staat hij in de geschiedenis
      }
    });
  };

  const tapPending = () => {
    const text = pending;
    copy(text);
    showLast(text);
    signal('ok');
  };

  // Gelezen of getypte tekst (eventueel aangepast) nemen: kopiëren, of in de reeks.
  const takeText = (raw, note = '') => {
    const text = raw.trim();
    if (!text) return;
    setPicked(null);
    if (series) {
      if (list.some((x) => x.text === text)) { signal('dup'); toast('Al gescand'); return; }
      addToList(text, { note });
    } else {
      copy(text);
      showLast(text, { note });
    }
    signal('ok');
    setCloseStill((n) => n + 1);
  };

  useEffect(() => () => { stopOcr(); }, []);

  const copyAll = () => {
    const text = list.map((x) => x.text).join(p.bcJoin === 'TAB' ? '\t' : '\n');
    copy(text).then((ok) => {
      toast(ok ? `${list.length === 1 ? '1 code' : list.length + ' codes'} gekopieerd` : 'Kopiëren lukte niet');
      if (ok) store.markScansCopied(list.map((x) => x.id).filter(Boolean));
    });
  };
  const copyOne = (x) => copy(x.text).then((ok) => {
    toast(ok ? 'Gekopieerd' : 'Kopiëren lukte niet');
    if (ok && x.id) store.markScansCopied([x.id]);
  });
  const clearAll = () => {
    const keep = list;
    setList([]);
    toast('Reeks gewist', { label: 'Ongedaan maken', onClick: () => setList(keep) });
  };
  // Code aangepast in het venster: ook in de reeks en bij de laatste kopie.
  const saved = (id, text) => {
    setList((l) => l.map((x) => (x.id === id ? { ...x, text } : x)));
    setLast((l) => (l?.id === id ? { ...l, text } : l));
  };

  // Kader-kleur kort laten zien.
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 500);
    return () => clearTimeout(t);
  }, [flash]);

  const formats = { linear: p.bcLinear, qr: p.bcQr, matrix: p.bcMatrix };
  const lastScan = last?.id ? byId.get(last.id) : null;
  const noteBtn = (id, note) => p.bcHistory && id && html`<${Button} cls="codes-notebtn" icon="i_edit"
    onClick=${(e) => { e.stopPropagation(); setEditing({ id, focus: 'note' }); }}>${note ? 'Wijzigen' : 'Beschrijving'}<//>`;

  return html`<div class=${'screen scr-codes' + (onHistory ? ' on-hist' : '')}>
    <${BrandBar} title="Scanner">
      ${!onHistory && caps.torch && html`<${IconButton} icon=${torch ? 'i_flash_on' : 'i_flash_off'} label=${torch ? 'Zaklamp uit' : 'Zaklamp aan'}
        cls=${torch ? 'accent' : ''} onClick=${() => setTorch(!torch)} />`}
      <${IconButton} icon="i_settings" label="Instellingen" onClick=${() => go('/instellingen')} />
    <//>
    ${showTabs && html`<div class="codes-tabs">
      <div class="seg proj-tabs" role="tablist">
        <button type="button" role="tab" aria-selected=${!onHistory} class=${!onHistory ? 'on' : ''} onClick=${() => setTab('scan')}>Scannen</button>
        <button type="button" role="tab" aria-selected=${onHistory} class=${onHistory ? 'on' : ''} onClick=${() => setTab('history')}>
          Geschiedenis${todo > 0 && html`<b class="tab-n" title="Nog niet gekopieerd">${todo}</b>`}</button>
      </div>
    </div>`}

    ${onHistory ? html`<${HistoryView} scans=${scans} join=${p.bcJoin} onEdit=${(id) => setEditing({ id })} />` : html`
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
      hold=${!!picked || !!editing}
      zoomButton=${caps.zoom && html`<button type="button" class="codes-zoom" aria-label="Zoom"
        onClick=${(e) => { e.stopPropagation(); setZoom(nextZoom(zoom, caps.zoom)); }}>${zoom}×</button>`} />

    <div class="codes-bottom">
      ${series ? html`<${SeriesCard} list=${list} byId=${byId} onRemove=${(i) => setList(list.filter((_, j) => j !== i))}
          onCopyOne=${copyOne} onCopyAll=${copyAll} onClear=${clearAll} join=${p.bcJoin}
          onEdit=${p.bcHistory ? (id) => setEditing({ id, focus: 'note' }) : null} />`
        : pending ? html`<${StatusBanner} tone="blue" icon="i_copy" title="Tik om te kopiëren" text=${html`<span class="mono codes-num">${pending}</span>`}
            onClick=${tapPending} trailing=${html`<${Button} kind="primary" onClick=${(e) => { e.stopPropagation(); tapPending(); }}>Kopiëren<//>`} />`
        : last ? html`<${StatusBanner} tone="green" icon="i_check_circle" title="Gekopieerd"
            text=${html`<span class="mono codes-num">${last.text}</span>${lastScan?.note && html`<span class="codes-note">${lastScan.note}</span>`}`}
            trailing=${noteBtn(last.id, lastScan?.note)} />`
        : html`<${StatusBanner} tone="gray" icon="barcode" title="Klaar om te scannen"
            text=${p.bcAuto ? 'Richt op een code.' : 'Tik op een code om ze te kopiëren.'} />`}
    </div>`}
    ${picked && html`<${TextDialog} key=${picked.text + '|' + (picked.line ?? '')} init=${picked} series=${series} withNote=${p.bcHistory}
      onTake=${takeText} onDismiss=${() => setPicked(null)}
      onPhoto=${() => { warmUp(); setPicked(null); photoInput.current?.click(); }} />`}
    ${editing && byId.get(editing.id) && html`<${ScanDialog} key=${editing.id} scan=${byId.get(editing.id)} focus=${editing.focus}
      onSaved=${saved} onDismiss=${() => setEditing(null)} />`}
  </div>`;
}

/**
 * Tekst nemen: typen, plakken, de tekstscan van het toestel gebruiken (menu van het vak), of een foto laten lezen.
 * Komt de tekst van een foto, dan kan je ze nakijken (O of 0, I of 1) of de hele regel nemen.
 */
function TextDialog({ init, series, withNote, onTake, onDismiss, onPhoto }) {
  const [value, setValue] = useState(init.text);
  const [note, setNote] = useState('');
  const fromPhoto = !!init.text;
  const line = init.line && init.line !== init.text ? init.line : null;
  const ok = () => { if (value.trim()) onTake(value, note.trim()); };
  return html`<${Dialog} onDismiss=${onDismiss} sticky>
    <div class="dialog-body">
      <div class="card-title">${fromPhoto ? 'Gelezen tekst' : 'Tekst'}</div>
      <input class="codes-edit mono-in" type="text" value=${value} aria-label="Tekst" placeholder="Typ of scan tekst"
        autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done"
        onInput=${(e) => setValue(e.currentTarget.value)}
        onKeyDown=${(e) => { if (e.key === 'Enter') ok(); }} />
      ${line && html`<div class="chip-row tight wrap">
        <${FilterChip} selected=${value === init.text} onClick=${() => setValue(init.text)}>Woord<//>
        <${FilterChip} selected=${value === line} onClick=${() => setValue(line)}>Hele regel<//>
      </div>`}
      <p class="small faint">${fromPhoto ? 'Kijk het na en pas aan waar nodig.' : 'Tip: tik nog eens in het vak en kies Tekst scannen.'}</p>
      ${withNote && html`<input class="codes-edit" type="text" value=${note} aria-label="Beschrijving" placeholder="Beschrijving (niet verplicht)"
        enterkeyhint="done" onInput=${(e) => setNote(e.currentTarget.value)} onKeyDown=${(e) => { if (e.key === 'Enter') ok(); }} />`}
      <${Button} icon="camera_alt" onClick=${onPhoto}>${fromPhoto ? 'Andere foto…' : 'Foto lezen…'}<//>
    </div>
    <${DialogButtons}>
      <${Button} onClick=${onDismiss}>Annuleren<//>
      <${Button} kind="primary" icon=${series ? 'i_add' : 'i_copy'} disabled=${!value.trim()} onClick=${ok}>${series ? 'Toevoegen' : 'Kopiëren'}<//>
    <//>
  <//>`;
}

/** Een scan uit de geschiedenis: beschrijving (en zo nodig de code) aanpassen. */
function ScanDialog({ scan, focus, onSaved, onDismiss }) {
  const [text, setText] = useState(scan.text);
  const [note, setNote] = useState(scan.note);
  const noteRef = useRef(null);
  useEffect(() => { if (focus === 'note') noteRef.current?.focus(); }, []);
  const save = () => {
    const t = text.trim();
    if (!t) return;
    store.editScan(scan.id, { text: t, note: note.trim() });
    onSaved?.(scan.id, t);
    onDismiss();
  };
  const enter = (e) => { if (e.key === 'Enter') save(); };
  return html`<${Dialog} onDismiss=${onDismiss} sticky>
    <div class="dialog-body">
      <div class="card-title">Scan</div>
      <label class="field"><span class="field-label">Code</span>
        <input class="codes-edit mono-in" type="text" value=${text} autocomplete="off" autocorrect="off" autocapitalize="characters"
          spellcheck="false" enterkeyhint="done" onInput=${(e) => setText(e.currentTarget.value)} onKeyDown=${enter} /></label>
      <label class="field"><span class="field-label">Beschrijving</span>
        <input ref=${noteRef} class="codes-edit" type="text" value=${note} placeholder="Bv. beamer zaal 2" enterkeyhint="done"
          onInput=${(e) => setNote(e.currentTarget.value)} onKeyDown=${enter} /></label>
      <p class="small faint">${fmtDate(scan.time)}</p>
    </div>
    <${DialogButtons}>
      <${Button} onClick=${onDismiss}>Annuleren<//>
      <${Button} kind="primary" disabled=${!text.trim()} onClick=${save}>Bewaren<//>
    <//>
  <//>`;
}

/** Naam van een dag: Vandaag, Gisteren, anders de datum. */
function dayLabel(t) {
  const d = new Date(t);
  const today = new Date();
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Vandaag';
  if (d.toDateString() === y.toDateString()) return 'Gisteren';
  const s = d.toLocaleDateString('nl-BE', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
const hhmm = (t) => new Date(t).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' });

/**
 * Geschiedenis: alles wat je scande, per dag. Tik = kopiëren; per dag alles in één keer kopiëren.
 * Kiezen: zelf scans aanvinken (ook over dagen heen) en enkel die kopiëren of verwijderen.
 * Een blauwe stip = nog niet gekopieerd (bv. gescand zonder dat je het meteen kon plakken).
 */
function HistoryView({ scans, join, onEdit }) {
  const [q, setQ] = useState('');
  const [onlyTodo, setOnlyTodo] = useState(false);
  const [ask, setAsk] = useState(null); // { label, items }: kiezen of de beschrijving mee moet
  const [askClear, setAskClear] = useState(false);
  const [sel, setSel] = useState(null); // aangevinkte scans (Set van ids), null = niet aan het kiezen
  const picking = !!sel;
  const toggle = (id) => setSel((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleDay = (items) => setSel((cur) => {
    const n = new Set(cur);
    const all = items.every((x) => n.has(x.id));
    for (const x of items) { if (all) n.delete(x.id); else n.add(x.id); }
    return n;
  });
  const todo = scans.filter((x) => !x.copied).length;
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = scans
    .filter((x) => (!onlyTodo || !x.copied) && words.every((w) => (x.text + ' ' + x.note).toLowerCase().includes(w)))
    .sort((a, b) => b.time - a.time);
  const groups = [];
  for (const x of shown) {
    const key = new Date(x.time).toDateString();
    if (groups.at(-1)?.key !== key) groups.push({ key, label: dayLabel(x.time), items: [] });
    groups.at(-1).items.push(x);
  }

  const copyOne = (x) => copy(x.text).then((ok) => {
    toast(ok ? 'Gekopieerd' : 'Kopiëren lukte niet');
    if (ok) store.markScansCopied([x.id]);
  });
  // In de volgorde van scannen (oudste eerst), zoals je ze in een lijst zou zetten.
  const copyGroup = (items, withNotes) => {
    const list = [...items].sort((a, b) => a.time - b.time);
    setSel(null);
    const text = withNotes ? list.map((x) => (x.note ? `${x.text}\t${x.note}` : x.text)).join('\n')
      : list.map((x) => x.text).join(join === 'TAB' ? '\t' : '\n');
    copy(text).then((ok) => {
      toast(ok ? `${plural(list.length, 'code', 'codes')} gekopieerd` : 'Kopiëren lukte niet');
      if (ok) store.markScansCopied(list.map((x) => x.id));
    });
  };
  // Met beschrijving of niet vragen, enkel als er een beschrijving bij is.
  const copyAsk = (label, items) => (items.some((x) => x.note) ? setAsk({ label, items }) : copyGroup(items, false));
  const chosen = picking ? scans.filter((x) => sel.has(x.id)) : [];
  const del = (ids, label) => {
    setSel(null);
    store.deleteScans(ids);
    toast(label, { label: 'Ongedaan maken', onClick: () => store.restoreScans(ids) });
  };

  if (!scans.length) {
    return html`<main class="content codes-hist"><div class="empty">
      <div class="empty-icon"><${Icon} name="i_history" size=${32} /></div>
      <div class="empty-title">Nog niets gescand</div>
      <div class="empty-text">Wat je scant, komt hier per dag.</div>
    </div></main>`;
  }
  return html`<main class="content codes-hist">
    ${scans.length > 6 && html`<${SearchField} value=${q} onInput=${setQ} hint="Zoeken op code of beschrijving" />`}
    <div class="hist-tools">
      ${todo > 0 ? html`<div class="chip-row tight">
        <${FilterChip} selected=${!onlyTodo} onClick=${() => setOnlyTodo(false)}>Alles<//>
        <${FilterChip} selected=${onlyTodo} onClick=${() => setOnlyTodo(true)}>Nog niet gekopieerd · ${todo}<//>
      </div>` : html`<span></span>`}
      <button type="button" class="link-btn hist-pick" onClick=${() => setSel(picking ? null : new Set())}>${picking ? 'Klaar' : 'Kiezen'}</button>
    </div>
    ${!shown.length && html`<p class="sub center">Niets gevonden.</p>`}
    ${groups.map((g) => html`<section class="hist-day" key=${g.key}>
      <div class="done-head">
        <div class="section">${g.label} · ${g.items.length}</div>
        ${picking ? html`<button type="button" class="link-btn hist-copy" onClick=${() => toggleDay(g.items)}>
            ${g.items.every((x) => sel.has(x.id)) ? 'Niets kiezen' : 'Alles kiezen'}</button>`
          : html`<button type="button" class="link-btn hist-copy" onClick=${() => copyAsk(g.label, g.items)}>
            <${Icon} name="i_copy" size=${18} />Kopiëren</button>`}
      </div>
      <div class="note-list">
        ${g.items.map((x) => {
          const on = picking && sel.has(x.id);
          const body = html`<span class="hist-code mono">${x.text}</span>${x.note && html`<span class="hist-note">${x.note}</span>`}`;
          const time = html`<span class="hist-time">${!x.copied && html`<i class="hist-dot" title="Nog niet gekopieerd"></i>`}${hhmm(x.time)}</span>`;
          if (picking) {
            return html`<div key=${x.id} class=${'hist-row picking' + (on ? ' on' : '')}>
              <button type="button" class="hist-main" role="checkbox" aria-checked=${on} onClick=${() => toggle(x.id)}>
                <span class=${'check' + (on ? ' on' : '')}>${on && html`<${Icon} name="i_check" size=${18} />`}</span>
                <span class="hist-body">${body}</span>
              </button>
              ${time}
            </div>`;
          }
          return html`<${SwipeRow} key=${x.id} onEdit=${() => onEdit(x.id)} onDelete=${() => del([x.id], 'Scan verwijderd')}>
            <div class=${'hist-row' + (x.copied ? '' : ' todo')}>
              <button type="button" class="hist-main" onClick=${() => copyOne(x)} aria-label=${'Kopiëren: ' + x.text}>${body}</button>
              ${time}
              <${IconButton} icon="i_edit" size=${20} label="Wijzigen" onClick=${() => onEdit(x.id)} />
            </div>
          <//>`;
        })}
      </div>
    </section>`)}
    ${!picking && html`<button type="button" class="link-btn danger hist-clear" onClick=${() => setAskClear(true)}>Geschiedenis wissen</button>`}
    ${ask && html`<${Dialog} onDismiss=${() => setAsk(null)}>
      <div class="dialog-body">
        <div class="card-title">${ask.label} kopiëren</div>
        <div class="hist-choice">
          <${Button} icon="i_copy" onClick=${() => { copyGroup(ask.items, false); setAsk(null); }}>Enkel codes<//>
          <${Button} kind="primary" icon="i_copy" onClick=${() => { copyGroup(ask.items, true); setAsk(null); }}>Codes met beschrijving<//>
        </div>
        <p class="small faint">Met beschrijving: twee kolommen in Excel.</p>
      </div>
      <${DialogButtons}><${Button} onClick=${() => setAsk(null)}>Annuleren<//><//>
    <//>`}
    ${askClear && html`<${ConfirmDialog} kind="danger" icon="i_delete" title="Geschiedenis wissen?"
      text=${plural(scans.length, 'scan verdwijnt', 'scans verdwijnen') + ' uit de geschiedenis.'} confirmLabel="Wissen"
      onConfirm=${() => { setAskClear(false); del(scans.map((x) => x.id), 'Geschiedenis gewist'); }} onDismiss=${() => setAskClear(false)} />`}
  </main>
  ${picking && html`<${Footer}>
    <${Button} icon="i_delete" disabled=${!chosen.length} onClick=${() => del(chosen.map((x) => x.id), plural(chosen.length, 'scan', 'scans') + ' verwijderd')}>Verwijderen<//>
    <${Button} kind="primary" icon="i_copy" disabled=${!chosen.length}
      onClick=${() => copyAsk(plural(chosen.length, 'scan', 'scans'), chosen)}>Kopiëren${chosen.length ? ' · ' + chosen.length : ''}<//>
  <//>`}`;
}

function nextZoom(z, cap) {
  const steps = [1, 2, 3, 5].filter((v) => v >= cap.min && v <= cap.max);
  if (!steps.length) return 1;
  const i = steps.indexOf(z);
  return steps[(i + 1) % steps.length];
}

/** De reeks: wat je al scande, met kopiëren (alles of één) en wissen. */
function SeriesCard({ list, byId, onRemove, onCopyOne, onCopyAll, onClear, join, onEdit }) {
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [list.length]);
  if (!list.length) {
    return html`<${StatusBanner} tone="gray" icon="i_checklist" title="Nog niets gescand"
      text=${join === 'TAB' ? 'Alles kopiëren zet de codes naast elkaar.' : 'Alles kopiëren zet de codes onder elkaar.'} />`;
  }
  return html`<div class="card codes-series">
    <div class="codes-list">
      ${list.map((x, i) => {
        const note = x.id ? byId.get(x.id)?.note : '';
        return html`<div class="codes-row" key=${x.text}>
          <span class="codes-i">${i + 1}</span>
          <button type="button" class="codes-text" title="Kopiëren" onClick=${() => onCopyOne(x)}>
            <span class="mono">${x.text}</span>${note && html`<span class="codes-note">${note}</span>`}</button>
          ${onEdit && x.id && html`<${IconButton} icon="i_edit" size=${20} label="Beschrijving" onClick=${() => onEdit(x.id)} />`}
          <${IconButton} icon="i_close" size=${20} label="Weghalen" onClick=${() => onRemove(i)} />
        </div>`;
      })}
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
      // Grote foto's verkleinen (sneller, en scherp genoeg voor een label) en rechtzetten als de tekst gedraaid ligt.
      const { canvas, words } = await readImage(img, OCR_MAX);
      // Tonen wat gelezen werd (rechtgezet), zodat de kaders juist op de tekst liggen.
      const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.9));
      const shown = blob ? URL.createObjectURL(blob) : url;
      setStill((st) => {
        if (st?.id !== id) { if (shown !== url) URL.revokeObjectURL(shown); return st; }
        return { ...st, url: shown, busy: false, iw: canvas.width, ih: canvas.height, words };
      });
    } catch {
      setStill((st) => (st?.id === id ? { ...st, busy: false, failed: true } : st));
    }
  };
  useEffect(() => { if (photo) readPhoto(photo.file); }, [photo]);
  useEffect(() => { if (closeStill) setStill(null); }, [closeStill]);
  // Foto uit het geheugen halen zodra ze niet meer getoond wordt.
  useEffect(() => () => { if (still?.url) URL.revokeObjectURL(still.url); }, [still?.url]);
  // Waar komt de foto in het vak: heel de foto, zo groot mogelijk.
  const fit = (() => {
    const el = stillRef.current;
    if (!still?.iw || !el) return null;
    const ew = el.clientWidth, eh = el.clientHeight;
    const s = Math.min(ew / still.iw, eh / still.ih);
    return { s, ox: (ew - still.iw * s) / 2, oy: (eh - still.ih * s) / 2, iw: still.iw * s, ih: still.ih * s };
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

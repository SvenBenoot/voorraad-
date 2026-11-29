// ---- Projecten › tabblad Racks (sinds 1.35)
// Per project één of meer racks (serverlokaal, vergaderzaal…). Je ziet een rack als een tekening met alle U's: op de
// gsm één kant tegelijk (voor/achter), op een breder scherm beide kanten naast elkaar, en op de pc ook de lijst met
// wat nog niet geplaatst is. De tekening past altijd op het scherm (geen eindeloos scrollen); met het vergrootglas
// worden de U's groter. Tik op een vrije U om iets te plaatsen, tik op een element voor de details, en versleep een
// element om het te verplaatsen (op de gsm: even vasthouden). Elke wijziging is één schrijfactie (één document per rack).
// Vorm en rekenwerk: racks.js. Afbeelding/PDF: rack-export.js.
import { html, useState, useRef, useEffect, useLayoutEffect } from '../../lib/preact-htm.js';
import { Icon } from '../icons.js';
import { store, collator } from '../store.js';
import { useData, IconButton, Button, SearchField, Dialog, DialogButtons, ConfirmDialog, Switch, plural, toast } from '../ui.js';
import { ShareDialog } from './settings.js';
import {
  rowsOf, rowName, findSame, words, hit, rowText, patchMap, portLabel, panelName, portUsed, parsePatch, inRange, isCidr, isIp, SORTS,
  switchLinks, switchOf, switchName,
} from '../clients.js';
import {
  TYPES, TYPE_KEYS, WIDTHS, FACES, RACK_SIZES, MAX_U, DEFAULT_U, faceLabel, otherFace, facesOf, topOf, check, findSpot, freeU, largestGap,
  occupancy, overlapping, sideOn, cellKey, uLabel, rangeLabel, placements, resize, elemId, SHELF_COLS, SHELF_WIDTHS, shelfLayout, shelfWidthLabel,
} from '../racks.js';
import { ViewRow, Field, RowDialog, IssuePill, copyText, openIp, deviceIcon, join, touch, isSwitch, switchCount } from './clients.js';
import { rackPng, rackPdf } from '../rack-export.js';
import { rackArt, looksFor, lookOf, autoLook, itemLook, lookLabel, PORT_SIZES, guessPorts, portsOf } from '../rack-art.js';

const HOLD_MS = 350; // vasthouden voor slepen op een aanraakscherm
const SLOP = 8; // zoveel px mag je vinger bewegen voor het slepen begint (anders is het scrollen)

/** Volgt een media query (bv. breed genoeg voor beide kanten naast elkaar). */
function useMedia(q) {
  const mq = window.matchMedia(q);
  const [on, setOn] = useState(mq.matches);
  useEffect(() => {
    const ch = () => setOn(mq.matches);
    mq.addEventListener('change', ch);
    return () => mq.removeEventListener('change', ch);
  }, [q]);
  return on;
}

/** Racks van een project, op naam (Rack 2 voor Rack 10). */
export const racksOf = (rows) => rows.filter((r) => r.kind === 'rack').sort(SORTS.rack[0].cmp);
const liveRack = (id) => store.data.clientRows.find((x) => x.id === id && x.kind === 'rack' && !x.deletedAt);

/** Elementen van een rack aanpassen met de nieuwste gegevens (niet met wat het scherm toevallig nog toont). */
function saveItems(rackId, fn) {
  const r = liveRack(rackId);
  if (!r) return Promise.resolve();
  return store.editRow(rackId, { items: fn(r.items) });
}

/** Gangbare hoogte voor een patchlat: tot 48 poorten 1U, meer = 2U. */
const panelH = (p) => (p && p.size > 48 ? 2 : 1);

/** VLAN waar een IP-adres in valt (volgens de IP-range van de VLAN's), of null. */
export function vlanOf(rows, ip) {
  if (!isIp(ip)) return null;
  return rows.find((x) => x.kind === 'vlan' && isCidr(x.ipRange) && x.ipRange.includes('/') && inRange(ip, x.ipRange)) ?? null;
}

/**
 * Wat er op een element staat: titel, ondertitel, icoon en de regel waar het naar verwijst.
 * missing = het toestel of de patchlat is verwijderd (het element blijft staan tot je het eruit haalt of terugzet).
 */
export function elInfo(el, byId, links) {
  const T = TYPES[el.type];
  if (el.type === 'device') {
    const r = byId.get(el.ref);
    if (!r) return { title: 'Verwijderd toestel', sub: '', icon: 'devices', missing: true };
    const what = join(r.brand, r.model);
    // Switch: welke poorten in gebruik zijn (Map poortnummer → toestel), als links ook de switches kent (linksOf).
    const swUsed = links?.sw && isSwitch(r) ? links.sw.get(r.id) ?? new Map() : null;
    return { title: r.zone || what || r.room || 'Toestel', sub: join(r.zone && what, r.ip), icon: deviceIcon(r), row: r, what, swUsed };
  }
  if (el.type === 'panel') {
    const p = byId.get(el.ref);
    if (!p) return { title: 'Verwijderde patchlat', sub: '', icon: T.icon, missing: true };
    const used = links ? p.ports.filter((_, i) => portUsed(p, i, links)).length : 0;
    return { title: panelName(p), sub: join(p.prefix && p.name ? '' : p.location, `${used}/${p.size} in gebruik`), icon: T.icon, row: p, used };
  }
  if (el.type === 'shelf') {
    const on = (el.refs ?? []).map((id) => byId.get(id)).filter(Boolean);
    return { title: el.label || 'Shelf', sub: on.map((r) => r.zone || join(r.brand, r.model) || 'Toestel').join(' · '), icon: T.icon, on };
  }
  return { title: el.label || T.label, sub: el.label ? T.label : '', icon: T.icon };
}

/** Tekst van een element om in te zoeken (met alle gegevens van het toestel of de patchlat erachter). */
function elText(el, byId) {
  const parts = [el.label, TYPES[el.type].label];
  const r = byId.get(el.ref);
  if (r) parts.push(rowText(r));
  for (const id of el.refs ?? []) { const x = byId.get(id); if (x) parts.push(rowText(x)); }
  return parts.join(' ');
}

// Per project: gekozen kant (gsm) en of de zoekbalk open staat; voor alle projecten: vergroot of passend.
const faceKept = new Map();
let zoomKept = null; // null = standaard: op de gsm groot, op de pc passend

// ---- het tabblad

/**
 * [sel] = id van het gekozen rack, [setUi] opent een venster (zie RackDialogs). [flash] = id van een element om
 * aan te wijzen (vanuit een toestel: "Toon in rack").
 */
export function RacksTab({ client, rows, sel, setSel, setUi, query, setQuery, flash, onFlashed, onDevice }) {
  const wide = useMedia('(min-width: 700px)');
  const side = useMedia('(min-width: 1180px)');
  const [face, setFaceState] = useState(faceKept.get(client.id) ?? 'front');
  const setFace = (f) => { faceKept.set(client.id, f); setFaceState(f); };
  const [zoom, setZoomState] = useState(() => zoomKept ?? !window.matchMedia('(min-width: 700px)').matches);
  const setZoom = (z) => { zoomKept = z; setZoomState(z); };
  const [searching, setSearching] = useState(!!query);
  const [fitH, setFitH] = useState(14);
  const frame = useRef(null);
  const bodies = useRef({});
  const drag = useRef(null);
  const blockClick = useRef(false);
  const [dragView, setDragView] = useState(null); // { id, face, u, h, w, ok, title }

  const racks = racksOf(rows);
  const rack = racks.find((r) => r.id === sel) ?? racks[0];
  const H = rack?.height ?? DEFAULT_U;

  // Hoogte van één U zodat het hele rack op het scherm past, tussen de kop en de knoppen onderaan. Lukt dat enkel met
  // heel kleine U's (gsm, groot rack), dan zo dat het past zodra je de kop wegscrolt: hoogstens één korte scroll.
  const measure = () => {
    const el = frame.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const bar = document.querySelector('.scr-client .bar')?.offsetHeight ?? 60;
    const foot = document.querySelector('.scr-client .footer')?.offsetHeight ?? 80;
    const heads = wide ? 30 : 0; // titels Voorkant / Achterkant
    const fits = Math.floor((window.innerHeight - top - foot - heads - 16) / H);
    const scrolled = Math.floor((window.innerHeight - bar - foot - heads - 24) / H);
    const next = Math.max(10, Math.min(30, fits >= 12 ? fits : Math.max(fits, scrolled)));
    setFitH((old) => (old === next ? old : next));
  };
  useLayoutEffect(measure);
  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  });
  // Groot: op de gsm 30 px per U (goed leesbaar, met tekening), op de pc 26 px. Passend: het hele rack in beeld.
  const bigH = wide ? 26 : 30;
  const canZoom = fitH < bigH - 3;
  const rowH = zoom && canZoom ? bigH : fitH;

  // Tijdens het slepen niet laten scrollen (gsm); moet een niet-passieve listener zijn.
  useEffect(() => {
    const stop = (e) => { if (drag.current?.active) e.preventDefault(); };
    const esc = (e) => { if (e.key === 'Escape' && drag.current?.active) { clearDrag(); setDragView(null); setTimeout(() => { blockClick.current = false; }, 400); } };
    window.addEventListener('touchmove', stop, { passive: false });
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('touchmove', stop); window.removeEventListener('keydown', esc); clearDrag(); };
  }, []);

  // Element aanwijzen: naar het rack ervan, de juiste kant, in beeld en even laten oplichten.
  useEffect(() => {
    if (!flash) return undefined;
    const owner = racks.find((r) => r.items.some((e) => e.id === flash));
    if (owner && owner.id !== rack?.id) { setSel(owner.id); return undefined; }
    const el = owner?.items.find((e) => e.id === flash);
    if (el && !wide && !facesOf(el).includes(face)) { setFace(el.face); return undefined; }
    const t0 = setTimeout(() => {
      const node = document.querySelector(`.rk-face[data-face="${wide ? el?.face : face}"] [data-el="${flash}"]`) ?? document.querySelector(`[data-el="${flash}"]`);
      if (node) { node.scrollIntoView({ block: 'center', behavior: 'smooth' }); node.classList.add('flash'); }
    }, 60);
    const t = setTimeout(() => { document.querySelectorAll('.rk-el.flash').forEach((n) => n.classList.remove('flash')); onFlashed?.(); }, 2700);
    return () => { clearTimeout(t0); clearTimeout(t); };
  }, [flash, rack?.id, face]);

  if (!rack) {
    return html`<div class="proj-empty"><${Icon} name="rack" size=${32} /><span>Nog geen racks</span>
      <${Button} icon="i_add" onClick=${() => setUi({ dlg: 'rack' })}>Rack toevoegen<//></div>`;
  }

  const byId = new Map(rows.map((r) => [r.id, r]));
  const links = linksOf(rows);
  const placed = placements(racks);
  const devices = rows.filter((r) => r.kind === 'device');
  const panels = rows.filter((r) => r.kind === 'panel');
  const loose = devices.filter((d) => !placed.has(d.id));
  const loosePanels = panels.filter((p) => !placed.has(p.id));
  const occ = occupancy(rack.items);
  const bad = overlapping(rack.items);

  // Zoeken: wat past, licht op; de rest wordt vaag. Per rack het aantal treffers.
  const ws = words(query);
  const hitsOf = (r) => (ws.length ? new Set(r.items.filter((e) => hit(ws, elText(e, byId))).map((e) => e.id)) : null);
  const hits = hitsOf(rack);

  // ---- slepen (element verplaatsen, of op de pc een toestel uit de lijst in het rack zetten)

  function clearDrag() {
    const d = drag.current;
    if (!d) return;
    clearTimeout(d.timer);
    document.body.classList.remove('sorting');
    window.removeEventListener('pointermove', d.move);
    window.removeEventListener('pointerup', d.up);
    window.removeEventListener('pointercancel', d.cancel);
    drag.current = null;
  }

  // Waar komt het element terecht bij deze positie van de muis of vinger?
  function targetOf(d, x, y) {
    const faces = Object.entries(bodies.current).filter(([, n]) => n);
    let best = null;
    for (const [f, n] of faces) {
      const r = n.getBoundingClientRect();
      const dist = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      if (!best || dist < best.dist) best = { f, r, dist };
    }
    // Ver naast het rack losgelaten: niets doen.
    if (!best || best.dist > 40 || y < best.r.top - 2 * rowH || y > best.r.bottom + 2 * rowH) return null;
    const cur = liveRack(rack.id) ?? rack;
    const h = Math.min(d.base.h, cur.height);
    const topIdx = Math.round((y - best.r.top - d.grab) / rowH); // 0 = bovenste U
    const u = Math.max(1, Math.min(cur.height - h + 1, cur.height - topIdx - h + 1));
    const w = d.base.w === 'full' ? 'full' : x < best.r.left + best.r.width / 2 ? 'left' : 'right';
    const cand = { ...d.base, face: best.f, u, h, w };
    return { cand, ok: check(cur, cand, d.base.id).ok };
  }

  function startDrag(e, base, title, grab) {
    if (e.button > 0 || drag.current) return;
    const mouse = e.pointerType === 'mouse';
    const d = { base, title, grab, id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, active: false };
    const show = () => { const t = targetOf(d, d.x, d.y); setDragView(t ? { ...t.cand, id: base.id, ok: t.ok, title } : { id: base.id, face: null }); };
    const activate = () => {
      d.active = true;
      blockClick.current = true;
      document.body.classList.add('sorting');
      if (!mouse) { try { navigator.vibrate?.(10); } catch { /* niet overal */ } }
      show();
    };
    d.move = (ev) => {
      if (ev.pointerId !== d.id) return;
      d.x = ev.clientX; d.y = ev.clientY;
      const far = Math.hypot(d.x - d.x0, d.y - d.y0);
      if (!d.active) {
        if (mouse && far > 4) activate();
        else if (!mouse && far > SLOP) clearDrag();
        return;
      }
      ev.preventDefault();
      show();
    };
    d.up = (ev) => {
      if (ev.pointerId !== d.id) return;
      const was = d.active;
      const t = was ? targetOf(d, d.x, d.y) : null;
      clearDrag();
      if (!was) return;
      setTimeout(() => { blockClick.current = false; }, 400);
      setDragView(null);
      if (!t) return;
      if (!t.ok) { toast('Daar is geen plaats'); return; }
      const c = t.cand;
      if (base.isNew) {
        const item = { ...c, id: elemId() };
        delete item.isNew;
        saveItems(rack.id, (items) => [...items, item]).then(() => toast('Geplaatst op ' + rangeLabel(liveRack(rack.id) ?? rack, item),
          { label: 'Wijzigen', onClick: () => setUi({ dlg: 'place', rackId: rack.id, elId: item.id }) }));
        return;
      }
      const old = rack.items.find((x) => x.id === base.id);
      if (old && old.u === c.u && old.face === c.face && old.w === c.w) return;
      saveItems(rack.id, (items) => items.map((x) => (x.id === base.id ? { ...x, u: c.u, face: c.face, w: c.w } : x)));
    };
    d.cancel = (ev) => {
      if (ev.pointerId !== d.id) return;
      const was = d.active;
      clearDrag();
      if (was) { setDragView(null); setTimeout(() => { blockClick.current = false; }, 400); }
    };
    if (!mouse) d.timer = setTimeout(activate, HOLD_MS);
    drag.current = d;
    window.addEventListener('pointermove', d.move, { passive: false });
    window.addEventListener('pointerup', d.up);
    window.addEventListener('pointercancel', d.cancel);
  }

  const onElDown = (e, el) => {
    const node = e.currentTarget.getBoundingClientRect();
    // Waar je het element vastnam (in px vanaf de bovenkant van het element), zodat het niet verspringt.
    startDrag(e, el, elInfo(el, byId, links).title, e.clientY - node.top);
  };
  const onNewDown = (e, kind, r) => {
    const base = { isNew: true, id: 'new', type: kind, ref: r.id, h: kind === 'panel' ? panelH(r) : 1, w: 'full', face: 'front', depth: TYPES[kind].depth, label: '' };
    startDrag(e, base, kind === 'panel' ? panelName(r) : (r.zone || join(r.brand, r.model) || 'Toestel'), rowH / 2);
  };
  // Pijltjes op het toetsenbord (pc): element één U hoger of lager.
  const onElKey = (e, el) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setUi({ dlg: 'view', rackId: rack.id, elId: el.id }); return; }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const u = el.u + (e.key === 'ArrowUp' ? 1 : -1);
    if (!check(rack, { ...el, u }, el.id).ok) return;
    saveItems(rack.id, (items) => items.map((x) => (x.id === el.id ? { ...x, u } : x)));
  };

  const openEl = (el) => { if (blockClick.current) return; setUi({ dlg: 'view', rackId: rack.id, elId: el.id }); };
  const openSlot = (u, f, w) => { if (blockClick.current) return; setUi({ dlg: 'place', rackId: rack.id, preset: { top: u, face: f, w } }); };

  const faces = wide ? ['front', 'back'] : [face];
  const free = (f) => freeU(rack, f, occ);
  const rackHits = (r) => (ws.length ? hitsOf(r).size : 0);

  return html`<div class=${'rk-tab' + (side ? ' with-side' : '')}>
    <div class="rk-main">
      <div class="card rk-head">
        <div class="rk-head-t">
          ${racks.length > 1 ? html`<label class="rk-which" title="Ander rack kiezen">
            <span class="card-title ellipsis">${rack.name || 'Rack'}</span><${Icon} name="i_chev_down" size=${20} cls="rk-down" />
            <select value=${rack.id} aria-label="Rack kiezen" onChange=${(e) => setSel(e.currentTarget.value)}>
              ${racks.map((r) => html`<option key=${r.id} value=${r.id}>${join(r.name || 'Rack', r.height + 'U', r.location)}</option>`)}
            </select>
          </label>` : html`<div class="card-title ellipsis">${rack.name || 'Rack'}</div>`}
          <div class="sub ellipsis">${join(rack.location, wide ? rack.height + 'U' : `${free(face)}/${rack.height}U vrij`, wide && rack.model)}</div>
        </div>
        <div class="rk-head-b">
          <${IconButton} icon="i_search" label="Zoeken in het rack" cls=${searching ? 'on' : ''} onClick=${() => { if (searching) setQuery(''); setSearching(!searching); }} />
          ${canZoom && html`<${IconButton} icon=${zoom ? 'i_fit' : 'i_zoom_in'} label=${zoom ? 'Passend tonen' : 'Groter tonen'} onClick=${() => setZoom(!zoom)} />`}
          <${IconButton} icon="i_share" label="Delen als afbeelding of PDF" onClick=${() => setUi({ dlg: 'export', rackId: rack.id })} />
          <${IconButton} icon="i_edit" label="Rack wijzigen" onClick=${() => setUi({ dlg: 'rack', rackId: rack.id })} />
        </div>
      </div>
      ${(searching || query) && html`<${SearchField} value=${query} onInput=${setQuery} hint="Zoek toestel, IP, serienummer…" />`}
      ${ws.length > 0 && html`<div class="small faint rk-found">
        <span>${hits.size ? plural(hits.size, 'treffer', 'treffers') + ' in dit rack' : 'Niets in dit rack'}</span>
        ${racks.filter((r) => r.id !== rack.id && rackHits(r) > 0).map((r) => html`<button type="button" key=${r.id} class="link-btn"
          onClick=${() => setSel(r.id)}>${r.name || 'Rack'}: ${rackHits(r)}</button>`)}
      </div>`}
      ${(!wide || (!side && (loose.length + loosePanels.length) > 0)) && html`<div class="rk-bar">
        ${!wide && html`<div class="seg rk-seg" role="group" aria-label="Kant">
          ${FACES.map((f) => html`<button type="button" key=${f.key} class=${face === f.key ? 'on' : ''} aria-pressed=${face === f.key}
            onClick=${() => setFace(f.key)}>${f.label}</button>`)}
        </div>`}
        <button type="button" class="rk-loose" onClick=${() => setUi({ dlg: 'loose', rackId: rack.id })} title="Nog niet in een rack">
          ${wide && html`<${Icon} name="devices" size=${18} />`}<span>${wide ? 'Niet geplaatst' : 'Niet in rack'}</span><b>${loose.length + loosePanels.length}</b>
        </button>
      </div>`}
      ${bad.size > 0 && html`<div class="banner tone-red">
        <span class="banner-icon"><${Icon} name="i_warning" size=${20} /></span>
        <span class="banner-body"><b>Elementen overlappen</b><span>Tik op een rood element om het te verplaatsen.</span></span>
      </div>`}
      <div class=${'rk-faces' + (wide ? ' two' : '')} ref=${frame}>
        ${faces.map((f) => html`<${RackFace} key=${f} rack=${rack} face=${f} rowH=${rowH} byId=${byId} links=${links} occ=${occ} bad=${bad}
          hits=${hits} title=${wide} free=${free(f)} gap=${largestGap(rack, f, occ)} dragView=${dragView && dragView.face === f ? dragView : null}
          dragging=${dragView?.id} bodyRef=${(n) => { bodies.current[f] = n; }} onEl=${openEl} onElDown=${onElDown} onElKey=${onElKey} onSlot=${openSlot}
          onSub=${(r) => { if (!blockClick.current) onDevice?.(r); }} />`)}
      </div>
    </div>
    ${side && html`<aside class="card rk-side">
      <div class="rk-side-h"><b>Niet geplaatst</b><span class="small faint">Sleep naar het rack of klik</span></div>
      <${LooseList} devices=${loose} panels=${loosePanels} near=${rack.location} placed=${placed}
        onPick=${(kind, r) => { if (!blockClick.current) setUi({ dlg: 'place', rackId: rack.id, preset: { type: kind, ref: r.id, face: 'front' } }); }}
        onDown=${onNewDown} onDevice=${onDevice} />
    </aside>`}
  </div>`;
}

/** Eén kant van een rack: rails met U-nummers, vrije U's (tik = plaatsen) en de elementen. */
function RackFace({ rack, face, rowH, byId, links, occ, bad, hits, title, free, gap, dragView, dragging, bodyRef, onEl, onElDown, onElKey, onSlot, onSub }) {
  const H = rack.height;
  // Breedte van het rack in pixels: de tekeningen worden op echte grootte gemaakt (dan blijven cirkels rond).
  const own = useRef(null);
  const [bw, setBw] = useState(0);
  useLayoutEffect(() => {
    const node = own.current;
    if (!node) return undefined;
    const upd = () => setBw((old) => (Math.abs(old - node.clientWidth) < 1 ? old : node.clientWidth));
    upd();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(upd);
    ro.observe(node);
    return () => ro.disconnect();
  }, []);
  const small = rowH < 13;
  const nums = [];
  for (let u = H; u >= 1; u--) {
    const n = uLabel(rack, u);
    nums.push(html`<span key=${u} class="rk-n">${rowH >= 11 || n % 2 === 1 ? n : ''}</span>`);
  }
  // Vrije plaatsen: een hele U, of de vrije helft naast een toestel van halve breedte.
  const slots = [];
  for (let u = H; u >= 1; u--) {
    const L = !occ.has(cellKey(face, u, 'left'));
    const R = !occ.has(cellKey(face, u, 'right'));
    if (!L && !R) continue;
    const w = L && R ? 'full' : L ? 'left' : 'right';
    const top = (H - u) * rowH;
    slots.push(html`<button type="button" key=${'s' + u} class=${'rk-slot w-' + w} style=${`top:${top}px;height:${rowH}px`}
      aria-label=${`U${uLabel(rack, u)} vrij, tik om te plaatsen`} onClick=${() => onSlot(u, face, w)}><span>+</span></button>`);
  }
  const els = rack.items.filter((e) => facesOf(e).includes(face));
  // Een kleine rand rond elk element, zodat twee elementen boven elkaar of naast elkaar los van elkaar staan.
  const box = (e) => `top:${(H - topOf(e)) * rowH + 1}px;height:${e.h * rowH - 2}px;`
    + (e.w === 'full' ? 'left:2px;right:2px' : sideOn(e, face) === 'left' ? 'left:2px;width:calc(50% - 3px)' : 'left:calc(50% + 1px);width:calc(50% - 3px)');
  return html`<section class="rk-face" data-face=${face} style=${`--rh:${rowH}px`}>
    ${title && html`<div class="rk-face-h"><b>${face === 'back' ? 'Achterkant' : 'Voorkant'}</b><span class="small faint">${free}U vrij${gap && gap < free ? ` · max. ${gap}U aaneen` : ''}</span></div>`}
    <div class="rk-frame">
      <div class="rk-rail" aria-hidden="true">${nums}</div>
      <div class=${'rk-body' + (small ? ' small' : '') + (hits ? ' searching' : '') + (dragging ? ' dragging' : '')} ref=${(nd) => { own.current = nd; bodyRef(nd); }} style=${`height:${H * rowH}px`}>
        ${slots}
        ${els.map((e) => {
          const rear = e.face !== face;
          const info = elInfo(e, byId, links);
          const cls = ['rk-el', 't-' + e.type, rear && 'rear', info.missing && 'missing', bad.has(e.id) && 'bad', hits && (hits.has(e.id) ? 'hit' : 'dim'),
            dragging === e.id && 'lifted', info.row?.issue === 'open' && 'issue', e.w !== 'full' && 'half'].filter(Boolean).join(' ');
          const px = e.h * rowH;
          const art = !rear && !info.missing && bw > 40 ? artFor(e, info, links, (e.w === 'full' ? bw - 4 : bw / 2 - 3), px - 2) : null;
          return html`<div key=${e.id + face} data-el=${e.id} class=${cls + (art ? ' art ' + (art.light ? 'plate-light' : 'plate-dark') : '')} style=${box(e)} role="button" tabIndex="0"
            title=${join(rangeLabel(rack, e), info.title, info.sub, rear && 'achterkant')}
            aria-label=${join(rangeLabel(rack, e), info.title, rear && 'vanaf de ' + faceLabel(e.face))}
            onPointerDown=${(ev) => onElDown(ev, e)} onClick=${() => onEl(e)} onKeyDown=${(ev) => onElKey(ev, e)}
            onContextMenu=${(ev) => ev.preventDefault()}>
            ${art ? html`<${ArtBody} e=${e} info=${info} px=${px} art=${art} onSub=${onSub} />` : html`<${ElBody} e=${e} info=${info} px=${px} rear=${rear} links=${links} />`}
          </div>`;
        })}
        ${dragView && html`<div class=${'rk-ghost' + (dragView.ok ? '' : ' no')} style=${box(dragView)}>
          <span class="ellipsis">${rangeLabel(rack, dragView)} · ${dragView.title}</span></div>`}
      </div>
      <div class="rk-rail right" aria-hidden="true"></div>
    </div>
  </section>`;
}

/** Koppelingen voor de tekeningen: patchpunten (Map "A12" → toestel) met .sw = toestellen per switch en poort. */
export function linksOf(rows) {
  const links = patchMap(rows);
  links.sw = switchLinks(rows);
  return links;
}

/** Poorten van een switch in gebruik (true/false per poort), voor de tekening; null als het geen switch-tekening is. */
export function switchPortsOpt(e, info) {
  if (e.type !== 'device' || !info.swUsed || lookOf(e, info.row) !== 'switch') return null;
  const n = Math.min(50, portsOf(info.row));
  return Array.from({ length: n }, (_, i) => info.swUsed.has(i + 1));
}

/** Toestellen op een plank met hun plaats, voor de tekening. */
export const shelfItems = (e, info) => shelfLayout(e).map((it) => ({ ...it, look: e.looks?.[it.id] ?? '', row: info.on?.find((r) => r.id === it.id) })).filter((it) => it.row);

/** Tekening van een element (zie rack-art.js), met de gegevens die ze nodig heeft. */
function artFor(e, info, links, w, hpx) {
  if (w < 24 || hpx < 6) return null;
  const opt = { named: true };
  if (e.type === 'panel' && info.row) opt.ports = info.row.ports.map((_, i) => portUsed(info.row, i, links));
  const sp = switchPortsOpt(e, info);
  if (sp) opt.ports = sp;
  if (e.type === 'shelf') opt.items = shelfItems(e, info);
  if ((e.type === 'blank' || e.type === 'cable') && !e.label) opt.named = false;
  return rackArt(e, info.row, w, hpx, opt);
}

/** Element met tekening: de frontplaat, met links de naam en op een plank de namen van de toestellen. */
function ArtBody({ e, info, px, art, onSub }) {
  const roomy = px >= 34;
  const { lx, lw } = art.plate;
  const p = e.type === 'panel' ? info.row : null;
  return html`<span class="rk-art" dangerouslySetInnerHTML=${{ __html: art.svg }}></span>
    ${lw > 0 && html`<span class="rk-plate" style=${`left:${lx}px;width:${lw}px`}>
      ${p ? html`<span class="rk-pline">${p.prefix ? html`<b class="rk-pre mono">${p.prefix}</b>` : null}<span class="rk-t ellipsis">${p.name || panelName(p)}</span></span>`
        : html`<span class="rk-t ellipsis">${e.type === 'shelf' ? e.label || 'Shelf' : info.title}</span>`}
      ${roomy && !p && e.type !== 'shelf' && info.sub && html`<span class="rk-s ellipsis">${info.sub}</span>`}
      ${roomy && p && html`<span class="rk-s ellipsis">${info.used}/${p.size} in gebruik</span>`}
    </span>`}
    ${art.boxes.map((b) => {
      const r = info.on.find((x) => x.id === b.id);
      if (!r) return null;
      const n = r.zone || join(r.brand, r.model) || 'Toestel';
      return html`<button type="button" key=${r.id} class=${'rk-box' + (b.top ? ' top' : '')} style=${`left:${b.x}px;width:${b.w}px` + (b.top ? `;--top:${b.top}px` : '')} title=${n} aria-label=${n}
        onClick=${(ev) => { ev.stopPropagation(); onSub?.(r); }}>
        ${b.lw > 0 && html`<span class=${'rk-boxname ellipsis' + (b.light ? '' : ' dark')} style=${`max-width:${b.lw}px`}>${n}</span>`}</button>`;
    })}
    ${info.row?.issue === 'open' && html`<${Icon} name="i_warning" size=${14} cls="rk-warn rk-warn-art" />`}`;
}

/** Inhoud van een element: icoon, titel en (als er plaats is) een tweede regel of de poorten van een patchlat. */
function ElBody({ e, info, px, rear, links }) {
  const roomy = px >= 30;
  if (rear) return html`<span class="rk-t ellipsis">${e.type === 'shelf' ? info.sub : info.title}</span>${roomy && html`<span class="rk-s">vanaf de ${faceLabel(e.face)}</span>`}`;
  const icon = px >= 17 && html`<${Icon} name=${info.icon} size=${Math.min(18, px - 6)} cls="rk-ic" />`;
  if (e.type === 'panel' && info.row) {
    const p = info.row;
    const perRow = Math.min(p.size, 24);
    const dots = px >= 15 && html`<span class="rk-ports" style=${`grid-template-columns:repeat(${perRow},1fr)`} aria-hidden="true">
      ${p.ports.map((_, i) => html`<i key=${i} class=${portUsed(p, i, links) ? 'on' : ''}></i>`)}</span>`;
    return html`${p.prefix ? html`<b class="rk-pre mono">${p.prefix}</b>` : null}<span class="rk-t ellipsis">${p.name || panelName(p)}</span>${dots}`;
  }
  if (e.type === 'shelf') {
    return html`${!info.on?.length && icon}${info.on?.length > 0 && html`<span class="rk-shelf">${info.on.map((r) => html`<span key=${r.id} class="rk-sd ellipsis">${r.zone || join(r.brand, r.model) || 'Toestel'}</span>`)}</span>`}`;
  }
  return html`${icon}<span class="rk-tt"><span class="rk-t ellipsis">${info.title}</span>${roomy && info.sub && html`<span class="rk-s ellipsis">${info.sub}</span>`}</span>
    ${info.row?.issue === 'open' && html`<${Icon} name="i_warning" size=${14} cls="rk-warn" />`}`;
}

// ---- lijst met wat nog niet in een rack zit

/** Toestellen per ruimte (die van de locatie van het rack eerst) en patchlatten. Op de pc ook te slepen. */
function LooseList({ devices, panels, near, onPick, onDown, autoFocus }) {
  const [q, setQ] = useState('');
  const ws = words(q);
  const nearKey = (near ?? '').trim().toLowerCase();
  const isNear = (r) => nearKey && [r.room, r.switchLoc, r.floor].some((t) => t && t.trim().toLowerCase() === nearKey);
  const list = devices.filter((r) => !ws.length || hit(ws, rowText(r)));
  const lats = panels.filter((p) => !ws.length || hit(ws, rowText(p)));
  const groups = new Map();
  for (const r of [...list].sort((a, b) => (isNear(b) - isNear(a)) || SORTS.device[0].cmp(a, b))) {
    const k = isNear(r) ? (near || 'Hier') : join(r.floor, r.room) || 'Zonder locatie';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const item = (kind, r) => {
    const what = join(r.brand, r.model);
    const titleT = kind === 'panel' ? panelName(r) : r.zone || what || r.room || 'Toestel';
    const sub = kind === 'panel' ? join(r.location, r.size + ' poorten') : join(r.zone && what, r.ip);
    return html`<button type="button" key=${r.id} class="rk-li" onClick=${() => onPick(kind, r)}
      onPointerDown=${onDown && !touch() ? (e) => onDown(e, kind, r) : null}>
      ${kind === 'panel' ? html`<span class="lat-badge mono">${r.prefix || '?'}</span>` : html`<span class="dev-ic"><${Icon} name=${deviceIcon(r)} size=${18} /></span>`}
      <span class="rk-li-t"><b class="ellipsis">${titleT}</b>${sub && html`<span class="small faint ellipsis">${sub}</span>`}</span>
      <${Icon} name="i_add" size=${18} cls="rk-li-add" />
    </button>`;
  };
  const none = !devices.length && !panels.length;
  return html`<div class="rk-loose-list">
    ${!none && html`<${SearchField} value=${q} onInput=${setQ} hint="Zoeken" />`}
    ${none ? html`<div class="sub center rk-none">Alles staat in een rack.</div>`
      : !list.length && !lats.length ? html`<div class="sub center rk-none">Niets gevonden.</div>` : html`<div class="rk-li-scroll">
      ${[...groups].map(([k, rs]) => html`<div key=${k} class="rk-lg"><div class="rk-lg-h">${k}<span>${rs.length}</span></div>${rs.map((r) => item('device', r))}</div>`)}
      ${lats.length > 0 && html`<div class="rk-lg"><div class="rk-lg-h">Patchlatten<span>${lats.length}</span></div>${lats.map((p) => item('panel', p))}</div>`}
    </div>`}
  </div>`;
  // autoFocus bewust niet gebruikt: op de gsm springt anders meteen het toetsenbord open.
}

// ---- vensters

/**
 * Alle vensters van het tabblad, op één plaats (de knoppen onderaan het scherm openen ze ook).
 * ui: { dlg: 'rack', rackId? } | { dlg: 'place', rackId, elId?, preset? } | { dlg: 'view', rackId, elId } |
 *     { dlg: 'loose', rackId } | { dlg: 'export', rackId }
 */
export function RackDialogs({ ui, setUi, client, setSel, onDevice, onPort, onPanel }) {
  if (!ui) return null;
  const close = () => setUi(null);
  if (ui.dlg === 'rack') return html`<${RackDialog} key=${ui.rackId ?? 'new'} client=${client} rackId=${ui.rackId} onDismiss=${close} onSaved=${(r) => r && setSel(r.id)} />`;
  if (ui.dlg === 'place') return html`<${PlaceDialog} key=${(ui.elId ?? 'new') + (ui.preset?.ref ?? '') + (ui.preset?.top ?? '')} client=${client} rackId=${ui.rackId}
    elId=${ui.elId} preset=${ui.preset} onDismiss=${close} />`;
  if (ui.dlg === 'view') return html`<${ElementView} key=${ui.elId} client=${client} rackId=${ui.rackId} elId=${ui.elId} onDismiss=${close}
    onEdit=${() => setUi({ dlg: 'place', rackId: ui.rackId, elId: ui.elId })} onDevice=${(r) => { close(); onDevice(r); }}
    onPort=${(id, i) => onPort(id, i)} onPanel=${(p) => { close(); onPanel(p); }} />`;
  if (ui.dlg === 'loose') return html`<${LooseDialog} client=${client} rackId=${ui.rackId} onDismiss=${close}
    onPick=${(kind, r) => setUi({ dlg: 'place', rackId: ui.rackId, preset: { type: kind, ref: r.id, face: faceKept.get(client.id) ?? 'front' } })} />`;
  if (ui.dlg === 'export') return html`<${ExportDialog} client=${client} rackId=${ui.rackId} onDismiss=${close} />`;
  return null;
}

function LooseDialog({ client, rackId, onDismiss, onPick }) {
  const data = useData();
  const rows = rowsOf(data, client.id);
  const placed = placements(racksOf(rows));
  const rack = rows.find((r) => r.id === rackId);
  return html`<${Dialog} onDismiss=${onDismiss} cls="rk-dialog">
    <div class="dialog-body">
      <div class="card-title">Nog niet in een rack</div>
      <${LooseList} devices=${rows.filter((r) => r.kind === 'device' && !placed.has(r.id))} panels=${rows.filter((r) => r.kind === 'panel' && !placed.has(r.id))}
        near=${rack?.location} onPick=${onPick} />
    </div>
    <${DialogButtons}><${Button} onClick=${onDismiss}>Sluiten<//><//>
  <//>`;
}

// ---- rack maken of wijzigen

function RackDialog({ client, rackId, onDismiss, onSaved }) {
  const data = useData();
  const rows = rowsOf(data, client.id);
  const rack = rackId ? rows.find((r) => r.id === rackId && r.kind === 'rack') : null;
  const racks = racksOf(rows);
  const [v, setV] = useState(() => {
    if (rack) return { name: rack.name, location: rack.location, model: rack.model, note: rack.note, height: String(rack.height), topDown: rack.topDown };
    // Eerste vrije naam: Rack 1, Rack 2…
    let n = racks.length + 1;
    while (racks.some((r) => r.name.trim().toLowerCase() === 'rack ' + n)) n++;
    return { name: 'Rack ' + n, location: '', model: '', note: '', height: String(DEFAULT_U), topDown: false };
  });
  const set = (k) => (x) => setV((o) => ({ ...o, [k]: x }));
  const [tried, setTried] = useState(false);
  const [ask, setAsk] = useState(null); // 'delete' | { lost }
  useEffect(() => { if (rackId && !rack) onDismiss(); }, [!rack]);
  if (rackId && !rack) return null;

  const h = parseInt(v.height, 10);
  const badH = !(h >= 1 && h <= MAX_U);
  const twin = findSame(rows, 'rack', 'name', v.name, rack?.id);
  const errName = !v.name.trim() ? 'Geef het rack een naam.' : twin ? 'Er is al een rack met deze naam.' : '';
  // Keuzes voor de locatie: ruimtes en switchlocaties van de toestellen, locaties van patchlatten en andere racks.
  const locs = [...new Set(rows.flatMap((r) => [r.kind === 'device' && r.room, r.kind === 'device' && r.switchLoc, r.kind === 'panel' && r.location,
    r.kind === 'rack' && r.location].filter((t) => t && t.trim())))].sort(collator.compare);
  const models = [...new Set(data.clientRows.filter((r) => r.kind === 'rack' && !r.deletedAt && r.model).map((r) => r.model))].sort(collator.compare);

  const save = async (ok = false) => {
    if (errName || badH) { setTried(true); return; }
    const out = { name: v.name.trim(), location: v.location.trim(), model: v.model.trim(), note: v.note.trim(), height: h, topDown: v.topDown };
    if (!rack) {
      const x = await store.addRow(client.id, 'rack', { ...out, items: [] });
      onDismiss();
      onSaved(x);
      toast('Rack bewaard');
      return;
    }
    let items = rack.items;
    if (h !== rack.height) {
      const res = resize({ ...rack, topDown: v.topDown }, h);
      if (res.lost.length && !ok) { setAsk({ lost: res.lost }); return; }
      items = res.items;
    }
    const before = { height: rack.height, topDown: rack.topDown, items: rack.items };
    const lost = rack.items.length - items.length;
    await store.editRow(rack.id, { ...out, items });
    onDismiss();
    if (lost) toast(plural(lost, 'element', 'elementen') + ' uit het rack', { label: 'Ongedaan maken', onClick: () => store.editRow(rack.id, before) });
  };

  if (ask === 'delete') {
    return html`<${ConfirmDialog} kind="danger" icon="i_delete" title=${(rack.name || 'Rack') + ' verwijderen?'}
      text="De toestellen en patchlatten blijven bestaan, maar staan dan niet meer in een rack." confirmLabel="Verwijderen"
      onDismiss=${() => setAsk(null)} onConfirm=${async () => {
        const id = rack.id;
        onDismiss();
        await store.deleteRows([id]);
        toast('Rack verwijderd', { label: 'Ongedaan maken', onClick: () => store.restoreRows([id]) });
      }} />`;
  }
  if (ask?.lost) {
    return html`<${ConfirmDialog} kind="warning" icon="i_warning" title="Kleiner rack?"
      text=${`${plural(ask.lost.length, 'element past', 'elementen passen')} niet meer en ${ask.lost.length === 1 ? 'gaat' : 'gaan'} uit het rack.`}
      confirmLabel="Toch bewaren" onDismiss=${() => setAsk(null)} onConfirm=${() => { setAsk(null); save(true); }} />`;
  }

  return html`<${Dialog} onDismiss=${onDismiss} cls="row-dialog" sticky>
    <div class="dialog-body">
      <div class="card-title">${rack ? 'Rack wijzigen' : 'Nieuw rack'}</div>
      <div class="fgrid">
        <${Field} f=${{ key: 'name', label: 'Naam', hint: 'bv. Rack 1' }} value=${v.name} onInput=${set('name')} error=${tried || twin ? errName : ''}
          autoFocus=${!rack && !touch()} />
        <${Field} f=${{ key: 'location', label: 'Locatie', hint: 'bv. Serverlokaal' }} value=${v.location} onInput=${set('location')}
          options=${locs} />
      </div>
      <div class="field">
        <span class="field-label">Hoogte</span>
        <div class="chip-wrap">
          ${RACK_SIZES.map((n) => html`<button type="button" key=${n} class=${'fchip' + (String(n) === v.height ? ' on' : '')} onClick=${() => set('height')(String(n))}>${n}U</button>`)}
          <input class=${'size-in mono-in' + (badH ? ' err' : '')} type="text" inputmode="numeric" aria-label="Andere hoogte" placeholder="Ander"
            value=${RACK_SIZES.includes(+v.height) && String(+v.height) === v.height ? '' : v.height}
            onFocus=${(e) => e.currentTarget.select()} onInput=${(e) => set('height')(e.currentTarget.value.replace(/\D/g, '').slice(0, 2))} />
        </div>
        ${badH && html`<span class="field-help tone-text-red" role="alert">Tussen 1 en ${MAX_U} U.</span>`}
      </div>
      <div class="field">
        <span class="field-label">Nummering</span>
        <div class="seg" role="group" aria-label="Nummering">
          <button type="button" class=${!v.topDown ? 'on' : ''} aria-pressed=${!v.topDown} onClick=${() => set('topDown')(false)}>U1 onderaan</button>
          <button type="button" class=${v.topDown ? 'on' : ''} aria-pressed=${v.topDown} onClick=${() => set('topDown')(true)}>U1 bovenaan</button>
        </div>
      </div>
      <div class="fgrid">
        <${Field} f=${{ key: 'model', label: 'Type', hint: 'bv. 19" 600 × 800 mm', wide: true }} value=${v.model} onInput=${set('model')}
          options=${models} />
        <${Field} f=${{ key: 'note', label: 'Opmerkingen', multiline: true, wide: true }} value=${v.note} onInput=${set('note')} />
      </div>
      ${rack && html`<${Button} kind="ghost" icon="i_delete" cls="danger-text align-start" onClick=${() => setAsk('delete')}>Rack verwijderen…<//>`}
    </div>
    <${DialogButtons}>
      <${Button} onClick=${onDismiss}>Annuleren<//>
      <${Button} kind="primary" onClick=${() => save()}>${rack ? 'Bewaren' : 'Maken'}<//>
    <//>
  <//>`;
}

// ---- element plaatsen of wijzigen

/** Standaardhoogte van een toestel volgens zijn tekening (een versterker of UPS is meestal 2U). */
const LOOK_H = { amp: 2, ups: 2, mixer: 3, drawer: 2 };

/** Uiterlijk: een regel met de huidige tekening; tik opent de keuze. */
function LookRow({ v, row, onOpen }) {
  const cur = lookOf(v, row);
  const own = v.look && v.look === cur;
  return html`<button type="button" class="rk-look-cur" onClick=${onOpen}>
    <span class="rk-look-img" dangerouslySetInnerHTML=${{ __html: rackArt({ ...v, id: 'preview', h: 1 }, row, 120, 26, { look: cur, named: false }).svg }}></span>
    <span class="rk-look-t"><span class="small faint ellipsis">Uiterlijk · ${own ? 'zelf gekozen' : 'automatisch'}</span><b class="ellipsis">${lookLabel(cur)}</b></span>
    <${Icon} name="i_chev_right" size=${18} />
  </button>`;
}

/** Venster met alle tekeningen voor deze soort element. */
function LookDialog({ v, row, onPick, onDismiss }) {
  const list = looksFor(v.type);
  const auto = autoLook({ ...v, look: '' }, row);
  const cur = v.look && list.some((x) => x.key === v.look) ? v.look : '';
  const el = { ...v, id: 'preview', h: 1 };
  return html`<${Dialog} onDismiss=${onDismiss} cls="row-dialog" sticky>
    <div class="dialog-body">
      <div class="card-title">Uiterlijk</div>
      <div class="rk-looks" role="radiogroup" aria-label="Uiterlijk">
        ${[{ key: '', label: 'Automatisch' }, ...list].map((l) => html`<button type="button" key=${l.key || 'auto'} role="radio" aria-checked=${cur === l.key}
          class=${'rk-look' + (cur === l.key ? ' on' : '')} onClick=${() => { onPick(l.key); onDismiss(); }}>
          <span class="rk-look-img" dangerouslySetInnerHTML=${{ __html: rackArt(el, row, 136, 24, { look: l.key || auto, named: false }).svg }}></span>
          <span class="ellipsis">${l.key ? l.label : 'Automatisch'}</span></button>`)}
      </div>
    </div>
    <${DialogButtons}><${Button} onClick=${onDismiss}>Annuleren<//><//>
  <//>`;
}

/** Aantal poorten van een switch kiezen. */
function PortChips({ value, guess, min = 0, onPick }) {
  return html`<div class="field">
    <span class="field-label">Aantal poorten</span>
    <div class="chip-wrap" role="group" aria-label="Aantal poorten">
      ${PORT_SIZES.map((n) => html`<button type="button" key=${n} class=${'fchip' + (value === n ? ' on' : '')} aria-pressed=${value === n}
        disabled=${n < min} onClick=${() => onPick(n)}>${n}</button>`)}
    </div>
    ${min > 0 ? html`<span class="field-help faint">Poort ${min} is in gebruik.</span>`
      : !value && guess ? html`<span class="field-help faint">Nu ${guess} (uit het model)</span>` : null}
  </div>`;
}
/** Hoogste poort in gebruik op switch [id] (0 = geen). */
const usedMax = (swl, id) => Math.max(0, ...(swl.get(id)?.keys() ?? []));

/** Gekozen toestel of patchlat als kaart; tik om een ander te kiezen. Niets gekozen: een duidelijke knop. */
function ChosenCard({ kind, row, placedText, onOpen, error }) {
  if (!row) {
    return html`<button type="button" class=${'rk-choose' + (error ? ' err' : '')} onClick=${onOpen}>
      <${Icon} name=${kind === 'panel' ? 'settings_ethernet' : 'devices'} size=${22} />
      <span>${kind === 'panel' ? 'Kies een patchlat' : 'Kies een toestel'}</span>
      <${Icon} name="i_chev_right" size=${18} />
    </button>`;
  }
  const what = join(row.brand, row.model);
  const t = kind === 'panel' ? panelName(row) : row.zone || what || row.room || 'Toestel';
  const sub = kind === 'panel' ? join(row.location, row.size + ' poorten') : join(row.zone && what, row.ip);
  return html`<button type="button" class="rk-chosen" onClick=${onOpen}>
    ${kind === 'panel' ? html`<span class="lat-badge mono">${row.prefix || '?'}</span>` : html`<span class="dev-ic"><${Icon} name=${deviceIcon(row)} size=${18} /></span>`}
    <span class="rk-li-t"><b class="ellipsis">${t}</b>${sub && html`<span class="small faint ellipsis">${sub}</span>`}
      ${placedText && html`<span class="small rk-moves ellipsis">${placedText}</span>`}</span>
    <span class="link-btn">Wijzigen</span>
  </button>`;
}

/** Lijst om uit te kiezen (toestellen of patchlatten), gegroepeerd. Het hele venster scrolt, geen lijst in een lijst. */
function PickDialog({ kind, rows, placed, rackId, near, value, multi, onPick, onNew, onDismiss }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(() => (multi ? value : value ? [value] : []));
  // Volgorde vastleggen bij het openen: anders springt een gekozen toestel naar boven terwijl je tikt.
  const [first] = useState(() => new Set(multi ? value : value ? [value] : []));
  const ws = words(q);
  const chosen = new Set(sel);
  const nearKey = (near ?? '').trim().toLowerCase();
  const isNear = (r) => !!nearKey && [r.room, r.switchLoc, r.floor, r.location].some((t) => t && t.trim().toLowerCase() === nearKey);
  const groupOf = (r) => (first.has(r.id) ? 'Gekozen' : placed.get(r.id) ? 'Al in een rack'
    : kind === 'panel' ? 'Niet geplaatst' : isNear(r) ? near : join(r.floor, r.room) || 'Zonder locatie');
  const rank = (r) => (first.has(r.id) ? 0 : placed.get(r.id) ? 3 : isNear(r) ? 1 : 2);
  const all = rows.filter((r) => r.kind === kind);
  const list = all.filter((r) => !ws.length || hit(ws, rowText(r)))
    .sort((a, b) => rank(a) - rank(b) || (kind === 'panel' ? collator.compare(a.prefix || '~', b.prefix || '~') : SORTS.device[0].cmp(a, b)));
  const where = (r) => {
    const pl = placed.get(r.id);
    if (!pl) return '';
    return (pl.rack.id === rackId ? 'Hier' : pl.rack.name || 'Rack') + ' · ' + (pl.shelf ? 'shelf ' : '') + rangeLabel(pl.rack, pl.el);
  };
  const tap = (r) => {
    if (!multi) { onPick(r.id); onDismiss(); return; }
    setSel(chosen.has(r.id) ? sel.filter((x) => x !== r.id) : [...sel, r.id]);
  };
  const option = (r) => {
    const on = chosen.has(r.id);
    const what = join(r.brand, r.model);
    const t = kind === 'panel' ? panelName(r) : r.zone || what || r.room || 'Toestel';
    const sub = kind === 'panel' ? join(r.location, r.size + ' poorten') : join(r.zone && what, r.ip);
    const w = where(r);
    return html`<button type="button" key=${r.id} role=${multi ? 'checkbox' : 'radio'} aria-checked=${on} class=${'rk-opt' + (on ? ' on' : '')} onClick=${() => tap(r)}>
      ${kind === 'panel' ? html`<span class="lat-badge mono">${r.prefix || '?'}</span>` : html`<span class="dev-ic"><${Icon} name=${deviceIcon(r)} size=${18} /></span>`}
      <span class="rk-li-t"><b class="ellipsis">${t}</b>${sub && html`<span class="small faint ellipsis">${sub}</span>`}</span>
      ${w && html`<span class="rk-where">${w}</span>`}
      <span class=${'rk-check' + (multi ? ' box' : '')}>${on && html`<${Icon} name="i_check" size=${16} />`}</span>
    </button>`;
  };
  const title = multi ? 'Toestellen op de shelf' : kind === 'panel' ? 'Kies een patchlat' : 'Kies een toestel';
  return html`<${Dialog} onDismiss=${onDismiss} cls="row-dialog rk-pickdlg" sticky>
    <div class="dialog-body">
      <div class="rk-pick-top">
        <div class="card-title">${title}</div>
        ${all.length > 6 && html`<${SearchField} value=${q} onInput=${setQ} hint=${kind === 'panel' ? 'Zoek patchlat' : 'Zoek toestel, IP, serienummer…'} />`}
      </div>
      <div class="rk-pick-list" role=${multi ? 'group' : 'radiogroup'}>
        ${all.length === 0 ? html`<div class="small faint rk-none">${kind === 'panel' ? 'Nog geen patchlatten.' : 'Nog geen toestellen.'}</div>`
          : list.length === 0 ? html`<div class="small faint rk-none">Niets gevonden.</div>`
          : list.map((r, i) => {
            const g = groupOf(r);
            const head = (i === 0 || groupOf(list[i - 1]) !== g) && html`<div key=${'h' + g} class="rk-lg-h">${g}</div>`;
            return html`${head}${option(r)}`;
          })}
      </div>
      <${Button} kind="ghost" icon="i_add" cls="align-start small-btn" onClick=${() => { if (multi) onPick(sel); onDismiss(); onNew(); }}>${kind === 'panel' ? 'Nieuwe patchlat' : 'Nieuw toestel'}<//>
    </div>
    <${DialogButtons}>
      <${Button} onClick=${onDismiss}>Annuleren<//>
      ${multi && html`<${Button} kind="primary" onClick=${() => { onPick(sel); onDismiss(); }}>Klaar${sel.length ? ` (${sel.length})` : ''}<//>`}
    <//>
  <//>`;
}

/** Plank: welke toestellen erop staan, waar en hoe breed. Tik op een toestel om het te kiezen, tik op een lege plaats om het daar te zetten. */
function ShelfEditor({ v, setV, byId, swp, setSwp, swl, onAdd }) {
  const lay = shelfLayout(v);
  const [selId, setSelId] = useState(null);
  const [lookId, setLookId] = useState(null); // venster Uiterlijk voor dit toestel
  const cur = lay.find((it) => it.id === selId) ?? null;
  // Een toestel op de shelf als los element, voor Uiterlijk (eigen keuze in v.looks).
  const devEl = (id) => ({ type: 'device', id, h: 1, w: 'full', look: v.looks?.[id] ?? '' });
  const setLook = (id, look) => {
    const looks = { ...(v.looks ?? {}) };
    if (look) looks[id] = look; else delete looks[id];
    setV({ ...v, looks });
  };
  const spotsOf = () => Object.fromEntries(lay.filter((it) => it.w > 0).map((it) => [it.id, [it.x, it.w]]));
  const occupied = (except) => {
    const used = Array(SHELF_COLS).fill(false);
    for (const it of lay) if (it.id !== except) for (let i = it.x; i < it.x + it.w; i++) used[i] = true;
    return used;
  };
  const fits = (id, x, w) => { const used = occupied(id); return x >= 0 && x + w <= SHELF_COLS && used.slice(x, x + w).every((u) => !u); };
  // Dichtste plaats voor breedte [w] bij [x]; null als het nergens past.
  const nearX = (id, w, x) => {
    for (let d = 0; d <= SHELF_COLS; d++) for (const c of d ? [x - d, x + d] : [x]) if (fits(id, c, w)) return c;
    return null;
  };
  const put = (id, x, w) => setV({ ...v, spots: { ...spotsOf(), [id]: [x, w] } });
  const setWidth = (it, w) => { const x = nearX(it.id, w, it.w ? it.x : 0); if (x != null) put(it.id, x, w); };
  const move = (it, d) => { if (fits(it.id, it.x + d, it.w)) put(it.id, it.x + d, it.w); };
  const remove = (id) => {
    const spots = spotsOf();
    delete spots[id];
    const looks = { ...(v.looks ?? {}) };
    delete looks[id];
    setV({ ...v, refs: v.refs.filter((x) => x !== id), spots, looks });
    if (selId === id) setSelId(null);
  };
  const tapStrip = (ev) => {
    if (!cur) return;
    const r = ev.currentTarget.getBoundingClientRect();
    const col = Math.floor(((ev.clientX - r.left) / r.width) * SHELF_COLS);
    const w = cur.w || 3;
    const x = nearX(cur.id, w, Math.max(0, Math.min(SHELF_COLS - w, col - Math.floor(w / 2))));
    if (x != null) put(cur.id, x, w);
  };
  const freeCols = SHELF_COLS - lay.reduce((s, it) => s + it.w, 0);
  const name = (r) => (r ? r.zone || join(r.brand, r.model) || 'Toestel' : 'Verwijderd toestel');
  const sideText = (it) => (!it.w ? 'Geen plaats meer' : it.w === SHELF_COLS ? 'volle breedte' : `${shelfWidthLabel(it.w)} · ${it.x === 0 ? 'links' : it.x + it.w === SHELF_COLS ? 'rechts' : 'midden'}`);
  return html`<div class="rk-shelf-ed">
    <div class="rk-shelf-strip" onClick=${tapStrip} role="group" aria-label="Shelf">
      ${lay.filter((it) => it.w > 0).map((it) => html`<button type="button" key=${it.id} class=${'rk-sb' + (it.id === selId ? ' on' : '')}
        style=${`left:${(it.x / SHELF_COLS) * 100}%;width:${(it.w / SHELF_COLS) * 100}%`}
        onClick=${(e) => { e.stopPropagation(); setSelId(it.id === selId ? null : it.id); }}><span class="ellipsis">${name(byId.get(it.id))}</span></button>`)}
      ${!lay.length && html`<span class="rk-sb-empty">Nog niets op de shelf</span>`}
    </div>
    <div class="small faint">${!lay.length ? '' : freeCols > 0 ? `Nog ${shelfWidthLabel(freeCols)} vrij${cur ? ' · tik op een lege plaats om het toestel te verzetten' : ''}` : 'Shelf vol'}</div>
    ${lay.length > 0 && html`<div class="rk-srs">
      ${lay.map((it) => {
        const r = byId.get(it.id);
        const on = it.id === selId;
        const sw = r && (isSwitch(r) || itemLook({ look: v.looks?.[it.id], row: r }) === 'switch');
        return html`<div key=${it.id} class=${'rk-sr' + (on ? ' on' : '')}>
          <div class="rk-sr-row">
            <button type="button" class="rk-sr-head" aria-expanded=${on} onClick=${() => setSelId(on ? null : it.id)}>
              <span class="dev-ic"><${Icon} name=${r ? deviceIcon(r) : 'devices'} size=${18} /></span>
              <span class="rk-li-t"><b class="ellipsis">${name(r)}</b><span class=${'small ' + (it.w ? 'faint' : 'tone-text-red')}>${sideText(it)}</span></span>
              <${Icon} name="i_chev_down" size=${18} cls=${on ? 'flip' : ''} />
            </button>
            <${IconButton} icon="i_close" label="Van de shelf halen" onClick=${() => remove(it.id)} />
          </div>
          ${on && html`<div class="rk-sr-body">
            <div class="field">
              <span class="field-label">Breedte</span>
              <div class="chip-wrap" role="group" aria-label="Breedte">
                ${SHELF_WIDTHS.map((x) => {
                  const ok = nearX(it.id, x.w, it.w ? it.x : 0) != null;
                  return html`<button type="button" key=${x.w} class=${'fchip' + (it.w === x.w ? ' on' : '')} disabled=${!ok} aria-pressed=${it.w === x.w}
                    onClick=${() => setWidth(it, x.w)}>${x.label}</button>`;
                })}
              </div>
            </div>
            ${it.w > 0 && it.w < SHELF_COLS && html`<div class="field">
              <span class="field-label">Plaats op de shelf</span>
              <div class="rk-stepper">
                <${IconButton} icon="i_back" label="Naar links" onClick=${() => move(it, -1)} />
                <b>${it.x === 0 ? 'Links' : it.x + it.w === SHELF_COLS ? 'Rechts' : 'Midden'}</b>
                <${IconButton} icon="i_back" cls="rot-right" label="Naar rechts" onClick=${() => move(it, 1)} />
              </div>
            </div>`}
            ${r && html`<${LookRow} v=${devEl(it.id)} row=${r} onOpen=${() => setLookId(it.id)} />`}
            ${sw && html`<${PortChips} value=${swp[it.id] ?? r.swPorts} guess=${guessPorts(r) ?? 24} min=${usedMax(swl, it.id)} onPick=${(n) => setSwp({ ...swp, [it.id]: n })} />`}
          </div>`}
        </div>`;
      })}
    </div>`}
    <${Button} icon="i_add" cls="align-start" onClick=${onAdd}>${lay.length ? 'Toestellen kiezen' : 'Toestellen op de shelf zetten'}<//>
    ${lookId && byId.get(lookId) && html`<${LookDialog} v=${devEl(lookId)} row=${byId.get(lookId)} onPick=${(look) => setLook(lookId, look)} onDismiss=${() => setLookId(null)} />`}
  </div>`;
}

/**
 * Een toestel staat standaard over de volle diepte. Tik je op een vrije plaats waar dat niet kan omdat de andere kant
 * daar bezet is, maar wel zonder volle diepte, dan zonder volle diepte (je kunt het nog aanzetten).
 */
function shallowIfNeeded(rack, n, u) {
  if (!n.depth || u < 1) return;
  if (!check(rack, { ...n, u }).ok && check(rack, { ...n, u, depth: false }).ok) n.depth = false;
}

/** Kort klein rack in het venster: waar het element komt. Tik om de plaats te kiezen. */
function MiniRack({ rack, cand, except, ok, onPick }) {
  const H = rack.height;
  const rh = Math.max(4, Math.min(12, Math.floor(232 / H)));
  const face = cand.face;
  const others = rack.items.filter((e) => e.id !== except && facesOf(e).includes(face));
  const box = (e) => `top:${(H - topOf(e)) * rh}px;height:${e.h * rh}px;` + (e.w === 'full' ? 'left:0;right:0' : sideOn(e, face) === 'left' ? 'left:0;width:50%' : 'left:50%;width:50%');
  const pick = (ev) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const idx = Math.floor((ev.clientY - r.top) / rh); // 0 = bovenste U
    onPick(H - Math.max(0, Math.min(H - 1, idx)));
  };
  return html`<div class="rk-mini" style=${`height:${H * rh}px`} onClick=${pick} role="img" aria-label="Plaats in het rack">
    ${others.map((e) => html`<i key=${e.id} class=${'rk-mini-el' + (e.face !== face ? ' rear' : '')} style=${box(e)}></i>`)}
    <i class=${'rk-mini-cand' + (ok ? '' : ' no')} style=${box(cand)}></i>
  </div>`;
}

function PlaceDialog({ client, rackId, elId, preset = {}, onDismiss }) {
  const data = useData();
  const rows = rowsOf(data, client.id);
  const rack = rows.find((r) => r.id === rackId && r.kind === 'rack');
  const el = elId ? rack?.items.find((e) => e.id === elId) : null;
  const racks = racksOf(rows);
  const placed = placements(racks);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const swl = switchLinks(rows);
  const [v, setV] = useState(() => {
    if (el) return { ...el, refs: el.refs ?? [], spots: el.spots ?? {} };
    const type = preset.type ?? 'device';
    const ref = preset.ref ?? '';
    const h = type === 'panel' ? panelH(byId.get(ref)) : TYPES[type].h;
    // Kant: die van de tik, anders (gsm) de kant die je bekijkt.
    const face = preset.face ?? (window.matchMedia('(min-width: 700px)').matches ? 'front' : faceKept.get(client.id) ?? 'front');
    const base = { type, ref, refs: [], spots: {}, label: '', h, w: TYPES[type].half ? preset.w ?? 'full' : 'full', face, depth: TYPES[type].depth };
    if (type === 'device' && ref && LOOK_H[lookOf(base, byId.get(ref))]) base.h = Math.min(rack?.height ?? 1, LOOK_H[lookOf(base, byId.get(ref))]);
    const from = (preset.top ?? rack?.height ?? 1) - h + 1;
    if (rack && preset.top != null) shallowIfNeeded(rack, base, from);
    return { ...base, u: (rack && findSpot(rack, base, null, from)) ?? Math.max(1, from) };
  });
  // De bovenkant die je koos (tik op een vrije plaats, pijltjes, kleine rack). Past iets daar even niet (andere hoogte,
  // soort of kant), dan verschuift het, maar bij een volgende keuze wordt opnieuw daar geprobeerd.
  const aim = useRef(preset.top ?? (el ? topOf(el) : null));
  const [tried, setTried] = useState(false);
  const [creating, setCreating] = useState(null); // 'device' | 'panel'
  const [sub, setSub] = useState(null); // 'pick' | 'shelf' | 'look': venster bovenop dit venster
  const [swp, setSwp] = useState({}); // gekozen aantal poorten per switch (wordt bij het toestel bewaard)
  const hTouched = useRef(!!el); // hoogte zelf gekozen: niet meer automatisch aanpassen
  const [hText, setHText] = useState(null); // eigen hoogte die je aan het typen bent
  useEffect(() => { if (!rack || (elId && !el)) onDismiss(); }, [!rack, !!elId && !el]);
  if (!rack || (elId && !el)) return null;

  const T = TYPES[v.type];
  // Waar het toestel nu al staat (in dit rack) telt niet mee: het verhuist.
  const moving = v.type === 'shelf' ? v.refs : v.ref ? [v.ref] : [];
  const free = { ...rack, items: rack.items.filter((e) => e.id !== el?.id && !(e.ref && moving.includes(e.ref))) };
  const cand = { ...v, w: T.half ? v.w : 'full', h: Math.min(v.h, rack.height) };
  const st = check(free, cand);
  const spotAny = findSpot(free, cand, null, cand.u);

  // Na een andere hoogte, breedte, kant of diepte: dezelfde bovenkant houden, of anders de dichtste vrije plaats.
  const adjust = (next) => {
    const n = { ...next, w: TYPES[next.type].half ? next.w : 'full', h: Math.max(1, Math.min(rack.height, next.h)) };
    const top = Math.min(rack.height, aim.current ?? topOf(v));
    n.u = Math.max(1, Math.min(rack.height - n.h + 1, top - n.h + 1));
    if (!check(free, n).ok) { const s = findSpot(free, n, null, n.u); if (s != null) n.u = s; }
    setV(n);
  };
  const setType = (type) => {
    if (type === v.type) return;
    const ref = type === 'panel' && preset.type === 'panel' ? preset.ref ?? '' : type === 'device' && preset.type === 'device' ? preset.ref ?? '' : '';
    const h = type === 'panel' ? panelH(byId.get(ref)) : el?.type === type ? el.h : TYPES[type].h;
    const n = { ...v, type, ref, refs: [], spots: {}, label: '', look: '', depth: TYPES[type].depth, h, w: TYPES[type].half ? (preset.w ?? v.w) : 'full' };
    if (aim.current != null) shallowIfNeeded(free, n, aim.current - n.h + 1);
    adjust(n);
  };
  const moveTo = (u) => { const nu = Math.max(1, Math.min(rack.height - cand.h + 1, u)); aim.current = nu + cand.h - 1; setV({ ...v, u: nu }); };
  const setH = (h) => { setHText(null); hTouched.current = true; adjust({ ...v, h }); };
  // Toestel of patchlat gekozen: hoogte volgt de patchlat, of de soort toestel (versterker 2U…) als je ze nog niet koos.
  const pickRef = (id, fresh) => {
    const row = fresh ?? byId.get(id); // [fresh]: net gemaakt toestel, staat nog niet in byId
    if (v.type === 'panel') { adjust({ ...v, ref: id, h: el ? v.h : panelH(row) }); return; }
    // Ander toestel: uiterlijk weer automatisch (een eigen keuze hoorde bij het vorige toestel).
    const look = id === v.ref ? v.look : '';
    const lh = LOOK_H[lookOf({ ...v, ref: id, look }, row)] ?? 1;
    if (!hTouched.current && lh !== v.h) adjust({ ...v, ref: id, look, h: lh });
    else setV({ ...v, ref: id, look });
  };
  const step = (d) => moveTo(v.u + d);

  const needRef = (v.type === 'device' || v.type === 'panel') && !byId.get(v.ref);
  const statusText = st.ok ? 'Vrij' : st.out ? 'Past niet in het rack.' : `Bezet door ${elInfo(st.with, byId).title} (${rangeLabel(rack, st.with)}).`;

  const save = async () => {
    if (needRef || !st.ok) { setTried(true); return; }
    const item = { id: el?.id ?? elemId(), type: v.type, u: cand.u, h: cand.h, face: v.face, w: cand.w, depth: v.depth, ref: v.ref, label: v.label.trim() };
    if (v.look && looksFor(v.type).some((l) => l.key === v.look)) item.look = v.look;
    if (v.type === 'shelf') {
      item.refs = v.refs;
      item.spots = Object.fromEntries(shelfLayout(v).filter((it) => it.w > 0).map((it) => [it.id, [it.x, it.w]]));
      const looks = Object.fromEntries(Object.entries(v.looks ?? {}).filter(([id, k]) => v.refs.includes(id) && looksFor('device').some((l) => l.key === k)));
      if (Object.keys(looks).length) item.looks = looks;
    }
    if (v.type !== 'device' && v.type !== 'panel') item.ref = '';
    // Een toestel of patchlat staat maar op één plaats: van een vorige plaats (ander rack, andere plank) weghalen.
    const changes = new Map();
    for (const r of racks) {
      const items = r.items.flatMap((e) => {
        if (e.id === item.id) return [];
        if (e.ref && moving.includes(e.ref) && (e.type === v.type || v.type === 'shelf')) return [];
        if (e.refs?.some((x) => moving.includes(x))) return [{ ...e, refs: e.refs.filter((x) => !moving.includes(x)) }];
        return [e];
      });
      if (r.id === rack.id) items.push(item);
      if (r.id === rack.id || items.length !== r.items.length || items.some((e, i) => e !== r.items[i])) changes.set(r.id, items);
    }
    // Gekozen aantal poorten van een switch hoort bij het toestel zelf.
    const ports = Object.entries(swp).filter(([id, n]) => byId.get(id) && byId.get(id).swPorts !== n && (moving.includes(id))).map(([id, n]) => [id, { swPorts: n }]);
    await store.editRows([...[...changes].map(([id, items]) => [id, { items }]), ...ports]);
    onDismiss();
    toast(el ? 'Bewaard' : 'Geplaatst op ' + rangeLabel(rack, item));
  };
  const remove = async () => {
    const old = el;
    onDismiss();
    await saveItems(rack.id, (items) => items.filter((e) => e.id !== old.id));
    toast('Uit het rack gehaald', { label: 'Ongedaan maken', onClick: () => saveItems(rack.id, (items) => (items.some((e) => e.id === old.id) ? items : [...items, old])) });
  };

  const heights = (v.type === 'shelf' ? [1, 2] : [1, 2, 3, 4]).filter((n) => n <= rack.height);
  const refRow = v.ref ? byId.get(v.ref) : null;
  // Staat het gekozen toestel al ergens anders? Dan verhuist het: zeg dat.
  const plOf = refRow && placed.get(refRow.id);
  const movesFrom = plOf && !(el && plOf.el.id === el.id) ? `Verhuist van ${plOf.rack.id === rack.id ? '' : (plOf.rack.name || 'rack') + ' '}${plOf.shelf ? 'shelf ' : ''}${rangeLabel(plOf.rack, plOf.el)}` : '';
  return html`<${Dialog} onDismiss=${onDismiss} cls="row-dialog rk-place" sticky>
    <div class="dialog-body">
      <div class="card-title">${el ? T.label + ' wijzigen' : 'Toevoegen aan ' + (rack.name || 'rack')}</div>
      ${!el && html`<section class="rk-sec">
        <div class="rk-sec-h">Wat voeg je toe?</div>
        <div class="rk-types" role="radiogroup" aria-label="Soort">
          ${TYPE_KEYS.map((k) => html`<button type="button" key=${k} role="radio" aria-checked=${v.type === k} class=${'rk-type' + (v.type === k ? ' on' : '')}
            onClick=${() => setType(k)}><${Icon} name=${TYPES[k].icon} size=${22} /><span>${TYPES[k].label}</span></button>`)}
        </div>
      </section>`}
      <section class="rk-sec">
        <div class="rk-sec-h">${v.type === 'device' ? 'Toestel' : v.type === 'panel' ? 'Patchlat' : v.type === 'shelf' ? 'Op de shelf' : T.label}</div>
        ${(v.type === 'device' || v.type === 'panel') && html`
          <${ChosenCard} kind=${v.type} row=${refRow} placedText=${movesFrom} onOpen=${() => setSub('pick')} error=${tried && needRef} />
          ${tried && needRef && html`<span class="field-help tone-text-red" role="alert">${v.type === 'panel' ? 'Kies een patchlat.' : 'Kies een toestel.'}</span>`}`}
        ${v.type === 'shelf' && html`<${ShelfEditor} v=${v} setV=${setV} byId=${byId} swp=${swp} setSwp=${setSwp} swl=${swl} onAdd=${() => setSub('shelf')} />`}
        ${v.type !== 'device' && v.type !== 'panel' && v.type !== 'shelf' && html`<div class="fgrid">
          <${Field} f=${{ key: 'label', label: 'Omschrijving', hint: T.hint, wide: true }} value=${v.label} onInput=${(x) => setV({ ...v, label: x })} />
        </div>`}
        ${looksFor(v.type).length > 0 && (v.type !== 'device' || refRow) && html`<${LookRow} v=${v} row=${refRow} onOpen=${() => setSub('look')} />`}
        ${v.type === 'device' && refRow && lookOf(v, refRow) === 'switch' && html`<${PortChips} value=${swp[refRow.id] ?? refRow.swPorts}
          guess=${guessPorts(refRow) ?? 24} min=${usedMax(swl, refRow.id)} onPick=${(n) => setSwp({ ...swp, [refRow.id]: n })} />`}
      </section>
      <section class="rk-sec">
        <div class="rk-sec-h">Plaats in het rack</div>
      <section class="rk-pos">
        <${MiniRack} rack=${free} cand=${cand} except=${el?.id} ok=${st.ok}
          onPick=${(top) => moveTo(top - cand.h + 1)} />
        <div class="rk-pos-c">
          <div class="field">
            <span class="field-label">Hoogte</span>
            <div class="chip-wrap">
              ${heights.map((n) => html`<button type="button" key=${n} class=${'fchip' + (cand.h === n ? ' on' : '')} onClick=${() => setH(n)}>${n}U</button>`)}
              ${v.type !== 'shelf' && html`<input class="size-in mono-in" type="text" inputmode="numeric" aria-label="Andere hoogte in U" value=${hText ?? String(cand.h)}
                onFocus=${(e) => e.currentTarget.select()}
                onInput=${(e) => { const t = e.currentTarget.value.replace(/\D/g, '').slice(0, 2); setHText(t); hTouched.current = true; if (+t >= 1) adjust({ ...v, h: Math.min(rack.height, +t) }); }}
                onBlur=${() => setHText(null)} />`}
            </div>
          </div>
          <div class="field">
            <span class="field-label">Plaats</span>
            <div class="rk-stepper">
              <${IconButton} icon="i_back" cls="rot-down" label="Eén U lager" onClick=${() => step(-1)} />
              <b class="mono">${rangeLabel(rack, cand)}</b>
              <${IconButton} icon="i_back" cls="rot-up" label="Eén U hoger" onClick=${() => step(1)} />
            </div>
            <span class=${'field-help rk-status' + (st.ok ? '' : ' no')} role=${st.ok ? null : 'alert'}>${statusText}</span>
            ${!st.ok && spotAny != null && spotAny !== cand.u && html`<button type="button" class="link-btn align-start" onClick=${() => moveTo(spotAny)}>
              Naar ${rangeLabel(rack, { ...cand, u: spotAny })}</button>`}
            ${!st.ok && spotAny == null && html`<span class="field-help faint">Geen ${cand.h}U vrij aan de ${faceLabel(v.face)}.</span>`}
          </div>
        </div>
      </section>
      <div class="field">
        <span class="field-label">Kant</span>
        <div class="seg" role="group" aria-label="Kant">
          ${FACES.map((f) => html`<button type="button" key=${f.key} class=${v.face === f.key ? 'on' : ''} aria-pressed=${v.face === f.key}
            onClick=${() => adjust({ ...v, face: f.key })}>${f.label}</button>`)}
        </div>
      </div>
      ${T.half && html`<div class="field">
        <span class="field-label">Breedte</span>
        <div class="seg three" role="group" aria-label="Breedte">
          ${WIDTHS.map((x) => html`<button type="button" key=${x.key} class=${v.w === x.key ? 'on' : ''} aria-pressed=${v.w === x.key}
            onClick=${() => adjust({ ...v, w: x.key })}>${x.key === 'full' ? 'Volle' : 'Halve, ' + x.label.toLowerCase()}</button>`)}
        </div>
      </div>`}
      <div class="setting-row"><div><b>Volle diepte</b><div class="small faint">Ook bezet aan de ${faceLabel(otherFace(v.face))}</div></div>
        <${Switch} checked=${v.depth} onChange=${(x) => adjust({ ...v, depth: x })} label="Volle diepte" /></div>
      </section>
      ${el && html`<div class="btn-row wrap dialog-extra">
        <${Button} kind="ghost" icon="i_delete" cls="danger-text" onClick=${remove}>Uit rack halen<//>
      </div>`}
    </div>
    <${DialogButtons}>
      <${Button} onClick=${onDismiss}>Annuleren<//>
      <${Button} kind="primary" onClick=${save}>${el ? 'Bewaren' : 'Plaatsen'}<//>
    <//>
    ${creating && html`<${RowDialog} clientId=${client.id} kind=${creating}
      preset=${creating === 'panel' ? { location: rack.name } : { room: rack.location }} onDismiss=${() => setCreating(null)}
      onSaved=${(x) => {
        if (!x) return;
        if (v.type === 'shelf') setV((o) => ({ ...o, refs: [...o.refs, x.id] }));
        else pickRef(x.id, x);
        toast((x.kind === 'panel' ? 'Patchlat' : 'Toestel') + ' bewaard');
      }} />`}
    ${sub === 'pick' && html`<${PickDialog} kind=${v.type} rows=${rows} placed=${placed} rackId=${rack.id} near=${rack.location} value=${v.ref}
      onPick=${(id) => pickRef(id)} onNew=${() => setCreating(v.type)} onDismiss=${() => setSub(null)} />`}
    ${sub === 'shelf' && html`<${PickDialog} kind="device" multi rows=${rows} placed=${placed} rackId=${rack.id} near=${rack.location} value=${v.refs}
      onPick=${(refs) => setV({ ...v, refs })} onNew=${() => setCreating('device')} onDismiss=${() => setSub(null)} />`}
    ${sub === 'look' && html`<${LookDialog} v=${v} row=${refRow} onPick=${(look) => setV({ ...v, look })} onDismiss=${() => setSub(null)} />`}
  <//>`;
}

// ---- element bekijken (enkel lezen)

/** Grote tekening van een element bovenaan het overzicht (zonder naam, die staat al in de titel). */
function viewArt(el, info, links) {
  const hpx = Math.min(4, el.h) * 34;
  const w = el.w === 'full' ? 340 : 200;
  const opt = { named: false };
  if (el.type === 'panel' && info.row) opt.ports = info.row.ports.map((_, i) => portUsed(info.row, i, links));
  const sp = switchPortsOpt(el, info);
  if (sp) opt.ports = sp;
  if (el.type === 'shelf') opt.items = shelfItems(el, info);
  return rackArt({ ...el, h: Math.min(4, el.h) }, info.row, w, hpx, opt).svg;
}

function ElementView({ client, rackId, elId, onDismiss, onEdit, onDevice, onPort, onPanel }) {
  const data = useData();
  const rows = rowsOf(data, client.id);
  const rack = rows.find((r) => r.id === rackId && r.kind === 'rack');
  const el = rack?.items.find((e) => e.id === elId);
  useEffect(() => { if (!el) onDismiss(); }, [!el]);
  if (!el) return null;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const links = linksOf(rows);
  const info = elInfo(el, byId, links);
  const T = TYPES[el.type];
  const r = info.row;
  const copy = (val, label) => val && { icon: 'i_copy', label: label + ' kopiëren', onClick: () => copyText(val, label + ' gekopieerd') };

  const pills = [
    html`<span key="u" class="pill small-pill tone-blue mono">${rangeLabel(rack, el)}</span>`,
    html`<span key="h" class="pill small-pill tone-gray">${el.h}U · ${faceLabel(el.face)}${el.depth ? ' · volle diepte' : ''}</span>`,
    el.w !== 'full' && html`<span key="w" class="pill small-pill tone-gray">Halve breedte, ${el.w === 'left' ? 'links' : 'rechts'}</span>`,
    el.type === 'device' && r && html`<${IssuePill} key="i" r=${r} />`,
    r?.notOurs && html`<span key="n" class="pill small-pill tone-gray">Niet door ons geleverd</span>`,
  ].filter(Boolean);

  let body = null;
  if (info.missing) {
    body = html`<div class="banner tone-orange"><span class="banner-icon"><${Icon} name="i_warning" size=${20} /></span>
      <span class="banner-body"><b>${el.type === 'panel' ? 'Deze patchlat is verwijderd' : 'Dit toestel is verwijderd'}</b><span>Zet het terug via de prullenmand, of haal het uit het rack.</span></span></div>`;
  } else if (el.type === 'device') {
    const vlan = vlanOf(rows, r.ip);
    const sw = switchOf(rows, r);
    const p = parsePatch(r.patch);
    const lat = p && rows.find((x) => x.kind === 'panel' && x.prefix === p.prefix);
    body = html`<div class="view-sec">
      ${(r.floor || r.room) && html`<${ViewRow} label="Locatie" value=${join(r.floor, r.room)} />`}
      ${info.what && r.zone && html`<${ViewRow} label="Merk en model" value=${info.what} />`}
      ${r.ip && html`<${ViewRow} label="IP-adres" value=${r.ip} mono note=${vlan ? rowName(vlan) : null}
        actions=${[isIp(r.ip) && { icon: 'i_open', label: 'Webpagina openen', onClick: () => openIp(r.ip) }, copy(r.ip, 'IP-adres')]} />`}
      ${r.mac && html`<${ViewRow} label="MAC-adres" value=${r.mac} mono actions=${[copy(r.mac, 'MAC-adres')]} />`}
      ${!r.ip && vlan && html`<${ViewRow} label="VLAN" value=${rowName(vlan)} />`}
      ${r.serial && html`<${ViewRow} label="Serienummer" value=${r.serial} mono actions=${[copy(r.serial, 'Serienummer')]} />`}
      ${r.patch && html`<${ViewRow} label="Patchpunt" value=${r.patch} mono note=${lat ? join('Patchlat ' + lat.prefix, lat.name, lat.ports[p.n - 1]?.desc) : null} />`}
      ${(sw || r.switch) && html`<${ViewRow} label="Switch" value=${join(sw ? switchName(sw) : r.switch, r.port && 'poort ' + r.port)}
        actions=${[sw && { icon: 'i_chev_right', label: 'Switch bekijken', onClick: () => onDevice(sw) }]} />`}
      ${r.system && html`<${ViewRow} label="Systeem" value=${r.system} />`}
      ${!r.ip && !r.mac && !r.serial && !r.patch && !r.switch && !(r.floor || r.room) && !info.swUsed && html`<div class="sub">Nog geen gegevens ingevuld.</div>`}
      ${info.swUsed && html`<div class="fgroup-title">Poorten · ${info.swUsed.size} in gebruik</div>
        <div class="rk-pgrid" role="list">${Array.from({ length: switchCount(r) || Math.max(24, ...info.swUsed.keys()) }, (_, i) => {
          const dev = info.swUsed.get(i + 1);
          return html`<button type="button" key=${i} role="listitem" class=${'pg' + (dev ? ' fill' : '')} disabled=${!dev} title=${dev ? rowName(dev) : ''}
            onClick=${() => dev && onDevice(dev)}><b>${i + 1}</b><span class="pg-sub">${dev ? dev.zone || rowName(dev) : ''}</span></button>`;
        })}</div>`}
    </div>`;
  } else if (el.type === 'panel') {
    body = html`<div class="view-sec">
      ${r.location && html`<${ViewRow} label="Locatie" value=${r.location} />`}
      <div class="rk-pgrid" role="list">${r.ports.map((q, i) => {
        const l = portLabel(r, i);
        const dev = r.prefix ? links.get(l) : null;
        const used = portUsed(r, i, links);
        return html`<button type="button" key=${l} role="listitem" class=${'pg' + (used ? ' fill' : '')} title=${join(dev && rowName(dev), q.device, q.desc)}
          onClick=${() => onPort(r.id, i)}><b>${l}</b><span class="pg-sub">${dev ? dev.zone || rowName(dev) : q.device || q.desc}</span></button>`;
      })}</div>
    </div>`;
  } else if (el.type === 'shelf') {
    body = html`<div class="view-sec">
      ${el.label && html`<${ViewRow} label="Omschrijving" value=${el.label} />`}
      ${info.on.length ? html`<div class="rk-on">${info.on.map((x) => html`<button type="button" key=${x.id} class="rk-li" onClick=${() => onDevice(x)}>
        <span class="dev-ic"><${Icon} name=${deviceIcon(x)} size=${18} /></span>
        <span class="rk-li-t"><b class="ellipsis">${x.zone || join(x.brand, x.model) || 'Toestel'}</b><span class="small faint ellipsis">${join(x.zone && join(x.brand, x.model), x.ip)}</span></span>
        <${Icon} name="i_back" size=${16} cls="flip faint" /></button>`)}</div>`
        : html`<div class="sub">Nog niets op deze shelf.</div>`}
    </div>`;
  } else if (el.label) {
    body = html`<div class="view-sec"><${ViewRow} label="Omschrijving" value=${el.label} /></div>`;
  }

  const remove = async () => {
    onDismiss();
    await saveItems(rack.id, (items) => items.filter((e) => e.id !== el.id));
    toast('Uit het rack gehaald', { label: 'Ongedaan maken', onClick: () => saveItems(rack.id, (items) => (items.some((e) => e.id === el.id) ? items : [...items, el])) });
  };

  return html`<${Dialog} onDismiss=${onDismiss} cls="view-dialog">
    <div class="dialog-body">
      <div class="view-head">
        ${el.type === 'panel' && r?.prefix ? html`<span class="view-ic mono">${r.prefix}</span>` : html`<span class="view-ic"><${Icon} name=${info.icon} size=${28} /></span>`}
        <div class="view-titles"><div class="view-title">${info.title}</div>
          <div class="sub">${join(el.type === 'device' ? info.row && !info.row.zone ? '' : info.what : T.label, rack.name)}</div></div>
      </div>
      <div class="chips">${pills}</div>
      ${!info.missing && html`<div class="rk-view-art" dangerouslySetInnerHTML=${{ __html: viewArt(el, info, links) }}></div>`}
      ${body}
      ${!info.missing && (el.type === 'device' || el.type === 'panel') && html`<div class="btn-row wrap">
        ${el.type === 'device' && html`<${Button} icon="i_info" onClick=${() => onDevice(r)}>Alle gegevens<//>`}
        ${el.type === 'panel' && html`<${Button} icon="settings_ethernet" onClick=${() => onPanel(r)}>Naar patchlijst<//>`}
      </div>`}
      <div class="btn-row wrap dialog-extra">
        <${Button} kind="ghost" icon="i_delete" cls="danger-text" onClick=${remove}>Uit rack halen<//>
      </div>
    </div>
    <${DialogButtons}>
      <${Button} onClick=${onDismiss}>Sluiten<//>
      <${Button} kind="primary" icon="i_edit" onClick=${onEdit}>Wijzigen<//>
    <//>
  <//>`;
}

// ---- delen als afbeelding of PDF

function ExportDialog({ client, rackId, onDismiss }) {
  const data = useData();
  const rows = rowsOf(data, client.id);
  const racks = racksOf(rows);
  const rack = racks.find((r) => r.id === rackId) ?? racks[0];
  const [all, setAll] = useState(false);
  const [make, setMake] = useState(null); // 'png' | 'pdf'
  if (!rack) return null;
  const list = all ? racks : [rack];
  if (make) {
    return html`<${ShareDialog} make=${() => (make === 'png' ? rackPng(client, list, rows) : rackPdf(client, list, rows))}
      icon=${make === 'png' ? 'i_share' : 'i_print'} title=${make === 'png' ? 'Afbeelding klaar' : 'PDF klaar'}
      text=${make === 'png' ? 'Voor- en achterkant met de lijst van alles in het rack.' : 'Eén blad per rack, met de lijst van alles erin.'}
      button="Delen…" onDismiss=${onDismiss} onShared=${(res) => { if (res === 'downloaded') toast(make === 'png' ? 'Afbeelding gedownload' : 'PDF gedownload'); }} />`;
  }
  return html`<${Dialog} onDismiss=${onDismiss}>
    <div class="dialog-body">
      <div class="card-title">Delen</div>
      ${racks.length > 1 && html`<div class="seg" role="group" aria-label="Welke racks">
        <button type="button" class=${!all ? 'on' : ''} aria-pressed=${!all} onClick=${() => setAll(false)}>${rack.name || 'Dit rack'}</button>
        <button type="button" class=${all ? 'on' : ''} aria-pressed=${all} onClick=${() => setAll(true)}>Alle racks (${racks.length})</button>
      </div>`}
      <div class="rk-exp">
        <button type="button" class="tile" onClick=${() => setMake('png')}><${Icon} name="photo" size=${22} /><b class="tile-l">Afbeelding</b><span class="small faint">PNG</span></button>
        <button type="button" class="tile" onClick=${() => setMake('pdf')}><${Icon} name="i_print" size=${22} /><b class="tile-l">PDF</b><span class="small faint">A4</span></button>
      </div>
    </div>
    <${DialogButtons}><${Button} onClick=${onDismiss}>Annuleren<//><//>
  <//>`;
}

/** Plaats van een toestel of patchlat in een rack (voor het overzicht van een toestel): { rack, el, shelf } of null. */
export function placementOf(rows, id) {
  return placements(racksOf(rows)).get(id) ?? null;
}

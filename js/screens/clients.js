// ---- Projecten (sinds 1.28)
// Per klant een integratie bijhouden: algemene gegevens (Overzicht) en vier lijsten in tabbladen: Netwerk (VLAN's),
// Toestellen, Patchlijst en Frequenties. Alles doorzoekbaar; serienummers, patchpunten en namen van patchlatten
// kunnen per klant maar één keer voorkomen. Op de pc dezelfde schermen, naast de zijbalk; op een breed scherm staan
// toestellen, VLAN's en frequenties in een tabel. Een patchpunt (A12) hoort bij de patchlat met prefix A (sinds 1.29).
// Vorm van de gegevens: clients.js. Excel: clients-export.js.
import { html, useState, useRef, useEffect } from '../../lib/preact-htm.js';
import { Icon } from '../icons.js';
import { store, prefs, collator, daysLeft } from '../store.js';
import {
  useData, BrandBar, TopBar, IconButton, Button, Footer, SearchField, FilterChip, Card, EmptyState, ConfirmDialog,
  Dialog, DialogButtons, Switch, plural, toast, fmtDate,
} from '../ui.js';
import { go, back, home } from '../router.js';
import { SyncButton, SyncDialog } from '../cloud-card.js';
import { Scanner, beep } from '../scanner.js';
import { ShareDialog } from './settings.js';
import {
  MARKETS, KINDS, CLIENT_GROUPS, ISSUES, PANEL_SIZES, MAX_PORTS, SORTS, fieldsOf, systemsFor, issueOf, liveClients, rowsOf,
  rowName, findSame, duplicates, tidyMac, tidyFreq, uniqKey, words, rowText, clientText, hit, hitLabel, FORMATS, parsePatch, patchKey,
  portLabel, panelName, patchMap, portUsed, macFrom, inRange, isCidr, isIp, tidyPrefix, sameSwitchPort,
  MAX_SWITCH_PORTS, switchOf, switchName, switchLocOf, switchLinks, portNum,
} from '../clients.js';
import { clientXlsx } from '../clients-export.js';
import * as vault from '../vault.js';
import { RacksTab, RackDialogs, racksOf, placementOf } from './racks.js';
import { rangeLabel, faceLabel, placements } from '../racks.js';
import { autoLook, PORT_SIZES, guessPorts } from '../rack-art.js';

export const touch = () => window.matchMedia('(pointer: coarse)').matches;

// Vanaf deze breedte (pc met zijbalk) staan de lijsten in een tabel met kolommen.
const TABLE_MQ = '(min-width: 1180px)';
function useTable() {
  const mq = window.matchMedia(TABLE_MQ);
  const [on, setOn] = useState(mq.matches);
  useEffect(() => {
    const ch = () => setOn(mq.matches);
    mq.addEventListener('change', ch);
    return () => mq.removeEventListener('change', ch);
  }, []);
  return on;
}

// Icoon van een toestel volgens zijn systeem.
const SYSTEM_ICON = {
  Control: 'remote', Audio: 'speaker', 'AV over IP': 'settings_ethernet', Displays: 'tv',
  'Digital signage': 'monitor', 'Video conferencing': 'video', Presentation: 'present_to_all', Network: 'network',
  'Multiroom audio': 'speakers', Amplifiers: 'amp', TVs: 'tv', 'Home cinema': 'theaters', Switch: 'rk_switch',
};
export const deviceIcon = (r) => ((!r.system || r.system === 'Network') && isSwitch(r) ? 'rk_switch' : SYSTEM_ICON[r.system] ?? 'device');
/**
 * Is dit toestel een switch (dan kies je het aantal poorten en kun je er toestellen op aansluiten)? Systeem Switch,
 * of al een aantal poorten, of (zonder ander systeem dan Netwerk) een merk/model dat op een switch wijst.
 */
export const isSwitch = (r) => r.system === 'Switch' || !!+r.swPorts
  || ((!r.system || r.system === 'Network') && autoLook({ type: 'device' }, { ...r, system: '' }) === 'switch');
/** Aantal poorten van een switch: zelf ingevuld of uit het model; 0 = niet gekend. */
export const switchCount = (r) => Math.min(MAX_SWITCH_PORTS, +r.swPorts || guessPorts(r) || 0);

/** Tekst naar het klembord, met een korte melding. */
export async function copyText(text, what = 'Gekopieerd') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Oudere browsers: via een verborgen tekstveld.
    const t = document.createElement('textarea');
    t.value = text;
    t.setAttribute('readonly', '');
    t.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
    document.body.appendChild(t);
    t.select();
    try { document.execCommand('copy'); } catch { /* niets aan te doen */ }
    t.remove();
  }
  toast(what);
}
/** Webpagina van een toestel openen (http://IP) in een nieuw venster. */
export const openIp = (ip) => window.open('http://' + ip.trim(), '_blank', 'noopener');

const dateOf = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDay = (s) => (s ? dateOf(s).toLocaleDateString('nl-BE', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const marketLabel = (k) => MARKETS.find((m) => m.key === k)?.label ?? '';
export const join = (...parts) => parts.filter((x) => x && String(x).trim()).join(' · ');

// ---- cijfers per project

/** Aantal toestellen, VLAN's, frequenties, patchlatten, poorten (in gebruik) en open issues. */
export function clientStats(d) {
  const map = new Map(d.clients.map((c) => [c.id, { device: 0, vlan: 0, freq: 0, panel: 0, login: 0, rack: 0, ports: 0, used: 0, issues: 0, last: c.updatedAt }]));
  const byClient = new Map();
  for (const r of d.clientRows) {
    const s = map.get(r.clientId);
    if (!s || r.deletedAt) continue;
    s[r.kind]++;
    if (r.updatedAt > s.last) s.last = r.updatedAt;
    if (r.kind === 'device' && r.issue === 'open') s.issues++;
    if (r.kind === 'panel' || (r.kind === 'device' && r.patch)) { if (!byClient.has(r.clientId)) byClient.set(r.clientId, []); byClient.get(r.clientId).push(r); }
  }
  // Poorten in gebruik: ingevuld in de patchlijst of met een toestel op dat patchpunt.
  for (const [id, list] of byClient) {
    const s = map.get(id);
    const links = patchMap(list);
    for (const p of list) if (p.kind === 'panel') { s.ports += p.size; s.used += p.ports.filter((_, i) => portUsed(p, i, links)).length; }
  }
  return map;
}

const byName = (a, b) => collator.compare(a.name, b.name) || a.createdAt - b.createdAt;

// ---- lijst met projecten

const kept = { query: '', filter: 'active' };

export function ClientsScreen() {
  const data = useData();
  const [query, setQueryState] = useState(kept.query);
  const [filter, setFilterState] = useState(kept.filter);
  const setQuery = (v) => { kept.query = v; setQueryState(v); };
  const setFilter = (v) => { kept.filter = v; setFilterState(v); };
  const [creating, setCreating] = useState(false);
  const [syncInfo, setSyncInfo] = useState(false);

  const stats = clientStats(data);
  const live = liveClients(data);
  const active = live.filter((c) => !c.done);
  const finished = live.filter((c) => c.done);
  const base = filter === 'active' ? active : filter === 'done' ? finished : live;

  // Zoeken in de gegevens van de klant én in al zijn regels (serienummer, IP, MAC, patchpunt, frequentie…).
  const ws = words(query);
  const hits = new Map();
  const found = (list) => {
    if (!ws.length) return list;
    const rowsBy = new Map();
    for (const r of data.clientRows) if (!r.deletedAt) { if (!rowsBy.has(r.clientId)) rowsBy.set(r.clientId, []); rowsBy.get(r.clientId).push(r); }
    return list.filter((c) => {
      if (hit(ws, clientText(c))) return true;
      const r = (rowsBy.get(c.id) ?? []).find((x) => hit(ws, rowText(x)));
      if (r) hits.set(c.id, hitLabel(ws, r));
      return !!r;
    });
  };
  const shown = found(base).sort(byName);
  const elsewhere = ws.length && !shown.length && filter !== 'all' ? found(live).length : 0;
  const open = (c) => go('/project/' + c.id);

  const list = live.length === 0 ? html`<${EmptyState} icon="apartment" title="Nog geen projecten" text="Tik op + om een project te maken." />`
    : shown.length === 0 ? html`<div class="sub nothing center">
        ${ws.length ? 'Niets gevonden.' : filter === 'done' ? 'Nog geen opgeleverde projecten.' : 'Geen lopende projecten.'}
        ${elsewhere > 0 && html`<div><button type="button" class="link-btn center-btn" onClick=${() => setFilter('all')}>Zoek in alle projecten (${elsewhere})</button></div>`}
      </div>`
    : html`<div class="cl-grid">${shown.map((c) => html`<${ClientCard} key=${c.id} client=${c} stats=${stats.get(c.id)}
        hit=${hits.get(c.id)} onClick=${() => open(c)} />`)}</div>`;

  return html`<div class="screen scr-clients">
    <${BrandBar} title="Projecten" many>
      <${SyncButton} onClick=${() => setSyncInfo(true)} />
      <${IconButton} icon="i_settings" label="Instellingen" onClick=${() => go('/instellingen')} />
    <//>
    <main class="content">
      ${live.length > 0 && html`
        <${SearchField} value=${query} onInput=${setQuery} hint="Zoek klant, serienummer, IP…" />
        <div class="chip-row">
          <${FilterChip} selected=${filter === 'active'} onClick=${() => setFilter('active')}>Lopend · ${active.length}<//>
          <${FilterChip} selected=${filter === 'done'} onClick=${() => setFilter('done')}>Opgeleverd · ${finished.length}<//>
          <${FilterChip} selected=${filter === 'all'} onClick=${() => setFilter('all')}>Alles · ${live.length}<//>
        </div>`}
      ${list}
    </main>
    <${Footer}>
      <${Button} kind="primary" icon="i_add" cls="wide" onClick=${() => setCreating(true)}>Nieuw project<//>
    <//>
    ${creating && html`<${ClientDialog} onDismiss=${() => setCreating(false)} onCreated=${open} />`}
    ${syncInfo && html`<${SyncDialog} onDismiss=${() => setSyncInfo(false)} />`}
  </div>`;
}

function ClientCard({ client: c, stats: s, hit: found, onClick }) {
  const empty = !s.device && !s.vlan && !s.panel && !s.freq && !s.rack;
  return html`<${Card} onClick=${onClick} cls=${'cl-card' + (c.done ? ' is-done' : '')}>
    <div class="cl-top">
      <div class="card-title clamp2 cl-name">${c.name || 'Zonder naam'}</div>
      ${c.done && html`<span class="pill small-pill tone-green">Opgeleverd</span>`}
    </div>
    ${(c.city || c.contact) && html`<div class="sub ellipsis">${join(c.city, c.contact)}</div>`}
    ${found && html`<div class="proj-hit small"><${Icon} name="i_search" size=${14} /><span class="ellipsis">${found}</span></div>`}
    <div class="chips cl-meta">
      ${empty && html`<span class="small faint">Nog leeg</span>`}
      ${s.device > 0 && html`<span class="chip"><${Icon} name="devices" size=${14} />${plural(s.device, 'toestel', 'toestellen')}</span>`}
      ${s.vlan > 0 && html`<span class="chip"><${Icon} name="network" size=${14} />${s.vlan} VLAN${s.vlan === 1 ? '' : "'s"}</span>`}
      ${s.panel > 0 && html`<span class="chip"><${Icon} name="settings_ethernet" size=${14} />${s.used}/${s.ports} patch</span>`}
      ${s.rack > 0 && html`<span class="chip"><${Icon} name="rack" size=${14} />${plural(s.rack, 'rack', 'racks')}</span>`}
      ${s.freq > 0 && html`<span class="chip"><${Icon} name="wifi_tethering" size=${14} />${plural(s.freq, 'frequentie', 'frequenties')}</span>`}
      ${s.issues > 0 && html`<span class="pill small-pill tone-red"><${Icon} name="i_warning" size=${14} />${plural(s.issues, 'issue', 'issues')}</span>`}
    </div>
  <//>`;
}

// ---- verwijderde projecten (via Instellingen > Prullenmand)

export function ClientTrashScreen() {
  const data = useData();
  const [ask, setAsk] = useState(null); // project, of 'all'
  const stats = clientStats(data);
  const list = data.clients.filter((c) => c.deletedAt).sort((a, b) => b.deletedAt - a.deletedAt);
  const count = (s) => join(s.device && plural(s.device, 'toestel', 'toestellen'), s.vlan && s.vlan + " VLAN's",
    s.panel && plural(s.panel, 'patch panel', 'patch panels'), s.rack && plural(s.rack, 'rack', 'racks'), s.freq && plural(s.freq, 'frequentie', 'frequenties'));
  return html`<div class="screen scr-trash">
    <${TopBar} title="Verwijderde projecten" onBack=${() => back('/instellingen')}>
      ${list.length > 0 && html`<${IconButton} icon="i_delete" label="Alles wissen" onClick=${() => setAsk('all')} />`}
    <//>
    <main class="content">
      ${list.length === 0 ? html`<${EmptyState} icon="i_delete" title="Geen verwijderde projecten" text="Verwijderde projecten blijven hier 30 dagen." />`
        : html`<div class="proj-grid">${list.map((c) => html`<${Card} key=${c.id} cls="trash-card">
          <div class="item-body">
            <div class="card-title clamp2">${c.name || 'Zonder naam'}</div>
            <div class="small faint">${join(count(stats.get(c.id)), 'nog ' + plural(daysLeft(c), 'dag', 'dagen'), 'verwijderd ' + fmtDate(c.deletedAt))}</div>
          </div>
          <div class="btn-row">
            <${Button} icon="i_restore" onClick=${async () => { await store.restoreClient(c.id); toast('Teruggezet'); }}>Terugzetten<//>
            <${Button} cls="danger-text" icon="i_delete" onClick=${() => setAsk(c)}>Wissen…<//>
          </div>
        <//>`)}</div>`}
    </main>
    ${ask && html`<${ConfirmDialog} kind="danger" icon="i_delete"
      title=${ask === 'all' ? 'Alle verwijderde projecten wissen?' : (ask.name || 'Project') + ' definitief wissen?'}
      text="Met alle toestellen, VLAN's, patch panels en frequenties. Dit kan niet ongedaan gemaakt worden." confirmLabel="Wissen"
      onConfirm=${() => { const a = ask; setAsk(null); store.deleteClientsForever(a === 'all' ? undefined : [a.id]); }}
      onDismiss=${() => setAsk(null)} />`}
  </div>`;
}

// ---- velden

/** Eerder gebruikte waarden voor een veld, als keuzelijst onder het invoerveld. */
function suggestionsFor(d, clientId, kind, f, cur = {}) {
  // Telling per waarde (zelfde schrijfwijze telt samen), om de meest gebruikte eerst te tonen.
  const count = new Map();
  const first = new Set(); // waarden die voorrang krijgen (bv. ruimtes op de gekozen verdieping)
  const addAll = (list, boost) => {
    for (const v of list) {
      const t = (v ?? '').trim();
      if (!t) continue;
      count.set(t, (count.get(t) ?? 0) + 1);
      if (boost) first.add(t);
    }
  };
  if (f.suggest === 'brands') {
    addAll(d.clientRows.filter((r) => !r.deletedAt && r.brand != null).map((r) => r.brand));
    addAll(d.brands);
  } else if (f.suggest === 'partners') {
    addAll(d.clients.flatMap((c) => [c.netPartner, c.signPartner]));
    addAll(['NVT']);
  } else if (f.suggest === 'devices') {
    // Logins: namen van de toestellen van deze klant.
    addAll(rowsOf(d, clientId, 'device').flatMap((r) => [r.zone && join(r.brand, r.model, r.zone), join(r.brand, r.model)]));
  } else if (f.suggest === 'isp') {
    addAll(d.clients.map((c) => c.isp));
  } else if (f.suggest) {
    // Ruimtes en verdiepingen: ook die van de andere lijsten van deze klant (bv. een frequentie in dezelfde zaal).
    const shared = f.key === 'room' || f.key === 'floor';
    const rows = rowsOf(d, clientId).filter((r) => (shared || r.kind === kind) && typeof r[f.key] === 'string');
    // Ruimtes van de gekozen verdieping en modellen van het gekozen merk eerst.
    const near = f.key === 'room' && cur.floor?.trim() ? (r) => uniqKey(r.floor) === uniqKey(cur.floor)
      : f.key === 'model' && cur.brand?.trim() ? (r) => uniqKey(r.brand) === uniqKey(cur.brand) : null;
    for (const r of rows) addAll([r[f.key]], near?.(r));
    // Modellen ook uit andere projecten (zelfde merk), maar na die van dit project.
    if (f.key === 'model' && cur.brand?.trim()) {
      for (const r of d.clientRows) if (!r.deletedAt && r.clientId !== clientId && r.kind === kind && uniqKey(r.brand) === uniqKey(cur.brand) && r.model) addAll([r.model]);
    }
  }
  return [...count.keys()].sort((a, b) => (first.has(b) - first.has(a)) || count.get(b) - count.get(a) || collator.compare(a, b)).slice(0, 80);
}

/** Foutmelding als een ingevuld veld met een vaste vorm (IP, MAC…) niet klopt, anders ''. */
const fmtError = (f, value) => {
  const t = String(value ?? '').trim();
  return f.fmt && t ? FORMATS[f.fmt].check(t) : '';
};

/**
 * Invoerveld met label, foutmelding (rood) of opmerking (oranje), uitleg (grijs), keuzelijst en eventueel een knop
 * (scannen of kiezen). Velden met een vaste vorm (f.fmt) worden tijdens het typen bijgewerkt: enkel cijfers en punten
 * bij een IP-adres, AA:BB:… bij een MAC-adres. Of de vorm klopt, zie je zodra je het veld verlaat of op Bewaren tikt.
 */
export function Field({ f, value, onInput, error, warn, help, options, onScan, button, buttons, autoFocus, tried, children }) {
  const F = FORMATS[f.fmt];
  const [left, setLeft] = useState(false);
  const [focus, setFocus] = useState(false);
  const inRef = useRef(null);
  const blurT = useRef(0);
  const sugg = focus ? pickSuggestions(options, value) : [];
  const err = error || (left || tried ? fmtError(f, value) : '');
  const caps = ['serial', 'mac', 'patch', 'prefix'].includes(f.key) ? 'characters' : f.mono || f.type === 'email' ? 'off' : 'sentences';
  const typed = (e) => {
    const el = e.currentTarget;
    if (!F) { onInput(el.value); return; }
    const raw = el.value;
    const out = F.clean(raw);
    if (out !== raw) {
      // Cursor op dezelfde plaats houden (na evenveel geldige tekens), ook als je middenin iets verbetert.
      const n = [...raw.slice(0, el.selectionStart ?? raw.length)].filter((ch) => F.keep.test(ch)).length;
      let at = 0;
      for (let k = 0; at < out.length && k < n; at++) if (F.keep.test(out[at])) k++;
      el.value = out;
      try { el.setSelectionRange(at, at); } catch { /* veld zonder cursor */ }
    }
    onInput(out);
  };
  const props = {
    value, placeholder: f.hint ?? '', class: (err ? 'err ' : '') + (f.mono ? 'mono-in' : ''), 'aria-invalid': err ? 'true' : null,
    onInput: typed, autoFocus, autocapitalize: caps, ref: inRef,
    onFocus: () => { clearTimeout(blurT.current); setFocus(true); },
    // Even wachten: een tik op een voorstel komt na het verlaten van het veld.
    onBlur: () => { setLeft(true); blurT.current = setTimeout(() => setFocus(false), 220); },
    autocorrect: f.mono || f.type ? 'off' : null, spellcheck: f.mono || f.type ? false : null,
  };
  const btns = (buttons ?? [button, onScan && { icon: 'i_scan', label: f.label + ' scannen', title: 'Scannen', onClick: onScan }]).filter(Boolean);
  return html`<label class=${'field' + (f.wide || f.multiline ? ' wide' : '')}>
    <span class="field-label">${f.label}</span>
    <span class=${'field-in' + (btns.length ? ' has-btn n' + btns.length : '')}>
      ${f.multiline ? html`<textarea rows="3" ...${props}></textarea>`
        : html`<input type=${f.type ?? 'text'} inputmode=${f.inputmode ?? F?.inputmode} enterkeyhint="done" autocomplete="off"
          onKeyDown=${(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} ...${props} />`}
      ${btns.length > 0 && html`<span class="field-btns">${btns.map((b) => html`<button type="button" key=${b.icon} class="field-btn" aria-label=${b.label}
        title=${b.title ?? b.label} onClick=${(e) => { e.preventDefault(); b.onClick(); }}><${Icon} name=${b.icon} size=${20} /></button>`)}</span>`}
    </span>
    ${err ? html`<span class="field-help tone-text-red" role="alert">${err}</span>`
      : warn ? html`<span class="field-help tone-text-orange">${warn}</span>`
      : help ? html`<span class="field-help faint">${help}</span>` : null}
    ${sugg.length > 0 && html`<span class="sugg" role="listbox" aria-label=${'Voorstellen voor ' + f.label}>
      ${sugg.map((o) => html`<button type="button" key=${o.value} role="option" class="sugg-chip" onPointerDown=${(e) => e.preventDefault()}
        onMouseDown=${(e) => e.preventDefault()} onClick=${(e) => {
          e.preventDefault();
          clearTimeout(blurT.current);
          onInput(o.value);
          setFocus(false);
          inRef.current?.blur();
        }}>${o.label ? html`<b class=${f.mono ? 'mono' : ''}>${o.value}</b><span>${o.label}</span>` : o.value}</button>`)}
    </span>`}
    ${children}
  </label>`;
}

/**
 * Voorstellen onder een veld (bestaande waarden), gefilterd op wat je al typte. Wat begint met de getypte tekst eerst,
 * dan wat ze ergens bevat; de volgorde van [options] blijft verder behouden (meest gebruikt eerst). Hoogstens 8.
 * Een optie is tekst of { value, label }.
 */
function pickSuggestions(options, value) {
  if (!options?.length) return [];
  const t = fold(String(value ?? '').trim());
  const list = options.map((o) => (typeof o === 'string' ? { value: o } : o)).filter((o) => o.value && fold(o.value) !== t);
  if (!t) return list.slice(0, 5);
  const starts = list.filter((o) => fold(o.value).startsWith(t));
  const has = list.filter((o) => !fold(o.value).startsWith(t) && fold(o.value).includes(t));
  return [...starts, ...has].slice(0, 6);
}
const fold = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Camera om een streepjescode of QR-code in een veld te zetten (bv. serienummer of MAC-adres). */
function ScanDialog({ label, onCode, onDismiss }) {
  const done = useRef(false);
  return html`<${Dialog} onDismiss=${onDismiss} cls="scan-dialog">
    <div class="dialog-body scan-dialog-head">
      <div class="card-title">${label} scannen</div>
      <div class="sub">Richt de camera op de code.</div>
    </div>
    <${Scanner} onCode=${(code) => {
      const v = String(code ?? '').trim();
      if (done.current || !v) return;
      done.current = true;
      if (prefs.value.scanSound) beep();
      onCode(v);
      onDismiss();
    }} />
    <${DialogButtons}><${Button} onClick=${onDismiss}>Annuleren<//><//>
  <//>`;
}

// ---- project (klant) maken of wijzigen

const CLIENT_KEYS = CLIENT_GROUPS.flatMap((g) => g.fields.map((f) => f.key));

export function ClientDialog({ client, onDismiss, onCreated, onDeleted }) {
  const data = useData();
  const [v, setV] = useState(() => ({
    ...Object.fromEntries(CLIENT_KEYS.map((k) => [k, client?.[k] ?? ''])),
    market: client?.market ?? '', installDate: client?.installDate ?? '', done: client?.done ?? false, note: client?.note ?? '',
  }));
  const set = (k) => (x) => setV((o) => ({ ...o, [k]: x }));
  const [tried, setTried] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const empty = !v.name.trim();
  // Zelfde naam mag (bv. twee vestigingen), maar je krijgt een melding.
  const twin = !empty && liveClients(data).find((c) => c.id !== client?.id && uniqKey(c.name) === uniqKey(v.name));

  const badFmt = CLIENT_GROUPS.some((g) => g.fields.some((f) => fmtError(f, v[f.key])));
  const save = async () => {
    if (empty || badFmt) { setTried(true); return; }
    const fields = { ...Object.fromEntries(CLIENT_KEYS.map((k) => [k, v[k].trim()])), market: v.market, installDate: v.installDate, done: v.done, note: v.note.trim() };
    if (client) {
      await store.editClient(client.id, fields);
      onDismiss();
    } else {
      const c = await store.addClient(fields);
      onDismiss();
      onCreated?.(c);
    }
  };

  if (askDelete) {
    return html`<${ConfirmDialog} kind="danger" icon="i_delete" title=${(client.name || 'Project') + ' verwijderen?'}
      text="Met alle gegevens. Je vindt het 30 dagen terug in Instellingen, bij Prullenmand." confirmLabel="Verwijderen"
      onDismiss=${() => setAskDelete(false)}
      onConfirm=${async () => {
        const id = client.id;
        onDismiss();
        await store.deleteClient(id);
        onDeleted?.();
        toast('Project verwijderd', { label: 'Ongedaan maken', onClick: () => store.restoreClient(id) });
      }} />`;
  }

  return html`<${Dialog} onDismiss=${onDismiss} cls="row-dialog" sticky>
    <div class="dialog-body">
      <div class="card-title">${client ? 'Project wijzigen' : 'Nieuw project'}</div>
      ${CLIENT_GROUPS.map((g) => html`<section key=${g.title} class="fgroup">
        <div class="fgroup-title">${g.title}</div>
        <div class="fgrid">
          ${g.fields.map((f) => {
            const opts = f.suggest ? suggestionsFor(data, client?.id, null, f) : [];
            return html`<${Field} key=${f.key} f=${f} value=${v[f.key]} onInput=${set(f.key)} options=${opts}
              autoFocus=${f.key === 'name' && !client && !touch()} tried=${tried}
              error=${f.key === 'name' && tried && empty ? 'Geef de klantnaam in.' : ''}
              warn=${f.key === 'name' && twin ? 'Er is al een project met deze naam.' : ''} />`;
          })}
        </div>
      </section>`)}
      <section class="fgroup">
        <div class="fgroup-title">Project</div>
        <div class="field">
          <span class="field-label">Soort klant</span>
          <div class="seg" role="group" aria-label="Soort klant">
            ${MARKETS.map((m) => html`<button type="button" key=${m.key} class=${v.market === m.key ? 'on' : ''} aria-pressed=${v.market === m.key}
              onClick=${() => set('market')(v.market === m.key ? '' : m.key)}>${m.label}</button>`)}
          </div>
        </div>
        <label class="field">
          <span class="field-label">Datum installatie</span>
          <span class="date-row">
            <input type="date" value=${v.installDate} onInput=${(e) => set('installDate')(e.currentTarget.value)} />
            ${v.installDate && html`<${IconButton} icon="i_close" label="Datum wissen" onClick=${(e) => { e.preventDefault(); set('installDate')(''); }} />`}
          </span>
        </label>
        <label class="field wide">
          <span class="field-label">Opmerkingen</span>
          <textarea rows="3" value=${v.note} onInput=${(e) => set('note')(e.currentTarget.value)}></textarea>
        </label>
        ${client && html`<div class="setting-row"><div><b>Opgeleverd</b><div class="small faint">Verdwijnt uit Lopend</div></div>
          <${Switch} checked=${v.done} onChange=${set('done')} label="Opgeleverd" /></div>`}
      </section>
      ${client && html`<${Button} kind="ghost" icon="i_delete" cls="danger-text align-start" onClick=${() => setAskDelete(true)}>Project verwijderen…<//>`}
    </div>
    <${DialogButtons}>
      <${Button} onClick=${onDismiss}>Annuleren<//>
      <${Button} kind="primary" onClick=${save}>${client ? 'Bewaren' : 'Maken'}<//>
    <//>
  <//>`;
}

// ---- regel (toestel, VLAN, patchlat, frequentie) maken of wijzigen

/** Kopie van een regel voor "Nog een" en "Kopiëren": zonder wat per toestel anders is (serienummer, IP…). */
export function copyOf(r) {
  const out = { ...r };
  for (const f of fieldsOf(r.kind)) if (f.unique || f.warn) out[f.key] = '';
  if (r.kind === 'device') { out.port = ''; out.note = ''; out.issue = ''; }
  if (r.kind === 'panel') out.ports = [];
  if (r.kind === 'freq') { out.group = ''; out.channel = ''; }
  delete out.id;
  return out;
}

/**
 * Wat er met een getypt patchpunt aan de hand is, met de patchlatten van de klant erbij:
 * { ok, lat, label } als het bij een patchlat hoort, anders { need, msg } met need = 'lat' (enkel een nummer: kies de
 * patchlat), 'number' (nummer ontbreekt), 'create' (patchlat bestaat nog niet) of 'size' (nummer te hoog).
 */
function patchState(value, panels) {
  const t = String(value ?? '').trim();
  if (!t) return null;
  const p = parsePatch(t);
  if (!p) {
    if (/^\d+$/.test(t)) return { need: 'lat', n: +t, msg: panels.length ? 'Kies het patch panel.' : 'Maak eerst een patch panel.' };
    return { need: 'number', msg: `Vul het poortnummer aan (bv. ${tidyPrefix(t) || 'A'}12).` };
  }
  const lat = panels.find((x) => x.prefix === p.prefix);
  if (!lat) return { need: 'create', prefix: p.prefix, n: p.n, msg: `Patch panel ${p.prefix} bestaat nog niet.` };
  if (p.n > lat.size) return { need: 'size', msg: `${panelName(lat)} heeft ${lat.size} poorten (${p.prefix}1 tot ${p.prefix}${lat.size}).` };
  return { ok: true, lat, label: p.prefix + p.n };
}

/** Eerste prefix die nog vrij is (A, B, … Z, AA, AB…), voor een nieuwe patchlat. */
function nextPrefix(panels) {
  const used = new Set(panels.map((p) => p.prefix));
  for (let i = 0; i < 26 * 27; i++) {
    const t = i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26));
    if (!used.has(t)) return t;
  }
  return '';
}

export function RowDialog({ clientId, kind, row, copy, again, preset, onDismiss, onSaved, onCopy, onAgain }) {
  const data = useData();
  const K = KINDS[kind];
  const fields = fieldsOf(kind);
  const src = row ?? copy ?? preset ?? {};
  const [v, setV] = useState(() => {
    const out = Object.fromEntries(fields.map((f) => [f.key, src[f.key] ?? '']));
    // Oude waarden meteen in de vaste vorm (aa-bb-… → AA:BB:…, a012 → A12).
    if (kind === 'device') {
      out.mac = macFrom(out.mac) ?? out.mac;
      if (parsePatch(out.patch)) out.patch = patchKey(out.patch);
    }
    if (kind === 'panel' && !row && !out.prefix) out.prefix = nextPrefix(rowsOf(store.data, clientId, 'panel'));
    // Switch: de gekoppelde switch (of, bij oude gegevens, die met dezelfde naam).
    const sw = kind === 'device' ? switchOf(rowsOf(store.data, clientId), { ...out, kind: 'device', id: src.id ?? '', switchId: src.switchId ?? '' }) : null;
    return {
      ...out, system: src.system ?? '', issue: src.issue ?? '', notOurs: !!src.notOurs, size: String(src.size ?? 24),
      swPorts: src.swPorts ? String(src.swPorts) : '', switchId: sw?.id ?? '', ...(sw ? { switch: switchName(sw) } : {}),
    };
  });
  const set = (k) => (x) => setV((o) => ({ ...o, [k]: x }));
  const [tried, setTried] = useState(false);
  const [scanFor, setScanFor] = useState(null); // veld
  const [askShrink, setAskShrink] = useState(false);
  const [picking, setPicking] = useState(null); // true, of id van de patchlat om mee te beginnen
  const [newLat, setNewLat] = useState(null); // { prefix, n } voor een nieuwe patchlat vanuit een toestel
  const [swPick, setSwPick] = useState(null); // 'switch' (switch kiezen) of 'port' (poort kiezen)
  const [newSwitch, setNewSwitch] = useState(null); // preset voor een nieuwe switch vanuit een toestel
  const body = useRef(null);

  const client = data.clients.find((c) => c.id === clientId);
  const rows = rowsOf(data, clientId);
  const panels = rows.filter((r) => r.kind === 'panel' && r.prefix).sort((a, b) => collator.compare(a.prefix, b.prefix));
  // Dubbels: meteen tonen terwijl je typt. Uniek = bewaren lukt niet; anders enkel een opmerking.
  const errors = {};
  const warns = {};
  const helps = {};
  for (const f of fields) {
    if (!f.unique && !f.warn) continue;
    const other = findSame(rows, kind, f.key, v[f.key], row?.id);
    if (!other) continue;
    if (f.unique) errors[f.key] = `Al gebruikt bij ${rowName(other)}.`;
    else warns[f.key] = `Ook bij ${rowName(other)}.`;
  }
  const patch = kind === 'device' ? patchState(v.patch, panels) : null;
  if (patch && !patch.ok) errors.patch = patch.msg;
  else if (patch?.ok && !errors.patch) {
    const lat = patch.lat;
    helps.patch = join('Patch panel ' + lat.prefix, lat.name, lat.location, lat.ports[parsePatch(patch.label).n - 1]?.desc);
  }
  // Patchpunten die al door een ander toestel gebruikt worden (voor de keuze van de patchlat bij enkel een nummer).
  const taken = patch?.need === 'lat' ? patchMap(rows.filter((r) => r.id !== row?.id)) : null;
  // IP-adres: in welk VLAN het valt (als de VLAN's een IP-range hebben).
  if (kind === 'device' && !fmtError({ fmt: 'ip' }, v.ip) && v.ip && !warns.ip) {
    const ranged = rows.filter((r) => r.kind === 'vlan' && isCidr(r.ipRange) && r.ipRange.includes('/'));
    const vlan = ranged.find((r) => inRange(v.ip, r.ipRange));
    if (vlan) helps.ip = rowName(vlan);
    else if (ranged.length) warns.ip = "Valt in geen enkel VLAN.";
  }
  // Switch en poort: de switch staat bij de toestellen (switchId) of enkel als naam (oude gegevens).
  const swRow = kind === 'device' && v.switchId ? rows.find((x) => x.id === v.switchId && x.kind === 'device') ?? null : null;
  const swText = swRow ? '' : String(v.switch ?? '').trim();
  const others = rows.filter((x) => x.id !== row?.id);
  const swCount = swRow ? switchCount(swRow) : 0; // 0 = aantal poorten niet gekend
  const swUsed = swRow ? switchLinks(others).get(swRow.id) ?? new Map() : new Map();
  if (kind === 'device') {
    const n = portNum(v.port);
    const changed = !row || portNum(row.port) !== n || (row.switchId || '') !== v.switchId || uniqKey(row.switch) !== uniqKey(v.switch);
    if (String(v.port).trim() && !swRow && !swText) errors.port = 'Kies eerst een switch.';
    else if (n && swRow && swCount && n > swCount) errors.port = `${switchName(swRow)} heeft ${swCount} poorten.`;
    else if (n && !fmtError({ fmt: 'port' }, v.port)) {
      const other = sameSwitchPort(rows, { ...v, kind: 'device', id: row?.id ?? '' }, row?.id);
      if (other && changed) errors.port = `Poort ${n} is al in gebruik door ${rowName(other)}.`;
      else if (other) warns.port = `Ook in gebruik door ${rowName(other)}.`;
    }
  }
  // Een switch met toestellen erop: niet minder poorten dan de hoogste poort in gebruik.
  const myLinks = kind === 'device' && row ? switchLinks(rows).get(row.id) ?? new Map() : new Map();
  const myMax = Math.max(0, ...myLinks.keys());
  if (kind === 'device' && isSwitch(v) && v.swPorts) {
    const sp = parseInt(v.swPorts, 10) || 0;
    if (sp < 1 || sp > MAX_SWITCH_PORTS) errors.swPorts = `Tussen 1 en ${MAX_SWITCH_PORTS} poorten.`;
    else if (sp < myMax) errors.swPorts = `Poort ${myMax} is in gebruik door ${rowName(myLinks.get(myMax))}.`;
  }
  if (kind === 'panel' && !v.prefix && tried) errors.prefix = 'Geef een prefix (1 tot 3 letters).';
  const size = Math.min(MAX_PORTS, Math.max(1, parseInt(v.size, 10) || 0));
  const badSize = kind === 'panel' && !(parseInt(v.size, 10) >= 1 && parseInt(v.size, 10) <= MAX_PORTS);
  const badFmt = fields.some((f) => fmtError(f, v[f.key]));
  const empty = kind === 'panel' ? !v.prefix
    : fields.every((f) => !String(v[f.key]).trim()) && !v.system && !v.issue;

  const fieldsOut = () => {
    const out = Object.fromEntries(fields.map((f) => [f.key, String(v[f.key]).trim()]));
    if (kind === 'device') {
      Object.assign(out, { mac: tidyMac(out.mac), system: v.system, issue: v.issue, notOurs: v.notOurs, swPorts: isSwitch(v) ? Math.min(MAX_SWITCH_PORTS, parseInt(v.swPorts, 10) || 0) : 0 });
      if (parsePatch(out.patch)) out.patch = patchKey(out.patch);
      // Switch: naam en locatie volgen de gekoppelde switch; zonder switch ook geen poort.
      out.switchId = swRow ? swRow.id : '';
      if (swRow) { out.switch = switchName(swRow); out.switchLoc = switchLocOf(rows, swRow); }
      if (!swRow && !out.switch) { out.port = ''; out.switchLoc = ''; }
      if (out.port) out.port = String(portNum(out.port));
    }
    if (kind === 'freq') out.freq = tidyFreq(out.freq);
    if (kind === 'panel') { out.prefix = tidyPrefix(out.prefix); out.size = size; if (row) out.ports = row.ports; }
    return out;
  };

  // Patchlat wijzigen: toestellen op een poort die wegvalt verliezen hun patchpunt; een nieuwe prefix gaat mee naar
  // de toestellen (A12 → B12).
  const links = kind === 'panel' && row?.prefix ? patchMap(rows) : new Map();
  const linkedAt = (i) => links.get(portLabel(row, i));
  const lostDevices = row && kind === 'panel' ? Array.from({ length: row.size }, (_, i) => i).filter((i) => i >= size && linkedAt(i)).map(linkedAt) : [];

  const save = async (shrinkOk = false, more = false) => {
    if (empty || badSize || badFmt || Object.keys(errors).length) {
      setTried(true);
      setTimeout(() => body.current?.querySelector('[aria-invalid="true"], .tone-text-red')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 30);
      return;
    }
    // Minder poorten terwijl de laatste poorten ingevuld of gekoppeld zijn: eerst vragen.
    if (kind === 'panel' && row && !shrinkOk && size < row.size
      && (row.ports.slice(size).some((p) => p.desc || p.device) || lostDevices.length)) { setAskShrink(true); return; }
    const out = fieldsOut();
    if (row) {
      const moves = [];
      if (kind === 'panel' && row.prefix) {
        for (let i = 0; i < row.size; i++) {
          const dev = linkedAt(i);
          if (!dev) continue;
          if (i >= size) moves.push([dev.id, { patch: '' }]);
          else if (out.prefix !== row.prefix) moves.push([dev.id, { patch: out.prefix + (i + 1) }]);
        }
      }
      // Een switch: de toestellen erop volgen een nieuwe naam of locatie.
      if (kind === 'device' && myLinks.size) {
        const me = { ...row, ...out };
        const name = switchName(me);
        const loc = switchLocOf(rows.map((x) => (x.id === row.id ? me : x)), me);
        for (const d of rows) {
          if (d.kind !== 'device' || d.id === row.id || switchOf(rows, d)?.id !== row.id) continue;
          if (d.switch !== name || d.switchLoc !== loc || d.switchId !== row.id) moves.push([d.id, { switch: name, switchLoc: loc, switchId: row.id }]);
        }
      }
      await store.editRows([[row.id, out], ...moves]);
      onDismiss();
      onSaved?.(store.data.clientRows.find((x) => x.id === row.id), false);
    } else {
      const x = await store.addRow(clientId, kind, out);
      onDismiss();
      if (more && onAgain) { toast(K.label + ' bewaard'); onAgain(x); } else onSaved?.(x, true);
    }
  };

  if (askShrink) {
    const lost = row.ports.slice(size).filter((p) => p.desc || p.device).length;
    const text = join(lost && `${plural(lost, 'ingevulde poort valt', 'ingevulde poorten vallen')} weg (vanaf ${portLabel(row, size)}).`,
      lostDevices.length && `${plural(lostDevices.length, 'toestel verliest zijn', 'toestellen verliezen hun')} patchpunt.`).replace(' · ', ' ');
    return html`<${ConfirmDialog} kind="warning" icon="i_warning" title="Minder poorten?" text=${text} confirmLabel="Toch bewaren"
      onDismiss=${() => setAskShrink(false)} onConfirm=${() => { setAskShrink(false); save(true); }} />`;
  }

  const remove = async () => {
    onDismiss();
    await store.deleteRows([row.id]);
    toast(K.label + ' verwijderd', { label: 'Ongedaan maken', onClick: () => store.restoreRows([row.id]) });
  };

  const fieldEl = (f) => {
    if (f.link) return null; // switch, poort en switchlocatie: eigen blok (switchBlock)
    const opts = f.suggest ? suggestionsFor(data, clientId, kind, f, v) : [];
    const isPatch = kind === 'device' && f.key === 'patch';
    const val = String(v[f.key] ?? '').trim();
    // Knoppen rechts in het veld: webpagina openen (IP), kopiëren (als er iets in staat), scannen, patchpunt kiezen.
    const buttons = [
      f.fmt === 'ip' && kind === 'device' && isIp(val) && { icon: 'i_open', label: 'Webpagina openen', onClick: () => openIp(val) },
      (f.key === 'serial' || f.key === 'mac' || (kind === 'device' && f.key === 'ip')) && val && { icon: 'i_copy', label: f.label + ' kopiëren', title: 'Kopiëren', onClick: () => copyText(val, f.label + ' gekopieerd') },
      f.scan && { icon: 'i_scan', label: f.label + ' scannen', title: 'Scannen', onClick: () => setScanFor(f) },
      isPatch && { icon: 'grid_view', label: 'Patchpunt kiezen', onClick: () => setPicking(true) },
    ].filter(Boolean);
    return html`<${Field} key=${f.key} f=${f} value=${v[f.key]} onInput=${set(f.key)} options=${opts}
      error=${errors[f.key]} warn=${warns[f.key]} help=${helps[f.key]} tried=${tried} buttons=${buttons}>
      ${isPatch && patch?.need === 'lat' && panels.length > 0 && html`<span class="chip-wrap lat-chips">
        ${panels.map((x) => {
          const used = taken.get(x.prefix + patch.n);
          const off = patch.n > x.size || !!used;
          return html`<button type="button" key=${x.id} class=${'lat-chip' + (off ? ' off' : '')} disabled=${off}
            onClick=${(e) => { e.preventDefault(); set('patch')(x.prefix + patch.n); }}>
            <b class="mono">${x.prefix}${patch.n}</b><span>${used ? 'in gebruik' : patch.n > x.size ? 'bestaat niet' : x.name || x.location || 'Patch panel ' + x.prefix}</span></button>`;
        })}
      </span>`}
      ${isPatch && (patch?.need === 'create' || (patch?.need === 'lat' && !panels.length)) && html`<${Button} icon="i_add" cls="align-start small-btn"
        onClick=${(e) => { e.preventDefault(); setNewLat({ prefix: patch.prefix ?? nextPrefix(panels), n: patch.n }); }}>
        ${patch.prefix ? `Patch panel ${patch.prefix} aanmaken` : 'Nieuw patch panel'}<//>`}
    <//>`;
  };
  const systems = [...new Set([...systemsFor(client?.market), ...(v.system ? [v.system] : [])])];

  // Switch en poort: kaart met de gekozen switch (tik = andere kiezen), daaronder de poort. Zonder switch enkel een knop.
  const setSwitch = (sw) => setV((o) => ({ ...o, switchId: sw?.id ?? '', switch: sw ? switchName(sw) : '', switchLoc: sw ? switchLocOf(rows, sw) : '',
    // Poort houden bij dezelfde switch, of als een oude switchnaam nu een echte switch wordt.
    port: sw && (o.switchId === sw.id || (!o.switchId && String(o.switch ?? '').trim())) ? o.port : '' }));
  const switchBlock = () => {
    const portF = fields.find((f) => f.key === 'port');
    const free = swCount ? swCount - [...swUsed.keys()].filter((n) => n <= swCount).length : 0;
    return html`<div class="field wide">
      <span class="field-label">Switch</span>
      ${swRow ? html`<div class="pick-card">
          <button type="button" class="pick-main" onClick=${() => setSwPick('switch')}>
            <span class="dev-ic"><${Icon} name=${deviceIcon(swRow)} size=${18} /></span>
            <span class="pick-t"><b class="ellipsis">${switchName(swRow)}</b>
              ${switchLocOf(rows, swRow) && html`<span class="small faint ellipsis">${switchLocOf(rows, swRow)}</span>`}
              ${swCount > 0 && html`<span class="small faint">${free} van ${swCount} poorten vrij</span>`}</span>
            <span class="link-btn">Wijzigen</span>
          </button>
          <${IconButton} icon="i_close" label="Switch loskoppelen" onClick=${() => setSwitch(null)} />
        </div>`
      : swText ? html`<div class="pick-card">
          <div class="pick-main static"><span class="dev-ic"><${Icon} name="rk_switch" size=${18} /></span>
            <span class="pick-t"><b class="ellipsis">${swText}</b><span class="small tone-text-orange">Staat niet bij de toestellen</span></span></div>
          <${IconButton} icon="i_close" label="Switch loskoppelen" onClick=${() => setSwitch(null)} />
        </div>
        <div class="btn-row wrap">
          <${Button} icon="i_add" cls="small-btn" onClick=${() => setNewSwitch({ zone: swText })}>Toevoegen als switch<//>
          <${Button} kind="ghost" cls="small-btn" onClick=${() => setSwPick('switch')}>Andere kiezen<//>
        </div>`
      : html`<button type="button" class="pick-choose" onClick=${() => setSwPick('switch')}>
          <${Icon} name="rk_switch" size=${22} /><span>Kies een switch</span><${Icon} name="i_chev_right" size=${18} />
        </button>`}
    </div>
    ${(swRow || swText) && html`<div class="fgrid"><${Field} f=${portF} value=${v.port} onInput=${set('port')} error=${errors.port} warn=${warns.port} tried=${tried}
      help=${swRow && portNum(v.port) && !errors.port && !warns.port ? 'Vrij' : ''}
      buttons=${swRow ? [{ icon: 'grid_view', label: 'Poort kiezen', onClick: () => setSwPick('port') }] : []} /></div>`}`;
  };

  return html`<${Dialog} onDismiss=${onDismiss} cls="row-dialog" sticky>
    <div class="dialog-body" ref=${body}>
      <div class="card-title">${row ? K.label + ' wijzigen' : copy && !again ? 'Nieuw (kopie)' : K.label + ' toevoegen'}</div>
      ${K.groups.map((g) => html`<section key=${g.title} class="fgroup">
        ${K.groups.length > 1 && html`<div class="fgroup-title">${g.title}</div>`}
        <div class="fgrid">${g.fields.map(fieldEl)}</div>
        ${kind === 'device' && g.title === 'Toestel' && html`
          <div class="field">
            <span class="field-label">Systeem</span>
            <div class="chip-wrap tight" role="group" aria-label="Systeem">
              ${systems.map((s) => html`<${FilterChip} key=${s} selected=${v.system === s} onClick=${() => set('system')(v.system === s ? '' : s)}>${s}<//>`)}
            </div>
          </div>`}
        ${kind === 'device' && g.title === 'Hardware' && isSwitch(v) && html`<div class="field">
            <span class="field-label">Aantal poorten</span>
            <div class="chip-wrap" role="group" aria-label="Aantal poorten">
              ${PORT_SIZES.map((n) => html`<${FilterChip} key=${n} selected=${String(n) === v.swPorts} onClick=${() => set('swPorts')(String(n) === v.swPorts ? '' : String(n))}>${n}<//>`)}
              <input class=${'size-in mono-in' + (errors.swPorts ? ' err' : '')} type="text" inputmode="numeric" aria-label="Ander aantal poorten" placeholder="Ander"
                aria-invalid=${errors.swPorts ? 'true' : null} value=${PORT_SIZES.includes(+v.swPorts) ? '' : v.swPorts}
                onInput=${(e) => set('swPorts')(e.currentTarget.value.replace(/\D/g, '').slice(0, 2))} />
            </div>
            ${errors.swPorts ? html`<span class="field-help tone-text-red" role="alert">${errors.swPorts}</span>`
              : !v.swPorts && guessPorts(v) ? html`<span class="field-help faint">Uit het model: ${guessPorts(v)} poorten</span>` : null}
          </div>`}
        ${kind === 'device' && g.title === 'Aansluiting' && switchBlock()}
        ${kind === 'device' && g.title === 'Opvolging' && html`
          <div class="field">
            <span class="field-label">Issue</span>
            <div class="chip-wrap" role="group" aria-label="Issue">
              <${FilterChip} selected=${!v.issue} onClick=${() => set('issue')('')}>Geen<//>
              ${ISSUES.map((i) => html`<${FilterChip} key=${i.key} selected=${v.issue === i.key} onClick=${() => set('issue')(i.key)}>${i.label}<//>`)}
            </div>
          </div>
          <div class="setting-row"><div><b>Niet door ons geleverd</b></div>
            <${Switch} checked=${v.notOurs} onChange=${set('notOurs')} label="Niet door ons geleverd" /></div>`}
      </section>`)}
      ${kind === 'panel' && html`<div class="field">
        <span class="field-label">Aantal poorten</span>
        <div class="chip-wrap">
          ${PANEL_SIZES.map((n) => html`<${FilterChip} key=${n} selected=${String(n) === v.size} onClick=${() => set('size')(String(n))}>${n}<//>`)}
          <input class=${'size-in mono-in' + (badSize ? ' err' : '')} type="text" inputmode="numeric" aria-label="Ander aantal" value=${v.size}
            onFocus=${(e) => e.currentTarget.select()} onInput=${(e) => set('size')(e.currentTarget.value.replace(/\D/g, '').slice(0, 3))} />
        </div>
        ${badSize ? html`<span class="field-help tone-text-red" role="alert">Tussen 1 en ${MAX_PORTS}.</span>`
          : v.prefix ? html`<span class="field-help faint mono">${v.prefix}1 – ${v.prefix}${size}</span>` : null}
      </div>`}
      ${tried && empty && kind !== 'panel' && html`<span class="field-help tone-text-red" role="alert">Vul minstens één veld in.</span>`}
      ${!row && onAgain && html`<${Button} kind="ghost" icon="i_add" cls="align-start" onClick=${() => save(false, true)}>Bewaren en nog een<//>`}
      ${row && html`<div class="btn-row wrap dialog-extra">
        ${kind !== 'panel' && onCopy && html`<${Button} kind="ghost" icon="i_copy" onClick=${() => { onDismiss(); onCopy(copyOf({ ...row, ...fieldsOut() })); }}>Kopiëren<//>`}
        <${Button} kind="ghost" icon="i_delete" cls="danger-text" onClick=${remove}>Verwijderen<//>
      </div>`}
    </div>
    <${DialogButtons}>
      <${Button} onClick=${onDismiss}>Annuleren<//>
      <${Button} kind="primary" onClick=${() => save()}>Bewaren<//>
    <//>
    ${scanFor && html`<${ScanDialog} label=${scanFor.label} onDismiss=${() => setScanFor(null)}
      onCode=${(code) => {
        if (scanFor.key !== 'mac') { set(scanFor.key)(code); return; }
        const mac = macFrom(code);
        if (mac) set('mac')(mac); else toast('Geen MAC-adres in deze code');
      }} />`}
    ${picking && html`<${PatchPicker} panels=${panels} rows=${rows} value=${v.patch} self=${row?.id} start=${picking}
      onPick=${(label) => { set('patch')(label); setPicking(null); }} onDismiss=${() => setPicking(null)}
      onNew=${() => { setPicking(null); setNewLat({ prefix: nextPrefix(panels) }); }} />`}
    ${swPick === 'switch' && html`<${SwitchPicker} rows=${rows} self=${row?.id} value=${v.switchId} near=${v.room}
      onPick=${(sw) => { setSwitch(sw); setSwPick(sw ? 'port' : null); }} onDismiss=${() => setSwPick(null)}
      onNew=${() => { setSwPick(null); setNewSwitch({}); }} />`}
    ${swPick === 'port' && swRow && html`<${SwitchPortPicker} sw=${swRow} count=${swCount} used=${swUsed} value=${portNum(v.port)}
      onPick=${(n) => { set('port')(String(n)); setSwPick(null); }} onDismiss=${() => setSwPick(null)} />`}
    ${newSwitch && html`<${RowDialog} clientId=${clientId} kind="device" preset=${{ system: 'Switch', floor: v.floor, room: v.room, ...newSwitch }}
      onDismiss=${() => setNewSwitch(null)}
      onSaved=${(x) => { if (!x) return; setSwitch(x); toast('Switch bewaard'); if (!portNum(v.port)) setTimeout(() => setSwPick('port'), 0); }} />`}
    ${newLat && html`<${RowDialog} clientId=${clientId} kind="panel" preset=${{ prefix: newLat.prefix }} onDismiss=${() => setNewLat(null)}
      onSaved=${(x) => {
        if (!x) return;
        if (newLat.n && newLat.n <= x.size) set('patch')(x.prefix + newLat.n);
        else setPicking(x.id);
        toast('Patch panel bewaard');
      }} />`}
  <//>`;
}

/** Switch kiezen voor een toestel: de switches van het project (die in dezelfde ruimte eerst), of een nieuwe maken. */
function SwitchPicker({ rows, self, value, near, onPick, onNew, onDismiss }) {
  const links = switchLinks(rows);
  const nearKey = uniqKey(near);
  const list = rows.filter((r) => r.kind === 'device' && r.id !== self && (isSwitch(r) || r.id === value))
    .sort((a, b) => (b.id === value) - (a.id === value) || (!!nearKey && uniqKey(b.room) === nearKey) - (!!nearKey && uniqKey(a.room) === nearKey)
      || collator.compare(switchName(a), switchName(b)));
  return html`<${Dialog} onDismiss=${onDismiss} cls="row-dialog rk-pickdlg" sticky>
    <div class="dialog-body">
      <div class="rk-pick-top"><div class="card-title">Kies een switch</div></div>
      <div class="rk-pick-list" role="radiogroup" aria-label="Switch">
        ${list.length === 0 ? html`<div class="small faint rk-none">Nog geen switches in dit project.</div>`
          : list.map((r) => {
            const n = switchCount(r);
            const used = links.get(r.id)?.size ?? 0;
            return html`<button type="button" key=${r.id} role="radio" aria-checked=${r.id === value} class=${'rk-opt' + (r.id === value ? ' on' : '')}
              onClick=${() => { onPick(r); }}>
              <span class="dev-ic"><${Icon} name=${deviceIcon(r)} size=${18} /></span>
              <span class="rk-li-t"><b class="ellipsis">${switchName(r)}</b>
                <span class="small faint ellipsis">${join(switchLocOf(rows, r), n ? `${n - used} van ${n} vrij` : used ? `${used} in gebruik` : '')}</span></span>
              <span class="rk-check">${r.id === value && html`<${Icon} name="i_check" size=${16} />`}</span>
            </button>`;
          })}
      </div>
      <${Button} icon="i_add" cls="align-start" onClick=${onNew}>Nieuwe switch<//>
    </div>
    <${DialogButtons}><${Button} onClick=${onDismiss}>Annuleren<//><//>
  <//>`;
}

/** Poort van een switch kiezen: bezette poorten staan grijs met het toestel erop. */
function SwitchPortPicker({ sw, count, used, value, onPick, onDismiss }) {
  // Aantal poorten niet gekend: tot de hoogste poort in gebruik, minstens 24.
  const n = count || Math.min(MAX_SWITCH_PORTS, Math.max(24, ...used.keys(), value || 0));
  return html`<${Dialog} onDismiss=${onDismiss} cls="patch-dialog">
    <div class="dialog-body">
      <div class="card-title">Poort op ${switchName(sw)}</div>
      ${!count && html`<div class="small faint">Aantal poorten nog niet ingevuld bij deze switch.</div>`}
      <div class="port-grid" role="list">${Array.from({ length: n }, (_, i) => {
        const p = i + 1;
        const dev = used.get(p);
        return html`<button type="button" key=${p} role="listitem" class=${'pg' + (dev ? ' used' : '') + (value === p ? ' on' : '')} disabled=${!!dev}
          title=${dev ? 'In gebruik: ' + rowName(dev) : ''} aria-label=${'Poort ' + p + (dev ? ', in gebruik' : '')} onClick=${() => onPick(p)}>
          <b>${p}</b><span class="pg-sub">${dev ? dev.zone || rowName(dev) : ''}</span>
        </button>`;
      })}</div>
    </div>
    <${DialogButtons}><${Button} onClick=${onDismiss}>Annuleren<//><//>
  <//>`;
}

/** Patchpunt kiezen: eerst de patchlat (als er meerdere zijn), dan een vrije poort. */
function PatchPicker({ panels, rows, value, self, start, onPick, onNew, onDismiss }) {
  const links = patchMap(rows.filter((r) => r.id !== self));
  const cur = parsePatch(value) ? patchKey(value) : '';
  const [sel, setSel] = useState(() => (panels.find((p) => p.id === start) ?? panels.find((p) => p.prefix === parsePatch(value)?.prefix) ?? panels[0])?.id);
  const p = panels.find((x) => x.id === sel) ?? panels[0];
  const free = (x) => x.size - x.ports.filter((_, i) => links.has(portLabel(x, i))).length;
  return html`<${Dialog} onDismiss=${onDismiss} cls="patch-dialog">
    <div class="dialog-body">
      <div class="card-title">Patchpunt kiezen</div>
      ${!p ? html`<div class="sub">Nog geen patch panels.</div>` : html`
        ${panels.length > 1 ? html`<div class="lat-pick" role="radiogroup" aria-label="Patch panel">${panels.map((x) => html`<button type="button" key=${x.id}
          role="radio" aria-checked=${x.id === p.id} class=${'lat-btn' + (x.id === p.id ? ' on' : '')} onClick=${() => setSel(x.id)}>
          <span class="lat-badge mono">${x.prefix}</span>
          <span class="lat-text"><b class="ellipsis">${panelName(x)}</b><span class="small faint ellipsis">${join(x.location, free(x) + ' vrij')}</span></span>
        </button>`)}</div>`
        : html`<div class="lat-one"><span class="lat-badge mono">${p.prefix}</span>
          <span class="lat-text"><b class="ellipsis">${panelName(p)}</b><span class="small faint ellipsis">${join(p.location, free(p) + ' vrij')}</span></span></div>`}
        <div class="port-grid" role="list">${p.ports.map((q, i) => {
          const l = portLabel(p, i);
          const dev = links.get(l);
          return html`<button type="button" key=${l} role="listitem" class=${'pg' + (dev ? ' used' : '') + (cur === l ? ' on' : '')} disabled=${!!dev}
            title=${dev ? 'In gebruik: ' + rowName(dev) : q.desc} aria-label=${l + (dev ? ', in gebruik' : '')} onClick=${() => onPick(l)}>
            <b>${l}</b><span class="pg-sub">${dev ? dev.zone || rowName(dev) : q.desc}</span>
          </button>`;
        })}</div>
        <div class="small faint">Doorstreept = al in gebruik.</div>`}
    </div>
    <${DialogButtons}>
      <${Button} icon="i_add" onClick=${onNew}>Nieuw patch panel<//>
      <${Button} onClick=${onDismiss}>Annuleren<//>
    <//>
  <//>`;
}

// ---- één poort van een patchlat

/** Toestel op poort [i] van patchlat [p] (volgens zijn patchpunt), of null. */
const deviceAt = (rows, p, i) => (p.prefix ? patchMap(rows).get(portLabel(p, i)) ?? null : null);

function PortDialog({ clientId, panelId, index, onDismiss, onDevice }) {
  const data = useData();
  const p = data.clientRows.find((x) => x.id === panelId && !x.deletedAt);
  const startRows = () => rowsOf(store.data, clientId);
  const [i, setI] = useState(index);
  const [desc, setDesc] = useState(p?.ports[index]?.desc ?? '');
  const [dev, setDev] = useState(p?.ports[index]?.device ?? '');
  const [link, setLink] = useState(() => (p ? deviceAt(startRows(), p, index)?.id ?? '' : ''));
  // Eerst enkel bekijken; pas na Wijzigen zijn de velden aan te passen.
  const [edit, setEdit] = useState(false);
  useEffect(() => { if (!p) onDismiss(); }, [!p]);
  if (!p) return null;

  // Poort en gekoppeld toestel samen bewaren: het toestel krijgt dit patchpunt, een vorig toestel verliest het.
  const commit = async () => {
    const cur = store.data.clientRows.find((x) => x.id === panelId);
    if (!cur || i >= cur.size) return;
    const changes = [];
    if (cur.ports[i].desc !== desc.trim() || cur.ports[i].device !== dev.trim()) {
      changes.push([panelId, { ports: cur.ports.map((x, k) => (k === i ? { desc: desc.trim(), device: dev.trim() } : x)) }]);
    }
    const was = deviceAt(startRows(), cur, i)?.id ?? '';
    if (cur.prefix && link !== was) {
      if (was) changes.push([was, { patch: '' }]);
      if (link) changes.push([link, { patch: portLabel(cur, i) }]);
    }
    if (changes.length) await store.editRows(changes);
  };
  const goTo = async (k) => {
    await commit();
    const cur = store.data.clientRows.find((x) => x.id === panelId);
    setI(k);
    setDesc(cur?.ports[k]?.desc ?? '');
    setDev(cur?.ports[k]?.device ?? '');
    setLink(cur ? deviceAt(startRows(), cur, k)?.id ?? '' : '');
  };
  const save = async () => { await commit(); setEdit(false); };
  const cancel = () => {
    const cur = store.data.clientRows.find((x) => x.id === panelId);
    setDesc(cur?.ports[i]?.desc ?? '');
    setDev(cur?.ports[i]?.device ?? '');
    setLink(cur ? deviceAt(startRows(), cur, i)?.id ?? '' : '');
    setEdit(false);
  };

  const rows = rowsOf(data, clientId);
  const devices = rows.filter((r) => r.kind === 'device').sort((a, b) => (!!a.patch - !!b.patch) || collator.compare(rowName(a), rowName(b)));
  const devOpts = [...new Set(rows.filter((r) => r.kind === 'panel').flatMap((x) => x.ports.map((q) => q.device)).filter(Boolean))].sort(collator.compare);
  const descOpts = [...new Set([...rows.filter((r) => r.kind === 'device').map((r) => join(r.room, r.zone)),
    ...rows.filter((r) => r.kind === 'panel').flatMap((x) => x.ports.map((q) => q.desc))].filter(Boolean))].sort(collator.compare);
  const label = portLabel(p, i);
  const linked = devices.find((d) => d.id === link);

  return html`<${Dialog} onDismiss=${onDismiss} cls="port-dialog" sticky>
    <div class="dialog-body">
      <div class="port-dialog-head">
        <div class="card-title"><span class="mono">${label}</span> · ${panelName(p)}</div>
        <div class="port-nav">
          <${IconButton} icon="i_back" label="Vorige poort" cls=${i === 0 ? 'off' : ''} onClick=${() => i > 0 && goTo(i - 1)} />
          <span class="small faint">${i + 1}/${p.size}</span>
          <${IconButton} icon="i_back" label="Volgende poort" cls=${'flip' + (i >= p.size - 1 ? ' off' : '')} onClick=${() => i < p.size - 1 && goTo(i + 1)} />
        </div>
      </div>
      ${!edit && html`<div class="view-sec">
        <${ViewRow} label="Omschrijving" value=${desc || '–'} />
        ${linked ? html`<${ViewRow} label="Toestel">
          <button type="button" class="port-link" onClick=${() => { onDismiss(); onDevice?.(linked); }}><${Icon} name=${deviceIcon(linked)} size=${16} />${rowName(linked)}</button><//>`
          : !dev && html`<${ViewRow} label="Toestel" value="–" />`}
        ${dev && html`<${ViewRow} label=${linked ? 'Ander toestel' : 'Toestel (niet in de inventaris)'} value=${dev} />`}
      </div>`}
      ${edit && html`<${Field} f=${{ key: 'pdesc', label: 'Omschrijving', hint: 'bv. Vergaderzaal 1 · wand links', wide: true }} value=${desc} onInput=${setDesc}
        options=${descOpts} autoFocus=${!touch()} />`}
      ${!edit ? null : p.prefix ? html`<label class="field wide">
        <span class="field-label">Toestel uit de inventaris</span>
        <select class="field-select" value=${link} onChange=${(e) => setLink(e.currentTarget.value)}>
          <option value="">Geen</option>
          ${devices.map((d) => html`<option key=${d.id} value=${d.id}>${rowName(d)}${d.patch && d.id !== link ? ` (nu ${d.patch})` : ''}</option>`)}
        </select>
        ${linked && linked.patch && patchKey(linked.patch) !== label && html`<span class="field-help tone-text-orange">Verhuist van ${linked.patch} naar ${label}.</span>`}
      </label>` : html`<div class="small tone-text-orange">Geef dit patch panel een prefix om toestellen te koppelen.</div>`}
      ${edit && (!link || dev) && html`<${Field} f=${{ key: 'pdev', label: link ? 'Ander toestel' : 'Toestel (niet in de inventaris)', wide: true }} value=${dev}
        onInput=${setDev} options=${devOpts} />`}
      ${edit && (desc || dev || link) && html`<${Button} kind="ghost" icon="i_close" cls="align-start" onClick=${() => { setDesc(''); setDev(''); setLink(''); }}>Leegmaken<//>`}
    </div>
    ${edit ? html`<${DialogButtons}>
      <${Button} onClick=${cancel}>Annuleren<//>
      <${Button} kind="primary" onClick=${save}>Bewaren<//>
    <//>` : html`<${DialogButtons}>
      <${Button} onClick=${onDismiss}>Sluiten<//>
      <${Button} kind="primary" icon="i_edit" onClick=${() => setEdit(true)}>Wijzigen<//>
    <//>`}
  <//>`;
}

// ---- kaarten van de regels

/** [label, waarde, dubbel] → kleine tabel met de ingevulde velden. dubbel: 'err' (rood) of 'warn' (oranje). */
function KV({ items }) {
  const list = items.filter(([, v]) => v);
  return list.length ? html`<dl class="kv">${list.map(([l, v, bad, mono = true]) => html`<div key=${l} class="kv-row">
    <dt>${l}</dt><dd class=${(mono ? 'mono ' : '') + (bad === 'err' ? 'tone-text-red' : bad === 'warn' ? 'tone-text-orange' : '')}>${v}</dd>
  </div>`)}</dl>` : null;
}

const mark = (dups, key, id, level) => (dups[key]?.has(id) ? level : '');
const toneOf = (level) => (level === 'err' ? 'tone-text-red' : level === 'warn' ? 'tone-text-orange' : '');

export function IssuePill({ r }) {
  const issue = issueOf(r.issue);
  if (!issue) return null;
  return html`<span class=${'pill small-pill tone-' + issue.tone}>${issue.key === 'open' ? html`<${Icon} name="i_warning" size=${14} />` : null}${issue.key === 'open' ? 'Open' : issue.label}</span>`;
}

/**
 * Toestel als één compacte regel (gsm): icoon, naam met merk en model, daaronder IP en serienummer; rechts het
 * patchpunt. Alle andere gegevens zie je als je erop tikt.
 */
function DeviceRow({ r, dups, place, onClick }) {
  const what = join(r.brand, r.model);
  const title = r.zone || what || r.room || 'Toestel';
  const issue = issueOf(r.issue);
  const bad = dups.serial?.has(r.id) || dups.patch?.has(r.id);
  const bits = [
    place && (r.floor || r.room) && [join(r.floor, r.room), ''],
    r.ip && [r.ip, 'mono ' + toneOf(mark(dups, 'ip', r.id, 'warn'))],
    r.serial && ['SN ' + r.serial, 'mono ' + toneOf(mark(dups, 'serial', r.id, 'err'))],
  ].filter(Boolean);
  if (!bits.length && r.system) bits.push([r.system, '']);
  return html`<button type="button" role="listitem" data-row=${r.id} class=${'dev-row' + (issue?.key === 'open' ? ' is-issue' : '') + (bad ? ' bad' : '')} onClick=${onClick}>
    <span class="dev-ic"><${Icon} name=${deviceIcon(r)} size=${20} /></span>
    <span class="dev-main">
      <span class="dev-t"><b>${title}</b>${r.zone && what ? html`<span class="dev-what">${what}</span>` : null}</span>
      ${bits.length > 0 && html`<span class="dev-s">${bits.map(([t, cls], k) => html`<span key=${k} class=${cls}>${t}</span>`)}</span>`}
    </span>
    <span class="dev-side">
      ${r.patch && html`<span class=${'dev-patch mono ' + toneOf(mark(dups, 'patch', r.id, 'err'))}>${r.patch}</span>`}
      ${issue && (issue.key === 'open' ? html`<span class="dev-flag tone-text-red" title="Open issue"><${Icon} name="i_warning" size=${18} label="Open issue" /></span>`
        : html`<span class=${'dev-tag tone-text-' + issue.tone}>${issue.label}</span>`)}
    </span>
  </button>`;
}

/** Toestellen in groepen per ruimte (verdieping · ruimte), in de volgorde van de lijst. Zonder [grouped]: één groep. */
function groupsOf(list, grouped) {
  const groups = [];
  for (const r of list) {
    const k = grouped ? join(r.floor, r.room) || 'Zonder locatie' : '';
    const g = groups[groups.length - 1];
    if (g && g.k === k) g.rows.push(r); else groups.push({ k, rows: [r] });
  }
  return groups;
}

/** Kopje van een ruimte; tik om de toestellen eronder te verbergen of te tonen. */
function GroupHead({ g, closed, onToggle }) {
  return html`<button type="button" class=${'dev-group' + (closed ? ' closed' : '')} aria-expanded=${!closed} onClick=${onToggle}>
    <${Icon} name="i_back" size=${16} cls="dev-chev" /><span class="ellipsis">${g.k}</span><span class="dev-count">${g.rows.length}</span>
  </button>`;
}

/** Toestellen als compacte lijst; gesorteerd op locatie met een kopje per ruimte. */
function DeviceList({ list, dups, grouped, closed, onToggle, onOpen }) {
  return groupsOf(list, grouped).map((g) => html`<section key=${g.k || '-'} class="dev-sec">
    ${g.k && html`<${GroupHead} g=${g} closed=${closed.has(g.k)} onToggle=${() => onToggle(g.k)} />`}
    ${!closed.has(g.k) && html`<div class="card dev-list" role="list">${g.rows.map((r) => html`<${DeviceRow} key=${r.id} r=${r} dups=${dups} place=${!grouped}
      onClick=${() => onOpen(r)} />`)}</div>`}
  </section>`);
}

// ---- tabel (pc): één regel per toestel, VLAN of frequentie, alle belangrijke velden in kolommen

const cellOf = (v, cls = '') => (v ? html`<span class=${cls}>${v}</span>` : html`<span class="faint">–</span>`);
const stop = (e) => e.stopPropagation();
/** Cel met een waarde die je met één klik kopieert (knopje verschijnt als je over de regel gaat). */
const copyCell = (v, cls, label) => (v ? html`<span class="t-copy"><span class=${cls}>${v}</span>
  <button type="button" class="cp-btn" title="Kopiëren" aria-label=${label + ' kopiëren'} onClick=${(e) => { stop(e); copyText(v, label + ' gekopieerd'); }}>
    <${Icon} name="i_copy" size=${15} /></button></span>` : cellOf(v));
/** IP-adres als link naar de webpagina van het toestel, plus kopiëren. */
const ipCell = (v, cls) => (isIp(v) ? html`<span class="t-copy"><a class=${cls + ' ip-link'} href=${'http://' + v} target="_blank" rel="noopener noreferrer"
  title="Webpagina openen" onClick=${stop}>${v}</a>
  <button type="button" class="cp-btn" title="Kopiëren" aria-label="IP-adres kopiëren" onClick=${(e) => { stop(e); copyText(v, 'IP-adres gekopieerd'); }}>
    <${Icon} name="i_copy" size=${15} /></button></span>` : copyCell(v, cls, 'IP-adres'));
const TABLE_COLS = {
  device: [
    { key: 'dev', label: 'Toestel', sort: 'brand', cls: 'c-dev', cell: (r) => {
      const what = join(r.brand, r.model);
      return html`<span class="t-dev"><span class="dev-ic"><${Icon} name=${deviceIcon(r)} size=${18} /></span>
        <span class="t-dev-txt"><b>${r.zone || what || r.room || 'Toestel'}</b>
          ${(r.zone && what) || r.system ? html`<span class="small faint">${join(r.zone && what, r.system)}</span>` : null}
          ${r.note && html`<span class="small faint t-note">${r.note}</span>`}</span></span>`;
    } },
    { key: 'place', label: 'Locatie', sort: 'place', cell: (r) => cellOf(join(r.floor, r.room)) },
    { key: 'serial', label: 'Serienummer', cls: 'c-mono', cell: (r, d) => copyCell(r.serial, 'mono ' + toneOf(mark(d, 'serial', r.id, 'err')), 'Serienummer') },
    { key: 'ip', label: 'IP-adres', sort: 'ip', cls: 'c-mono', cell: (r, d) => ipCell(r.ip, 'mono ' + toneOf(mark(d, 'ip', r.id, 'warn'))) },
    { key: 'mac', label: 'MAC-adres', cls: 'c-mono', cell: (r, d) => copyCell(r.mac, 'mono ' + toneOf(mark(d, 'mac', r.id, 'warn')), 'MAC-adres') },
    { key: 'patch', label: 'Patch', sort: 'patch', cls: 'c-mono', cell: (r, d) => cellOf(r.patch, 'mono ' + toneOf(mark(d, 'patch', r.id, 'err'))) },
    { key: 'switch', label: 'Switch', cell: (r, d) => cellOf(join(r.switch, r.port && 'poort ' + r.port), toneOf(mark(d, 'swport', r.id, 'warn'))) },
    { key: 'state', label: '', cls: 'c-state', cell: (r) => html`<${IssuePill} r=${r} />${r.notOurs ? html`<span class="pill small-pill tone-gray">Niet door ons</span>` : null}` },
  ],
  vlan: [
    { key: 'id', label: 'ID', sort: 'id', cls: 'c-mono', cell: (r, d) => cellOf(r.vlanId, 'mono t-b ' + toneOf(mark(d, 'vlanId', r.id, 'warn'))) },
    { key: 'name', label: 'Doel', cell: (r) => cellOf(r.name, 't-b') },
    { key: 'ipRange', label: 'IP-range', cls: 'c-mono', cell: (r) => cellOf(r.ipRange, 'mono') },
    { key: 'subnet', label: 'Subnet', cls: 'c-mono', cell: (r) => cellOf(r.subnet, 'mono') },
    { key: 'gateway', label: 'Gateway', cls: 'c-mono', cell: (r) => cellOf(r.gateway, 'mono') },
    { key: 'dhcp', label: 'DHCP', cls: 'c-mono', cell: (r) => cellOf(r.dhcp, 'mono') },
    { key: 'ssid', label: 'SSID', cell: (r) => cellOf(r.ssid) },
    { key: 'note', label: 'Opmerkingen', cls: 'c-note', cell: (r) => cellOf(r.note, 'small') },
  ],
  freq: [
    { key: 'freq', label: 'Frequentie', sort: 'freq', cls: 'c-mono', cell: (r, d) => cellOf(r.freq && r.freq + ' MHz', 'mono t-b ' + toneOf(mark(d, 'freq', r.id, 'warn'))) },
    { key: 'dev', label: 'Toestel', cell: (r) => cellOf(join(r.brand, r.model)) },
    { key: 'room', label: 'Ruimte', cell: (r) => cellOf(r.room) },
    { key: 'group', label: 'Groep', cell: (r) => cellOf(r.group) },
    { key: 'channel', label: 'Kanaal', cell: (r) => cellOf(r.channel) },
    { key: 'note', label: 'Opmerkingen', cls: 'c-note', cell: (r) => cellOf(r.note, 'small') },
  ],
};

function RowTable({ kind, list, dups, sort, setSort, closed, onToggle, onOpen }) {
  const grouped = kind === 'device' && sort === 'place';
  // Per ruimte gegroepeerd: de kolom Locatie staat al in het kopje.
  const cols = TABLE_COLS[kind].filter((c) => !(grouped && c.key === 'place'));
  const sortable = SORTS[kind].length > 1;
  const groups = groupsOf(list, grouped);
  const line = (r) => {
    const bad = kind === 'device' && (dups.serial?.has(r.id) || dups.patch?.has(r.id));
    return html`<tr key=${r.id} tabIndex="0" data-row=${r.id} class=${(bad ? 'bad ' : '') + (r.issue === 'open' ? 'is-issue' : '')} onClick=${() => onOpen(r)}
      onKeyDown=${(e) => { if (e.key === 'Enter') onOpen(r); }}>${cols.map((c) => html`<td key=${c.key} class=${c.cls ?? ''}>${c.cell(r, dups)}</td>`)}</tr>`;
  };
  return html`<div class="card tbl-wrap"><table class=${'tbl tbl-' + kind}>
    <thead><tr>${cols.map((c) => html`<th key=${c.key} class=${c.cls ?? ''} aria-sort=${c.sort && c.sort === sort ? 'ascending' : null}>
      ${c.sort && sortable ? html`<button type="button" class=${'th-btn' + (c.sort === sort ? ' on' : '')} onClick=${() => setSort(c.sort)}>
        ${c.label}${c.sort === sort ? html`<${Icon} name="i_sort" size=${14} />` : null}</button>` : c.label}
    </th>`)}</tr></thead>
    ${groups.map((g) => html`<tbody key=${g.k || '-'}>
      ${g.k && html`<tr class="tbl-group"><td colspan=${cols.length}><${GroupHead} g=${g} closed=${closed.has(g.k)} onToggle=${() => onToggle(g.k)} /></td></tr>`}
      ${!closed.has(g.k) && g.rows.map(line)}
    </tbody>`)}
  </table></div>`;
}

function VlanCard({ r, dups, onClick }) {
  return html`<${Card} onClick=${onClick} cls="row-card">
    <div class="row-head">
      <span class="vlan-id mono">${r.vlanId || '–'}</span>
      <div class="row-titles"><div class="card-title clamp2">${r.name || 'VLAN ' + (r.vlanId || '')}</div>
        ${r.ssid && html`<div class="sub ellipsis">SSID ${r.ssid}</div>`}</div>
    </div>
    <${KV} items=${[['Range', r.ipRange], ['Subnet', r.subnet], ['Gateway', r.gateway], ['DHCP', r.dhcp]]} />
    ${r.note && html`<div class="small faint clamp2 row-note">${r.note}</div>`}
    ${dups.vlanId?.has(r.id) && html`<div class="chips"><span class="pill small-pill tone-orange">VLAN ID dubbel</span></div>`}
  <//>`;
}

function FreqCard({ r, dups, onClick }) {
  const dup = dups.freq?.has(r.id);
  return html`<${Card} onClick=${onClick} cls="row-card">
    <div class="row-head">
      <span class=${'freq-badge' + (dup ? ' warn' : '')}><${Icon} name="wifi_tethering" size=${20} /></span>
      <div class="row-titles">
        <div class="card-title">${r.freq ? r.freq + ' MHz' : 'Geen frequentie'}</div>
        <div class="sub ellipsis">${join(r.brand, r.model) || 'Toestel?'}</div>
      </div>
    </div>
    ${r.room && html`<div class="chips"><span class="chip"><${Icon} name="i_place" size=${14} />${r.room}</span></div>`}
    <${KV} items=${[['Groep', r.group], ['Kanaal', r.channel]]} />
    ${r.note && html`<div class="small faint clamp2 row-note">${r.note}</div>`}
    ${dup && html`<div class="chips"><span class="pill small-pill tone-orange">Zelfde frequentie als een ander toestel</span></div>`}
  <//>`;
}

const CARDS = { vlan: VlanCard, freq: FreqCard };

// ---- tabblad met een lijst (toestellen, VLAN's, frequenties)

// Gekozen sortering en filter per soort (blijven staan zolang de app open is).
const sortKept = { device: 'place' };
const filterKept = new Map();
// Dichtgeklapte ruimtes per project.
const closedKept = new Map();
const NONE = new Set();

function RowsTab({ client, kind, rows, query, setQuery, onOpen, flash, onFlashed }) {
  const K = KINDS[kind];
  const table = useTable();
  const [closed, setClosed] = useState(() => closedKept.get(client.id) ?? new Set());
  // Toestel aanwijzen (vanuit de patchlijst): ernaartoe scrollen en even laten oplichten.
  useEffect(() => {
    if (!flash) return undefined;
    const el = document.querySelector(`[data-row="${flash}"]`);
    if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('flash'); }
    const t = setTimeout(() => { el?.classList.remove('flash'); onFlashed?.(); }, 2600);
    return () => clearTimeout(t);
  }, [flash]);
  const toggle = (k) => {
    const next = new Set(closed);
    if (next.has(k)) next.delete(k); else next.add(k);
    closedKept.set(client.id, next);
    setClosed(next);
  };
  const [sortKey, setSortState] = useState(sortKept[kind] ?? SORTS[kind][0].key);
  const setSort = (k) => { sortKept[kind] = k; setSortState(k); };
  const [filter, setFilterState] = useState(filterKept.get(client.id + kind) ?? 'all');
  const setFilter = (f) => { filterKept.set(client.id + kind, f); setFilterState(f); };

  const all = rows.filter((r) => r.kind === kind);
  if (all.length === 0) {
    return html`<div class="proj-empty"><${Icon} name=${K.icon} size=${32} /><span>Nog geen ${K.some}</span></div>`;
  }
  const dups = duplicates(all, kind);
  const ws = words(query);
  let list = ws.length ? all.filter((r) => hit(ws, rowText(r))) : all;

  // Toestellen: filteren op issue, systeem of "niet door ons geleverd".
  let chips = null;
  if (kind === 'device') {
    const systems = [...new Set(all.map((r) => r.system).filter(Boolean))].sort(collator.compare);
    const issues = all.filter((r) => r.issue).length;
    const notOurs = all.filter((r) => r.notOurs).length;
    const options = [['all', 'Alles', all.length], ...(issues ? [['issue', 'Issues', issues]] : []),
      ...systems.map((s) => ['sys:' + s, s, all.filter((r) => r.system === s).length]), ...(notOurs ? [['notOurs', 'Niet door ons', notOurs]] : [])];
    const f = options.some((o) => o[0] === filter) ? filter : 'all';
    if (f === 'issue') list = list.filter((r) => r.issue);
    else if (f === 'notOurs') list = list.filter((r) => r.notOurs);
    else if (f.startsWith('sys:')) list = list.filter((r) => r.system === f.slice(4));
    if (options.length > 1) {
      chips = html`<div class="chip-row">${options.map(([k, l, n]) => html`<${FilterChip} key=${k} selected=${f === k}
        onClick=${() => setFilter(k)}>${l} · ${n}<//>`)}</div>`;
    }
  }
  const sorts = SORTS[kind];
  const sort = sorts.find((s) => s.key === sortKey) ?? sorts[0];
  list = [...list].sort(sort.cmp);
  const bad = kind === 'device' ? new Set([...dups.serial, ...dups.patch]).size : 0;
  const CardOf = CARDS[kind];

  return html`
    <${SearchField} value=${query} onInput=${setQuery} hint=${'Zoeken in ' + K.some} />
    ${chips}
    ${bad > 0 && html`<div class="banner tone-red">
      <span class="banner-icon"><${Icon} name="i_warning" size=${20} /></span>
      <span class="banner-body"><b>Dubbele waarden</b><span>Een serienummer of patchpunt komt meer dan één keer voor.</span></span>
    </div>`}
    <div class="list-head cl-head">
      <span class="sub">${list.length === all.length ? plural(all.length, K.one, K.some) : `${list.length} van ${all.length}`}</span>
      ${sorts.length > 1 && html`<label class="sort-pick"><span class="small faint">Sorteren</span>
        <select value=${sort.key} onChange=${(e) => setSort(e.currentTarget.value)}>
          ${sorts.map((s) => html`<option key=${s.key} value=${s.key}>${s.label}</option>`)}
        </select></label>`}
    </div>
    ${list.length === 0 ? html`<p class="sub nothing center">Niets gevonden.</p>`
      : table ? html`<${RowTable} kind=${kind} list=${list} dups=${dups} sort=${sort.key} setSort=${setSort} closed=${ws.length ? NONE : closed} onToggle=${toggle} onOpen=${onOpen} />`
      : kind === 'device' ? html`<${DeviceList} list=${list} dups=${dups} grouped=${sort.key === 'place'} closed=${ws.length ? NONE : closed} onToggle=${toggle} onOpen=${onOpen} />`
      : html`<div class="row-grid">${list.map((r) => html`<${CardOf} key=${r.id} r=${r} dups=${dups} onClick=${() => onOpen(r)} />`)}</div>`}`;
}

// ---- tabblad Patchlijst

let usedOnly = false;
// Patchlatten staan standaard ingeklapt; hier de ids van de opengeklapte, zolang de app open is.
const panelsOpen = new Set();

function PanelsTab({ rows, query, setQuery, onEdit, onPort, onDevice }) {
  const [only, setOnlyState] = useState(usedOnly);
  const setOnly = (v) => { usedOnly = v; setOnlyState(v); };
  const [, setTick] = useState(0);
  const toggle = (id) => { if (panelsOpen.has(id)) panelsOpen.delete(id); else panelsOpen.add(id); setTick((n) => n + 1); };
  const panels = rows.filter((r) => r.kind === 'panel').sort((a, b) => collator.compare(a.prefix || '~', b.prefix || '~') || SORTS.panel[0].cmp(a, b));
  if (panels.length === 0) {
    return html`<div class="proj-empty"><${Icon} name="settings_ethernet" size=${32} /><span>Nog geen patch panels</span></div>`;
  }
  // Toestellen per patchpunt: een toestel met patchpunt A12 staat bij poort 12 van patchlat A.
  const links = patchMap(rows);
  // In welk rack een patchlat zit (tabblad Racks).
  const inRack = placements(racksOf(rows));
  const ws = words(query);
  const shown = panels.map((p) => {
    const nameHit = ws.length && hit(ws, join(p.name, p.location, p.prefix && 'Patch panel ' + p.prefix));
    let idx = p.ports.map((_, i) => i);
    const devAt = (i) => (p.prefix ? links.get(portLabel(p, i)) : null);
    if (ws.length && !nameHit) idx = idx.filter((i) => hit(ws, `${portLabel(p, i)} ${p.ports[i].desc} ${p.ports[i].device} ${devAt(i) ? rowText(devAt(i)) : ''}`));
    if (only) idx = idx.filter((i) => portUsed(p, i, links));
    return { p, idx, devAt, show: !ws.length || nameHit || idx.length > 0 };
  }).filter((x) => x.show);

  return html`
    <${SearchField} value=${query} onInput=${setQuery} hint="Zoeken in patch panels" />
    <div class="chip-row">
      <${FilterChip} selected=${!only} onClick=${() => setOnly(false)}>Alle poorten<//>
      <${FilterChip} selected=${only} onClick=${() => setOnly(true)}>In gebruik<//>
    </div>
    ${shown.length === 0 ? html`<p class="sub nothing center">Niets gevonden.</p>` : html`<div class="panel-grid">${shown.map(({ p, idx, devAt }) => {
      const used = p.ports.filter((_, i) => portUsed(p, i, links)).length;
      // Bij zoeken altijd open, anders zie je niet wat gevonden is.
      const closed = !ws.length && !panelsOpen.has(p.id);
      const pl = inRack.get(p.id);
      return html`<div key=${p.id} data-panel=${p.id} class=${'card panel-card' + (closed ? ' closed' : '')}>
        <div class="panel-head">
          <button type="button" class="panel-toggle" aria-expanded=${!closed} onClick=${() => toggle(p.id)}>
            <span class=${'lat-badge mono' + (p.prefix ? '' : ' none')}>${p.prefix || '?'}</span>
            <span class="row-titles">
              <span class="card-title">${panelName(p)}</span>
              <span class="sub">${join(pl && uniqKey(p.location) === uniqKey(pl.rack.name) ? '' : p.location, pl && (pl.rack.name || 'Rack') + ' ' + rangeLabel(pl.rack, pl.el), `${used}/${p.size} in gebruik`)}</span>
            </span>
            <${Icon} name="i_back" size=${20} cls="panel-chev" />
          </button>
          <${IconButton} icon="i_edit" label="Patch panel wijzigen" onClick=${() => onEdit(p)} />
        </div>
        ${!closed && !p.prefix && html`<button type="button" class="panel-warn small tone-text-orange" onClick=${() => onEdit(p)}>
          <${Icon} name="i_warning" size=${16} /><span>Geef een prefix (bv. A) om toestellen te koppelen.</span></button>`}
        ${closed ? null : idx.length === 0 ? html`<div class="small faint panel-none">${only ? 'Nog geen poorten in gebruik.' : 'Niets gevonden.'}</div>`
          : html`<div class="port-list" role="list">${idx.map((i) => {
            const x = p.ports[i];
            const d = devAt(i);
            const filled = portUsed(p, i, links);
            // Links het poortnummer, ernaast het toestel en daaronder de omschrijving.
            const what = d || x.device;
            // Tik op de poort = poort wijzigen; tik op het toestel = naar dat toestel in Toestellen.
            return html`<div key=${i} role="listitem" tabIndex="0" class=${'port-row' + (filled ? '' : ' empty')} onClick=${() => onPort(p.id, i)}
              onKeyDown=${(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onPort(p.id, i); }}>
              <span class="port-n mono">${portLabel(p, i)}</span>
              <span class="port-main">
                ${what ? html`<span class="port-dev">${d ? html`<button type="button" class="port-link" title="Toon bij Toestellen"
                  onClick=${(e) => { e.stopPropagation(); onDevice(d); }}><${Icon} name=${deviceIcon(d)} size=${15} />${rowName(d)}</button>` : null}${d && x.device ? ' · ' : ''}${x.device}</span>`
                  : html`<span class="port-desc">${x.desc || '—'}</span>`}
                ${what && x.desc && html`<span class="port-sub">${x.desc}</span>`}
              </span>
            </div>`;
          })}</div>`}
      </div>`;
    })}</div>`}`;
}

// ---- tabblad Logins (versleuteld, zie vault.js)

/** true zolang de logins ontgrendeld zijn; volgt ontgrendelen en vergrendelen. */
function useVault() {
  const [, setN] = useState(0);
  useEffect(() => {
    const off = vault.onVault(() => setN((n) => n + 1));
    vault.ready().then(() => setN((n) => n + 1));
    return off;
  }, []);
  return vault.unlocked();
}

/** Ontsleutelde gegevens van [list] (Map id → { user, password, note } of null). */
function useOpened(list, on) {
  const [map, setMap] = useState(new Map());
  const sig = list.map((r) => r.id + r.secret).join('|');
  useEffect(() => {
    if (!on) { setMap(new Map()); return; }
    let live = true;
    Promise.all(list.map(async (r) => [r.id, await vault.open(r.secret)])).then((pairs) => { if (live) setMap(new Map(pairs)); });
    return () => { live = false; };
  }, [sig, on]);
  return map;
}

/** Alle versleutelde logins (van alle projecten), om een code te controleren. */
const allSecrets = () => store.data.clientRows.filter((r) => r.kind === 'login' && !r.deletedAt && r.secret).map((r) => r.secret);

/** Code ingeven om de logins te tonen; de eerste keer een nieuwe code kiezen (twee keer). */
function UnlockCard() {
  const first = allSecrets().length === 0;
  const [codeIn, setCode] = useState('');
  const [again, setAgain] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (codeIn.length < 6) { setErr('Minstens 6 tekens.'); return; }
    if (first && codeIn !== again) { setErr('De twee codes zijn niet gelijk.'); return; }
    setBusy(true);
    const ok = await vault.unlock(codeIn, allSecrets());
    setBusy(false);
    if (!ok) setErr('Verkeerde code.');
  };
  const enter = (e) => { if (e.key === 'Enter') go(); };
  return html`<${Card} cls="lock-card">
    <div class="lock-head"><span class="lock-ic"><${Icon} name="lock" size=${24} /></span>
      <div><div class="card-title">${first ? 'Code voor logins kiezen' : 'Logins vergrendeld'}</div>
        <div class="sub">${first ? 'Logins worden versleuteld met deze code. Online staat niets leesbaar.' : 'Geef je code in.'}</div></div></div>
    <label class="field"><span class="field-label">Code</span>
      <input type="password" class="mono-in" value=${codeIn} autocomplete=${first ? 'new-password' : 'current-password'} onKeyDown=${enter}
        onInput=${(e) => { setCode(e.currentTarget.value); setErr(''); }} /></label>
    ${first && html`<label class="field"><span class="field-label">Code herhalen</span>
      <input type="password" class="mono-in" value=${again} autocomplete="new-password" onKeyDown=${enter}
        onInput=${(e) => { setAgain(e.currentTarget.value); setErr(''); }} /></label>`}
    ${err && html`<span class="field-help tone-text-red" role="alert">${err}</span>`}
    <div class="small faint">Vergrendelt vanzelf als je de app een minuut verlaat.</div>
    ${first && html`<div class="small tone-text-orange">Vergeet je de code, dan kan niemand je logins nog lezen.</div>`}
    <${Button} kind="primary" icon="i_check" onClick=${go} disabled=${busy}>${busy ? 'Even geduld…' : first ? 'Code instellen' : 'Ontgrendelen'}<//>
  <//>`;
}

/** Waarde met kopieerknop; [secret]: verborgen tot je op het oog tikt. */
function SecretValue({ value, label, secret }) {
  const [show, setShow] = useState(false);
  if (!value) return html`<span class="faint">–</span>`;
  return html`<span class="t-copy sv">
    <span class="mono">${secret && !show ? '••••••••' : value}</span>
    ${secret && html`<button type="button" class="cp-btn on" title=${show ? 'Verbergen' : 'Tonen'} aria-label=${(show ? 'Verberg ' : 'Toon ') + label.toLowerCase()}
      onClick=${(e) => { e.stopPropagation(); setShow(!show); }}><${Icon} name=${show ? 'visibility_off' : 'visibility'} size=${16} /></button>`}
    <button type="button" class="cp-btn on" title="Kopiëren" aria-label=${label + ' kopiëren'} onClick=${(e) => { e.stopPropagation(); copyText(value, label + ' gekopieerd'); }}>
      <${Icon} name="i_copy" size=${16} /></button>
  </span>`;
}

const urlOf = (u) => (/^https?:\/\//i.test(u) ? u : 'http://' + u.trim());
const UrlLink = ({ url }) => (url ? html`<a class="mono ip-link" href=${urlOf(url)} target="_blank" rel="noopener noreferrer" onClick=${(e) => e.stopPropagation()}>${url}</a>`
  : html`<span class="faint">–</span>`);

function LoginsTab({ rows, query, setQuery, onOpen }) {
  const on = useVault();
  const table = useTable();
  const all = rows.filter((r) => r.kind === 'login').sort(SORTS.login[0].cmp);
  const opened = useOpened(all, on);
  if (!on) return html`<${UnlockCard} />`;
  const ws = words(query);
  const list = ws.length ? all.filter((r) => hit(ws, join(r.name, r.url, opened.get(r.id)?.user))) : all;
  const bar = html`<div class="list-head cl-head">
    <span class="sub">${list.length === all.length ? plural(all.length, 'login', 'logins') : `${list.length} van ${all.length}`}</span>
    <${Button} kind="ghost" icon="lock" onClick=${() => { vault.lock(); toast('Logins vergrendeld'); }}>Vergrendelen<//>
  </div>`;
  if (!all.length) {
    return html`${bar}<div class="proj-empty"><${Icon} name="key" size=${32} /><span>Nog geen logins</span></div>`;
  }
  const bad = (r) => opened.has(r.id) && opened.get(r.id) === null;
  return html`
    <${SearchField} value=${query} onInput=${setQuery} hint="Zoeken in logins" />
    ${bar}
    ${list.length === 0 ? html`<p class="sub nothing center">Niets gevonden.</p>`
      : table ? html`<div class="card tbl-wrap"><table class="tbl tbl-login">
        <thead><tr><th>Toestel of dienst</th><th>Adres</th><th>Gebruiker</th><th>Wachtwoord</th><th class="c-note">Opmerkingen</th></tr></thead>
        <tbody>${list.map((r) => {
          const x = opened.get(r.id);
          return html`<tr key=${r.id} tabIndex="0" onClick=${() => onOpen(r)} onKeyDown=${(e) => { if (e.key === 'Enter') onOpen(r); }}>
            <td><b>${r.name || 'Login'}</b></td><td><${UrlLink} url=${r.url} /></td>
            ${bad(r) ? html`<td colspan="3" class="tone-text-red small">Niet te lezen met deze code.</td>` : html`
              <td><${SecretValue} value=${x?.user} label="Gebruiker" /></td>
              <td><${SecretValue} value=${x?.password} label="Wachtwoord" secret /></td>
              <td class="c-note"><span class="small">${x?.note}</span></td>`}
          </tr>`;
        })}</tbody></table></div>`
      : html`<div class="row-grid">${list.map((r) => {
        const x = opened.get(r.id);
        return html`<${Card} key=${r.id} cls="row-card login-card" onClick=${() => onOpen(r)}>
          <div class="row-head"><span class="freq-badge"><${Icon} name="key" size=${20} /></span>
            <div class="row-titles"><div class="card-title clamp2">${r.name || 'Login'}</div>${r.url && html`<div class="sub ellipsis"><${UrlLink} url=${r.url} /></div>`}</div></div>
          ${bad(r) ? html`<div class="small tone-text-red">Niet te lezen met deze code.</div>` : html`<dl class="kv">
            <div class="kv-row"><dt>Gebr.</dt><dd><${SecretValue} value=${x?.user} label="Gebruiker" /></dd></div>
            <div class="kv-row"><dt>Wachtw.</dt><dd><${SecretValue} value=${x?.password} label="Wachtwoord" secret /></dd></div>
          </dl>
          ${x?.note && html`<div class="small faint clamp2 row-note">${x.note}</div>`}`}
        <//>`;
      })}</div>`}`;
}

/** Login maken of wijzigen; gebruiker, wachtwoord en opmerking worden versleuteld bewaard. */
function LoginDialog({ clientId, row, onDismiss, onSaved }) {
  const data = useData();
  const on = useVault();
  const [v, setV] = useState({ name: row?.name ?? '', url: row?.url ?? '', user: '', password: '', note: '' });
  const [loaded, setLoaded] = useState(!row);
  const [show, setShow] = useState(!row);
  const [tried, setTried] = useState(false);
  const set = (k) => (x) => setV((o) => ({ ...o, [k]: x }));
  useEffect(() => {
    if (!row || !on) return;
    vault.open(row.secret).then((x) => { if (x) setV((o) => ({ ...o, ...x })); setLoaded(true); });
  }, [on]);
  useEffect(() => { if (!on) onDismiss(); }, [on]);
  if (!on) return null;

  const empty = !v.name.trim() && !v.url.trim() && !v.user.trim() && !v.password;
  const save = async () => {
    if (empty || !loaded) { setTried(true); return; }
    const out = { name: v.name.trim(), url: v.url.trim(), secret: await vault.seal({ user: v.user.trim(), password: v.password, note: v.note.trim() }) };
    if (row) { await store.editRow(row.id, out); onDismiss(); onSaved?.(row, false); } else { const x = await store.addRow(clientId, 'login', out); onDismiss(); onSaved?.(x, true); }
  };
  const remove = async () => {
    onDismiss();
    await store.deleteRows([row.id]);
    toast('Login verwijderd', { label: 'Ongedaan maken', onClick: () => store.restoreRows([row.id]) });
  };
  const devNames = suggestionsFor(data, clientId, 'login', { suggest: 'devices' });
  const F = (key, label, extra = {}) => ({ key, label, ...extra });
  return html`<${Dialog} onDismiss=${onDismiss} cls="row-dialog" sticky>
    <div class="dialog-body">
      <div class="card-title">${row ? 'Login wijzigen' : 'Login toevoegen'}</div>
      <div class="fgrid">
        <${Field} f=${F('name', 'Toestel of dienst', { hint: 'bv. Crestron processor', wide: true })} value=${v.name} onInput=${set('name')} options=${devNames} />
        <${Field} f=${F('url', 'Adres', { hint: 'bv. 192.168.1.20', mono: true, wide: true })} value=${v.url} onInput=${set('url')}
          buttons=${v.url.trim() ? [{ icon: 'i_open', label: 'Openen', onClick: () => window.open(urlOf(v.url), '_blank', 'noopener') }] : []} />
        <${Field} f=${F('user', 'Gebruiker', { mono: true, wide: true })} value=${v.user} onInput=${set('user')}
          buttons=${v.user ? [{ icon: 'i_copy', label: 'Gebruiker kopiëren', onClick: () => copyText(v.user, 'Gebruiker gekopieerd') }] : []} />
        <label class="field wide"><span class="field-label">Wachtwoord</span>
          <span class="field-in has-btn n2">
            <input type=${show ? 'text' : 'password'} class="mono-in" value=${v.password} autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck=${false}
              onInput=${(e) => set('password')(e.currentTarget.value)} />
            <span class="field-btns">
              <button type="button" class="field-btn" aria-label=${show ? 'Wachtwoord verbergen' : 'Wachtwoord tonen'} onClick=${(e) => { e.preventDefault(); setShow(!show); }}>
                <${Icon} name=${show ? 'visibility_off' : 'visibility'} size=${20} /></button>
              <button type="button" class="field-btn" aria-label="Wachtwoord kopiëren" onClick=${(e) => { e.preventDefault(); if (v.password) copyText(v.password, 'Wachtwoord gekopieerd'); }}>
                <${Icon} name="i_copy" size=${20} /></button>
            </span>
          </span></label>
        <${Field} f=${F('note', 'Opmerkingen', { multiline: true, wide: true })} value=${v.note} onInput=${set('note')} />
      </div>
      <div class="small faint lock-note"><${Icon} name="lock" size=${14} />Gebruiker, wachtwoord en opmerking worden versleuteld bewaard.</div>
      ${tried && empty && html`<span class="field-help tone-text-red" role="alert">Vul minstens één veld in.</span>`}
      ${row && html`<div class="btn-row wrap dialog-extra"><${Button} kind="ghost" icon="i_delete" cls="danger-text" onClick=${remove}>Verwijderen<//></div>`}
    </div>
    <${DialogButtons}>
      <${Button} onClick=${onDismiss}>Annuleren<//>
      <${Button} kind="primary" onClick=${save}>Bewaren<//>
    <//>
  <//>`;
}

// ---- detail bekijken (enkel lezen), met Wijzigen om aan te passen

/** Eén gegeven in het overzicht: label boven, grote waarde eronder, knoppen rechts. */
export function ViewRow({ label, value, mono, note, tone, actions = [], children }) {
  return html`<div class="vrow">
    <div class="vrow-main">
      <span class="vrow-l">${label}</span>
      <span class=${'vrow-v' + (mono ? ' mono' : '') + (tone ? ' tone-text-' + tone : '')}>${children ?? value}</span>
      ${note && html`<span class=${'vrow-n' + (note.tone ? ' tone-text-' + note.tone : '')}>${note.text ?? note}</span>`}
    </div>
    ${actions.filter(Boolean).map((a) => html`<${IconButton} key=${a.icon} icon=${a.icon} label=${a.label} onClick=${a.onClick} />`)}
  </div>`;
}

// Velden die je vaak elders nodig hebt: met een kopieerknop.
const COPY_KEYS = new Set(['serial', 'ip', 'mac', 'ipRange', 'subnet', 'gateway', 'ssid', 'url', 'freq']);
const copyAct = (v, label) => v && { icon: 'i_copy', label: label + ' kopiëren', onClick: () => copyText(v, label + ' gekopieerd') };

/** Wachtwoord: verborgen tot je op het oog tikt. */
function SecretRow({ label, value }) {
  const [show, setShow] = useState(false);
  return html`<${ViewRow} label=${label} mono actions=${[
    { icon: show ? 'visibility_off' : 'visibility', label: show ? 'Verbergen' : 'Tonen', onClick: () => setShow(!show) },
    copyAct(value, label)]}>${show ? value : '••••••••'}<//>`;
}

/**
 * Overzicht van een toestel, VLAN, frequentie of login. Niets is hier te wijzigen (zo pas je niets per ongeluk aan);
 * daarvoor dient de knop Wijzigen.
 */
function RowView({ clientId, id, onEdit, onDismiss, onRack, onOpen }) {
  const data = useData();
  const on = useVault();
  const r = data.clientRows.find((x) => x.id === id && !x.deletedAt);
  const locked = r?.kind === 'login' && !on;
  const [secret, setSecret] = useState(null);
  useEffect(() => { if (!r || locked) onDismiss(); }, [!r, locked]);
  useEffect(() => { if (r?.kind === 'login' && !locked) vault.open(r.secret).then(setSecret); }, [r?.secret, locked]);
  if (!r || locked) return null;
  const K = KINDS[r.kind];
  const rows = rowsOf(data, clientId);
  const dups = duplicates(rows.filter((x) => x.kind === r.kind), r.kind);
  const other = (key) => findSame(rows, r.kind, key, r[key], r.id);
  const what = join(r.brand, r.model);

  // Kop: icoon of badge, titel en ondertitel.
  let badge = html`<span class="view-ic"><${Icon} name=${K.icon} size=${28} /></span>`;
  let title = rowName(r);
  let sub = '';
  if (r.kind === 'device') {
    badge = html`<span class="view-ic"><${Icon} name=${deviceIcon(r)} size=${28} /></span>`;
    title = r.zone || what || r.room || 'Toestel';
    sub = join(r.zone && what, r.system);
  } else if (r.kind === 'vlan') {
    badge = html`<span class="view-ic mono">${r.vlanId || '–'}</span>`;
    title = r.name || 'VLAN';
    sub = r.vlanId ? 'VLAN ' + r.vlanId : '';
  } else if (r.kind === 'freq') {
    title = r.freq ? r.freq + ' MHz' : 'Frequentie';
    sub = join(what, r.room);
  } else if (r.kind === 'login') {
    title = r.name || 'Login';
  }

  const issue = issueOf(r.issue);
  const pills = r.kind === 'device' ? [
    issue && html`<${IssuePill} r=${r} />`,
    r.notOurs && html`<span class="pill small-pill tone-gray">Niet door ons geleverd</span>`,
  ].filter(Boolean) : [];

  // Waarde van een veld met de knoppen en opmerkingen die erbij horen.
  const fieldRow = (f) => {
    if (f.link) return null; // switch en poort: zie hieronder
    const v = String(r[f.key] ?? '').trim();
    if (!v) return null;
    if (r.kind === 'device' && f.key === 'zone') return null; // staat al als titel bovenaan
    const actions = [];
    let note = null;
    let tone = '';
    if (f.unique && dups[f.key]?.has(r.id)) { tone = 'red'; note = { text: `Ook bij ${rowName(other(f.key))}.`, tone: 'red' }; }
    else if (f.warn && dups[f.key]?.has(r.id)) { tone = 'orange'; note = { text: `Ook bij ${rowName(other(f.key))}.`, tone: 'orange' }; }
    if ((f.key === 'ip' && r.kind === 'device') || f.key === 'url') {
      if (f.key === 'url' || isIp(v)) actions.push({ icon: 'i_open', label: 'Webpagina openen', onClick: () => window.open(f.key === 'url' ? urlOf(v) : 'http://' + v, '_blank', 'noopener') });
      if (r.kind === 'device' && isIp(v) && !note) {
        const vlan = rows.find((x) => x.kind === 'vlan' && isCidr(x.ipRange) && x.ipRange.includes('/') && inRange(v, x.ipRange));
        if (vlan) note = rowName(vlan);
      }
    }
    if (COPY_KEYS.has(f.key)) actions.push(copyAct(v, f.label));
    if (f.key === 'patch' && !note) {
      const p = parsePatch(v);
      const lat = p && rows.find((x) => x.kind === 'panel' && x.prefix === p.prefix);
      if (lat) note = join('Patch panel ' + lat.prefix, lat.name, lat.location, lat.ports[p.n - 1]?.desc);
    }
    return html`<${ViewRow} key=${f.key} label=${f.label} value=${v} mono=${f.mono} tone=${tone} note=${note} actions=${actions} />`;
  };

  // Switch waarop dit toestel zit (tik = die switch bekijken), en bij een switch: wat er op elke poort zit.
  const sw = r.kind === 'device' ? switchOf(rows, r) : null;
  const swDup = r.kind === 'device' && dups.swport?.has(r.id) ? sameSwitchPort(rows, r, r.id) : null;
  const onMe = r.kind === 'device' ? switchLinks(rows).get(r.id) : null;
  const sections = K.groups.map((g) => {
    const items = g.fields.map(fieldRow).filter(Boolean);
    if (r.kind === 'device' && g.title === 'Hardware' && isSwitch(r) && switchCount(r)) items.push(html`<${ViewRow} key="swports" label="Poorten" value=${switchCount(r) + ' poorten'} />`);
    if (r.kind === 'device' && g.title === 'Aansluiting' && (sw || r.switch.trim())) {
      items.push(html`<${ViewRow} key="switch" label="Switch" value=${join(sw ? switchName(sw) : r.switch, r.port && 'poort ' + r.port)}
        note=${swDup ? { text: `Zelfde poort als ${rowName(swDup)}.`, tone: 'orange' } : sw ? switchLocOf(rows, sw) : r.switchLoc}
        actions=${[sw && onOpen && { icon: 'i_chev_right', label: 'Switch bekijken', onClick: () => onOpen(sw.id) }]} />`);
    }
    return { title: g.title, items };
  });
  if (onMe?.size) {
    sections.push({ title: 'Op deze switch', items: [...onMe].sort((a, b) => a[0] - b[0]).map(([n, d]) => html`<${ViewRow} key=${'p' + n} label=${'Poort ' + n}
      value=${d.zone || rowName(d)} actions=${[onOpen && { icon: 'i_chev_right', label: rowName(d) + ' bekijken', onClick: () => onOpen(d.id) }]} />`) });
  }
  if (r.kind === 'login') {
    sections.push({ title: 'Toegang', items: secret === null ? [html`<div key="x" class="small faint">Even geduld…</div>`] : [
      secret.user && html`<${ViewRow} key="user" label="Gebruiker" value=${secret.user} mono actions=${[copyAct(secret.user, 'Gebruiker')]} />`,
      secret.password && html`<${SecretRow} key="pw" label="Wachtwoord" value=${secret.password} />`,
      secret.note && html`<${ViewRow} key="note" label="Opmerkingen"><span class="pre">${secret.note}</span><//>`,
    ].filter(Boolean) });
  }
  // Waar het toestel in een rack zit (tabblad Racks), met een knop om het daar aan te wijzen.
  if (r.kind === 'device') {
    const pl = placementOf(rows, r.id);
    if (pl) {
      sections.push({ title: 'Rack', items: [html`<${ViewRow} key="rack" label=${pl.rack.name || 'Rack'}
        value=${join(rangeLabel(pl.rack, pl.el), pl.shelf ? 'op ' + (pl.el.label || 'shelf').toLowerCase() : faceLabel(pl.el.face))}
        actions=${[onRack && { icon: 'rack', label: 'Toon in rack', onClick: () => onRack(pl) }]} />`] });
    }
  }
  const shown = sections.filter((s) => s.items.length);

  return html`<${Dialog} onDismiss=${onDismiss} cls="view-dialog">
    <div class="dialog-body">
      <div class="view-head">${badge}
        <div class="view-titles"><div class="view-title">${title}</div>${sub && html`<div class="sub">${sub}</div>`}</div>
      </div>
      ${pills.length > 0 && html`<div class="chips">${pills}</div>`}
      ${shown.length === 0 ? html`<div class="sub">Nog niets ingevuld.</div>` : html`<div class="view-grid">${shown.map((s) => html`<section key=${s.title} class="view-sec">
        ${(shown.length > 1 || K.groups.length > 1) && html`<div class="fgroup-title">${s.title}</div>`}
        ${s.items}
      </section>`)}</div>`}
      <div class="small faint">Gewijzigd ${fmtDate(r.updatedAt)}</div>
    </div>
    <${DialogButtons}>
      <${Button} onClick=${onDismiss}>Sluiten<//>
      <${Button} kind="primary" icon="i_edit" onClick=${() => onEdit(r)}>Wijzigen<//>
    <//>
  <//>`;
}

// ---- tabblad Overzicht

function InfoRow({ label, children }) {
  return html`<div class="info-row"><span class="info-label">${label}</span><span class="info-value">${children}</span></div>`;
}

function Overview({ c, rows, deleted, onTab, onEdit, onDeleted }) {
  const n = (k) => rows.filter((r) => r.kind === k).length;
  const panels = rows.filter((r) => r.kind === 'panel');
  const ports = panels.reduce((s, p) => s + p.size, 0);
  const links = patchMap(rows);
  const used = panels.reduce((s, p) => s + p.ports.filter((_, i) => portUsed(p, i, links)).length, 0);
  const issues = rows.filter((r) => r.kind === 'device' && r.issue === 'open').length;
  const tiles = [
    ['device', 'devices', n('device'), n('device') === 1 ? 'Toestel' : 'Toestellen'],
    ['vlan', 'network', n('vlan'), n('vlan') === 1 ? 'VLAN' : "VLAN's"],
    ['panel', 'settings_ethernet', ports ? `${used}/${ports}` : 0, 'Patchpunten'],
    ['rack', 'rack', n('rack'), n('rack') === 1 ? 'Rack' : 'Racks'],
    ['freq', 'wifi_tethering', n('freq'), n('freq') === 1 ? 'Frequentie' : 'Frequenties'],
    ['login', 'key', n('login'), n('login') === 1 ? 'Login' : 'Logins'],
  ];
  const tel = c.phone.replace(/[^+\d]/g, '');
  const address = join(c.street, c.city).replace(' · ', ', ');
  const map = address && 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(address);
  const anyClient = c.contact || c.phone || c.email || address || c.market || c.installDate;
  const anyPartner = c.netPartner || c.netContact || c.signPartner || c.signContact;
  const anyNet = c.isp || c.wanIp;

  return html`
    <div class="tile-grid">
      ${tiles.map(([k, icon, value, label]) => html`<button type="button" key=${k} class="tile" onClick=${() => onTab(k)}>
        <${Icon} name=${icon} size=${20} /><b class="tile-n">${value}</b><span class="tile-l">${label}</span>
      </button>`)}
    </div>
    ${issues > 0 && html`<div class="banner tone-red clickable" role="button" tabIndex="0" onClick=${() => onTab('device', 'issue')}>
      <span class="banner-icon"><${Icon} name="i_warning" size=${20} /></span>
      <span class="banner-body"><b>${plural(issues, 'open issue', 'open issues')}</b><span>Tik om de toestellen te zien.</span></span>
    </div>`}
    <div class="ov-cards">
    ${anyClient ? html`<${Card} cls="info-card">
      <div class="section">Klant</div>
      ${c.contact && html`<${InfoRow} label="Contactpersoon">${c.contact}<//>`}
      ${c.phone && html`<${InfoRow} label="Telefoon"><a href=${'tel:' + tel}>${c.phone}</a><//>`}
      ${c.email && html`<${InfoRow} label="E-mail"><a href=${'mailto:' + c.email}>${c.email}</a><//>`}
      ${address && html`<${InfoRow} label="Adres"><a href=${map} target="_blank" rel="noopener noreferrer">${c.street}${c.street && c.city ? html`<br />` : ''}${c.city}</a><//>`}
      ${c.market && html`<${InfoRow} label="Soort">${marketLabel(c.market)}<//>`}
      ${c.installDate && html`<${InfoRow} label="Installatie">${fmtDay(c.installDate)}<//>`}
      <${InfoRow} label="Status">${c.done ? 'Opgeleverd' : 'Lopend'}<//>
    <//>` : html`<${Card} cls="info-card info-empty">
      <div class="sub">Nog geen gegevens van de klant.</div>
      <${Button} icon="i_edit" onClick=${onEdit}>Gegevens invullen<//>
    <//>`}
    ${anyPartner && html`<${Card} cls="info-card">
      <div class="section">Partners</div>
      ${(c.netPartner || c.netContact) && html`<${InfoRow} label="Netwerk">${join(c.netPartner, c.netContact)}<//>`}
      ${(c.signPartner || c.signContact) && html`<${InfoRow} label="Signage">${join(c.signPartner, c.signContact)}<//>`}
    <//>`}
    ${anyNet && html`<${Card} cls="info-card">
      <div class="section">Internet</div>
      ${c.isp && html`<${InfoRow} label="Provider">${c.isp}<//>`}
      ${c.wanIp && html`<${InfoRow} label="Publiek IP"><span class="mono">${c.wanIp}</span><//>`}
    <//>`}
    ${c.note && html`<${Card} cls="info-card"><div class="section">Opmerkingen</div><div class="sub pre">${c.note}</div><//>`}
    </div>
    ${deleted > 0 && html`<button type="button" class="link-btn align-start ov-trash" onClick=${onDeleted}>
      <${Icon} name="i_delete" size=${16} />Verwijderd in dit project (${deleted})</button>`}`;
}

// ---- verwijderde toestellen, patch panels, racks… van één project

/** Wat in dit project verwijderd is (blijft 30 dagen), met Terugzetten per regel. */
function RowTrashDialog({ list, onDismiss }) {
  useEffect(() => { if (!list.length) onDismiss(); }, [list.length]);
  const sorted = [...list].sort((a, b) => b.deletedAt - a.deletedAt);
  return html`<${Dialog} onDismiss=${onDismiss} cls="row-dialog">
    <div class="dialog-body">
      <div class="card-title">Verwijderd in dit project</div>
      <div class="small faint">Blijft 30 dagen bewaard.</div>
      <div class="view-sec">${sorted.map((r) => html`<${ViewRow} key=${r.id} label=${join(KINDS[r.kind].label, 'nog ' + plural(daysLeft(r), 'dag', 'dagen'))}
        value=${rowName(r)} actions=${[{ icon: 'i_restore', label: rowName(r) + ' terugzetten', onClick: async () => { await store.restoreRows([r.id]); toast('Teruggezet'); } }]} />`)}</div>
    </div>
    <${DialogButtons}><${Button} onClick=${onDismiss}>Sluiten<//><//>
  <//>`;
}

// ---- één project

const TABS = [
  { key: 'overview', label: 'Overzicht', icon: 'i_info' },
  { key: 'device', label: 'Toestellen', icon: 'devices' },
  { key: 'vlan', label: 'Netwerk', icon: 'network' },
  { key: 'panel', label: 'Patch panels', icon: 'settings_ethernet' },
  { key: 'rack', label: 'Racks', icon: 'rack' },
  { key: 'freq', label: 'Frequenties', icon: 'wifi_tethering' },
  { key: 'login', label: 'Logins', icon: 'key' },
];
// Per project het laatst gekozen tabblad en de zoektermen.
const tabKept = new Map();
const queryKept = new Map();
// Per project het gekozen rack.
const rackKept = new Map();

export function ClientScreen({ id }) {
  const data = useData();
  const [tab, setTabState] = useState(tabKept.get(id) ?? 'overview');
  const [queries, setQueries] = useState(queryKept.get(id) ?? {});
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(null); // { kind, row } of { kind, copy } of { kind } (nieuw)
  const [port, setPort] = useState(null); // { panelId, index }
  const [sharing, setSharing] = useState(false);
  const [flash, setFlash] = useState(null); // id van een toestel om aan te wijzen
  const [viewing, setViewing] = useState(null); // id van een regel die je bekijkt (enkel lezen)
  const [rackSel, setRackSelState] = useState(rackKept.get(id) ?? null);
  const setRackSel = (r) => { rackKept.set(id, r); setRackSelState(r); };
  const [rackUi, setRackUi] = useState(null); // venster van het tabblad Racks (zie RackDialogs)
  const [rackFlash, setRackFlash] = useState(null); // id van een element in een rack om aan te wijzen
  const [trash, setTrash] = useState(false); // venster met wat in dit project verwijderd is
  // Het gekozen tabblad in beeld houden als de rij op een smal scherm scrolt.
  const tabsRef = useRef(null);
  useEffect(() => { tabsRef.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [tab]);

  const c = data.clients.find((x) => x.id === id && !x.deletedAt);
  if (!c) {
    return html`<div class="screen">
      <${TopBar} title="Project" onBack=${() => back('/projecten')} />
      <main class="content">
        <${EmptyState} icon="apartment" title="Project niet gevonden" text="Het is misschien verwijderd." />
        <${Button} kind="primary" onClick=${() => home('/projecten')}>Naar projecten<//>
      </main>
    </div>`;
  }

  const rows = rowsOf(data, id);
  const goneRows = data.clientRows.filter((r) => r.clientId === id && r.deletedAt);
  const setTab = (t, filter) => {
    tabKept.set(id, t);
    if (filter) filterKept.set(id + t, filter);
    setTabState(t);
    window.scrollTo(0, 0);
  };
  const query = queries[tab] ?? '';
  const setQuery = (q) => { const next = { ...queries, [tab]: q }; queryKept.set(id, next); setQueries(next); };
  const count = (k) => rows.filter((r) => r.kind === k).length;
  // Vanuit de patchlijst naar een toestel: zonder zoekterm of filter, met zijn ruimte open.
  const showDevice = (d) => {
    filterKept.set(id + 'device', 'all');
    const next = { ...queries, device: '' };
    queryKept.set(id, next);
    setQueries(next);
    const shut = closedKept.get(id);
    if (shut) { const k = join(d.floor, d.room) || 'Zonder locatie'; if (shut.has(k)) { const s2 = new Set(shut); s2.delete(k); closedKept.set(id, s2); } }
    setTab('device');
    setFlash(d.id);
  };
  // Vanuit een toestel naar zijn plaats in het rack.
  const showInRack = (pl) => {
    setViewing(null);
    setRackSel(pl.rack.id);
    setTab('rack');
    setRackFlash(pl.el.id);
  };
  // Vanuit het rack naar een patchlat in de patchlijst (opengeklapt en in beeld).
  const showPanel = (p) => {
    panelsOpen.add(p.id);
    const next = { ...queries, panel: '' };
    queryKept.set(id, next);
    setQueries(next);
    setTab('panel');
    setTimeout(() => {
      const el = document.querySelector(`[data-panel="${p.id}"]`);
      if (el) { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2600); }
    }, 60);
  };

  // Na een nieuwe regel: melding met "Nog een" (kopie zonder serienummer, IP…), om snel een reeks in te geven.
  // Wijzigen geannuleerd: terug naar het overzicht waar je vandaan kwam.
  const closeEdit = () => { const o = open; setOpen(null); if (o?.fromView && o.row) setViewing(o.row.id); };
  const onSaved = (x, isNew) => {
    // Na wijzigen terug naar het overzicht van die regel (behalve bij een patchlat).
    if (!isNew && x && x.kind !== 'panel') { setViewing(x.id); return; }
    if (!isNew || !x) return;
    if (x.kind === 'panel' || x.kind === 'login') { toast(KINDS[x.kind].label + ' bewaard'); return; }
    toast(KINDS[x.kind].label + ' bewaard', { label: 'Nog een', onClick: () => setOpen({ kind: x.kind, copy: copyOf(x) }) });
  };
  const add = () => {
    if (tab === 'overview') setEditing(true);
    else if (tab === 'login' && !vault.unlocked()) toast('Ontgrendel eerst de logins');
    else setOpen({ kind: tab });
  };
  const addLabel = { overview: 'Gegevens wijzigen', vlan: 'VLAN toevoegen', device: 'Toestel toevoegen', panel: 'Patch panel toevoegen', freq: 'Frequentie toevoegen', login: 'Login toevoegen' }[tab];
  const racks = racksOf(rows);
  const curRack = racks.find((r) => r.id === rackSel) ?? racks[0];

  return html`<div class="screen scr-client">
    <${TopBar} title=${c.name || 'Project'} onBack=${() => back('/projecten')}>
      <${IconButton} icon="i_table" label="Delen als Excel" onClick=${() => setSharing(true)} />
      <${IconButton} icon="i_edit" label="Project wijzigen" onClick=${() => setEditing(true)} />
    <//>
    <main class="content cl-m">
      ${(c.city || c.done) && html`<div class="cl-sub sub">${join(c.city, c.done && 'Opgeleverd')}</div>`}
      <div class="ctabs" role="tablist" ref=${tabsRef}>
        ${TABS.map((t) => {
          const n = t.key === 'overview' ? 0 : count(t.key);
          return html`<button type="button" key=${t.key} role="tab" aria-selected=${tab === t.key} class=${tab === t.key ? 'on' : ''}
            onClick=${() => setTab(t.key)}>
            <span class="ctab-l">${t.label}</span>${n > 0 && html`<span class="ctab-n">${n}</span>`}
          </button>`;
        })}
      </div>
      ${tab === 'overview' && html`<${Overview} c=${c} rows=${rows} deleted=${goneRows.length} onTab=${setTab} onEdit=${() => setEditing(true)} onDeleted=${() => setTrash(true)} />`}
      ${tab === 'vlan' && (c.isp || c.wanIp) && html`<div class="net-sum small">
        <${Icon} name="i_cloud_done" size=${16} /><span>${join(c.isp, c.wanIp && 'publiek IP ' + c.wanIp)}</span></div>`}
      ${(tab === 'vlan' || tab === 'device' || tab === 'freq') && html`<${RowsTab} key=${tab} client=${c} kind=${tab} rows=${rows}
        query=${query} setQuery=${setQuery} onOpen=${(r) => setViewing(r.id)} flash=${tab === 'device' ? flash : null} onFlashed=${() => setFlash(null)} />`}
      ${tab === 'login' && html`<${LoginsTab} rows=${rows} query=${query} setQuery=${setQuery} onOpen=${(r) => setViewing(r.id)} />`}
      ${tab === 'panel' && html`<${PanelsTab} rows=${rows} query=${query} setQuery=${setQuery}
        onEdit=${(p) => setOpen({ kind: 'panel', row: p })} onPort=${(panelId, index) => setPort({ panelId, index })} onDevice=${showDevice} />`}
      ${tab === 'rack' && html`<${RacksTab} client=${c} rows=${rows} sel=${curRack?.id} setSel=${setRackSel} setUi=${setRackUi}
        query=${query} setQuery=${setQuery} flash=${rackFlash} onFlashed=${() => setRackFlash(null)} onDevice=${(r) => setViewing(r.id)} />`}
    </main>
    <${Footer}>
      ${tab !== 'rack' ? html`<${Button} kind=${tab === 'overview' ? 'secondary' : 'primary'} icon=${tab === 'overview' ? 'i_edit' : 'i_add'} cls="wide" onClick=${add}>${addLabel}<//>`
        : !curRack ? html`<${Button} kind="primary" icon="i_add" cls="wide" onClick=${() => setRackUi({ dlg: 'rack' })}>Rack toevoegen<//>`
        : html`<${Button} icon="rack" onClick=${() => setRackUi({ dlg: 'rack' })}>Nieuw rack<//>
          <${Button} kind="primary" icon="i_add" onClick=${() => setRackUi({ dlg: 'place', rackId: curRack.id, preset: {} })}>Toevoegen<//>`}
    <//>
    <${RackDialogs} ui=${rackUi} setUi=${setRackUi} client=${c} setSel=${setRackSel} onDevice=${(r) => setViewing(r.id)}
      onPort=${(panelId, index) => setPort({ panelId, index })} onPanel=${(p) => { setRackUi(null); showPanel(p); }} />
    ${editing && html`<${ClientDialog} client=${c} onDismiss=${() => setEditing(false)} onDeleted=${() => home('/projecten')} />`}
    ${viewing && html`<${RowView} key=${viewing} clientId=${id} id=${viewing} onDismiss=${() => setViewing(null)} onRack=${showInRack} onOpen=${setViewing}
      onEdit=${(r) => { setViewing(null); setOpen({ kind: r.kind, row: r, fromView: true }); }} />`}
    ${open?.kind === 'login' && html`<${LoginDialog} key=${open.row?.id ?? 'new'} clientId=${id} row=${open.row} onDismiss=${closeEdit} onSaved=${onSaved} />`}
    ${open && open.kind !== 'login' && html`<${RowDialog} key=${(open.row?.id ?? 'new') + (open.copy ? 'c' : '') + (open.n ?? '')} clientId=${id} kind=${open.kind} row=${open.row}
      copy=${open.copy} again=${open.again} onDismiss=${closeEdit} onSaved=${onSaved}
      onAgain=${open.kind === 'device' || open.kind === 'freq' ? (x) => setTimeout(() => setOpen({ kind: x.kind, copy: copyOf(x), again: true, n: Date.now() }), 0) : null}
      onCopy=${(copy) => setTimeout(() => { setViewing(null); setOpen({ kind: open.kind, copy }); }, 0)} />`}
    ${port && html`<${PortDialog} key=${port.panelId + port.index} clientId=${id} panelId=${port.panelId} index=${port.index} onDismiss=${() => setPort(null)} onDevice=${showDevice} />`}
    ${trash && html`<${RowTrashDialog} list=${goneRows} onDismiss=${() => setTrash(false)} />`}
    ${sharing && html`<${ShareDialog} make=${async () => clientXlsx(c)} icon="i_table" title="Excel klaar"
      text="Alle tabbladen van dit project in één bestand." button="Delen…" onDismiss=${() => setSharing(false)}
      onShared=${(res) => { if (res === 'downloaded') toast('Excel gedownload'); }} />`}
  </div>`;
}

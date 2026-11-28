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
import { go, back, home, toStart } from '../router.js';
import { SyncButton, SyncDialog } from '../cloud-card.js';
import { Scanner, beep } from '../scanner.js';
import { ShareDialog } from './settings.js';
import {
  MARKETS, KINDS, CLIENT_GROUPS, ISSUES, PANEL_SIZES, MAX_PORTS, SORTS, fieldsOf, systemsFor, issueOf, liveClients, rowsOf,
  rowName, findSame, duplicates, tidyMac, tidyFreq, uniqKey, words, rowText, clientText, hit, hitLabel, FORMATS, parsePatch, patchKey,
  portLabel, panelName, patchMap, portUsed, macFrom, inRange, isCidr, tidyPrefix,
} from '../clients.js';
import { clientXlsx } from '../clients-export.js';

const touch = () => window.matchMedia('(pointer: coarse)').matches;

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
  Aansturing: 'remote', 'Audio distributie': 'speaker', 'Media over IP': 'settings_ethernet', Monitors: 'tv',
  'Digital signage': 'monitor', Videoconferentie: 'video', Presentatie: 'present_to_all', Netwerk: 'network',
  'Multiroom audio': 'speakers', Versterkers: 'amp', "Tv's": 'tv', Cinema: 'theaters',
};
const deviceIcon = (r) => SYSTEM_ICON[r.system] ?? 'device';

const dateOf = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDay = (s) => (s ? dateOf(s).toLocaleDateString('nl-BE', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const marketLabel = (k) => MARKETS.find((m) => m.key === k)?.label ?? '';
const join = (...parts) => parts.filter((x) => x && String(x).trim()).join(' · ');

// ---- cijfers per project

/** Aantal toestellen, VLAN's, frequenties, patchlatten, poorten (in gebruik) en open issues. */
export function clientStats(d) {
  const map = new Map(d.clients.map((c) => [c.id, { device: 0, vlan: 0, freq: 0, panel: 0, ports: 0, used: 0, issues: 0, last: c.updatedAt }]));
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
      <${IconButton} icon="grid_view" label="Start" onClick=${toStart} />
      <${SyncButton} onClick=${() => setSyncInfo(true)} />
      <${IconButton} icon="i_add" label="Project toevoegen" size=${28} onClick=${() => setCreating(true)} />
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
  const empty = !s.device && !s.vlan && !s.panel && !s.freq;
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
    s.panel && plural(s.panel, 'patchlat', 'patchlatten'), s.freq && plural(s.freq, 'frequentie', 'frequenties'));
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
      text="Met alle toestellen, VLAN's, patchlatten en frequenties. Dit kan niet ongedaan gemaakt worden." confirmLabel="Wissen"
      onConfirm=${() => { const a = ask; setAsk(null); store.deleteClientsForever(a === 'all' ? undefined : [a.id]); }}
      onDismiss=${() => setAsk(null)} />`}
  </div>`;
}

// ---- velden

/** Eerder gebruikte waarden voor een veld, als keuzelijst onder het invoerveld. */
function suggestionsFor(d, clientId, kind, f) {
  const out = new Set();
  const addAll = (list) => { for (const v of list) if (v && v.trim()) out.add(v.trim()); };
  if (f.suggest === 'brands') {
    addAll(d.clientRows.filter((r) => !r.deletedAt && r.brand != null).map((r) => r.brand));
    addAll(d.brands);
  } else if (f.suggest === 'partners') {
    addAll(d.clients.flatMap((c) => [c.netPartner, c.signPartner]));
    out.add('NVT');
  } else if (f.suggest === 'isp') {
    addAll(d.clients.map((c) => c.isp));
  } else if (f.suggest) {
    // Ruimtes en verdiepingen: ook die van de andere lijsten van deze klant (bv. een frequentie in dezelfde zaal).
    const shared = f.key === 'room' || f.key === 'floor';
    addAll(rowsOf(d, clientId).filter((r) => (shared || r.kind === kind) && typeof r[f.key] === 'string').map((r) => r[f.key]));
  }
  return [...out].sort(collator.compare).slice(0, 80);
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
function Field({ f, value, onInput, error, warn, help, listId, onScan, button, autoFocus, tried, children }) {
  const F = FORMATS[f.fmt];
  const [left, setLeft] = useState(false);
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
    onInput: typed, onBlur: () => setLeft(true), autoFocus, autocapitalize: caps,
    autocorrect: f.mono || f.type ? 'off' : null, spellcheck: f.mono || f.type ? false : null,
  };
  const btn = button ?? (onScan && { icon: 'i_scan', label: f.label + ' scannen', title: 'Scannen', onClick: onScan });
  return html`<label class=${'field' + (f.wide || f.multiline ? ' wide' : '')}>
    <span class="field-label">${f.label}</span>
    <span class=${'field-in' + (btn ? ' has-btn' : '')}>
      ${f.multiline ? html`<textarea rows="3" ...${props}></textarea>`
        : html`<input type=${f.type ?? 'text'} inputmode=${f.inputmode ?? F?.inputmode} list=${listId} enterkeyhint="done" autocomplete="off"
          onKeyDown=${(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} ...${props} />`}
      ${btn && html`<button type="button" class="field-btn" aria-label=${btn.label} title=${btn.title ?? btn.label}
        onClick=${(e) => { e.preventDefault(); btn.onClick(); }}><${Icon} name=${btn.icon} size=${20} /></button>`}
    </span>
    ${err ? html`<span class="field-help tone-text-red" role="alert">${err}</span>`
      : warn ? html`<span class="field-help tone-text-orange">${warn}</span>`
      : help ? html`<span class="field-help faint">${help}</span>` : null}
    ${children}
  </label>`;
}

function Datalist({ id, options }) {
  return options.length ? html`<datalist id=${id}>${options.map((o) => html`<option key=${o} value=${o} />`)}</datalist>` : null;
}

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

  const lists = {};
  return html`<${Dialog} onDismiss=${onDismiss} cls="row-dialog" sticky>
    <div class="dialog-body">
      <div class="card-title">${client ? 'Project wijzigen' : 'Nieuw project'}</div>
      ${CLIENT_GROUPS.map((g) => html`<section key=${g.title} class="fgroup">
        <div class="fgroup-title">${g.title}</div>
        <div class="fgrid">
          ${g.fields.map((f) => {
            const opts = f.suggest ? suggestionsFor(data, client?.id, null, f) : [];
            if (opts.length) lists[f.key] = opts;
            return html`<${Field} key=${f.key} f=${f} value=${v[f.key]} onInput=${set(f.key)} listId=${opts.length ? 'dl-c-' + f.key : null}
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
      ${Object.entries(lists).map(([k, o]) => html`<${Datalist} key=${k} id=${'dl-c-' + k} options=${o} />`)}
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
    if (/^\d+$/.test(t)) return { need: 'lat', n: +t, msg: panels.length ? 'Kies de patchlat.' : 'Maak eerst een patchlat.' };
    return { need: 'number', msg: `Vul het poortnummer aan (bv. ${tidyPrefix(t) || 'A'}12).` };
  }
  const lat = panels.find((x) => x.prefix === p.prefix);
  if (!lat) return { need: 'create', prefix: p.prefix, n: p.n, msg: `Patchlat ${p.prefix} bestaat nog niet.` };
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

function RowDialog({ clientId, kind, row, copy, preset, onDismiss, onSaved, onCopy }) {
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
    return { ...out, system: src.system ?? '', issue: src.issue ?? '', notOurs: !!src.notOurs, size: String(src.size ?? 24) };
  });
  const set = (k) => (x) => setV((o) => ({ ...o, [k]: x }));
  const [tried, setTried] = useState(false);
  const [scanFor, setScanFor] = useState(null); // veld
  const [askShrink, setAskShrink] = useState(false);
  const [picking, setPicking] = useState(null); // true, of id van de patchlat om mee te beginnen
  const [newLat, setNewLat] = useState(null); // { prefix, n } voor een nieuwe patchlat vanuit een toestel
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
    helps.patch = join('Patchlat ' + lat.prefix, lat.name, lat.location, lat.ports[parsePatch(patch.label).n - 1]?.desc);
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
  if (kind === 'panel' && !v.prefix && tried) errors.prefix = 'Geef een prefix (1 tot 3 letters).';
  const size = Math.min(MAX_PORTS, Math.max(1, parseInt(v.size, 10) || 0));
  const badSize = kind === 'panel' && !(parseInt(v.size, 10) >= 1 && parseInt(v.size, 10) <= MAX_PORTS);
  const badFmt = fields.some((f) => fmtError(f, v[f.key]));
  const empty = kind === 'panel' ? !v.prefix
    : fields.every((f) => !String(v[f.key]).trim()) && !v.system && !v.issue;

  const fieldsOut = () => {
    const out = Object.fromEntries(fields.map((f) => [f.key, String(v[f.key]).trim()]));
    if (kind === 'device') {
      Object.assign(out, { mac: tidyMac(out.mac), system: v.system, issue: v.issue, notOurs: v.notOurs });
      if (parsePatch(out.patch)) out.patch = patchKey(out.patch);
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

  const save = async (shrinkOk = false) => {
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
      await store.editRows([[row.id, out], ...moves]);
      onDismiss();
      onSaved?.(store.data.clientRows.find((x) => x.id === row.id), false);
    } else {
      const x = await store.addRow(clientId, kind, out);
      onDismiss();
      onSaved?.(x, true);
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

  const lists = {};
  const fieldEl = (f) => {
    const opts = f.suggest ? suggestionsFor(data, clientId, kind, f) : [];
    if (opts.length) lists[f.key] = opts;
    const isPatch = kind === 'device' && f.key === 'patch';
    return html`<${Field} key=${f.key} f=${f} value=${v[f.key]} onInput=${set(f.key)} listId=${opts.length ? 'dl-r-' + f.key : null}
      error=${errors[f.key]} warn=${warns[f.key]} help=${helps[f.key]} tried=${tried}
      onScan=${f.scan ? () => setScanFor(f) : null}
      button=${isPatch ? { icon: 'grid_view', label: 'Patchpunt kiezen', onClick: () => setPicking(true) } : null}>
      ${isPatch && patch?.need === 'lat' && panels.length > 0 && html`<span class="chip-wrap lat-chips">
        ${panels.map((x) => {
          const used = taken.get(x.prefix + patch.n);
          const off = patch.n > x.size || !!used;
          return html`<button type="button" key=${x.id} class=${'lat-chip' + (off ? ' off' : '')} disabled=${off}
            onClick=${(e) => { e.preventDefault(); set('patch')(x.prefix + patch.n); }}>
            <b class="mono">${x.prefix}${patch.n}</b><span>${used ? 'in gebruik' : patch.n > x.size ? 'bestaat niet' : x.name || x.location || 'Patchlat ' + x.prefix}</span></button>`;
        })}
      </span>`}
      ${isPatch && (patch?.need === 'create' || (patch?.need === 'lat' && !panels.length)) && html`<${Button} icon="i_add" cls="align-start small-btn"
        onClick=${(e) => { e.preventDefault(); setNewLat({ prefix: patch.prefix ?? nextPrefix(panels), n: patch.n }); }}>
        ${patch.prefix ? `Patchlat ${patch.prefix} aanmaken` : 'Nieuwe patchlat'}<//>`}
    <//>`;
  };
  const systems = [...new Set([...systemsFor(client?.market), ...(v.system ? [v.system] : [])])];

  return html`<${Dialog} onDismiss=${onDismiss} cls="row-dialog" sticky>
    <div class="dialog-body" ref=${body}>
      <div class="card-title">${row ? K.label + ' wijzigen' : copy ? 'Nieuw (kopie)' : K.label + ' toevoegen'}</div>
      ${K.groups.map((g) => html`<section key=${g.title} class="fgroup">
        ${K.groups.length > 1 && html`<div class="fgroup-title">${g.title}</div>`}
        <div class="fgrid">${g.fields.map(fieldEl)}</div>
        ${kind === 'device' && g.title === 'Hardware' && html`
          <div class="field">
            <span class="field-label">Systeem</span>
            <div class="chip-wrap" role="group" aria-label="Systeem">
              ${systems.map((s) => html`<${FilterChip} key=${s} selected=${v.system === s} onClick=${() => set('system')(v.system === s ? '' : s)}>${s}<//>`)}
            </div>
          </div>
          <div class="setting-row"><div><b>Niet door ons geleverd</b></div>
            <${Switch} checked=${v.notOurs} onChange=${set('notOurs')} label="Niet door ons geleverd" /></div>`}
        ${kind === 'device' && g.title === 'Opvolging' && html`
          <div class="field">
            <span class="field-label">Issue</span>
            <div class="chip-wrap" role="group" aria-label="Issue">
              <${FilterChip} selected=${!v.issue} onClick=${() => set('issue')('')}>Geen<//>
              ${ISSUES.map((i) => html`<${FilterChip} key=${i.key} selected=${v.issue === i.key} onClick=${() => set('issue')(i.key)}>${i.label}<//>`)}
            </div>
          </div>`}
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
      ${Object.entries(lists).map(([k, o]) => html`<${Datalist} key=${k} id=${'dl-r-' + k} options=${o} />`)}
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
    ${newLat && html`<${RowDialog} clientId=${clientId} kind="panel" preset=${{ prefix: newLat.prefix }} onDismiss=${() => setNewLat(null)}
      onSaved=${(x) => {
        if (!x) return;
        if (newLat.n && newLat.n <= x.size) set('patch')(x.prefix + newLat.n);
        else setPicking(x.id);
        toast('Patchlat bewaard');
      }} />`}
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
      ${!p ? html`<div class="sub">Nog geen patchlatten.</div>` : html`
        ${panels.length > 1 ? html`<div class="lat-pick" role="radiogroup" aria-label="Patchlat">${panels.map((x) => html`<button type="button" key=${x.id}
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
      <${Button} icon="i_add" onClick=${onNew}>Nieuwe patchlat<//>
      <${Button} onClick=${onDismiss}>Annuleren<//>
    <//>
  <//>`;
}

// ---- één poort van een patchlat

/** Toestel op poort [i] van patchlat [p] (volgens zijn patchpunt), of null. */
const deviceAt = (rows, p, i) => (p.prefix ? patchMap(rows).get(portLabel(p, i)) ?? null : null);

function PortDialog({ clientId, panelId, index, onDismiss }) {
  const data = useData();
  const p = data.clientRows.find((x) => x.id === panelId && !x.deletedAt);
  const startRows = () => rowsOf(store.data, clientId);
  const [i, setI] = useState(index);
  const [desc, setDesc] = useState(p?.ports[index]?.desc ?? '');
  const [dev, setDev] = useState(p?.ports[index]?.device ?? '');
  const [link, setLink] = useState(() => (p ? deviceAt(startRows(), p, index)?.id ?? '' : ''));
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
  const save = async () => { await commit(); onDismiss(); };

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
      <${Field} f=${{ key: 'pdesc', label: 'Omschrijving', hint: 'bv. Vergaderzaal 1 · wand links', wide: true }} value=${desc} onInput=${setDesc}
        listId=${descOpts.length ? 'dl-pdesc' : null} autoFocus=${!touch()} />
      ${p.prefix ? html`<label class="field wide">
        <span class="field-label">Toestel uit de inventaris</span>
        <select class="field-select" value=${link} onChange=${(e) => setLink(e.currentTarget.value)}>
          <option value="">Geen</option>
          ${devices.map((d) => html`<option key=${d.id} value=${d.id}>${rowName(d)}${d.patch && d.id !== link ? ` (nu ${d.patch})` : ''}</option>`)}
        </select>
        ${linked && linked.patch && patchKey(linked.patch) !== label && html`<span class="field-help tone-text-orange">Verhuist van ${linked.patch} naar ${label}.</span>`}
      </label>` : html`<div class="small tone-text-orange">Geef deze patchlat een prefix om toestellen te koppelen.</div>`}
      ${(!link || dev) && html`<${Field} f=${{ key: 'pdev', label: link ? 'Ander toestel' : 'Toestel (niet in de inventaris)', wide: true }} value=${dev}
        onInput=${setDev} listId=${devOpts.length ? 'dl-pdev' : null} />`}
      <${Datalist} id="dl-pdesc" options=${descOpts} />
      <${Datalist} id="dl-pdev" options=${devOpts} />
      ${(desc || dev || link) && html`<${Button} kind="ghost" icon="i_close" cls="align-start" onClick=${() => { setDesc(''); setDev(''); setLink(''); }}>Leegmaken<//>`}
    </div>
    <${DialogButtons}>
      <${Button} onClick=${onDismiss}>Annuleren<//>
      <${Button} kind="primary" onClick=${save}>Bewaren<//>
    <//>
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

function IssuePill({ r }) {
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
  return html`<button type="button" role="listitem" class=${'dev-row' + (issue?.key === 'open' ? ' is-issue' : '') + (bad ? ' bad' : '')} onClick=${onClick}>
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
    { key: 'serial', label: 'Serienummer', cls: 'c-mono', cell: (r, d) => cellOf(r.serial, 'mono ' + toneOf(mark(d, 'serial', r.id, 'err'))) },
    { key: 'ip', label: 'IP-adres', sort: 'ip', cls: 'c-mono', cell: (r, d) => cellOf(r.ip, 'mono ' + toneOf(mark(d, 'ip', r.id, 'warn'))) },
    { key: 'mac', label: 'MAC-adres', cls: 'c-mono', cell: (r, d) => cellOf(r.mac, 'mono ' + toneOf(mark(d, 'mac', r.id, 'warn'))) },
    { key: 'patch', label: 'Patch', sort: 'patch', cls: 'c-mono', cell: (r, d) => cellOf(r.patch, 'mono ' + toneOf(mark(d, 'patch', r.id, 'err'))) },
    { key: 'switch', label: 'Switch', cell: (r) => cellOf(join(r.switch, r.port && 'poort ' + r.port)) },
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
    return html`<tr key=${r.id} tabIndex="0" class=${(bad ? 'bad ' : '') + (r.issue === 'open' ? 'is-issue' : '')} onClick=${() => onOpen(r)}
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

function RowsTab({ client, kind, rows, query, setQuery, onOpen }) {
  const K = KINDS[kind];
  const table = useTable();
  const [closed, setClosed] = useState(() => closedKept.get(client.id) ?? new Set());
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

function PanelsTab({ rows, query, setQuery, onEdit, onPort }) {
  const [only, setOnlyState] = useState(usedOnly);
  const setOnly = (v) => { usedOnly = v; setOnlyState(v); };
  const panels = rows.filter((r) => r.kind === 'panel').sort((a, b) => collator.compare(a.prefix || '~', b.prefix || '~') || SORTS.panel[0].cmp(a, b));
  if (panels.length === 0) {
    return html`<div class="proj-empty"><${Icon} name="settings_ethernet" size=${32} /><span>Nog geen patchlatten</span></div>`;
  }
  // Toestellen per patchpunt: een toestel met patchpunt A12 staat bij poort 12 van patchlat A.
  const links = patchMap(rows);
  const ws = words(query);
  const shown = panels.map((p) => {
    const nameHit = ws.length && hit(ws, join(p.name, p.location, p.prefix && 'Patchlat ' + p.prefix));
    let idx = p.ports.map((_, i) => i);
    const devAt = (i) => (p.prefix ? links.get(portLabel(p, i)) : null);
    if (ws.length && !nameHit) idx = idx.filter((i) => hit(ws, `${portLabel(p, i)} ${p.ports[i].desc} ${p.ports[i].device} ${devAt(i) ? rowText(devAt(i)) : ''}`));
    if (only) idx = idx.filter((i) => portUsed(p, i, links));
    return { p, idx, devAt, show: !ws.length || nameHit || idx.length > 0 };
  }).filter((x) => x.show);

  return html`
    <${SearchField} value=${query} onInput=${setQuery} hint="Zoeken in de patchlijst" />
    <div class="chip-row">
      <${FilterChip} selected=${!only} onClick=${() => setOnly(false)}>Alle poorten<//>
      <${FilterChip} selected=${only} onClick=${() => setOnly(true)}>In gebruik<//>
    </div>
    ${shown.length === 0 ? html`<p class="sub nothing center">Niets gevonden.</p>` : html`<div class="panel-grid">${shown.map(({ p, idx, devAt }) => {
      const used = p.ports.filter((_, i) => portUsed(p, i, links)).length;
      return html`<div key=${p.id} class="card panel-card">
        <div class="panel-head">
          <span class=${'lat-badge mono' + (p.prefix ? '' : ' none')}>${p.prefix || '?'}</span>
          <div class="row-titles">
            <div class="card-title">${panelName(p)}</div>
            <div class="sub">${join(p.location, `${used}/${p.size} in gebruik`)}</div>
          </div>
          <${IconButton} icon="i_edit" label="Patchlat wijzigen" onClick=${() => onEdit(p)} />
        </div>
        ${!p.prefix && html`<button type="button" class="panel-warn small tone-text-orange" onClick=${() => onEdit(p)}>
          <${Icon} name="i_warning" size=${16} /><span>Geef een prefix (bv. A) om toestellen te koppelen.</span></button>`}
        ${idx.length === 0 ? html`<div class="small faint panel-none">${only ? 'Nog geen poorten in gebruik.' : 'Niets gevonden.'}</div>`
          : html`<div class="port-list" role="list">${idx.map((i) => {
            const x = p.ports[i];
            const d = devAt(i);
            const filled = portUsed(p, i, links);
            return html`<button type="button" key=${i} role="listitem" class=${'port-row' + (filled ? '' : ' empty')} onClick=${() => onPort(p.id, i)}>
              <span class="port-n mono">${portLabel(p, i)}</span>
              <span class="port-desc">${x.desc || (filled ? '' : '—')}</span>
              <span class="port-dev">${d ? html`<span class="port-link"><${Icon} name=${deviceIcon(d)} size=${14} />${rowName(d)}</span>` : null}${d && x.device ? ' · ' : ''}${x.device}</span>
            </button>`;
          })}</div>`}
      </div>`;
    })}</div>`}`;
}

// ---- tabblad Overzicht

function InfoRow({ label, children }) {
  return html`<div class="info-row"><span class="info-label">${label}</span><span class="info-value">${children}</span></div>`;
}

function Overview({ c, rows, onTab, onEdit }) {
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
    ['freq', 'wifi_tethering', n('freq'), n('freq') === 1 ? 'Frequentie' : 'Frequenties'],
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
    </div>`;
}

// ---- één project

const TABS = [
  { key: 'overview', label: 'Overzicht', icon: 'i_info' },
  { key: 'vlan', label: 'Netwerk', icon: 'network' },
  { key: 'device', label: 'Toestellen', icon: 'devices' },
  { key: 'panel', label: 'Patchlijst', icon: 'settings_ethernet' },
  { key: 'freq', label: 'Frequenties', icon: 'wifi_tethering' },
];
// Per project het laatst gekozen tabblad en de zoektermen.
const tabKept = new Map();
const queryKept = new Map();

export function ClientScreen({ id }) {
  const data = useData();
  const [tab, setTabState] = useState(tabKept.get(id) ?? 'overview');
  const [queries, setQueries] = useState(queryKept.get(id) ?? {});
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(null); // { kind, row } of { kind, copy } of { kind } (nieuw)
  const [port, setPort] = useState(null); // { panelId, index }
  const [sharing, setSharing] = useState(false);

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
  const setTab = (t, filter) => {
    tabKept.set(id, t);
    if (filter) filterKept.set(id + t, filter);
    setTabState(t);
    window.scrollTo(0, 0);
  };
  const query = queries[tab] ?? '';
  const setQuery = (q) => { const next = { ...queries, [tab]: q }; queryKept.set(id, next); setQueries(next); };
  const count = (k) => rows.filter((r) => r.kind === k).length;

  // Na een nieuwe regel: melding met "Nog een" (kopie zonder serienummer, IP…), om snel een reeks in te geven.
  const onSaved = (x, isNew) => {
    if (!isNew || !x) return;
    if (x.kind === 'panel') { toast('Patchlat bewaard'); return; }
    toast(KINDS[x.kind].label + ' bewaard', { label: 'Nog een', onClick: () => setOpen({ kind: x.kind, copy: copyOf(x) }) });
  };
  const add = () => (tab === 'overview' ? setEditing(true) : setOpen({ kind: tab }));
  const addLabel = { overview: 'Gegevens wijzigen', vlan: 'VLAN toevoegen', device: 'Toestel toevoegen', panel: 'Patchlat toevoegen', freq: 'Frequentie toevoegen' }[tab];

  return html`<div class="screen scr-client">
    <${TopBar} title=${c.name || 'Project'} onBack=${() => back('/projecten')}>
      <${IconButton} icon="i_table" label="Delen als Excel" onClick=${() => setSharing(true)} />
      <${IconButton} icon="i_edit" label="Project wijzigen" onClick=${() => setEditing(true)} />
    <//>
    <main class="content cl-m">
      ${(c.city || c.done) && html`<div class="cl-sub sub">${join(c.city, c.done && 'Opgeleverd')}</div>`}
      <div class="ctabs" role="tablist">
        ${TABS.map((t) => {
          const n = t.key === 'overview' ? 0 : count(t.key);
          return html`<button type="button" key=${t.key} role="tab" aria-selected=${tab === t.key} class=${tab === t.key ? 'on' : ''}
            onClick=${() => setTab(t.key)}>
            <span class="ctab-icon"><${Icon} name=${t.icon} size=${20} />${n > 0 && html`<b class="ctab-n">${n}</b>`}</span>
            <span class="ctab-l">${t.label}</span>
          </button>`;
        })}
      </div>
      ${tab === 'overview' && html`<${Overview} c=${c} rows=${rows} onTab=${setTab} onEdit=${() => setEditing(true)} />`}
      ${tab === 'vlan' && (c.isp || c.wanIp) && html`<div class="net-sum small">
        <${Icon} name="i_cloud_done" size=${16} /><span>${join(c.isp, c.wanIp && 'publiek IP ' + c.wanIp)}</span></div>`}
      ${(tab === 'vlan' || tab === 'device' || tab === 'freq') && html`<${RowsTab} key=${tab} client=${c} kind=${tab} rows=${rows}
        query=${query} setQuery=${setQuery} onOpen=${(r) => setOpen({ kind: r.kind, row: r })} />`}
      ${tab === 'panel' && html`<${PanelsTab} rows=${rows} query=${query} setQuery=${setQuery}
        onEdit=${(p) => setOpen({ kind: 'panel', row: p })} onPort=${(panelId, index) => setPort({ panelId, index })} />`}
    </main>
    <${Footer}>
      <${Button} kind=${tab === 'overview' ? 'secondary' : 'primary'} icon=${tab === 'overview' ? 'i_edit' : 'i_add'} cls="wide" onClick=${add}>${addLabel}<//>
    <//>
    ${editing && html`<${ClientDialog} client=${c} onDismiss=${() => setEditing(false)} onDeleted=${() => home('/projecten')} />`}
    ${open && html`<${RowDialog} key=${(open.row?.id ?? 'new') + (open.copy ? 'c' : '')} clientId=${id} kind=${open.kind} row=${open.row}
      copy=${open.copy} onDismiss=${() => setOpen(null)} onSaved=${onSaved}
      onCopy=${(copy) => setTimeout(() => setOpen({ kind: open.kind, copy }), 0)} />`}
    ${port && html`<${PortDialog} key=${port.panelId + port.index} clientId=${id} panelId=${port.panelId} index=${port.index} onDismiss=${() => setPort(null)} />`}
    ${sharing && html`<${ShareDialog} make=${async () => clientXlsx(c)} icon="i_table" title="Excel klaar"
      text="Alle tabbladen van dit project in één bestand." button="Delen…" onDismiss=${() => setSharing(false)}
      onShared=${(res) => { if (res === 'downloaded') toast('Excel gedownload'); }} />`}
  </div>`;
}

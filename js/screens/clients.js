// ---- Projecten (sinds 1.28)
// Per klant een integratie bijhouden: algemene gegevens (Overzicht) en vier lijsten in tabbladen: Netwerk (VLAN's),
// Toestellen, Patchlijst en Frequenties. Alles doorzoekbaar; serienummers, patchpunten en namen van patchlatten
// kunnen per klant maar één keer voorkomen. Op de pc dezelfde schermen, naast de zijbalk.
// Vorm van de gegevens: clients.js. Excel: clients-export.js.
import { html, useState, useRef, useEffect } from '../../lib/preact-htm.js';
import { Icon } from '../icons.js';
import { store, prefs, collator, daysLeft } from '../store.js';
import {
  useData, BrandBar, TopBar, IconButton, Button, Footer, SearchField, FilterChip, Card, EmptyState, ConfirmDialog,
  Dialog, DialogButtons, Switch, ItemIcon, plural, toast, fmtDate,
} from '../ui.js';
import { go, back, home, toStart } from '../router.js';
import { SyncButton, SyncDialog } from '../cloud-card.js';
import { Scanner, beep } from '../scanner.js';
import { ShareDialog } from './settings.js';
import {
  MARKETS, KINDS, CLIENT_GROUPS, ISSUES, PANEL_SIZES, MAX_PORTS, SORTS, fieldsOf, systemsFor, issueOf, liveClients, rowsOf,
  rowName, findSame, duplicates, tidyMac, tidyFreq, uniqKey, words, rowText, clientText, hit, hitLabel,
} from '../clients.js';
import { clientXlsx } from '../clients-export.js';

const touch = () => window.matchMedia('(pointer: coarse)').matches;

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
  for (const r of d.clientRows) {
    const s = map.get(r.clientId);
    if (!s || r.deletedAt) continue;
    s[r.kind]++;
    if (r.updatedAt > s.last) s.last = r.updatedAt;
    if (r.kind === 'device' && r.issue === 'open') s.issues++;
    if (r.kind === 'panel') { s.ports += r.size; s.used += r.ports.filter((p) => p.desc || p.device).length; }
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

/** Invoerveld met label, foutmelding (rood) of opmerking (oranje), keuzelijst en eventueel een scanknop. */
function Field({ f, value, onInput, error, warn, listId, onScan, autoFocus }) {
  const caps = ['serial', 'mac', 'patch'].includes(f.key) ? 'characters' : f.mono || f.type === 'email' ? 'off' : 'sentences';
  const props = {
    value, placeholder: f.hint ?? '', class: (error ? 'err ' : '') + (f.mono ? 'mono-in' : ''), 'aria-invalid': error ? 'true' : null,
    onInput: (e) => onInput(e.currentTarget.value), autoFocus, autocapitalize: caps,
    autocorrect: f.mono || f.type ? 'off' : null, spellcheck: f.mono || f.type ? false : null,
  };
  return html`<label class=${'field' + (f.wide || f.multiline ? ' wide' : '')}>
    <span class="field-label">${f.label}</span>
    <span class=${'field-in' + (onScan ? ' has-btn' : '')}>
      ${f.multiline ? html`<textarea rows="3" ...${props}></textarea>`
        : html`<input type=${f.type ?? 'text'} inputmode=${f.inputmode} list=${listId} enterkeyhint="done" autocomplete="off"
          onKeyDown=${(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} ...${props} />`}
      ${onScan && html`<button type="button" class="field-btn" aria-label=${f.label + ' scannen'} title="Scannen"
        onClick=${(e) => { e.preventDefault(); onScan(); }}><${Icon} name="i_scan" size=${20} /></button>`}
    </span>
    ${error ? html`<span class="field-help tone-text-red" role="alert">${error}</span>`
      : warn ? html`<span class="field-help tone-text-orange">${warn}</span>` : null}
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

  const save = async () => {
    if (empty) { setTried(true); return; }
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
              autoFocus=${f.key === 'name' && !client && !touch()}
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

function RowDialog({ clientId, kind, row, copy, onDismiss, onSaved, onCopy }) {
  const data = useData();
  const K = KINDS[kind];
  const fields = fieldsOf(kind);
  const src = row ?? copy ?? {};
  const [v, setV] = useState(() => ({
    ...Object.fromEntries(fields.map((f) => [f.key, src[f.key] ?? ''])),
    system: src.system ?? '', issue: src.issue ?? '', notOurs: !!src.notOurs, size: String(src.size ?? 24),
  }));
  const set = (k) => (x) => setV((o) => ({ ...o, [k]: x }));
  const [tried, setTried] = useState(false);
  const [scanFor, setScanFor] = useState(null); // veld
  const [askShrink, setAskShrink] = useState(false);
  const body = useRef(null);

  const client = data.clients.find((c) => c.id === clientId);
  const rows = rowsOf(data, clientId);
  // Dubbels: meteen tonen terwijl je typt. Uniek = bewaren lukt niet; anders enkel een opmerking.
  const errors = {};
  const warns = {};
  for (const f of fields) {
    if (!f.unique && !f.warn) continue;
    const other = findSame(rows, kind, f.key, v[f.key], row?.id);
    if (!other) continue;
    if (f.unique) errors[f.key] = `Al gebruikt bij ${rowName(other)}.`;
    else warns[f.key] = `Ook bij ${rowName(other)}.`;
  }
  if (kind === 'panel' && !v.name.trim() && tried) errors.name = 'Geef de patchlat een naam.';
  const size = Math.min(MAX_PORTS, Math.max(1, parseInt(v.size, 10) || 0));
  const badSize = kind === 'panel' && !(parseInt(v.size, 10) >= 1 && parseInt(v.size, 10) <= MAX_PORTS);
  const empty = kind === 'panel' ? !v.name.trim()
    : fields.every((f) => !String(v[f.key]).trim()) && !v.system && !v.issue;

  const fieldsOut = () => {
    const out = Object.fromEntries(fields.map((f) => [f.key, String(v[f.key]).trim()]));
    if (kind === 'device') Object.assign(out, { mac: tidyMac(out.mac), system: v.system, issue: v.issue, notOurs: v.notOurs });
    if (kind === 'freq') out.freq = tidyFreq(out.freq);
    if (kind === 'panel') { out.size = size; if (row) out.ports = row.ports; }
    return out;
  };

  const save = async (shrinkOk = false) => {
    if (empty || badSize || Object.keys(errors).length) {
      setTried(true);
      setTimeout(() => body.current?.querySelector('[aria-invalid="true"], .tone-text-red')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 30);
      return;
    }
    // Minder poorten terwijl de laatste poorten ingevuld zijn: eerst vragen.
    if (kind === 'panel' && row && !shrinkOk && size < row.size && row.ports.slice(size).some((p) => p.desc || p.device)) { setAskShrink(true); return; }
    const out = fieldsOut();
    if (row) {
      await store.editRow(row.id, out);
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
    return html`<${ConfirmDialog} kind="warning" icon="i_warning" title="Minder poorten?"
      text=${`${plural(lost, 'ingevulde poort valt', 'ingevulde poorten vallen')} weg (vanaf poort ${size + 1}).`} confirmLabel="Toch bewaren"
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
    return html`<${Field} key=${f.key} f=${f} value=${v[f.key]} onInput=${set(f.key)} listId=${opts.length ? 'dl-r-' + f.key : null}
      error=${errors[f.key]} warn=${warns[f.key]}
      onScan=${f.scan ? () => setScanFor(f) : null} />`;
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
        ${badSize && html`<span class="field-help tone-text-red" role="alert">Tussen 1 en ${MAX_PORTS}.</span>`}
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
      onCode=${(code) => set(scanFor.key)(scanFor.key === 'mac' ? tidyMac(code) : code)} />`}
  <//>`;
}

// ---- één poort van een patchlat

function PortDialog({ clientId, panelId, index, onDismiss }) {
  const data = useData();
  const p = data.clientRows.find((x) => x.id === panelId && !x.deletedAt);
  const [i, setI] = useState(index);
  const [desc, setDesc] = useState(p?.ports[index]?.desc ?? '');
  const [dev, setDev] = useState(p?.ports[index]?.device ?? '');
  useEffect(() => { if (!p) onDismiss(); }, [!p]);
  if (!p) return null;

  const commit = async () => {
    const cur = store.data.clientRows.find((x) => x.id === panelId);
    if (!cur || i >= cur.size) return;
    if (cur.ports[i].desc === desc.trim() && cur.ports[i].device === dev.trim()) return;
    await store.editRow(panelId, { ports: cur.ports.map((x, k) => (k === i ? { desc: desc.trim(), device: dev.trim() } : x)) });
  };
  const goTo = async (k) => {
    await commit();
    const cur = store.data.clientRows.find((x) => x.id === panelId);
    setI(k);
    setDesc(cur?.ports[k]?.desc ?? '');
    setDev(cur?.ports[k]?.device ?? '');
  };
  const save = async () => { await commit(); onDismiss(); };

  const rows = rowsOf(data, clientId);
  const devOpts = [...new Set([...rows.filter((r) => r.kind === 'device').map(rowName),
    ...rows.filter((r) => r.kind === 'panel').flatMap((x) => x.ports.map((q) => q.device))].filter(Boolean))].sort(collator.compare);
  const descOpts = [...new Set([...rows.filter((r) => r.kind === 'device').map((r) => r.room),
    ...rows.filter((r) => r.kind === 'panel').flatMap((x) => x.ports.map((q) => q.desc))].filter(Boolean))].sort(collator.compare);
  // Toestellen met dit poortnummer als patchpunt (bv. "A12" bij patchlat A, poort 12), ter controle.
  const linked = rows.filter((r) => r.kind === 'device' && r.patch && uniqKey(r.patch).replace(/[-.]/g, '') === uniqKey((p.name || '').replace(/^patchlat\s*/i, '') + (i + 1)).replace(/[-.]/g, ''));

  return html`<${Dialog} onDismiss=${onDismiss} cls="port-dialog" sticky>
    <div class="dialog-body">
      <div class="port-dialog-head">
        <div class="card-title">${p.name || 'Patchlat'} · poort ${i + 1}</div>
        <div class="port-nav">
          <${IconButton} icon="i_back" label="Vorige poort" cls=${i === 0 ? 'off' : ''} onClick=${() => i > 0 && goTo(i - 1)} />
          <span class="small faint">${i + 1}/${p.size}</span>
          <${IconButton} icon="i_back" label="Volgende poort" cls=${'flip' + (i >= p.size - 1 ? ' off' : '')} onClick=${() => i < p.size - 1 && goTo(i + 1)} />
        </div>
      </div>
      <${Field} f=${{ key: 'pdesc', label: 'Omschrijving', hint: 'bv. Vergaderzaal 1 · wand links', wide: true }} value=${desc} onInput=${setDesc}
        listId=${descOpts.length ? 'dl-pdesc' : null} autoFocus=${!touch()} />
      <${Field} f=${{ key: 'pdev', label: 'Toestel', wide: true }} value=${dev} onInput=${setDev} listId=${devOpts.length ? 'dl-pdev' : null} />
      ${linked.length > 0 && html`<div class="small faint">Patchpunt van ${linked.map(rowName).join(', ')}</div>`}
      <${Datalist} id="dl-pdesc" options=${descOpts} />
      <${Datalist} id="dl-pdev" options=${devOpts} />
      ${(desc || dev) && html`<${Button} kind="ghost" icon="i_close" cls="align-start" onClick=${() => { setDesc(''); setDev(''); }}>Leegmaken<//>`}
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

function DeviceCard({ r, dups, onClick }) {
  const what = join(r.brand, r.model);
  const title = r.zone || what || r.room || 'Toestel';
  const issue = issueOf(r.issue);
  const dupSerial = dups.serial?.has(r.id);
  const dupPatch = dups.patch?.has(r.id);
  return html`<${Card} onClick=${onClick} cls=${'row-card' + (dupSerial || dupPatch ? ' bad' : '')}>
    <div class="row-head">
      <${ItemIcon} icon=${deviceIcon(r)} size=${40} />
      <div class="row-titles">
        <div class="card-title clamp2">${title}</div>
        ${r.zone && what && html`<div class="sub ellipsis">${what}</div>`}
      </div>
    </div>
    ${(r.floor || r.room || r.system) && html`<div class="chips">
      ${(r.floor || r.room) && html`<span class="chip"><${Icon} name="i_place" size=${14} />${join(r.floor, r.room)}</span>`}
      ${r.system && html`<span class="chip">${r.system}</span>`}
    </div>`}
    <${KV} items=${[
      ['SN', r.serial, mark(dups, 'serial', r.id, 'err')], ['IP', r.ip, mark(dups, 'ip', r.id, 'warn')],
      ['MAC', r.mac, mark(dups, 'mac', r.id, 'warn')], ['Patch', r.patch, mark(dups, 'patch', r.id, 'err')],
      ['Switch', join(r.switch, r.port && 'poort ' + r.port, r.switchLoc), '', false], ['Fase', r.phase, '', false],
    ]} />
    ${r.note && html`<div class="small faint clamp2 row-note">${r.note}</div>`}
    ${(issue || r.notOurs || dupSerial || dupPatch) && html`<div class="chips">
      ${issue && html`<span class=${'pill small-pill tone-' + issue.tone}>${issue.key === 'open' ? html`<${Icon} name="i_warning" size=${14} />` : null}${issue.key === 'open' ? 'Open issue' : issue.label}</span>`}
      ${r.notOurs && html`<span class="pill small-pill tone-gray">Niet door ons geleverd</span>`}
      ${dupSerial && html`<span class="pill small-pill tone-red">Serienummer dubbel</span>`}
      ${dupPatch && html`<span class="pill small-pill tone-red">Patchpunt dubbel</span>`}
    </div>`}
  <//>`;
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

const CARDS = { device: DeviceCard, vlan: VlanCard, freq: FreqCard };

// ---- tabblad met een lijst (toestellen, VLAN's, frequenties)

// Gekozen sortering en filter per soort (blijven staan zolang de app open is).
const sortKept = { device: 'place' };
const filterKept = new Map();

function RowsTab({ client, kind, rows, query, setQuery, onOpen }) {
  const K = KINDS[kind];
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
      : html`<div class="row-grid">${list.map((r) => html`<${CardOf} key=${r.id} r=${r} dups=${dups} onClick=${() => onOpen(r)} />`)}</div>`}`;
}

// ---- tabblad Patchlijst

let usedOnly = false;

function PanelsTab({ rows, query, setQuery, onEdit, onPort }) {
  const [only, setOnlyState] = useState(usedOnly);
  const setOnly = (v) => { usedOnly = v; setOnlyState(v); };
  const panels = rows.filter((r) => r.kind === 'panel').sort(SORTS.panel[0].cmp);
  if (panels.length === 0) {
    return html`<div class="proj-empty"><${Icon} name="settings_ethernet" size=${32} /><span>Nog geen patchlatten</span></div>`;
  }
  const ws = words(query);
  const shown = panels.map((p) => {
    const nameHit = ws.length && hit(ws, join(p.name, p.location));
    let idx = p.ports.map((_, i) => i);
    if (ws.length && !nameHit) idx = idx.filter((i) => hit(ws, `${i + 1} ${p.ports[i].desc} ${p.ports[i].device}`));
    if (only) idx = idx.filter((i) => p.ports[i].desc || p.ports[i].device);
    return { p, idx, show: !ws.length || nameHit || idx.length > 0 };
  }).filter((x) => x.show);

  return html`
    <${SearchField} value=${query} onInput=${setQuery} hint="Zoeken in de patchlijst" />
    <div class="chip-row">
      <${FilterChip} selected=${!only} onClick=${() => setOnly(false)}>Alle poorten<//>
      <${FilterChip} selected=${only} onClick=${() => setOnly(true)}>In gebruik<//>
    </div>
    ${shown.length === 0 ? html`<p class="sub nothing center">Niets gevonden.</p>` : shown.map(({ p, idx }) => {
      const used = p.ports.filter((x) => x.desc || x.device).length;
      return html`<div key=${p.id} class="card panel-card">
        <div class="panel-head">
          <div class="row-titles">
            <div class="card-title">${p.name || 'Patchlat'}</div>
            <div class="sub">${join(p.location, `${used}/${p.size} in gebruik`)}</div>
          </div>
          <${IconButton} icon="i_edit" label="Patchlat wijzigen" onClick=${() => onEdit(p)} />
        </div>
        ${idx.length === 0 ? html`<div class="small faint panel-none">${only ? 'Nog geen poorten in gebruik.' : 'Niets gevonden.'}</div>`
          : html`<div class="port-list" role="list">${idx.map((i) => {
            const x = p.ports[i];
            const filled = x.desc || x.device;
            return html`<button type="button" key=${i} role="listitem" class=${'port-row' + (filled ? '' : ' empty')} onClick=${() => onPort(p.id, i)}>
              <span class="port-n">${i + 1}</span>
              <span class="port-desc">${x.desc || (x.device ? '' : '—')}</span>
              <span class="port-dev">${x.device}</span>
            </button>`;
          })}</div>`}
      </div>`;
    })}`;
}

// ---- tabblad Overzicht

function InfoRow({ label, children }) {
  return html`<div class="info-row"><span class="info-label">${label}</span><span class="info-value">${children}</span></div>`;
}

function Overview({ c, rows, onTab, onEdit }) {
  const n = (k) => rows.filter((r) => r.kind === k).length;
  const panels = rows.filter((r) => r.kind === 'panel');
  const ports = panels.reduce((s, p) => s + p.size, 0);
  const used = panels.reduce((s, p) => s + p.ports.filter((x) => x.desc || x.device).length, 0);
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
    ${c.note && html`<${Card} cls="info-card"><div class="section">Opmerkingen</div><div class="sub pre">${c.note}</div><//>`}`;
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

// ---- Projecten: gegevens van een integratie per klant (sinds 1.28)
// Een project = één klant met algemene gegevens (Overzicht) en regels in vier tabbladen: netwerk (VLAN's),
// toestellen, patchlijst (patchlatten met hun poorten) en draadloze frequenties. Zelfde indeling als het
// Excel-sjabloon dat Sven gebruikte. Dit bestand kent enkel de vorm van de gegevens (geen schermen, geen opslag).
// In de code heet een project 'client' en een regel 'row' ('projects' zijn de lijsten van het onderdeel Taken).

// Zelfde als in store.js (hier apart, want store.js gebruikt dit bestand).
const collator = new Intl.Collator('nl-BE', { sensitivity: 'base', numeric: true });
const fold = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Soort klant; bepaalt welke systemen je bij een toestel kan kiezen. */
export const MARKETS = [{ key: 'B2B', label: 'Zakelijk' }, { key: 'B2C', label: 'Particulier' }];

/** Systemen (categorieën) van een toestel, per soort klant. */
export const SYSTEMS = {
  B2B: ['Aansturing', 'Audio distributie', 'Media over IP', 'Monitors', 'Digital signage', 'Videoconferentie', 'Presentatie', 'Netwerk'],
  B2C: ['Aansturing', 'Multiroom audio', 'Versterkers', 'Media over IP', "Tv's", 'Netwerk', 'Cinema'],
};
export const systemsFor = (market) => (SYSTEMS[market] ?? [...new Set([...SYSTEMS.B2B, ...SYSTEMS.B2C])]);

/** Opvolging van een toestel (kolom "issue?" in het sjabloon), met "Open" voor een issue dat nog niet opgelost is. */
export const ISSUES = [{ key: 'open', label: 'Open', tone: 'red' }, { key: 'replaced', label: 'Vervangen', tone: 'blue' },
  { key: 'fixed', label: 'Hersteld', tone: 'green' }];
export const issueOf = (key) => ISSUES.find((x) => x.key === key);

/** Gangbare aantallen poorten van een patchlat. */
export const PANEL_SIZES = [12, 16, 24, 48];
export const MAX_PORTS = 96;

// ---- velden

// Elke soort regel met zijn velden, in groepen zoals in het sjabloon. Formulier, kaart, zoeken en Excel lezen
// allemaal deze lijst, zodat een veld nooit op de ene plaats wel en op de andere niet meegaat.
// unique = mag per klant maar één keer voorkomen (bewaren lukt niet); warn = dubbel mag, maar je krijgt een melding.
// scan = knop om een streepjescode of QR-code te scannen. suggest = eerder gebruikte waarden als keuze.
export const KINDS = {
  device: {
    label: 'Toestel', many: 'Toestellen', one: 'toestel', some: 'toestellen', icon: 'devices',
    groups: [
      { title: 'Locatie', fields: [
        { key: 'floor', label: 'Verdieping', hint: 'bv. Gelijkvloers', suggest: true },
        { key: 'room', label: 'Fysieke locatie', hint: 'bv. Vergaderzaal 1', suggest: true },
        { key: 'zone', label: 'Zone / toestel', hint: 'bv. Scherm links', wide: true },
      ] },
      { title: 'Hardware', fields: [
        { key: 'brand', label: 'Merk', hint: 'bv. Samsung', suggest: 'brands' },
        { key: 'model', label: 'Model', hint: 'bv. QM55C', suggest: true },
        { key: 'serial', label: 'Serienummer', mono: true, unique: true, scan: true, wide: true },
      ] },
      { title: 'Netwerk', fields: [
        { key: 'ip', label: 'IP-adres', hint: 'bv. 192.168.1.20', mono: true, warn: true },
        { key: 'patch', label: 'Patchpunt', hint: 'bv. A12', mono: true, unique: true },
        { key: 'mac', label: 'MAC-adres', mono: true, warn: true, scan: true, wide: true },
        { key: 'switch', label: 'Switch', suggest: true },
        { key: 'port', label: 'Poort', hint: 'bv. 12', mono: true },
        { key: 'switchLoc', label: 'Switchlocatie', hint: 'bv. Rack serverlokaal', suggest: true, wide: true },
      ] },
      { title: 'Opvolging', fields: [
        { key: 'phase', label: 'Projectfase', suggest: true },
        { key: 'note', label: 'Opmerkingen', multiline: true, wide: true },
      ] },
    ],
    // Niet als tekstveld: system (keuze), issue (keuze), notOurs (aan/uit).
    extra: ['system', 'issue', 'notOurs'],
  },
  vlan: {
    label: 'VLAN', many: "VLAN's", one: 'VLAN', some: "VLAN's", icon: 'network',
    groups: [{ title: 'VLAN', fields: [
      { key: 'name', label: 'Doel', hint: 'bv. Audio', suggest: true },
      { key: 'vlanId', label: 'VLAN ID', hint: 'bv. 20', mono: true, warn: true, inputmode: 'numeric' },
      { key: 'ipRange', label: 'IP-range', hint: 'bv. 192.168.20.0/24', mono: true, wide: true },
      { key: 'subnet', label: 'Subnet', hint: 'bv. 255.255.255.0', mono: true },
      { key: 'gateway', label: 'Gateway', hint: 'bv. 192.168.20.1', mono: true },
      { key: 'dhcp', label: 'DHCP-range', hint: 'bv. .100 – .200', mono: true, wide: true },
      { key: 'ssid', label: 'SSID', wide: true },
      { key: 'note', label: 'Opmerkingen', multiline: true, wide: true },
    ] }],
    extra: [],
  },
  freq: {
    label: 'Frequentie', many: 'Frequenties', one: 'frequentie', some: 'frequenties', icon: 'wifi_tethering',
    groups: [{ title: 'Frequentie', fields: [
      { key: 'room', label: 'Ruimte', hint: 'bv. Aula', suggest: true, wide: true },
      { key: 'brand', label: 'Merk', hint: 'bv. Shure', suggest: 'brands' },
      { key: 'model', label: 'Model', hint: 'bv. ULXD4', suggest: true },
      { key: 'freq', label: 'Frequentie (MHz)', hint: 'bv. 518,250', mono: true, warn: true, inputmode: 'decimal' },
      { key: 'group', label: 'Groep' },
      { key: 'channel', label: 'Kanaal' },
      { key: 'note', label: 'Opmerkingen', multiline: true, wide: true },
    ] }],
    extra: [],
  },
  panel: {
    label: 'Patchlat', many: 'Patchlijst', one: 'patchlat', some: 'patchlatten', icon: 'settings_ethernet',
    groups: [{ title: 'Patchlat', fields: [
      { key: 'name', label: 'Naam', hint: 'bv. Patchlat A', unique: true },
      { key: 'location', label: 'Locatie', hint: 'bv. Rack serverlokaal', suggest: true },
    ] }],
    extra: ['size', 'ports'],
  },
};
export const KIND_KEYS = Object.keys(KINDS);
export const fieldsOf = (kind) => KINDS[kind].groups.flatMap((g) => g.fields);

/** Velden van de klant zelf (tabblad Overzicht), in groepen. */
export const CLIENT_GROUPS = [
  { title: 'Klant', fields: [
    { key: 'name', label: 'Klantnaam', wide: true },
    { key: 'contact', label: 'Contactpersoon' },
    { key: 'phone', label: 'Telefoon', type: 'tel' },
    { key: 'email', label: 'E-mail', type: 'email', wide: true },
  ] },
  { title: 'Adres', fields: [
    { key: 'street', label: 'Straat en nr', wide: true },
    { key: 'city', label: 'Postcode en gemeente', wide: true },
  ] },
  { title: 'Partners', fields: [
    { key: 'netPartner', label: 'Netwerkpartner', suggest: 'partners' },
    { key: 'netContact', label: 'Contactpersoon' },
    { key: 'signPartner', label: 'Signagepartner', suggest: 'partners' },
    { key: 'signContact', label: 'Contactpersoon' },
  ] },
  { title: 'Internet', fields: [
    { key: 'isp', label: 'Provider', suggest: 'isp' },
    { key: 'wanIp', label: 'Publiek IP', mono: true },
  ] },
];
const CLIENT_TEXT = [...CLIENT_GROUPS.flatMap((g) => g.fields.map((f) => f.key)), 'note'];

// ---- vorm van de gegevens

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const time = (t, fallback) => (Number.isFinite(+t) && +t > 0 ? +t : fallback);
const str = (v) => (v == null ? '' : String(v));

export function normClient(x) {
  const now = Date.now();
  const createdAt = time(x.createdAt, now);
  const c = { id: String(x.id) };
  for (const k of CLIENT_TEXT) c[k] = str(x[k]);
  c.market = MARKETS.some((m) => m.key === x.market) ? x.market : '';
  c.installDate = DATE_RE.test(x.installDate ?? '') ? x.installDate : '';
  c.done = !!x.done;
  c.createdAt = createdAt;
  c.updatedAt = time(x.updatedAt, createdAt);
  if (x.deletedAt) c.deletedAt = +x.deletedAt;
  return c;
}

const portCount = (n) => Math.min(MAX_PORTS, Math.max(1, Math.round(+n) || 24));

export function normRow(x) {
  const now = Date.now();
  const kind = KINDS[x.kind] ? x.kind : 'device';
  const createdAt = time(x.createdAt, now);
  const r = { id: String(x.id), clientId: String(x.clientId), kind };
  for (const f of fieldsOf(kind)) r[f.key] = str(x[f.key]);
  if (kind === 'device') {
    r.system = str(x.system);
    r.issue = ISSUES.some((i) => i.key === x.issue) ? x.issue : '';
    r.notOurs = !!x.notOurs;
  }
  if (kind === 'panel') {
    r.size = portCount(x.size);
    const ports = Array.isArray(x.ports) ? x.ports : [];
    r.ports = Array.from({ length: r.size }, (_, i) => ({ desc: str(ports[i]?.desc), device: str(ports[i]?.device) }));
  }
  r.createdAt = createdAt;
  r.updatedAt = time(x.updatedAt, createdAt);
  if (x.deletedAt) r.deletedAt = +x.deletedAt;
  return r;
}

// ---- hulpjes

export const liveClients = (d) => d.clients.filter((c) => !c.deletedAt);
/** Regels van een klant (niet verwijderd); met [kind] enkel die soort. */
export const rowsOf = (d, clientId, kind) => d.clientRows.filter((r) => r.clientId === clientId && !r.deletedAt && (!kind || r.kind === kind));

/** Vergelijkingsvorm voor unieke velden: hoofdletters en spaties maken niet uit ("ab 12" = "AB12"). */
export const uniqKey = (v) => str(v).replace(/\s+/g, '').toUpperCase();
/** MAC-adres zonder scheidingstekens, om dubbels te vinden (aa:bb… = AA-BB… = AABB…). */
const macKey = (v) => str(v).replace(/[^0-9a-f]/gi, '').toUpperCase();
const keyOf = (field, v) => (field === 'mac' ? macKey(v) : field === 'freq' ? freqKey(v) : uniqKey(v));
/** Frequentie als getal in kHz ("518,250" = "518.25" = 518250). */
function freqKey(v) {
  const n = parseFloat(str(v).replace(',', '.'));
  return Number.isFinite(n) ? String(Math.round(n * 1000)) : uniqKey(v);
}

/** Leesbare naam van een regel, bv. "Samsung QM55C · Scherm links" of "VLAN 20 · Audio". */
export function rowName(r) {
  if (r.kind === 'vlan') return [r.vlanId && 'VLAN ' + r.vlanId, r.name].filter(Boolean).join(' · ') || 'VLAN';
  if (r.kind === 'panel') return r.name || 'Patchlat';
  const what = [r.brand, r.model].filter((t) => t.trim()).join(' ');
  if (r.kind === 'freq') return [what, r.room].filter(Boolean).join(' · ') || 'Frequentie';
  return [what, r.zone].filter(Boolean).join(' · ') || r.room || 'Toestel';
}

/**
 * Andere regel van dezelfde klant (en soort) met dezelfde waarde in [field], of null. [except] = id van de regel zelf.
 * Lege waarden tellen niet.
 */
export function findSame(rows, kind, field, value, except) {
  const k = keyOf(field, value);
  if (!k) return null;
  return rows.find((r) => r.kind === kind && r.id !== except && !r.deletedAt && keyOf(field, r[field]) === k) ?? null;
}

/** Ids van regels die een waarde delen met een andere regel, per veld: { serial: Set, patch: Set, … }. */
export function duplicates(rows, kind) {
  const out = {};
  for (const f of fieldsOf(kind).filter((x) => x.unique || x.warn)) {
    const seen = new Map();
    for (const r of rows) {
      if (r.kind !== kind) continue;
      const k = keyOf(f.key, r[f.key]);
      if (!k) continue;
      seen.set(k, [...(seen.get(k) ?? []), r.id]);
    }
    out[f.key] = new Set([...seen.values()].filter((ids) => ids.length > 1).flat());
  }
  return out;
}

/** MAC-adres netjes schrijven (AA:BB:CC:DD:EE:FF) als het er een is; anders zoals getypt. */
export function tidyMac(v) {
  const hex = macKey(v);
  return hex.length === 12 && /^[0-9A-F]+$/.test(hex) && /^[0-9a-f:.\-\s]+$/i.test(v.trim()) ? hex.match(/../g).join(':') : v.trim();
}

/** Frequentie netjes in MHz met drie cijfers na de komma ("518.25" → "518,250"); geen getal = zoals getypt. */
export function tidyFreq(v) {
  const t = str(v).trim().replace(/\s*mhz$/i, '');
  if (!/^\d{1,5}([.,]\d{1,4})?$/.test(t)) return str(v).trim();
  return parseFloat(t.replace(',', '.')).toLocaleString('nl-BE', { minimumFractionDigits: 3, maximumFractionDigits: 4, useGrouping: false });
}

/** IPv4 als getal om op te sorteren (geen of ongeldig IP = achteraan). */
export function ipNum(v) {
  const m = /^\s*(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\s*$/.exec(v ?? '');
  if (!m) return Infinity;
  return m.slice(1).reduce((n, p) => n * 256 + Math.min(255, +p), 0);
}
const numOr = (v) => { const n = parseFloat(str(v).replace(',', '.')); return Number.isFinite(n) ? n : Infinity; };

/** Sorteringen per soort regel. */
export const SORTS = {
  device: [
    { key: 'place', label: 'Locatie', cmp: (a, b) => collator.compare(a.floor, b.floor) || collator.compare(a.room, b.room) || collator.compare(a.zone, b.zone) || collator.compare(rowName(a), rowName(b)) },
    { key: 'ip', label: 'IP-adres', cmp: (a, b) => ipNum(a.ip) - ipNum(b.ip) || collator.compare(rowName(a), rowName(b)) },
    { key: 'brand', label: 'Merk', cmp: (a, b) => collator.compare(rowName(a), rowName(b)) },
    { key: 'patch', label: 'Patchpunt', cmp: (a, b) => (!a.patch - !b.patch) || collator.compare(a.patch, b.patch) },
    { key: 'recent', label: 'Laatst gewijzigd', cmp: (a, b) => b.updatedAt - a.updatedAt },
  ],
  vlan: [{ key: 'id', label: 'VLAN ID', cmp: (a, b) => numOr(a.vlanId) - numOr(b.vlanId) || collator.compare(a.name, b.name) }],
  freq: [{ key: 'freq', label: 'Frequentie', cmp: (a, b) => numOr(a.freq) - numOr(b.freq) || collator.compare(a.room, b.room) }],
  panel: [{ key: 'name', label: 'Naam', cmp: (a, b) => collator.compare(a.name, b.name) || a.createdAt - b.createdAt }],
};

// ---- zoeken

export const words = (q) => fold(q.trim()).split(/\s+/).filter(Boolean);

/** Alle tekst van een regel (ook de labels van keuzes), om in te zoeken. */
export function rowText(r) {
  const parts = fieldsOf(r.kind).map((f) => r[f.key]);
  if (r.kind === 'device') parts.push(r.system, issueOf(r.issue)?.label ?? '', r.mac.replace(/[^0-9a-f]/gi, ''));
  if (r.kind === 'panel') for (const p of r.ports) parts.push(p.desc, p.device);
  return parts.join(' ');
}
export const clientText = (c) => CLIENT_TEXT.map((k) => c[k]).join(' ');
export const hit = (ws, text) => { const hay = fold(text); return ws.every((w) => hay.includes(w)); };

/** Welk veld van [r] de zoekterm bevat, als "Serienummer: ABC123" (om te tonen bij een zoekresultaat). */
export function hitLabel(ws, r) {
  const has = (v) => { const f = fold(str(v)); return ws.some((w) => f.includes(w)); };
  for (const f of fieldsOf(r.kind)) if (has(r[f.key]) || (f.key === 'mac' && has(macKey(r.mac)))) return `${f.label}: ${r[f.key]}`;
  if (r.kind === 'panel') {
    const i = r.ports.findIndex((p) => has(p.desc) || has(p.device));
    if (i >= 0) return `${r.name || 'Patchlat'} ${i + 1}: ${[r.ports[i].desc, r.ports[i].device].filter(Boolean).join(' · ')}`;
  }
  return rowName(r);
}

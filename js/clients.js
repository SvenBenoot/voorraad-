// ---- Projecten: gegevens van een integratie per klant (sinds 1.28)
// Een project = één klant met algemene gegevens (Overzicht) en regels in vier tabbladen: netwerk (VLAN's),
// toestellen, patchlijst (patchlatten met hun poorten) en draadloze frequenties. Zelfde indeling als het
// Excel-sjabloon dat Sven gebruikte. Dit bestand kent enkel de vorm van de gegevens (geen schermen, geen opslag).
// In de code heet een project 'client' en een regel 'row' ('projects' zijn de lijsten van het onderdeel Taken).

// Zelfde als in store.js (hier apart, want store.js gebruikt dit bestand).
import { normItems, rackHeight, rangeLabel, placements } from './racks.js';

const collator = new Intl.Collator('nl-BE', { sensitivity: 'base', numeric: true });
const fold = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Soort klant; bepaalt welke systemen je bij een toestel kan kiezen. */
export const MARKETS = [{ key: 'B2B', label: 'Zakelijk' }, { key: 'B2C', label: 'Particulier' }];

/** Systemen (categorieën) van een toestel, per soort klant. */
export const SYSTEMS = {
  B2B: ['Control', 'Audio', 'AV over IP', 'Displays', 'Digital signage', 'Video conferencing', 'Presentation', 'Network', 'Switch'],
  B2C: ['Control', 'Multiroom audio', 'Amplifiers', 'AV over IP', 'TVs', 'Network', 'Switch', 'Home cinema'],
};
// Tot 1.42 stonden de systemen in het Nederlands; bestaande toestellen krijgen de Engelse naam (zelfde betekenis).
const SYSTEM_OLD = {
  Aansturing: 'Control', 'Audio distributie': 'Audio', 'Media over IP': 'AV over IP', Monitors: 'Displays', Videoconferentie: 'Video conferencing',
  Presentatie: 'Presentation', Netwerk: 'Network', Versterkers: 'Amplifiers', "Tv's": 'TVs', Cinema: 'Home cinema',
};
/** Naam van een systeem zoals nu gebruikt (oude Nederlandse namen worden de Engelse). */
export const systemName = (v) => { const t = v == null ? '' : String(v); return SYSTEM_OLD[t] ?? t; };
export const systemsFor = (market) => (SYSTEMS[market] ?? [...new Set([...SYSTEMS.B2B, ...SYSTEMS.B2C])]);

/** Opvolging van een toestel (kolom "issue?" in het sjabloon), met "Open" voor een issue dat nog niet opgelost is. */
export const ISSUES = [{ key: 'open', label: 'Open', tone: 'red' }, { key: 'replaced', label: 'Vervangen', tone: 'blue' },
  { key: 'fixed', label: 'Hersteld', tone: 'green' }];
export const issueOf = (key) => ISSUES.find((x) => x.key === key);

/** Gangbare aantallen poorten van een patchlat. */
export const PANEL_SIZES = [12, 16, 24, 48];
export const MAX_PORTS = 96;
/** Hoogste poortnummer van een switch (en het grootste aantal poorten). */
export const MAX_SWITCH_PORTS = 50;

// ---- velden

// Elke soort regel met zijn velden, in groepen zoals in het sjabloon. Formulier, kaart, zoeken en Excel lezen
// allemaal deze lijst, zodat een veld nooit op de ene plaats wel en op de andere niet meegaat.
// unique = mag per klant maar één keer voorkomen (bewaren lukt niet); warn = dubbel mag, maar je krijgt een melding.
// scan = knop om een streepjescode of QR-code te scannen. suggest = eerder gebruikte waarden als keuze.
// fmt = vaste vorm: tijdens het typen bijgewerkt en gecontroleerd (zie FORMATS): ip, cidr, mac, patch, prefix.
export const KINDS = {
  device: {
    label: 'Toestel', many: 'Toestellen', one: 'toestel', some: 'toestellen', icon: 'devices',
    // Indeling sinds 1.38: eerst wat het is, dan waar, dan de rest. Switch, poort en switchlocatie (link) hebben in het
    // formulier een eigen blok: je kiest een switch uit de toestellen (switchId) en een poort; de tekst volgt vanzelf.
    groups: [
      { title: 'Toestel', fields: [
        { key: 'zone', label: 'Naam', hint: 'bv. Scherm links', wide: true, suggest: true },
      ] },
      { title: 'Locatie', fields: [
        { key: 'floor', label: 'Verdieping', hint: 'bv. Gelijkvloers', suggest: true },
        { key: 'room', label: 'Ruimte', hint: 'bv. Vergaderzaal 1', suggest: true },
      ] },
      { title: 'Hardware', fields: [
        { key: 'brand', label: 'Merk', hint: 'bv. Samsung', suggest: 'brands' },
        { key: 'model', label: 'Model', hint: 'bv. QM55C', suggest: true },
        { key: 'serial', label: 'Serienummer', mono: true, unique: true, scan: true, wide: true },
      ] },
      { title: 'Netwerk', fields: [
        { key: 'ip', label: 'IP-adres', hint: 'bv. 192.168.1.20', mono: true, warn: true, fmt: 'ip', wide: true },
        { key: 'mac', label: 'MAC-adres', hint: 'AA:BB:CC:DD:EE:FF', mono: true, warn: true, scan: true, wide: true, fmt: 'mac' },
      ] },
      { title: 'Aansluiting', fields: [
        { key: 'patch', label: 'Patchpunt', hint: 'bv. A12', mono: true, unique: true, fmt: 'patch', wide: true },
        { key: 'switch', label: 'Switch', link: true },
        { key: 'port', label: 'Poort', hint: 'bv. 12', mono: true, fmt: 'port', link: true },
        { key: 'switchLoc', label: 'Switchlocatie', link: true },
      ] },
      { title: 'Opvolging', fields: [
        { key: 'phase', label: 'Projectfase', suggest: true },
        { key: 'note', label: 'Opmerkingen', multiline: true, wide: true },
      ] },
    ],
    // Niet als tekstveld: system (keuze), issue (keuze), notOurs (aan/uit), swPorts (poorten van een switch),
    // switchId (de switch waarop het toestel zit).
    extra: ['system', 'issue', 'notOurs', 'swPorts', 'switchId'],
  },
  vlan: {
    label: 'VLAN', many: "VLAN's", one: 'VLAN', some: "VLAN's", icon: 'network',
    groups: [{ title: 'VLAN', fields: [
      { key: 'name', label: 'Doel', hint: 'bv. Audio', suggest: true },
      { key: 'vlanId', label: 'VLAN ID', hint: 'bv. 20', mono: true, warn: true, inputmode: 'numeric' },
      { key: 'ipRange', label: 'IP-range', hint: 'bv. 192.168.20.0/24', mono: true, wide: true, fmt: 'cidr' },
      { key: 'subnet', label: 'Subnet', hint: 'bv. 255.255.255.0', mono: true, fmt: 'ip' },
      { key: 'gateway', label: 'Gateway', hint: 'bv. 192.168.20.1', mono: true, fmt: 'ip' },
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
    label: 'Patch panel', many: 'Patch panels', one: 'patch panel', some: 'patch panels', icon: 'settings_ethernet',
    groups: [{ title: 'Patch panel', fields: [
      { key: 'prefix', label: 'Prefix', hint: 'bv. A', mono: true, unique: true, fmt: 'prefix' },
      { key: 'name', label: 'Naam', hint: 'bv. Rack 1', unique: true },
      { key: 'location', label: 'Locatie', hint: 'bv. Rack serverlokaal', suggest: true, wide: true },
    ] }],
    extra: ['size', 'ports'],
  },
  // Logins (sinds 1.30): enkel naam en adres staan leesbaar; gebruiker, wachtwoord en opmerking zitten versleuteld
  // in secret (zie vault.js). Nooit in de Excel.
  login: {
    label: 'Login', many: 'Logins', one: 'login', some: 'logins', icon: 'key',
    groups: [{ title: 'Login', fields: [
      { key: 'name', label: 'Toestel of dienst', hint: 'bv. Crestron processor', suggest: 'devices', wide: true },
      { key: 'url', label: 'Adres', hint: 'bv. 192.168.1.20', mono: true, wide: true },
    ] }],
    extra: ['secret'],
  },
  // Racks (sinds 1.35): hoogte in U, nummering en de elementen die erin zitten (toestellen, patchlatten, planken…).
  // Vorm en plaatsing van de elementen: racks.js.
  rack: {
    label: 'Rack', many: 'Racks', one: 'rack', some: 'racks', icon: 'rack',
    groups: [{ title: 'Rack', fields: [
      { key: 'name', label: 'Naam', hint: 'bv. Rack 1', unique: true },
      { key: 'location', label: 'Locatie', hint: 'bv. Serverlokaal', suggest: true },
      { key: 'model', label: 'Type', hint: 'bv. 19" 600 × 800 mm', suggest: true, wide: true },
      { key: 'note', label: 'Opmerkingen', multiline: true, wide: true },
    ] }],
    extra: ['height', 'topDown', 'items'],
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
    { key: 'wanIp', label: 'Publiek IP', mono: true, fmt: 'ip' },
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
    r.system = systemName(x.system);
    r.issue = ISSUES.some((i) => i.key === x.issue) ? x.issue : '';
    r.notOurs = !!x.notOurs;
    // Aantal poorten van een switch (sinds 1.37); 0 = niet ingevuld.
    const sp = Math.round(+x.swPorts);
    r.swPorts = sp >= 1 && sp <= MAX_SWITCH_PORTS ? sp : 0;
    // De switch waarop dit toestel zit (sinds 1.38; vroeger enkel de naam in het veld switch).
    r.switchId = str(x.switchId);
    if (r.switchId === r.id) r.switchId = '';
  }
  if (kind === 'login') r.secret = str(x.secret);
  if (kind === 'rack') {
    r.height = rackHeight(x.height);
    r.topDown = !!x.topDown;
    r.items = normItems(x.items, r.height);
  }
  if (kind === 'panel') {
    // Prefix: de letter(s) voor elk poortnummer (A → A1, A2…). Patchlatten van vóór 1.29 hadden er geen: dan uit de naam
    // als die enkel een letter is ("A" of "Patchlat A").
    r.prefix = tidyPrefix(x.prefix) || (/^(?:patch\s*lat|patch\s*panel|patchpaneel|lat)?\s*([a-z]{1,3})$/i.exec(r.name.trim())?.[1] ?? '').toUpperCase();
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
const keyOf = (field, v) => (field === 'mac' ? macKey(v) : field === 'freq' ? freqKey(v) : field === 'patch' ? patchKey(v) : uniqKey(v));
/** Frequentie als getal in kHz ("518,250" = "518.25" = 518250). */
function freqKey(v) {
  const n = parseFloat(str(v).replace(',', '.'));
  return Number.isFinite(n) ? String(Math.round(n * 1000)) : uniqKey(v);
}

/** Leesbare naam van een regel, bv. "Samsung QM55C · Scherm links" of "VLAN 20 · Audio". */
export function rowName(r) {
  if (r.kind === 'vlan') return [r.vlanId && 'VLAN ' + r.vlanId, r.name].filter(Boolean).join(' · ') || 'VLAN';
  if (r.kind === 'panel') return panelName(r);
  if (r.kind === 'login') return r.name || 'Login';
  if (r.kind === 'rack') return r.name || 'Rack';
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

// ---- switch en poort (sinds 1.38)

/** Naam van een switch zoals ze bij de toestellen erop staat: de naam/zone, anders merk en model. */
export const switchName = (sw) => sw.zone.trim() || [sw.brand, sw.model].filter((t) => t.trim()).join(' ') || 'Switch';
/** Poortnummer als getal (0 als er geen geldig nummer staat). */
export const portNum = (v) => { const n = parseInt(str(v).replace(/\D/g, ''), 10); return Number.isFinite(n) ? n : 0; };

/**
 * De switch waarop toestel [r] zit, als toestel van dezelfde klant: via switchId, of (oude gegevens) via de naam in het
 * veld switch als die bij precies één toestel past. Anders null (dan staat er enkel een naam).
 */
export function switchOf(rows, r) {
  if (r.kind !== 'device') return null;
  if (r.switchId) {
    const s = rows.find((x) => x.id === r.switchId && x.kind === 'device' && !x.deletedAt);
    if (s) return s;
  }
  const k = uniqKey(r.switch);
  if (!k) return null;
  const hits = rows.filter((x) => x.kind === 'device' && x.id !== r.id && !x.deletedAt
    && (uniqKey(x.zone) === k || uniqKey(switchName(x)) === k || uniqKey(rowName(x)) === k));
  return hits.length === 1 ? hits[0] : null;
}

/** Waar een switch staat: rack en U als ze in een rack zit, anders verdieping en ruimte. */
export function switchLocOf(rows, sw) {
  const pl = placements(rows.filter((r) => r.kind === 'rack' && !r.deletedAt)).get(sw.id);
  if (pl) return [pl.rack.name || 'Rack', rangeLabel(pl.rack, pl.el)].join(' ');
  return [sw.floor, sw.room].filter((t) => t && t.trim()).join(' · ');
}

/** Sleutel van de switch van [r] om te vergelijken: id als ze bij de toestellen staat, anders de naam. */
const switchKey = (rows, r) => { const s = switchOf(rows, r); return s ? 'id:' + s.id : uniqKey(r.switch) ? 'n:' + uniqKey(r.switch) : ''; };

/** Toestellen per switch en poort: Map switchId → Map(poortnummer → toestel). Enkel switches die bij de toestellen staan. */
export function switchLinks(rows) {
  const out = new Map();
  for (const r of rows) {
    if (r.kind !== 'device' || r.deletedAt) continue;
    const n = portNum(r.port);
    const s = n && switchOf(rows, r);
    if (!s) continue;
    if (!out.has(s.id)) out.set(s.id, new Map());
    const m = out.get(s.id);
    if (!m.has(n)) m.set(n, r);
  }
  return out;
}

/** Ander toestel op dezelfde switch en poort (beide ingevuld), of null. */
export function sameSwitchPort(rows, r, except) {
  const sw = switchKey(rows, r);
  const n = portNum(r.port);
  if (!sw || !n) return null;
  return rows.find((x) => x.kind === 'device' && x.id !== except && !x.deletedAt && portNum(x.port) === n && switchKey(rows, x) === sw) ?? null;
}

/** Ids van regels die een waarde delen met een andere regel, per veld: { serial: Set, patch: Set, … }; bij toestellen ook swport. */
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
  if (kind === 'device') {
    const seen = new Map();
    for (const r of rows) {
      if (r.kind !== 'device' || r.deletedAt) continue;
      const sw = switchKey(rows, r);
      const n = portNum(r.port);
      if (!sw || !n) continue;
      const k = sw + '|' + n;
      seen.set(k, [...(seen.get(k) ?? []), r.id]);
    }
    out.swport = new Set([...seen.values()].filter((ids) => ids.length > 1).flat());
  }
  return out;
}

// ---- vaste vormen: IP-adres, IP-range, MAC-adres, patchpunt, prefix

/** Geldig IPv4-adres: vier getallen van 0 tot 255, gescheiden door punten. */
export function isIp(v) {
  const p = str(v).split('.');
  return p.length === 4 && p.every((x) => /^\d{1,3}$/.test(x) && +x <= 255);
}
/** IP-range als 192.168.20.0/24 (of enkel een IP-adres). */
export function isCidr(v) {
  const [ip, bits, ...rest] = str(v).split('/');
  return !rest.length && isIp(ip) && (bits === undefined || (/^\d{1,2}$/.test(bits) && +bits <= 32));
}
/** Valt [ip] in de range [cidr]? (zonder /… telt enkel hetzelfde adres) */
export function inRange(ip, cidr) {
  if (!isIp(ip) || !isCidr(cidr)) return false;
  const [net, bits = '32'] = cidr.split('/');
  const block = 2 ** (32 - +bits);
  return Math.floor(ipNum(ip) / block) === Math.floor(ipNum(net) / block);
}

/** Prefix van een patchlat: 1 tot 3 letters, in hoofdletters. */
export const tidyPrefix = (v) => str(v).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
/** Patchpunt ontleden: "A12", "a 12", "A-012" → { prefix: 'A', n: 12 }; anders null. */
export function parsePatch(v) {
  const m = /^([A-Z]{1,3})\s*[-.:]?\s*0*(\d{1,3})$/.exec(str(v).trim().toUpperCase());
  return m && +m[2] >= 1 ? { prefix: m[1], n: +m[2] } : null;
}
/** Vaste schrijfwijze van een patchpunt (A012 → A12); geen geldig patchpunt = zoals getypt, in hoofdletters. */
export function patchKey(v) {
  const p = parsePatch(v);
  return p ? p.prefix + p.n : uniqKey(v);
}
/** Label van poort [i] (vanaf 0) van patchlat [p]: "A12". */
export const portLabel = (p, i) => (p.prefix || '') + (i + 1);
/** Naam van een patch panel: "Patch panel A" of de eigen naam. */
export const panelName = (p) => p.name || (p.prefix ? 'Patch panel ' + p.prefix : 'Patch panel');

/**
 * Toestellen per patchpunt, voor de patchlatten: Map "A12" → toestel. Enkel geldige patchpunten; bij een dubbel
 * telt het eerste toestel.
 */
export function patchMap(rows) {
  const out = new Map();
  for (const r of rows) {
    if (r.kind !== 'device' || r.deletedAt || !r.patch) continue;
    const k = patchKey(r.patch);
    if (parsePatch(k) && !out.has(k)) out.set(k, r);
  }
  return out;
}
/** Is poort [i] van [p] in gebruik (omschrijving, vrije tekst of een gekoppeld toestel)? */
export const portUsed = (p, i, links) => !!(p.ports[i].desc || p.ports[i].device || (p.prefix && links.has(portLabel(p, i))));

/**
 * Invoer bijwerken tijdens het typen. clean: ruwe tekst → nette tekst. keep: tekens die tellen (om de cursor op
 * dezelfde plaats te houden). check: foutmelding voor een ingevulde waarde, of ''.
 */
export const FORMATS = {
  ip: {
    clean: (t) => t.replace(/,/g, '.').replace(/[^\d.]/g, '').replace(/\.{2,}/g, '.').slice(0, 15),
    keep: /[\d.,]/, inputmode: 'decimal',
    check: (v) => (isIp(v) ? '' : 'Geen geldig IP-adres (bv. 192.168.1.20).'),
  },
  cidr: {
    clean: (t) => {
      const [ip, ...bits] = t.replace(/,/g, '.').replace(/[^\d./]/g, '').replace(/\.{2,}/g, '.').split('/');
      return (bits.length ? ip + '/' + bits.join('').replace(/\D/g, '').slice(0, 2) : ip).slice(0, 18);
    },
    keep: /[\d.,/]/,
    check: (v) => (isCidr(v) ? '' : 'Geen geldige IP-range (bv. 192.168.20.0/24).'),
  },
  mac: {
    clean: (t) => (t.toUpperCase().replace(/[^0-9A-F]/g, '').slice(0, 12).match(/.{1,2}/g) ?? []).join(':'),
    keep: /[0-9a-f]/i,
    check: (v) => (macKey(v).length === 12 && /^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/.test(v) ? '' : 'Een MAC-adres heeft 12 tekens (AA:BB:CC:DD:EE:FF).'),
  },
  patch: {
    // Eerst de letter(s) van de patchlat, dan het nummer: "a12" → "A12".
    clean: (t) => { const m = /^([A-Z]{0,3})(\d{0,3})/.exec(t.toUpperCase().replace(/[^A-Z0-9]/g, '')); return m[1] + m[2]; },
    keep: /[a-z0-9]/i,
    check: () => '',
  },
  prefix: { clean: tidyPrefix, keep: /[a-z]/i, check: () => '' },
  // Poort van een switch: enkel cijfers, 1 tot 50.
  port: {
    clean: (t) => t.replace(/\D/g, '').replace(/^0+/, '').slice(0, 2), keep: /\d/, inputmode: 'numeric',
    check: (v) => (portNum(v) >= 1 && portNum(v) <= MAX_SWITCH_PORTS && /^\d+$/.test(v) ? '' : `Poort tussen 1 en ${MAX_SWITCH_PORTS}.`),
  },
};

/** MAC-adres uit een gescande code halen (ook als er andere tekst rond staat); null als er geen in zit. */
export function macFrom(code) {
  const t = str(code).toUpperCase();
  const m = /(?:^|[^0-9A-F])([0-9A-F]{2}(?:[:\-. ]?[0-9A-F]{2}){5})(?![0-9A-F])/.exec(t);
  if (m) return FORMATS.mac.clean(m[1]);
  return macKey(t).length === 12 && /^[0-9A-F:\-. ]+$/.test(t.trim()) ? FORMATS.mac.clean(t) : null;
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
  login: [{ key: 'name', label: 'Naam', cmp: (a, b) => collator.compare(a.name, b.name) || a.createdAt - b.createdAt }],
  rack: [{ key: 'name', label: 'Naam', cmp: (a, b) => collator.compare(a.name, b.name) || a.createdAt - b.createdAt }],
};

// ---- zoeken

export const words = (q) => fold(q.trim()).split(/\s+/).filter(Boolean);

/** Alle tekst van een regel (ook de labels van keuzes), om in te zoeken. */
export function rowText(r) {
  const parts = fieldsOf(r.kind).map((f) => r[f.key]);
  if (r.kind === 'device') parts.push(r.system, issueOf(r.issue)?.label ?? '', r.mac.replace(/[^0-9a-f]/gi, ''));
  if (r.kind === 'panel') r.ports.forEach((p, i) => parts.push(portLabel(r, i), p.desc, p.device));
  if (r.kind === 'rack') r.items.forEach((e) => parts.push(e.label));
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
    if (i >= 0) return `${portLabel(r, i)}: ${[r.ports[i].desc, r.ports[i].device].filter(Boolean).join(' · ')}`;
  }
  if (r.kind === 'rack') {
    const e = r.items.find((x) => has(x.label));
    if (e) return `${rowName(r)} ${rangeLabel(r, e)}: ${e.label}`;
  }
  return rowName(r);
}

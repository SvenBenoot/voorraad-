// ---- Racks: tekening van de voorkant van een element (sinds 1.36)
// Elk element in een rack krijgt een frontplaat die lijkt op het echte toestel: een switch met poorten, een versterker
// met vu-meters, een UPS met schermpje… Welke tekening, kiest de app zelf uit merk, model en omschrijving (zie
// autoLook), of je kiest ze zelf (veld look van het element). Een tekening is een SVG als tekst, op de echte grootte
// in pixels (zodat cirkels rond blijven), en wordt ook gebruikt voor de afbeelding en de PDF. Er staat geen tekst
// van de gebruiker in de SVG: de naam komt er in HTML (of op het canvas) bovenop, links op het naamplaatje.

/** Tekeningen per soort element. kind = voor welke soorten elementen je ze kunt kiezen. */
export const LOOKS = [
  { key: 'switch', label: 'Switch', kind: 'device' },
  { key: 'firewall', label: 'Router / firewall', kind: 'device' },
  { key: 'amp', label: 'Amplifier', kind: 'device' },
  { key: 'dsp', label: 'DSP', kind: 'device' },
  { key: 'mixer', label: 'Mixer', kind: 'device' },
  { key: 'wireless', label: 'Wireless receiver', kind: 'device' },
  { key: 'iface', label: 'Audio interface', kind: 'device' },
  { key: 'matrix', label: 'Matrix switcher', kind: 'device' },
  { key: 'avoip', label: 'Encoder / decoder', kind: 'device' },
  { key: 'control', label: 'Controller', kind: 'device' },
  { key: 'player', label: 'Media player', kind: 'device' },
  { key: 'tuner', label: 'Tuner / player', kind: 'device' },
  { key: 'server', label: 'Server', kind: 'device' },
  { key: 'nas', label: 'NAS / recorder', kind: 'device' },
  { key: 'ups', label: 'UPS', kind: 'device' },
  { key: 'conditioner', label: 'Power conditioner', kind: 'device' },
  { key: 'kvm', label: 'KVM console', kind: 'device' },
  { key: 'drawer', label: 'Drawer', kind: 'device' },
  { key: 'fan', label: 'Fan unit', kind: 'device' },
  { key: 'generic', label: 'Generic', kind: 'device' },
  { key: 'pdu_schuko', label: 'Schuko outlets', kind: 'power' },
  { key: 'pdu_c13', label: 'C13 outlets', kind: 'power' },
  { key: 'blank_solid', label: 'Solid', kind: 'blank' },
  { key: 'blank_vent', label: 'Vented', kind: 'blank' },
  { key: 'cable_brush', label: 'Brush panel', kind: 'cable' },
  { key: 'cable_duct', label: 'Cable duct', kind: 'cable' },
  { key: 'cable_rings', label: 'D-rings', kind: 'cable' },
];
const LOOK_KEYS = new Set(LOOKS.map((l) => l.key));
export const lookLabel = (k) => LOOKS.find((l) => l.key === k)?.label ?? '';

/** Welke tekeningen je kunt kiezen voor een soort element ('Ander' kan alles van een toestel). */
export function looksFor(type) {
  const kind = type === 'other' ? 'device' : type;
  return LOOKS.filter((l) => l.kind === kind);
}

// Herkenning uit merk, model, omschrijving en systeem. Volgorde telt: het eerste dat past, wint.
const RULES = [
  ['ups', /\bups\b|smart-?ups|back-?ups|\bapc\b|eaton|riello|noodstroom/],
  ['pdu_c13', /\bc13\b|\biec\b/],
  ['pdu_schuko', /\bpdu\b|stekkerdoos|stekkerblok|schuko|stopcontact/],
  ['conditioner', /furman|sequencer|conditioner|stroomverdel|netfilter|power ?distrib/],
  ['kvm', /\bkvm\b|console ?drawer|monitorlade/],
  ['drawer', /\blade\b|drawer|schuiflade/],
  ['fan', /ventilator|\bfans?\b|koeling|cooling/],
  ['firewall', /firewall|fortigate|fortinet|sophos|router|gateway|mikrotik|draytek|\budm\b|pfsense|watchguard|meraki mx|edgerouter/],
  ['matrix', /matrix|switcher|scaler|presentati|\batem\b|videohub|\bdxp\b|\bvs-\d|\bin\d{3,4}\b|\bvp-\d/],
  ['wireless', /shure|sennheiser|ulx|qlx|slx|axient|\bew[ -]?(d|dx|\d)|draadlo|wireless|microfoon|\bmic\b|in-?ear|\biem\b|beltpack|\bontvanger\b/],
  ['avoip', /encoder|decoder|extender|hdbaset|\bdtp|nvx|transmitter|\btx\b|\brx\b|\bdm-|hdmi|av-?over|sdvoe|\bndi\b|zender/],
  ['amp', /versterker|\bamp\b|amplifier|powersoft|quattrocanali|duecanali|ottocanali|lab\.? ?gruppen|crown|\bxli|eindtrap|\bcx\d|\bspa\d|\bgx\d|\bdca\b|\bpld\b|\bx4\b|\bt\d{4}\b/],
  ['dsp', /\bdsp\b|q-?sys|\bcore ?\d|tesira|biamp|symetrix|\bbss\b|\bblu-|xilica|audioprocessor|audio ?processor|driverack|\bdbx\b|\bmatrix ?mixer/],
  ['mixer', /mixer|mengpaneel|mengtafel|\bdm\d|\bqu-|\bsq-?\d|dlive|\bx32|\bm32|\bwing\b|\btf\d|\bcl\d|\bql\d|\bahm\b|allen ?(&|and) ?heath/],
  ['iface', /dante|\bavio\b|interface|stagebox|focusrite|\brme\b|i\/o|\bio ?box|\btio\b|\brio\d|\bmotu\b|\bxlr\b/],
  ['control', /crestron|\bcp[234]n?\b|\bmc4\b|\bamx\b|\bnx-\d|ipcp|\bipl\b|controller|aansturing|besturing|\bcontrol\b|processor/],
  ['server', /server|poweredge|proliant|thinksystem|\bnvr\b|opnamesysteem/],
  ['nas', /\bnas\b|synology|qnap|diskstation|rackstation|recorder|opslag/],
  ['player', /brightsign|player|speler|streamer|apple ?tv|bluesound|sonos|chromecast|signage|set-?top|\bxt\d{3,4}|\bhd\d{3,4}|codec|rally|\bpoly\b|room ?kit|webex|teams ?room|videoconf/],
  ['tuner', /tuner|\bcd\b|\bdab\b|radio|blu-?ray|\bdvd\b|denon|tascam|marantz|cassette/],
  ['switch', /switch|catalyst|\bc9[2-5]00|\bsg\d{3}|\bcbs\d{3}|\bm4[2-3]50|\bgs\d{3}|\busw|aruba|procurve|netgear|\bpoe\b|\bcisco\b|ubiquiti|unifi|\bus-\d|tp-?link|zyxel|d-?link|\bdgs-?\d|luminex|gigacore|juniper|\bex\d{4}|extreme ?networks|ruckus|\bicx\d|allied ?telesis|\bcrs\d{3}|meraki ms|edgecore/],
];
// Systeem van het toestel als niets anders past (alle systemen uit SYSTEMS in clients.js).
const BY_SYSTEM = [[/^switch/, 'switch'], [/netwerk|network/, 'firewall'], [/aansturing|bediening|control/, 'control'], [/over ip/, 'avoip'],
  [/presentati/, 'matrix'], [/signage|monitor|display|video|tv/, 'player'], [/versterker|amplifier|multiroom|cinema/, 'amp'], [/audio/, 'dsp']];

/** Tekening die de app kiest voor een element. [row] = het toestel (voor een toestel). */
export function autoLook(el, row) {
  if (el.type === 'panel') return 'panel';
  if (el.type === 'shelf') return 'shelf';
  const lab = (el.label ?? '').toLowerCase();
  if (el.type === 'blank') return /vent|perfor|lucht|gaatjes/.test(lab) ? 'blank_vent' : 'blank_solid';
  if (el.type === 'cable') return /goot|vinger|finger|duct/.test(lab) ? 'cable_duct' : /ring|beugel|lus|haak/.test(lab) ? 'cable_rings' : 'cable_brush';
  if (el.type === 'power') return /\bc13\b|\biec\b|\bc19\b/.test(lab) ? 'pdu_c13' : /furman|sequencer|conditioner|verdeler/.test(lab) ? 'conditioner' : 'pdu_schuko';
  // Een toestel met systeem Switch of met een aantal poorten is altijd een switch, wat de naam ook zegt.
  if (el.type === 'device' && row && (/^switch/i.test(row.system ?? '') || +row.swPorts > 0)) return 'switch';
  const text = (el.type === 'device' ? [row?.brand, row?.model, row?.zone, row?.system] : [el.label]).filter(Boolean).join(' ').toLowerCase();
  for (const [k, re] of RULES) if (re.test(text)) return k;
  for (const [re, k] of BY_SYSTEM) if (re.test((row?.system ?? '').toLowerCase())) return k;
  return 'generic';
}

/** Tekening van een toestel op een shelf: eigen keuze (it.look) als die bestaat, anders automatisch. */
export function itemLook(it) {
  if (it?.look && LOOK_KEYS.has(it.look) && looksFor('device').some((l) => l.key === it.look)) return it.look;
  return autoLook({ type: 'device' }, it?.row);
}

/** Tekening die echt gebruikt wordt: de eigen keuze als die bij de soort past, anders de automatische. */
export function lookOf(el, row) {
  if (el.look && LOOK_KEYS.has(el.look) && looksFor(el.type).some((l) => l.key === el.look)) return el.look;
  return autoLook(el, row);
}

// ---- kleuren

const PAL = {
  dark: { body: '#2b3036', hi: '#3c434a', lo: '#1b1f23', ear: '#24292e', light: true },
  black: { body: '#1d2024', hi: '#2e3237', lo: '#111316', ear: '#181b1e', light: true },
  slate: { body: '#36414b', hi: '#4a5661', lo: '#252d35', ear: '#2d363f', light: true },
  navy: { body: '#24324a', hi: '#34445e', lo: '#172133', ear: '#1d2a3f', light: true },
  silver: { body: '#c2c9d0', hi: '#dde2e6', lo: '#98a1a9', ear: '#b2bac2', light: false },
  white: { body: '#e4e8eb', hi: '#f6f7f8', lo: '#bcc3c9', ear: '#d3d9de', light: false },
};
const BASE_TONE = {
  switch: 'dark', firewall: 'black', amp: 'black', dsp: 'dark', mixer: 'dark', wireless: 'dark', iface: 'dark', matrix: 'black', avoip: 'black',
  control: 'black', player: 'black', tuner: 'dark', server: 'black', nas: 'black', ups: 'black', conditioner: 'black', kvm: 'black',
  drawer: 'black', fan: 'black', generic: 'dark', pdu_schuko: 'black', pdu_c13: 'black', blank_solid: 'black', blank_vent: 'black',
  cable_brush: 'black', cable_duct: 'black', cable_rings: 'black', panel: 'black', shelf: 'black',
};
// Sinds 1.43 geen kleur per merk meer: wit naast zwart in één rack gaf een onrustig beeld en slecht leesbare namen.
const BRAND_TONE = [];

function toneOf(look, el, row) {
  if (el.type === 'device' && row) {
    const b = `${row.brand ?? ''} ${row.model ?? ''}`.toLowerCase();
    for (const [re, t] of BRAND_TONE) if (re.test(b)) return t;
  }
  return BASE_TONE[look] ?? 'dark';
}

// ---- tekenhulp (paden in pixels, één pad per kleur houdt de SVG klein)

const n = (v) => Math.round(v * 10) / 10;
const R = (x, y, w, h) => (w > 0 && h > 0 ? `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z` : '');
function RR(x, y, w, h, r) {
  if (w <= 0 || h <= 0) return '';
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  if (r < 0.3) return R(x, y, w, h);
  return `M${n(x + r)} ${n(y)}h${n(w - 2 * r)}a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(r)}v${n(h - 2 * r)}a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(r)}`
    + `h${n(-(w - 2 * r))}a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(-r)}v${n(-(h - 2 * r))}a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(-r)}z`;
}
const C = (cx, cy, r) => (r > 0 ? `M${n(cx - r)} ${n(cy)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0z` : '');
const fill = (d, color, extra = '') => (d ? `<path d="${d}" fill="${color}"${extra}/>` : '');
const stroke = (d, color, w, extra = '') => (d ? `<path d="${d}" fill="none" stroke="${color}" stroke-width="${n(w)}"${extra}/>` : '');

/** Kleine pen: verzamelt vormen per kleur en geeft er één pad per kleur van. */
function pen() {
  const parts = new Map();
  const order = [];
  const add = (color, d) => { if (!d) return; if (!parts.has(color)) { parts.set(color, []); order.push(color); } parts.get(color).push(d); };
  return { add, out: () => order.map((c) => fill(parts.get(c).join(''), c)).join('') };
}

/** Vast patroon per element (zelfde lampjes bij elke tekening), uit een tekst. */
function rng(seed) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h += 0x6d2b79f5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const LED = { green: '#39e07a', amber: '#f4b23c', red: '#ff5a5a', blue: '#4aa8ff', off: '#2f3a33', white: '#e9f3ff', teal: '#5fd3c0' };
const HOLE = '#08090b';
const METAL = '#8f989f';

// ---- maten

/** Breedte van de oren (de stukken met de schroefgaten links en rechts). */
const earW = (uh) => Math.max(3, Math.min(13, uh * 0.3));

/**
 * Waar de naam komt: { lx, lw } in pixels vanaf links. lw = 0: geen naam (bv. een blindplaat zonder omschrijving).
 */
export function plateBox(look, w, hpx, hU, named = true) {
  const uh = hpx / hU;
  const ew = earW(uh);
  if (!named) return { lx: ew + 2, lw: 0 };
  const inner = w - 2 * ew - 4;
  let f = w >= 420 ? 0.32 : w >= 300 ? 0.42 : w >= 200 ? 0.5 : 0.62;
  if (look === 'panel') f = w >= 420 ? 0.24 : w >= 300 ? 0.3 : 0.36;
  if (look === 'shelf') f = w >= 300 ? 0.2 : 0.3;
  return { lx: ew + 2, lw: Math.max(0, Math.round(inner * f)) };
}

/**
 * Toestellen op een plank in pixels: [{ id, x, w, lx, lw }]. items = [{ id, x, w }] in twaalfden (zie shelfLayout).
 * lx/lw = waar de naam van het toestel komt.
 */
export function shelfBoxes(w, hpx, hU, items) {
  const uh = hpx / hU;
  const ew = earW(uh);
  const x0 = ew + 2;
  const inner = w - 2 * ew - 4;
  const gap = Math.max(1.5, Math.min(3, uh * 0.1));
  return (items ?? []).filter((it) => it.w > 0).map((it) => {
    const bx = x0 + (inner * it.x) / 12 + (it.x ? gap / 2 : 0);
    const bw = (inner * it.w) / 12 - (it.x ? gap / 2 : 0) - (it.x + it.w < 12 ? gap / 2 : 0);
    // Naam links op het toestel. Is het smal: naam bovenaan en de tekening eronder als het hoog genoeg is
    // (shelf van 2U), anders enkel de naam.
    const bh = hpx - Math.max(1.5, Math.min(uh * 0.14, 4)) - Math.max(1.5, uh * 0.1);
    if (bw < 78 && bw >= 26 && bh >= 40) return { id: it.id, x: bx, w: bw, lx: bx + 3, lw: Math.round(bw - 6), top: Math.min(18, Math.round(bh * 0.34)) };
    const lw = bw >= 78 ? Math.round(bw * 0.46) : bw >= 26 ? Math.round(bw - 6) : 0;
    return { id: it.id, x: bx, w: bw, lx: bx + 3, lw };
  });
}

/** Gangbare aantallen poorten van een switch. */
export const PORT_SIZES = [5, 8, 16, 24, 48];

/**
 * Aantal poorten van een switch: zelf ingevuld (swPorts), anders afgeleid uit het model (GS108 → 8, C9300-48P → 48,
 * USW-24-POE → 24, M4250-26G4F → 24…), anders 24.
 */
export function portsOf(row) {
  const own = +row?.swPorts;
  if (own >= 1) return own;
  return guessPorts(row) ?? 24;
}
export function guessPorts(row) {
  const m = `${row?.model ?? ''} ${row?.zone ?? ''}`.toLowerCase();
  const said = /(\d{1,2})\s*-?\s*(?:poort|port|p\b)/.exec(m);
  if (said) return nearest(+said[1]);
  // Netgear GS105/GS108/GS116/GS724/GS748: laatste twee cijfers.
  const ng = /\b(?:gs|gsm|jgs|xs|ms|fs)\d(\d{2})/.exec(m);
  if (ng) return nearest(+ng[1]);
  for (const n of m.match(/\d{1,2}(?!\d)/g) ?? []) if ([5, 8, 10, 16, 18, 24, 26, 28, 48, 52].includes(+n)) return nearest(+n);
  return null;
}
const nearest = (n) => (n <= 6 ? 5 : n <= 12 ? 8 : n <= 20 ? 16 : n <= 32 ? 24 : 48);

// ---- de tekening

const cache = new Map();

/**
 * Frontplaat als SVG-tekst. el = element, row = toestel of patchlat, w/hpx = grootte in pixels.
 * opt: { ports: [true/false…] (patchlat), count (toestellen op een plank), named (er komt een naam op) }.
 * Geeft { svg, light (lichte tekst nodig), look, plate: { lx, lw }, boxes } terug.
 */
export function rackArt(el, row, w, hpx, opt = {}) {
  w = Math.round(w); hpx = Math.round(hpx);
  const look = opt.look ?? lookOf(el, row);
  const tone = toneOf(look, el, row);
  const named = opt.named !== false;
  const portsKey = opt.ports ? opt.ports.map((p) => (p ? 1 : 0)).join('') : '';
  if (look === 'switch' && !opt.portCount) opt = { ...opt, portCount: el.type === 'device' && row ? portsOf(row) : 24 };
  const itemsKey = (opt.items ?? []).map((it) => [it.id, it.x, it.w, it.row?.brand, it.row?.model, it.row?.system, it.row?.zone, it.row?.swPorts, it.look].join(',')).join(';');
  const key = [look, tone, w, hpx, el.h, named, portsKey, opt.portCount ?? 0, itemsKey, el.id, opt.plateW ?? ''].join('|');
  const hit = cache.get(key);
  if (hit) return hit;
  const P = PAL[tone];
  const hU = el.h;
  const uh = hpx / hU;
  const plate = plateBox(look, w, hpx, hU, named && look !== 'shelf');
  // Korte naam (bv. enkel de letter van een patch panel): smaller naamplaatje, meer plaats voor de tekening.
  if (opt.plateW != null && plate.lw) plate.lw = Math.min(plate.lw, Math.round(opt.plateW));
  const itOf = new Map((opt.items ?? []).map((it) => [it.id, it]));
  // Zonder naam (bv. de grote tekening in het overzicht): het hele toestel tekenen, geen plaats voor de naam.
  const boxes = look === 'shelf' ? shelfBoxes(w, hpx, hU, opt.items).map((b) => {
    const it = itOf.get(b.id);
    return { ...b, lw: named ? b.lw : 0, top: named ? b.top : 0, light: PAL[toneOf(itemLook(it), { type: 'device' }, it?.row)].light };
  }) : [];
  let body = '';
  if (w >= 12 && hpx >= 5) {
    const ew = earW(uh);
    const padY = Math.max(1, Math.min(uh * 0.14, 5));
    const x0 = plate.lx + plate.lw + (plate.lw ? Math.max(4, uh * 0.25) : 2);
    const area = { x: x0, y: padY, w: w - ew - 3 - x0, h: hpx - 2 * padY };
    const c = { ...area, uh, hU, P, rnd: rng(el.id + look), opt, boxes, W: w, H: hpx, ew };
    body = frame(c, look) + (area.w > 6 && area.h > 2 ? (DRAW[look] ?? DRAW.generic)(c) : '');
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hpx}" viewBox="0 0 ${w} ${hpx}" aria-hidden="true">${body}</svg>`;
  const res = { svg, light: P.light, look, plate, boxes };
  if (cache.size > 600) cache.clear();
  cache.set(key, res);
  return res;
}

/** Plaat, randen en oren met gaten. */
function frame(c, look) {
  const { W, H, uh, hU, P, ew } = c;
  const p = pen();
  const shelf = look === 'shelf';
  p.add(shelf ? '#121518' : P.body, RR(0, 0, W, H, 2));
  if (!shelf) {
    p.add(P.hi, R(1, 0, W - 2, Math.max(0.8, Math.min(1.5, uh * 0.05))));
    p.add(P.lo, R(1, H - Math.max(0.8, Math.min(1.5, uh * 0.06)), W - 2, Math.max(0.8, Math.min(1.5, uh * 0.06))));
  }
  p.add(P.ear, R(0, 0, ew, H) + R(W - ew, 0, ew, H));
  p.add(P.lo, R(ew, 0, Math.max(0.6, ew * 0.08), H) + R(W - ew - Math.max(0.6, ew * 0.08), 0, Math.max(0.6, ew * 0.08), H));
  // Eén ovaal gat per U in elk oor.
  const hw = ew * 0.42;
  const hh = Math.max(1.2, uh * 0.2);
  for (let i = 0; i < hU; i++) {
    const cy = (i + 0.5) * uh;
    p.add(HOLE, RR((ew - hw) / 2, cy - hh / 2, hw, hh, hw / 2) + RR(W - ew + (ew - hw) / 2, cy - hh / 2, hw, hh, hw / 2));
  }
  return p.out();
}

/** Netwerkpoort (RJ45). [plug] = er zit een kabel in (kleur van de stekker). [down] = lipje onderaan. */
function rj45(p, x, y, w, h, { plug, down = true, bezel = '#59626b' } = {}) {
  p.add(bezel, R(x - 0.5, y - 0.5, w + 1, h + 1));
  p.add(HOLE, R(x, y, w, h));
  if (plug) {
    p.add(plug, R(x + w * 0.12, y + h * 0.1, w * 0.76, h * 0.8));
    p.add('rgba(255,255,255,.35)', R(x + w * 0.22, y + (down ? h * 0.18 : h * 0.62), w * 0.56, h * 0.2));
  } else {
    p.add('#1c2024', R(x + w * 0.14, y + (down ? h * 0.12 : h * 0.3), w * 0.72, h * 0.58));
    p.add(HOLE, R(x + w * 0.36, down ? y + h * 0.7 : y, w * 0.28, h * 0.3));
  }
}

/** Rij lampjes. */
function leds(p, x, y, count, size, gap, colorOf) {
  for (let i = 0; i < count; i++) p.add(colorOf(i), RR(x + i * (size + gap), y, size, size, size / 2));
}

/** Rooster van horizontale gleuven (koeling). */
function slots(p, x, y, w, h, uh, color = HOLE) {
  const sh = Math.max(0.8, uh * 0.06);
  const pitch = Math.max(2.2, uh * 0.15);
  const rows = Math.max(1, Math.floor((h + pitch - sh) / pitch));
  const segs = Math.max(1, Math.round(w / Math.max(40, uh * 3)));
  const sg = Math.max(2, uh * 0.15);
  const sw = (w - sg * (segs - 1)) / segs;
  const y0 = y + (h - (rows - 1) * pitch - sh) / 2;
  for (let r = 0; r < rows; r++) for (let s = 0; s < segs; s++) p.add(color, RR(x + s * (sw + sg), y0 + r * pitch, sw, sh, sh / 2));
}

/** Aan/uit-knop: ring met lampje. */
function powerBtn(p, cx, cy, r, led = LED.blue) {
  p.add('#59626b', C(cx, cy, r));
  p.add('#121417', C(cx, cy, r * 0.78));
  p.add(led, C(cx, cy, r * 0.22));
}

/** Klein schermpje met regels "tekst". */
function screen(p, x, y, w, h, bg, ink, lines = 2) {
  p.add('#0b0d0f', RR(x - 0.8, y - 0.8, w + 1.6, h + 1.6, 1.5));
  p.add(bg, RR(x, y, w, h, 1));
  const lh = Math.max(0.8, h * 0.13);
  for (let i = 0; i < lines; i++) {
    const ly = y + h * ((i + 1) / (lines + 1)) - lh / 2;
    p.add(ink, R(x + w * 0.1, ly, w * (i % 2 ? 0.45 : 0.7), lh));
  }
}

// Tekeningen per soort. c = { x, y, w, h (het vrije vlak rechts van de naam), uh, hU, P, rnd, opt, boxes, W, H, ew }.
const DRAW = {
  switch(c) {
    const p = pen();
    const { x, y, w, h, uh, rnd, opt } = c;
    const n = Math.max(1, Math.min(50, opt.ports?.length || opt.portCount || 24));
    // Poorten in gebruik (toestellen op deze switch): stekker erin en groen lampje; de andere leeg en uit.
    // Zonder gegevens: lampjes zoals bij een switch die draait.
    const known = Array.isArray(opt.ports);
    // Indeling: tot 12 poorten op één rij, meer op twee rijen; per groep van 6 (of 4 bij 8 en 16 poorten).
    const rows = n > 12 ? 2 : 1;
    const per = Math.ceil(n / rows);
    const group = per % 6 === 0 ? 6 : per % 4 === 0 ? 4 : per;
    const groups = Math.ceil(per / group);
    const sfp = n >= 24 ? 4 : n >= 16 ? 2 : 0;
    const rowGap = 0.32;
    // Poortgrootte: zo groot als past in de breedte en de hoogte.
    let ph = Math.min(uh * (rows === 1 ? 0.36 : 0.27), (h / (rows + (rows - 1) * rowGap)) * 0.92, 11);
    const unitW = (per * 1.2 + (per - 1) * 0.24 + (groups - 1) * 0.6) + (sfp ? (sfp / rows) * 1.62 + 0.9 : 0) + 1.4;
    ph = Math.max(1.6, Math.min(ph, w / (unitW * 1.0)));
    const pw = ph * 1.2;
    const gap = pw * 0.2;
    const groupGap = pw * 0.6;
    const blockH = rows * ph + (rows - 1) * ph * rowGap;
    const y0 = y + (h - blockH) / 2;
    const ls = Math.max(0.8, ph * 0.26);
    // Lampjes voor stroom en status links.
    p.add(LED.green, RR(x, y0, ls, ls, ls / 2));
    p.add(rnd() < 0.8 ? LED.green : LED.amber, RR(x, y0 + ls * 1.8, ls, ls, ls / 2));
    const xs = x + pw * 1.2;
    for (let r = 0; r < rows; r++) {
      const count = r === rows - 1 ? n - per * (rows - 1) : per;
      for (let i = 0; i < count; i++) {
        const px = xs + i * (pw + gap) + Math.floor(i / group) * (groupGap - gap);
        const py = y0 + r * ph * (1 + rowGap);
        // Nummering zoals op een echte switch: bij twee rijen oneven boven, even onder.
        const num = rows === 2 ? i * 2 + r + 1 : i + 1;
        const on = known && !!opt.ports[num - 1];
        rj45(p, px, py, pw, ph, { down: r === 0 || rows === 1, plug: on ? '#3aa6e0' : null });
        if (ph >= 4.5) {
          const v = rnd();
          const col = known ? (on ? LED.green : LED.off) : v < 0.55 ? LED.green : v < 0.63 ? LED.amber : LED.off;
          const lsz = ph * 0.2;
          p.add(col, R(px + pw * 0.06, r === 0 ? py - lsz - ph * rowGap * 0.12 : py + ph + ph * rowGap * 0.12, lsz, lsz * 0.8));
        }
      }
    }
    if (sfp) {
      const sfpW = pw * 1.35;
      const perRow = sfp / rows;
      const sx = x + w - perRow * (sfpW + gap) + gap;
      for (let r = 0; r < rows; r++) for (let i = 0; i < perRow; i++) {
        const px = sx + i * (sfpW + gap);
        const py = y0 + r * ph * (1 + rowGap);
        p.add('#7d868e', R(px, py, sfpW, ph));
        p.add(HOLE, R(px + sfpW * 0.12, py + ph * 0.22, sfpW * 0.76, ph * 0.56));
        if (rnd() < 0.5) p.add('#3b6fd9', R(px + sfpW * 0.2, py + ph * 0.3, sfpW * 0.6, ph * 0.4));
      }
    }
    return p.out();
  },

  firewall(c) {
    const p = pen();
    const { x, y, w, h, uh, rnd } = c;
    const ph = Math.max(2.4, Math.min(uh * 0.32, h * 0.6, 12));
    const pw = ph * 1.2;
    const gap = pw * 0.22;
    p.add('#d23b3b', R(x, y + h * 0.15, Math.max(1.5, uh * 0.08), h * 0.7));
    const lx = x + uh * 0.3;
    const ls = Math.max(1, ph * 0.26);
    for (let i = 0; i < 3; i++) p.add([LED.green, LED.green, LED.amber][i], RR(lx, y + h / 2 - ls * 2.5 + i * ls * 1.8, ls, ls, ls / 2));
    const count = Math.max(1, Math.min(8, Math.floor((w - uh * 1.2 - pw * 3) / (pw + gap))));
    const total = count * (pw + gap) + pw * 3;
    let px = x + w - total;
    const py = y + (h - ph) / 2;
    for (let i = 0; i < count; i++) { rj45(p, px, py, pw, ph, { plug: rnd() < 0.5 ? '#e0a030' : null }); px += pw + gap; }
    px += pw * 0.4;
    for (let i = 0; i < 2; i++) { p.add('#7d868e', R(px, py, pw * 1.2, ph)); p.add(HOLE, R(px + pw * 0.15, py + ph * 0.22, pw * 0.9, ph * 0.56)); px += pw * 1.3; }
    return p.out();
  },

  amp(c) {
    const p = pen();
    const { x, y, w, h, uh, hU, rnd } = c;
    const chans = w > uh * 7 ? 4 : 2;
    const vertical = h >= uh * 1.2;
    const seg = vertical ? Math.max(1.2, Math.min(h / 7, uh * 0.16)) : Math.max(1.2, Math.min(h / 3.2, uh * 0.17));
    const levels = Array.from({ length: chans }, () => 1 + Math.floor(rnd() * 4));
    let mx = x;
    const colors = ['#39e07a', '#39e07a', '#39e07a', '#f4b23c', '#ff5a5a'];
    for (let ch = 0; ch < chans; ch++) {
      for (let s = 0; s < 5; s++) {
        const on = s < levels[ch];
        const col = on ? colors[s] : '#262d29';
        if (vertical) p.add(col, R(mx, y + h / 2 + 2.5 * seg * 1.3 - (s + 1) * seg * 1.3, seg * 1.6, seg));
        else p.add(col, R(mx + s * seg * 1.35, y + h / 2 - (chans * seg * 1.5) / 2 + ch * seg * 1.5, seg, seg * 0.9));
      }
      if (vertical) mx += seg * 2.4;
    }
    const meterW = vertical ? chans * seg * 2.4 : 5 * seg * 1.35;
    const r = Math.min(h * 0.32, uh * 0.3);
    const vx = x + meterW + uh * 0.35;
    const vw = w - meterW - uh * 0.7 - 2 * r - uh * 0.3;
    if (vw > 8) slots(p, vx, y + h * 0.1, vw, h * 0.8, uh);
    powerBtn(p, x + w - r - 1, y + h / 2, r, LED.blue);
    if (hU >= 2 && vw > 8) p.add('rgba(255,255,255,.06)', R(vx, y + h * 0.05, vw, Math.max(0.8, uh * 0.03)));
    return p.out();
  },

  dsp(c) {
    const p = pen();
    const { x, y, w, h, uh, rnd } = c;
    const sh = Math.min(h * 0.7, uh * 0.62);
    const sw = Math.min(w * 0.38, sh * 2.6);
    screen(p, x, y + (h - sh) / 2, sw, sh, '#123a45', '#5fd3c0', 2);
    const ls = Math.max(1.2, Math.min(uh * 0.12, 4));
    const gx = x + sw + uh * 0.4;
    for (let r = 0; r < 2; r++) leds(p, gx, y + h / 2 - ls * 1.6 + r * ls * 2, 4, ls, ls * 0.9, () => (rnd() < 0.7 ? LED.teal : LED.off));
    const bx = gx + 4 * ls * 1.9 + uh * 0.3;
    const bw = Math.max(2, uh * 0.32);
    const bh = Math.max(1.5, uh * 0.2);
    for (let i = 0; i < 3 && bx + i * bw * 1.4 + bw < x + w - uh * 0.8; i++) p.add('#59626b', RR(bx + i * bw * 1.4, y + h / 2 - bh / 2, bw, bh, bh / 3));
    const ph = Math.max(2.4, Math.min(uh * 0.27, h * 0.5));
    if (w - (bx - x) > ph * 3) rj45(p, x + w - ph * 1.3, y + (h - ph) / 2, ph * 1.2, ph, { plug: '#3b8fd9' });
    return p.out();
  },

  mixer(c) {
    const p = pen();
    const { x, y, w, h, uh, hU, rnd } = c;
    const sh = Math.min(h * 0.82, uh * (hU > 1 ? 1.4 : 0.66));
    const sw = Math.min(w * 0.36, sh * 1.8);
    p.add('#0b0d0f', RR(x - 0.8, y + (h - sh) / 2 - 0.8, sw + 1.6, sh + 1.6, 1.5));
    p.add('#16314c', RR(x, y + (h - sh) / 2, sw, sh, 1));
    const strips = Math.max(3, Math.floor(sw / Math.max(3, uh * 0.25)));
    for (let i = 0; i < strips; i++) {
      const lvl = 0.3 + rnd() * 0.6;
      p.add(['#4aa8ff', '#5fd3c0', '#f4b23c'][i % 3], R(x + sw * 0.08 + i * (sw * 0.84 / strips), y + (h - sh) / 2 + sh * (0.9 - lvl * 0.75), sw * 0.84 / strips * 0.55, sh * lvl * 0.75));
    }
    const rows = hU > 1 ? 2 : 1;
    const kr = Math.max(1.4, Math.min(h / (rows * 2.8), uh * 0.17));
    const kx0 = x + sw + uh * 0.45;
    const cols = Math.max(0, Math.floor((w - (kx0 - x) - uh * 0.3) / (kr * 2.9)));
    for (let r = 0; r < rows; r++) for (let i = 0; i < cols; i++) {
      const cx = kx0 + kr + i * kr * 2.9;
      const cy = y + h * ((r + 1) / (rows + 1));
      p.add('#4b535b', C(cx, cy, kr));
      p.add('#1a1d21', C(cx, cy, kr * 0.72));
      const a = -2.3 + rnd() * 3.2;
      p.add('#dfe5ea', R(cx + Math.cos(a) * kr * 0.25 - 0.3, cy + Math.sin(a) * kr * 0.25 - 0.3, Math.max(0.6, kr * 0.22), Math.max(0.6, kr * 0.22)));
      p.add(rnd() < 0.3 ? LED.red : rnd() < 0.5 ? LED.green : '#3a4148', R(cx - kr * 0.5, cy + kr * 1.15, kr, Math.max(0.6, kr * 0.35)));
    }
    return p.out();
  },

  wireless(c) {
    const p = pen();
    const { x, y, w, h, uh, rnd, P } = c;
    const units = w > uh * 9 ? 2 : 1;
    const ant = Math.max(1.5, Math.min(h * 0.24, uh * 0.22));
    const ix = x + ant * 2.6;
    const iw = w - ant * 5.2;
    const uw = iw / units;
    const blue = P === PAL.silver;
    for (let u = 0; u < units; u++) {
      const ux = ix + u * uw;
      const dh = Math.min(h * 0.68, uh * 0.6);
      const dw = Math.min(uw * 0.42, dh * 2.4);
      screen(p, ux + uw * 0.05, y + (h - dh) / 2, dw, dh, blue ? '#9fd3ff' : '#ffb347', blue ? '#14406b' : '#5a3300', 2);
      const mx = ux + uw * 0.05 + dw + uh * 0.3;
      const ms = Math.max(1, Math.min(uh * 0.1, 3));
      for (let r = 0; r < 2; r++) leds(p, mx, y + h / 2 - ms * 1.5 + r * ms * 2, 6, ms, ms * 0.6, (i) => (i < 2 + rnd() * 4 ? (i > 4 ? LED.amber : LED.green) : LED.off));
      const bx = mx + 6 * ms * 1.6 + uh * 0.25;
      const bw = Math.max(1.5, uh * 0.24);
      for (let i = 0; i < 2 && bx + i * bw * 1.5 + bw < ux + uw - 2; i++) p.add('#59626b', RR(bx + i * bw * 1.5, y + h / 2 - bw * 0.35, bw, bw * 0.7, bw * 0.2));
    }
    // Antenne-aansluitingen links en rechts.
    for (const ax of [x + ant * 1.2, x + w - ant * 1.2]) { p.add('#b9c1c8', C(ax, y + h / 2, ant)); p.add('#3a4148', C(ax, y + h / 2, ant * 0.62)); p.add('#d8dde1', C(ax, y + h / 2, ant * 0.2)); }
    return p.out();
  },

  iface(c) {
    const p = pen();
    const { x, y, w, h, uh, rnd } = c;
    const r = Math.max(1.6, Math.min(h * 0.36, uh * 0.32));
    const pitch = r * 2.7;
    const ledW = uh * 0.9;
    const count = Math.max(1, Math.min(8, Math.floor((w - ledW) / pitch)));
    const ls = Math.max(1, uh * 0.1);
    leds(p, x, y + h / 2 - ls * 2, 1, ls, 0, () => LED.green);
    leds(p, x, y + h / 2 - ls * 0.5, 1, ls, 0, () => LED.amber);
    leds(p, x, y + h / 2 + ls, 1, ls, 0, () => LED.green);
    for (let i = 0; i < count; i++) {
      const cx = x + ledW + r + i * pitch;
      const cy = y + h / 2;
      p.add('#9aa3ab', C(cx, cy, r));
      p.add('#121417', C(cx, cy, r * 0.8));
      for (const [dx, dy] of [[-0.35, -0.2], [0.35, -0.2], [0, 0.38]]) p.add('#5a636c', C(cx + dx * r, cy + dy * r, r * 0.12));
      p.add(rnd() < 0.6 ? LED.green : LED.off, R(cx + r * 0.95, cy - r, Math.max(0.8, r * 0.22), Math.max(0.8, r * 0.22)));
    }
    return p.out();
  },

  matrix(c) {
    const p = pen();
    const { x, y, w, h, uh, hU, rnd } = c;
    const rows = hU > 1 ? 4 : 2;
    const b = Math.max(1.8, Math.min(h / (rows * 1.45), uh * 0.3));
    const sh = Math.min(h * 0.6, uh * 0.5);
    const sw = Math.min(w * 0.25, sh * 2.6);
    screen(p, x, y + (h - sh) / 2, sw, sh, '#163a4f', '#7fd0ff', 2);
    const gx = x + sw + uh * 0.4;
    const cols = Math.max(1, Math.min(16, Math.floor((w - (gx - x)) / (b * 1.4))));
    const y0 = y + (h - rows * b * 1.4 + b * 0.4) / 2;
    for (let r = 0; r < rows; r++) for (let i = 0; i < cols; i++) {
      const v = rnd();
      const col = v < 0.12 ? LED.blue : v < 0.2 ? LED.amber : '#3a4148';
      p.add(col, RR(gx + i * b * 1.4 + (i >= cols / 2 ? b * 0.3 : 0), y0 + r * b * 1.4, b, b, b * 0.18));
    }
    return p.out();
  },

  avoip(c) {
    const p = pen();
    const { x, y, w, h, uh, rnd } = c;
    const hh = Math.max(1.5, Math.min(h * 0.32, uh * 0.22));
    const hw = hh * 2.7;
    const ls = Math.max(1, uh * 0.1);
    leds(p, x, y + h / 2 - ls / 2, 3, ls, ls * 0.8, (i) => [LED.green, LED.blue, rnd() < 0.5 ? LED.green : LED.off][i]);
    let px = x + ls * 6;
    const count = w > uh * 6 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const py = y + (h - hh) / 2;
      p.add(METAL, `M${n(px)} ${n(py)}h${n(hw)}v${n(hh * 0.62)}l${n(-hh * 0.4)} ${n(hh * 0.38)}h${n(-(hw - hh * 0.8))}l${n(-hh * 0.4)} ${n(-hh * 0.38)}z`);
      p.add(HOLE, `M${n(px + hh * 0.15)} ${n(py + hh * 0.15)}h${n(hw - hh * 0.3)}v${n(hh * 0.4)}l${n(-hh * 0.3)} ${n(hh * 0.3)}h${n(-(hw - hh * 0.9))}l${n(-hh * 0.3)} ${n(-hh * 0.3)}z`);
      px += hw + uh * 0.25;
    }
    const ph = Math.max(2.4, Math.min(uh * 0.27, h * 0.5));
    if (px + ph * 1.4 < x + w) rj45(p, px + uh * 0.1, y + (h - ph) / 2, ph * 1.2, ph, { plug: '#3b8fd9' });
    return p.out();
  },

  control(c) {
    const p = pen();
    const { x, y, w, h, uh, rnd } = c;
    const ir = Math.min(h * 0.55, uh * 0.45);
    p.add('#3a0d10', RR(x, y + (h - ir) / 2, ir * 1.4, ir, ir * 0.2));
    const ls = Math.max(1, Math.min(uh * 0.11, 3.5));
    const count = Math.max(2, Math.min(10, Math.floor((w - ir * 2 - uh * 1.6) / (ls * 3))));
    for (let i = 0; i < count; i++) {
      const lx = x + ir * 1.4 + uh * 0.35 + i * ls * 3;
      p.add(rnd() < 0.6 ? LED.blue : rnd() < 0.5 ? LED.green : LED.off, RR(lx, y + h * 0.35 - ls / 2, ls, ls, ls / 2));
      p.add('rgba(255,255,255,.28)', R(lx - ls * 0.3, y + h * 0.62, ls * 1.6, Math.max(0.5, ls * 0.3)));
    }
    const ux = x + w - uh * 0.9;
    const uw = Math.max(2, uh * 0.34);
    const uhh = Math.max(1.2, uh * 0.14);
    p.add('#59626b', R(ux, y + h / 2 - uhh / 2 - 0.5, uw + 1, uhh + 1));
    p.add(HOLE, R(ux + 0.5, y + h / 2 - uhh / 2, uw, uhh));
    p.add('#0e1012', C(ux - uh * 0.25, y + h / 2, Math.max(0.6, uh * 0.05)));
    return p.out();
  },

  player(c) {
    const p = pen();
    const { x, y, w, h, uh } = c;
    p.add('rgba(255,255,255,.05)', R(x, y + h * 0.15, w, h * 0.35));
    p.add('#5a8fe8', RR(x + w * 0.35, y + h / 2 - Math.max(0.5, uh * 0.025), w * 0.3, Math.max(1, uh * 0.05), 1));
    p.add(LED.white, C(x + w - uh * 0.3, y + h / 2, Math.max(0.8, uh * 0.06)));
    p.add('#0b0d0f', R(x + uh * 0.1, y + h / 2 - Math.max(0.6, uh * 0.04), uh * 0.6, Math.max(1.2, uh * 0.08)));
    return p.out();
  },

  tuner(c) {
    const p = pen();
    const { x, y, w, h, uh } = c;
    const dh = Math.min(h * 0.6, uh * 0.5);
    const dw = Math.min(w * 0.36, dh * 3.4);
    screen(p, x, y + (h - dh) / 2, dw, dh, '#0f2a2e', '#5ee0f0', 2);
    const kr = Math.min(h * 0.4, uh * 0.36);
    const tx = x + dw + uh * 0.4;
    const tw = w - (tx - x) - kr * 2 - uh * 0.6;
    if (tw > 8) {
      p.add('#0e1012', RR(tx, y + h * 0.3, tw, Math.max(1, h * 0.14), 1));
      const br = Math.max(0.8, uh * 0.07);
      for (let i = 0; i < 5; i++) p.add('#7d868e', C(tx + br + i * br * 3.4, y + h * 0.7, br));
    }
    p.add('#7d868e', C(x + w - kr - 1, y + h / 2, kr));
    p.add('#a9b1b8', C(x + w - kr - 1, y + h / 2, kr * 0.8));
    p.add('#5a636c', R(x + w - kr - 1 - 0.4, y + h / 2 - kr * 0.7, 0.8, kr * 0.35));
    return p.out();
  },

  server(c) {
    const p = pen();
    const { x, y, w, h, uh, hU, rnd } = c;
    const ctrl = uh * 1.1;
    const bx0 = x;
    const bw0 = w - ctrl;
    if (hU < 2) {
      const bw = Math.max(2.5, uh * 0.22);
      const count = Math.max(1, Math.min(10, Math.floor(bw0 / (bw * 1.15))));
      for (let i = 0; i < count; i++) {
        const bx = bx0 + i * bw * 1.15;
        p.add('#3f464d', R(bx, y, bw, h));
        p.add('#16191c', R(bx + bw * 0.12, y + h * 0.06, bw * 0.76, h * 0.7));
        p.add(rnd() < 0.85 ? LED.green : LED.amber, R(bx + bw * 0.3, y + h * 0.82, bw * 0.4, Math.max(0.6, h * 0.06)));
      }
    } else {
      const rows = Math.max(2, Math.floor(h / (uh * 0.5)));
      const cols = Math.max(1, Math.min(4, Math.floor(bw0 / (uh * 1.6))));
      const bw = (bw0 - (cols - 1) * 2) / cols;
      const bh = (h - (rows - 1) * 1.5) / rows;
      for (let r = 0; r < rows; r++) for (let i = 0; i < cols; i++) {
        const bx = bx0 + i * (bw + 2);
        const by = y + r * (bh + 1.5);
        p.add('#3f464d', R(bx, by, bw, bh));
        p.add('#16191c', R(bx + bw * 0.04, by + bh * 0.15, bw * 0.8, bh * 0.7));
        p.add(rnd() < 0.85 ? LED.green : LED.amber, R(bx + bw * 0.88, by + bh * 0.35, Math.max(0.8, bw * 0.05), bh * 0.3));
      }
    }
    const r = Math.min(h * 0.22, uh * 0.2);
    powerBtn(p, x + w - ctrl / 2, y + h * (hU > 1 ? 0.25 : 0.32), r, LED.green);
    p.add('#2e5da8', R(x + w - ctrl * 0.8, y + h * (hU > 1 ? 0.55 : 0.66), ctrl * 0.6, Math.max(1, h * 0.16)));
    return p.out();
  },

  nas(c) {
    const p = pen();
    const { x, y, w, h, uh, hU, rnd } = c;
    const ctrl = uh * 0.9;
    const cols = 4;
    const rows = hU;
    const bw = (w - ctrl - (cols - 1) * 2) / cols;
    const bh = (h - (rows - 1) * 1.5) / rows;
    for (let r = 0; r < rows; r++) for (let i = 0; i < cols; i++) {
      const bx = x + i * (bw + 2);
      const by = y + r * (bh + 1.5);
      p.add('#30363c', R(bx, by, bw, bh));
      slots(p, bx + bw * 0.06, by + bh * 0.15, bw * 0.7, bh * 0.7, uh * 0.7, '#121417');
      p.add(rnd() < 0.85 ? LED.green : LED.blue, RR(bx + bw * 0.86, by + bh / 2 - 1, Math.max(1, bw * 0.05), Math.max(1, bw * 0.05), 1));
    }
    const r = Math.min(h * 0.24, uh * 0.2);
    powerBtn(p, x + w - ctrl / 2, y + h / 2, r, LED.blue);
    return p.out();
  },

  ups(c) {
    const p = pen();
    const { x, y, w, h, uh } = c;
    const dh = Math.min(h * 0.62, uh * 0.55);
    const dw = Math.min(w * 0.3, dh * 2.2);
    screen(p, x, y + (h - dh) / 2, dw, dh, '#a6d68f', '#2d4a26', 3);
    const br = Math.max(0.9, Math.min(uh * 0.1, dh * 0.18));
    for (let i = 0; i < 4; i++) p.add('#59626b', C(x + dw + uh * 0.35 + br + (i % 2) * br * 2.8, y + h / 2 + (i < 2 ? -br * 1.4 : br * 1.4), br));
    const pr = Math.min(h * 0.3, uh * 0.27);
    const vx = x + dw + uh * 0.35 + br * 5.5 + uh * 0.3;
    const vw = w - (vx - x) - pr * 2 - uh * 0.4;
    if (vw > 6) {
      const sw = Math.max(0.8, uh * 0.06);
      const pitch = Math.max(2, uh * 0.14);
      for (let sx = vx; sx + sw < vx + vw; sx += pitch) p.add(HOLE, RR(sx, y + h * 0.15, sw, h * 0.7, sw / 2));
    }
    powerBtn(p, x + w - pr - 1, y + h / 2, pr, LED.green);
    return p.out();
  },

  conditioner(c) {
    const p = pen();
    const { x, y, w, h, uh, rnd } = c;
    const dh = Math.min(h * 0.5, uh * 0.42);
    const dw = Math.min(w * 0.3, dh * 3.6);
    p.add('#0b0d0f', RR(x, y + (h - dh) / 2, dw, dh, 1));
    const segs = 10;
    const lit = 5 + Math.floor(rnd() * 3);
    for (let i = 0; i < segs; i++) p.add(i < lit ? (i < 7 ? '#ffb02e' : '#ff5a5a') : '#2a2216', R(x + dw * 0.08 + i * (dw * 0.84 / segs), y + (h - dh) / 2 + dh * 0.25, dw * 0.84 / segs * 0.7, dh * 0.5));
    const s = Math.min(h * 0.85, uh * 0.8);
    socketSchuko(p, x + dw + uh * 0.5, y + (h - s) / 2, s);
    const kr = Math.min(h * 0.16, uh * 0.14);
    for (let i = 0; i < 2; i++) { p.add('#7d868e', C(x + dw + uh * 0.5 + s * 1.3 + kr + i * kr * 3, y + h / 2, kr)); }
    const rw = Math.min(uh * 0.7, w * 0.12);
    const rh = Math.min(h * 0.7, uh * 0.6);
    p.add('#111316', RR(x + w - rw - 1, y + (h - rh) / 2, rw, rh, 1.5));
    p.add('#ffb02e', RR(x + w - rw * 0.85 - 1, y + (h - rh) / 2 + rh * 0.12, rw * 0.7, rh * 0.45, 1));
    return p.out();
  },

  kvm(c) {
    const p = pen();
    const { x, y, w, h, uh } = c;
    const hw = Math.max(2, uh * 0.35);
    for (const hx of [x, x + w - hw]) p.add(METAL, RR(hx, y + h * 0.1, hw, h * 0.8, hw * 0.4)), p.add(c.P.body, RR(hx + hw * 0.3, y + h * 0.25, hw * 0.7, h * 0.5, hw * 0.2));
    p.add(c.P.lo, R(x + hw * 1.6, y + h * 0.42, w - hw * 3.2, Math.max(0.6, uh * 0.04)));
    p.add(LED.green, C(x + w / 2, y + h * 0.72, Math.max(0.6, uh * 0.05)));
    p.add('#59626b', RR(x + w / 2 - uh * 0.6, y + h * 0.15, uh * 1.2, Math.max(1, h * 0.14), 1));
    return p.out();
  },

  drawer(c) {
    const p = pen();
    const { x, y, w, h, uh } = c;
    const hw = Math.min(w * 0.4, uh * 4);
    const hh = Math.max(1.4, Math.min(h * 0.22, uh * 0.2));
    p.add('#0b0d0f', RR(x + (w - hw) / 2, y + h / 2 - hh / 2 + 0.8, hw, hh, hh / 2));
    p.add(METAL, RR(x + (w - hw) / 2, y + h / 2 - hh / 2, hw, hh, hh / 2));
    p.add('#c9d0d6', R(x + (w - hw) / 2 + hh / 2, y + h / 2 - hh / 2 + hh * 0.15, hw - hh, Math.max(0.5, hh * 0.2)));
    const kr = Math.max(1, Math.min(h * 0.18, uh * 0.15));
    p.add(METAL, C(x + w - kr * 2, y + h / 2, kr));
    p.add(HOLE, R(x + w - kr * 2 - kr * 0.15, y + h / 2 - kr * 0.6, kr * 0.3, kr * 1.2));
    return p.out();
  },

  fan(c) {
    const { x, y, w, h, uh } = c;
    const r = Math.max(2, Math.min(h * 0.46, uh * 0.44));
    const count = Math.max(1, Math.min(4, Math.floor((w - uh * 0.6) / (r * 2.5))));
    const span = count * r * 2.5;
    let s = '';
    const p = pen();
    for (let i = 0; i < count; i++) {
      const cx = x + (w - uh * 0.6 - span) / 2 + r * 1.25 + i * r * 2.5;
      const cy = y + h / 2;
      p.add('#0b0d0f', C(cx, cy, r));
      s += stroke(C(cx, cy, r * 0.75) + C(cx, cy, r * 0.5), '#59626b', Math.max(0.5, r * 0.08));
      s += stroke(`M${n(cx - r)} ${n(cy)}h${n(2 * r)}M${n(cx)} ${n(cy - r)}v${n(2 * r)}`, '#59626b', Math.max(0.5, r * 0.07));
      p.add('#3a4148', C(cx, cy, r * 0.22));
    }
    p.add('#111316', RR(x + w - uh * 0.45, y + h / 2 - uh * 0.18, uh * 0.3, uh * 0.36, 1));
    p.add(LED.green, R(x + w - uh * 0.4, y + h / 2 - uh * 0.14, uh * 0.2, uh * 0.12));
    return p.out() + s;
  },

  generic(c) {
    const p = pen();
    const { x, y, w, h, uh, rnd } = c;
    const ls = Math.max(1, Math.min(uh * 0.11, 3.5));
    leds(p, x, y + h / 2 - ls / 2, 3, ls, ls * 1.2, () => (rnd() < 0.7 ? LED.green : LED.amber));
    const vx = x + ls * 7;
    const r = Math.min(h * 0.3, uh * 0.26);
    const vw = w - ls * 7 - r * 2 - uh * 0.6;
    if (vw > 10) slots(p, vx + vw * 0.35, y + h * 0.2, vw * 0.65, h * 0.6, uh);
    powerBtn(p, x + w - r - 1, y + h / 2, r, LED.blue);
    return p.out();
  },

  pdu_schuko(c) {
    const p = pen();
    const { x, y, w, h, uh } = c;
    const s = Math.max(3, Math.min(h * 0.94, uh * 0.86));
    const rw = Math.min(uh * 0.5, s * 0.55);
    p.add('#111316', RR(x, y + (h - s * 0.8) / 2, rw, s * 0.8, 1));
    p.add('#e0473f', RR(x + rw * 0.15, y + (h - s * 0.8) / 2 + s * 0.08, rw * 0.7, s * 0.34, 1));
    const sx = x + rw + uh * 0.35;
    const count = Math.max(1, Math.min(12, Math.floor((w - (sx - x)) / (s * 1.12))));
    for (let i = 0; i < count; i++) socketSchuko(p, sx + i * s * 1.12, y + (h - s) / 2, s);
    return p.out();
  },

  pdu_c13(c) {
    const p = pen();
    const { x, y, w, h, uh, hU } = c;
    const rows = hU > 1 ? 2 : 1;
    const sh = Math.max(2, Math.min(h / rows * 0.6, uh * 0.34));
    const sw = sh * 1.45;
    const rw = Math.min(uh * 0.5, h * 0.5);
    p.add('#111316', RR(x, y + h * 0.15, rw, h * 0.7, 1));
    p.add('#e0473f', RR(x + rw * 0.15, y + h * 0.22, rw * 0.7, h * 0.3, 1));
    const sx = x + rw + uh * 0.35;
    const count = Math.max(1, Math.min(24, Math.floor((w - (sx - x)) / (sw * 1.35))));
    for (let r = 0; r < rows; r++) for (let i = 0; i < count; i++) {
      const px = sx + i * sw * 1.35;
      const py = y + h * ((r + 0.5) / rows) - sh / 2;
      p.add('#3a4148', R(px - 0.6, py - 0.6, sw + 1.2, sh + 1.2));
      p.add(HOLE, `M${n(px)} ${n(py)}h${n(sw)}v${n(sh * 0.62)}l${n(-sw * 0.2)} ${n(sh * 0.38)}h${n(-sw * 0.6)}l${n(-sw * 0.2)} ${n(-sh * 0.38)}z`);
      p.add('#4b535b', R(px + sw * 0.22, py + sh * 0.3, sw * 0.1, sh * 0.3) + R(px + sw * 0.68, py + sh * 0.3, sw * 0.1, sh * 0.3) + R(px + sw * 0.45, py + sh * 0.58, sw * 0.1, sh * 0.25));
    }
    return p.out();
  },

  blank_solid(c) {
    const p = pen();
    const { W, H, uh, hU, ew } = c;
    // Schroeven in de gaten van de oren, en een lichte rib per U.
    for (let i = 0; i < hU; i++) {
      const cy = (i + 0.5) * uh;
      const r = Math.max(1, Math.min(ew * 0.3, uh * 0.14));
      for (const cx of [ew / 2, W - ew / 2]) { p.add(METAL, C(cx, cy, r)); p.add('#4b535b', R(cx - r * 0.7, cy - Math.max(0.3, r * 0.15), r * 1.4, Math.max(0.6, r * 0.3))); }
      if (i > 0) p.add(c.P.lo, R(ew + 2, i * uh - 0.4, W - 2 * ew - 4, 0.8));
    }
    p.add('rgba(255,255,255,.04)', R(ew + 2, H * 0.12, W - 2 * ew - 4, H * 0.3));
    return p.out();
  },

  blank_vent(c) {
    const p = pen();
    const { x, y, w, h, uh } = c;
    const r = Math.max(0.6, Math.min(uh * 0.07, 2.2));
    const pitch = r * 3.2;
    const cols = Math.floor(w / pitch);
    const rows = Math.max(1, Math.floor(h / pitch));
    const x0 = x + (w - (cols - 1) * pitch) / 2;
    const y0 = y + (h - (rows - 1) * pitch) / 2;
    let d = '';
    for (let rr = 0; rr < rows && rr < 40; rr++) for (let i = 0; i < cols && i < 160; i++) d += C(x0 + i * pitch + (rr % 2 ? pitch / 2 : 0), y0 + rr * pitch, r);
    p.add(HOLE, d);
    return p.out();
  },

  cable_brush(c) {
    const p = pen();
    const { x, y, w, h, uh } = c;
    const sh = Math.max(1.5, h * 0.5);
    const sy = y + (h - sh) / 2;
    p.add(HOLE, RR(x, sy, w, sh, sh * 0.2));
    const pitch = Math.max(1.2, uh * 0.07);
    let d1 = '';
    let d2 = '';
    for (let sx = x + 1; sx < x + w - 1; sx += pitch) {
      const t = (sx * 7.3) % 1;
      d1 += R(sx, sy, Math.max(0.4, pitch * 0.4), sh * (0.42 + t * 0.06));
      d2 += R(sx + pitch * 0.4, sy + sh * (0.52 - t * 0.06), Math.max(0.4, pitch * 0.4), sh * (0.48 + t * 0.06));
    }
    p.add('#3c434a', d1);
    p.add('#333a40', d2);
    return p.out();
  },

  cable_duct(c) {
    const p = pen();
    const { x, y, w, h, uh } = c;
    p.add(HOLE, R(x, y + h * 0.12, w, h * 0.76));
    const fw = Math.max(1.5, uh * 0.22);
    const gap = Math.max(1.2, uh * 0.16);
    for (let fx = x; fx + fw <= x + w; fx += fw + gap) p.add('#3a4148', R(fx, y + h * 0.12, fw, h * 0.76)), p.add('#4b535b', R(fx, y + h * 0.12, fw, Math.max(0.6, h * 0.08)));
    return p.out();
  },

  cable_rings(c) {
    const { x, y, w, h, uh } = c;
    const count = Math.max(2, Math.min(6, Math.floor(w / (uh * 2.2))));
    const rw = Math.min(uh * 0.9, w / count * 0.5);
    let d = '';
    for (let i = 0; i < count; i++) {
      const cx = x + (w / count) * (i + 0.5);
      d += `M${n(cx - rw / 2)} ${n(y + h * 0.15)}v${n(h * 0.45)}a${n(rw / 2)} ${n(rw / 2)} 0 0 0 ${n(rw)} 0v${n(-h * 0.45)}`;
    }
    return stroke(d, METAL, Math.max(0.8, uh * 0.09), ' stroke-linecap="round"');
  },

  panel(c) {
    const p = pen();
    const { x, y, w, h, uh, opt } = c;
    const ports = opt.ports ?? [];
    const size = ports.length || 24;
    const rows = Math.max(1, Math.min(4, Math.ceil(size / 24), Math.floor(h / Math.max(3, uh * 0.4))));
    const perRow = Math.ceil(size / rows);
    const group = perRow % 6 === 0 ? 6 : perRow % 8 === 0 ? 8 : perRow;
    const groups = Math.ceil(perRow / group);
    const ggap = groups > 1 ? Math.max(1.5, uh * 0.15) : 0;
    let pw = Math.min(uh * 0.36, (w - (groups - 1) * ggap) / (perRow * 1.18));
    pw = Math.max(1.2, pw);
    const ph = Math.max(1.2, Math.min(pw * 0.85, (h / rows) * 0.7));
    const gap = pw * 0.18;
    const rowsH = rows * ph + (rows - 1) * ph * 0.35;
    const y0 = y + (h - rowsH) / 2;
    const totalW = perRow * pw + (perRow - 1) * gap + (groups - 1) * ggap;
    const x0 = x + Math.max(0, (w - totalW) / 2);
    for (let i = 0; i < size; i++) {
      const r = Math.floor(i / perRow);
      const k = i % perRow;
      const px = x0 + k * (pw + gap) + Math.floor(k / group) * ggap;
      const py = y0 + r * ph * 1.35;
      if (pw >= 3) rj45(p, px, py, pw, ph, { plug: ports[i] ? '#3b8fd9' : null, down: r % 2 === 0, bezel: '#4b535b' });
      else p.add(ports[i] ? '#3b8fd9' : HOLE, R(px, py, pw, ph));
    }
    return p.out();
  },

  shelf(c) {
    const p = pen();
    const { H, W, uh, ew, boxes, opt } = c;
    const t = Math.max(1.5, Math.min(uh * 0.14, 4));
    // Plank onderaan met een opstaande rand vooraan.
    p.add('#5b636b', R(ew, H - t, W - 2 * ew, t));
    p.add('#7d868e', R(ew, H - t, W - 2 * ew, Math.max(0.6, t * 0.3)));
    let s = p.out();
    // Elk toestel op de plank als een klein toestel met zijn eigen voorkant.
    const byId = new Map((opt.items ?? []).map((it) => [it.id, it]));
    for (const b of boxes) {
      const it = byId.get(b.id);
      const look = itemLook(it);
      const tone = toneOf(look, { type: 'device' }, it?.row);
      const P = PAL[tone];
      const bh = Math.max(4, H - t - Math.max(1.5, uh * 0.1));
      const by = H - t - bh;
      const q = pen();
      q.add(P.body, RR(b.x, by, b.w, bh, Math.min(2, bh * 0.1)));
      q.add(P.hi, R(b.x + 1, by, b.w - 2, Math.max(0.6, Math.min(1.2, bh * 0.05))));
      q.add(P.lo, R(b.x + 1, by + bh - Math.max(0.6, bh * 0.05), b.w - 2, Math.max(0.6, bh * 0.05)));
      s += q.out();
      // Naam bovenaan (smal toestel op een hoge shelf): tekening eronder over de hele breedte.
      const top = b.top || 0;
      const dx = top || !b.lw ? b.x + 3 : b.x + b.lw + 6;
      const dw = b.x + b.w - 3 - dx;
      const pad = Math.max(1, Math.min(bh * 0.14, 4));
      if (dw > 8 && (top || b.lw !== b.w - 6)) {
        const cc = { x: dx, y: by + pad + top, w: dw, h: bh - 2 * pad - top, uh: Math.min(uh, bh), hU: 1, P, rnd: rng(b.id + look), opt: { portCount: look === 'switch' ? portsOf(it?.row) : 0 }, W, H, ew };
        s += (DRAW[look] ?? DRAW.generic)(cc);
      }
    }
    return s;
  },
};

function socketSchuko(p, x, y, s) {
  p.add('#121417', RR(x, y, s, s, s * 0.12));
  p.add('#30363c', C(x + s / 2, y + s / 2, s * 0.4));
  p.add('#9aa3ab', R(x + s * 0.45, y + s * 0.1, s * 0.1, s * 0.08) + R(x + s * 0.45, y + s * 0.82, s * 0.1, s * 0.08));
  p.add(HOLE, C(x + s * 0.33, y + s / 2, Math.max(0.4, s * 0.06)) + C(x + s * 0.67, y + s / 2, Math.max(0.4, s * 0.06)));
}

/** Tekening als afbeelding (voor het canvas van de export). */
export function artImage(svg) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}

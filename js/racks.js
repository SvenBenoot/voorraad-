// ---- Racks: vorm en plaatsing van wat er in een rack zit (sinds 1.35)
// Een rack is een regel (kind 'rack') van een project, met zijn hoogte in U en een lijst elementen (items).
// Een element staat op een hoogte (u = onderste U, vanaf 1 onderaan), is h U hoog, hangt aan de voor- of achterkant
// en neemt de volle breedte of een helft (links/rechts). "Volle diepte" = het neemt ook de andere kant in (een
// versterker of server die van voor tot achter loopt). Dit bestand kent enkel vorm en rekenwerk, geen schermen.
// Waarom in één document per rack: één wijziging = één schrijfactie online (zuinig met de gratis limiet).

/** Gangbare hoogtes van een rack (in U). */
export const RACK_SIZES = [6, 9, 12, 15, 18, 24, 42, 47];
export const MAX_U = 60;
export const DEFAULT_U = 42;

/**
 * Soorten elementen. h = standaardhoogte, depth = standaard volle diepte, half = kan een halve breedte innemen,
 * hint = voorbeeld voor de omschrijving.
 */
export const TYPES = {
  device: { label: 'Toestel', icon: 'devices', h: 1, depth: true, half: true },
  panel: { label: 'Patchlat', icon: 'settings_ethernet', h: 1, depth: false, half: false },
  shelf: { label: 'Shelf', icon: 'rk_shelf', h: 1, depth: true, half: false, hint: 'bv. Vaste shelf' },
  blank: { label: 'Blindplaat', icon: 'rk_blank', h: 1, depth: false, half: true, hint: 'bv. Geventileerd' },
  cable: { label: 'Kabelgoot', icon: 'rk_cable', h: 1, depth: false, half: false, hint: 'bv. Borstelpaneel' },
  power: { label: 'Stekkerdoos', icon: 'powerstrip', h: 1, depth: false, half: true, hint: 'bv. PDU 8× schuko' },
  other: { label: 'Ander', icon: 'extension', h: 1, depth: false, half: true, hint: 'bv. UPS, ventilator' },
};
export const TYPE_KEYS = Object.keys(TYPES);
export const WIDTHS = [{ key: 'full', label: 'Vol' }, { key: 'left', label: 'Links' }, { key: 'right', label: 'Rechts' }];
export const FACES = [{ key: 'front', label: 'Voorkant' }, { key: 'back', label: 'Achterkant' }];
export const faceLabel = (f) => (f === 'back' ? 'achterkant' : 'voorkant');
export const otherFace = (f) => (f === 'back' ? 'front' : 'back');

const str = (v) => (v == null ? '' : String(v));
const int = (v, lo, hi, fallback) => { const n = Math.round(+v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback; };

/** Hoogte van een rack: 1 tot 60 U (standaard 42). */
export const rackHeight = (v) => int(v, 1, MAX_U, DEFAULT_U);

/** Nieuw id voor een element (uniek binnen het rack is genoeg). */
export const elemId = () => 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/**
 * Elementen van een rack netjes maken. Altijd dezelfde uitkomst voor dezelfde invoer (geen willekeurige ids hier),
 * anders zou de app bij elke synchronisatie denken dat er iets veranderde.
 */
export function normItems(list, height) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  list.slice(0, 400).forEach((x, i) => {
    if (!x || typeof x !== 'object') return;
    const type = TYPES[x.type] ? x.type : 'other';
    let id = str(x.id).slice(0, 40) || 'e' + i;
    if (seen.has(id)) id = id + '-' + i;
    seen.add(id);
    const h = int(x.h, 1, height, 1);
    const el = {
      id, type, u: int(x.u, 1, height - h + 1, 1), h,
      face: x.face === 'back' ? 'back' : 'front',
      w: TYPES[type].half && (x.w === 'left' || x.w === 'right') ? x.w : 'full',
      depth: x.depth == null ? TYPES[type].depth : !!x.depth,
      ref: type === 'device' || type === 'panel' ? str(x.ref) : '',
      label: str(x.label).slice(0, 120),
    };
    // Eigen gekozen tekening (sinds 1.36); leeg = automatisch.
    if (x.look && typeof x.look === 'string' && type !== 'panel' && type !== 'shelf') el.look = x.look.slice(0, 20);
    if (type === 'shelf') {
      el.refs = [...new Set((Array.isArray(x.refs) ? x.refs : []).map(str).filter(Boolean))].slice(0, 40);
      // Plaats en breedte van elk toestel op de plank, in twaalfden van de breedte (sinds 1.37): { id: [x, w] }.
      const sp = x.spots && typeof x.spots === 'object' ? x.spots : {};
      el.spots = {};
      for (const id of el.refs) {
        const v = sp[id];
        if (Array.isArray(v) && Number.isInteger(v[0]) && Number.isInteger(v[1]) && v[0] >= 0 && v[1] >= 1 && v[0] + v[1] <= SHELF_COLS) el.spots[id] = [v[0], v[1]];
      }
      // Eigen gekozen tekening per toestel op de shelf (sinds 1.38.2): { id: look }; ontbreekt = automatisch.
      const lk = x.looks && typeof x.looks === 'object' ? x.looks : {};
      const looks = {};
      for (const id of el.refs) if (typeof lk[id] === 'string' && lk[id]) looks[id] = lk[id].slice(0, 20);
      if (Object.keys(looks).length) el.looks = looks;
    }
    out.push(el);
  });
  return out;
}

// ---- plank

/** Een plank is in twaalf stukken verdeeld: een toestel neemt er 3 (¼), 4 (⅓), 6 (½)… */
export const SHELF_COLS = 12;
export const SHELF_WIDTHS = [{ w: 3, label: '¼' }, { w: 4, label: '⅓' }, { w: 6, label: '½' }, { w: 8, label: '⅔' }, { w: 9, label: '¾' }, { w: 12, label: 'Vol' }];
export const shelfWidthLabel = (w) => SHELF_WIDTHS.find((x) => x.w === w)?.label ?? `${w}/12`;

/**
 * Plaats van de toestellen op een plank, van links naar rechts: [{ id, x, w }] in twaalfden. Een toestel zonder (geldige)
 * plaats komt in het grootste vrije stuk, hoogstens ¼ breed; is er geen plaats meer, dan w = 0.
 */
export function shelfLayout(el) {
  const used = Array(SHELF_COLS).fill(false);
  const isFree = (x, w) => x >= 0 && x + w <= SHELF_COLS && used.slice(x, x + w).every((u) => !u);
  const take = (x, w) => { for (let i = x; i < x + w; i++) used[i] = true; };
  const out = [];
  const later = [];
  for (const id of el.refs ?? []) {
    const sp = el.spots?.[id];
    if (sp && isFree(sp[0], sp[1])) { out.push({ id, x: sp[0], w: sp[1] }); take(sp[0], sp[1]); } else later.push(id);
  }
  for (const id of later) {
    const g = shelfGaps(used)[0];
    if (!g) { out.push({ id, x: SHELF_COLS, w: 0 }); continue; }
    const w = Math.min(g.w, 3);
    out.push({ id, x: g.x, w });
    take(g.x, w);
  }
  return out.sort((a, b) => a.x - b.x);
}

/** Vrije stukken op een plank, grootste eerst: [{ x, w }]. [used] = bezette twaalfden. */
export function shelfGaps(used) {
  const gaps = [];
  for (let x = 0; x < SHELF_COLS;) {
    if (used[x]) { x++; continue; }
    let e = x;
    while (e < SHELF_COLS && !used[e]) e++;
    gaps.push({ x, w: e - x });
    x = e;
  }
  return gaps.sort((a, b) => b.w - a.w || a.x - b.x);
}

// ---- plaats in het rack

// Links en rechts gelden zoals je naar de kant kijkt waar het element hangt. Intern telt het rack zoals je het van
// voor ziet (L/R), dus links aan de achterkant is R: van achter bekeken staat alles gespiegeld.
const HALVES = { full: ['L', 'R'], left: ['L'], right: ['R'] };
const flip = (w) => (w === 'left' ? 'right' : w === 'right' ? 'left' : w);
/** Waar een element staat als je naar kant [f] kijkt: 'full', 'left' of 'right' (gespiegeld aan de andere kant). */
export const sideOn = (e, f) => (e.face === f ? e.w : flip(e.w));
/** Sleutel van een vakje: kant, U en helft zoals je naar die kant kijkt ('left' of 'right'). */
export const cellKey = (f, u, side) => f + '|' + u + '|' + (f === 'back' ? (side === 'left' ? 'R' : 'L') : (side === 'left' ? 'L' : 'R'));
/** Kanten die een element inneemt: enkel zijn eigen kant, of beide bij volle diepte. */
export const facesOf = (e) => (e.depth ? ['front', 'back'] : [e.face]);
/** Hoogste U van een element. */
export const topOf = (e) => e.u + e.h - 1;

/** Alle vakjes (kant, U, helft) die een element inneemt. */
function cells(e) {
  const out = [];
  for (const f of facesOf(e)) for (let u = e.u; u <= topOf(e); u++) for (const s of HALVES[sideOn(e, 'front')] ?? HALVES.full) out.push(f + '|' + u + '|' + s);
  return out;
}

/** Map vakje → element. [except] = id van een element dat niet meetelt (het element dat je verplaatst). */
export function occupancy(items, except) {
  const m = new Map();
  for (const e of items) {
    if (e.id === except) continue;
    for (const k of cells(e)) if (!m.has(k)) m.set(k, e);
  }
  return m;
}

/** Past [cand] in [rack]? { ok } of { ok: false, out: true } (buiten het rack) of { ok: false, with: element }. */
export function check(rack, cand, except) {
  if (cand.u < 1 || topOf(cand) > rack.height) return { ok: false, out: true };
  const occ = occupancy(rack.items, except);
  for (const k of cells(cand)) { const o = occ.get(k); if (o) return { ok: false, with: o }; }
  return { ok: true };
}

/** Dichtstbijzijnde onderste U waar [cand] past, gezocht vanaf [from] (standaard zo hoog mogelijk); null als het nergens past. */
export function findSpot(rack, cand, except, from) {
  const maxU = rack.height - cand.h + 1;
  if (maxU < 1) return null;
  const start = Math.min(maxU, Math.max(1, from ?? maxU));
  for (let d = 0; d <= rack.height; d++) {
    for (const u of d ? [start - d, start + d] : [start]) {
      if (u >= 1 && u <= maxU && check(rack, { ...cand, u }, except).ok) return u;
    }
  }
  return null;
}

/** Aantal volledig vrije U aan een kant. */
export function freeU(rack, face, occ = occupancy(rack.items)) {
  let n = 0;
  for (let u = 1; u <= rack.height; u++) if (!occ.has(face + '|' + u + '|L') && !occ.has(face + '|' + u + '|R')) n++;
  return n;
}

/** Grootste aaneengesloten vrije ruimte aan een kant (in U). */
export function largestGap(rack, face, occ = occupancy(rack.items)) {
  let best = 0;
  let run = 0;
  for (let u = 1; u <= rack.height; u++) {
    if (!occ.has(face + '|' + u + '|L') && !occ.has(face + '|' + u + '|R')) { run++; best = Math.max(best, run); } else run = 0;
  }
  return best;
}

/** Ids van elementen die (deels) op dezelfde plaats staan als een ander element (kan na synchroniseren van twee toestellen). */
export function overlapping(items) {
  const seen = new Map();
  const bad = new Set();
  for (const e of items) {
    for (const k of cells(e)) {
      const o = seen.get(k);
      if (o && o !== e.id) { bad.add(o); bad.add(e.id); } else seen.set(k, e.id);
    }
  }
  return bad;
}

// ---- nummering

/** Nummer van een U zoals op het rack: van onder (U1 onderaan, standaard) of van boven. */
export const uLabel = (rack, u) => (rack.topDown ? rack.height - u + 1 : u);
/** "U12" of "U12–13" (kleinste nummer eerst). */
export function rangeLabel(rack, e) {
  const a = uLabel(rack, e.u);
  const b = uLabel(rack, topOf(e));
  const [lo, hi] = a < b ? [a, b] : [b, a];
  return lo === hi ? 'U' + lo : `U${lo}–${hi}`;
}

/**
 * Waar elk toestel en elke patchlat geplaatst is, over alle racks van een project: Map id → { rack, el, shelf }.
 * shelf = true als het toestel op een plank staat (el is dan die plank). Bij een dubbel telt het eerste.
 */
export function placements(racks) {
  const out = new Map();
  for (const rack of racks) {
    for (const el of rack.items) {
      if (el.ref && !out.has(el.ref)) out.set(el.ref, { rack, el, shelf: false });
      for (const id of el.refs ?? []) if (!out.has(id)) out.set(id, { rack, el, shelf: true });
    }
  }
  return out;
}

/**
 * Hoogte wijzigen: wat niet meer past valt eruit. Bij nummering van boven blijft alles op dezelfde afstand van de
 * bovenkant (je haalt dan U's weg onderaan); anders blijft alles op zijn plaats en vallen de bovenste U's weg.
 * Geeft { items, lost } terug.
 */
export function resize(rack, height) {
  const shift = rack.topDown ? height - rack.height : 0;
  const items = [];
  const lost = [];
  for (const e of rack.items) {
    const n = { ...e, u: e.u + shift };
    if (n.u < 1 || topOf(n) > height) lost.push(e); else items.push(n);
  }
  return { items, lost };
}

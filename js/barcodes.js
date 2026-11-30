// ---- Codes lezen voor de Scanner
// Zoekt álle codes in beeld, mét hun plaats, zodat je op de juiste kan tikken als er meerdere boven elkaar staan.
// Heeft de browser een ingebouwde barcodelezer (BarcodeDetector, bv. Chrome op Android), dan doet die alles in één keer.
// Anders lezen we zelf: streepjescodes lijn per lijn met ZXing (opeenvolgende lijnen met dezelfde code = één barcode,
// zo kennen we de plaats en vinden we er meerdere tegelijk), QR met jsQR en Data Matrix met ZXing.
import { loadScript } from './scanner.js';

/** Soorten codes, zoals in de instellingen: streepjescodes, QR en Data Matrix. */
const NATIVE = {
  linear: ['code_128', 'code_39', 'code_93', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf'],
  qr: ['qr_code'],
  matrix: ['data_matrix'],
};
const kindOfNative = (f) => Object.keys(NATIVE).find((k) => NATIVE[k].includes(f));

const MAX_SIDE = 1920; // streepjescodes: volle resolutie (Full HD), anders mis je kleine serienummers
const MAX_2D = 800; // QR en Data Matrix: kleiner beeld volstaat en is veel sneller

/**
 * Maakt een lezer. read(bron, kader, soorten) geeft [{ text, kind, x, y, w, h }] in pixels van de bron
 * (video of afbeelding); [kader] = het deel van de bron dat je echt ziet ({ x, y, w, h }).
 */
export async function makeCodeReader() {
  const native = await nativeReader();
  return native ?? zxingReader();
}

async function nativeReader() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const supported = await window.BarcodeDetector.getSupportedFormats();
    const formats = Object.values(NATIVE).flat().filter((f) => supported.includes(f));
    if (!formats.includes('code_128')) return null; // zonder streepjescodes heeft het geen zin
    const det = new window.BarcodeDetector({ formats });
    return {
      native: true,
      async read(source, crop, kinds) {
        const list = await det.detect(source);
        return list.map((b) => ({ text: b.rawValue, kind: kindOfNative(b.format), ...box(b.boundingBox) }))
          .filter((c) => c.text && kinds[c.kind] && inside(c, crop));
      },
    };
  } catch {
    return null;
  }
}

const box = (r) => ({ x: r.x, y: r.y, w: r.width, h: r.height });
const inside = (c, k) => c.x + c.w / 2 >= k.x && c.x + c.w / 2 <= k.x + k.w && c.y + c.h / 2 >= k.y && c.y + c.h / 2 <= k.y + k.h;

async function zxingReader() {
  const ZX = await loadScript('zxing.min.js', 'ZXing');
  let jsQR = null;
  const F = ZX.BarcodeFormat;
  const hints = new Map([[ZX.DecodeHintType.POSSIBLE_FORMATS,
    [F.CODE_128, F.CODE_39, F.CODE_93, F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.ITF]]]);
  const oned = new ZX.MultiFormatOneDReader(hints);
  const matrix = new ZX.DataMatrixReader();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const small = document.createElement('canvas');
  const sctx = small.getContext('2d', { willReadFrequently: true });
  let turn = 0;

  /**
   * Zwart/wit van één lijn, zelf berekend: het gemiddelde van 5 lijnen boven elkaar (strepen staan rechtop, dus
   * dat haalt ruis weg zonder de strepen te vervagen), met een drempel die meeschuift met het licht in de buurt
   * (schaduw of een donker vlak ernaast verstoort niet). Effen stukken zijn wit.
   */
  function blackRow(lum, w, h) {
    const B = 24, nb = Math.ceil(w / B);
    const acc = new Float32Array(w);
    const bmin = new Float32Array(nb), bmax = new Float32Array(nb);
    return (y, row) => {
      const r0 = Math.max(0, y - 2), r1 = Math.min(h - 1, y + 2), n = r1 - r0 + 1;
      acc.fill(0);
      for (let r = r0; r <= r1; r++) for (let x = 0, o = r * w; x < w; x++) acc[x] += lum[o + x];
      for (let b = 0; b < nb; b++) {
        let mn = Infinity, mx = -Infinity;
        for (let x = b * B, e = Math.min(w, x + B); x < e; x++) { const v = acc[x]; if (v < mn) mn = v; if (v > mx) mx = v; }
        bmin[b] = mn; bmax[b] = mx;
      }
      row.clear();
      const minC = 24 * n;
      for (let x = 0; x < w; x++) {
        const b = (x / B) | 0;
        const mn = Math.min(bmin[b], bmin[Math.max(0, b - 1)], bmin[Math.min(nb - 1, b + 1)]);
        const mx = Math.max(bmax[b], bmax[Math.max(0, b - 1)], bmax[Math.min(nb - 1, b + 1)]);
        if (mx - mn >= minC && acc[x] < (mn + mx) / 2) row.set(x);
      }
    };
  }

  /**
   * Eén richting: elke zoveelste lijn als streepjescode proberen te lezen. [reverse] = ondersteboven.
   * Per lijn eerst de stukken met veel overgangen zwart/wit zoeken (daar staat een barcode) en enkel die lezen:
   * tekst of een andere code links ervan doet de lezer anders vaak de mist ingaan, en zo vinden we er ook twee naast elkaar.
   */
  function rows(lum, w, h, reverse) {
    const step = Math.max(3, Math.round(h / 120));
    const line = blackRow(lum, w, h);
    // Grotere witruimte = einde van een barcode. Twee maten: klein (iets ernaast hoort er niet bij)
    // en groot (een barcode van dichtbij heeft brede strepen en spaties).
    const gaps = [Math.max(16, Math.round(w / 24)), Math.max(24, Math.round(w / 12))];
    let row = new ZX.BitArray(w);
    const hits = [];
    const edges = [];
    const tried = new Set();
    const decode = (y, a, b, gap) => {
      // Met de witruimte errond: sommige lezers willen die zien (rust vóór en na de code).
      const from = Math.max(0, a - gap), to = Math.min(w, b + gap), len = to - from;
      if (tried.has(a + ',' + b)) return; // zelfde stuk al geprobeerd
      tried.add(a + ',' + b);
      const seg = new ZX.BitArray(len);
      for (let k = 0; k < len; k++) if (row.get(from + k)) seg.set(reverse ? len - 1 - k : k);
      try {
        const r = oned.decodeRow(y, seg, hints);
        const pts = r.getResultPoints().map((p) => from + (reverse ? len - 1 - p.getX() : p.getX()));
        const text = r.getText();
        if (text && text.length >= 3 && !hits.some((t) => t.y === y && t.text === text)) hits.push({ text, y, x1: Math.min(...pts), x2: Math.max(...pts) });
      } catch { /* geen code in dit stuk */ }
    };
    for (let y = step >> 1; y < h; y += step) {
      line(y, row);
      edges.length = 0;
      for (let x = row.getNextSet(0); x < w;) {
        const e = row.getNextUnset(x);
        edges.push(x, e);
        if (e >= w) break;
        x = row.getNextSet(e);
      }
      tried.clear();
      for (const gap of gaps) {
        let s = 0;
        for (let i = 1; i <= edges.length; i++) {
          if (i < edges.length && edges[i] - edges[i - 1] <= gap) continue;
          if (i - s >= 20) decode(y, edges[s], edges[i - 1], gap); // minstens 10 strepen
          s = i;
        }
      }
    }
    oned.reset();
    // Lijnen met dezelfde code die vlak onder elkaar liggen = één barcode. Minstens twee lijnen: één losse lijn kan toeval zijn.
    const groups = [];
    for (const t of hits) {
      const g = groups.find((x) => x.text === t.text && t.y - x.y2 <= step * 4 && t.x1 < x.x2 && t.x2 > x.x1);
      if (g) { g.y2 = t.y; g.x1 = Math.min(g.x1, t.x1); g.x2 = Math.max(g.x2, t.x2); g.n++; }
      else groups.push({ text: t.text, y1: t.y, y2: t.y, x1: t.x1, x2: t.x2, n: 1 });
    }
    return groups.filter((g) => g.n >= 2).map((g) => ({ text: g.text, x: g.x1, y: g.y1 - step, w: g.x2 - g.x1, h: g.y2 - g.y1 + 2 * step }));
  }

  /** Beeld 90° gedraaid (gespiegeld over de diagonaal): voor streepjescodes die rechtop staan. */
  function transpose(lum, w, h) {
    const t = new Uint8ClampedArray(w * h);
    for (let y = 0; y < h; y++) for (let x = 0, i = y * w; x < w; x++, i++) t[x * h + y] = lum[i];
    return t;
  }

  return {
    native: false,
    async read(source, crop, kinds) {
      const found = [];
      const k = turn++;
      if (kinds.linear) {
        const scale = Math.min(1, MAX_SIDE / Math.max(crop.w, crop.h));
        const w = Math.round(crop.w * scale), h = Math.round(crop.h * scale);
        canvas.width = w; canvas.height = h;
        ctx.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, w, h);
        const rgba = ctx.getImageData(0, 0, w, h).data;
        const lum = new Uint8ClampedArray(w * h);
        for (let i = 0, j = 0; j < lum.length; i += 4, j++) lum[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
        // Liggend lezen we elk beeld (zo staat een label meestal); om het andere beeld ondersteboven,
        // en om de twee beelden ook rechtopstaand (beide richtingen om beurten).
        const back = (b) => ({ x: crop.x + b.x / scale, y: crop.y + b.y / scale, w: b.w / scale, h: b.h / scale });
        for (const b of rows(lum, w, h, k % 2 === 1)) found.push({ ...back(b), text: b.text, kind: 'linear' });
        if (k % 2 === 0) {
          const t = transpose(lum, w, h);
          for (const b of rows(t, h, w, k % 4 === 2)) found.push({ ...back({ x: b.y, y: b.x, w: b.h, h: b.w }), text: b.text, kind: 'linear' });
        }
      }
      // 2D-codes om beurten (QR, Data Matrix), op een kleiner beeld.
      const twoD = [kinds.qr && 'qr', kinds.matrix && 'matrix'].filter(Boolean);
      if (twoD.length) {
        const which = twoD[k % twoD.length];
        const scale = Math.min(1, MAX_2D / Math.max(crop.w, crop.h));
        const w = Math.round(crop.w * scale), h = Math.round(crop.h * scale);
        small.width = w; small.height = h;
        sctx.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, w, h);
        const img = sctx.getImageData(0, 0, w, h);
        const pts = (list) => {
          const xs = list.map((p) => p.x), ys = list.map((p) => p.y);
          const x1 = Math.min(...xs), y1 = Math.min(...ys);
          return { x: crop.x + x1 / scale, y: crop.y + y1 / scale, w: (Math.max(...xs) - x1) / scale, h: (Math.max(...ys) - y1) / scale };
        };
        if (which === 'qr') {
          jsQR ??= await loadScript('jsQR.js', 'jsQR');
          const r = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
          if (r?.data) {
            const l = r.location;
            found.push({ text: r.data, kind: 'qr', ...pts([l.topLeftCorner, l.topRightCorner, l.bottomLeftCorner, l.bottomRightCorner]) });
          }
        } else {
          const lum = new Uint8ClampedArray(w * h);
          for (let i = 0, j = 0; j < lum.length; i += 4, j++) lum[j] = (img.data[i] * 77 + img.data[i + 1] * 150 + img.data[i + 2] * 29) >> 8;
          // De Data Matrix-lezer zoekt maar één code en raakt soms in de war door wat errond staat: om beurten ook enkel het midden.
          const mid = (k >> 1) % 2 === 1;
          const [mx, my, mw, mh] = mid ? [w >> 2, h >> 2, w >> 1, h >> 1] : [0, 0, w, h];
          try {
            const src = new ZX.RGBLuminanceSource(lum, w, h);
            const r = matrix.decode(new ZX.BinaryBitmap(new ZX.HybridBinarizer(mid ? src.crop(mx, my, mw, mh) : src)));
            const p = r.getResultPoints().map((q) => ({ x: mx + q.getX(), y: my + q.getY() }));
            if (r.getText() && p.length) found.push({ text: r.getText(), kind: 'matrix', ...pts(p) });
          } catch { /* geen Data Matrix */ }
        }
      }
      // Dezelfde code op dezelfde plaats twee keer gevonden (liggend én rechtop): één keer.
      const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      return found.filter((c, i) => found.findIndex((d) => d.text === c.text && overlap(c, d)) === i);
    },
  };
}

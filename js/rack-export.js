// ---- Racks delen als afbeelding of PDF (sinds 1.35)
// Per rack: kop met klant en rack, voor- en achterkant naast elkaar, en een lijst met alles in het rack (U, kant,
// toestel, merk/model, IP, serienummer, patchpunt). Bedoeld voor de oplevering, dus altijd in lichte kleuren.
// PDF: A4 staand, één blad per rack (met vervolgbladen als de lijst lang is). Afbeelding: alle racks onder elkaar.
import { buildPdf, canvasBlob } from './files.js';
import { TYPES, sideOn, facesOf, topOf, rangeLabel, uLabel, freeU, faceLabel } from './racks.js';
import { portUsed, panelName } from './clients.js';
import { elInfo, shelfItems, linksOf, switchPortsOpt } from './screens/racks.js';
import { rackArt, artImage } from './rack-art.js';

const W = 1240; // A4 aan 150 dpi
const PAGE_H = 1754;
const M = 70;
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const MONO = 'ui-monospace, Menlo, Consolas, monospace';
const C = {
  text: '#191d1f', sub: '#455663', faint: '#7a8790', line: '#c5d0d6', accent: '#207088', frame: '#2b3237', rail: '#3a454c', railText: '#d5dde2',
  slot: '#f6f8f9', slotLine: '#e3e8eb', red: '#c42b30',
  fill: { device: '#e3f1f6', panel: '#e7ebee', shelf: '#fdf3e1', blank: '#eef1f3', cable: '#eef1f3', power: '#fbebec', other: '#eef2f4' },
  edge: { device: '#207088', panel: '#64727d', shelf: '#a86400', blank: '#9aa6ad', cable: '#64727d', power: '#c42b30', other: '#64727d' },
};
const RAIL = 34;
const FACE_W = 330; // breedte van de binnenkant van een rack
const ROW = 30; // regel in de lijst
const COLS = [['U', 80], ['Kant', 150], ['Element', 250], ['Merk / model', 220], ['IP-adres', 150], ['Serienummer', 150], ['Patch', 0]];

const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
const stamp = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const join = (...p) => p.filter((x) => x && String(x).trim()).join(' · ');
const safe = (t) => (t || 'Rack').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

/** Tekst inkorten tot hij in [max] px past. */
function fit(ctx, text, max) {
  const t = String(text ?? '');
  if (max <= 0) return '';
  if (ctx.measureText(t).width <= max) return t;
  let lo = 0;
  let hi = t.length;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx.measureText(t.slice(0, mid) + '…').width <= max) lo = mid; else hi = mid - 1; }
  return lo ? t.slice(0, lo) + '…' : '';
}

let hatchCache = null;
function hatch(ctx) {
  if (hatchCache) return hatchCache;
  const c = document.createElement('canvas');
  c.width = 10; c.height = 10;
  const x = c.getContext('2d');
  x.fillStyle = '#f1f3f5'; x.fillRect(0, 0, 10, 10);
  x.strokeStyle = '#cdd5da'; x.lineWidth = 1.4;
  x.beginPath(); x.moveTo(0, 10); x.lineTo(10, 0); x.stroke();
  hatchCache = ctx.createPattern(c, 'repeat');
  return hatchCache;
}

/** Regels van de lijst onder de tekening: van boven naar onder, voorkant voor achterkant; toestellen op een plank eronder. */
function listRows(rack, byId) {
  const out = [];
  const items = [...rack.items].sort((a, b) => topOf(b) - topOf(a) || (a.face === 'back') - (b.face === 'back') || (a.w === 'right') - (b.w === 'right'));
  for (const e of items) {
    const info = elInfo(e, byId, null);
    const r = info.row;
    const side = faceLabel(e.face) + (e.w !== 'full' ? (e.w === 'left' ? ', links' : ', rechts') : '');
    if (e.type === 'device' && r) {
      out.push([rangeLabel(rack, e), side, info.title, info.what || '', r.ip, r.serial, r.patch]);
    } else if (e.type === 'panel' && r) {
      out.push([rangeLabel(rack, e), side, panelName(r), `${r.size} poorten`, '', '', r.prefix ? `${r.prefix}1–${r.prefix}${r.size}` : '']);
    } else {
      out.push([rangeLabel(rack, e), side, info.title, info.missing ? '' : TYPES[e.type].label, '', '', '']);
    }
    if (e.type === 'shelf') {
      for (const x of info.on ?? []) out.push(['', '', '↳ ' + (x.zone || [x.brand, x.model].filter(Boolean).join(' ') || 'Toestel'), [x.brand, x.model].filter(Boolean).join(' '), x.ip, x.serial, x.patch]);
    }
  }
  return out;
}

/** Eén kant van het rack tekenen vanaf (x, y) = linkerbovenhoek van de linkerrail. */
/** Afmetingen van een element op het blad. */
const elBox = (e, face, bx, y, H, rowH) => ({
  ex: bx + (sideOn(e, face) === 'right' ? FACE_W / 2 : 0) + 2,
  ew: (e.w === 'full' ? FACE_W : FACE_W / 2) - 4,
  ey: y + (H - topOf(e)) * rowH + 1.5,
  eh: e.h * rowH - 3,
});

/** Tekeningen van de elementen van een rack, al ingeladen als afbeelding: Map id → { art, img }. */
async function rackArts(rack, rows, rowH) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const links = linksOf(rows);
  const out = new Map();
  await Promise.all(rack.items.map(async (e) => {
    const info = elInfo(e, byId, links);
    if (info.missing) return;
    const { ew, eh } = elBox(e, e.face, 0, 0, rack.height, rowH);
    if (ew < 24 || eh < 6) return;
    const opt = { named: true };
    if (e.type === 'panel' && info.row) opt.ports = info.row.ports.map((_, i) => portUsed(info.row, i, links));
    const sp = switchPortsOpt(e, info);
    if (sp) opt.ports = sp;
    if (e.type === 'shelf') opt.items = shelfItems(e, info);
    if ((e.type === 'blank' || e.type === 'cable') && !e.label) opt.named = false;
    const art = rackArt(e, info.row, ew, eh, opt);
    const img = await artImage(art.svg);
    if (img) out.set(e.id, { art, img, info });
  }));
  return out;
}

/** Naam op het naamplaatje van een element met tekening. */
function drawArtText(ctx, e, a, ex, ey, ew, eh, rowH) {
  const { art, info } = a;
  const fs = Math.max(9, Math.min(17, rowH * 0.56));
  const light = art.light;
  const tx = ex + art.plate.lx;
  const max = art.plate.lw;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  if (max > 0) {
    let x = tx;
    const p = e.type === 'panel' ? info.row : null;
    if (p?.prefix) {
      ctx.font = `700 ${fs}px ${MONO}`;
      const bw = ctx.measureText(p.prefix).width + 8;
      ctx.fillStyle = '#14272F';
      ctx.fillRect(x, ey + eh / 2 - fs * 0.68, bw, fs * 1.36);
      ctx.fillStyle = '#5fd3c0';
      ctx.fillText(p.prefix, x + 4, ey + eh / 2 + 0.5);
      x += bw + 5;
    }
    const title = p ? p.name || panelName(p) : e.type === 'shelf' ? e.label || 'Shelf' : info.title;
    const sub = p ? `${info.used}/${p.size} in gebruik` : e.type === 'shelf' ? '' : info.sub;
    const two = eh >= fs * 2.6 && sub;
    ctx.fillStyle = light ? '#eef2f5' : '#1d2327';
    ctx.font = `600 ${fs}px ${FONT}`;
    ctx.fillText(fit(ctx, title, tx + max - x), x, two ? ey + eh / 2 - fs * 0.6 : ey + eh / 2 + 0.5);
    if (two) {
      ctx.fillStyle = light ? '#aab6be' : '#4c5760';
      ctx.font = `400 ${fs * 0.84}px ${FONT}`;
      ctx.fillText(fit(ctx, sub, tx + max - x), x, ey + eh / 2 + fs * 0.62);
    }
  }
  art.boxes.forEach((b) => {
    const r = info.on?.find((x) => x.id === b.id);
    if (!r || !b.lw) return;
    ctx.fillStyle = b.light ? '#e3e9ed' : '#1d2327';
    const tray = Math.max(1.5, Math.min(rowH * 0.14, 4));
    ctx.font = `600 ${b.top ? Math.min(fs * 0.82, b.top - 4) : fs * 0.82}px ${FONT}`;
    // Naam bovenaan bij een smal toestel op een hoge shelf, anders in het midden.
    ctx.fillText(fit(ctx, r.zone || join(r.brand, r.model) || 'Toestel', b.lw), ex + b.lx, b.top ? ey + 3 + b.top / 2 : ey + (eh - tray) / 2 + 0.5);
  });
}

function drawFace(ctx, rack, face, x, y, rowH, byId, links, arts) {
  const H = rack.height;
  const bx = x + RAIL;
  const bh = H * rowH;
  // Titel boven de kant.
  ctx.fillStyle = C.text;
  ctx.font = `700 22px ${FONT}`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillText(face === 'back' ? 'Achterkant' : 'Voorkant', x, y - 14);
  ctx.fillStyle = C.sub;
  ctx.font = `400 17px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(`${freeU(rack, face)}U vrij`, bx + FACE_W + RAIL, y - 14);
  // Kader en rails.
  ctx.fillStyle = C.frame;
  ctx.fillRect(x - 4, y - 4, FACE_W + 2 * RAIL + 8, bh + 8);
  ctx.fillStyle = C.rail;
  ctx.fillRect(x, y, RAIL, bh);
  ctx.fillRect(bx + FACE_W, y, RAIL, bh);
  ctx.fillStyle = C.slot;
  ctx.fillRect(bx, y, FACE_W, bh);
  // U-lijnen en nummers.
  const nf = Math.max(9, Math.min(15, rowH * 0.55));
  ctx.font = `600 ${nf}px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let u = H; u >= 1; u--) {
    const ty = y + (H - u) * rowH;
    if (u < H) { ctx.fillStyle = C.slotLine; ctx.fillRect(bx, ty, FACE_W, 1); }
    const n = uLabel(rack, u);
    if (rowH >= 12 || n % 2 === 1) { ctx.fillStyle = C.railText; ctx.fillText(String(n), x + RAIL / 2, ty + rowH / 2 + 0.5); }
  }
  // Elementen.
  for (const e of rack.items.filter((it) => facesOf(it).includes(face))) {
    const rear = e.face !== face;
    const info = elInfo(e, byId, links);
    const { ex, ew, ey, eh } = elBox(e, face, bx, y, H, rowH);
    const a = !rear && arts?.get(e.id);
    if (a) {
      ctx.drawImage(a.img, ex, ey, ew, eh);
      drawArtText(ctx, e, a, ex, ey, ew, eh, rowH);
      continue;
    }
    ctx.fillStyle = rear ? hatch(ctx) : info.missing ? '#ffffff' : C.fill[e.type];
    ctx.fillRect(ex, ey, ew, eh);
    ctx.strokeStyle = info.missing ? C.red : rear ? '#b5c0c6' : C.edge[e.type];
    ctx.lineWidth = 2;
    if (info.missing || rear) ctx.setLineDash([6, 4]);
    ctx.strokeRect(ex + 1, ey + 1, ew - 2, eh - 2);
    ctx.setLineDash([]);
    if (!rear && e.type === 'device') { ctx.fillStyle = C.edge.device; ctx.fillRect(ex, ey, 5, eh); }
    const fs = Math.max(9, Math.min(17, rowH * 0.56));
    let tx = ex + (e.type === 'device' && !rear ? 12 : 9);
    const right = ex + ew - 8;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (e.type === 'panel' && info.row && !rear) {
      const p = info.row;
      if (p.prefix) {
        ctx.font = `700 ${fs}px ${MONO}`;
        const bw = ctx.measureText(p.prefix).width + 10;
        ctx.fillStyle = C.edge.panel;
        ctx.fillRect(tx - 3, ey + eh / 2 - fs * 0.7, bw, fs * 1.4);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(p.prefix, tx + 2, ey + eh / 2 + 0.5);
        tx += bw + 6;
      }
      ctx.font = `600 ${fs}px ${FONT}`;
      ctx.fillStyle = C.text;
      const name = fit(ctx, p.name || panelName(p), Math.min(right - tx, FACE_W * 0.34));
      ctx.fillText(name, tx, ey + eh / 2 + 0.5);
      tx += ctx.measureText(name).width + 10;
      // Poorten als blokjes (groen = in gebruik).
      const perRow = Math.min(p.size, 24);
      const lines = Math.ceil(p.size / perRow);
      const pw = (right - tx) / perRow;
      const ph = Math.min(eh - 8, lines * Math.max(4, Math.min(10, (eh - 8) / lines)));
      if (pw >= 3 && rowH >= 12) {
        const cellH = ph / lines;
        p.ports.forEach((_, i) => {
          ctx.fillStyle = portUsed(p, i, links) ? '#1d7c53' : '#c5ced4';
          ctx.fillRect(tx + (i % perRow) * pw + 0.6, ey + (eh - ph) / 2 + Math.floor(i / perRow) * cellH + 0.6, pw - 1.2, cellH - 1.2);
        });
      }
      continue;
    }
    const title = info.title;
    const sub = rear ? 'vanaf de ' + faceLabel(e.face) : info.sub;
    const two = eh >= fs * 2.6 && sub;
    ctx.fillStyle = rear ? C.faint : info.missing ? C.red : C.text;
    ctx.font = `${rear ? 500 : 600} ${fs}px ${FONT}`;
    ctx.fillText(fit(ctx, title, right - tx), tx, two ? ey + eh / 2 - fs * 0.62 : ey + eh / 2 + 0.5);
    if (two) {
      ctx.fillStyle = C.sub;
      ctx.font = `400 ${fs * 0.86}px ${FONT}`;
      ctx.fillText(fit(ctx, sub, right - tx), tx, ey + eh / 2 + fs * 0.62);
    }
  }
}

/** Kop van een blad: merkstreep, klant, rack en datum. */
function drawHead(ctx, client, rack, y, more) {
  const g = ctx.createLinearGradient(M, 0, W - M, 0);
  g.addColorStop(0, '#30a9ce'); g.addColorStop(1, '#30cf8a');
  ctx.fillStyle = g;
  ctx.fillRect(M, y, W - 2 * M, 6);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.text;
  ctx.font = `700 34px ${FONT}`;
  ctx.fillText(fit(ctx, client.name || 'Project', W - 2 * M - 220), M, y + 52);
  ctx.fillStyle = C.sub;
  ctx.font = `400 20px ${FONT}`;
  ctx.fillText(fit(ctx, join(rack.name || 'Rack', rack.location, rack.height + 'U', rack.model) + (more ? ' (vervolg)' : ''), W - 2 * M), M, y + 84);
  ctx.textAlign = 'right';
  ctx.fillText(today(), W - M, y + 52);
}

/** Lijst tekenen vanaf regel [from] tot [maxY]; geeft de eerste regel terug die niet meer paste. */
function drawTable(ctx, list, from, y, maxY) {
  const widths = COLS.map(([, w]) => w);
  widths[widths.length - 1] = W - 2 * M - widths.slice(0, -1).reduce((s, w) => s + w, 0);
  const cell = (cells, ty, headRow) => {
    let cx = M;
    cells.forEach((t, i) => {
      ctx.font = headRow ? `700 16px ${FONT}` : `${i === 2 ? 600 : 400} 16px ${[0, 4, 5, 6].includes(i) ? MONO : FONT}`;
      ctx.fillStyle = headRow ? '#ffffff' : i === 1 ? C.sub : C.text;
      ctx.fillText(fit(ctx, t ?? '', widths[i] - 14), cx + 8, ty + ROW / 2 + 1);
      cx += widths[i];
    });
  };
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.accent;
  ctx.fillRect(M, y, W - 2 * M, ROW + 2);
  cell(COLS.map(([l]) => l), y + 1, true);
  let ty = y + ROW + 2;
  let i = from;
  for (; i < list.length && ty + ROW <= maxY; i++) {
    if ((i - from) % 2 === 1) { ctx.fillStyle = '#f2f6f8'; ctx.fillRect(M, ty, W - 2 * M, ROW); }
    cell(list[i], ty, false);
    ty += ROW;
  }
  ctx.fillStyle = C.line;
  ctx.fillRect(M, ty, W - 2 * M, 1);
  return i;
}

/** Plaats en U-hoogte van de tekening voor een rack, met [room] = hoeveel plaats er onder de kop is. */
function layout(rack, listLen, room) {
  const tableMin = (n) => (Math.min(n + 1, 30) * ROW) + 60;
  const rowH = Math.max(12, Math.min(28, Math.floor((room - 50 - tableMin(listLen)) / rack.height)));
  return { rowH, drawH: 50 + rack.height * rowH + 8 };
}

function drawRack(ctx, rack, rows, y0, rowH, arts) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const links = linksOf(rows);
  const total = 2 * (FACE_W + 2 * RAIL) + 70;
  const x0 = (W - total) / 2;
  drawFace(ctx, rack, 'front', x0, y0 + 50, rowH, byId, links, arts);
  drawFace(ctx, rack, 'back', x0 + FACE_W + 2 * RAIL + 70, y0 + 50, rowH, byId, links, arts);
}

function blank(h) {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, h);
  return { canvas, ctx };
}

/** PDF: per rack een A4-blad (plus vervolgbladen voor een lange lijst). */
export async function rackPdf(client, racks, rows, withArt = true) {
  try {
    return await makePdf(client, racks, rows, withArt);
  } catch (err) {
    // Lukt het niet met de tekeningen (oudere browsers), dan zonder.
    if (withArt) return makePdf(client, racks, rows, false);
    throw err;
  }
}

async function makePdf(client, racks, rows, withArt) {
  const pages = [];
  for (const rack of racks) {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const list = listRows(rack, byId);
    let { canvas, ctx } = blank(PAGE_H);
    drawHead(ctx, client, rack, M - 20, false);
    const top = M + 100;
    const { rowH, drawH } = layout(rack, list.length, PAGE_H - top - M);
    drawRack(ctx, rack, rows, top, rowH, withArt ? await rackArts(rack, rows, rowH) : null);
    let next = list.length ? drawTable(ctx, list, 0, top + drawH + 40, PAGE_H - M) : 0;
    if (!list.length) { ctx.fillStyle = C.sub; ctx.font = `400 18px ${FONT}`; ctx.textAlign = 'left'; ctx.fillText('Nog niets in dit rack.', M, top + drawH + 60); }
    pages.push({ jpg: new Uint8Array(await (await canvasBlob(canvas, 'image/jpeg', 0.9)).arrayBuffer()), w: W, h: PAGE_H });
    while (next < list.length) {
      ({ canvas, ctx } = blank(PAGE_H));
      drawHead(ctx, client, rack, M - 20, true);
      next = drawTable(ctx, list, next, M + 110, PAGE_H - M);
      pages.push({ jpg: new Uint8Array(await (await canvasBlob(canvas, 'image/jpeg', 0.9)).arrayBuffer()), w: W, h: PAGE_H });
    }
  }
  const name = racks.length === 1 ? `${safe(client.name)} ${safe(racks[0].name)} ${stamp()}.pdf` : `${safe(client.name)} racks ${stamp()}.pdf`;
  return new File([buildPdf(pages)], name, { type: 'application/pdf' });
}

/** Afbeelding: alle gekozen racks onder elkaar, elk met de volledige lijst. */
export async function rackPng(client, racks, rows, withArt = true) {
  try {
    return await makePng(client, racks, rows, withArt);
  } catch (err) {
    if (withArt) return makePng(client, racks, rows, false);
    throw err;
  }
}

async function makePng(client, racks, rows, withArt) {
  const parts = racks.map((rack) => {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const list = listRows(rack, byId);
    const rowH = Math.max(12, Math.min(26, Math.floor(1100 / rack.height)));
    const drawH = 50 + rack.height * rowH + 8;
    const height = 100 + drawH + 40 + (list.length ? (list.length + 1) * ROW + 10 : 40) + 50;
    return { rack, list, rowH, drawH, height };
  });
  const totalH = parts.reduce((s, p) => s + p.height, 0) + M;
  // Heel lange afbeeldingen lukken niet op elk toestel: dan kleiner tekenen.
  const scale = Math.min(1, Math.sqrt(15e6 / (W * totalH)), 16000 / totalH);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * scale); canvas.height = Math.round(totalH * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, totalH);
  let y = M - 20;
  for (const p of parts) {
    drawHead(ctx, client, p.rack, y, false);
    drawRack(ctx, p.rack, rows, y + 120, p.rowH, withArt ? await rackArts(p.rack, rows, p.rowH) : null);
    const ty = y + 120 + p.drawH + 40;
    if (p.list.length) drawTable(ctx, p.list, 0, ty, Infinity);
    else { ctx.fillStyle = C.sub; ctx.font = `400 18px ${FONT}`; ctx.textAlign = 'left'; ctx.fillText('Nog niets in dit rack.', M, ty + 20); }
    y += p.height;
  }
  const blob = await canvasBlob(canvas, 'image/png');
  const name = racks.length === 1 ? `${safe(client.name)} ${safe(racks[0].name)} ${stamp()}.png` : `${safe(client.name)} racks ${stamp()}.png`;
  return new File([blob], name, { type: 'image/png' });
}

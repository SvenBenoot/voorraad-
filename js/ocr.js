// ---- Tekst lezen (OCR) voor de Scanner
// Voor serienummers zonder barcode: een foto (enkel in het geheugen, nooit in de fotobibliotheek bewaard)
// wordt op het toestel zelf gelezen met Tesseract (lib/tesseract, Engels taalmodel). Geen online dienst.
// De bestanden (± 7 MB) worden pas geladen als je de eerste keer tekst leest; daarna bewaart sw.js ze apart.
import { loadScript } from './scanner.js';

let workerPromise = null;

function lib(file) {
  return new URL('../lib/tesseract/' + file, import.meta.url).href;
}

async function worker() {
  workerPromise ??= (async () => {
    const T = await loadScript('tesseract/tesseract.min.js', 'Tesseract');
    const w = await T.createWorker('eng', 1, {
      workerPath: lib('worker.min.js'),
      corePath: lib(''),
      langPath: lib(''),
      workerBlobURL: false,
      gzip: true,
      cacheMethod: 'none', // het taalmodel zit al in de cache van de app (sw.js), niet nog eens apart bewaren
    });
    await w.setParameters({
      tessedit_pageseg_mode: '11', // losse tekst zoals op een label, geen bladspiegel
      // Zwart/wit per stukje beeld (Sauvola) i.p.v. één drempel voor alles: schaduw, weinig licht of
      // een glimmend label maken dan geen halve woorden meer (getest op testfoto's: duidelijk beter).
      thresholding_method: '2',
    });
    return w;
  })();
  try {
    return await workerPromise;
  } catch (e) {
    workerPromise = null; // volgende keer opnieuw proberen (bv. zonder internet de eerste keer)
    throw e;
  }
}

/** Alvast laden (bv. als je op Tekst tikt), zodat het lezen daarna sneller gaat. */
export function warmUp() { worker().catch(() => {}); }

// Snelle proef op klein formaat om te zien hoe de tekst staat (rechtop, gedraaid of ondersteboven).
const QUICK = 1000;
const GOOD = 15; // zoveel goed gelezen tekens = juiste draaiing gevonden

/** [img] verkleind tot [max] en [rot] graden gedraaid (rechtsom) op een canvas. */
function draw(img, max, rot) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const sc = Math.min(1, max / Math.max(iw, ih));
  const w = Math.round(iw * sc), h = Math.round(ih * sc);
  const side = rot % 180 !== 0;
  const c = document.createElement('canvas');
  c.width = side ? h : w; c.height = side ? w : h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  return c;
}

/** Hoeveel tekens Tesseract met zekerheid las: hoog = de tekst staat in deze draaiing goed. */
function score(words) {
  return words.reduce((n, w) => n + (w.conf >= 60 ? w.text.length : 0), 0);
}

/**
 * Een foto lezen. Ligt de tekst gedraaid (label zijdelings of ondersteboven gefotografeerd), dan wordt de foto
 * eerst rechtgezet; Tesseract leest enkel rechtopstaande tekst.
 * Geeft { canvas, words }: [canvas] = de foto zoals gelezen (rechtgezet, max [max] px), woorden met hun plaats daarop.
 */
export async function readImage(img, max) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const small = Math.max(iw, ih) <= QUICK;
  let best = null;
  for (const rot of [0, 90, 270, 180]) {
    const canvas = draw(img, QUICK, rot);
    const words = await readText(canvas);
    const s = score(words);
    if (!best || s > best.s) best = { rot, s, canvas, words };
    if (s >= GOOD) break;
  }
  if (small) return { canvas: best.canvas, words: best.words, rot: best.rot };
  const canvas = draw(img, max, best.rot);
  return { canvas, words: await readText(canvas), rot: best.rot };
}

/** Geeft de woorden met hun plaats in [canvas]: [{ text, line, x, y, w, h, conf, likely }] ([line] = de hele regel). */
export async function readText(canvas) {
  const w = await worker();
  const { data } = await w.recognize(canvas, {}, { blocks: true, text: false });
  const words = [];
  for (const b of data.blocks ?? []) {
    for (const p of b.paragraphs) {
      for (const l of p.lines) {
        const line = l.text.replace(/\s+/g, ' ').trim();
        for (const wd of l.words) {
          const text = wd.text.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
          if (text.length < 3 || wd.confidence < 5) continue; // lage drempel: liever een woord te veel dan het nummer missen
          const { x0, y0, x1, y1 } = wd.bbox;
          // Waarschijnlijk een nummer: cijfers erin (en geen gewoon woord).
          const likely = /\d/.test(text) && text.length >= 4;
          words.push({ text, line, x: x0, y: y0, w: x1 - x0, h: y1 - y0, conf: wd.confidence, likely });
        }
      }
    }
  }
  return words;
}

/** Werker stoppen als je de Scanner verlaat (geheugen vrijmaken). */
export async function stopOcr() {
  const p = workerPromise;
  workerPromise = null;
  try { (await p)?.terminate(); } catch { /* niet erg */ }
}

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

/** Geeft de woorden met hun plaats in [canvas]: [{ text, line, x, y, w, h, likely }] ([line] = de hele regel). */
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
          words.push({ text, line, x: x0, y: y0, w: x1 - x0, h: y1 - y0, likely });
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

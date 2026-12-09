// ---- Projecten: één project als Excel-bestand
// Zelfde tabbladen als het sjabloon (Overzicht, Netwerk, Inventaris, Patchlijst, Frequenties), om door te sturen
// of af te drukken. Enkel uitvoer: de app leest zo'n bestand niet in.
import { zipSync, strToU8 } from '../lib/fflate.js';
import { store } from './store.js';
import { MARKETS, KINDS, CLIENT_GROUPS, SORTS, rowsOf, issueOf, patchMap, portLabel, panelName, rowName, switchOf, switchName, switchLocOf } from './clients.js';
import { TYPES, topOf, rangeLabel, faceLabel } from './racks.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]))
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

/** Kolomletter: 0 → A, 25 → Z, 26 → AA. */
const col = (i) => (i < 26 ? String.fromCharCode(65 + i) : col(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));

// Stijlen: 0 gewoon, 1 kopregel (wit op petrol), 2 titel (vet, groter), 3 vet.
const S = { head: 1, title: 2, bold: 3 };

/**
 * Eén werkblad. [rows] = lijst van regels; een regel is een lijst van cellen (tekst, of { v, s } met een stijl).
 * [widths] = kolombreedtes. [freeze] = aantal regels bovenaan vast.
 */
function sheetXml(rows, widths, freeze = 0) {
  const body = rows.map((cells, r) => `<row r="${r + 1}">${cells.map((c, i) => {
    const { v, s = 0 } = c && typeof c === 'object' ? c : { v: c };
    if (v == null || v === '') return s ? `<c r="${col(i)}${r + 1}" s="${s}"/>` : '';
    return `<c r="${col(i)}${r + 1}" t="inlineStr"${s ? ` s="${s}"` : ''}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  }).join('')}</row>`).join('');
  const pane = freeze ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${freeze}" topLeftCell="A${freeze + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : '';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + pane
    + '<cols>' + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>'
    + `<sheetData>${body}</sheetData></worksheet>`;
}

const head = (labels) => labels.map((v) => ({ v, s: S.head }));
const sorted = (kind, list) => [...list].sort(SORTS[kind][0].cmp);

/** Bestand met de tabbladen van één project. */
export function clientXlsx(c) {
  const d = store.data;
  const title = (t) => [{ v: t, s: S.title }];

  // Overzicht: label en waarde, in dezelfde groepen als in de app.
  const over = [title(c.name), []];
  const add = (label, v) => { if (v) over.push([{ v: label, s: S.bold }, v]); };
  for (const g of CLIENT_GROUPS) {
    const filled = g.fields.filter((f) => c[f.key]);
    if (!filled.length) continue;
    over.push([{ v: g.title, s: S.head }, { v: '', s: S.head }]);
    for (const f of filled) add(f.label, c[f.key]);
    over.push([]);
  }
  over.push([{ v: 'Project', s: S.head }, { v: '', s: S.head }]);
  add('Soort', MARKETS.find((m) => m.key === c.market)?.label ?? '');
  add('Datum installatie', c.installDate ? c.installDate.split('-').reverse().join('/') : '');
  add('Status', c.done ? 'Opgeleverd' : 'Lopend');
  add('Opmerkingen', c.note);

  const table = (kind, extra = []) => {
    const fields = KINDS[kind].groups.flatMap((g) => g.fields);
    return { fields, labels: [...fields.map((f) => f.label), ...extra] };
  };

  // Netwerk: de VLAN's.
  const vl = table('vlan');
  const net = [title(c.name + " · VLAN's"), head(vl.labels),
    ...sorted('vlan', rowsOf(d, c.id, 'vlan')).map((r) => vl.fields.map((f) => r[f.key]))];

  // Inventaris: alle toestellen in de kolomvolgorde van het sjabloon, met systeem, "niet door ons geleverd" en issue erbij.
  const devLabels = ['Verdieping', 'Fysieke locatie', 'Zone / toestel', 'Systeem', 'Merk', 'Model', 'Serienummer', 'Niet door ons geleverd',
    'IP-adres', 'MAC-adres', 'Patchpunt', 'Switch', 'Poort', 'Switchlocatie', 'Projectfase', 'Opmerkingen', 'Issue'];
  const all = rowsOf(d, c.id);
  // Switch en switchlocatie: van de gekoppelde switch (altijd actueel), anders zoals ingevuld.
  const devRow = (r) => {
    const sw = switchOf(all, r);
    return [r.floor, r.room, r.zone, r.system, r.brand, r.model, r.serial, r.notOurs ? 'Ja' : '', r.ip, r.mac, r.patch,
      sw ? switchName(sw) : r.switch, r.port, sw ? switchLocOf(all, sw) : r.switchLoc, r.phase, r.note, issueOf(r.issue)?.label ?? ''];
  };
  const inv = [title(c.name + ' · Inventaris'), head(devLabels), ...sorted('device', rowsOf(d, c.id, 'device')).map(devRow)];

  // Patchlijst: per patchlat een blok met alle poorten (A1, A2…) en het toestel op dat patchpunt.
  const patch = [title(c.name + ' · Patch panels')];
  const links = patchMap(rowsOf(d, c.id));
  const panels = rowsOf(d, c.id, 'panel').sort((a, b) => (a.prefix || '~').localeCompare(b.prefix || '~') || SORTS.panel[0].cmp(a, b));
  for (const p of panels) {
    const name = p.prefix && p.name ? `Patch panel ${p.prefix} · ${p.name}` : panelName(p);
    patch.push([], [{ v: [name, p.location].filter(Boolean).join(' · '), s: S.bold }], head(['Patchpunt', 'Omschrijving', 'Toestel']));
    p.ports.forEach((x, i) => {
      const dev = p.prefix ? links.get(portLabel(p, i)) : null;
      patch.push([portLabel(p, i), x.desc, [dev && rowName(dev), x.device].filter(Boolean).join(' · ')]);
    });
  }

  // Racks (sinds 1.35): per rack een blok met alles erin, van boven naar onder.
  const byId = new Map(rowsOf(d, c.id).map((r) => [r.id, r]));
  const racks = rowsOf(d, c.id, 'rack').sort(SORTS.rack[0].cmp);
  const rk = [title(c.name + ' · Racks')];
  const what = (r) => [r.brand, r.model].filter(Boolean).join(' ');
  for (const r of racks) {
    rk.push([], [{ v: [r.name || 'Rack', r.location, r.height + 'U', r.model].filter(Boolean).join(' · '), s: S.bold }],
      head(['U', 'Kant', 'Soort', 'Element', 'Merk / model', 'Serienummer', 'IP-adres', 'Patchpunt']));
    const items = [...r.items].sort((a, b) => topOf(b) - topOf(a) || (a.face === 'back') - (b.face === 'back'));
    for (const e of items) {
      const x = byId.get(e.ref);
      const side = faceLabel(e.face) + (e.depth ? ', full depth' : '') + (e.w === 'left' ? ', links' : e.w === 'right' ? ', rechts' : '');
      const name = e.type === 'device' ? (x ? x.zone || what(x) || x.room || 'Toestel' : 'Verwijderd toestel')
        : e.type === 'panel' ? (x ? panelName(x) : 'Verwijderd patch panel') : e.label || TYPES[e.type].label;
      rk.push([rangeLabel(r, e), side, TYPES[e.type].label, name, e.type === 'device' && x ? what(x) : e.type === 'panel' && x ? x.size + ' poorten' : '',
        e.type === 'device' ? x?.serial ?? '' : '', e.type === 'device' ? x?.ip ?? '' : '', e.type === 'device' ? x?.patch ?? '' : x?.prefix ? `${x.prefix}1–${x.prefix}${x.size}` : '']);
      for (const id of e.refs ?? []) {
        const y = byId.get(id);
        if (y) rk.push(['', '', 'Op de shelf', y.zone || what(y) || 'Toestel', what(y), y.serial, y.ip, y.patch]);
      }
    }
    if (!items.length) rk.push(['', 'Nog leeg']);
  }

  const fq = table('freq');
  const freq = [title(c.name + ' · Frequenties'), head(fq.labels),
    ...sorted('freq', rowsOf(d, c.id, 'freq')).map((r) => fq.fields.map((f) => r[f.key]))];

  const sheets = [
    ['Overzicht', sheetXml(over, [24, 48])],
    ['Netwerk', sheetXml(net, [18, 10, 22, 18, 18, 18, 22, 36], 2)],
    ['Inventaris', sheetXml(inv, [14, 20, 22, 18, 14, 18, 22, 12, 16, 20, 12, 16, 8, 20, 14, 36, 12], 2)],
    ['Patch panels', sheetXml(patch, [10, 36, 30])],
    ...(racks.length ? [['Racks', sheetXml(rk, [10, 22, 14, 30, 24, 20, 16, 12])]] : []),
    ['Frequenties', sheetXml(freq, [20, 14, 18, 16, 10, 10, 36], 2)],
  ];

  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n')}
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>${sheets.map(([n], i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>
</workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('\n')}
<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
    'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF207088"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`,
  };
  sheets.forEach(([, xml], i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = xml; });
  const zipped = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
  const now = new Date();
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const safe = (c.name || 'Project').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return new File([zipped], `${safe} ${day}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

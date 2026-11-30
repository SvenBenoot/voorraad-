// ---- Keuzescherm
// Na het inloggen (en telkens je de app opent): kiezen tussen de inventaris, de taken, de projecten, de afmetingen en de scanner.
// Onderaan wat binnenkort moet gebeuren, zodat je dat meteen ziet.
// Lang drukken op een tegel = verslepen naar een andere plaats (gsm en pc); de volgorde gaat mee naar je andere toestellen.
import { html, useState, useRef, useEffect } from '../../lib/preact-htm.js';
import { GradientIcon } from '../icons.js';
import { store, needsRestock, liveProjects, liveDevices, daysUntil, sortTasks, moduleOrder } from '../store.js';
import { useData, BrandBar, IconButton, plural, useDesktop } from '../ui.js';
import { go } from '../router.js';
import { SyncButton, SyncDialog } from '../cloud-card.js';
import { projectStats, NoteRow, chev } from '../projects-ui.js';
import { liveClients } from '../clients.js';

function greeting() {
  const h = new Date().getHours();
  return h < 6 ? 'Goeienacht' : h < 12 ? 'Goeiemorgen' : h < 18 ? 'Goeiemiddag' : 'Goeieavond';
}

function ModuleCard({ icon, title, lines, onClick, cardRef, onPointerDown, lifted, style }) {
  return html`<button type="button" ref=${cardRef} class=${'module-card' + (lifted ? ' lifted' : '')} style=${style}
    onClick=${onClick} onPointerDown=${onPointerDown} onContextMenu=${(e) => e.preventDefault()}>
    <span class="module-icon"><${GradientIcon} name=${icon} size=${34} /></span>
    <span class="module-body">
      <span class="module-title">${title}</span>
      ${lines.map((l, i) => html`<span key=${i} class=${'module-line' + (l.tone ? ' tone-text-' + l.tone : '')}>${l.text}</span>`)}
    </span>
    ${chev}
  </button>`;
}

// ---- tegels verslepen
// Lang drukken (zonder te bewegen) tilt de tegel op; daarna volgt hij je vinger of muis en schuiven de andere opzij.
// Bewegen vóór het optillen = gewoon scrollen. Loslaten zet de tegel op zijn nieuwe plaats en bewaart de volgorde.
const HOLD_MS = 450;
const SLOP = 8;

function ModuleGrid({ cards }) {
  const data = useData();
  const order = moduleOrder(data).filter((k) => cards[k]);
  const refs = useRef({});
  const drag = useRef(null);
  const [view, setView] = useState(null); // { key, from, to, slots, dx, dy, settling }
  const [snap, setSnap] = useState(false); // even zonder animatie, bij het echt wisselen van plaats
  const blockClick = useRef(false);
  useEffect(() => { if (snap) requestAnimationFrame(() => setSnap(false)); }, [snap]);

  // Tijdens het slepen niet laten scrollen (gsm). Moet een niet-passieve listener zijn, anders negeert de browser het.
  useEffect(() => {
    const stop = (e) => { if (drag.current?.active) e.preventDefault(); };
    window.addEventListener('touchmove', stop, { passive: false });
    return () => { window.removeEventListener('touchmove', stop); clear(); };
  }, []);

  function clear() {
    const d = drag.current;
    if (!d) return;
    clearTimeout(d.timer);
    window.removeEventListener('pointermove', d.move);
    window.removeEventListener('pointerup', d.up);
    window.removeEventListener('pointercancel', d.cancel);
    drag.current = null;
  }

  // Welke plaats ligt het dichtst bij het midden van de opgetilde tegel?
  function target(d, x, y) {
    const from = d.slots[d.from];
    const cx = from.left + from.width / 2 + x - d.x0;
    const cy = from.top + from.height / 2 + y - d.y0;
    let best = d.from;
    let dist = Infinity;
    d.slots.forEach((r, i) => {
      const v = (r.left + r.width / 2 - cx) ** 2 + (r.top + r.height / 2 - cy) ** 2;
      if (v < dist) { dist = v; best = i; }
    });
    return best;
  }

  function onPointerDown(e, key) {
    if (e.button > 0 || drag.current || view) return;
    const d = { key, id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, active: false };
    d.move = (ev) => {
      if (ev.pointerId !== d.id) return;
      d.x = ev.clientX; d.y = ev.clientY;
      if (!d.active) {
        if (Math.hypot(d.x - d.x0, d.y - d.y0) > SLOP) clear();
        return;
      }
      ev.preventDefault();
      setView({ key, from: d.from, slots: d.slots, dx: d.x - d.x0, dy: d.y - d.y0, to: target(d, d.x, d.y) });
    };
    d.up = (ev) => {
      if (ev.pointerId !== d.id) return;
      if (!d.active) { clear(); return; }
      // Na het slepen niet ook nog de tegel openen (de klik komt niet op elk toestel, dus na even vanzelf weer vrij).
      setTimeout(() => { blockClick.current = false; }, 400);
      drop(d, target(d, d.x, d.y));
    };
    d.cancel = (ev) => {
      if (ev.pointerId !== d.id) return;
      const was = d.active;
      clear();
      if (was) { setView(null); setTimeout(() => { blockClick.current = false; }, 400); }
    };
    d.timer = setTimeout(() => {
      d.active = true;
      d.slots = order.map((k) => refs.current[k].getBoundingClientRect());
      d.from = order.indexOf(key);
      blockClick.current = true;
      try { navigator.vibrate?.(10); } catch { /* niet overal */ }
      setView({ key, from: d.from, slots: d.slots, dx: d.x - d.x0, dy: d.y - d.y0, to: d.from });
    }, HOLD_MS);
    drag.current = d;
    window.addEventListener('pointermove', d.move, { passive: false });
    window.addEventListener('pointerup', d.up);
    window.addEventListener('pointercancel', d.cancel);
  }

  // Eerst de tegel naar zijn nieuwe plaats laten glijden, dan pas de volgorde echt wijzigen (geen sprong).
  function drop(d, to) {
    const { slots, from, key } = d;
    clear();
    const dx = slots[to].left - slots[from].left;
    const dy = slots[to].top - slots[from].top;
    setView({ key, from, slots, dx, dy, to, settling: true });
    setTimeout(() => {
      const next = order.filter((k) => k !== key);
      next.splice(to, 0, key);
      const full = [...next, ...moduleOrder(store.data).filter((k) => !next.includes(k))];
      setSnap(true);
      store.setModuleOrder(full).catch(() => {});
      setView(null);
    }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180);
  }

  // Waar staat elke tegel tijdens het slepen: de opgetilde volgt de vinger, de rest schuift op naar zijn voorlopige plaats.
  function styleFor(key, i) {
    if (!view) return null;
    if (key === view.key) return { transform: `translate(${view.dx}px, ${view.dy}px)${view.settling ? '' : ' scale(1.03)'}` };
    const { from, to, slots } = view;
    const j = from < to && i > from && i <= to ? i - 1 : from > to && i >= to && i < from ? i + 1 : i;
    if (j === i) return null;
    return { transform: `translate(${slots[j].left - slots[i].left}px, ${slots[j].top - slots[i].top}px)` };
  }

  return html`<div class=${'module-grid four' + (view ? ' sorting' : '') + (snap ? ' snap' : '')}>
    ${order.map((k, i) => {
      const c = cards[k];
      return html`<${ModuleCard} key=${k} icon=${c.icon} title=${c.title} lines=${c.lines}
        cardRef=${(el) => { if (el) refs.current[k] = el; }}
        lifted=${view?.key === k && !view.settling} style=${styleFor(k, i)}
        onPointerDown=${(e) => onPointerDown(e, k)}
        onClick=${() => { if (blockClick.current) { blockClick.current = false; return; } go(c.to); }} />`;
    })}
  </div>`;
}

export function StartScreen() {
  const data = useData();
  const desktop = useDesktop();
  const [syncInfo, setSyncInfo] = useState(false);

  const restock = data.items.filter(needsRestock).length;
  const active = liveProjects(data).filter((p) => !p.done);
  const stats = projectStats(data);
  const openTasks = active.reduce((s, p) => s + (stats.get(p.id)?.open ?? 0), 0);
  const overdue = active.reduce((s, p) => s + (stats.get(p.id)?.overdue ?? 0), 0);

  // Binnenkort: open taken met een deadline in de komende 7 dagen (of al voorbij), van actieve projecten.
  const names = new Map(active.map((p) => [p.id, p.name]));
  const soon = sortTasks(data.notes.filter((n) => n.task && !n.done && !n.deletedAt && n.due && names.has(n.projectId) && daysUntil(n.due) <= 7))
    .sort((a, b) => a.due.localeCompare(b.due) || b.important - a.important);
  const today = new Date().toLocaleDateString('nl-BE', { weekday: 'long', day: 'numeric', month: 'long' });

  const inventoryLines = data.items.length === 0 ? [{ text: 'Nog geen artikels' }] : [
    { text: plural(data.items.length, 'artikel', 'artikels') },
    ...(restock > 0 ? [{ text: restock + ' bijvullen', tone: 'orange' }] : [{ text: 'Alles op peil', tone: 'green' }]),
  ];
  const projectLines = active.length === 0 ? [{ text: 'Nog geen actieve lijsten' }] : [
    { text: plural(active.length, 'actieve lijst', 'actieve lijsten') },
    ...(overdue > 0 ? [{ text: overdue + ' te laat', tone: 'red' }] : openTasks > 0 ? [{ text: plural(openTasks, 'open taak', 'open taken') }] : [{ text: 'Alles afgevinkt', tone: 'green' }]),
  ];

  const clients = liveClients(data).filter((c) => !c.done);
  const live = new Set(clients.map((c) => c.id));
  const issues = data.clientRows.filter((r) => !r.deletedAt && r.kind === 'device' && r.issue === 'open' && live.has(r.clientId)).length;
  const clientLines = clients.length === 0 ? [{ text: 'Nog geen lopende projecten' }] : [
    { text: plural(clients.length, 'lopend project', 'lopende projecten') },
    ...(issues > 0 ? [{ text: plural(issues, 'open issue', 'open issues'), tone: 'red' }] : []),
  ];

  const devices = liveDevices(data);
  const tvs = devices.filter((x) => x.kind === 'tv').length;
  const deviceLines = devices.length === 0 ? [{ text: 'Nog geen toestellen' }] : [
    { text: plural(devices.length, 'toestel', 'toestellen') },
    { text: [tvs && plural(tvs, 'tv', "tv's"), devices.length - tvs && plural(devices.length - tvs, 'soundbar', 'soundbars')].filter(Boolean).join(' · ') },
  ];

  return html`<div class=${'screen scr-start' + (desktop ? ' start-desk' : '')}>
    <${BrandBar} title="Home">
      <${SyncButton} onClick=${() => setSyncInfo(true)} />
      <${IconButton} icon="i_settings" label="Instellingen" onClick=${() => go('/instellingen')} />
    <//>
    <main class="content start">
      <div class="start-head">
        <h1 class="start-title">${greeting()}</h1>
        <div class="sub">${today.charAt(0).toUpperCase() + today.slice(1)}</div>
      </div>
      <${ModuleGrid} cards=${{
        inventory: { icon: 'archive', title: 'Inventaris', lines: inventoryLines, to: '/' },
        projects: { icon: 'i_checklist', title: 'Taken', lines: projectLines, to: '/taken' },
        clients: { icon: 'apartment', title: 'Projecten', lines: clientLines, to: '/projecten' },
        sizes: { icon: 'square_foot', title: 'Afmetingen', lines: deviceLines, to: '/afmetingen' },
        scanner: { icon: 'barcode', title: 'Scanner', lines: [{ text: 'Scannen en kopiëren' }], to: '/scanner' },
      }} />
      ${soon.length > 0 && html`<section class="start-soon">
        <div class="section">Binnenkort · ${soon.length}</div>
        <div class="note-list">
          ${soon.slice(0, 6).map((n) => html`<${NoteRow} key=${n.id} note=${n} projectName=${names.get(n.projectId)}
            onOpen=${() => go('/lijst/' + n.projectId)} />`)}
        </div>
        ${soon.length > 6 && html`<p class="small faint">en nog ${soon.length - 6}</p>`}
      </section>`}
    </main>
    ${syncInfo && html`<${SyncDialog} onDismiss=${() => setSyncInfo(false)} />`}
  </div>`;
}


// ---- Startscherm
// Zoeken, filteren op categorie of "Bijvullen" en op merk, sorteren, en vegen om te wijzigen of te verwijderen.
import { html, useState } from '../../lib/preact-htm.js';
import { Icon } from '../icons.js';
import { prefs, collator, categoryOf, needsRestock, fold, SORT_MODES } from '../store.js';
import { trashItem,
  useData, usePrefs, BrandBar, IconButton, Footer, Button, SearchField, FilterChip, StatusBanner, EmptyState,
  ItemCard, SwipeRow, ConfirmDialog, SectionHeader, plural, Dialog, DialogButtons, useDesktop,
} from '../ui.js';
import { go, toStart } from '../router.js';
import { SyncButton, SyncDialog } from '../cloud-card.js';

// Zoeken, filter en merk blijven staan als je een artikel opent en terugkomt.
const kept = { query: '', filter: 'all', brand: null };
// Vegen kan enkel met een vinger: op een pc zonder aanraakscherm de uitleg niet tonen.
const touch = window.matchMedia?.('(pointer: coarse)').matches ?? true;
function useKept(key) {
  const [v, setV] = useState(kept[key]);
  return [v, (x) => { kept[key] = x; setV(x); }];
}

export function HomeScreen() {
  const data = useData();
  const p = usePrefs();
  const desktop = useDesktop(); // pc: Aanvullen en Verbruik staan in de zijbalk
  const [query, setQuery] = useKept('query');
  const [filter, setFilter] = useKept('filter');
  const [sortMenu, setSortMenu] = useState(false);
  const [brand, setBrand] = useKept('brand');
  const [brandMenu, setBrandMenu] = useState(false);
  const [askEdit, setAskEdit] = useState(null);
  const [askDelete, setAskDelete] = useState(null);
  const [syncInfo, setSyncInfo] = useState(false);

  const sort = SORT_MODES.find((m) => m.key === p.sort) ?? SORT_MODES[0];
  const activeFilter = filter === 'all' || filter === 'restock' || data.categories.some((c) => c.id === filter) ? filter : 'all';
  const restockCount = data.items.filter(needsRestock).length;
  // Merken van je eigen artikels, met hoeveel artikels elk.
  const brandCounts = new Map();
  for (const it of data.items) if (it.brand) brandCounts.set(it.brand, (brandCounts.get(it.brand) ?? 0) + 1);
  const brands = [...brandCounts.keys()].sort(collator.compare);
  const activeBrand = brand && brandCounts.has(brand) ? brand : null;
  const catOrder = Object.fromEntries(data.categories.map((c, i) => [c.id, i]));
  const words = fold(query.trim()).split(/\s+/).filter(Boolean);
  const byName = (a, b) => collator.compare(a.name, b.name);

  const shown = data.items
    .filter((it) => activeFilter === 'all' || (activeFilter === 'restock' ? needsRestock(it) : categoryOf(data, it).id === activeFilter))
    .filter((it) => !activeBrand || it.brand === activeBrand)
    .filter((it) => {
      const hay = fold(`${it.name} ${it.brand ?? ''} ${it.location} ${it.note} ${it.code} ${categoryOf(data, it).name}`);
      return words.every((w) => hay.includes(w));
    })
    .sort({
      NAME: byName,
      CATEGORY: (a, b) => (catOrder[categoryOf(data, a).id] ?? 1e9) - (catOrder[categoryOf(data, b).id] ?? 1e9) || byName(a, b),
      QUANTITY: (a, b) => a.quantity - b.quantity || byName(a, b),
      QUANTITY_DESC: (a, b) => b.quantity - a.quantity || byName(a, b),
      // Lege plaats achteraan.
      LOCATION: (a, b) => (!a.location - !b.location) || collator.compare(a.location, b.location) || byName(a, b),
      RECENT: (a, b) => b.updatedAt - a.updatedAt,
    }[sort.key]);

  const rows = [];
  shown.forEach((it, i) => {
    const cat = categoryOf(data, it);
    // Bij sorteren op categorie: kopje boven elke nieuwe categorie.
    if (sort.key === 'CATEGORY' && (i === 0 || categoryOf(data, shown[i - 1]).id !== cat.id)) {
      const n = shown.filter((x) => categoryOf(data, x).id === cat.id).length;
      rows.push(html`<${SectionHeader} key=${'kop-' + cat.id}>${cat.name} · ${n}<//>`);
    }
    rows.push(html`<${SwipeRow} key=${it.id}
      onSwiped=${() => { if (!p.swipeLearned) prefs.set({ swipeLearned: true }); }}
      onEdit=${() => setAskEdit(it)} onDelete=${() => setAskDelete(it)}>
      <${ItemCard} item=${it} category=${cat} onClick=${() => go('/artikel/' + it.id)} />
    <//>`);
  });

  return html`<div class="screen">
    <${BrandBar} title="Inventaris" many>
      <${IconButton} icon="grid_view" label="Start" onClick=${toStart} />
      <${SyncButton} onClick=${() => setSyncInfo(true)} />
      <${IconButton} icon="i_add" label="Artikel toevoegen" size=${28} onClick=${() => go('/nieuw')} />
      <${IconButton} icon="i_settings" label="Instellingen" onClick=${() => go('/instellingen')} />
    <//>
    <main class="content">
      ${!desktop && data.items.length > 0 && html`<div class="quick-row">
        <button type="button" class="quick" onClick=${() => go('/aanvullen')}>
          <${Icon} name="i_checklist" size=${22} />
          <span class="quick-body"><b>Aanvullen</b><span class=${restockCount ? 'tone-text-orange' : 'faint'}>
            ${restockCount ? plural(restockCount, 'artikel', 'artikels') + ' bijvullen' : 'Alles op voorraad'}</span></span>
        </button>
        <button type="button" class="quick" onClick=${() => go('/verbruik')}>
          <${Icon} name="i_history" size=${22} />
          <span class="quick-body"><b>Verbruik</b><span class="faint">Per dag</span></span>
        </button>
      </div>`}

      ${data.items.length > 0 && html`
        <${SearchField} value=${query} onInput=${setQuery} hint="Zoeken op naam, merk, plaats of code" />
        <div class="chip-row">
          <${FilterChip} selected=${activeFilter === 'all'} onClick=${() => setFilter('all')}>Alles · ${data.items.length}<//>
          <${FilterChip} selected=${activeFilter === 'restock'} onClick=${() => setFilter('restock')}>Bijvullen · ${restockCount}<//>
          ${data.categories.map((c) => {
            const n = data.items.filter((it) => categoryOf(data, it).id === c.id).length;
            return n > 0 && html`<${FilterChip} key=${c.id} selected=${activeFilter === c.id} onClick=${() => setFilter(c.id)}>${c.name} · ${n}<//>`;
          })}
        </div>
        <div class="list-head">
          <span class="sub">${plural(shown.length, 'artikel', 'artikels')}</span>
          ${brands.length > 0 && html`<${Button} kind="ghost" cls=${'brand-filter' + (activeBrand ? ' on' : '')} onClick=${() => setBrandMenu(true)}>
            ${activeBrand ?? 'Alle merken'}<//>`}
          <div class="menu-anchor">
            <${Button} kind="ghost" icon="i_sort" onClick=${() => setSortMenu(!sortMenu)}>Sorteren: ${sort.label}<//>
            ${sortMenu && html`
              <div class="menu-scrim" onClick=${() => setSortMenu(false)}></div>
              <div class="menu" role="menu">
                <div class="section menu-title">Sorteren op</div>
                ${SORT_MODES.map((m) => html`<button type="button" role="menuitemradio" aria-checked=${m.key === sort.key}
                  class=${'menu-item' + (m.key === sort.key ? ' on' : '')}
                  onClick=${() => { prefs.set({ sort: m.key }); setSortMenu(false); }}>
                  <${Icon} name=${m.icon} size=${20} /><span>${m.label}</span>${m.key === sort.key && html`<${Icon} name="i_check" size=${18} />`}
                </button>`)}
              </div>`}
          </div>
        </div>`}

      ${desktop && restockCount > 0 && activeFilter !== 'restock' && html`<${StatusBanner} tone="orange" icon="i_warning"
        title=${restockCount === 1 ? '1 artikel bijvullen' : `${restockCount} artikels bijvullen`}
        text="Onder de minimumvoorraad. Tik om aan te vullen."
        onClick=${() => go('/aanvullen')} />`}

      ${data.items.length === 0 ? html`<${EmptyState} title="Nog geen artikels"
          text="Tik op + om een artikel toe te voegen." />`
        : shown.length === 0 ? html`<p class="sub nothing">Niets gevonden.</p>` : null}

      ${rows}

      ${data.items.length > 0 && !p.swipeLearned && touch && html`<p class="small faint">Veeg naar rechts om te wijzigen, naar links om te verwijderen.</p>`}
    </main>
    <${Footer}>
      <${Button} kind="primary" icon="i_scan" cls="wide" onClick=${() => go('/scan')}>Scannen<//>
    <//>

    ${brandMenu && html`<${Dialog} onDismiss=${() => setBrandMenu(false)} cls="sheet">
      <div class="sheet-title">Toon merk</div>
      <div class="pick-grid">
        ${[null, ...brands].map((b) => {
          const on = (activeBrand ?? null) === b;
          return html`<button type="button" key=${b ?? '*'} class=${'pick-tile' + (on ? ' on' : '')} aria-pressed=${on}
            onClick=${() => { setBrand(b); setBrandMenu(false); }}>
            <span class="pick-name">${b ?? 'Alle merken'}</span>
            <span class="pick-sub">${b ? plural(brandCounts.get(b), 'artikel', 'artikels') : plural(data.items.length, 'artikel', 'artikels')}</span>
            ${on && html`<span class="pick-check"><${Icon} name="i_check" size=${16} /></span>`}
          </button>`;
        })}
      </div>
      <${DialogButtons}><${Button} onClick=${() => setBrandMenu(false)}>Annuleren<//><//>
    <//>`}
    ${syncInfo && html`<${SyncDialog} onDismiss=${() => setSyncInfo(false)} />`}
    ${askEdit && html`<${ConfirmDialog} icon="i_edit" title=${askEdit.name + ' wijzigen?'}
      confirmLabel="Wijzigen" onConfirm=${() => { const id = askEdit.id; setAskEdit(null); go('/wijzigen/' + id); }}
      onDismiss=${() => setAskEdit(null)} />`}
    ${askDelete && html`<${ConfirmDialog} kind="danger" icon="i_delete" title=${askDelete.name + ' verwijderen?'}
      text="Je vindt het 30 dagen terug in de prullenmand."
      confirmLabel="Verwijderen" onConfirm=${() => { trashItem(askDelete); setAskDelete(null); }}
      onDismiss=${() => setAskDelete(null)} />`}
  </div>`;
}

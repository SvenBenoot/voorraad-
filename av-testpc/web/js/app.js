// ---- AV Testpc dashboard
import { html, render, useEffect, useState } from '../lib/preact-htm.js';
import { api, on, post, act, useLive, localStorageSet, toast } from './api.js';
import { Icon, IBtn, Sheet, Toasts, Btn, Dot } from './ui.js';
import { LogoMark } from './graphics.js';
import { snapshotUrl } from './shell.js';
import { HomeScreen } from './screens/home.js';
import { DisplayScreen } from './screens/display.js';
import { AudioScreen } from './screens/audio.js';
import { NetworkScreen } from './screens/network.js';
import { DanteScreen } from './screens/dante.js';
import { MediaScreen } from './screens/media.js';
import { SystemScreen } from './screens/system.js';
import { ReportScreen, LogScreen } from './screens/report.js';

export const NAV = [
  { path: '', label: 'Overzicht', icon: 'layout-dashboard', tint: '', screen: HomeScreen },
  { path: 'beeld', label: 'Beeld', icon: 'monitor', tint: 'display', screen: DisplayScreen },
  { path: 'audio', label: 'Audio', icon: 'audio-lines', tint: 'audio', screen: AudioScreen },
  { path: 'netwerk', label: 'Netwerk', icon: 'network', tint: 'network', screen: NetworkScreen },
  { path: 'dante', label: 'Dante', icon: 'waypoints', tint: 'dante', screen: DanteScreen },
  { path: 'media', label: 'Media', icon: 'film', tint: 'media', screen: MediaScreen, group: 'Beheer' },
  { path: 'systeem', label: 'Systeem', icon: 'cpu', tint: 'system', screen: SystemScreen, group: 'Beheer' },
  { path: 'rapport', label: 'Rapport', icon: 'file-text', tint: 'system', screen: ReportScreen, group: 'Beheer' },
  { path: 'logboek', label: 'Logboek', icon: 'scroll-text', tint: 'system', screen: LogScreen, group: 'Beheer' },
];
const TABS = ['', 'beeld', 'audio', 'netwerk'];

function useRoute() {
  const get = () => location.hash.replace(/^#\/?/, '').split('?')[0];
  const [r, set] = useState(get());
  useEffect(() => {
    const f = () => { set(get()); window.scrollTo(0, 0); };
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return r;
}

// ---- zijbalk (pc)

function Rail({ route, live, online }) {
  const groups = [[null, NAV.filter((n) => !n.group)], ['Beheer', NAV.filter((n) => n.group)]];
  const s = live?.system;
  return html`<aside class="rail">
    <div class="brand"><${LogoMark} />
      <div class="grow"><div class="brand-name ellipsis">${live?.name || 'AV Testpc'}</div>
        <div class="brand-sub"><${Dot} tone=${online ? 'ok' : 'bad'} />${online ? (s?.hostname || 'verbonden') : 'niet bereikbaar'}</div></div>
    </div>
    <nav class="nav">
      ${groups.map(([g, items]) => html`
        ${g && html`<div class="nav-label">${g}</div>`}
        ${items.map((n) => html`<a href=${'#/' + n.path} class=${route === n.path ? 'on' : ''} aria-current=${route === n.path ? 'page' : null}
          style=${n.tint ? `--tint: var(--c-${n.tint})` : null}>
          <${Icon} name=${n.icon} size=${18} />${n.label}
          ${n.path === 'dante' && live?.dante?.devices ? html`<span class="count">${live.dante.devices}</span>` : null}
        </a>`)}`)}
    </nav>
    <div class="rail-foot">
      <div class="rail-stat"><span>Temperatuur</span><b>${s?.temp ? `${Math.round(s.temp)}°C` : '—'}</b></div>
      <div class="rail-stat"><span>Versie</span><b>${live?.version || '—'}</b></div>
    </div>
  </aside>`;
}

// ---- tabbalk (gsm)

function TabBar({ route }) {
  const [more, setMore] = useState(false);
  const inMore = !TABS.includes(route);
  return html`<nav class="tabbar">
    ${NAV.filter((n) => TABS.includes(n.path)).map((n) => html`<a href=${'#/' + n.path} class=${route === n.path ? 'on' : ''}
      style=${n.tint ? `--tint: var(--c-${n.tint})` : null}><${Icon} name=${n.icon} size=${21} />${n.label}</a>`)}
    <button type="button" class=${inMore ? 'on' : ''} onClick=${() => setMore(true)}><${Icon} name="ellipsis" size=${21} />Meer</button>
    ${more && html`<${Sheet} title="Meer" onClose=${() => setMore(false)}>
      <div class="menu-grid">
        ${NAV.filter((n) => !TABS.includes(n.path)).map((n) => html`<a href=${'#/' + n.path} onClick=${() => setMore(false)}
          style=${`--tint: var(--c-${n.tint})`}><${Icon} name=${n.icon} size=${20} />${n.label}</a>`)}
      </div>
    </${Sheet}>`}
  </nav>`;
}

function Dock({ live }) {
  const d = live?.display, a = live?.audio?.current;
  const screenBusy = d && d.kind !== 'info';
  if (!screenBusy && !a) return null;
  return html`<div class="dock" role="region" aria-label="Nu actief">
    ${screenBusy && html`<a href="#/beeld" class="row grow" style="gap:10px">
      <div class="dock-thumb"><img src=${snapshotUrl(d)} alt="" /></div>
      <div class="grow"><div class="dock-t ellipsis">${d.title}</div><div class="dock-s mono">${d.w}×${d.h}${d.hz ? ` · ${Math.round(d.hz)} Hz` : ''}</div></div>
    </a>
    <${IBtn} icon="square" title="Beeld stoppen" cls="stop" onClick=${() => act(() => post('/display/stop'))} />`}
    ${a && html`<a href="#/audio" class="row grow" style="gap:10px">
      <div class="dock-a"><${Icon} name=${a.kind === 'music' ? 'music' : 'audio-lines'} size=${18} /></div>
      <div class="grow"><div class="dock-t ellipsis">${a.title}</div><div class="dock-s">${live.audio.paused ? 'gepauzeerd' : 'speelt'}</div></div>
    </a>
    <${IBtn} icon="square" title="Geluid stoppen" cls="stop" onClick=${() => act(() => post('/audio/stop'))} />`}
  </div>`;
}

// ---- pincode

function PinScreen({ onDone }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try {
      const r = await post('/auth', { pin });
      localStorageSet('avpin', r.token);
      onDone();
    } catch (x) { setErr(x.message); setPin(''); }
  };
  return html`<div class="pin-screen"><form class="pin-box" onSubmit=${submit}>
    <${LogoMark} size=${56} />
    <div class="title" style="font-size:20px">AV Testpc</div>
    <input class="input" type="password" inputmode="numeric" autocomplete="one-time-code" maxlength="8" value=${pin}
      onInput=${(e) => setPin(e.target.value.replace(/\D/g, ''))} aria-label="Pincode" autofocus />
    ${err && html`<div class="bad-t small">${err}</div>`}
    <${Btn} kind="primary" size="lg" cls="block" type="submit" icon="lock">Ontgrendelen</${Btn}>
  </form></div>`;
}

function App() {
  const route = useRoute();
  const { live, online } = useLive();
  const [locked, setLocked] = useState(false);
  useEffect(() => on('auth', () => setLocked(true)), []);
  if (locked) return html`<${PinScreen} onDone=${() => { setLocked(false); location.reload(); }} />`;
  const nav = NAV.find((n) => n.path === route) || NAV[0];
  const Screen = nav.screen;
  return html`<div class="app">
    <${Rail} route=${nav.path} live=${live} online=${online} />
    <main class="main">
      <${Screen} key=${nav.path} />
      <${Dock} live=${live} />
    </main>
    <${TabBar} route=${nav.path} />
    ${!online && live && html`<div class="toast bad" style="bottom:auto;top:calc(70px + env(safe-area-inset-top))"><${Icon} name="unplug" size=${18} />Verbinding met de testpc verloren…</div>`}
    <${Toasts} />
  </div>`;
}

render(html`<${App} />`, document.getElementById('app'));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

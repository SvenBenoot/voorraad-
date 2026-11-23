// ---- Gedeelde stukken van het scherm: kopbalk, navigeren, voorbeeldbeeld
import { html, useEffect, useState } from '../lib/preact-htm.js';
import { useLive } from './api.js';
import { Icon, Dot } from './ui.js';
import { LogoMark } from './graphics.js';

export const go = (p) => { location.hash = '#/' + p; };

// ---- kopbalk

export function Top({ title, children }) {
  const { live } = useLive();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const f = () => setScrolled(scrollY > 4);
    addEventListener('scroll', f, { passive: true });
    return () => removeEventListener('scroll', f);
  }, []);
  const lan = live?.network?.lan;
  const sp = lan?.speed;
  return html`<header class=${'top' + (scrolled ? ' scrolled' : '')}>
    <${LogoMark} size=${30} cls="top-mark" />
    <h1>${title}</h1>
    ${children}
    <div class="pills">
      <span class="pill" title="LAN"><${Dot} tone=${!lan ? '' : !lan.carrier ? 'bad' : sp && sp < 1000 ? 'warn' : 'ok'} />
        ${!lan ? 'LAN' : !lan.carrier ? 'geen link' : sp ? (sp >= 1000 ? `${sp / 1000}G` : `${sp}M`) : 'link'}</span>
      ${live?.dante?.leader && html`<span class="pill hide-sm" title="Dante PTP-leader"><${Icon} name="clock-3" size=${13} />${live.dante.leader}</span>`}
      ${live?.system?.temp && html`<span class="pill hide-sm" title="CPU-temperatuur"><${Icon} name="thermometer" size=${13} />${Math.round(live.system.temp)}°</span>`}
    </div>
  </header>`;
}

// ---- nu actief

export function snapshotUrl(d) {
  if (!d) return null;
  const tick = d.kind === 'video' ? Math.floor(Date.now() / 5000) : 0;
  return `/api/display/snapshot?k=${Math.round(d.since)}-${d.id || ''}-${tick}`;
}


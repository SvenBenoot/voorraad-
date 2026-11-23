// ---- Graphics: logo, monitor, luidsprekeropstelling, topologie, meters en grafieken
import { html, useMemo } from '../lib/preact-htm.js';
import { Icon, Chip } from './ui.js';

// ---- merkteken: kleurbalken met een sinus erover

export function LogoMark({ size = 34, cls = '' }) {
  const bars = ['#d9dee5', '#e5c94a', '#46c8ff', '#36e0b0', '#c77dff', '#ff6f7d', '#4f7cff'];
  return html`<svg class=${'brand-mark ' + cls} width=${size} height=${size} viewBox="0 0 34 34" aria-hidden="true">
    <defs>
      <clipPath id="lm-c"><rect x="0" y="0" width="34" height="34" rx="10" /></clipPath>
      <linearGradient id="lm-s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0" /><stop offset="1" stop-color="#000" stop-opacity=".55" /></linearGradient>
    </defs>
    <g clip-path="url(#lm-c)">
      ${bars.map((c, i) => html`<rect x=${i * (34 / 7)} y="0" width=${34 / 7 + 0.3} height="34" fill=${c} />`)}
      <rect width="34" height="34" fill="url(#lm-s)" />
      <path d="M3 18 C 7 8, 10 8, 13 17 S 19 26, 22 17 S 28 8, 31 16" fill="none" stroke="#06080b" stroke-width="4.5" stroke-linecap="round" />
      <path d="M3 18 C 7 8, 10 8, 13 17 S 19 26, 22 17 S 28 8, 31 16" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" />
    </g>
    <rect x=".5" y=".5" width="33" height="33" rx="9.5" fill="none" stroke="rgba(255,255,255,.18)" />
  </svg>`;
}

// ---- monitor met live beeld

export function Monitor({ src, badges, off, children }) {
  return html`<div class="monitor">
    <div class="monitor-bezel">
      <div class="monitor-screen">
        ${src && !off ? html`<img src=${src} alt="Wat er nu op het scherm staat" />` : html`<div class="monitor-off"><${Icon} name="monitor" size=${40} stroke=${1.2} /></div>`}
        ${badges && html`<div class="monitor-badges">${badges}</div>`}
        ${children}
      </div>
    </div>
    <div class="monitor-stand"></div><div class="monitor-foot"></div>
  </div>`;
}

// ---- schermafmetingen (uit de EDID)

export function DisplaySpec({ e }) {
  const [wc, hc] = e?.size_cm || [16, 9];
  const ratio = hc / wc;
  const W = 260, H = Math.max(60, Math.min(190, W * ratio));
  const x = 40, y = 18;
  return html`<svg class="viz" viewBox=${`0 0 340 ${H + 64}`} role="img" aria-label="Afmetingen van het scherm">
    <defs><linearGradient id="ds-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8e83ff" stop-opacity=".22" /><stop offset="1" stop-color="#46c8ff" stop-opacity=".06" /></linearGradient></defs>
    <rect x=${x} y=${y} width=${W} height=${H} rx="6" fill="url(#ds-g)" stroke="#8e83ff" stroke-opacity=".7" stroke-width="1.5" />
    <line x1=${x + 8} y1=${y + H - 8} x2=${x + W - 8} y2=${y + 8} stroke="#8e83ff" stroke-opacity=".45" stroke-dasharray="3 5" />
    ${e?.diagonal_inch && html`<text x=${x + W / 2} y=${y + H / 2 + 8} text-anchor="middle" fill="#e9eef4" font-size="26" font-weight="700" class="m">${Math.round(e.diagonal_inch)}″</text>`}
    <line x1=${x} y1=${y + H + 14} x2=${x + W} y2=${y + H + 14} stroke="#616d7c" />
    <line x1=${x} y1=${y + H + 9} x2=${x} y2=${y + H + 19} stroke="#616d7c" /><line x1=${x + W} y1=${y + H + 9} x2=${x + W} y2=${y + H + 19} stroke="#616d7c" />
    <text x=${x + W / 2} y=${y + H + 32} text-anchor="middle" fill="#94a1b2" font-size="12" class="m">${e?.size_cm ? `${wc} cm` : ''}</text>
    <line x1=${x - 14} y1=${y} x2=${x - 14} y2=${y + H} stroke="#616d7c" />
    <line x1=${x - 19} y1=${y} x2=${x - 9} y2=${y} stroke="#616d7c" /><line x1=${x - 19} y1=${y + H} x2=${x - 9} y2=${y + H} stroke="#616d7c" />
    <text x=${x - 22} y=${y + H / 2} text-anchor="middle" fill="#94a1b2" font-size="12" class="m" transform=${`rotate(-90 ${x - 22} ${y + H / 2})`}>${e?.size_cm ? `${hc} cm` : ''}</text>
    <rect x=${x + W / 2 - 18} y=${y + H} width="36" height="6" fill="#27313d" />
  </svg>`;
}

// ---- luidsprekeropstelling (ITU-hoeken)

const ANGLES = {
  stereo: { FL: -30, FR: 30 },
  '5.1': { FL: -30, FR: 30, FC: 0, LFE: -52, SL: -110, SR: 110 },
  '7.1': { FL: -30, FR: 30, FC: 0, LFE: -52, SL: -90, SR: 90, BL: -145, BR: 145 },
};

export function SpeakerLayout({ layout = 'stereo', codes = [], names = [], active = -1, onPick, playing }) {
  const cx = 200, cy = 180, R = 114;
  const ang = ANGLES[layout] || ANGLES.stereo;
  return html`<svg class="viz" viewBox="0 0 400 310" role="group" aria-label="Luidsprekeropstelling">
    <defs>
      <radialGradient id="sl-floor" cx="50%" cy="55%" r="60%"><stop offset="0" stop-color="#ffb547" stop-opacity=".07" /><stop offset="1" stop-color="#ffb547" stop-opacity="0" /></radialGradient>
    </defs>
    <rect x="8" y="6" width="384" height="298" rx="18" fill="url(#sl-floor)" stroke="#1c242e" />
    <rect x="110" y="16" width="180" height="5" rx="2.5" fill="#364252" />
    <text x="200" y="36" text-anchor="middle" fill="#616d7c" font-size="9" letter-spacing="2" font-weight="600" opacity=".8">SCHERM</text>
    <circle cx=${cx} cy=${cy} r=${R} fill="none" stroke="#27313d" stroke-dasharray="2 6" />
    <circle cx=${cx} cy=${cy} r=${R * 0.55} fill="none" stroke="#1c242e" />
    <g transform=${`translate(${cx} ${cy})`}>
      <ellipse cx="0" cy="9" rx="20" ry="11" fill="#1a212b" stroke="#364252" />
      <circle cx="0" cy="-2" r="11" fill="#27313d" stroke="#46526a" />
      <path d="M-3 -13 L0 -18 L3 -13" fill="#94a1b2" />
    </g>
    ${codes.map((code, i) => {
      const a = ang[code];
      if (a === undefined) return null;
      const lfe = code === 'LFE';
      const r = lfe ? R * 0.62 : R;
      const rad = (a * Math.PI) / 180;
      const x = cx + r * Math.sin(rad), y = cy - r * Math.cos(rad) + (code === 'FC' ? 6 : 0);
      const on = i === active;
      return html`<g class=${'spk' + (on ? ' on' : '')} transform=${`translate(${x} ${y})`} tabindex="0" role="button"
        aria-label=${names[i] || code} aria-pressed=${on} onClick=${() => onPick && onPick(i)}
        onKeyDown=${(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onPick && onPick(i))}>
        <title>${names[i] || code}</title>
        ${on && playing && html`<circle class="pulse-ring" r="24" fill="none" stroke="#ffb547" stroke-width="1.5" />
          <circle class="pulse-ring" style="animation-delay:.8s" r="24" fill="none" stroke="#ffb547" stroke-width="1.5" />`}
        <g transform=${`rotate(${a})`}>
          ${lfe
            ? html`<rect class="body" x="-17" y="-15" width="34" height="30" rx="6" fill="#141a22" stroke="#364252" stroke-width="1.5" />
                   <circle cx="0" cy="0" r="9.5" fill="#0b0e13" stroke=${on ? '#ffb547' : '#46526a'} stroke-width="1.5" /><circle cx="0" cy="0" r="3" fill=${on ? '#ffb547' : '#46526a'} />`
            : html`<rect class="body" x="-13" y="-18" width="26" height="36" rx="6" fill="#141a22" stroke="#364252" stroke-width="1.5" />
                   <circle cx="0" cy="-8" r="3.2" fill="#0b0e13" stroke=${on ? '#ffb547' : '#46526a'} />
                   <circle cx="0" cy="6" r="7.5" fill="#0b0e13" stroke=${on ? '#ffb547' : '#46526a'} stroke-width="1.5" /><circle cx="0" cy="6" r="2.4" fill=${on ? '#ffb547' : '#46526a'} />`}
        </g>
        <text y=${(Math.abs(a) > 100 ? -30 : lfe ? 30 : 34)} text-anchor="middle" font-size="11" font-weight="700" class="m"
          fill=${on ? '#ffb547' : '#94a1b2'}>${code}</text>
      </g>`;
    })}
  </svg>`;
}

// ---- golfvorm van het testsignaal

function wavePath(kind, w, h, seed = 7) {
  const mid = h / 2, pts = [];
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const n = 240;
  for (let i = 0; i <= n; i++) {
    const x = (i / n) * w, t = i / n;
    let y;
    if (kind === 'tone') y = Math.sin(t * Math.PI * 2 * 6);
    else if (kind === 'sweep') y = Math.sin(Math.PI * 2 * (1.5 * t + 7 * t * t)) ;
    else if (kind === 'polarity') { const p = (t * 6) % 1; y = p < 0.12 ? Math.sin((p / 0.12) * Math.PI) : 0; }
    else if (kind === 'music') y = (Math.sin(t * 40) * 0.5 + Math.sin(t * 97) * 0.3 + (rnd() - 0.5) * 0.4) * (0.5 + 0.5 * Math.abs(Math.sin(t * 9)));
    else y = (rnd() - 0.5) * 1.8 * (kind === 'channel' || kind === 'walk' ? (Math.sin(t * Math.PI * 3) > -0.2 ? 1 : 0.08) : 1);
    pts.push(`${x.toFixed(1)},${(mid - y * mid * 0.8).toFixed(1)}`);
  }
  return 'M' + pts.join(' L');
}

export function Waveform({ kind = 'tone', playing, height = 64, color = '#ffb547' }) {
  const w = 300;
  const d = useMemo(() => wavePath(kind, w, height), [kind, height]);
  return html`<svg class="viz" viewBox=${`0 0 ${w} ${height}`} preserveAspectRatio="none" style=${`height:${height}px`} aria-hidden="true">
    <defs>
      <linearGradient id="wf-fade" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0" /><stop offset=".12" stop-color="#fff" stop-opacity="1" />
        <stop offset=".88" stop-color="#fff" stop-opacity="1" /><stop offset="1" stop-color="#fff" stop-opacity="0" /></linearGradient>
      <mask id="wf-m"><rect width=${w} height=${height} fill="url(#wf-fade)" /></mask>
    </defs>
    <line x1="0" x2=${w} y1=${height / 2} y2=${height / 2} stroke="#27313d" />
    <g mask="url(#wf-m)">
      <g class=${playing ? 'wave-anim' : ''} style="transform-box: view-box">
        <path d=${d} fill="none" stroke=${color} stroke-width="1.8" stroke-linejoin="round" opacity=${playing ? 1 : 0.45} />
        <path d=${d} transform=${`translate(${w} 0)`} fill="none" stroke=${color} stroke-width="1.8" stroke-linejoin="round" opacity=${playing ? 1 : 0.45} />
      </g>
    </g>
  </svg>`;
}

// ---- niveaumeter (toont het niveau dat de testpc uitstuurt)

export function Meter({ channels = 2, levels = [], labels = [] }) {
  const toH = (db) => (db == null ? 0 : Math.max(0, Math.min(100, ((db + 60) / 60) * 100)));
  return html`<div class="row" style="align-items:stretch;gap:6px">
    <div class="meter-scale"><span>0</span><span>-12</span><span>-24</span><span>-36</span><span>-48</span><span>-60</span></div>
    <div class="meter">
      ${Array.from({ length: channels }, (_, i) => html`<div class="col" style="gap:4px;align-items:center">
        <div class="meter-ch" style="flex:1"><i style=${`height:${toH(levels[i])}%`}></i></div>
        <span class="xs mono faint">${labels[i] || ''}</span></div>`)}
    </div>
  </div>`;
}

// ---- netwerktopologie: testpc → switch → gateway

export function Topology({ lan, lldp, compact }) {
  const up = lan?.carrier;
  const n = lldp?.[0];
  const sp = lan?.speed;
  const linkTone = !up ? 'bad' : sp && sp < 1000 ? 'warn' : 'ok';
  const Node = ({ icon, title, sub, extra, tone }) => html`<div class=${'topo-node ' + (tone || '')}>
    <div class="topo-ic"><${Icon} name=${icon} size=${22} stroke=${1.5} /></div>
    <div class="topo-t ellipsis">${title}</div>
    <div class="topo-s mono ellipsis">${sub}</div>
    ${extra && html`<div class="chips" style="justify-content:center;margin-top:6px">${extra}</div>`}
  </div>`;
  const Link = ({ label, tone, live }) => html`<div class=${'topo-link ' + tone}>
    <i class=${'topo-wire' + (live ? ' live' : '')}></i>
    <span class="topo-l mono">${label}</span>
  </div>`;
  return html`<div class=${'topo' + (compact ? ' compact' : '')}>
    <${Node} icon="server" title="Testpc" sub=${lan?.ipv4?.[0]?.address || 'geen IP'} tone="me" />
    <${Link} label=${up ? (sp ? (sp >= 1000 ? `${sp / 1000} Gbit/s` : `${sp} Mbit/s`) : 'link') : 'geen link'} tone=${linkTone} live=${up} />
    <${Node} icon="network" title=${n?.system || 'Switch'} sub=${n ? n.port_id || n.port_desc || '' : up ? 'geen LLDP' : '—'}
      extra=${n?.vlan ? html`<${Chip} tone="acc" mono>VLAN ${n.vlan}</${Chip}>` : null} />
    <${Link} label=${lan?.gateway ? 'gateway' : '—'} tone=${lan?.gateway ? 'ok' : 'off'} />
    <${Node} icon="globe" title="Gateway" sub=${lan?.gateway || 'geen'} tone=${lan?.gateway ? '' : 'off'} />
  </div>`;
}

// ---- halve meterwijzer (snelheidstest)

export function Gauge({ value = 0, max = 1000, label, unit = 'Mbit/s', color = '#46c8ff', active }) {
  const a0 = -210, a1 = 30;
  const v = Math.max(0, Math.min(1, value / max));
  const R = 80, cx = 100, cy = 100;
  const pt = (a, r = R) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)];
  const arc = (from, to, r = R) => {
    const [x0, y0] = pt(from, r), [x1, y1] = pt(to, r);
    return `M${x0} ${y0} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1} ${y1}`;
  };
  const end = a0 + (a1 - a0) * v;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return html`<svg class="viz" viewBox="0 0 200 160" role="img" aria-label=${`${label}: ${Math.round(value)} ${unit}`}>
    <path d=${arc(a0, a1)} fill="none" stroke="#1c242e" stroke-width="12" stroke-linecap="round" />
    ${v > 0.001 && html`<path d=${arc(a0, end)} fill="none" stroke=${color} stroke-width="12" stroke-linecap="round"
      style=${`filter: drop-shadow(0 0 6px ${color}88)`} />`}
    ${ticks.map((t) => { const a = a0 + (a1 - a0) * t; const [x, y] = pt(a, 60); return html`<text x=${x} y=${y + 3} text-anchor="middle" font-size="8.5" fill="#616d7c" class="m">${Math.round(max * t)}</text>`; })}
    <text x="100" y="104" text-anchor="middle" font-size="30" font-weight="700" fill="#e9eef4" class="m">${value >= 100 ? Math.round(value) : value.toFixed(1)}</text>
    <text x="100" y="122" text-anchor="middle" font-size="10" fill="#94a1b2">${unit}</text>
    <text x="100" y="152" text-anchor="middle" font-size="11" font-weight="600" letter-spacing="1.5" fill=${active ? color : '#616d7c'}>${label}</text>
  </svg>`;
}

// ---- pingstaafjes

export function PingChart({ values = [], height = 70 }) {
  const max = Math.max(1, ...values.filter((v) => v != null));
  const w = 300, bw = Math.max(3, Math.min(18, w / Math.max(values.length, 1) - 3));
  return html`<svg class="viz" viewBox=${`0 0 ${w} ${height + 14}`} aria-hidden="true">
    ${values.map((v, i) => {
      const x = i * (bw + 3);
      if (v == null) return html`<rect x=${x} y=${height - 6} width=${bw} height="6" rx="1.5" fill="#fb7185" />`;
      const h = Math.max(3, (v / max) * height);
      return html`<rect x=${x} y=${height - h} width=${bw} height=${h} rx="2" fill="#36e0b0" opacity=${0.55 + 0.45 * (v / max)} />`;
    })}
    <line x1="0" x2=${w} y1=${height + 0.5} y2=${height + 0.5} stroke="#27313d" />
    <text x=${w} y=${height + 12} text-anchor="end" font-size="9" fill="#616d7c" class="m">max ${max.toFixed(2)} ms</text>
  </svg>`;
}

// ---- kleine ring (cpu, temperatuur)

export function Ring({ value, max = 100, label, unit = '%', color = '#46c8ff', warn = 75, bad = 90 }) {
  const v = value == null ? 0 : Math.max(0, Math.min(1, value / max));
  const c = value == null ? '#27313d' : value >= bad ? '#fb7185' : value >= warn ? '#fbbf24' : color;
  const R = 26, L = 2 * Math.PI * R;
  return html`<div class="col" style="align-items:center;gap:6px">
    <svg width="72" height="72" viewBox="0 0 72 72" aria-label=${`${label}: ${value ?? '—'}${unit}`} role="img">
      <circle cx="36" cy="36" r=${R} fill="none" stroke="#1c242e" stroke-width="6" />
      <circle cx="36" cy="36" r=${R} fill="none" stroke=${c} stroke-width="6" stroke-linecap="round"
        stroke-dasharray=${`${L * v} ${L}`} transform="rotate(-90 36 36)" style="transition: stroke-dasharray .6s" />
      <text x="36" y="40" text-anchor="middle" font-size="14" font-weight="700" fill="#e9eef4" class="m">${value == null ? '—' : Math.round(value)}</text>
    </svg>
    <span class="label">${label}${unit && value != null ? ` (${unit})` : ''}</span>
  </div>`;
}

// ---- PTP-klokboom

export function ClockTree({ clocks = [] }) {
  const leaders = clocks.filter((c) => c.role === 'leader');
  const followers = clocks.filter((c) => c.role !== 'leader');
  if (!clocks.length) return null;
  const W = 420, fx = (i) => (followers.length === 1 ? W / 2 : 40 + (i * (W - 80)) / Math.max(1, followers.length - 1));
  const shown = followers.slice(0, 8);
  return html`<svg class="viz" viewBox=${`0 0 ${W} ${shown.length ? 170 : 90}`} role="img" aria-label="PTP-klokken">
    ${leaders.slice(0, 1).map((l) => html`<g>
      ${shown.map((f, i) => html`<path d=${`M${W / 2} 64 C ${W / 2} 100, ${fx(i)} 90, ${fx(i)} 120`} fill="none" stroke="#ff6fa3" stroke-opacity=".5" class="flow" />`)}
      <circle cx=${W / 2} cy="36" r="30" fill="none" stroke="#ff6fa3" stroke-opacity=".3" class="pulse-ring" />
      <circle cx=${W / 2} cy="36" r="26" fill="#1a0f16" stroke="#ff6fa3" stroke-width="1.5" />
      <g transform=${`translate(${W / 2 - 11} 25)`} fill="none" stroke="#ff6fa3" stroke-width="2" stroke-linecap="round">
        <circle cx="11" cy="11" r="9" /><path d="M11 6v5l3 2" />
      </g>
      <text x=${W / 2 + 40} y="32" font-size="12" font-weight="700" fill="#e9eef4">Leader</text>
      <text x=${W / 2 + 40} y="48" font-size="11" fill="#94a1b2" class="m">${l.ip}</text>
    </g>`)}
    ${shown.map((f, i) => html`<g transform=${`translate(${fx(i)} 136)`}>
      <circle r="13" fill="#141a22" stroke="#364252" />
      <circle r="4" fill="#ff6fa3" opacity=".7" />
      <text y="30" text-anchor="middle" font-size="9.5" fill="#94a1b2" class="m">${f.ip}</text>
    </g>`)}
  </svg>`;
}

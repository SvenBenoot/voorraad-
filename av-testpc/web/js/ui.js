// ---- Bouwstenen
import { html, useEffect, useRef, useState } from '../lib/preact-htm.js';
import { ICONS } from './icon-data.js';
import { on } from './api.js';

export function Icon({ name, size = 18, cls = '', stroke = 1.75, style }) {
  return html`<svg class=${'icon ' + cls} width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width=${stroke} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style=${style}
    dangerouslySetInnerHTML=${{ __html: ICONS[name] || ICONS.circle }}></svg>`;
}

export function Btn({ icon, children, kind = '', size = '', onClick, disabled, title, type = 'button', busy, cls = '' }) {
  return html`<button type=${type} class=${`btn ${kind} ${size} ${cls}`} onClick=${onClick} disabled=${disabled || busy} title=${title}>
    ${busy ? html`<${Icon} name="loader-circle" cls="spin" size=${16} />` : icon && html`<${Icon} name=${icon} size=${16} />`}
    ${children}
  </button>`;
}

export function IBtn({ icon, title, onClick, cls = '', size = 18, disabled }) {
  return html`<button type="button" class=${'ibtn ' + cls} onClick=${onClick} title=${title} aria-label=${title} disabled=${disabled}>
    <${Icon} name=${icon} size=${size} /></button>`;
}

export function Panel({ title, icon, actions, children, cls = '', body = true, tint }) {
  return html`<section class=${`panel ${tint ? 't-' + tint : ''} ${cls}`}>
    ${(title || actions) && html`<header class="panel-h">
      ${title && html`<div class="panel-t">${icon && html`<${Icon} name=${icon} size=${15} />`}${title}</div>`}
      ${actions && html`<div class="actions">${actions}</div>`}
    </header>`}
    ${body ? html`<div class="panel-b">${children}</div>` : children}
  </section>`;
}

export function Seg({ value, options, onChange, block, cls = '' }) {
  return html`<div class=${`seg ${block ? 'block' : ''} ${cls}`} role="tablist">
    ${options.map((o) => {
      const [v, label, icon] = Array.isArray(o) ? o : [o, o];
      return html`<button type="button" role="tab" aria-selected=${v === value} class=${v === value ? 'on' : ''} onClick=${() => onChange(v)}>
        ${icon && html`<${Icon} name=${icon} size=${15} />`}${label}</button>`;
    })}
  </div>`;
}

export const Chip = ({ children, tone = '', icon, mono, title }) =>
  html`<span class=${`chip ${tone} ${mono ? 'mono' : ''}`} title=${title}>${icon && html`<${Icon} name=${icon} size=${13} />`}${children}</span>`;

export const Dot = ({ tone = '' }) => html`<span class=${'dot ' + tone}></span>`;

export function Range({ value, min = 0, max = 100, step = 1, onInput, onChange, label }) {
  const p = ((value - min) / (max - min)) * 100;
  return html`<input type="range" class="range" min=${min} max=${max} step=${step} value=${value} aria-label=${label}
    style=${`--p:${p}%`} onInput=${(e) => onInput && onInput(+e.target.value)} onChange=${(e) => onChange && onChange(+e.target.value)} />`;
}

export const Switch = ({ on: v, onChange, label }) =>
  html`<button type="button" role="switch" aria-checked=${!!v} aria-label=${label} class=${'switch' + (v ? ' on' : '')} onClick=${() => onChange(!v)}></button>`;

export function Field({ label, children }) {
  return html`<label class="field"><span>${label}</span>${children}</label>`;
}

export function Sheet({ title, onClose, children, icon }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);
  return html`<div class="scrim" onClick=${(e) => e.target === e.currentTarget && onClose()}>
    <div class="sheet" role="dialog" aria-modal="true" aria-label=${title}>
      <div class="sheet-grip"></div>
      <div class="sheet-h">${icon && html`<${Icon} name=${icon} size=${20} cls="acc-t" />`}<h2>${title}</h2><${IBtn} icon="x" title="Sluiten" onClick=${onClose} /></div>
      ${children}
    </div>
  </div>`;
}

export function Confirm({ title, text, okLabel = 'Bevestigen', danger, onOk, onClose }) {
  return html`<${Sheet} title=${title} onClose=${onClose}>
    ${text && html`<p class="muted" style="margin:0 0 18px">${text}</p>`}
    <div class="row"><span class="sp"></span><${Btn} kind="ghost" onClick=${onClose}>Annuleren</${Btn}>
      <${Btn} kind=${danger ? 'danger' : 'primary'} onClick=${() => { onClose(); onOk(); }}>${okLabel}</${Btn}></div>
  </${Sheet}>`;
}

export function Toasts() {
  const [t, set] = useState(null);
  const timer = useRef();
  useEffect(() => on('toast', (x) => { set(x); clearTimeout(timer.current); timer.current = setTimeout(() => set(null), 2800); }), []);
  if (!t) return null;
  return html`<div class=${'toast ' + t.tone} role="status"><${Icon} name=${t.tone === 'bad' ? 'circle-alert' : 'circle-check'} size=${18} />${t.text}</div>`;
}

export function Empty({ icon = 'circle-dot', children }) {
  return html`<div class="empty"><${Icon} name=${icon} size=${34} stroke=${1.5} /><div>${children}</div></div>`;
}

export function Status({ tone, children }) {
  const icon = { ok: 'check', warn: 'triangle-alert', bad: 'x', info: 'info' }[tone] || 'info';
  return html`<span class=${'status-ic ' + tone}><${Icon} name=${icon} size=${16} stroke=${2.2} /></span>`;
}

// ---- opmaak

export function fmtBytes(n, dec = 1) {
  if (n == null) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; }
  return `${n.toFixed(i ? dec : 0)} ${u[i]}`;
}
export function fmtTime(s) {
  if (s == null || !isFinite(s)) return '–:––';
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + ':' + String(x).padStart(2, '0');
}
export function fmtUptime(s) {
  if (!s) return '—';
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}u` : h ? `${h}u ${m}m` : `${m}m`;
}
export function fmtAgo(t) {
  if (!t) return '—';
  const s = Date.now() / 1000 - t;
  if (s < 5) return 'nu';
  if (s < 60) return `${Math.round(s)} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return `${Math.round(s / 3600)} u`;
}
export const fmtClock = (t) => new Date(t * 1000).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
export const fmtDate = (t) => new Date(t * 1000).toLocaleString('nl-BE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const speed = (mbit) => (mbit >= 1000 ? `${mbit / 1000} Gbit/s` : `${mbit} Mbit/s`);
export const cidr = (a) => (a ? `${a.address}/${a.prefix}` : '—');

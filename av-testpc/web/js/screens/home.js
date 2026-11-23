// ---- Overzicht: wat staat er op scherm en luidspreker, hoe staat het netwerk, snelle tests
import { html, useState } from '../../lib/preact-htm.js';
import { useLive, useFetch, post, act } from '../api.js';
import { Panel, Icon, Btn, IBtn, Chip, Range, fmtUptime, fmtBytes } from '../ui.js';
import { Monitor, Waveform, Topology, Ring, Meter } from '../graphics.js';
import { Top, go, snapshotUrl } from '../shell.js';
import { signalLevels } from './audio.js';

function ScreenCard({ d }) {
  const live = d && d.kind !== 'info';
  return html`<${Panel} title="Scherm" icon="monitor" tint="display" cls="tinted"
    actions=${html`<${Btn} size="sm" kind="ghost" icon="arrow-right" onClick=${() => go('beeld')}>Beeld</${Btn}>`}>
    <div class="out-card">
      <${Monitor} src=${d && snapshotUrl(d)} badges=${d && html`
        ${live && html`<${Chip} tone="live">LIVE</${Chip}>`}
        <${Chip} mono>${d.w}×${d.h}${d.hz ? ` · ${Math.round(d.hz)}Hz` : ''}</${Chip}>
        ${d.connector && html`<${Chip} mono>${d.connector}</${Chip}>`}`} />
      <div class="row">
        <div class="grow"><div class="title ellipsis">${d?.title || '—'}</div>
          <div class="small faint">${d?.kind === 'video' ? 'Video' : d?.kind === 'image' ? 'Afbeelding' : d?.kind === 'info' ? 'Ruststand' : 'Testpatroon'}</div></div>
        <${IBtn} icon="scan" title="Scherm identificeren" cls="solid" onClick=${() => act(() => post('/display/identify'), 'Scherm knippert')} />
        ${live && html`<${Btn} kind="stop" icon="square" onClick=${() => act(() => post('/display/stop'))}>Stop</${Btn}>`}
      </div>
    </div>
  </${Panel}>`;
}

function AudioCard({ a }) {
  const cur = a?.current;
  const [vol, setVol] = useState(null);
  const v = vol ?? a?.volume ?? 80;
  const kind = cur?.kind === 'music' ? 'music' : cur?.params?.kind || 'tone';
  const lv = signalLevels(cur, v);
  return html`<${Panel} title="Audio" icon="audio-lines" tint="audio" cls="tinted"
    actions=${html`<${Btn} size="sm" kind="ghost" icon="arrow-right" onClick=${() => go('audio')}>Audio</${Btn}>`}>
    <div class="row" style="align-items:stretch;gap:16px">
      <div class="grow col" style="gap:12px">
        <div><div class="title ellipsis">${cur?.title || 'Stil'}</div>
          <div class="small faint">${cur ? (a.paused ? 'Gepauzeerd' : 'Speelt af') : 'Geen signaal'}</div></div>
        <${Waveform} kind=${kind} playing=${cur && !a.paused} height=${56} />
        <div class="row">
          <${Icon} name=${v ? 'volume-2' : 'volume-x'} size=${18} cls="faint" />
          <div class="grow t-audio"><${Range} value=${v} label="Volume" onInput=${setVol}
            onChange=${(x) => act(() => post('/audio/volume', { volume: x })).then(() => setVol(null))} /></div>
          <span class="mono small" style="width:36px;text-align:right">${v}</span>
        </div>
      </div>
      ${lv.length > 0 && html`<${Meter} channels=${lv.length} levels=${lv} />`}
    </div>
    ${cur && html`<div class="row" style="margin-top:12px"><span class="sp"></span>
      <${Btn} kind="stop" icon="square" onClick=${() => act(() => post('/audio/stop'))}>Stop</${Btn}></div>`}
  </${Panel}>`;
}

function NetCard({ lan }) {
  return html`<${Panel} title="Netwerk" icon="network" tint="network"
    actions=${html`<${Btn} size="sm" kind="ghost" icon="arrow-right" onClick=${() => go('netwerk')}>Netwerk</${Btn}>`}>
    <${Topology} lan=${lan} lldp=${null} compact />
  </${Panel}>`;
}

function DanteCard({ dante }) {
  return html`<${Panel} title="Dante" icon="waypoints" tint="dante"
    actions=${html`<${Btn} size="sm" kind="ghost" icon="arrow-right" onClick=${() => go('dante')}>Dante</${Btn}>`}>
    <div class="row" style="gap:18px">
      <div><div class="big mono">${dante?.devices ?? 0}</div><div class="label">toestellen</div></div>
      <div class="grow" style="text-align:right">
        <div class="mono small">${dante?.leader || '—'}</div><div class="label">PTP-leader</div>
      </div>
    </div>
  </${Panel}>`;
}

function Presets() {
  const { data } = useFetch('/presets');
  const items = data?.items || [];
  return html`<${Panel} title="Snelle tests" icon="zap">
    <div class="presets">
      ${items.map((p) => html`<button type="button" class="preset" onClick=${() => act(() => post(`/presets/${p.id}/run`), p.name)}>
        <span class="pi"><${Icon} name=${PRESET_ICON[p.icon] || p.icon || 'zap'} size=${18} /></span>${p.name}</button>`)}
      <button type="button" class="preset" onClick=${() => act(() => Promise.all([post('/display/stop'), post('/audio/stop')]), 'Alles gestopt')}>
        <span class="pi" style="background:rgba(255,61,94,.12);color:#ff7d93"><${Icon} name="circle-stop" size=${18} /></span>Alles stoppen</button>
    </div>
  </${Panel}>`;
}
const PRESET_ICON = { i_check_circle: 'circle-check', movie: 'film', surround_sound: 'speaker', videocam_off: 'monitor' };

function SystemStrip({ s }) {
  const mem = s?.mem;
  const used = mem?.total ? (100 * (mem.total - mem.available)) / mem.total : null;
  return html`<${Panel} title="Systeem" icon="cpu" tint="system"
    actions=${html`<${Btn} size="sm" kind="ghost" icon="arrow-right" onClick=${() => go('systeem')}>Systeem</${Btn}>`}>
    <div class="row" style="justify-content:space-around;flex-wrap:wrap;gap:16px">
      <${Ring} value=${s?.cpu} label="CPU" />
      <${Ring} value=${s?.temp} label="Temp" unit="°C" color="#36e0b0" warn=${75} bad=${88} />
      <${Ring} value=${used} label="Geheugen" color="#8e83ff" />
      <div class="col" style="align-items:center;gap:6px;justify-content:center;min-width:72px">
        <div class="mono" style="font-size:18px;font-weight:600;height:46px;display:grid;place-items:center">${fmtUptime(s?.uptime)}</div>
        <span class="label">Uptime</span>
      </div>
    </div>
  </${Panel}>`;
}

export function HomeScreen() {
  const { live } = useLive();
  return html`<${Top} title="Overzicht" />
    <div class="hero">
      <${ScreenCard} d=${live?.display} />
      <div class="col" style="gap:14px">
        <${AudioCard} a=${live?.audio} />
        <div class="grid g2" style="gap:14px">
          <${NetCard} lan=${live?.network?.lan} />
          <${DanteCard} dante=${live?.dante} />
        </div>
      </div>
    </div>
    <div class="grid section split">
      <${Presets} />
      <${SystemStrip} s=${live?.system} />
    </div>`;
}

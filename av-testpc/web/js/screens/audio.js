// ---- Audio: testsignalen, kanaaltest, muziek, uitgang en volume
import { html, useState, useEffect, useRef } from '../../lib/preact-htm.js';
import { useLive, useFetch, post, act } from '../api.js';
import { Panel, Icon, Btn, IBtn, Chip, Seg, Range, Field, Empty, fmtTime } from '../ui.js';
import { Waveform, SpeakerLayout, Meter } from '../graphics.js';
import { Top } from '../shell.js';

/** Niveau (dBFS) per kanaal dat de testpc nu uitstuurt: signaalniveau + volume. */
export function signalLevels(cur, vol = 100) {
  if (!cur || cur.kind !== 'signal') return [];
  const p = cur.params || {};
  const g = 20 * Math.log10(Math.max(vol, 0.01) / 100);
  const lvl = (p.level ?? -20) + g;
  const n = cur.channels || 2;
  if (p.kind === 'channel') return Array.from({ length: n }, (_, i) => (i === +p.channel ? lvl : null));
  if (p.channels === 'left') return [lvl, null];
  if (p.channels === 'right') return [null, lvl];
  return Array.from({ length: n }, () => lvl);
}

const KINDS = [['tone', 'Toon', 'audio-waveform'], ['sweep', 'Sweep', 'activity'], ['noise', 'Ruis', 'waves'],
  ['polarity', 'Polariteit', 'zap'], ['phase', 'Fase', 'split']];
const SPOTS = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 10000, 16000];
const fmtF = (f) => (f >= 1000 ? `${+(f / 1000).toFixed(2)} kHz` : `${+f.toFixed(1)} Hz`);
const toLog = (f) => Math.log10(f / 20) / 3;          // 20 Hz - 20 kHz -> 0..1
const fromLog = (x) => 20 * 10 ** (x * 3);

function Generator({ cur, paused }) {
  const [kind, setKind] = useState(cur?.params?.kind && KINDS.some((k) => k[0] === cur.params.kind) ? cur.params.kind : 'tone');
  const [p, setP] = useState({ freq: 1000, level: -20, channels: 'both', from: 20, to: 20000, seconds: 10, noise: 'pink', mode: 'in' });
  const playing = cur?.kind === 'signal' && cur.params?.kind === kind;
  const params = () => {
    const base = { kind, level: p.level };
    if (kind === 'tone') return { ...base, freq: Math.round(p.freq * 10) / 10, channels: p.channels };
    if (kind === 'sweep') return { ...base, from: p.from, to: p.to, seconds: p.seconds, channels: p.channels };
    if (kind === 'noise') return { ...base, noise: p.noise, channels: p.channels };
    if (kind === 'polarity') return { ...base, channels: p.channels };
    return { ...base, mode: p.mode };
  };
  // Tijdens het afspelen gaan wijzigingen meteen door.
  const t = useRef();
  const set = (patch) => {
    setP((x) => ({ ...x, ...patch }));
    if (playing) { clearTimeout(t.current); t.current = setTimeout(() => setFlag((n) => n + 1), 250); }
  };
  const [flag, setFlag] = useState(0);
  useEffect(() => { if (flag && playing) act(() => post('/audio/play', params())); }, [flag]);
  const toggle = () => act(() => (playing ? post('/audio/stop') : post('/audio/play', params())));

  return html`<${Panel} title="Signaalgenerator" icon="audio-waveform" tint="audio" cls="tinted">
    <${Seg} value=${kind} onChange=${setKind} options=${KINDS} cls="t-audio" />
    <div class="row" style="margin:18px 0 6px;gap:16px">
      <div class="grow">
        ${kind === 'tone' && html`<div class="big mono" style="font-size:34px">${fmtF(p.freq)}</div>`}
        ${kind === 'sweep' && html`<div class="big mono" style="font-size:26px">${fmtF(p.from)} → ${fmtF(p.to)}</div>`}
        ${kind === 'noise' && html`<div class="big" style="font-size:28px">${p.noise === 'pink' ? 'Roze ruis' : 'Witte ruis'}</div>`}
        ${kind === 'polarity' && html`<div class="big" style="font-size:28px">Polariteitspulsen</div>`}
        ${kind === 'phase' && html`<div class="big" style="font-size:28px">${p.mode === 'in' ? 'In fase' : 'Rechts omgekeerd'}</div>`}
        <div class="mono small faint" style="margin-top:4px">${p.level} dBFS</div>
      </div>
      <button type="button" class=${'play-fab' + (playing ? ' playing' : '')} onClick=${toggle} aria-label=${playing ? 'Stop' : 'Afspelen'}>
        <${Icon} name=${playing ? 'square' : 'play'} size=${22} stroke=${2.2} /></button>
    </div>
    <${Waveform} kind=${kind === 'noise' ? 'noise' : kind} playing=${playing && !paused} height=${70} />
    <div class="col" style="gap:16px;margin-top:14px">
      ${kind === 'tone' && html`
        <div class="chips">${SPOTS.map((f) => html`<button type="button" class=${'chip mono' + (p.freq === f ? ' on' : '')} onClick=${() => set({ freq: f })}>${f >= 1000 ? f / 1000 + 'k' : f}</button>`)}</div>
        <div class="t-audio"><${Range} value=${toLog(p.freq)} min=${0} max=${1} step=${0.001} label="Frequentie" onInput=${(x) => set({ freq: Math.round(fromLog(x)) })} /></div>`}
      ${kind === 'sweep' && html`<div class="row">
        <${Field} label="Van (Hz)"><input class="input mono" type="number" min="10" max="24000" value=${p.from} onChange=${(e) => set({ from: +e.target.value })} /></${Field}>
        <${Field} label="Tot (Hz)"><input class="input mono" type="number" min="10" max="24000" value=${p.to} onChange=${(e) => set({ to: +e.target.value })} /></${Field}>
        <${Field} label="Duur"><select class="select" value=${p.seconds} onChange=${(e) => set({ seconds: +e.target.value })}>
          ${[5, 10, 20, 30].map((s) => html`<option value=${s}>${s} s</option>`)}</select></${Field}>
      </div>`}
      ${kind === 'noise' && html`<${Seg} value=${p.noise} onChange=${(v) => set({ noise: v })} options=${[['pink', 'Roze'], ['white', 'Wit']]} />`}
      ${kind === 'phase' && html`<${Seg} value=${p.mode} onChange=${(v) => set({ mode: v })} options=${[['in', 'In fase'], ['out', 'Omgekeerd']]} />`}
      <div class="row">
        <span class="label" style="width:64px">Niveau</span>
        <div class="grow t-audio"><${Range} value=${p.level} min=${-60} max=${kind === 'noise' ? -6 : 0} label="Niveau" onInput=${(x) => set({ level: x })} /></div>
        <span class="mono small" style="width:64px;text-align:right">${p.level} dB</span>
      </div>
      ${kind !== 'phase' && html`<div class="row"><span class="label" style="width:64px">Kanaal</span>
        <${Seg} value=${p.channels} onChange=${(v) => set({ channels: v })} options=${[['left', 'L'], ['both', 'L + R'], ['right', 'R']]} /></div>`}
    </div>
  </${Panel}>`;
}

function Channels({ cur, info, maxCh }) {
  const [layout, setLayout] = useState(cur?.params?.layout || (maxCh >= 8 ? '7.1' : maxCh >= 6 ? '5.1' : 'stereo'));
  const codes = info?.codes?.[layout] || [];
  const names = info?.layouts?.[layout] || [];
  const p = cur?.kind === 'signal' ? cur.params : null;
  const active = p?.kind === 'channel' && p.layout === layout ? +p.channel : -1;
  const walking = p?.kind === 'walk' && p.layout === layout;
  const pick = (i) => act(() => (active === i ? post('/audio/stop') : post('/audio/play', { kind: 'channel', layout, channel: i, level: -20 })));
  return html`<${Panel} title="Kanaaltest" icon="speaker" tint="audio"
    actions=${html`<${Seg} value=${layout} onChange=${setLayout} options=${[['stereo', '2.0'], ['5.1', '5.1'], ['7.1', '7.1']]} cls="t-audio" />`}>
    <div style="max-width:460px;margin:0 auto"><${SpeakerLayout} layout=${layout} codes=${codes} names=${names} active=${active} playing=${!!p} onPick=${pick} /></div>
    <div class="row wrap" style="justify-content:center;margin-top:10px">
      <span class="small muted" style="min-width:140px;text-align:center">${active >= 0 ? names[active] : walking ? 'Wandeling…' : 'Tik een luidspreker'}</span>
    </div>
    <div class="row" style="margin-top:12px">
      <${Btn} icon="repeat" cls=${walking ? 'on' : ''} onClick=${() => act(() => (walking ? post('/audio/stop') : post('/audio/play', { kind: 'walk', layout, level: -20 })))}>Wandeling</${Btn}>
      <${Btn} icon="mic" cls=${p?.kind === 'lr' ? 'on' : ''} onClick=${() => act(() => (p?.kind === 'lr' ? post('/audio/stop') : post('/audio/play', { kind: 'lr', level: -20 })))}>Links / Rechts</${Btn}>
      ${maxCh && codes.length > maxCh ? html`<${Chip} tone="warn" icon="triangle-alert">uitgang: ${maxCh} ch</${Chip}>` : null}
    </div>
  </${Panel}>`;
}

function Music({ a }) {
  const { data } = useFetch('/media/music');
  const items = data?.items || [];
  const cur = a?.current?.kind === 'music' ? a.current : null;
  const [seek, setSeek] = useState(null);
  const playAt = (i) => act(() => post('/audio/music', { paths: items.map((x) => x.path), start: i }));
  return html`<${Panel} title="Testmuziek" icon="music" tint="audio" body=${false}
    actions=${html`<a href="#/media" class="btn ghost sm"><${Icon} name="upload" size=${15} />Toevoegen</a>`}>
    ${cur && html`<div class="panel-b" style="padding-bottom:6px">
      <div class="row">
        <${IBtn} icon="skip-back" title="Vorige" onClick=${() => act(() => post('/audio/next', { step: -1 }))} />
        <button type="button" class="play-fab" style="width:44px;height:44px" onClick=${() => act(() => post('/audio/pause'))} aria-label="Afspelen/pauze">
          <${Icon} name=${a.paused ? 'play' : 'pause'} size=${18} stroke=${2.2} /></button>
        <${IBtn} icon="skip-forward" title="Volgende" onClick=${() => act(() => post('/audio/next', { step: 1 }))} />
        <div class="grow" style="margin-left:6px"><div class="title ellipsis">${cur.title}</div>
          <div class="row" style="gap:8px"><span class="mono xs faint">${fmtTime(seek ?? a.position)}</span>
            <div class="grow t-audio"><${Range} value=${seek ?? a.position ?? 0} max=${a.duration || 1} step=${0.5} label="Positie"
              onInput=${setSeek} onChange=${(x) => act(() => post('/audio/seek', { position: x })).then(() => setSeek(null))} /></div>
            <span class="mono xs faint">${fmtTime(a.duration)}</span></div></div>
      </div></div>`}
    ${!items.length ? html`<${Empty} icon="music">Nog geen muziek</${Empty}>` : html`<div class="list" style="margin-top:6px">
      ${items.map((m, i) => html`<div class=${'li click' + (cur && cur.title === m.name ? ' on' : '')} onClick=${() => playAt(i)}>
        <span class="ic t-audio"><${Icon} name=${cur && cur.title === m.name ? 'audio-lines' : 'music-2'} size=${16} /></span>
        <div class="grow"><div class="main-t ellipsis">${m.name}</div>
          <div class="sub-t mono">${[m.acodec, m.rate && `${m.rate / 1000} kHz`, m.channels && `${m.channels} ch`].filter(Boolean).join(' · ') || (m.source === 'usb' ? m.usb : 'bibliotheek')}</div></div>
        ${m.source === 'usb' && html`<${Chip} icon="usb">USB</${Chip}>`}
        <span class="mono xs faint">${fmtTime(m.duration)}</span>
      </div>`)}</div>`}
  </${Panel}>`;
}

const OUT_ICON = { hdmi: 'tv', analog: 'headphones', optical: 'cable', usb: 'usb' };

function Outputs({ info, a, reload }) {
  const outs = info?.outputs || [];
  const sel = a?.output || 'auto';
  const [busy, setBusy] = useState(null);
  const choose = async (id) => { setBusy(id); await act(() => post('/audio/output', { id })); setBusy(null); reload(); };
  const row = (id, icon, title, sub, extra) => html`<div class=${'li click' + (sel === id ? ' on' : '')} onClick=${() => choose(id)} role="radio" aria-checked=${sel === id}>
    <span class="ic">${busy === id ? html`<${Icon} name="loader-circle" cls="spin" size=${17} />` : html`<${Icon} name=${icon} size=${17} />`}</span>
    <div class="grow"><div class="main-t">${title}</div><div class="sub-t ellipsis">${sub}</div></div>${extra}
    ${sel === id && html`<${Icon} name="check" size=${18} cls="acc-t" />`}
  </div>`;
  return html`<${Panel} title="Uitgang" icon="cable" tint="audio" body=${false}>
    <div class="list" style="margin-top:8px">
      ${row('auto', 'wand-sparkles', 'Automatisch', 'HDMI met scherm, anders jack')}
      ${outs.map((o) => row(o.id, OUT_ICON[o.type] || 'speaker', o.label, o.detail,
        html`<${Chip} mono>${o.max_channels} ch</${Chip}>`))}
    </div>
  </${Panel}>`;
}

function Level({ a }) {
  const [vol, setVol] = useState(null);
  const v = vol ?? a?.volume ?? 80;
  const lv = signalLevels(a?.current, v);
  const n = Math.max(2, lv.length);
  const codes = { 2: ['L', 'R'], 6: ['L', 'R', 'C', 'LFE', 'Ls', 'Rs'], 8: ['L', 'R', 'C', 'LFE', 'Lb', 'Rb', 'Ls', 'Rs'] }[n] || [];
  return html`<${Panel} title="Niveau" icon="sliders-vertical" tint="audio">
    <div class="row" style="align-items:stretch;gap:18px">
      <${Meter} channels=${n} levels=${lv} labels=${codes} />
      <div class="grow col" style="justify-content:space-between">
        <div><div class="label">Volume</div><div class="big mono">${v}<span class="small faint"> %</span></div>
          <div class="small faint mono">${v ? `${(20 * Math.log10(v / 100)).toFixed(1)} dB` : '−∞ dB'}</div></div>
        <div class="row">
          <${IBtn} icon=${v ? 'volume-2' : 'volume-x'} title="Dempen" onClick=${() => act(() => post('/audio/volume', { volume: v ? 0 : 80 }))} />
          <div class="grow t-audio"><${Range} value=${v} label="Volume" onInput=${setVol}
            onChange=${(x) => act(() => post('/audio/volume', { volume: x })).then(() => setVol(null))} /></div>
        </div>
      </div>
    </div>
  </${Panel}>`;
}

export function AudioScreen() {
  const { live } = useLive();
  const info = useFetch('/audio');
  const a = live?.audio || info.data?.status;
  const outs = info.data?.outputs || [];
  const selOut = outs.find((o) => o.id === a?.output) || outs.find((o) => o.type === 'hdmi' && o.monitor) || outs[0];
  return html`<${Top} title="Audio" />
    <div class="grid split">
      <div class="col" style="gap:14px">
        <${Generator} cur=${a?.current} paused=${a?.paused} />
        <${Channels} key=${selOut?.max_channels || 0} cur=${a?.current} info=${info.data} maxCh=${selOut?.max_channels} />
      </div>
      <div class="col" style="gap:14px">
        <${Level} a=${a} />
        <${Outputs} info=${info.data} a=${a} reload=${info.reload} />
        <${Music} a=${a} />
      </div>
    </div>`;
}

// ---- Beeld: live voorbeeld, testpatronen, video's, uitgang en EDID
import { html, useState, useMemo } from '../../lib/preact-htm.js';
import { useLive, useFetch, post, act } from '../api.js';
import { Panel, Icon, Btn, IBtn, Chip, Seg, Sheet, Field, Range, Empty, fmtTime } from '../ui.js';
import { Monitor, DisplaySpec } from '../graphics.js';
import { Top, snapshotUrl } from '../shell.js';

const GROUPS = [['Kleur', 'Kleur', 'palette'], ['Grijs en niveaus', 'Niveaus', 'contrast'], ['Geometrie', 'Geometrie', 'grid-3x3'],
  ['Scherpte', 'Scherpte', 'scan-line'], ['Tekst', 'Tekst', 'type'], ['Video', 'Video', 'film']];

const thumb = (id, params) => `/api/display/thumb/${id}.png${params ? '?p=' + encodeURIComponent(JSON.stringify(params)) : ''}`;

function PatternTile({ p, on, onClick, src, label }) {
  return html`<button type="button" class=${'tile' + (on ? ' on' : '')} onClick=${onClick} aria-pressed=${on}>
    <div class="tile-img"><img src=${src} alt="" loading="lazy" />
      ${on ? html`<${Chip} tone="live">LIVE</${Chip}>` : html`<div class="tile-play"><span><${Icon} name="cast" size=${18} /></span></div>`}
    </div>
    <div class="tile-name ellipsis">${label || p.name}</div>
  </button>`;
}

function Preview({ d }) {
  const video = d?.kind === 'video';
  const [seek, setSeek] = useState(null);
  const pos = seek ?? d?.position ?? 0;
  return html`<${Panel} body=${false} cls="tinted" tint="display">
    <div class="panel-b">
      <${Monitor} src=${d && snapshotUrl(d)} badges=${d && html`
        ${d.kind !== 'info' && html`<${Chip} tone="live">LIVE</${Chip}>`}
        <${Chip} mono>${d.w}×${d.h}${d.hz ? ` · ${Math.round(d.hz)}Hz` : ''}</${Chip}>
        ${d.connector && html`<${Chip} mono>${d.connector}</${Chip}>`}`} />
      <div class="row" style="margin-top:14px">
        <div class="grow"><div class="title ellipsis">${d?.title || '—'}</div>
          ${d?.player_error && html`<div class="small bad-t ellipsis" title=${d.player_error}>${d.player_error}</div>`}</div>
        <${IBtn} icon="scan" title="Identificeren" cls="solid" onClick=${() => act(() => post('/display/identify'), 'Scherm knippert')} />
        <${IBtn} icon="house" title="Infoscherm" cls="solid" onClick=${() => act(() => post('/display/stop'))} />
      </div>
      ${video && html`<div class="row" style="margin-top:12px">
        <${IBtn} icon=${d.paused ? 'play' : 'pause'} title=${d.paused ? 'Afspelen' : 'Pauzeren'} cls="solid" onClick=${() => act(() => post('/display/pause'))} />
        <span class="mono xs faint">${fmtTime(pos)}</span>
        <div class="grow t-display"><${Range} value=${pos} max=${d.duration || 1} step=${0.5} label="Positie"
          onInput=${setSeek} onChange=${(x) => act(() => post('/display/seek', { position: x })).then(() => setSeek(null))} /></div>
        <span class="mono xs faint">${fmtTime(d.duration)}</span>
      </div>`}
    </div>
  </${Panel}>`;
}

function TextSheet({ onClose, initial }) {
  const [p, set] = useState(initial || { text: 'Scherm 1', bg: '#0b1a20', fg: '#ffffff' });
  return html`<${Sheet} title="Eigen tekst" icon="type" onClose=${onClose}>
    <div class="col" style="gap:14px">
      <div class="tile-img"><img src=${thumb('message', p)} alt="" /></div>
      <${Field} label="Tekst"><textarea class="input" rows="2" value=${p.text} onInput=${(e) => set({ ...p, text: e.target.value })}></textarea></${Field}>
      <div class="row">
        <${Field} label="Achtergrond"><input type="color" class="input" style="padding:4px;height:40px" value=${p.bg} onInput=${(e) => set({ ...p, bg: e.target.value })} /></${Field}>
        <${Field} label="Tekstkleur"><input type="color" class="input" style="padding:4px;height:40px" value=${p.fg} onInput=${(e) => set({ ...p, fg: e.target.value })} /></${Field}>
      </div>
      <${Btn} kind="primary" size="lg" icon="cast" onClick=${() => act(() => post('/display/pattern', { id: 'message', params: p })).then(onClose)}>Op scherm</${Btn}>
    </div>
  </${Sheet}>`;
}

function Patterns({ data, d }) {
  const [group, setGroup] = useState('Kleur');
  const [text, setText] = useState(false);
  const list = (data?.patterns || []).filter((p) => p.group === group && p.id !== 'solid' && p.id !== 'message');
  const cur = d?.kind === 'pattern' || d?.kind === 'info' ? d : null;
  const show = (id, params) => act(() => post('/display/pattern', { id, params }));
  const media = useFetch(group === 'Video' ? '/media/video' : null);
  const curColor = cur?.id === 'solid' ? (cur.params?.color || '').toLowerCase() : null;
  return html`<${Panel} title="Testbeelden" icon="aperture" tint="display">
    <${Seg} value=${group} onChange=${setGroup} options=${GROUPS} cls="t-display" />
    <div style="margin-top:16px">
      ${group === 'Kleur' && html`<div class="swatches" style="margin-bottom:16px">
        ${(data?.colors || []).map(([name, hex]) => html`<button type="button" class=${'swatch' + (curColor === hex ? ' on' : '')} title=${name}
          aria-label=${name} style=${`background:${hex}`} onClick=${() => show('solid', { color: hex })}></button>`)}
        <label class="swatch custom" title="Eigen kleur"><${Icon} name="plus" size=${16} style="color:#fff;filter:drop-shadow(0 1px 2px #000)" />
          <input type="color" onChange=${(e) => show('solid', { color: e.target.value })} aria-label="Eigen kleur" /></label>
      </div>`}
      ${group === 'Video' ? html`<${Videos} data=${data} d=${d} lib=${media.data?.items || []} />` : html`<div class="tiles">
        ${list.map((p) => html`<${PatternTile} p=${p} src=${thumb(p.id)} on=${cur?.id === p.id && (p.id !== 'info' || d.kind === 'info')}
          onClick=${() => (p.id === 'info' ? act(() => post('/display/stop')) : show(p.id))} />`)}
        ${group === 'Tekst' && html`<${PatternTile} p=${{ name: 'Eigen tekst' }} src=${thumb('message', cur?.id === 'message' ? cur.params : null)}
          on=${cur?.id === 'message'} onClick=${() => setText(true)} />`}
      </div>`}
    </div>
    ${text && html`<${TextSheet} onClose=${() => setText(false)} initial=${cur?.id === 'message' ? cur.params : null} />`}
  </${Panel}>`;
}

function Videos({ data, d, lib }) {
  const playing = d?.kind === 'video' ? d.path : null;
  const vids = data?.videos || [];
  return html`<div class="tiles">
    ${vids.map((v) => html`<button type="button" class=${'tile' + (playing === v.path ? ' on' : '')} disabled=${!v.ready}
      onClick=${() => act(() => post('/display/video', { id: v.id }))} title=${v.info}>
      <div class="tile-img"><img src=${`/api/display/poster?id=${encodeURIComponent(v.id)}`} alt="" loading="lazy" />
        ${playing === v.path ? html`<${Chip} tone="live">LIVE</${Chip}>` : html`<div class="tile-play"><span><${Icon} name="play" size=${18} /></span></div>`}
        ${!v.ready && html`<div class="monitor-off" style="background:rgba(0,0,0,.6)"><${Chip}>Niet gemaakt</${Chip}></div>`}
      </div>
      <div class="tile-name ellipsis">${v.name}</div></button>`)}
    ${lib.map((v) => html`<button type="button" class=${'tile' + (playing === v.path ? ' on' : '')}
      onClick=${() => act(() => post('/display/video', { path: v.path }))}>
      <div class="tile-img"><img src=${`/api/display/poster?path=${encodeURIComponent(v.path)}`} alt="" loading="lazy" />
        ${playing === v.path ? html`<${Chip} tone="live">LIVE</${Chip}>` : html`<div class="tile-play"><span><${Icon} name="play" size=${18} /></span></div>`}
        ${v.source === 'usb' && html`<span class="chip" style="position:absolute;right:8px;top:8px;background:rgba(6,8,11,.7)"><${Icon} name="usb" size=${12} />USB</span>`}
      </div>
      <div class="tile-name ellipsis">${v.name}</div></button>`)}
  </div>`;
}

function Output({ data, reload }) {
  const conns = data?.connectors || [];
  const [sel, setSel] = useState(null);
  const name = sel || data?.active;
  const c = conns.find((x) => x.name === name) || conns[0];
  const e = c?.edid;
  const [mode, setMode] = useState(null);
  const [busy, setBusy] = useState(false);
  const [details, setDetails] = useState(false);
  const curMode = mode ?? (data?.settings?.connector === c?.name || data?.settings?.connector === 'auto' ? data?.settings?.mode : 'preferred');
  const apply = async () => {
    setBusy(true);
    await act(() => post('/display/mode', { connector: c.name, mode: curMode }), 'Uitgang ingesteld');
    setBusy(false); setMode(null); reload();
  };
  const hdr = e?.hdr?.eotf?.filter((x) => x !== 'SDR') || [];
  return html`<${Panel} title="Uitgang" icon="monitor-play" tint="display">
    <div class="chips" style="margin-bottom:14px">
      ${conns.map((x) => html`<button type="button" class=${'chip' + (x.name === c?.name ? ' on' : '')} onClick=${() => { setSel(x.name); setMode(null); }}>
        <span class=${'dot ' + (x.connected ? 'ok' : '')} style="width:6px;height:6px"></span><span class="mono">${x.name}</span></button>`)}
    </div>
    ${!c ? html`<${Empty} icon="monitor">Geen uitgangen</${Empty}>` : !c.connected ? html`<${Empty} icon="unplug">Niets aangesloten</${Empty}>` : html`
      <div class="row" style="align-items:flex-start;gap:4px">
        <div class="grow">
          <div class="title" style="font-size:17px">${e?.name || e?.manufacturer || 'Onbekend scherm'}</div>
          <div class="small faint mono">${e ? `${e.manufacturer} · ${e.product_code}${e.year ? ' · ' + e.year : ''}` : 'geen EDID'}</div>
        </div>
        ${c.has_edid && html`<a class="ibtn sm" href=${`/api/display/edid/${c.name}.bin`} title="EDID downloaden" download><${Icon} name="download" size=${16} /></a>`}
      </div>
      ${e && html`<div style="max-width:340px;margin:8px auto 4px"><${DisplaySpec} e=${e} /></div>`}
      <div class="chips" style="margin:4px 0 16px">
        ${e?.preferred && html`<${Chip} tone="acc" mono>${e.preferred.w}×${e.preferred.h} @ ${Math.round(e.preferred.hz)}</${Chip}>`}
        ${e?.hdmi && html`<${Chip} mono>HDMI ${e.hdmi.version}</${Chip}>`}
        ${e?.hdmi?.max_tmds_mhz && html`<${Chip} mono>${e.hdmi.max_tmds_mhz} MHz</${Chip}>`}
        ${hdr.map((h) => html`<${Chip} tone="warn">${h}</${Chip}>`)}
        ${e?.bit_depth && html`<${Chip} mono>${e.bit_depth}-bit</${Chip}>`}
        ${e?.audio?.length > 0 && html`<${Chip} icon="volume-2">${Math.max(...e.audio.map((a) => a.channels))} ch</${Chip}>`}
      </div>
      <div class="inline-form">
        <select class="select mono" value=${curMode} onChange=${(ev) => setMode(ev.target.value)} aria-label="Resolutie">
          <option value="preferred">Voorkeur van scherm</option>
          <option value="highest">Hoogst mogelijke</option>
          ${(c.mode_options || []).map((o) => html`<option value=${o.value}>${o.label}</option>`)}
        </select>
        <${Btn} kind="primary" icon="check" onClick=${apply} busy=${busy}>Toepassen</${Btn}>
      </div>
      ${e && html`<button type="button" class="btn ghost sm" style="margin-top:12px" onClick=${() => setDetails(!details)}>
        <${Icon} name=${details ? 'chevron-up' : 'chevron-down'} size=${16} />EDID-details</button>`}
      ${details && e && html`<${EdidDetails} e=${e} />`}`}
  </${Panel}>`;
}

function EdidDetails({ e }) {
  const vics = (e.vics || []).filter((v) => !v.interlaced);
  return html`<div class="col" style="gap:14px;margin-top:10px">
    <dl class="kv">
      <dt>Fabrikant</dt><dd>${e.manufacturer}</dd>
      <dt>Productcode</dt><dd>${e.product_code}</dd>
      ${e.serial && html`<dt>Serienummer</dt><dd>${e.serial}</dd>`}
      <dt>Bouwjaar</dt><dd>${e.year}${e.week ? ` (week ${e.week})` : ''}</dd>
      <dt>EDID</dt><dd>${e.edid_version}${e.valid_checksum ? '' : ' · checksum fout'}</dd>
      ${e.interface && html`<dt>Ingang</dt><dd>${e.interface}</dd>`}
      ${e.range && html`<dt>Bereik</dt><dd>${e.range.v_min}–${e.range.v_max} Hz · ${e.range.pixel_clock_max_mhz} MHz</dd>`}
      ${e.hdmi?.physical_address && html`<dt>CEC-adres</dt><dd>${e.hdmi.physical_address}</dd>`}
      ${e.speakers && html`<dt>Luidsprekers</dt><dd>${e.speakers.join(' ')}</dd>`}
      ${e.hdr?.max_luminance && html`<dt>Max. helderheid</dt><dd>${e.hdr.max_luminance} nits</dd>`}
    </dl>
    ${vics.length > 0 && html`<div><div class="label" style="margin-bottom:8px">Videoformaten</div><div class="chips">
      ${vics.map((v) => html`<${Chip} mono tone=${v.native ? 'acc' : ''}>${v.w}×${v.h}@${v.hz}</${Chip}>`)}</div></div>`}
    ${e.audio?.length > 0 && html`<div><div class="label" style="margin-bottom:8px">Audioformaten</div><div class="chips">
      ${e.audio.map((a) => html`<${Chip}>${a.format} · ${a.channels} ch · ${Math.max(...a.rates_khz)} kHz</${Chip}>`)}</div></div>`}
  </div>`;
}

export function DisplayScreen() {
  const { live } = useLive();
  const info = useFetch('/display');
  const d = live?.display || info.data?.status;
  return html`<${Top} title="Beeld" />
    <div class="grid split">
      <div class="col" style="gap:14px">
        <${Preview} d=${d} />
        <${Patterns} data=${info.data} d=${d} />
      </div>
      <${Output} data=${info.data} reload=${info.reload} />
    </div>`;
}

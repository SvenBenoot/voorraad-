// ---- Media: eigen video's, muziek en afbeeldingen (bibliotheek en USB)
import { html, useState, useRef } from '../../lib/preact-htm.js';
import { useFetch, post, del, act, api, toast } from '../api.js';
import { Panel, Icon, IBtn, Chip, Seg, Empty, Confirm, fmtBytes, fmtTime } from '../ui.js';
import { Top } from '../shell.js';

const KINDS = [['video', "Video's", 'film'], ['music', 'Muziek', 'music'], ['images', 'Afbeeldingen', 'image']];

function Upload({ onDone }) {
  const [over, setOver] = useState(false);
  const [prog, setProg] = useState(null);
  const input = useRef();
  const send = async (files) => {
    for (const [i, f] of [...files].entries()) {
      await new Promise((resolve) => {
        const fd = new FormData();
        fd.append('file', f);
        const x = new XMLHttpRequest();
        x.open('POST', '/api/media/upload');
        x.upload.onprogress = (e) => setProg({ name: f.name, p: e.loaded / e.total, n: i + 1, of: files.length });
        x.onload = () => { if (x.status >= 300) toast(JSON.parse(x.responseText || '{}').detail || 'Opladen mislukt', 'bad'); resolve(); };
        x.onerror = () => { toast('Opladen mislukt', 'bad'); resolve(); };
        x.send(fd);
      });
    }
    setProg(null);
    toast('Opgeladen');
    onDone();
  };
  return html`<div class=${'dropzone' + (over ? ' over' : '')} onClick=${() => input.current.click()}
    onDragOver=${(e) => { e.preventDefault(); setOver(true); }} onDragLeave=${() => setOver(false)}
    onDrop=${(e) => { e.preventDefault(); setOver(false); send(e.dataTransfer.files); }}>
    <input ref=${input} type="file" multiple hidden onChange=${(e) => send(e.target.files)} />
    ${prog ? html`<div class="grow col" style="gap:8px"><div class="small ellipsis">${prog.name} (${prog.n}/${prog.of})</div>
      <div class="progress"><i style=${`width:${prog.p * 100}%`}></i></div></div>`
      : html`<${Icon} name="upload" size=${20} />Bestanden kiezen of hierheen slepen`}
  </div>`;
}

export function MediaScreen() {
  const [kind, setKind] = useState('video');
  const { data, reload } = useFetch(`/media/${kind}`, { deps: [kind] });
  const [delItem, setDel] = useState(null);
  const items = data?.items || [];
  const play = (m, i) => {
    if (kind === 'video') return act(() => post('/display/video', { path: m.path }), 'Op scherm');
    if (kind === 'images') return act(() => post('/display/image', { path: m.path }), 'Op scherm');
    return act(() => post('/audio/music', { paths: items.map((x) => x.path), start: i }), 'Speelt af');
  };
  const disk = data?.disk;
  return html`<${Top} title="Media" />
    <div class="col" style="gap:14px">
      <div class="row wrap">
        <${Seg} value=${kind} onChange=${setKind} options=${KINDS} cls="t-media" />
        <span class="sp"></span>
        ${data?.usb?.map((u) => html`<${Chip} tone="acc" icon="usb">${u}</${Chip}>`)}
        ${disk && html`<${Chip} icon="hard-drive" mono>${fmtBytes(disk.free)} vrij</${Chip}>`}
      </div>
      <${Upload} onDone=${reload} />
      <${Panel} body=${false}>
        ${!items.length ? html`<${Empty} icon=${KINDS.find((k) => k[0] === kind)[2]}>Leeg</${Empty}>` : html`<div class="list">
          ${items.map((m, i) => html`<div class="li">
            ${kind === 'music' ? html`<span class="ic t-audio"><${Icon} name="music-2" size=${16} /></span>`
              : html`<div class="dock-thumb" style="width:80px"><img loading="lazy" alt=""
                  src=${kind === 'video' ? `/api/display/poster?path=${encodeURIComponent(m.path)}` : `/api/media/file?path=${encodeURIComponent(m.path)}`} /></div>`}
            <div class="grow"><div class="main-t ellipsis">${m.name}</div>
              <div class="sub-t mono ellipsis">${[m.w && `${m.w}×${m.h}`, m.fps && `${m.fps} fps`, m.vcodec || m.acodec, m.duration && fmtTime(m.duration), fmtBytes(m.size)].filter(Boolean).join(' · ')}</div></div>
            ${m.source === 'usb' && html`<${Chip} icon="usb">USB</${Chip}>`}
            <${IBtn} icon=${kind === 'music' ? 'play' : 'cast'} title=${kind === 'music' ? 'Afspelen' : 'Op scherm'} cls="solid" onClick=${() => play(m, i)} />
            ${m.source === 'library' && !m.mock && html`<${IBtn} icon="trash-2" title="Wissen" onClick=${() => setDel(m)} />`}
          </div>`)}</div>`}
      </${Panel}>
    </div>
    ${delItem && html`<${Confirm} title="Wissen?" text=${delItem.file} okLabel="Wissen" danger onClose=${() => setDel(null)}
      onOk=${() => act(() => del(`/media?path=${encodeURIComponent(delItem.path)}`), 'Gewist').then(reload)} />`}`;
}

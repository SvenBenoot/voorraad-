// ---- Systeem: toestel, instellingen, testvideo's, diensten en voeding
import { html, useState } from '../../lib/preact-htm.js';
import { useFetch, post, act, localStorageSet, toast } from '../api.js';
import { Panel, Icon, Btn, Chip, Field, Switch, Confirm, Dot, fmtBytes, fmtUptime } from '../ui.js';
import { Ring } from '../graphics.js';
import { Top } from '../shell.js';

function Device({ s }) {
  const used = s?.mem?.total ? (100 * (s.mem.total - s.mem.available)) / s.mem.total : null;
  const disk = s?.disk?.total ? (100 * (s.disk.total - s.disk.free)) / s.disk.total : null;
  return html`<${Panel} title="Toestel" icon="cpu" tint="system" cls="tinted">
    <div class="row" style="gap:16px;margin-bottom:18px">
      <svg width="84" height="64" viewBox="0 0 84 64" aria-hidden="true">
        <defs><linearGradient id="nuc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a3441" /><stop offset="1" stop-color="#11161d" /></linearGradient></defs>
        <path d="M6 18 L42 6 L78 18 L78 46 L42 58 L6 46 Z" fill="url(#nuc)" stroke="#364252" />
        <path d="M6 18 L42 30 L78 18 M42 30 V58" fill="none" stroke="#46526a" />
        <path d="M24 24 L32 27 M27 20 L35 23" stroke="#46c8ff" stroke-width="1.6" stroke-linecap="round" opacity=".8" />
        <circle cx="16" cy="38" r="1.6" fill="#34d399" />
        <rect x="52" y="40" width="5" height="3" rx="1" fill="#0b0e13" transform="skewY(-18)" /><rect x="60" y="38" width="5" height="3" rx="1" fill="#0b0e13" transform="skewY(-18)" />
      </svg>
      <div class="grow"><div class="title" style="font-size:18px">${s?.model || 'Intel NUC'}</div>
        <div class="small muted ellipsis">${s?.cpu_model || ''}</div>
        <div class="chips" style="margin-top:8px"><${Chip} mono>${s?.hostname}.local</${Chip}><${Chip} mono>v${s?.version}</${Chip}>${s?.mock && html`<${Chip} tone="warn">voorbeeldmodus</${Chip}>`}</div></div>
    </div>
    <div class="row" style="justify-content:space-around;flex-wrap:wrap;gap:16px">
      <${Ring} value=${s?.cpu} label="CPU" />
      <${Ring} value=${s?.temp} label="Temp" unit="°C" color="#36e0b0" warn=${75} bad=${88} />
      <${Ring} value=${used} label="Geheugen" color="#8e83ff" />
      <${Ring} value=${disk} label="Schijf" color="#ffb547" warn=${85} bad=${95} />
    </div>
    <div class="divider"></div>
    <dl class="kv">
      <dt>Uptime</dt><dd>${fmtUptime(s?.uptime)}</dd>
      ${s?.fans?.length > 0 && html`<dt>Ventilator</dt><dd>${s.fans.join(' · ')} rpm</dd>`}
      <dt>Geheugen</dt><dd>${fmtBytes(s?.mem?.available)} vrij van ${fmtBytes(s?.mem?.total)}</dd>
      <dt>Schijf</dt><dd>${fmtBytes(s?.disk?.free)} vrij van ${fmtBytes(s?.disk?.total)}</dd>
      <dt>Kernel</dt><dd>${s?.kernel}</dd>
      ${s?.bios && html`<dt>BIOS</dt><dd>${s.bios}</dd>`}
    </dl>
  </${Panel}>`;
}

function Identity({ settings, reload }) {
  const [name, setName] = useState(settings?.name || '');
  const [pin, setPin] = useState('');
  return html`<${Panel} title="Naam en toegang" icon="key" tint="system">
    <div class="col" style="gap:16px">
      <${Field} label="Naam op het infoscherm"><div class="inline-form">
        <input class="input" value=${name} onInput=${(e) => setName(e.target.value)} maxlength="40" />
        <${Btn} icon="check" onClick=${() => act(() => post('/system/name', { name }), 'Opgeslagen').then(reload)}>Opslaan</${Btn}></div></${Field}>
      <${Field} label=${settings?.pin_set ? 'Pincode (ingesteld)' : 'Pincode (uit)'}><div class="inline-form">
        <input class="input mono" type="password" inputmode="numeric" placeholder="4–8 cijfers" value=${pin} onInput=${(e) => setPin(e.target.value.replace(/\D/g, ''))} maxlength="8" />
        <${Btn} icon="lock" onClick=${async () => { const r = await act(() => post('/system/pin', { pin }), pin ? 'Pincode ingesteld' : 'Pincode verwijderd'); if (r) { localStorageSet('avpin', r.token); setPin(''); reload(); } }}>${pin ? 'Instellen' : 'Uitzetten'}</${Btn}></div></${Field}>
    </div>
  </${Panel}>`;
}

function Hotspot({ hs, reload }) {
  const [f, set] = useState(hs || { enabled: true, ssid: 'AV-TESTPC', password: '' });
  const [show, setShow] = useState(false);
  return html`<${Panel} title="Wifi-hotspot" icon="wifi" tint="network"
    actions=${html`<${Switch} on=${f.enabled} label="Hotspot" onChange=${(v) => set({ ...f, enabled: v })} />`}>
    <div class="col" style="gap:14px">
      <div class="row"><${Field} label="Netwerknaam"><input class="input mono" value=${f.ssid} maxlength="32" onInput=${(e) => set({ ...f, ssid: e.target.value })} /></${Field}>
        <${Field} label="Wachtwoord"><div style="position:relative"><input class="input mono" type=${show ? 'text' : 'password'} value=${f.password} onInput=${(e) => set({ ...f, password: e.target.value })} />
          <button type="button" class="ibtn sm" style="position:absolute;right:5px;top:5px" onClick=${() => setShow(!show)} aria-label="Tonen"><${Icon} name="eye" size=${15} /></button></div></${Field}></div>
      <div class="row"><span class="sp"></span><${Btn} icon="check" onClick=${async () => { const r = await act(() => post('/network/hotspot', f)); if (r) { toast(r.message, r.ok ? 'ok' : 'bad'); reload(); } }}>Opslaan</${Btn}></div>
    </div>
  </${Panel}>`;
}

function Videos({ videos, job, reload }) {
  const running = job?.running;
  const ready = (videos || []).filter((v) => v.ready).length;
  return html`<${Panel} title="Testvideo's" icon="film" tint="display"
    actions=${html`<${Btn} size="sm" icon=${running ? 'loader-circle' : 'sparkles'} busy=${running}
      onClick=${() => act(() => post('/display/make-videos', {}), 'Bezig met maken').then(() => setTimeout(reload, 800))}>Maken</${Btn}>`}>
    <div class="row" style="margin-bottom:10px"><span class="big mono">${ready}/${videos?.length || 0}</span><span class="muted small">klaar</span></div>
    ${running && html`<div class="small muted" style="margin-bottom:8px">${job.current}…</div><div class="progress indet"><i></i></div>`}
    <div class="chips" style="margin-top:10px">${(videos || []).map((v) => html`<${Chip} tone=${v.ready ? 'ok' : ''} icon=${v.ready ? 'check' : 'circle'}>${v.name}</${Chip}>`)}</div>
  </${Panel}>`;
}

function Clock({ t, reload }) {
  const diff = t ? Math.round(t - Date.now() / 1000) : 0;
  return html`<${Panel} title="Klok" icon="clock" tint="system">
    <div class="row">
      <div class="grow"><div class="big mono">${t ? new Date(t * 1000).toLocaleTimeString('nl-BE') : '—'}</div>
        <div class=${'small ' + (Math.abs(diff) > 30 ? 'warn-t' : 'faint')}>${Math.abs(diff) > 30 ? `${diff > 0 ? '+' : ''}${diff} s t.o.v. dit toestel` : 'gelijk met dit toestel'}</div></div>
      <${Btn} icon="refresh-cw" onClick=${() => act(() => post('/system/time', { epoch: Date.now() / 1000 }), 'Klok gelijkgezet').then(reload)}>Gelijkzetten</${Btn}>
    </div>
  </${Panel}>`;
}

function Power() {
  const [ask, setAsk] = useState(null);
  const acts = { reboot: ['Herstarten?', 'Herstarten', 'rotate-ccw'], poweroff: ['Uitschakelen?', 'Uitschakelen', 'power'], restart: ['App herstarten?', 'App herstarten', 'refresh-cw'] };
  return html`<${Panel} title="Voeding" icon="power" tint="system">
    <div class="row wrap">
      <${Btn} icon="refresh-cw" onClick=${() => setAsk('restart')}>App herstarten</${Btn}>
      <${Btn} icon="rotate-ccw" onClick=${() => setAsk('reboot')}>Herstarten</${Btn}>
      <${Btn} kind="danger" icon="power" onClick=${() => setAsk('poweroff')}>Uitschakelen</${Btn}>
    </div>
    ${ask && html`<${Confirm} title=${acts[ask][0]} okLabel=${acts[ask][1]} danger=${ask === 'poweroff'}
      text=${ask === 'poweroff' ? 'Opnieuw aanzetten kan enkel aan het toestel zelf of door de stroom te herstellen.' : null}
      onClose=${() => setAsk(null)} onOk=${() => act(() => post('/system/' + ask), acts[ask][1] + '…')} />`}
  </${Panel}>`;
}

export function SystemScreen() {
  const { data, reload } = useFetch('/system', { interval: 4000 });
  const s = data?.status;
  return html`<${Top} title="Systeem" />
    <div class="grid split">
      <div class="col" style="gap:14px">
        <${Device} s=${s} />
        <${Videos} videos=${data?.videos} job=${data?.job} reload=${reload} />
        <${Panel} title="Diensten" icon="server" tint="system">
          <div class="grid g3" style="gap:8px">${(data?.services || []).map((x) => html`<div class="row small" style="gap:8px">
            <${Dot} tone=${x.active ? 'ok' : 'bad'} /><span class="mono">${x.name}</span></div>`)}</div>
        </${Panel}>
      </div>
      <div class="col" style="gap:14px">
        ${data && html`<${Identity} settings=${data.settings} reload=${reload} />`}
        ${data && html`<${Hotspot} hs=${data.settings.hotspot} reload=${reload} />`}
        <${Clock} t=${s?.time} reload=${reload} />
        <${Power} />
      </div>
    </div>`;
}

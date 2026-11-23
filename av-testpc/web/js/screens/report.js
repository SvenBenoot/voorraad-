// ---- Testrapport (afdrukken of als PDF bewaren) en logboek
import { html, useState } from '../../lib/preact-htm.js';
import { useFetch, del, act } from '../api.js';
import { Panel, Icon, Btn, Chip, Seg, Empty, Status, Confirm, fmtDate, fmtClock, cidr, speed } from '../ui.js';
import { LogoMark } from '../graphics.js';
import { Top } from '../shell.js';

export function ReportScreen() {
  const { data, reload, loading } = useFetch('/report');
  const r = data;
  const conns = (r?.connectors || []).filter((c) => c.connected);
  return html`<${Top} title="Rapport">
      <div class="row no-print" style="margin-left:auto;gap:6px">
        <${Btn} size="sm" kind="ghost" icon="refresh-cw" onClick=${reload} busy=${loading} title="Vernieuwen"><span class="hide-sm">Vernieuwen</span></${Btn}>
        <${Btn} size="sm" kind="primary" icon="printer" onClick=${() => print()} title="Afdrukken of PDF">PDF</${Btn}>
      </div>
    </${Top}>
    ${r && html`<div class="report col" style="gap:14px">
      <${Panel}>
        <div class="row" style="gap:14px"><${LogoMark} size=${44} />
          <div class="grow"><div class="title" style="font-size:20px">Testrapport · ${r.system.name}</div>
            <div class="small muted">${fmtDate(r.time)} · ${r.system.model || ''} · ${r.system.hostname}</div></div></div>
      </${Panel}>

      <h2>Beeld</h2>
      ${conns.length ? conns.map((c) => html`<${Panel} title=${c.name} icon="monitor" tint="display">
        <dl class="kv">
          <dt>Scherm</dt><dd>${c.edid?.name || c.edid?.manufacturer || '—'}</dd>
          ${c.edid && html`<dt>Fabrikant</dt><dd>${c.edid.manufacturer} ${c.edid.product_code} (${c.edid.year})</dd>`}
          ${c.edid?.serial && html`<dt>Serienummer</dt><dd>${c.edid.serial}</dd>`}
          ${c.edid?.preferred && html`<dt>Voorkeur</dt><dd>${c.edid.preferred.w}×${c.edid.preferred.h} @ ${c.edid.preferred.hz} Hz</dd>`}
          ${c.edid?.hdmi && html`<dt>HDMI</dt><dd>${c.edid.hdmi.version}${c.edid.hdmi.max_tmds_mhz ? ` · ${c.edid.hdmi.max_tmds_mhz} MHz` : ''}</dd>`}
          ${c.edid?.hdr && html`<dt>HDR</dt><dd>${c.edid.hdr.eotf.join(', ')}</dd>`}
          ${c.edid?.diagonal_inch && html`<dt>Diagonaal</dt><dd>${c.edid.diagonal_inch}″</dd>`}
          ${c.name === r.display.connector && html`<dt>Actief</dt><dd>${r.display.w}×${r.display.h}${r.display.hz ? ` @ ${r.display.hz} Hz` : ''}</dd>`}
        </dl></${Panel}>`) : html`<${Panel}><span class="muted">Geen scherm aangesloten</span></${Panel}>`}

      <h2>Audio</h2>
      <${Panel} body=${false}><div class="table-wrap"><table class="tbl"><thead><tr><th>Uitgang</th><th>Toestel</th><th>Kanalen</th></tr></thead>
        <tbody>${r.audio_outputs.map((o) => html`<tr><td><b>${o.label}</b></td><td class="muted">${o.detail}</td><td class="num">${o.max_channels}</td></tr>`)}</tbody></table></div></${Panel}>

      <h2>Netwerk</h2>
      <div class="grid g2">${r.interfaces.map((i) => html`<${Panel} title=${`${i.label} · ${i.name}`} icon=${i.kind === 'wifi' ? 'wifi' : 'ethernet-port'} tint="network">
        <dl class="kv"><dt>IPv4</dt><dd>${i.ipv4.map(cidr).join(', ') || '—'}</dd><dt>Methode</dt><dd>${i.method || '—'}</dd>
          <dt>Gateway</dt><dd>${i.gateway || '—'}</dd><dt>DNS</dt><dd>${(i.dns || []).join(', ') || '—'}</dd>
          ${i.kind === 'ethernet' && html`<dt>Link</dt><dd>${i.carrier ? `${i.speed ? speed(i.speed) : 'up'} ${i.duplex || ''}` : 'geen'}</dd>`}
          <dt>MAC</dt><dd>${i.mac}</dd></dl></${Panel}>`)}</div>
      ${r.lldp.map((n) => html`<${Panel} title="Switch (LLDP)" icon="network" tint="network"><dl class="kv">
        <dt>Switch</dt><dd>${n.system}</dd><dt>Poort</dt><dd>${n.port_id} ${n.port_desc || ''}</dd>
        ${n.vlan && html`<dt>VLAN</dt><dd>${n.vlan} ${n.vlan_name || ''}</dd>`}${n.mgmt_ip && html`<dt>Beheer</dt><dd>${n.mgmt_ip}</dd>`}</dl></${Panel}>`)}

      <h2>Dante</h2>
      <${Panel}>${r.dante.health.map((h) => html`<div class="status-row"><${Status} tone=${h.status} /><div class="grow"><b>${h.title}</b><div class="small muted">${h.text}</div></div></div>`)}</${Panel}>
      ${r.dante.devices.length > 0 && html`<${Panel} body=${false}><div class="table-wrap"><table class="tbl"><thead><tr><th>Naam</th><th>IP</th><th>Model</th><th>Tx</th><th>Rate</th></tr></thead>
        <tbody>${r.dante.devices.map((d) => html`<tr><td><b>${d.name}</b></td><td class="num">${d.ip}</td><td>${d.model || '—'}</td><td class="num">${d.tx ?? '—'}</td><td class="num">${d.rate || '—'}</td></tr>`)}</tbody></table></div></${Panel}>`}

      <h2>Metingen en acties</h2>
      <${Panel} body=${false}><div class="table-wrap"><table class="tbl"><tbody>
        ${r.log.slice(0, 60).map((l) => html`<tr><td class="num faint">${fmtDate(l.t)}</td><td><${Chip}>${l.area}</${Chip}></td><td style="white-space:normal">${l.text}</td></tr>`)}
      </tbody></table></div></${Panel}>
    </div>`}`;
}

const AREA = { beeld: ['monitor', 'display'], geluid: ['audio-lines', 'audio'], netwerk: ['network', 'network'], dante: ['waypoints', 'dante'],
  media: ['film', 'media'], systeem: ['cpu', 'system'] };

export function LogScreen() {
  const { data, reload } = useFetch('/log', { interval: 5000 });
  const [area, setArea] = useState('alle');
  const [ask, setAsk] = useState(false);
  const items = (data?.items || []).filter((l) => area === 'alle' || l.area === area);
  let lastDay = null;
  return html`<${Top} title="Logboek" />
    <div class="row wrap" style="margin-bottom:14px">
      <${Seg} value=${area} onChange=${setArea} options=${[['alle', 'Alles'], ['beeld', 'Beeld'], ['geluid', 'Audio'], ['netwerk', 'Netwerk'], ['dante', 'Dante'], ['systeem', 'Systeem']]} />
      <span class="sp"></span><${Btn} size="sm" kind="ghost" icon="trash-2" onClick=${() => setAsk(true)}>Wissen</${Btn}>
    </div>
    <${Panel} body=${false}>
      ${!items.length ? html`<${Empty} icon="scroll-text">Leeg</${Empty}>` : html`<div class="list">
        ${items.map((l) => {
          const day = new Date(l.t * 1000).toLocaleDateString('nl-BE', { weekday: 'long', day: 'numeric', month: 'long' });
          const head = day !== lastDay ? (lastDay = day) : null;
          const [ic, tint] = AREA[l.area] || ['circle-dot', 'system'];
          return html`${head && html`<div class="label" style="padding:14px 16px 6px">${head}</div>`}
            <div class="li"><span class=${'ic t-' + tint}><${Icon} name=${ic} size=${15} /></span>
              <div class="grow"><div class=${'main-t ' + (l.tone === 'red' ? 'bad-t' : l.tone === 'orange' ? 'warn-t' : '')} style="font-weight:500">${l.text}</div></div>
              <span class="mono xs faint">${fmtClock(l.t)}</span></div>`;
        })}</div>`}
    </${Panel}>
    ${ask && html`<${Confirm} title="Logboek wissen?" okLabel="Wissen" danger onClose=${() => setAsk(false)} onOk=${() => act(() => del('/log')).then(reload)} />`}`;
}

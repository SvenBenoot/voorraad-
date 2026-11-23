// ---- Dante en AES67: gezondheid, klok, toestellen en streams
import { html, useState } from '../../lib/preact-htm.js';
import { useFetch } from '../api.js';
import { Panel, Icon, IBtn, Chip, Empty, Status, Sheet, fmtAgo } from '../ui.js';
import { ClockTree } from '../graphics.js';
import { Top } from '../shell.js';

function Score({ health }) {
  const n = (t) => health.filter((h) => h.status === t).length;
  const bad = n('bad'), warn = n('warn'), ok = n('ok');
  const tone = bad ? 'bad' : warn ? 'warn' : 'ok';
  const R = 44, L = 2 * Math.PI * R, total = Math.max(1, health.length);
  const c = { ok: '#34d399', warn: '#fbbf24', bad: '#fb7185' }[tone];
  return html`<div class="row" style="gap:18px">
    <svg width="110" height="110" viewBox="0 0 110 110" role="img" aria-label=${`${ok} van ${health.length} in orde`}>
      <circle cx="55" cy="55" r=${R} fill="none" stroke="#1c242e" stroke-width="9" />
      <circle cx="55" cy="55" r=${R} fill="none" stroke=${c} stroke-width="9" stroke-linecap="round"
        stroke-dasharray=${`${(L * ok) / total} ${L}`} transform="rotate(-90 55 55)" style=${`filter:drop-shadow(0 0 6px ${c}66)`} />
      <text x="55" y="58" text-anchor="middle" font-size="24" font-weight="700" fill="#e9eef4" class="m">${ok}/${health.length}</text>
      <text x="55" y="76" text-anchor="middle" font-size="9" fill="#94a1b2" letter-spacing="1">IN ORDE</text>
    </svg>
    <div class="grow">
      <div class="title" style="font-size:18px">${bad ? 'Problemen gevonden' : warn ? 'Aandachtspunten' : 'Netwerk ziet er goed uit'}</div>
      <div class="chips" style="margin-top:8px">
        ${ok > 0 && html`<${Chip} tone="ok">${ok} ok</${Chip}>`}${warn > 0 && html`<${Chip} tone="warn">${warn} let op</${Chip}>`}${bad > 0 && html`<${Chip} tone="bad">${bad} fout</${Chip}>`}
      </div>
    </div>
  </div>`;
}

function Device({ d, onClose }) {
  return html`<${Sheet} title=${d.name} icon="waypoints" onClose=${onClose}>
    <dl class="kv">
      <dt>IP</dt><dd>${d.ip || '—'}</dd>
      <dt>Fabrikant</dt><dd>${d.manufacturer || '—'}</dd>
      <dt>Model</dt><dd>${d.model || '—'}</dd>
      <dt>Samplerate</dt><dd>${d.rate || '—'}</dd>
      <dt>Latency</dt><dd>${d.latency || '—'}</dd>
      <dt>Zendkanalen</dt><dd>${d.tx ?? '—'}</dd>
      <dt>Gezien</dt><dd>${fmtAgo(d.last_seen)} geleden</dd>
    </dl>
    ${d.channel_names?.length > 0 && html`<div class="label" style="margin:16px 0 8px">Kanalen</div>
      <div class="chips">${d.channel_names.map((c) => html`<${Chip} mono>${c}</${Chip}>`)}</div>`}
    ${Object.keys(d.txt || {}).length > 0 && html`<div class="label" style="margin:16px 0 8px">mDNS</div>
      <dl class="kv">${Object.entries(d.txt).map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>`}
  </${Sheet}>`;
}

export function DanteScreen() {
  const { data, reload } = useFetch('/dante', { interval: 3000 });
  const [open, setOpen] = useState(null);
  const health = data?.health || [];
  const devs = data?.devices || [];
  const clocks = data?.clocks || [];
  return html`<${Top} title="Dante" />
    <div class="grid split-r">
      <div class="col" style="gap:14px">
        <${Panel} title="Gezondheid" icon="shield-check" tint="dante" cls="tinted">
          <${Score} health=${health} />
          <div class="divider"></div>
          ${health.map((h) => html`<div class="status-row"><${Status} tone=${h.status} />
            <div class="grow"><div style="font-weight:600">${h.title}</div><div class="small muted">${h.text}</div></div></div>`)}
        </${Panel}>
        <${Panel} title="Klok (PTP)" icon="clock-3" tint="dante">
          ${clocks.length ? html`<${ClockTree} clocks=${clocks} />
            <div class="table-wrap" style="margin:12px -16px -16px"><table class="tbl"><thead><tr><th>IP</th><th>Rol</th><th>PTP</th><th>Sync</th></tr></thead>
              <tbody>${clocks.map((c) => html`<tr><td class="num">${c.ip}</td>
                <td>${c.role === 'leader' ? html`<${Chip} tone="acc">Leader</${Chip}>` : html`<span class="muted">Follower</span>`}</td>
                <td class="num">v${c.version} · ${c.domain}</td><td class="num">${c.interval ? `${Math.round(c.interval * 1000)} ms` : '—'}</td></tr>`)}</tbody></table></div>`
            : html`<${Empty} icon="clock-3">Nog geen klokverkeer</${Empty}>`}
        </${Panel}>
      </div>
      <div class="col" style="gap:14px">
        <${Panel} title=${`Toestellen${devs.length ? ` · ${devs.length}` : ''}`} icon="waypoints" tint="dante" body=${false}
          actions=${html`<${IBtn} icon="refresh-cw" title="Vernieuwen" onClick=${reload} />`}>
          ${!devs.length ? html`<${Empty} icon="radio-tower">Zoeken naar Dante-toestellen…</${Empty}>` : html`<div class="table-wrap" style="margin-top:6px"><table class="tbl">
            <thead><tr><th>Naam</th><th>IP</th><th>Model</th><th style="text-align:right">Tx</th><th>Rate</th><th>Latency</th></tr></thead>
            <tbody>${devs.map((d) => html`<tr style="cursor:pointer" onClick=${() => setOpen(d)}>
              <td><div class="row" style="gap:10px"><span class="dot ok" style="width:6px;height:6px"></span><b>${d.name}</b></div></td>
              <td class=${'num ' + (d.ip?.startsWith('169.254') ? 'warn-t' : '')}>${d.ip || '—'}</td>
              <td class="muted">${d.model || '—'}</td><td class="num" style="text-align:right">${d.tx ?? '—'}</td>
              <td class="num">${d.rate || '—'}</td><td class="num">${d.latency || '—'}</td></tr>`)}</tbody></table></div>`}
        </${Panel}>
        <${Panel} title="AES67-streams" icon="radio" tint="dante" body=${false}>
          ${!(data?.streams || []).length ? html`<${Empty} icon="radio">Geen SAP-aankondigingen</${Empty}>` : html`<div class="list" style="margin-top:6px">
            ${data.streams.map((s) => html`<div class="li"><span class="ic t-dante"><${Icon} name="radio" size=${16} /></span>
              <div class="grow"><div class="main-t ellipsis">${s.name || 'Stream'}</div><div class="sub-t mono">${s.multicast}:${s.port} · van ${s.origin}</div></div>
              ${s.format && html`<${Chip} mono>${s.format}</${Chip}>`}</div>`)}</div>`}
        </${Panel}>
        ${Object.keys(data?.errors || {}).length > 0 && html`<${Panel} title="Luisteraars" icon="triangle-alert">
          <dl class="kv">${Object.entries(data.errors).map(([k, v]) => html`<dt>${k}</dt><dd class="warn-t">${v}</dd>`)}</dl></${Panel}>`}
      </div>
    </div>
    ${open && html`<${Device} d=${open} onClose=${() => setOpen(null)} />`}`;
}

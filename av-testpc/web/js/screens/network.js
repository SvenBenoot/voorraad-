// ---- Netwerk: topologie, poorten, IP-instelling en tools (ping, scan, poorten, DHCP, DNS, traceroute, snelheid)
import { html, useState } from '../../lib/preact-htm.js';
import { useFetch, post, api, act, toast } from '../api.js';
import { Panel, Icon, Btn, IBtn, Chip, Seg, Sheet, Field, Empty, Status, Switch, fmtBytes, cidr, speed } from '../ui.js';
import { Topology, PingChart, Gauge } from '../graphics.js';
import { Top } from '../shell.js';

function Interfaces({ data, onEdit }) {
  return html`<div class="grid g2">
    ${(data?.interfaces || []).map((i) => html`<${Panel} title=${i.label} icon=${i.kind === 'wifi' ? 'wifi' : 'ethernet-port'} tint="network"
      actions=${html`<span class="chip mono">${i.name}</span>
        ${i.kind === 'ethernet' && html`<${Btn} size="sm" icon="pencil" onClick=${() => onEdit(i)}>IP</${Btn}>`}`}>
      <div class="row" style="margin-bottom:14px">
        <div class="grow"><div class="big mono">${i.ipv4[0]?.address || '—'}</div>
          <div class="small faint mono">${i.ipv4[0] ? `/${i.ipv4[0].prefix}` : i.carrier ? 'geen IPv4-adres' : 'geen link'}</div></div>
        <${Chip} tone=${i.method === 'static' ? 'acc' : i.method === 'hotspot' ? 'acc' : ''}>${{ dhcp: 'DHCP', static: 'Vast IP', 'link-local': 'Link-local', hotspot: 'Hotspot' }[i.method] || '—'}</${Chip}>
      </div>
      <dl class="kv">
        ${i.kind === 'ethernet' && html`<dt>Link</dt><dd class=${i.carrier ? (i.speed >= 1000 ? 'ok-t' : 'warn-t') : 'bad-t'}>${i.carrier ? `${i.speed ? speed(i.speed) : 'up'} · ${i.duplex || ''}` : 'geen kabel'}</dd>`}
        ${i.hotspot && html`<dt>SSID</dt><dd>${i.hotspot.ssid}</dd>`}
        <dt>Gateway</dt><dd>${i.gateway || '—'}</dd>
        <dt>DNS</dt><dd>${i.dns?.join(', ') || '—'}</dd>
        <dt>MAC</dt><dd>${i.mac}</dd>
        ${i.eee != null && html`<dt>EEE</dt><dd class=${i.eee ? 'warn-t' : ''}>${i.eee ? 'aan' : 'uit'}</dd>`}
        ${i.stats && html`<dt>Verkeer</dt><dd>↓ ${fmtBytes(i.stats.rx_bytes)} · ↑ ${fmtBytes(i.stats.tx_bytes)}</dd>`}
        ${i.stats && (i.stats.rx_errors || i.stats.tx_errors) ? html`<dt>Fouten</dt><dd class="bad-t">${i.stats.rx_errors} rx · ${i.stats.tx_errors} tx</dd>` : null}
      </dl>
    </${Panel}>`)}
  </div>`;
}

function IpSheet({ iface, onClose, onSaved }) {
  const [f, set] = useState({ method: iface.method === 'static' || iface.method === 'link-local' ? iface.method : 'dhcp',
    address: iface.ipv4[0]?.address || '', prefix: iface.ipv4[0]?.prefix || 24, gateway: iface.gateway || '', dns: (iface.dns || []).join(', ') });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await act(() => post('/network/ip', { iface: iface.name, ...f, dns: f.dns.split(/[ ,]+/).filter(Boolean) }));
    setBusy(false);
    if (r) { toast(r.message, r.ok ? 'ok' : 'bad'); if (r.ok) { onSaved(); onClose(); } }
  };
  return html`<${Sheet} title=${`IP-instelling · ${iface.name}`} icon="ethernet-port" onClose=${onClose}>
    <div class="col" style="gap:14px">
      <${Seg} block value=${f.method} onChange=${(m) => set({ ...f, method: m })} options=${[['dhcp', 'DHCP'], ['static', 'Vast'], ['link-local', 'Link-local']]} />
      ${f.method === 'static' && html`
        <div class="row" style="align-items:flex-end">
          <div class="grow"><${Field} label="IP-adres"><input class="input mono" inputmode="decimal" value=${f.address} onInput=${(e) => set({ ...f, address: e.target.value })} placeholder="192.168.1.50" /></${Field}></div>
          <div style="width:90px"><${Field} label="Prefix"><input class="input mono" type="number" min="1" max="32" value=${f.prefix} onInput=${(e) => set({ ...f, prefix: +e.target.value })} /></${Field}></div>
        </div>
        <${Field} label="Gateway"><input class="input mono" inputmode="decimal" value=${f.gateway} onInput=${(e) => set({ ...f, gateway: e.target.value })} placeholder="optioneel" /></${Field}>
        <${Field} label="DNS"><input class="input mono" value=${f.dns} onInput=${(e) => set({ ...f, dns: e.target.value })} placeholder="optioneel" /></${Field}>`}
      ${f.method === 'link-local' && html`<p class="small muted" style="margin:0">169.254.x.x — zoals Dante-toestellen zonder DHCP.</p>`}
      <div class="row"><${Icon} name="wifi" size=${15} cls="faint" /><span class="small faint grow">De hotspot blijft bereikbaar.</span>
        <${Btn} kind="primary" icon="check" busy=${busy} onClick=${save}>Opslaan</${Btn}></div>
    </div>
  </${Sheet}>`;
}

// ---- tools

function HostForm({ placeholder = 'IP-adres of naam', onRun, busy, label = 'Start', extra, initial = '' }) {
  const [h, setH] = useState(initial);
  return html`<form class="inline-form" onSubmit=${(e) => { e.preventDefault(); h.trim() && onRun(h.trim()); }}>
    <input class="input mono" value=${h} onInput=${(e) => setH(e.target.value)} placeholder=${placeholder} autocapitalize="off" spellcheck="false" />
    ${extra}
    <${Btn} kind="primary" type="submit" icon="play" busy=${busy}>${label}</${Btn}>
  </form>`;
}

function useRun(fn) {
  const [s, set] = useState({ busy: false, res: null });
  const run = async (...a) => { set({ busy: true, res: s.res }); const res = await act(() => fn(...a)); set({ busy: false, res: res ?? s.res }); };
  return [s, run];
}

function PingTool({ gateway }) {
  const [s, run] = useRun((host) => post('/network/ping', { host, count: 10 }));
  const r = s.res;
  const times = r ? r.lines.map((l) => l.match(/time=([\d.]+)/)).filter(Boolean).map((m) => +m[1]) : [];
  const vals = r ? [...times, ...Array(Math.max(0, r.sent - times.length)).fill(null)] : [];
  return html`<${HostForm} onRun=${run} busy=${s.busy} initial=${gateway || ''} />
    ${r && html`<div class="col" style="gap:14px;margin-top:16px">
      <div class="stats">
        <div class="stat"><span class="label">Ontvangen</span><span class=${'v ' + (r.loss ? 'warn-t' : 'ok-t')}>${r.received}/${r.sent}</span></div>
        <div class="stat"><span class="label">Gem.</span><span class="v">${r.avg ?? '—'}<small>ms</small></span></div>
        <div class="stat"><span class="label">Min / max</span><span class="v">${r.min ?? '—'}<small>/ ${r.max ?? '—'}</small></span></div>
      </div>
      ${vals.length > 0 && html`<${PingChart} values=${vals} />`}
    </div>`}`;
}

function ScanTool() {
  const [s, run] = useRun(() => post('/network/scan'));
  const [q, setQ] = useState('');
  const r = s.res;
  const list = (r?.devices || []).filter((d) => !q || JSON.stringify(d).toLowerCase().includes(q.toLowerCase()));
  return html`<div class="row">
      <${Btn} kind="primary" icon="radar" busy=${s.busy} onClick=${() => run()}>Netwerk scannen</${Btn}>
      ${r && html`<span class="small muted mono">${r.subnet} · ${r.devices.length} toestellen</span>`}
      ${r?.devices.length > 6 && html`<input class="input" style="max-width:200px;margin-left:auto;height:34px" placeholder="Filter" value=${q} onInput=${(e) => setQ(e.target.value)} />`}
    </div>
    ${s.busy && html`<div class="progress indet" style="margin-top:14px"><i></i></div>`}
    ${r?.error && html`<p class="bad-t small">${r.error}</p>`}
    ${list.length > 0 && html`<div class="table-wrap" style="margin:14px -16px -16px"><table class="tbl">
      <thead><tr><th>IP</th><th>Fabrikant</th><th>MAC</th><th>Naam</th></tr></thead>
      <tbody>${list.map((d) => html`<tr><td class="num">${d.ip}</td><td>${d.vendor || html`<span class="faint">onbekend</span>`}</td>
        <td class="num faint">${d.mac}</td><td class="faint">${d.name || ''}</td></tr>`)}</tbody></table></div>`}`;
}

function PortTool() {
  const [ports, setPorts] = useState('');
  const [s, run] = useRun((host) => post('/network/ports', { host, ports: ports ? ports.split(/[ ,]+/).map(Number).filter(Boolean) : null }));
  const r = s.res;
  return html`<${HostForm} onRun=${run} busy=${s.busy} label="Test"
      extra=${html`<input class="input mono" style="max-width:150px" value=${ports} onInput=${(e) => setPorts(e.target.value)} placeholder="poorten (AV)" />`} />
    ${r && html`<div class="chips" style="margin-top:16px">
      ${r.results.map((p) => html`<${Chip} tone=${p.open ? 'ok' : ''} mono title=${p.state || `${p.ms} ms`}>
        ${p.port}${p.service ? ` · ${p.service}` : ''}</${Chip}>`)}</div>`}`;
}

function DhcpTool() {
  const [s, run] = useRun(() => post('/network/dhcp'));
  const r = s.res;
  return html`<${Btn} kind="primary" icon="search" busy=${s.busy} onClick=${() => run()}>DHCP-servers zoeken</${Btn}>
    ${r && html`<div style="margin-top:16px">
      ${r.error ? html`<p class="bad-t small">${r.error}</p>` : !r.offers.length ? html`<div class="row"><${Status} tone="bad" /><span>Geen DHCP-server gevonden</span></div>` : html`
        ${r.offers.length > 1 && html`<div class="row" style="margin-bottom:12px"><${Status} tone="warn" /><b>${r.offers.length} DHCP-servers op het netwerk</b></div>`}
        <div class="grid g2">${r.offers.map((o) => html`<div class="stat"><span class="label">Server</span><span class="v">${o.server}</span>
          <dl class="kv" style="margin-top:8px"><dt>Biedt</dt><dd>${o.offered_ip}</dd><dt>Masker</dt><dd>${o.netmask || '—'}</dd>
          <dt>Router</dt><dd>${o.router || '—'}</dd><dt>DNS</dt><dd>${(o.dns || []).join(', ') || '—'}</dd>
          <dt>Lease</dt><dd>${o.lease_s ? `${Math.round(o.lease_s / 3600)} u` : '—'}</dd></dl></div>`)}</div>`}
    </div>`}`;
}

function DnsTool() {
  const [s, run] = useRun((name) => post('/network/dns', { name }));
  const r = s.res;
  return html`<${HostForm} onRun=${run} busy=${s.busy} placeholder="naam of IP" label="Opzoeken" />
    ${r && html`<div class="row" style="margin-top:16px;align-items:flex-start"><${Status} tone=${r.ok ? 'ok' : 'bad'} />
      <div class="grow"><div class="mono">${r.addresses.join(', ') || r.error}</div>
        <div class="small faint">${r.reverse ? `${r.reverse} · ` : ''}${r.ms ? `${r.ms} ms` : ''}</div></div></div>`}`;
}

function TraceTool() {
  const [s, run] = useRun((host) => post('/network/traceroute', { host }));
  return html`<${HostForm} onRun=${run} busy=${s.busy} />
    ${s.res && html`<pre class="term" style="margin-top:16px">${s.res.lines.join('\n')}</pre>`}`;
}

function SpeedTool({ iperf, ip }) {
  const [st, set] = useState({ phase: null, down: 0, up: 0, ping: 0 });
  const run = async () => {
    const r = { down: 0, up: 0, ping: 0 };
    try {
      set({ ...r, phase: 'ping' });
      const pings = [];
      for (let i = 0; i < 8; i++) { const t = performance.now(); await fetch('/api/speed/ping', { cache: 'no-store' }); pings.push(performance.now() - t); }
      r.ping = Math.min(...pings);
      set({ ...r, phase: 'down' });
      let t0 = performance.now(), bytes = 0;
      const res = await fetch('/api/speed/down?mb=200', { cache: 'no-store' });
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
        const dt = (performance.now() - t0) / 1000;
        if (dt > 0.2) { r.down = (bytes * 8) / dt / 1e6; set({ ...r, phase: 'down' }); }
        if (dt > 8) { reader.cancel(); break; }
      }
      set({ ...r, phase: 'up' });
      const blob = new Uint8Array(8 << 20);
      t0 = performance.now(); bytes = 0;
      while ((performance.now() - t0) / 1000 < 6) {
        await fetch('/api/speed/up', { method: 'POST', body: blob });
        bytes += blob.length;
        r.up = (bytes * 8) / ((performance.now() - t0) / 1000) / 1e6;
        set({ ...r, phase: 'up' });
      }
      set({ ...r, phase: 'done' });
      post('/speed/result', r).catch(() => {});
    } catch (e) { toast('Snelheidstest mislukt', 'bad'); set({ ...r, phase: null }); }
  };
  const busy = st.phase && st.phase !== 'done';
  const max = Math.max(1000, st.down, st.up) > 1000 ? 2500 : 1000;
  return html`<div class="grid g3" style="align-items:center">
      <${Gauge} value=${st.down} max=${max} label="DOWNLOAD" active=${st.phase === 'down'} color="#46c8ff" />
      <${Gauge} value=${st.up} max=${max} label="UPLOAD" active=${st.phase === 'up'} color="#36e0b0" />
      <div class="col" style="gap:12px">
        <div class="stat"><span class="label">Ping</span><span class="v">${st.ping ? st.ping.toFixed(1) : '—'}<small>ms</small></span></div>
        <${Btn} kind="primary" size="lg" icon="gauge" busy=${busy} onClick=${run}>${st.phase === 'done' ? 'Opnieuw' : 'Start test'}</${Btn}>
      </div>
    </div>
    <div class="row small faint" style="margin-top:12px;gap:8px">
      <${Icon} name="smartphone" size=${14} />dit toestel ↔ testpc
      ${iperf?.running && html`<span class="sp"></span><span class="mono">iperf3 -c ${ip || 'testpc'}</span>`}
    </div>`;
}

const TOOLS = [['ping', 'Ping', 'activity'], ['scan', 'Scan', 'radar'], ['speed', 'Snelheid', 'gauge'], ['ports', 'Poorten', 'plug'],
  ['dhcp', 'DHCP', 'server'], ['dns', 'DNS', 'globe'], ['trace', 'Traceroute', 'route']];

function Tools({ data }) {
  const [tool, setTool] = useState('ping');
  const lan = (data?.interfaces || []).find((i) => i.name === data?.lan);
  return html`<${Panel} title="Tools" icon="wand-sparkles" tint="network">
    <${Seg} value=${tool} onChange=${setTool} options=${TOOLS.map(([v, l, i]) => [v, l, i === 'route' ? 'git-fork' : i])} cls="t-network" />
    <div style="margin-top:18px">
      ${tool === 'ping' && html`<${PingTool} gateway=${lan?.gateway} />`}
      ${tool === 'scan' && html`<${ScanTool} />`}
      ${tool === 'speed' && html`<${SpeedTool} iperf=${data?.iperf} ip=${lan?.ipv4?.[0]?.address} />`}
      ${tool === 'ports' && html`<${PortTool} />`}
      ${tool === 'dhcp' && html`<${DhcpTool} />`}
      ${tool === 'dns' && html`<${DnsTool} />`}
      ${tool === 'trace' && html`<${TraceTool} />`}
    </div>
  </${Panel}>`;
}

function Neighbor({ n }) {
  if (!n) return null;
  return html`<dl class="kv">
    <dt>Switch</dt><dd>${n.system || '—'}</dd>
    <dt>Poort</dt><dd>${n.port_id || '—'}${n.port_desc && n.port_desc !== n.port_id ? ` · ${n.port_desc}` : ''}</dd>
    ${n.vlan && html`<dt>VLAN</dt><dd>${n.vlan}${n.vlan_name ? ` · ${n.vlan_name}` : ''}</dd>`}
    ${n.mgmt_ip && html`<dt>Beheer</dt><dd>${n.mgmt_ip}</dd>`}
    ${n.description && html`<dt>Model</dt><dd>${n.description}</dd>`}
    <dt>Protocol</dt><dd>${n.via || 'LLDP'}</dd>
  </dl>`;
}

export function NetworkScreen() {
  const net = useFetch('/network', { interval: 5000 });
  const [edit, setEdit] = useState(null);
  const d = net.data;
  const lan = (d?.interfaces || []).find((i) => i.name === d?.lan);
  const n = d?.lldp?.find((x) => x.interface === d?.lan) || d?.lldp?.[0];
  return html`<${Top} title="Netwerk" />
    <div class="col" style="gap:14px">
      <${Panel} title="Verbinding" icon="share-2" tint="network" cls="tinted"
        actions=${html`<${IBtn} icon="refresh-cw" title="Vernieuwen" onClick=${net.reload} />`}>
        <${Topology} lan=${lan} lldp=${n ? [n] : null} />
        ${n && html`<div class="divider"></div><${Neighbor} n=${n} />`}
      </${Panel}>
      <${Interfaces} data=${d} onEdit=${setEdit} />
      <${Tools} data=${d} />
    </div>
    ${edit && html`<${IpSheet} iface=${edit} onClose=${() => setEdit(null)} onSaved=${net.reload} />`}`;
}

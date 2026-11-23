// ---- Praten met de testpc
import { useEffect, useState, useRef, useCallback } from '../lib/preact-htm.js';

const listeners = { auth: new Set(), toast: new Set(), live: new Set() };
export const on = (ev, fn) => { listeners[ev].add(fn); return () => listeners[ev].delete(fn); };
const emit = (ev, v) => listeners[ev].forEach((f) => f(v));

export class ApiError extends Error {}

export async function api(path, { method = 'GET', body, form } = {}) {
  const opt = { method, headers: {}, credentials: 'same-origin' };
  const tok = localStorageGet('avpin');
  if (tok) opt.headers['x-pin-token'] = tok;
  if (form) opt.body = form;
  else if (body !== undefined) { opt.headers['content-type'] = 'application/json'; opt.body = JSON.stringify(body); }
  let res;
  try { res = await fetch('/api' + path, opt); } catch { throw new ApiError('Testpc niet bereikbaar'); }
  if (res.status === 401) { emit('auth', true); throw new ApiError('Pincode nodig'); }
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : await res.blob();
  if (!res.ok) throw new ApiError((data && data.detail) || `Fout ${res.status}`);
  return data;
}
export const post = (p, body = {}) => api(p, { method: 'POST', body });
export const del = (p) => api(p, { method: 'DELETE' });

export function localStorageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
export function localStorageSet(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* privé-venster */ } }

// ---- meldingen

export function toast(text, tone = 'ok') { emit('toast', { text, tone, id: Math.random() }); }

/** Voert een actie uit, toont een fout als melding en ververst daarna de live-status. */
export async function act(fn, okText) {
  try {
    const r = await fn();
    if (okText) toast(okText, 'ok');
    refreshLive();
    return r;
  } catch (e) {
    toast(e.message || String(e), 'bad');
    return undefined;
  }
}

// ---- live-status (elke 2 s, trager als het tabblad verborgen is)

let live = null, timer = null, online = true;
export function refreshLive() { clearTimeout(timer); poll(); }
async function poll() {
  try {
    live = await api('/state');
    online = true;
  } catch (e) {
    online = !(e.message || '').includes('bereikbaar') ? online : false;
  }
  emit('live', { live, online });
  timer = setTimeout(poll, document.hidden ? 10000 : 2000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshLive(); });

export function useLive() {
  const [s, set] = useState({ live, online });
  useEffect(() => { const off = on('live', set); if (!timer) poll(); return off; }, []);
  return s;
}

/** Gegevens ophalen; met interval wordt het om de zoveel ms opnieuw gevraagd. */
export function useFetch(path, { interval, deps = [] } = {}) {
  const [state, set] = useState({ data: null, error: null, loading: true });
  const alive = useRef(true);
  const load = useCallback(async () => {
    if (!path) return;
    try {
      const data = await api(path);
      if (alive.current) set({ data, error: null, loading: false });
    } catch (e) {
      if (alive.current) set((s) => ({ ...s, error: e.message, loading: false }));
    }
  }, [path]);
  useEffect(() => {
    alive.current = true;
    load();
    const t = interval ? setInterval(() => !document.hidden && load(), interval) : null;
    return () => { alive.current = false; clearInterval(t); };
  }, [path, ...deps]);
  return { ...state, reload: load, set: (data) => set((s) => ({ ...s, data })) };
}

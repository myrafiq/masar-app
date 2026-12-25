// One interface, two back ends: the real server, or an in-page stand-in for the preview.
import { check, cairoNow, byId, answer } from './core.js';
import { STORIES } from './stories.js';
export const PREVIEW = !!globalThis.MASAR_PREVIEW;
const listeners = new Set();
export const onChange = (f) => listeners.add(f);
const tell = () => listeners.forEach((f) => f());
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('masar.' + k)) ?? d; } catch { return d; } };
export const save = (k, v) => { try { localStorage.setItem('masar.' + k, JSON.stringify(v)); } catch { /* private mode */ } };
export { load };

export const live = { clock: PREVIEW ? '10:00' : load('clock', ''), statuses: PREVIEW ? {} : load('statuses', {}), online: true };
export const now = () => cairoNow(live.clock);
async function call(method, path, body) {
  const r = await fetch('/api' + path, { method, headers: method === 'GET' ? {} : { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
  const v = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(v.error || 'err'), { status: r.status }); return v;
}
const mock = { claims: [], pending: [], hotels: [['cairo', 'فندق تجريبي ١'], ['luxor', 'فندق تجريبي ٢'], ['aswan', 'فندق تجريبي ٣']].map(([gov, name], i) => ({ id: i + 1, gov, name, phone: '', site: '', price_from: null, checkin: '14:00', checkout: '12:00', demo: 1 })) };

export async function refresh() {
  if (PREVIEW) return;
  try { const v = await call('GET', '/status'); Object.assign(live, { clock: v.clock, statuses: v.statuses, online: true }); save('clock', v.clock); save('statuses', v.statuses); flush(); } catch { live.online = false; }
  tell();
}
async function flush() { const q = load('queue', []); if (!q.length) return; save('queue', []); for (const c of q) await call('POST', '/claims', c).catch((e) => { if (!e.status) save('queue', [...load('queue', []), c]); }); }
export function connect() {
  if (PREVIEW) return; refresh(); const es = new EventSource('/api/events');
  es.onopen = () => { if (!live.online) refresh(); }; es.onerror = () => { live.online = false; };
  es.onmessage = (e) => { const v = JSON.parse(e.data); if (v.status) { live.statuses = v.status; live.online = true; save('statuses', v.status); } tell(); };
}
export async function claim(c) {
  const local = () => check(byId.get(c.place), live.statuses[c.place], now());
  if (PREVIEW) { const r = local(); mock.claims.push({ ...c, answer: r.answer }); return { result: r }; }
  try { return await call('POST', '/claims', c); } catch (e) { if (e.status) throw e; live.online = false; save('queue', [...load('queue', []), c].slice(-30)); return { result: local(), offline: true }; }
}
export async function gate(b) {
  if (!PREVIEW) return call('POST', '/gate', b);
  if (b.state === 'closed' && !b.reason) throw new Error('reason');
  const n = now(); live.statuses = { ...live.statuses, [b.place]: { ...b, date: n.date, at: live.clock } }; tell();
}
export async function guide(q, place, lang) {
  if (!PREVIEW) try { return (await call('POST', '/guide', { q, place, lang })).answer; } catch (e) { if (e.status === 429) throw e; }
  return answer(q, place, STORIES, lang);
}
export const hotels = async () => (PREVIEW ? mock.hotels : (await call('GET', '/hotels')).hotels);
export async function addHotel(b) { if (!PREVIEW) return call('POST', '/hotels', b); if (!b.name || b.name.length < 2 || !/^[+\d][\d\s-]{6,}$/.test(b.phone) || (b.site && !/^https:\/\//.test(b.site))) throw new Error('bad_input'); mock.pending.push({ ...b, id: Date.now(), price_from: Number(b.price_from) || null }); }
export async function stats() {
  if (!PREVIEW) return call('GET', '/stats');
  const m = new Map(); for (const c of mock.claims) { const k = c.place + '|' + c.kind; m.set(k, (m.get(k) || 0) + 1); }
  return { claims: [...m].map(([k, n]) => ({ place: k.split('|')[0], kind: k.split('|')[1], n })).sort((a, b) => b.n - a.n), pending: mock.pending };
}
export async function review(id, state) { if (!PREVIEW) return call('POST', '/hotels/review', { id, state }); const i = mock.pending.findIndex((h) => h.id === id), [h] = mock.pending.splice(i, 1); if (state === 'approved') mock.hotels.push(h); }
export const auth = { me: async () => (PREVIEW ? { role: 'editor' } : (await call('GET', '/me')).user), login: (b) => call('POST', '/login', b), register: (b) => call('POST', '/register', b), logout: () => call('POST', '/logout'), remove: () => call('DELETE', '/me'), staff: (b) => call('POST', '/staff', b), getPlan: () => call('GET', '/plan'), putPlan: (plan) => call('PUT', '/plan', { plan }) };

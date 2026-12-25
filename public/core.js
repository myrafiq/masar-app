// Pure logic shared by the server and the browser. No DOM, no network: easy to test.
import { PLACES } from './data.js';
import { INFO } from './info.js';

export const byId = new Map(PLACES.map((p) => [p.id, p]));
export const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
export const toHM = (n) => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

// Cairo date and minute of the day. `clock` ("10:00") freezes the time for a stage demo.
export function cairoNow(clock, d = new Date()) {
  const f = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${f.year}-${f.month}-${f.day}`, min: clock ? toMin(clock) : Number(f.hour) * 60 + Number(f.minute) };
}

// The gate check. Fixed order: today's closure, opening hours, same-day confirmation, then "not sure".
export function check(place, status, now) {
  const today = status && status.date === now.date ? status : null;
  const base = { note: today?.note || '', at: today?.at || null, source: today?.source || place.source || null };
  if (today?.state === 'closed') return { answer: 'closed', reason: today.reason || '', ...base };
  if (place.hours) {
    const end = toMin(place.hours.last || place.hours.close);
    if (now.min < toMin(place.hours.open) || now.min >= end) return { answer: 'hours', opens: place.hours.open, ...base };
  }
  if (today?.state === 'open') return { answer: 'open', until: place.hours?.close || null, crowd: today.crowd || 'calm', ...base };
  return { answer: 'unsure', ...base };
}

const rad = Math.PI / 180;
export function travel(a, b) { // minutes, always an estimate
  if (!a || !b) return 0;
  if (!a.lat || !b.lat) return 25;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad), y = (b.lat - a.lat) * rad;
  const km = Math.hypot(x, y) * 6371 * 1.4;
  return Math.max(10, Math.round((km < 1.2 ? km * 14 : 10 + km * 3) / 5) * 5);
}
export const visitMins = (p) => p.mins || (p.type === 'museum' ? 90 : p.type === 'beach' || p.type === 'nature' ? 120 : 60);

const heat = { out: 0, mix: 1, in: 2 };
const score = (p) => (p.rank ? p.rank : p.official ? 50 : 60);

export function makePlan({ gov, days = 1, interests = [], type = 'foreign', budget = 0 }) {
  const all = PLACES.filter((p) => p.g === gov);
  const liked = interests.length ? all.filter((p) => interests.includes(p.type)) : all;
  const pool = liked.length ? liked : all, zones = new Map();
  for (const p of pool) zones.set(p.zone, [...(zones.get(p.zone) || []), p]);
  const chunks = [];
  for (const [zone, list] of zones) {
    list.sort((a, b) => score(a) - score(b));
    for (let i = 0; i < list.length; i += 4) chunks.push({ zone, list: list.slice(i, i + 4) });
  }
  chunks.sort((a, b) => score(a.list[0]) - score(b.list[0]) || b.list.length - a.list.length);
  return { gov, type, budget: Number(budget) || 0, days: chunks.slice(0, days).map((c) => ({ zone: c.zone, items: schedule(c.list.sort((a, b) => heat[a.io] - heat[b.io] || score(a) - score(b))) })) };
}
export function schedule(list, start = 540) {
  let t = start, prev = null; const out = [];
  for (const p of list) {
    t += travel(prev, p); t = Math.ceil(t / 15) * 15;
    if (p.hours) t = Math.max(t, toMin(p.hours.open));
    if (p.hours && t + 30 > toMin(p.hours.last || p.hours.close)) continue;
    if (t > 1200) break;
    out.push({ id: p.id, t, done: false }); t += visitMins(p); prev = p;
  }
  return out;
}
export function dayCost(items, type) {
  let sum = 0, missing = 0;
  for (const i of items) { const p = byId.get(i.id), v = p.prices?.[type]; if (v == null) missing++; else sum += v; }
  return { sum, missing };
}

// Proposes a new day. It never edits the plan it is given: the visitor accepts or keeps the old one.
export function replan(plan, dayIndex, reason, arg, { statuses = {}, now }) {
  const day = plan.days[dayIndex], items = day.items.map((i) => ({ ...i })), changes = [];
  const open = (i) => !i.done;
  if (reason === 'closed') {
    const at = items.findIndex((i) => i.id === arg && open(i)); if (at < 0) return null;
    const old = byId.get(arg), used = new Set(plan.days.flatMap((d) => d.items.map((i) => i.id)));
    const fits = (p) => !p.hours || (items[at].t >= toMin(p.hours.open) && items[at].t + 30 <= toMin(p.hours.last || p.hours.close));
    const alt = PLACES.filter((p) => p.g === plan.gov && p.zone === old.zone && !used.has(p.id) && fits(p) && check(p, statuses[p.id], { ...now, min: items[at].t }).answer !== 'closed')
      .sort((a, b) => travel(old, a) - travel(old, b) || score(a) - score(b))[0];
    if (alt) { items[at] = { id: alt.id, t: items[at].t, done: false }; changes.push({ k: 'swap', from: arg, to: alt.id }); }
    else { items.splice(at, 1); changes.push({ k: 'drop', id: arg, why: 'closed' }); }
  } else if (reason === 'late') {
    const by = Math.max(5, Math.min(480, Number(arg) || 30));
    for (const i of [...items].filter(open)) {
      i.t += by; const p = byId.get(i.id);
      if ((p.hours && i.t + 30 > toMin(p.hours.last || p.hours.close)) || i.t > 1260) { items.splice(items.indexOf(i), 1); changes.push({ k: 'drop', id: i.id, why: 'late' }); }
    }
    changes.unshift({ k: 'shift', by });
  } else if (reason === 'tired') {
    const last = items.filter(open).pop(); if (!last) return null;
    items.splice(items.indexOf(last), 1); changes.push({ k: 'drop', id: last.id, why: 'tired' });
  } else if (reason === 'hot') {
    const idx = items.map((i, n) => n).filter((n) => open(items[n])), slots = idx.map((n) => items[n].t);
    const byMidday = slots.map((t, n) => [Math.abs(t - 810), n]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    const list = idx.map((n) => items[n].id).sort((a, b) => heat[byId.get(b).io] - heat[byId.get(a).io]);
    byMidday.forEach((slot, n) => { const id = list[n]; if (items[idx[slot]].id !== id) changes.push({ k: 'move', id, t: slots[slot] }); items[idx[slot]] = { id, t: slots[slot], done: false }; });
    if (!changes.length) changes.push({ k: 'same' });
  } else return null;
  return { items, changes };
}

// The guide without an AI key: it only answers from the stored record, and says so when it cannot.
const norm = (s) => s.toLowerCase().replace(/[\u064B-\u0652]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const words = { price: /سعر|بكام|تذكر|كام جنيه|price|ticket|cost|how much|prix|preis|prezzo|precio|цена|билет|票|多少/, hours: /مواعيد|فاتح|يفتح|يقفل|الساعه|امتي|hours|open|close|when|heure|uhr|orari|hora|врем|открыт|几点|开放/ };
export function findPlace(q) {
  const n = ` ${norm(q)} `; let best = null;
  for (const p of PLACES) for (const name of [p.ar, p.en, ...Object.values(p.names || {})]) {
    const ws = norm(name).split(' ').filter((w) => w.length > 2 && !/^(متحف|معبد|مسجد|جامع|دير|قصر|محميه|مقابر|بيت|قلعه|the|temple|museum|mosque|tombs|monastery|palace|and|beach|national)$/.test(w));
    if (!ws.length) continue;
    const hit = ws.filter((w) => n.includes(w.replace(/^ال/, ''))).length, s = hit / ws.length + hit * 0.1;
    if (hit && s >= 0.6 && (!best || s > best.s)) best = { p, s };
  }
  return best?.p || null;
}
export function answer(q, placeId, stories, lang) {
  const p = findPlace(q) || byId.get(placeId); if (!p) return { kind: 'unknown' };
  const n = norm(q);
  if (words.price.test(n)) return p.prices ? { kind: 'price', place: p.id, prices: p.prices, source: p.source, date: p.sourceDate } : { kind: 'noPrice', place: p.id };
  if (words.hours.test(n)) return p.hours ? { kind: 'hours', place: p.id, hours: p.hours, source: p.source, date: p.sourceDate } : { kind: 'noHours', place: p.id };
  const k = lang === 'ar' ? 'ar' : 'en', text = [...(stories[p.id]?.[k] || []), ...(stories[p.id] ? INFO[p.id][k].slice(1) : INFO[p.id][k])];
  return { kind: 'story', place: p.id, text: text.join(' ') };
}

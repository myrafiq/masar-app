import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';
import { byId, check, makePlan, replan, answer, toMin } from '../public/core.js';
import { STORIES } from '../public/stories.js';
import { INFO } from '../public/info.js';
import { PLACES, GOVS } from '../public/data.js';

const now = { date: '2026-12-25', min: 600 }, citadel = byId.get('saladin-citadel');
test('gate check follows the fixed order', () => {
  const st = (o) => ({ date: now.date, state: 'open', at: '08:30', ...o });
  assert.equal(check(citadel, null, now).answer, 'unsure');
  assert.equal(check(citadel, st(), now).answer, 'open');
  assert.equal(check(citadel, st({ date: '2026-12-24' }), now).answer, 'unsure');
  assert.equal(check(citadel, st(), { ...now, min: 1200 }).answer, 'hours');
  assert.equal(check(citadel, st({ state: 'closed', reason: 'x' }), { ...now, min: 1200 }).answer, 'closed');
  const withLast = { ...byId.get('museum-of-islamic-art'), hours: { open: '09:00', close: '17:00', last: '16:00' } };
  assert.equal(check(withLast, st(), { ...now, min: toMin('16:10') }).answer, 'hours');
});
test('every governorate gets a sane plan', () => {
  for (const g of GOVS) { const p = makePlan({ gov: g.id, days: 3 }); assert.ok(p.days.length && p.days[0].items.length, g.id); for (const d of p.days) { const ids = d.items.map((i) => byId.get(i.id)); assert.ok(ids.every((x) => x.zone === ids[0].zone)); for (let i = 1; i < d.items.length; i++) assert.ok(d.items[i].t > d.items[i - 1].t); } }
});
test('replanning keeps visited places and never edits the original', () => {
  const p = makePlan({ gov: 'luxor' }), copy = structuredClone(p); p.days[0].items[0].done = copy.days[0].items[0].done = true;
  const victim = p.days[0].items[1].id;
  for (const [r, a] of [['closed', victim], ['late', 120], ['tired'], ['hot']]) { const out = replan(p, 0, r, a, { now }); assert.deepEqual(out.items[0], p.days[0].items[0]); assert.ok(out.changes.length); }
  assert.ok(!replan(p, 0, 'closed', victim, { now }).items.some((i) => i.id === victim)); assert.deepEqual(p, copy);
  assert.equal(replan(p, 0, 'closed', p.days[0].items[0].id, { now }), null);
});
test('the guide answers from the record or says it cannot', () => {
  assert.equal(answer('احكيلي عن شجرة مريم', null, STORIES, 'ar').place, 'mary-tree'); assert.equal(answer('تذكرة الكرنك بكام؟', null, STORIES, 'ar').kind, 'price');
  assert.equal(answer('hello', null, STORIES, 'en').kind, 'unknown'); assert.equal(PLACES.length, 270);
  for (const p of PLACES) for (const l of ['ar', 'en']) assert.ok(INFO[p.id][l].every((x) => x.length > 10), p.id);
  assert.match(answer('احكيلي عن معبد دندرة', null, STORIES, 'ar').text, /حتحور/);
});
test('API: roles, sessions, claims and hotels', async (t) => {
  const s = await createApp({ DB_FILE: ':memory:', ADMIN_EMAIL: 'boss@test.local', ADMIN_PASSWORD: 'correct-horse-1', DEMO_CLOCK: '10:00', ANTHROPIC_API_KEY: '' });
  await new Promise((r) => s.listen(0, r)); t.after(() => { s.closeAllConnections(); s.close(); });
  const base = `http://localhost:${s.address().port}`;
  const call = async (m, p, b, c, h = {}) => { const r = await fetch(base + p, { method: m, headers: { ...(m !== 'GET' && { 'content-type': 'application/json' }), ...(c && { cookie: c }), ...h }, body: m === 'GET' ? undefined : JSON.stringify(b || {}) }); return { code: r.status, body: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0], raw: r.headers.get('set-cookie') }; };
  const gate = { place: 'saladin-citadel', state: 'open' };
  assert.equal((await call('POST', '/api/gate', gate)).code, 401);
  const v = await call('POST', '/api/register', { email: 'a@b.co', password: 'long-enough-1' }); assert.equal(v.code, 200); assert.match(v.raw, /HttpOnly; SameSite=Strict/);
  assert.equal((await call('POST', '/api/gate', gate, v.cookie)).code, 403); assert.equal((await call('GET', '/api/stats', null, v.cookie)).code, 403);
  assert.equal((await call('POST', '/api/login', { email: 'a@b.co', password: 'nope' })).code, 401);
  const e = await call('POST', '/api/login', { email: 'boss@test.local', password: 'correct-horse-1' }); assert.equal(e.code, 200);
  assert.equal((await call('POST', '/api/staff', { email: 'g@b.co', password: 'gate-pass-123', place: 'saladin-citadel' }, e.cookie)).code, 200);
  const g = await call('POST', '/api/login', { email: 'g@b.co', password: 'gate-pass-123' });
  assert.equal((await call('POST', '/api/gate', { ...gate, place: 'luxor-temple' }, g.cookie)).code, 403);
  assert.equal((await call('POST', '/api/claims', { place: gate.place, kind: 'closed' })).body.result.answer, 'unsure');
  assert.equal((await call('POST', '/api/gate', gate, g.cookie)).code, 200);
  assert.equal((await call('POST', '/api/claims', { place: gate.place, kind: 'closed' })).body.result.answer, 'open');
  assert.equal((await call('POST', '/api/gate', { ...gate, state: 'closed' }, g.cookie)).code, 400);
  assert.equal((await call('POST', '/api/gate', { ...gate, state: 'closed', reason: 'صيانة' }, g.cookie)).code, 200);
  assert.equal((await call('POST', '/api/claims', { place: gate.place, kind: 'closed' })).body.result.answer, 'closed');
  assert.equal((await call('POST', '/api/gate', gate, g.cookie, { origin: 'https://evil.example' })).code, 403);
  const plan = makePlan({ gov: 'aswan' }); assert.equal((await call('PUT', '/api/plan', { plan }, v.cookie)).code, 200); assert.deepEqual((await call('GET', '/api/plan', null, v.cookie)).body.plan, JSON.parse(JSON.stringify(plan)));
  assert.equal((await call('POST', '/api/hotels', { gov: 'luxor', name: 'Test', phone: '0100000000', site: 'javascript:alert(1)', checkin: '14:00', checkout: '12:00' })).code, 400);
  assert.equal((await call('POST', '/api/hotels', { gov: 'luxor', name: 'Test', phone: '0100000000', checkin: '14:00', checkout: '12:00', price_from: 900 })).code, 200);
  assert.ok(!(await call('GET', '/api/hotels')).body.hotels.some((h) => h.name === 'Test'));
  const st = (await call('GET', '/api/stats', null, e.cookie)).body; assert.equal(st.pending.length, 1); assert.equal(st.claims[0].n, 3);
  await call('POST', '/api/hotels/review', { id: st.pending[0].id, state: 'approved' }, e.cookie); assert.ok((await call('GET', '/api/hotels')).body.hotels.some((h) => h.name === 'Test'));
  assert.equal((await call('DELETE', '/api/me', {}, v.cookie)).code, 200); assert.equal((await call('GET', '/api/plan', null, v.cookie)).code, 401);
  assert.equal((await fetch(base + '/..%2fserver.js')).status, 404); assert.equal((await fetch(base + '/api/nope')).status, 404);
  let last; for (let i = 0; i < 9; i++) last = await call('POST', '/api/login', { email: 'x@y.co', password: 'bad' }); assert.equal(last.code, 429);
});

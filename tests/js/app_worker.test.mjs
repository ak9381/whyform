// The hosted app API (app-worker/src/app.js) with a fake env: CORS, body limits, invite codes, Turnstile, every cap and
// rate limit, the kill switch, the reserve and settle ledger, and the run routes. No network: fetch is mocked and the
// Turnstile secrets are Cloudflare's published test keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AccountsCore, CAPS, MAX_BODY, addrKey, app, sha256 } from '../../app-worker/src/app.js';
import { RunCore } from '../../app-worker/src/run.js';
import { newCode } from '../../app-worker/scripts/invite.mjs';

const PASS = '1x0000000000000000000000000000000AA', FAIL = '2x0000000000000000000000000000000AA'; // Cloudflare test secrets
const SITE = 'https://whyform.pages.dev', BASE = 'https://app.whyform.test';
const BRIEF = { domain: 'food', market: 'US', sells: 'snack bars', example_product: 'daybreak-bar-us', note: 'We are a food marketing agency.' };
const ADMIN = 'fake-admin-token-for-tests';

const logs = [];
console.log = (...a) => logs.push(a.join(' '));
let verifies = 0, host = 'whyform.pages.dev';
globalThis.fetch = async (url, init) => {
  assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
  verifies++;
  return Response.json({ success: init.body.get('secret') === PASS && init.body.get('response') === 'XXXX.DUMMY.TOKEN.XXXX', hostname: host });
};

class Store {
  m = new Map();
  async get(k) { return structuredClone(this.m.get(k)); }
  async put(k, v) { for (const [a, b] of Object.entries(typeof k === 'object' ? k : { [k]: v })) this.m.set(a, structuredClone(b)); }
  async delete(k) { return this.m.delete(k); }
  async deleteAll() { this.m.clear(); }
  async setAlarm(t) { this.alarm = t; }
  async deleteAlarm() { this.alarm = null; }
}

let ipN = 0;
const freshIp = () => `10.1.0.${++ipN}`;

function fake({ now = Date.now, env: extra = {} } = {}) {
  const accounts = new AccountsCore(new Store(), now), runs = new Map();
  const env = {
    TURNSTILE_SECRET: PASS, ADMIN_TOKEN: ADMIN, ...extra,
    ACCOUNTS: { idFromName: n => n, get: () => accounts },
    RUN: { idFromName: n => n, get: id => runs.get(id) ?? runs.set(id, new RunCore(new Store(), { accounts })).get(id) },
  };
  const invite = async () => { const c = newCode(); await accounts.addInvite(await sha256(c)); return c; };
  return { env, accounts, runs, invite };
}

function api(env, method, path, { code, body, ip = freshIp(), origin = SITE, headers = {} } = {}) {
  const h = { 'cf-connecting-ip': ip, ...(origin ? { Origin: origin } : {}), ...(code ? { Authorization: `Bearer ${code}` } : {}), ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  return app.fetch(new Request(BASE + path, { method, headers: h, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }), env);
}
const start = (env, code, opts = {}) => api(env, 'POST', '/api/runs', { code, body: { brief: BRIEF, turnstile: 'XXXX.DUMMY.TOKEN.XXXX', ...opts.extra }, ...opts });
const startId = async (env, code, opts) => { const r = await start(env, code, opts); assert.equal(r.status, 201, await r.clone().text()); return (await r.json()).id; };
const err = async r => (await r.json()).error;

test('health is public; CORS allows only whyform.pages.dev, and localhost:8790 only when DEV is set', async () => {
  const f = fake();
  const ok = await api(f.env, 'GET', '/api/health');
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, paused: false });
  assert.equal(ok.headers.get('access-control-allow-origin'), SITE);
  assert.equal((await api(f.env, 'GET', '/api/health', { origin: null })).headers.get('access-control-allow-origin'), null);
  for (const o of ['https://evil.example', 'http://localhost:8790', 'null']) {
    const no = await api(f.env, 'GET', '/api/health', { origin: o });
    assert.equal(no.status, 403, o);
    assert.equal(no.headers.get('access-control-allow-origin'), null);
  }
  const dev = fake({ env: { DEV: '1' } });
  assert.equal((await api(dev.env, 'GET', '/api/health', { origin: 'http://localhost:8790' })).headers.get('access-control-allow-origin'), 'http://localhost:8790');
  for (const o of ['http://localhost:8101', 'http://localhost:8790']) assert.equal((await api(dev.env, 'GET', '/api/health', { origin: o })).headers.get('access-control-allow-origin'), o);
  assert.equal((await api(f.env, 'GET', '/api/health', { origin: 'http://localhost:8101' })).status, 403); // never without DEV
  for (const o of ['https://localhost:8101', 'http://localhost:8101.evil.example', 'http://evil.example']) assert.equal((await api(dev.env, 'GET', '/api/health', { origin: o })).status, 403, o);
  const pre = await api(f.env, 'OPTIONS', '/api/runs');
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-headers'), /Authorization/);
  assert.equal(pre.headers.get('access-control-allow-credentials'), null);
  assert.equal((await api(f.env, 'GET', '/nope')).status, 404);
});

test('invite script: 128 random bits, printed once; the admin route stores only the SHA-256 and needs ADMIN_TOKEN', async () => {
  const f = fake(), code = newCode();
  assert.match(code, /^[0-9a-f]{32}$/);
  assert.notEqual(code, newCode());
  const hash = await sha256(code);
  assert.equal((await api(f.env, 'POST', '/api/admin/invites', { body: { hash } })).status, 401);
  assert.equal((await api(f.env, 'POST', '/api/admin/invites', { body: { hash }, headers: { Authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await api(f.env, 'POST', '/api/admin/invites', { body: { hash: code }, headers: { Authorization: `Bearer ${ADMIN}` } })).status, 400);
  assert.equal((await api(f.env, 'POST', '/api/admin/invites', { body: { hash }, headers: { Authorization: `Bearer ${ADMIN}` } })).status, 201);
  assert.equal((await api(f.env, 'POST', '/api/admin/invites', { body: { hash }, headers: { Authorization: `Bearer ${ADMIN}` } })).status, 409);
  const stored = JSON.stringify([...f.accounts.store.m]);
  assert.ok(stored.includes(hash) && !stored.includes(code));
  await startId(f.env, code);
  const off = fake({ env: { ADMIN_TOKEN: undefined } }); // no secret set: the admin routes do not exist
  assert.equal((await api(off.env, 'POST', '/api/admin/invites', { body: { hash }, headers: { Authorization: 'Bearer undefined' } })).status, 404);
});

test('a run starts with a code and a Turnstile token, returns its id, and is readable only with that code', async () => {
  const f = fake(), code = await f.invite(), other = await f.invite();
  const res = await start(f.env, code);
  assert.equal(res.status, 201);
  const { id } = await res.json();
  assert.match(id, /^[0-9a-f-]{36}$/);
  const got = await api(f.env, 'GET', `/api/runs/${id}`, { code });
  assert.equal(got.status, 200);
  const view = await got.json();
  assert.deepEqual([view.id, view.planner, view.state, view.brief, view.plan, view.cost_usd], [id, 'hosted', 'new', BRIEF, null, 0]);
  assert.ok(f.runs.get(id).store.alarm > 0); // the plan pass is scheduled
  assert.equal((await api(f.env, 'GET', `/api/runs/${id}`, { code: other })).status, 404);
  assert.equal((await api(f.env, 'GET', `/api/runs/${id}`)).status, 401);
  assert.equal((await api(f.env, 'GET', '/api/runs/not-a-uuid', { code })).status, 404);
  assert.equal((await api(f.env, 'PUT', `/api/runs/${id}`, { code })).status, 405);
  const graph = await api(f.env, 'GET', `/api/runs/${id}/graph`, { code });
  assert.deepEqual([graph.status, await err(graph)], [409, 'Nothing is loaded for this run.']);
  const appr = await api(f.env, 'POST', `/api/runs/${id}/approvals`, { code, body: { approvals: [] } });
  assert.equal(appr.status, 409);
  assert.match(await err(appr), /no plan to approve yet/);
});

test('bad codes get 401; five failures from one address lock it for the hour, even for a good code', async () => {
  let t = Date.UTC(2026, 11, 10, 9, 15);
  const f = fake({ now: () => t }), code = await f.invite(), ip = freshIp();
  for (const bad of ['short', newCode(), 'g'.repeat(32), code.toUpperCase()]) {
    const r = await start(f.env, bad, { ip });
    assert.equal(r.status, 401, bad);
    assert.equal(await err(r), 'That invite code is not valid.');
  }
  assert.equal((await api(f.env, 'GET', '/api/health', { ip, headers: { Authorization: 'Bearer nope' } })).status, 200); // health ignores codes
  assert.equal((await start(f.env, undefined, { ip })).status, 401); // fifth failure: no header
  const locked = await start(f.env, code, { ip });
  assert.equal(locked.status, 429);
  assert.equal(locked.headers.get('retry-after'), String(45 * 60));
  assert.equal((await start(f.env, code)).status, 201); // another address
  t += 50 * 60000; // the next clock hour
  assert.equal((await start(f.env, code, { ip })).status, 409); // unlocked; the code already has its one active run
});

test('Turnstile is checked on the server: the fail key, a missing token and a missing secret are refused', async () => {
  const f = fake(), code = await f.invite();
  const before = verifies;
  assert.equal((await start(f.env, code, { extra: { turnstile: '' } })).status, 403);
  assert.equal(verifies, before); // no call for an empty token
  const bad = fake({ env: { TURNSTILE_SECRET: FAIL } }), code2 = await bad.invite();
  const r = await start(bad.env, code2);
  assert.equal(r.status, 403);
  assert.equal(await err(r), 'The human check failed. Reload the page and try again.');
  assert.equal(verifies, before + 1);
  const none = fake({ env: { TURNSTILE_SECRET: undefined } }), code3 = await none.invite();
  assert.equal((await start(none.env, code3)).status, 503);
  assert.equal(none.runs.size + bad.runs.size + f.runs.size, 0);
  assert.equal((await start(f.env, code)).status, 201);
});

test('the brief: food only, 80 characters a field, 600 for the note, no unknown fields', async () => {
  const f = fake(), code = await f.invite();
  const cases = [
    [{ ...BRIEF, note: 'x'.repeat(601) }, 'Keep the note under 600 characters.'],
    [{ ...BRIEF, sells: 'x'.repeat(81) }, 'Keep the sells field under 80 characters.'],
    [{ ...BRIEF, domain: 'pets' }, 'Only the food domain runs here for now.'],
    [{ ...BRIEF, market: ' ' }, 'The brief needs a market.'],
    [{ ...BRIEF, extra: 'x' }, 'The brief has an unknown field: extra.'],
    [{ ...BRIEF, market: 3 }, 'The brief needs a market.'],
    [null, 'Send a brief.'],
  ];
  for (const [brief, msg] of cases) assert.equal(await err(await start(f.env, code, { extra: { brief } })), msg);
  assert.equal((await start(f.env, code, { extra: { brief: { ...BRIEF, note: 'x'.repeat(600), sells: 'y'.repeat(80) } } })).status, 201);
});

test('body limit 64 KB by header and by stream; bad JSON is 400', async () => {
  const f = fake(), code = await f.invite();
  const big = JSON.stringify({ brief: BRIEF, turnstile: 'x', pad: 'a'.repeat(MAX_BODY) });
  assert.equal((await api(f.env, 'POST', '/api/runs', { code, body: big })).status, 413);
  const bytes = new TextEncoder().encode(big);
  const stream = new ReadableStream({ start(c) { c.enqueue(bytes.slice(0, 1000)); c.enqueue(bytes.slice(1000)); c.close(); } });
  const req = new Request(`${BASE}/api/runs`, { method: 'POST', body: stream, duplex: 'half', headers: { Origin: SITE, Authorization: `Bearer ${code}`, 'cf-connecting-ip': freshIp() } });
  assert.equal(req.headers.get('content-length'), null);
  assert.equal((await app.fetch(req, f.env)).status, 413);
  assert.equal((await api(f.env, 'POST', '/api/runs', { code, body: '{nope' })).status, 400);
  assert.equal((await api(f.env, 'POST', '/api/runs', { code, body: '[1]' })).status, 400);
});

test('kill switch: starts and new reservations stop, reads still work, and it lifts', async () => {
  const f = fake(), code = await f.invite();
  const id = await startId(f.env, code);
  const admin = { headers: { Authorization: `Bearer ${ADMIN}` } };
  assert.equal((await api(f.env, 'POST', '/api/admin/pause', { body: { paused: 'yes' }, ...admin })).status, 400);
  assert.equal((await api(f.env, 'POST', '/api/admin/pause', { body: { paused: true }, ...admin })).status, 200);
  assert.deepEqual(await (await api(f.env, 'GET', '/api/health')).json(), { ok: true, paused: true });
  await f.accounts.finish(id);
  const r = await start(f.env, code);
  assert.equal(r.status, 503);
  assert.equal(await err(r), 'Hosted runs are paused.');
  assert.deepEqual(await f.accounts.reserve(id, 0.5), { ok: false, status: 503, message: 'Hosted runs are paused.' });
  assert.equal((await api(f.env, 'GET', `/api/runs/${id}`, { code })).status, 200);
  await api(f.env, 'POST', '/api/admin/pause', { body: { paused: false }, ...admin });
  assert.equal((await start(f.env, code)).status, 201);
});

test('per code: one active run, 3 runs a day, 10 in total', async () => {
  let t = Date.UTC(2026, 11, 10, 1);
  const f = fake({ now: () => t }), code = await f.invite();
  const a = await startId(f.env, code);
  const busy = await start(f.env, code);
  assert.equal(busy.status, 409);
  assert.deepEqual(await busy.json(), { error: 'You have a run in progress. Open it.', run: a });
  await f.accounts.finish(a);
  let n = 1;
  for (const today of [2, 3, 3, 1]) {
    for (let i = 0; i < today; i++, n++) await f.accounts.finish(await startId(f.env, code));
    if (n < CAPS.codeRuns) assert.equal(await err(await start(f.env, code)), 'This invite code has used its 3 runs for today. Try after midnight UTC.');
    t += 86400000;
  }
  assert.equal(n, CAPS.codeRuns);
  assert.equal(await err(await start(f.env, code)), 'This invite code has used its 10 runs.');
});

test('an active run that never finishes frees its slot after an hour', async () => {
  let t = Date.UTC(2026, 11, 10, 1);
  const f = fake({ now: () => t }), code = await f.invite();
  await startId(f.env, code);
  t += 59 * 60000;
  assert.equal((await start(f.env, code)).status, 409);
  t += 2 * 60000;
  assert.equal((await start(f.env, code)).status, 201);
});

test('whole system: 3 active runs, 40 runs a day', async () => {
  let t = Date.UTC(2026, 11, 10, 1);
  const f = fake({ now: () => t });
  const ids = [];
  for (let i = 0; i < CAPS.active; i++) ids.push(await startId(f.env, await f.invite()));
  const r = await start(f.env, await f.invite());
  assert.equal(r.status, 429);
  assert.equal(await err(r), 'Three hosted runs are in progress. Try again in a few minutes.');
  for (const id of ids) await f.accounts.finish(id);
  for (let i = CAPS.active; i < CAPS.dayRuns; i++) await f.accounts.finish(await startId(f.env, await f.invite()));
  const full = await start(f.env, await f.invite());
  assert.equal(full.status, 429);
  assert.equal(await err(full), "Today's hosted runs are used up. Try after midnight UTC, or open the recorded run.");
  assert.equal(full.headers.get('retry-after'), String(23 * 3600));
  t += 86400000;
  assert.equal((await start(f.env, await f.invite())).status, 201);
});

test('ledger: reserve the worst case, settle the real cost; the $2.50 run cap and one open call at a time', async () => {
  const f = fake(), code = await f.invite(), id = await startId(f.env, code);
  assert.deepEqual(await f.accounts.reserve(id, 1.14), { ok: true });
  assert.equal((await f.accounts.reserve(id, 0.1)).status, 409); // the open call must settle first
  assert.deepEqual(await f.accounts.settle(id, 0.15), { ok: true });
  assert.equal((await f.accounts.settle(id, 0.15)).status, 409);
  assert.deepEqual(await f.accounts.reserve(id, 2.35), { ok: true }); // 0.15 + 2.35 = 2.50 exactly
  await f.accounts.settle(id, 0.2);
  const no = await f.accounts.reserve(id, 2.16); // 0.35 + 2.16 > 2.50
  assert.equal(no.ok, false);
  assert.equal(no.message, 'Refused: this call could cost $2.16 and the run cap is $2.50 ($0.35 spent).');
  assert.equal((await f.accounts.reserve(crypto.randomUUID(), 0.1)).status, 404);
  assert.equal((await f.accounts.reserve(id, -1)).status, 400);
  assert.equal((await f.accounts.reserve(id, NaN)).status, 400);
  const run = await f.accounts.store.get(`run:${id}`);
  assert.deepEqual(run.ledger.map(l => [l.status, l.usd]), [['reserved', 1.14], ['settled', 0.15], ['reserved', 2.35], ['settled', 0.2]]);
});

test('money caps: $5 per code in total, $5 a day and $20 in total; an open reservation counts at its worst case', async () => {
  let t = Date.UTC(2026, 11, 10, 1);
  const f = fake({ now: () => t }), code = await f.invite();
  const a = await startId(f.env, code);
  assert.deepEqual(await f.accounts.reserve(a, 2.5), { ok: true });
  await f.accounts.finish(a);
  const b = await startId(f.env, code); // $2.50 open, and a new run's $2.50 still fits in $5
  await f.accounts.reserve(b, 0.01);
  await f.accounts.finish(b);
  assert.equal(await err(await start(f.env, code)), 'This invite code has used its $5 budget.');
  assert.equal(await err(await start(f.env, await f.invite())), "Today's hosted runs are used up. Try after midnight UTC, or open the recorded run."); // $2.51 today, and a run may cost $2.50
  await f.accounts.settle(a, 0.1); // the real cost frees the rest
  await f.accounts.finish(await startId(f.env, code));
  t += 86400000; // a new day: three runs started together, then their calls meet the daily cap
  const [x, y, z] = [await startId(f.env, await f.invite()), await startId(f.env, await f.invite()), await startId(f.env, await f.invite())];
  assert.deepEqual(await f.accounts.reserve(x, 2), { ok: true });
  assert.deepEqual(await f.accounts.reserve(y, 2), { ok: true });
  assert.equal((await f.accounts.reserve(z, 1.5)).message, 'Refused: this call could cost $1.50 and the daily cap is $5.00 ($4.00 spent).');
  const g = await f.accounts.store.get('global');
  await f.accounts.store.put('global', { ...g, usd: 19900000 }); // micro dollars: $19.90 spent in all
  assert.equal((await f.accounts.reserve(z, 0.2)).message, 'Refused: this call could cost $0.20 and the total cap is $20.00 ($19.90 spent).');
  for (const id of [x, y, z]) await f.accounts.finish(id);
  assert.equal(await err(await start(f.env, await f.invite())), 'The hosted pool is used up. Open the recorded run.');
});

test('rate limits: 30 calls a minute per code, 20 run starts a day per address', async () => {
  let t = Date.UTC(2026, 11, 10, 1, 0, 30);
  const f = fake({ now: () => t }), code = await f.invite(), id = await startId(f.env, code);
  for (let i = 1; i < CAPS.callsPerMinute; i++) assert.equal((await api(f.env, 'GET', `/api/runs/${id}`, { code })).status, 200);
  const slow = await api(f.env, 'GET', `/api/runs/${id}`, { code });
  assert.equal(slow.status, 429);
  assert.equal(slow.headers.get('retry-after'), '60');
  t += 60000;
  assert.equal((await api(f.env, 'GET', `/api/runs/${id}`, { code })).status, 200);
  const ip = freshIp();
  for (let i = 0; i < CAPS.startsPerIpDay; i++) await f.accounts.finish(await startId(f.env, await f.invite(), { ip }));
  assert.equal(await err(await start(f.env, await f.invite(), { ip })), 'At most 20 run starts a day from one address. Try again after midnight UTC.');
});

test('I5: an IPv6 address counts by its /64, an IPv4 address as it is', async () => {
  for (const [ip, key] of [['2001:db8:1:2:aaaa:bbbb:cccc:dddd', '2001:db8:1:2::/64'], ['2001:db8:1:2::1', '2001:db8:1:2::/64'],
    ['2001:DB8:0001:0002::', '2001:db8:1:2::/64'], ['2001:db8::1', '2001:db8:0:0::/64'], ['::1', '0:0:0:0::/64'], ['fe80::1%eth0', 'fe80:0:0:0::/64'],
    ['a::b:c:d:e:1.2.3.4', 'a:0:b:c::/64'], ['::ffff:10.0.0.1', '0:0:0:0::/64'], ['10.9.0.1', '10.9.0.1'], ['local', 'local']]) assert.equal(addrKey(ip), key, ip);
  // 20 run starts a day per address: a new address in the same /64 each time does not get past it
  const f = fake(), net = `2001:db8:${(freshIp().split('.').pop())}:7`;
  for (let i = 0; i < CAPS.startsPerIpDay; i++) await f.accounts.finish(await startId(f.env, await f.invite(), { ip: `${net}::${(i + 1).toString(16)}` }));
  assert.equal(await err(await start(f.env, await f.invite(), { ip: `${net}:ffff::9` })), 'At most 20 run starts a day from one address. Try again after midnight UTC.');
  assert.equal((await start(f.env, await f.invite(), { ip: `${net}8::1` })).status, 201); // another /64
});

test('DELETE wipes the run and frees the code; logs never carry the brief, the code or a header', async () => {
  const f = fake(), code = await f.invite();
  logs.length = 0;
  const id = await startId(f.env, code);
  assert.equal((await api(f.env, 'DELETE', `/api/runs/${id}`, { code })).status, 204);
  assert.equal(f.runs.get(id).store.m.size, 0);
  assert.equal((await api(f.env, 'GET', `/api/runs/${id}`, { code })).status, 404);
  assert.equal((await start(f.env, code)).status, 201);
  const out = logs.join('\n');
  assert.ok(out.includes(id));
  for (const secret of [code, BRIEF.note, BRIEF.sells, 'XXXX.DUMMY', 'Bearer', '10.1.']) assert.ok(!out.includes(secret), secret);
});

test('admin: a locked address gets 429 even with the right token, and the compare is not reached', async () => {
  const f = fake(), ip = freshIp(), hash = await sha256(newCode()), admin = t => ({ ip, body: { hash }, headers: { Authorization: `Bearer ${t}` } });
  for (let i = 0; i < CAPS.failsPerIpHour; i++) assert.equal((await api(f.env, 'POST', '/api/admin/invites', admin(`wrong${i}`))).status, 401);
  const r = await api(f.env, 'POST', '/api/admin/invites', admin(ADMIN));
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers.get('retry-after')) > 0);
  assert.equal((await f.accounts.store.get('ip:' + ip)).fails, CAPS.failsPerIpHour); // no count past the lock
  assert.equal((await api(f.env, 'POST', '/api/admin/invites', { ...admin(ADMIN), ip: freshIp() })).status, 201);
});

test('Turnstile: a token solved on another hostname is refused; localhost only when DEV is set', async () => {
  const f = fake(), code = await f.invite();
  try {
    host = 'evil.example';
    assert.equal((await start(f.env, code)).status, 403);
    host = 'localhost';
    assert.equal((await start(f.env, code)).status, 403);
    const dev = fake({ env: { DEV: '1' } });
    assert.equal((await start(dev.env, await dev.invite())).status, 201);
    host = 'example.com'; // what Cloudflare's test secret answers: DEV only
    assert.equal((await start(f.env, code)).status, 403);
    const dev2 = fake({ env: { DEV: '1' } });
    assert.equal((await start(dev2.env, await dev2.invite())).status, 201);
  } finally {
    host = 'whyform.pages.dev';
  }
  assert.equal((await start(f.env, code)).status, 201);
});

test('settle clamps the real cost to the reservation and logs the overage as a number', async () => {
  const f = fake(), id = await startId(f.env, await f.invite());
  await f.accounts.reserve(id, 1);
  logs.length = 0;
  assert.deepEqual(await f.accounts.settle(id, 1.75), { ok: true });
  assert.deepEqual(logs.map(l => JSON.parse(l)), [{ m: 'settle', run: id, overUsd: 0.75 }]);
  const run = await f.accounts.store.get(`run:${id}`);
  assert.equal(run.usd, 1000000);
  assert.deepEqual(run.ledger.at(-1).usd, 1);
  assert.equal((await f.accounts.store.get('global')).usd, 1000000);
});

test('when the Run object cannot be created, every counter start used is rolled back', async () => {
  const f = fake(), code = await f.invite(), hash = await sha256(code), ip = freshIp();
  const real = f.env.RUN.get;
  f.env.RUN.get = () => ({ init: async () => { throw new Error('boom'); } });
  const before = { g: await f.accounts.global(), c: await f.accounts.store.get(`code:${hash}`), i: await f.accounts.ip(ip) };
  const r = await start(f.env, code, { ip });
  assert.equal(r.status, 500);
  assert.equal(await err(r), 'The run could not be created. Try again.');
  const g = await f.accounts.global(), c = await f.accounts.store.get(`code:${hash}`);
  assert.deepEqual([g.dayRuns, g.active], [before.g.dayRuns, {}]);
  assert.deepEqual([c.runs, c.dayRuns, c.active], [before.c.runs, 0, {}]);
  assert.equal((await f.accounts.ip(ip)).starts, before.i.starts);
  assert.equal([...f.accounts.store.m.keys()].filter(k => k.startsWith('run:')).length, 0);
  f.env.RUN.get = real;
  assert.equal((await start(f.env, code, { ip })).status, 201);
});

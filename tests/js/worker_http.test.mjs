// The hosted endpoint's HTTP side (worker/src/http.js) with a fake env: front Worker, sessions and the gate, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAPS, GateCore, MAX_BODY, SessionCore, front } from '../../worker/src/http.js';

console.log = () => {}; // the session's one log line per call
const URL_ = 'https://whyform.test/mcp';
let ipN = 0;
const freshIp = () => `10.0.0.${++ipN}`;

function fake({ load = async () => ({ products: () => [{ id: 'daybreak-bar' }] }), now } = {}) {
  const gate = new GateCore(null, async () => {}, now);
  const sessions = new Map();
  let loads = 0;
  const env = {
    GATE: { idFromName: n => n, get: () => ({ fetch: (u, i) => gate.fetch(new Request(u, i)) }) },
    SESSION: { idFromName: n => n, get: id => ({ fetch: (u, i) => {
      if (!sessions.has(id)) sessions.set(id, new SessionCore(env, () => (loads++, load())));
      return sessions.get(id).fetch(new Request(u, i));
    } }) },
  };
  return { env, gate, sessions, loads: () => loads };
}

const post = (env, msg, headers = {}, ip = freshIp()) => front.fetch(new Request(URL_, { method: 'POST',
  headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip, ...headers }, body: typeof msg === 'string' ? msg : JSON.stringify(msg) }), env);
const init = (env, ip) => post(env, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, {}, ip);
const call = (env, sid, ip) => post(env, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'products', arguments: {} } }, { 'Mcp-Session-Id': sid }, ip);

test('initialize issues a session without waking an object; the first tool call loads once', async () => {
  const f = fake(), ip = freshIp();
  const res = await init(f.env, ip), sid = res.headers.get('mcp-session-id');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).result.protocolVersion, '2025-06-18');
  assert.equal(f.sessions.size, 0);
  assert.equal((await post(f.env, { jsonrpc: '2.0', id: 3, method: 'tools/list' }, { 'Mcp-Session-Id': sid }, ip)).status, 200); // answered up front
  assert.equal(f.sessions.size, 0);
  for (let i = 0; i < 2; i++) assert.equal((await call(f.env, sid, ip)).status, 200);
  assert.equal(f.loads(), 1);
  assert.equal(f.gate.s.loads, 1);
});

test('a tool call on a session id the gate never issued gets 404 and loads nothing', async () => {
  const f = fake();
  const res = await call(f.env, crypto.randomUUID());
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error.code, -32001);
  assert.equal(f.loads(), 0);
  assert.equal((await call(f.env, 'not-a-uuid')).status, 400);
});

test('a failed load is not cached: the next call loads again and the gate counts both', async () => {
  let n = 0;
  const f = fake({ load: async () => { if (n++ === 0) throw new Error('boom'); return { products: () => [] }; } }), ip = freshIp();
  const sid = (await init(f.env, ip)).headers.get('mcp-session-id');
  const first = await call(f.env, sid, ip);
  assert.equal(first.status, 500);
  assert.equal((await first.json()).error.code, -32603);
  assert.equal((await call(f.env, sid, ip)).status, 200);
  assert.equal(f.loads(), 2);
  assert.equal(f.gate.s.loads, 2);
});

test('gate: 20 new sessions an hour per IP, then 429 with Retry-After; the next hour is open again', async () => {
  let t = Date.UTC(2026, 11, 8, 10, 30);
  const f = fake({ now: () => t }), ip = freshIp();
  for (let i = 0; i < CAPS.perIpHour; i++) assert.equal((await init(f.env, ip)).status, 200);
  const no = await init(f.env, ip);
  assert.equal(no.status, 429);
  assert.equal(no.headers.get('retry-after'), String(30 * 60));
  assert.match((await no.json()).error.message, /20 new sessions an hour/);
  assert.equal((await init(f.env, freshIp())).status, 200); // another address
  t += 3600000;
  assert.equal((await init(f.env, ip)).status, 200);
});

test('gate: daily caps on new sessions and graph loads, with Retry-After to midnight UTC; a new day resets', async () => {
  let t = Date.UTC(2026, 11, 8, 23, 0);
  const gate = new GateCore(null, async () => {}, () => t);
  const ask = async body => gate.fetch(new Request('https://gate/', { method: 'POST', body: JSON.stringify(body) })).then(r => r.json());
  for (let i = 0; i < CAPS.sessionsDay; i++) assert.equal((await ask({ op: 'init', ip: `ip${i}`, sid: `s${i}` })).status, 200);
  const full = await ask({ op: 'init', ip: 'new', sid: 'late' });
  assert.deepEqual([full.status, full.retry], [429, 3600]);
  for (let i = 0; i < CAPS.loadsDay; i++) assert.equal((await ask({ op: 'load', sid: 's1' })).status, 200);
  assert.deepEqual([(await ask({ op: 'load', sid: 's1' })).status], [429]);
  assert.equal((await ask({ op: 'load', sid: 'late' })).status, 404); // refused sessions were never issued
  t += 3600000; // past midnight: counts reset, yesterday's sessions still load
  assert.equal((await ask({ op: 'load', sid: 's1' })).status, 200);
  assert.equal((await ask({ op: 'init', ip: 'new', sid: 'today' })).status, 200);
});

test('limits and headers: streamed body over 64 KB, protocol version, Origin null, batches, GET, notifications', async () => {
  const f = fake();
  const big = new TextEncoder().encode(`{"jsonrpc":"2.0","id":1,"method":"ping","params":{"x":"${'a'.repeat(MAX_BODY)}"}}`);
  const stream = new ReadableStream({ start(c) { c.enqueue(big.slice(0, 1000)); c.enqueue(big.slice(1000)); c.close(); } });
  const req = new Request(URL_, { method: 'POST', body: stream, duplex: 'half', headers: { 'cf-connecting-ip': freshIp() } });
  assert.equal(req.headers.get('content-length'), null);
  assert.equal((await front.fetch(req, f.env)).status, 413);
  const ping = { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} };
  assert.equal((await post(f.env, ping, { 'MCP-Protocol-Version': '1900-01-01' })).status, 400);
  assert.equal((await post(f.env, ping, { 'MCP-Protocol-Version': '2025-06-18' })).status, 200);
  assert.equal((await post(f.env, ping)).status, 200); // no header on initialize is fine
  assert.equal((await post(f.env, ping, { Origin: 'null' })).status, 403);
  const ok = await post(f.env, ping, { Origin: 'https://example.com' });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('access-control-allow-origin'), '*');
  assert.equal((await post(f.env, [ping])).status, 400);
  assert.equal((await post(f.env, 'nope')).status, 400);
  assert.equal((await post(f.env, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  assert.equal((await front.fetch(new Request(URL_), f.env)).status, 405);
});

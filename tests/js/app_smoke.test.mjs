// app-worker/scripts/smoke.mjs, run against the whyform-app Worker in this process with a fake env (as mcp_agent.test.mjs).
// No network, no key, nothing spent. Checks every line passes, the kill switch is put back and no secret is printed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AccountsCore, sha256 } from '../../app-worker/src/app.js';
import { RunCore } from '../../app-worker/src/run.js';
import { worker } from '../../app-worker/src/mcp.js';
import { smoke, approveAll, field } from '../../app-worker/scripts/smoke.mjs';

console.log = () => {}; // the Worker's request log lines

class Store {
  m = new Map();
  async get(k) { return structuredClone(this.m.get(k)); }
  async put(k, v) { for (const [a, b] of Object.entries(typeof k === 'object' ? k : { [k]: v })) this.m.set(a, structuredClone(b)); }
  async delete(k) { return this.m.delete(k); }
  async deleteAll() { this.m.clear(); }
  async setAlarm(t) { this.alarm = t; }
  async deleteAlarm() { this.alarm = null; }
}

const ADMIN = 'a1'.repeat(24), CODE = 'c0de'.repeat(8);
function fake() {
  const accounts = new AccountsCore(new Store(), () => Date.parse('2026-12-10T09:10:00Z')), runs = new Map();
  const noWeb = async () => { throw new Error('the smoke test must not reach the web'); };
  const env = { ADMIN_TOKEN: ADMIN, TURNSTILE_SECRET: 'unused', ACCOUNTS: { idFromName: n => n, get: () => accounts },
    RUN: { idFromName: n => n, get: id => runs.get(id) ?? runs.set(id, new RunCore(new Store(), { accounts, fetch: noWeb })).get(id) } };
  return { env, accounts, runs, fetch: (url, init) => worker.fetch(new Request(url, init), env) };
}

test('smoke passes against the Worker, puts the kill switch back, deletes its run and prints no secret', async () => {
  const { env, accounts, runs, fetch } = fake();
  await accounts.addInvite(await sha256(CODE));
  const out = [];
  const failed = await smoke('https://app.whyform.test', { env: { ADMIN_TOKEN: ADMIN, INVITE_CODE: CODE }, lockout: true, fetch, log: l => out.push(l) });
  assert.equal(failed, 0, out.join('\n'));
  for (const line of ['pass health answers 200', 'pass another origin is refused on /api (403)', 'pass a body over 64 KB on /mcp gets 413',
    'pass a body over 64 KB on run start gets 413', 'pass mcp tools/list has the 9 tools in order', 'pass mcp fetch_source blocks an off-list host',
    'pass DELETE the MCP run (204)', 'pass a run start is refused while paused', 'pass kill switch back off', 'pass a wrong invite code gets 401',
    'pass wrong codes lock the address by the 6th (429)', 'all passed']) assert.ok(out.includes(line), line);
  assert.equal((await accounts.status()).paused, false);
  const [run] = runs.values(); // the one MCP run; the paused start made none
  assert.equal(runs.size, 1);
  assert.equal(await run.store.get('run.json'), undefined); // wiped
  const text = out.join('\n');
  for (const secret of [ADMIN, CODE]) assert.ok(!text.includes(secret));
  assert.doesNotMatch(text, /[0-9a-f]{32}/); // no token, code or secret of any kind
});

test('smoke without secrets skips the admin and code checks, and a paused Worker stays paused', async () => {
  const { accounts, fetch } = fake();
  await accounts.setPaused(true);
  const out = [];
  await smoke('https://app.whyform.test', { env: { ADMIN_TOKEN: ADMIN }, fetch, log: l => out.push(l) });
  assert.ok(out.includes('pass kill switch back on'));
  assert.equal((await accounts.status()).paused, true);
  const bare = [];
  await smoke('https://app.whyform.test', { fetch: fake().fetch, log: l => bare.push(l) });
  assert.ok(bare.includes('skip kill switch: set ADMIN_TOKEN') && bare.includes('skip 413 on run start: set INVITE_CODE'));
  // without --lockout one wrong code is sent, the address stays open and no warning is printed
  assert.ok(bare.includes('pass a wrong invite code gets 401') && bare.includes('skip lockout: pass --lockout'));
  assert.ok(!bare.some(l => l.startsWith('warning:')));
});

test('a health check that fails leaves the kill switch alone', async () => {
  const f = fake();
  await f.accounts.setPaused(true);
  const out = [], down = (url, init) => new URL(url).pathname === '/api/health' && !init.headers.Origin ? new Response('down', { status: 502 }) : f.fetch(url, init);
  await smoke('https://app.whyform.test', { env: { ADMIN_TOKEN: ADMIN }, fetch: down, log: l => out.push(l) });
  assert.ok(out.includes('skip kill switch: health did not answer, so its state is unknown'));
  assert.equal((await f.accounts.status()).paused, true);
});

test('--lockout warns before it locks', async () => {
  const out = [];
  await smoke('https://app.whyform.test', { lockout: true, fetch: fake().fetch, log: l => out.push(l) });
  assert.ok(out.includes('warning: --lockout locks this address for up to an hour, admin routes included'));
  assert.ok(out.indexOf('warning: --lockout locks this address for up to an hour, admin routes included') < out.indexOf('pass wrong codes lock the address by the 6th (429)'));
  assert.ok(out.includes('pass wrong codes lock the address by the 6th (429)'));
});

test('--spend-one-run refuses without INVITE_CODE and TURNSTILE_TOKEN', async () => {
  const out = [];
  const failed = await smoke('https://app.whyform.test', { spend: true, fetch: fake().fetch, log: l => out.push(l) });
  assert.ok(out.includes('FAIL one real hosted run (set INVITE_CODE and TURNSTILE_TOKEN)'));
  assert.equal(failed, 1);
});

test('pure parts: field and approveAll', () => {
  assert.equal(field('Run started.\nrun_id: abc\nrun_token: def\n', 'run_token'), 'def');
  assert.equal(field('nothing', 'run_id'), null);
  const plan = { needs: [{ sources: [{ source_id: 'off', mapping: {} }, { source_id: 'fda', mapping: null }] }, { sources: [{ source_id: 'off', mapping: {} }] }] };
  assert.deepEqual(approveAll(plan).map(d => `${d.item}/${d.kind}/${d.decision}`), ['off/source/approve', 'off.mapping/mapping/approve', 'fda/source/approve']);
});

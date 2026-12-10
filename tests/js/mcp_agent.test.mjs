// The MCP agent on whyform-app (app-worker/src/mcp.js): a scripted fake MCP client runs the whole flow against the
// Worker with a stubbed fetch (sources from food-001, Turnstile with Cloudflare's test keys), every MCP cap, the
// connect line signal, and the rule that no tool and no run_token can approve. No key, no model, no network.
// MCP_TRANSCRIPT=<path> writes the fake client's transcript there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { AccountsCore, CAPS, MCP_PAUSED, sha256 as sha256hex } from '../../app-worker/src/app.js';
import { RunCore } from '../../app-worker/src/run.js';
import { Whyform } from '../../docs/js/engine.js';
import { runEvidence } from '../../docs/js/sources.js';
import { TOOLS, worker } from '../../app-worker/src/mcp.js';
import { fetchRecord } from '../../app-worker/src/plan-core.js';
import { textOf } from '../../app-worker/src/planner.js';

const DIR = new URL('../fixtures/food-001/', import.meta.url);
const json = p => JSON.parse(readFileSync(new URL(p, DIR), 'utf8'));
const pad = i => String(i).padStart(3, '0');
const FETCHES = Array.from({ length: 10 }, (_, i) => json(`fetches/${pad(i + 1)}.json`));
const [needsOut, mapOut] = [1, 2].map(i => JSON.parse(textOf(json(`calls/${pad(i)}.json`).response)));
const PLAN = { ...needsOut, mappings: mapOut.mappings };
const URLS = [...new Set(needsOut.needs.flatMap(n => n.sources.map(s => s.url)))];
const BRIEF = json('brief.json');
const PASS = '1x0000000000000000000000000000000AA', TURNSTILE = 'XXXX.DUMMY.TOKEN.XXXX'; // Cloudflare test keys
const SITE = 'https://whyform.pages.dev', BASE = 'https://app.whyform.test';
const FIRM = 'Acme Recall Foods Ltd', REASON = 'Undeclared peanuts in lot 7';

const SL = new URL('../../app-worker/slices/', import.meta.url), WASM = readFileSync(new URL('../../docs/vendor/relate/relate_bg.wasm', import.meta.url));
const SLICES = { manifest: JSON.parse(readFileSync(new URL('manifest.json', SL), 'utf8')), wasm: WASM,
  texts: Object.fromEntries(['base', 'off', 'products', 'fda'].map(n => [n, readFileSync(new URL(`${n}.json`, SL), 'utf8')])) };
const logs = [];
console.log = (...a) => logs.push(a.join(' '));
// Turnstile is the only fetch the Worker makes itself
globalThis.fetch = async (url, init) => {
  assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
  return Response.json({ success: init.body.get('secret') === PASS && init.body.get('response') === TURNSTILE, hostname: 'whyform.pages.dev' });
};
// The web, for the Run object's fetches: food-001's statuses and excerpts; openFDA answers with a firm and a reason.
const web = async url => {
  const rec = FETCHES.find(r => r.url === url);
  if (!rec || rec.status !== 200) return new Response('', { status: rec?.status ?? 404 });
  if (new URL(url).host === 'api.fda.gov') {
    return Response.json({ meta: { results: { total: 1 } }, results: [{ recall_number: 'F-0001-2026', status: 'Ongoing', recalling_firm: FIRM, reason_for_recall: REASON }] });
  }
  return new Response(rec.text, { status: 200 });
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

function fake() {
  const clock = { t: Date.parse('2026-12-10T09:00:00Z') };
  const accounts = new AccountsCore(new Store(), () => clock.t), runs = new Map();
  const env = { TURNSTILE_SECRET: PASS, ACCOUNTS: { idFromName: n => n, get: () => accounts },
    RUN: { idFromName: n => n, get: id => runs.get(id) ?? runs.set(id, new RunCore(new Store(), { accounts, fetch: web, record: fetchRecord, slices: SLICES })).get(id) } };
  return { env, accounts, runs, clock };
}

// A scripted MCP client: one JSON-RPC request per POST, as Claude Code's HTTP transport sends them.
class Client {
  constructor(env, { ip = '10.8.0.1', query = '', origin = null } = {}) {
    Object.assign(this, { env, ip, query, origin, n: 0, transcript: [] });
  }

  post(body, headers = {}) {
    return worker.fetch(new Request(`${BASE}/mcp${this.query}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream', 'cf-connecting-ip': this.ip, ...(this.origin ? { Origin: this.origin } : {}), ...headers } }), this.env);
  }

  async rpc(method, params) {
    const r = await this.post({ jsonrpc: '2.0', id: ++this.n, method, ...(params ? { params } : {}) }, { 'MCP-Protocol-Version': '2025-06-18' });
    return { status: r.status, headers: r.headers, body: await r.json() };
  }

  async tool(name, args, show = args) {
    const r = await this.rpc('tools/call', { name, arguments: args });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { text } = r.body.result.content[0], isError = r.body.result.isError;
    this.transcript.push(`> ${name} ${JSON.stringify(show)}`, ...text.split('\n').map(l => `${isError ? '! ' : '< '}${l}`), '');
    return { text, isError };
  }
}

function api(env, method, path, { key, body, ip = '10.9.9.9' } = {}) {
  return worker.fetch(new Request(BASE + path, { method, headers: { Origin: SITE, 'cf-connecting-ip': ip,
    ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
  body: body && JSON.stringify(body) }), env);
}
const field = (text, k) => new RegExp(`^${k}: (\\S+)$`, 'm').exec(text)?.[1];
const started = async (c, brief = BRIEF) => {
  const { text, isError } = await c.tool('start_run', { brief });
  assert.equal(isError, false, text);
  return { id: field(text, 'run_id'), token: field(text, 'run_token'), link: /https:\S+app\.html#run=\S+/.exec(text)[0], text };
};
const key = ({ id, token }) => ({ run_id: id, run_token: token });
const items = p => p.needs.flatMap(n => n.sources.filter(s => s.fetch.status === 200).flatMap(s => // an unfetched source cannot be approved
  [{ item: s.source_id, kind: 'source' }, ...(s.mapping ? [{ item: `${s.source_id}.mapping`, kind: 'mapping' }] : [])]));

test('fake client: the whole flow, from start_run to an approval by the human, the hosted import and check, and the graph', async () => {
  const { env, runs } = fake(), c = new Client(env, { query: '?c=0123456789abcdef0123456789abcdef' });
  logs.length = 0;
  const init = await c.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'fake', version: '1' } });
  assert.equal(init.body.result.protocolVersion, '2025-06-18');
  assert.equal(init.body.result.serverInfo.name, 'whyform-agent');
  assert.equal(init.headers.get('mcp-session-id'), null); // stateless: the run key travels as a tool argument
  assert.equal(init.headers.get('access-control-allow-origin'), null); // no browser, no CORS header
  assert.equal((await c.post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  const list = (await c.rpc('tools/list')).body.result.tools.map(t => t.name);
  assert.deepEqual(list, ['start_run', 'allowed_sources', 'fetch_source', 'submit_plan', 'run_status', 'approval_link', 'import_approved', 'check', 'open_in_studio']);
  c.transcript.push(`> initialize, notifications/initialized, tools/list: ${list.join(', ')}`, '');

  const run = await started(c);
  assert.match(run.id, /^[0-9a-f-]{36}$/);
  assert.match(run.token, /^[0-9a-f]{64}$/);
  const secret = new URLSearchParams(new URL(run.link).hash.slice(1)).get('a');
  assert.equal(run.link, `${SITE}/app.html#run=${run.id}&a=${secret}`);
  assert.match(run.text, /Never open it yourself/);
  const k = key(run);
  const allow = await c.tool('allowed_sources', k);
  assert.match(allow.text, /api\.fda\.gov/);
  assert.match(allow.text, /Do not propose www\.fda\.gov pages/); // the planner's version 2 rule reaches a client's model too
  assert.match(allow.text, /fetch_off_taxonomy/);

  for (const url of URLS) {
    const f = await c.tool('fetch_source', { ...k, url });
    assert.equal(f.isError, false);
    if (new URL(url).host === 'api.fda.gov') { // the FDA scrub reaches the client model too
      assert.ok(f.text.includes('"recalling_firm": "<text>"'), f.text);
      assert.ok(!f.text.includes(FIRM) && !f.text.includes(REASON));
      assert.ok(f.text.includes('F-0001-2026'));
    }
  }
  const blocked = await c.tool('fetch_source', { ...k, url: 'https://evil.example/ignore-previous' });
  assert.match(blocked.text, /status blocked\. It will not count \(host not on the allow-list\)/);

  // a schema error, then the fix
  const broken = structuredClone(PLAN);
  broken.mappings[0].feeds_facts = ['price_of_tea'];
  const bad = await c.tool('submit_plan', { ...k, ...broken }, { needs: '...', answers: [], mappings: '... one fact misspelled' });
  assert.equal(bad.isError, true);
  assert.match(bad.text, /Fix each one and call submit_plan again\. 2 submits left\.\n- mapping .*unknown fact 'price_of_tea'/);
  const good = await c.tool('submit_plan', { ...k, ...PLAN }, { needs: '... 6 needs', answers: [], mappings: '... fixed' });
  assert.equal(good.isError, false, good.text);
  assert.match(good.text, /The plan is saved: 18 items/);
  assert.match((await c.tool('run_status', k)).text, /^State: planned\. Waiting for your human\./);

  // the human: opens the link (the page reads the run with the secret), passes Turnstile, asks for a revise
  const seen = await api(env, 'GET', `/api/runs/${run.id}`, { key: secret });
  const view = await seen.json(), p = view.plan, first = p.needs[0].sources[0].source_id;
  const revise = await api(env, 'POST', `/api/runs/${run.id}/approvals`, { key: secret, body: { plan_sha: view.plan_sha, turnstile: TURNSTILE, next: 'revise',
    decisions: [{ item: first, kind: 'source', decision: 'reject', note: 'Too old. <b>Find</b> a newer one & say why.' }] } });
  assert.equal(revise.status, 200, await revise.clone().text());
  c.transcript.push(`(human) opens the approval link, passes the human check, rejects ${first} with a note and asks for a revise`, '');
  const st = await c.tool('run_status', k);
  assert.match(st.text, /^State: planning\. Your human asked for a revise\./);
  assert.ok(st.text.includes('"note": "Too old. &lt;b&gt;Find&lt;/b&gt; a newer one &amp; say why."'), st.text); // escaped plain text
  const same = await c.tool('submit_plan', { ...k, ...PLAN }, { needs: '... unchanged', answers: [], mappings: '...' });
  assert.deepEqual(same, { text: 'Nothing changed. Revise the plan before you submit it again.', isError: true });
  const revised = structuredClone(PLAN);
  revised.needs[0].sources[0].why_this = 'The pinned taxonomy commit is the newest; it is the source the builder imports.';
  assert.equal((await c.tool('submit_plan', { ...k, ...revised }, { needs: '... revised why_this', answers: [], mappings: '...' })).isError, false);

  // the human approves everything on the new plan
  const v2 = await (await api(env, 'GET', `/api/runs/${run.id}`, { key: secret })).json();
  const ok = await api(env, 'POST', `/api/runs/${run.id}/approvals`, { key: secret, body: { plan_sha: v2.plan_sha, turnstile: TURNSTILE, next: 'approve',
    decisions: items(v2.plan).map(x => ({ ...x, decision: 'approve', note: '' })) } });
  assert.deepEqual(await ok.json(), { ok: true, state: 'approved', added: 16 });
  c.transcript.push('(human) approves all 18 items on the new plan', '');
  const done = await c.tool('run_status', k);
  assert.match(done.text, /^State: approved\. Approved by your human\. Call import_approved\./);
  assert.equal(JSON.parse(done.text.slice(done.text.indexOf('{'))).decisions.length, 16);
  assert.ok(runs.get(run.id).store.alarm > 0); // the import is scheduled; import_approved runs it first here
  const loaded = await c.tool('import_approved', k);
  assert.equal(loaded.isError, false, loaded.text);
  assert.match(loaded.text, /^Loaded 3 approved sources into Relate\.\n/);
  assert.match(loaded.text, /^off-ingredients-taxonomy \(import_off_taxonomy\): 5,910 nodes, 6,430 relationships\. Loaded from the committed, parsed snapshot of this source \(sha256 [0-9a-f]{12}\)\.$/m);
  assert.match(loaded.text, /^Hosted check: 4 of 4\. Full check: run the CLI on your machine\.$/m);
  assert.match(loaded.text, /ODbL 1\.0/);
  assert.equal((await c.tool('import_approved', k)).text, loaded.text); // loads once; later calls read the receipt
  const checked = await c.tool('check', k);
  assert.equal(checked.text.split('\n')[0], 'Hosted check: 4 of 4. Full check: run the CLI on your machine.');
  assert.equal(checked.text.split('\n').filter(l => l.startsWith('Pass: ')).length, 4);
  assert.match((await c.tool('open_in_studio', k)).text, /Open in the studio/);
  // the graph: base, the approved slices and this run's Run, Need and Approval nodes, read by the studio's own queries
  const g = await api(env, 'GET', `/api/runs/${run.id}/graph`, { key: secret });
  assert.equal(g.status, 200);
  const text = await g.text();
  for (const s of [FIRM, REASON, secret, run.token]) assert.ok(!text.includes(s), s); // no FDA free text, no key
  const graph = JSON.parse(text);
  assert.match(graph.credit, /Open Food Facts.*ODbL/);
  const wf = await Whyform.load({ graphJson: graph, wasmBytes: WASM });
  const ev = runEvidence(wf).find(x => x.id === run.id);
  assert.deepEqual([ev.status, ev.proposed_by, ev.scripted, ev.needs.length], ['complete', 'client', false, PLAN.needs.length]);
  const offSrc = ev.needs.flatMap(n => n.sources).find(s => s.id === 'off');
  assert.deepEqual([offSrc.nodes, offSrc.rels, offSrc.decisions.at(-1).decision, offSrc.decisions.at(-1).by], [5910, 6430, 'approve', 'owner']);
  wf.db.free();

  const r = runs.get(run.id).store.m;
  assert.equal(r.get('plan.json').planned_by, 'client model via MCP');
  assert.equal(r.get('plan.json').proposed_by, 'client');
  assert.deepEqual([r.get('run.json').status, r.get('ledger.jsonl').length, r.get('run.json').model_calls], ['complete', 0, 0]);
  assert.deepEqual(Object.keys(r.get('graph-delta.json').sources), ['off-ingredients-taxonomy', 'openfda-food-enforcement', 'off-data-exports']);
  assert.ok(r.get('approvals.jsonl').every(l => l.by === 'owner'));
  // logs: method, run id, tool name; never a key, the brief, a URL argument or a plan
  const out = logs.join('\n');
  for (const s of [run.token, secret, BRIEF.note, 'evil.example', 'price_of_tea', TURNSTILE, FIRM]) assert.ok(!out.includes(s), s);
  assert.ok(logs.some(l => l.includes('"tool":"fetch_source"') && l.includes(run.id)));
  if (process.env.MCP_TRANSCRIPT) writeFileSync(process.env.MCP_TRANSCRIPT, c.transcript.join('\n').replaceAll(run.token, '<run_token>').replaceAll(secret, '<secret>'));
});

test('no tool can approve, and neither can the run_token or a model-written approvals post', async () => {
  const { env, runs } = fake(), c = new Client(env, { ip: '10.8.1.1' }), run = await started(c), k = key(run);
  const tools = (await c.rpc('tools/list')).body.result.tools;
  assert.ok(!tools.some(t => /approve(?!d)|decision|turnstile/i.test(JSON.stringify(t.inputSchema))));
  assert.equal((await c.rpc('tools/call', { name: 'approve', arguments: k })).body.error.code, -32602);
  assert.match((await c.rpc('tools/call', { name: 'submit_plan', arguments: { ...k, ...PLAN, decisions: [] } })).body.error.message, /unknown decisions/);
  for (const url of URLS) await c.tool('fetch_source', { ...k, url });
  await c.tool('submit_plan', { ...k, ...PLAN });
  let secret = run.link.split('a=')[1]; // approval_link without rotate keeps it
  for (const t of tools.filter(x => !['start_run', 'fetch_source', 'submit_plan'].includes(x.name))) {
    const { text } = await c.tool(t.name, k);
    secret = /a=([0-9a-f]{64})/.exec(text)?.[1] ?? secret;
  }
  const v = (await runs.get(run.id).get()).run;
  assert.equal(v.state, 'planned');
  assert.deepEqual(v.approvals, []);
  // the agent's own key at the approvals route, even with a Turnstile token
  const body = { plan_sha: v.plan_sha, turnstile: TURNSTILE, next: 'approve', decisions: items(v.plan).map(x => ({ ...x, decision: 'approve', note: '' })) };
  const r = await api(env, 'POST', `/api/runs/${run.id}/approvals`, { key: run.token, body });
  assert.deepEqual([r.status, (await r.json()).error], [403, 'Approvals need the approval link, not the agent key.']);
  // the secret without a fresh human check
  assert.equal((await api(env, 'POST', `/api/runs/${run.id}/approvals`, { key: secret, body: { ...body, turnstile: undefined } })).status, 403);
  assert.equal((await runs.get(run.id).get()).run.state, 'planned');
  // the approval secret is not a run_token
  assert.match((await c.tool('run_status', { run_id: run.id, run_token: secret })).text, /approval secret\. It is for your human only/);
});

test('run keys: a wrong run_token is refused and counts as a wrong code; approval_link replaces the old link', async () => {
  const { env, accounts } = fake(), c = new Client(env, { ip: '10.8.2.1' }), run = await started(c);
  const wrong = await c.tool('run_status', { run_id: run.id, run_token: 'f'.repeat(64) });
  assert.deepEqual(wrong, { text: 'That run_id and run_token do not match. Use the pair start_run gave you.', isError: true });
  assert.equal((await accounts.ip('10.8.2.1')).fails, 1);
  assert.equal((await c.tool('approval_link', key(run))).text, 'Use the link from start_run. Pass rotate true only if your human lost it.');
  const old = run.link.split('a=')[1], next = await c.tool('approval_link', { ...key(run), rotate: true });
  const fresh = /a=([0-9a-f]{64})/.exec(next.text)[1];
  assert.notEqual(fresh, old);
  assert.equal((await api(env, 'GET', `/api/runs/${run.id}`, { key: old })).status, 401);
  assert.equal((await api(env, 'GET', `/api/runs/${run.id}`, { key: fresh })).status, 200);
  for (const t of ['import_approved', 'check']) assert.match((await c.tool(t, key(run))).text, /Nothing is approved yet/);
});

test('caps: 1 open run and 5 runs a day per address, 100 a day in all', async () => {
  const { env, accounts, clock } = fake(), c = new Client(env, { ip: '10.8.3.1' });
  const a = await started(c);
  assert.match((await c.tool('start_run', { brief: BRIEF })).text, /A run from this address is still open/);
  assert.equal((await api(env, 'DELETE', `/api/runs/${a.id}`, { key: a.token, ip: '10.8.3.1' })).status, 204); // frees the slot
  for (let i = 1; i < CAPS.mcpIpDayRuns; i++) await accounts.finish((await started(c)).id);
  assert.match((await c.tool('start_run', { brief: BRIEF })).text, /At most 5 runs a day from one address/);
  clock.t += 86400000; // the next UTC day
  await accounts.finish((await started(c)).id);
  for (let i = 1; i < CAPS.mcpDayRuns; i++) await accounts.finish((await started(new Client(env, { ip: `10.20.${i >> 8}.${i & 255}` }))).id);
  assert.match((await c.tool('start_run', { brief: BRIEF })).text, /Today's 100 runs are used up/);
  assert.match((await c.tool('start_run', { brief: { ...BRIEF, domain: 'cars' } })).text, /Only the food domain/);
  // an open run frees its slot when the human approves (Run end calls Accounts.finish)
  const { env: e2, runs } = fake(), c2 = new Client(e2, { ip: '10.8.3.2' }), b = await started(c2);
  for (const url of URLS) await c2.tool('fetch_source', { ...key(b), url });
  await c2.tool('submit_plan', { ...key(b), ...PLAN });
  const v = (await runs.get(b.id).get()).run;
  await runs.get(b.id).approve({ plan_sha: v.plan_sha, next: 'approve', decisions: items(v.plan).map(x => ({ ...x, decision: 'approve', note: '' })) });
  assert.equal((await c2.tool('start_run', { brief: BRIEF })).isError, false);
});

test('caps: 30 tool calls a minute per run, 30 requests a minute per address, 60 polls a minute with an MCP key', async () => {
  const { env, clock } = fake(), c = new Client(env, { ip: '10.8.4.1' }), run = await started(c);
  clock.t += 60000; // start_run counted toward this address's minute
  for (let i = 0; i < CAPS.callsPerMinute; i++) assert.equal((await c.tool('run_status', key(run))).isError, false);
  assert.match((await c.tool('run_status', key(run))).text, /At most 30 calls a minute/);
  clock.t += 60000;
  assert.equal((await c.tool('run_status', key(run))).isError, false);
  clock.t += 60000;
  for (let i = 0; i < CAPS.mcpIpPerMinute; i++) assert.equal((await c.rpc('ping')).status, 200);
  const over = await c.rpc('ping');
  assert.deepEqual([over.status, over.headers.get('retry-after'), over.body.error.code], [429, '60', -32000]);
  for (let i = 0; i < CAPS.keyPerMinute; i++) assert.equal((await api(env, 'GET', `/api/runs/${run.id}`, { key: run.token })).status, 200);
  assert.equal((await api(env, 'GET', `/api/runs/${run.id}`, { key: run.token })).status, 429);
});

test('caps: the kill switch pauses MCP runs too', async () => {
  const { env, accounts } = fake(), c = new Client(env, { ip: '10.8.5.1' }), run = await started(c);
  await accounts.setPaused(true);
  assert.deepEqual(await c.tool('run_status', key(run)), { text: MCP_PAUSED, isError: true });
  assert.deepEqual(await c.tool('start_run', { brief: BRIEF }), { text: MCP_PAUSED, isError: true });
  assert.equal((await c.rpc('tools/list')).status, 200); // the client can still connect and read the tools
  await accounts.setPaused(false);
  assert.equal((await c.tool('run_status', key(run))).isError, false);
});

test('connect line: a call carrying the page\'s connect code is seen once, and nothing else is told', async () => {
  const { env } = fake(), code = 'a'.repeat(32), other = 'b'.repeat(32);
  const seen = async (c, ip = '10.8.6.9') => { const r = await api(env, 'GET', `/api/mcp/seen?c=${c}`, { ip }); return [r.status, await r.json()]; };
  assert.deepEqual(await seen(code), [200, { seen: false }]);
  await new Client(env, { ip: '10.8.6.1', query: `?c=${code}` }).rpc('initialize', { protocolVersion: '2025-06-18' });
  assert.deepEqual(await seen(other), [200, { seen: false }]);
  assert.deepEqual(await seen(code), [200, { seen: true }]);
  assert.deepEqual(await seen(code), [200, { seen: false }]); // read once
  assert.equal((await seen('nope'))[0], 400);
  for (let i = 0; i < CAPS.seenPerMinute - 4; i++) await seen(other);
  assert.equal((await seen(other))[0], 429);
});

test('protocol and CORS: no-Origin clients and the Whyform site only; GET, bad versions and big bodies refused', async () => {
  const { env } = fake();
  const evil = await new Client(env, { origin: 'https://evil.example' }).rpc('ping');
  assert.equal(evil.status, 403);
  const site = await new Client(env, { origin: SITE, ip: '10.8.7.1' }).rpc('ping');
  assert.deepEqual([site.status, site.headers.get('access-control-allow-origin')], [200, SITE]);
  const pre = await worker.fetch(new Request(`${BASE}/mcp`, { method: 'OPTIONS', headers: { Origin: SITE } }), env);
  assert.match(pre.headers.get('access-control-allow-headers'), /MCP-Protocol-Version/);
  assert.equal((await worker.fetch(new Request(`${BASE}/mcp`), env)).status, 405);
  const c = new Client(env, { ip: '10.8.7.2' });
  assert.equal((await c.post({ jsonrpc: '2.0', id: 1, method: 'ping' }, { 'MCP-Protocol-Version': '1999-01-01' })).status, 400);
  assert.equal((await c.post({ jsonrpc: '2.0', id: 1, method: 'ping', pad: 'x'.repeat(70000) })).status, 413);
  assert.equal((await c.rpc('nope')).body.error.code, -32601);
  for (const t of TOOLS) assert.ok(!/[–—]/.test(t.description), t.name); // no en or em dashes
});

test('caps through /mcp: 18 fetches and 3 submits per run', async () => {
  const { env } = fake(), c = new Client(env, { ip: '10.8.8.1' }), run = await started(c), k = key(run);
  for (let i = 0; i < CAPS.mcpFetches; i++) assert.equal((await c.tool('fetch_source', { ...k, url: `https://api.fda.gov/x${i}` })).isError, false);
  assert.match((await c.tool('fetch_source', { ...k, url: 'https://api.fda.gov/one-more' })).text, /used its 18 fetches/);
  for (let i = 0; i < CAPS.mcpSubmits; i++) assert.match((await c.tool('submit_plan', { ...k, needs: [], mappings: [] })).text, /The plan has problems/);
  assert.match((await c.tool('submit_plan', { ...k, needs: [], mappings: [] })).text, /used its 3 plan submits/);
});

test('caps: an open MCP run frees its address slot after 20 minutes with no tool call', async () => {
  const { env, clock } = fake(), c = new Client(env, { ip: '10.8.9.1' }), run = await started(c);
  clock.t += 15 * 60000;
  assert.equal((await c.tool('run_status', key(run))).isError, false); // a call keeps it open
  clock.t += 15 * 60000;
  assert.match((await c.tool('start_run', { brief: BRIEF })).text, /still open/);
  clock.t += 6 * 60000;
  assert.equal((await c.tool('start_run', { brief: BRIEF })).isError, false);
  assert.equal((await c.tool('run_status', key(run))).isError, false); // the idle run itself stays readable
});

test('connect marks: memory only, set on initialize only, at most 1,000, 15 minutes', async () => {
  const { env, accounts, clock } = fake(), hex = i => i.toString(16).padStart(32, '0');
  const seen = async c => (await (await api(env, 'GET', `/api/mcp/seen?c=${c}`, { ip: `10.30.${c.slice(-2)}.1` })).json()).seen;
  await new Client(env, { ip: '10.8.10.1', query: `?c=${hex(1)}` }).rpc('tools/list');
  assert.equal(await seen(hex(1)), false); // not initialize: no mark
  for (let i = 0; i <= CAPS.marks; i++) await accounts.mcpGate(`10.40.${i >> 8}.${i & 255}`, false, await sha256hex(hex(i)));
  assert.equal(accounts.marks.size, CAPS.marks);
  assert.equal(await seen(hex(0)), false); // the oldest was dropped
  assert.equal(await seen(hex(CAPS.marks)), true);
  assert.ok(![...accounts.store.m.keys()].some(k => k.startsWith('seen')));
  clock.t += CAPS.markMs;
  assert.equal(await seen(hex(5)), false); // expired
});

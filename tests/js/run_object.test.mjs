// The Run object (app-worker/src/run.js): the hosted plan pass on an alarm with the real Accounts ledger, receipts in
// the CLI's file shapes, the status view, approvals as gate.py checks them, revise, failure, delete, and the MCP
// methods Task 60 wires to tools. Recorded food-001 calls and fetches stand in for Claude and the web; no key, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AccountsCore, CAPS, app, sha256 } from '../../app-worker/src/app.js';
import { RunCore, MCP_BY, spent, held, fetchEvent } from '../../app-worker/src/run.js';
import { runFile, validatePlan } from '../../app-worker/src/plan-core.js';
import { SYSTEM_NEEDS, textOf } from '../../app-worker/src/planner.js';
import { newCode } from '../../app-worker/scripts/invite.mjs';

const DIR = new URL('../fixtures/food-001/', import.meta.url);
const raw = p => readFileSync(new URL(p, DIR), 'utf8');
const json = p => JSON.parse(raw(p));
const pad = i => String(i).padStart(3, '0');
const CALLS = [1, 2].map(i => json(`calls/${pad(i)}.json`));
const FETCHES = Array.from({ length: 10 }, (_, i) => json(`fetches/${pad(i + 1)}.json`));
const BRIEF = json('brief.json');
const INPUTS = JSON.parse(readFileSync(new URL('../../app-worker/src/food-inputs.json', import.meta.url), 'utf8'));
const ENV = { ANTHROPIC_API_KEY: 'fake-key-for-tests' };
const PASS = '1x0000000000000000000000000000000AA', TOKEN = 'XXXX.DUMMY.TOKEN.XXXX'; // Cloudflare test keys

const logs = [];
console.log = (...a) => logs.push(a.join(' '));

class Store {
  m = new Map();
  alarm = null;
  async get(k) { return structuredClone(this.m.get(k)); }
  async put(k, v) { for (const [a, b] of Object.entries(typeof k === 'object' ? k : { [k]: v })) this.m.set(a, structuredClone(b)); }
  async delete(k) { return this.m.delete(k); }
  async deleteAll() { this.m.clear(); }
  async setAlarm(t) { this.alarm = t; }
  async deleteAlarm() { this.alarm = null; }
}

// Claude, replaying the recorded responses in order (count, then call). Counts what reached the API.
function claude(calls = CALLS, hook = async () => {}) {
  const sent = [];
  let i = 0;
  const http = async url => {
    sent.push(url);
    await hook(sent.length);
    const rec = calls[Math.floor(i / 2) % calls.length];
    i++;
    if (url.endsWith('/messages/count_tokens?beta=true')) return Response.json({ input_tokens: rec.counted_input_tokens });
    return Response.json(rec.response);
  };
  return { http, sent };
}
const byUrl = async url => {
  const rec = FETCHES.find(r => r.url === url);
  return rec ? structuredClone(rec) : { url, at: '2026-12-09T00:00:00Z', status: 404, note: '', bytes: 0, truncated: false, sha256: 'e3b0', text: '' };
};

async function hosted(id = 'food-001', { http = claude().http } = {}) {
  const accounts = new AccountsCore(new Store()), hash = 'a'.repeat(64);
  await accounts.addInvite(hash);
  assert.equal((await accounts.start(hash, '10.9.0.1', id)).ok, true);
  const run = new RunCore(new Store(), { env: ENV, accounts, fetch: http, record: byUrl });
  assert.equal((await run.init(id, BRIEF)).ok, true);
  return { run, accounts };
}

const shaOf = run => run.store.m.get('meta')?.plan_sha;
const decide = (item, kind, decision, note = '') => ({ item, kind, decision, note });
const fetched = s => s.fetch.status === 200; // an unfetched source cannot be approved (gate.py unfetched)
const approveAll = p => p.needs.flatMap(n => n.sources.filter(fetched).flatMap(s =>
  [decide(s.source_id, 'source', 'approve'), ...(s.mapping ? [decide(`${s.source_id}.mapping`, 'mapping', 'approve')] : [])]));

test('hosted: the alarm runs one plan pass; receipts are the CLI files, byte for byte where food-001 has them', async () => {
  const { run, accounts } = await hosted();
  assert.ok(run.store.alarm > 0);
  logs.length = 0;
  await run.alarm();
  const s = run.store.m, view = (await run.get()).run;
  assert.equal(view.state, 'planned');
  assert.equal(runFile(s.get('plan.json')), raw('plan.json'));
  for (const i of [1, 2]) {
    const c = s.get(`calls/${pad(i)}.json`);
    // a new run is builder_version 2: the recorded request, with today's needs prompt in place of version 1's
    const request = i === 1 ? { ...CALLS[0].request, system: SYSTEM_NEEDS } : CALLS[1].request;
    assert.deepEqual([c.step, c.counted_input_tokens, c.request, c.response], [CALLS[i - 1].step, CALLS[i - 1].counted_input_tokens, request, CALLS[i - 1].response]);
  }
  for (let i = 1; i <= 10; i++) assert.equal(runFile(s.get(`fetches/${pad(i)}.json`)), raw(`fetches/${pad(i)}.json`));
  const r = s.get('run.json');
  assert.deepEqual([r.status, r.model_calls, r.models, r.planner, r.builder_version, r.scripted], ['planned', 2, ['claude-opus-5-5', 'claude-sonnet-5-5'], 'hosted', '2', false]);
  assert.deepEqual(s.get('brief.json'), BRIEF);
  // ledger.py lines: worst case reserved, real cost settled, same numbers as runs/ledger.jsonl for food-001
  const ledger = s.get('ledger.jsonl');
  assert.deepEqual(ledger.map(l => [l.status, l.step, l.model, l.usd]), [
    ['reserved', 'plan.needs', 'claude-opus-5-5', 0.758576], ['settled', 'plan.needs', 'claude-opus-5-5', 0.094276],
    ['reserved', 'plan.mapping', 'claude-sonnet-5-5', 0.37879], ['settled', 'plan.mapping', 'claude-sonnet-5-5', 0.050796]]);
  assert.equal(ledger[0].id, ledger[1].id);
  assert.equal(ledger[1].served_by, 'claude-opus-5-5');
  assert.equal(ledger[1].output_tokens, CALLS[0].response.usage.output_tokens);
  assert.equal(view.cost_usd, 0.145072);
  assert.equal((await accounts.store.get('run:food-001')).open, null);
  // progress: created, started, two calls, ten fetches, ready
  assert.deepEqual(view.events.map(e => e.step), ['new', 'plan', 'plan.needs', ...Array(10).fill('fetch'), 'plan.mapping', 'planned']);
  assert.equal(view.events.at(-1).text, 'The plan is ready: 18 items to review.');
  // fetch events name the host they read; call events name the model; nothing is held once both calls settled
  const fetched = view.events.filter(e => e.step === 'fetch');
  assert.ok(fetched.every(e => e.host && !/^www\./.test(e.host) && typeof e.status === 'number'));
  assert.deepEqual(fetched.map(e => e.status), FETCHES.map(f => f.status));
  assert.ok(fetched.some(e => e.text === `Read ${e.host}.`));
  assert.deepEqual(view.events.filter(e => e.model).map(e => e.model), ['claude-opus-5-5', 'claude-sonnet-5-5']);
  assert.equal(view.held_usd, 0);
  // logs: method, run, step, state, cost; never the brief or the plan
  assert.deepEqual(logs.map(l => JSON.parse(l)), [{ m: 'alarm', run: 'food-001', step: 'plan', state: 'planned', usd: 0.145072 }]);
  assert.equal(JSON.stringify(ledger).includes(ENV.ANTHROPIC_API_KEY), false);
  for (const k of s.keys()) assert.equal(JSON.stringify(s.get(k)).includes(ENV.ANTHROPIC_API_KEY), false, k);
  await run.alarm(); // a stray alarm on a planned run does nothing
  assert.equal(s.get('run.json').model_calls, 2);
});

test('approvals: checked as gate.py, appended all or none with by owner, via studio-hosted and server time', async () => {
  let t = Date.UTC(2026, 11, 10, 9, 0, 0);
  const { run, accounts } = await hosted();
  run.now = () => t;
  assert.match((await run.approve({ plan_sha: shaOf(run), decisions: [] })).message, /no plan to approve yet/);
  await run.alarm();
  const p = run.store.m.get('plan.json'), sid = p.needs[0].sources[0].source_id;
  const bad = async (decisions, re, extra = {}) => {
    const r = await run.approve({ plan_sha: shaOf(run), decisions, ...extra });
    assert.equal(r.ok, false, JSON.stringify(decisions));
    assert.match(r.message, re);
  };
  await bad([decide('nope', 'source', 'approve')], /not in this plan/);
  await bad([decide(sid, 'mapping-x', 'approve')], /not in this plan/);
  await bad([decide(sid, 'source', 'maybe')], /approve, reject, use or ask/);
  await bad([decide(sid, 'source', 'reject', '  ')], /reject needs a reason/);
  await bad([decide(sid, 'source', 'ask')], /ask needs a question/);
  for (const url of ['http://example.com/x', 'https://example.com/data']) await bad([decide(sid, 'source', 'use', url)], /^Naming a new source is not open yet\. Reject with a reason instead\.$/);
  await bad([decide(sid, 'source', 'ask', 'x'.repeat(201))], /200 characters or fewer/);
  await bad([decide(sid, 'source', 'approve', 7)], /note is text/);
  await bad(Array(4).fill(decide(sid, 'source', 'ask', 'Why?')), /At most 3 questions/);
  await bad([], /next is approve or revise/, { next: 'go' });
  await bad('x', /list of at most 50/);
  await bad([decide(sid, 'source', 'approve'), decide('nope', 'source', 'approve')], /not in this plan/);
  // I2: a source whose fetch was not 2xx has nothing to approve, in gate.py's words; it can still be rejected or asked about
  const gone = p.needs.flatMap(n => n.sources).find(s => s.fetch.status === 404).source_id;
  const refused = await run.approve({ plan_sha: shaOf(run), decisions: [decide(sid, 'source', 'approve'), decide(gone, 'source', 'approve')] });
  assert.deepEqual([refused.status, refused.message], [400, 'Not fetched. Nothing to approve.']);
  assert.deepEqual(run.store.m.get('approvals.jsonl'), []); // nothing half written
  // an empty post writes nothing; past 200 lines a run takes no more decisions
  const before = structuredClone(run.store.m.get('meta'));
  assert.deepEqual(await run.approve({ plan_sha: shaOf(run), decisions: [] }), { ok: true, state: 'planned', added: 0 });
  assert.deepEqual(run.store.m.get('meta'), before);
  run.store.m.set('approvals.jsonl', Array(200).fill({ item: sid, kind: 'source', decision: 'approve', plan_sha: 'old' }));
  await bad([decide(sid, 'source', 'approve')], /^This run has its 200 decisions\. Start a new run\.$/);
  run.store.m.set('approvals.jsonl', []);

  const ok = await run.approve({ plan_sha: shaOf(run), decisions: [decide(sid, 'source', 'ask', ' Is this the newest file? '), decide(sid, 'source', 'approve')] });
  assert.deepEqual(ok, { ok: true, state: 'planned', added: 2 });
  assert.deepEqual(run.store.m.get('approvals.jsonl')[0], { item: sid, kind: 'source', decision: 'ask', by: 'owner', via: 'studio-hosted',
    at: '2026-12-10T09:00:00Z', note: 'Is this the newest file?', plan_sha: await sha256(runFile(p)) });
  assert.equal((await run.get()).run.plan_sha, await sha256(runFile(p)));
  for (const plan_sha of [undefined, 'f'.repeat(64)]) {
    const r = await run.approve({ plan_sha, decisions: [decide(sid, 'source', 'approve')] });
    assert.deepEqual([r.status, r.message], [409, 'The plan changed. Review it again.']);
  }
  await bad([], /at least one source and its mapping/, { next: 'approve' });
  t += 1000;
  const done = await run.approve({ plan_sha: shaOf(run), decisions: approveAll(p), next: 'approve' });
  assert.deepEqual(done, { ok: true, state: 'approved', added: 16 });
  assert.equal(run.store.m.get('approvals.jsonl').length, 18);
  assert.deepEqual((await accounts.global()).active, {}); // the hosted slot is free: no more spending
  await bad([decide(sid, 'source', 'approve')], /past approval/);
  assert.equal((await run.get()).run.left.asks, CAPS.asksPerRun - 1);
});

test('hosted revise: one pass on the next alarm, with the owner notes; old plan kept as plan.v1.json', async () => {
  const { run } = await hosted();
  await run.alarm();
  const p = run.store.m.get('plan.json'), sid = p.needs[0].sources[0].source_id;
  assert.match((await run.approve({ plan_sha: shaOf(run), decisions: approveAll(p), next: 'revise' })).message, /reject, use or ask note/);
  const r = await run.approve({ plan_sha: shaOf(run), decisions: [decide(sid, 'source', 'reject', 'This file is too old.')], next: 'revise' });
  assert.deepEqual(r, { ok: true, state: 'planning', added: 1 });
  assert.match((await run.approve({ plan_sha: shaOf(run), decisions: [] })).message, /no plan to approve yet/);
  await run.alarm();
  const s = run.store.m, req = JSON.parse(s.get('calls/003.json').request.messages[0].content.slice('Inputs (JSON):\n'.length));
  assert.deepEqual(req.owner_feedback, [{ item: sid, kind: 'source', decision: 'reject', note: 'This file is too old.' }]);
  assert.ok(req.previous_plan);
  assert.equal(runFile(s.get('plan.v1.json')), raw('plan.json'));
  assert.ok(s.get('fetches/020.json'));
  assert.equal(s.get('plan.json').needs[0].sources[0].fetch.record, 'fetches/011.json');
  const rj = s.get('run.json');
  assert.deepEqual([rj.status, rj.model_calls, rj.revisions], ['planned', 4, [{ pass: 1, approvals_lines: 1, calls: ['calls/003.json', 'calls/004.json'] }]]);
  assert.match((await run.approve({ plan_sha: shaOf(run), decisions: [decide(sid, 'source', 'ask', 'Again?')], next: 'revise' })).message, /used its one revise/);
});

test('hosted failure: a refused reservation fails the run, frees the slot and never throws; a retried alarm fails too', async () => {
  const { run, accounts } = await hosted();
  await accounts.setPaused(true);
  await run.alarm();
  const v = (await run.get()).run;
  assert.deepEqual([v.state, v.error], ['failed', 'Planning failed: Hosted runs are paused.']);
  assert.deepEqual((await accounts.global()).active, {});
  assert.equal(v.cost_usd, 0);

  // invalid output twice: kept in plan.invalid.json, both calls billed and kept
  const junk = structuredClone(CALLS[0]);
  junk.response.content = [{ type: 'text', text: '{"needs": [], "answers": []}' }];
  const b = await hosted('r2', { http: claude([junk]).http });
  await b.run.alarm();
  const s = b.run.store.m;
  assert.equal(s.get('run.json').status, 'failed');
  assert.deepEqual(s.get('plan.invalid.json').errors, ['the plan has no needs']);
  assert.ok(s.get('calls/002.json') && !s.get('calls/003.json'));
  assert.equal(s.get('ledger.jsonl').length, 4);

  // the object died mid-pass: the retried alarm marks it failed instead of paying again
  const c = await hosted('r3');
  const meta = c.run.store.m.get('meta');
  c.run.store.m.set('meta', { ...meta, pass: true });
  c.run.store.m.set('run.json', { ...c.run.store.m.get('run.json'), status: 'planning' });
  await c.run.alarm();
  assert.match((await c.run.get()).run.error, /stopped before it finished/);
});

test('delete mid-pass: no further Claude call, the open call settles, and the pass writes nothing back', async () => {
  let run, accounts;
  const c = claude(CALLS, async n => { if (n === 2) await run.wipe(); }); // during call 1's message, as DELETE does
  ({ run, accounts } = await hosted('r4', { http: c.http }));
  await run.alarm();
  // call 2 is counted (free) but refused before its reservation: one model call in all, none after the delete
  assert.deepEqual(c.sent.map(u => u.split('/v1/')[1]), ['messages/count_tokens?beta=true', 'messages?beta=true', 'messages/count_tokens?beta=true']);
  const acct = await accounts.store.get('run:r4');
  assert.deepEqual(acct.ledger.map(l => l.status), ['reserved', 'settled']);
  assert.equal(acct.open, null);
  assert.equal(run.store.m.size, 0);
  assert.equal(run.store.alarm, null);
});

test('hosted: a needs answer over 6 needs is retried once with the reason, as plan._ask does', async () => {
  const seven = structuredClone(CALLS[0]), out = JSON.parse(textOf(seven.response));
  out.needs.push(...Array.from({ length: 7 - out.needs.length }, (_, i) => ({ id: `extra-${i}`, what: 'x', why: 'y', note: 'no source found', sources: [] })));
  seven.response.content = [{ type: 'text', text: JSON.stringify(out) }];
  const c = claude([seven, CALLS[0], CALLS[1]]);
  const { run } = await hosted('food-001', { http: c.http });
  await run.alarm();
  const s = run.store.m;
  assert.equal(s.get('run.json').status, 'planned');
  assert.equal(s.get('calls/002.json').step, 'plan.needs');
  assert.match(s.get('calls/002.json').request.messages[0].content, /Your previous answer was invalid: at most 6 needs and 3 sources per need\n/);
  assert.equal(runFile(s.get('plan.json')), raw('plan.json')); // the retry's answer is food-001's
});

test('each call record is written when its call settles: a pass that dies after call 1 keeps it', async () => {
  let run, seen = null;
  ({ run } = await hosted('r5', { http: claude(CALLS, async n => {
    if (n === 3) { seen = run.store.m.get('calls/001.json'); throw new Error('network down'); } // call 2's token count
  }).http }));
  await run.alarm();
  assert.equal(seen?.step, 'plan.needs'); // already stored while the pass was still running
  const s = run.store.m;
  assert.deepEqual(s.get('calls/001.json').response, CALLS[0].response);
  assert.equal(s.get('calls/002.json'), undefined);
  assert.deepEqual([s.get('run.json').status, s.get('run.json').model_calls, s.get('run.json').models], ['failed', 1, ['claude-opus-5-5']]);
  assert.deepEqual(s.get('ledger.jsonl').map(l => l.status), ['reserved', 'settled']);
});

// ---- MCP ----

const needsOut = JSON.parse(textOf(CALLS[0].response)), mapOut = JSON.parse(textOf(CALLS[1].response));
const PLAN = { ...needsOut, mappings: mapOut.mappings };
const urls = needsOut.needs.flatMap(n => n.sources.map(s => s.url));

async function mcpRun(id = '11111111-2222-4333-8444-555555555555') {
  const http = async () => assert.fail('an MCP run makes no request of its own but the source fetch');
  const run = new RunCore(new Store(), { fetch: http, record: byUrl });
  const keys = await run.init(id, BRIEF, 'mcp');
  return { run, ...keys, id };
}

test('mcp: keys are random and stored as SHA-256 only; no alarm, no model, no money', async () => {
  const { run, ok, token, secret } = await mcpRun();
  assert.equal(ok, true);
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.match(secret, /^[0-9a-f]{64}$/);
  assert.notEqual(token, secret);
  const stored = JSON.stringify([...run.store.m]);
  assert.ok(!stored.includes(token) && !stored.includes(secret) && stored.includes(await sha256(token)));
  assert.equal(run.store.alarm, null);
  assert.deepEqual(await run.access(token), { ok: true, role: 'token' });
  assert.deepEqual(await run.access(secret), { ok: true, role: 'secret' });
  assert.equal((await run.access('0'.repeat(64))).status, 401);
  assert.equal((await run.recordFetch(secret, urls[0])).status, 401); // the approval secret is not the agent key
  assert.equal((await run.submitPlan('nope', PLAN)).status, 401);
  const { run: h } = await hosted('h1');
  assert.equal((await h.access(token)).status, 401);
  assert.equal((await h.recordFetch(token, urls[0])).status, 404);
});

test('mcp: recordFetch and submitPlan run plan-core checks; a valid plan matches food-001 but for who planned it', async () => {
  const { run, token, id } = await mcpRun();
  const f = await run.recordFetch(token, urls[0]);
  assert.deepEqual([f.ok, f.record, f.status, f.fetches_left], [true, 'fetches/001.json', 200, 17]);
  assert.match(f.data, /^<fetched_data url=".*" status="200">\n/);
  assert.equal((await run.recordFetch(token, urls[0])).fetches_left, 17); // same URL: from its record, not counted
  assert.equal((await run.get()).run.state, 'planning');

  const shape = await run.submitPlan(token, { needs: 'x', answers: [], mappings: [], extra: 1 });
  assert.equal(shape.status, 422);
  assert.deepEqual(shape.errors, ['plan.extra is not a field', 'plan.needs must be a list']);
  assert.equal(shape.submits_left, 2);
  const unfetched = await run.submitPlan(token, PLAN);
  assert.ok(unfetched.errors.some(e => /fetch its URL first/.test(e)));
  assert.equal(run.store.m.get('plan.invalid.json').errors.length, unfetched.errors.length);

  for (const u of urls) assert.equal((await run.recordFetch(token, u)).ok, true);
  const good = await run.submitPlan(token, PLAN);
  assert.deepEqual(good, { ok: true, state: 'planned', items: 18, submits_left: 0 });
  const p = run.store.m.get('plan.json'), want = json('plan.json');
  // fetches came in another order, so record numbers differ; the rest is food-001's plan
  const strip = x => ({ ...x, needs: x.needs.map(n => ({ ...n, sources: n.sources.map(s => ({ ...s, fetch: { ...s.fetch, record: null } })) })) });
  const asClient = JSON.parse(JSON.stringify(want).replaceAll('"proposed_by":"claude"', '"proposed_by":"client"'));
  assert.deepEqual(strip(p), strip({ ...asClient, run: id, models: { needs: null, mapping: null }, planned_by: MCP_BY }));
  assert.equal(JSON.stringify(p).includes('"claude"'), false); // the client's model may not be Claude
  assert.deepEqual(validatePlan(p, INPUTS), []);
  assert.deepEqual(validatePlan({ ...p, proposed_by: 'someone' }, INPUTS), ['proposed_by must be claude, builder or client']);
  assert.equal((await run.submitPlan(token, PLAN)).status, 429);
  const v = (await run.get()).run;
  assert.deepEqual([v.cost_usd, v.left.submits, run.store.m.get('ledger.jsonl').length], [0, 0, 0]);
  assert.equal(run.store.m.get('run.json').planned_by, MCP_BY);
});

test('mcp: a resubmit keeps the old plan as plan.vN.json; fetch cap 18; approval closes fetch and submit', async () => {
  const { run, token } = await mcpRun();
  for (const u of urls) await run.recordFetch(token, u);
  assert.equal((await run.submitPlan(token, PLAN)).ok, true);
  const one = structuredClone(PLAN);
  one.mappings.find(m => m.source_id === one.needs[0].sources[0].source_id).note = 'Second pass.';
  assert.equal((await run.submitPlan(token, one)).ok, true);
  assert.ok(run.store.m.get('plan.v1.json'));
  for (let i = 0; run.store.m.get('meta').fetches < CAPS.mcpFetches; i++) await run.recordFetch(token, `https://api.fda.gov/x${i}`);
  assert.match((await run.recordFetch(token, 'https://api.fda.gov/one-more')).message, /used its 18 fetches/);
  const p = run.store.m.get('plan.json'), ask = [decide(p.needs[0].sources[0].source_id, 'source', 'ask', 'Why?')];
  // Task 56 Minor 3 ruling: an owner revise on an MCP run reopens submit_plan; it counts toward the 3 submits
  assert.equal((await run.approve({ plan_sha: shaOf(run), decisions: ask, next: 'revise' })).state, 'planning');
  assert.equal(run.store.alarm, null); // no hosted pass: the client resubmits
  assert.equal((await run.submitPlan(token, PLAN)).ok, true);
  assert.equal((await run.approve({ plan_sha: shaOf(run), decisions: ask, next: 'revise' })).message, 'Your AI client has used its plan submits. Approve what you can.');
  assert.equal((await run.approve({ plan_sha: shaOf(run), decisions: approveAll(p), next: 'approve' })).state, 'approved');
  assert.equal((await run.recordFetch(token, urls[0])).status, 409);
  assert.equal((await run.submitPlan(token, PLAN)).status, 409);
});

test('approvals bind to the plan the owner saw: a swapped plan inherits no approval, and the client cannot swap under review', async () => {
  const { run, token } = await mcpRun();
  for (const u of urls) await run.recordFetch(token, u);
  assert.equal((await run.submitPlan(token, PLAN)).ok, true);
  const v1 = run.store.m.get('plan.json'), sha1 = shaOf(run);
  // v2: same ids, the first source moved to another URL that returned 200
  const v2 = structuredClone(PLAN), first = v2.needs[0].sources[0];
  first.url = urls.find(u => u !== first.url && FETCHES.find(r => r.url === u)?.status === 200);
  // the client resubmits before the owner posts: the owner's post for v1 is refused
  assert.equal((await run.submitPlan(token, v2)).ok, true);
  const sha2 = shaOf(run);
  assert.notEqual(sha1, sha2);
  assert.equal((await run.approve({ plan_sha: sha1, decisions: approveAll(v1), next: 'approve' })).message, 'The plan changed. Review it again.');
  // the owner reviews v2; now the client cannot swap in a v3
  assert.equal((await run.approve({ plan_sha: sha2, decisions: [decide(first.source_id, 'source', 'approve')] })).ok, true);
  assert.equal((await run.submitPlan(token, PLAN)).message, 'The owner is reviewing this plan. Wait for their answer.');
  // and even a swap that got past that check would inherit nothing: lines for an older plan do not count
  const lines = run.store.m.get('approvals.jsonl');
  run.store.m.set('approvals.jsonl', [...approveAll(v1).map(l => ({ ...l, by: 'owner', via: 'studio-hosted', at: 'x', plan_sha: sha1 })), ...lines]);
  const r = await run.approve({ plan_sha: sha2, decisions: [], next: 'approve' });
  assert.deepEqual([r.status, r.message], [409, 'Approve at least one source and its mapping first.']);
  assert.equal(run.store.m.get('run.json').status, 'planned');
});

test('hosted: after a revise, the lines for the old plan do not approve the new one', async () => {
  const { run } = await hosted('r6');
  await run.alarm();
  const p = run.store.m.get('plan.json'), sid = p.needs[0].sources[0].source_id;
  await run.approve({ plan_sha: shaOf(run), decisions: [...approveAll(p), decide(sid, 'source', 'reject', 'Too old.')], next: 'revise' });
  await run.alarm();
  const r = await run.approve({ plan_sha: shaOf(run), decisions: [], next: 'approve' });
  assert.equal(r.message, 'Approve at least one source and its mapping first.');
});

test('mcp: a URL named like an object key is refused, not looked up', async () => {
  const { run, token } = await mcpRun();
  for (const url of ['__proto__', 'constructor', 'toString']) assert.deepEqual([(await run.recordFetch(token, url)).status, run.store.m.get('meta').fetches], [400, 0]);
});

test('mcp: a fetch slot whose fetch died with the object is fetched again and counted once', async () => {
  const { run, token } = await mcpRun();
  await run.recordFetch(token, urls[0]);
  run.store.m.delete('fetches/001.json'); // as if the object died between taking the slot and writing the record
  const again = await run.recordFetch(token, urls[0]);
  assert.deepEqual([again.ok, again.record, again.fetches_left], [true, 'fetches/001.json', 17]);
});

// ---- The front Worker with MCP runs ----

test('routes: an MCP run is read with its token or secret; approvals need the secret plus Turnstile', async () => {
  let verifies = 0;
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    verifies++;
    return Response.json({ success: init.body.get('response') === TOKEN, hostname: 'whyform.pages.dev' });
  };
  const accounts = new AccountsCore(new Store()), runs = new Map();
  const env = { TURNSTILE_SECRET: PASS, ACCOUNTS: { idFromName: n => n, get: () => accounts },
    RUN: { idFromName: n => n, get: id => runs.get(id) ?? runs.set(id, new RunCore(new Store(), { accounts, record: byUrl })).get(id) } };
  const call = (method, path, key, body, ip = '10.7.0.1') => app.fetch(new Request('https://app.whyform.test' + path, { method,
    headers: { Origin: 'https://whyform.pages.dev', 'cf-connecting-ip': ip, ...(key ? { Authorization: `Bearer ${key}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }), env);

  const id = '11111111-2222-4333-8444-666666666666', run = env.RUN.get(id), { token, secret } = await run.init(id, BRIEF, 'mcp');
  for (const u of urls) await run.recordFetch(token, u);
  await run.submitPlan(token, PLAN);
  const p = run.store.m.get('plan.json');
  logs.length = 0;
  for (const k of [token, secret]) {
    const r = await call('GET', `/api/runs/${id}`, k);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).state, 'planned');
  }
  assert.equal((await call('GET', `/api/runs/${id}`, 'f'.repeat(64), null, '10.7.0.2')).status, 401);
  assert.equal((await accounts.ip('10.7.0.2')).fails, 1); // a wrong key counts like a wrong code
  const code = newCode();
  await accounts.addInvite(await sha256(code));
  assert.equal((await call('GET', `/api/runs/${id}`, code)).status, 404); // an invite code opens only its own runs

  const body = { plan_sha: shaOf(run), decisions: approveAll(p), next: 'approve' };
  const byToken = await call('POST', `/api/runs/${id}/approvals`, token, { ...body, turnstile: TOKEN });
  assert.equal(byToken.status, 403);
  assert.equal(verifies, 0);
  assert.equal((await call('POST', `/api/runs/${id}/approvals`, secret, body)).status, 403);
  assert.equal((await call('POST', `/api/runs/${id}/approvals`, secret, { ...body, turnstile: 'wrong' })).status, 403);
  const ok = await call('POST', `/api/runs/${id}/approvals`, secret, { ...body, turnstile: TOKEN });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, state: 'approved', added: 16 });
  assert.equal(run.store.m.get('approvals.jsonl')[0].via, 'studio-hosted');
  const hid = '11111111-2222-4333-8444-777777777777';
  await env.RUN.get(hid).init(hid, BRIEF);
  assert.equal((await call('GET', `/api/runs/${hid}`, token)).status, 401); // an MCP key opens no hosted run
  assert.equal((await call('DELETE', `/api/runs/${id}`, secret)).status, 204);
  assert.equal(run.store.m.size, 0);
  const out = logs.join('\n');
  for (const s of [token, secret, BRIEF.note, TOKEN, 'Bearer']) assert.ok(!out.includes(s), s);
});

test('spent counts an open reservation at its worst case, as ledger.py does', () => {
  assert.equal(spent([{ id: 'a', status: 'reserved', usd: 1 }, { id: 'a', status: 'settled', usd: 0.2 }, { id: 'b', status: 'reserved', usd: 0.5 }]), 0.7);
});

test('run: held_usd is the worst case of a call still in flight, so a page can show spent and held apart', () => {
  const lines = [{ id: 'a', status: 'reserved', usd: 0.758576 }, { id: 'a', status: 'settled', usd: 0.094276 }, { id: 'b', status: 'reserved', usd: 0.37879 }];
  assert.equal(held(lines), 0.37879);
  assert.equal(spent(lines), 0.473066);
  assert.equal(round(spent(lines) - held(lines)), 0.094276);
  assert.equal(held(lines.slice(0, 2)), 0);
  assert.deepEqual(fetchEvent('https://www.fda.gov/food/x', 404), { text: 'fda.gov did not answer (404). Not used.', host: 'fda.gov', status: 404 });
  assert.deepEqual(fetchEvent('https://api.fda.gov/food/enforcement.json', 200), { text: 'Read api.fda.gov.', host: 'api.fda.gov', status: 200 });
});
const round = x => Math.round(x * 1e6) / 1e6;

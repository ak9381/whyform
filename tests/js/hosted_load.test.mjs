// Hosted import and check (app-worker/src/load.js) on the committed slices (whyform/slices.py): the slices merge back
// to graph.json, approvals are read as tools.gate reads them, a rejected source never loads, a changed slice loads
// nothing, the 4 checks, and the Run object's graph route. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BAD_HASH, NO_RECALLS, NO_TAXONOMY, gate, importRun, merge, serial, summary } from '../../app-worker/src/load.js';
import { RunCore } from '../../app-worker/src/run.js';
import { runFile } from '../../app-worker/src/plan-core.js';
import { sha256 } from '../../app-worker/src/app.js';

const root = new URL('../../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const NAMES = ['base', 'off', 'products', 'fda'];
const manifest = JSON.parse(read('app-worker/slices/manifest.json'));
const texts = Object.fromEntries(NAMES.map(n => [n, read(`app-worker/slices/${n}.json`)]));
const SLICES = { manifest, texts, wasm: readFileSync(new URL('docs/vendor/relate/relate_bg.wasm', root)) };
const PLAN = JSON.parse(read('tests/fixtures/food-001/plan.json'));
const SHA = 'plan-sha-1';
const all = (decision = () => 'approve', sha = SHA) => PLAN.needs.flatMap(n => n.sources).flatMap(s => [
  { item: s.source_id, kind: 'source', decision: decision(s.source_id), note: '', plan_sha: sha },
  ...(s.mapping ? [{ item: `${s.source_id}.mapping`, kind: 'mapping', decision: 'approve', note: '', plan_sha: sha }] : [])]);
const run = (lines, slices = SLICES, plan = PLAN) => importRun({ runId: 'r1', plan, lines, planSha: SHA, slices });

test('slices: base plus every slice is graph.json, and each hashes to its manifest sha256', async () => {
  assert.deepEqual(merge(NAMES.map(n => JSON.parse(texts[n]))), JSON.parse(read('docs/data/graph.json')));
  for (const n of NAMES) assert.equal(await sha256(texts[n]), manifest.slices[n].sha256, n);
  assert.match(manifest.credit, /Open Food Facts.*ODbL 1\.0/);
  // no FDA free text: recall nodes keep the derived fields only, and their edges a token, a position or a record id
  const fda = JSON.parse(texts.fda);
  for (const [l, p] of fda.nodes) if (l[0] === 'Recall') assert.deepEqual(Object.keys(p).sort(), ['classification', 'event_id', 'has_list', 'id', 'report_date']);
  for (const [t, a, , p] of fda.rels) if (a.startsWith('Recall|')) assert.ok(Object.keys(p).every(k => ['record', 'token', 'pos', 'text'].includes(k)), t);
});

test('import: everything approved loads 3 sources and passes 4 of 4', async () => {
  const r = await run(all());
  assert.equal(r.ok, true);
  assert.deepEqual(Object.entries(r.delta.sources).map(([k, x]) => [k, x.slice]),
    [['off-ingredients-taxonomy', 'off'], ['openfda-food-enforcement', 'fda'], ['off-data-exports', 'products']]);
  assert.deepEqual([r.check.score, r.check.passed, r.check.checks.map(c => c.id)], [4, true, ['counts', 'citations', 'recalls', 'approved']]);
  const text = summary(r.delta, r.check, manifest);
  assert.match(text, /^Loaded 3 approved sources into Relate\./);
  assert.ok(text.includes(`(sha256 ${manifest.slices.off.sha256.slice(0, 12)})`));
  assert.ok(!text.includes(NO_RECALLS));
});

test('import: a rejected source never loads; recalls rejected say so; no taxonomy, nothing loads', async () => {
  const r = await run(all(id => (id === 'openfda-food-enforcement' ? 'reject' : 'approve')));
  assert.deepEqual(Object.keys(r.delta.sources), ['off-ingredients-taxonomy', 'off-data-exports']);
  assert.equal(r.check.score, 4);
  assert.match(r.check.checks[2].text, /No recalls loaded/);
  assert.ok(summary(r.delta, r.check, manifest).includes(NO_RECALLS));
  const none = await run(all(id => (id === 'off-ingredients-taxonomy' ? 'reject' : 'approve')));
  assert.deepEqual([none.ok, none.error], [false, NO_TAXONOMY]);
  // lines for an older plan do not count
  assert.deepEqual((await run(all(() => 'approve', 'old-sha'))).error, NO_TAXONOMY);
  // a later line wins
  const later = [...all(), { item: 'openfda-food-enforcement', kind: 'source', decision: 'reject', note: 'no', plan_sha: SHA }];
  assert.deepEqual(gate(manifest, PLAN, later, SHA).load.map(x => x.slice), ['off', 'products']);
});

test('import: a URL that is not the locked one is refused, as tools.gate refuses it', () => {
  const plan = structuredClone(PLAN);
  plan.needs.flatMap(n => n.sources).find(s => s.source_id === 'openfda-food-enforcement').url = 'https://api.fda.gov/drug/enforcement.json';
  const g = gate(manifest, plan, all(), SHA);
  assert.deepEqual(g.load.map(x => x.slice), ['off', 'products']);
  assert.match(g.refused[0].why, /the approved URL https:\/\/api\.fda\.gov\/drug\/enforcement\.json is not the locked URL/);
});

test('import: a slice that does not match its sha256 loads nothing; counts that differ fail the first check', async () => {
  const bad = { ...SLICES, texts: { ...texts, fda: texts.fda.replace('"Class II"', '"Class I"') } };
  assert.deepEqual([(await run(all(), bad)).ok, (await run(all(), bad)).error], [false, BAD_HASH]);
  const off = structuredClone(manifest);
  off.slices.off.nodes.Ingredient += 1;
  const r = await run(all(), { ...SLICES, manifest: off });
  assert.deepEqual([r.check.passed, r.check.score, r.check.checks[0].ok], [false, 3, false]);
});

class Store {
  m = new Map();
  async get(k) { return structuredClone(this.m.get(k)); }
  async put(k, v) { for (const [a, b] of Object.entries(typeof k === 'object' ? k : { [k]: v })) this.m.set(a, structuredClone(b)); }
  async setAlarm(t) { this.alarm = t; }
}

test('Run object: the alarm after approval loads and checks; the graph route serves base, slices and the run', async () => {
  const store = new Store(), core = new RunCore(store, { slices: SLICES });
  const planSha = await sha256(runFile(PLAN));
  const lines = all(id => (id === 'openfda-food-enforcement' ? 'reject' : 'approve'), planSha).map(l => ({ ...l, by: 'owner', via: 'studio-hosted', at: '2026-12-10T09:00:00Z' }));
  await store.put({ 'run.json': { id: 'r1', domain: 'food', started_at: '2026-12-10T08:00:00Z', status: 'approved', model_calls: 2, models: ['m'], planner: 'hosted' },
    'brief.json': { note: 'A bar page' }, 'plan.json': PLAN, 'approvals.jsonl': lines, 'ledger.jsonl': [],
    meta: { events: [], calls: 0, plan_sha: planSha } });
  assert.equal((await core.graph()).status, 409);
  await core.alarm();
  const v = (await core.get()).run;
  assert.equal(v.state, 'complete');
  assert.deepEqual([v.check.score, Object.keys(v.loaded.sources).length, v.events.map(e => e.text)],
    [4, 2, ['Loaded 2 approved sources into Relate.', 'Hosted check: 4 of 4. Full check: run the CLI on your machine.']]);
  const g = JSON.parse((await core.graph()).text);
  const labels = new Set(g.nodes.map(([l]) => l[0]));
  assert.ok(!labels.has('Recall')); // rejected: not loaded, not served
  assert.equal(g.nodes.filter(([l, p]) => l[0] === 'Run' && p.id === 'r1').length, 1);
  assert.equal(g.nodes.filter(([l]) => l[0] === 'Approval').length, lines.length + 2); // the run's lines plus the build's off and vt
  assert.equal(g.nodes.filter(([l]) => l[0] === 'Need').length, PLAN.needs.length);
  // a run whose stored plan is not the approved one loads nothing
  const s2 = new Store(), c2 = new RunCore(s2, { slices: SLICES });
  await s2.put({ ...Object.fromEntries(store.m), meta: { events: [], calls: 0, plan_sha: 'other' }, 'run.json': { id: 'r2', status: 'approved' } });
  s2.m.delete('graph-delta.json');
  await c2.alarm();
  assert.equal((await s2.get('run.json')).status, 'failed');
  assert.match((await s2.get('meta')).error, /does not match the one you approved/);
});

// I6: the isolate dies mid-load (memory): nothing after the "started" mark is written, and the alarm runs again.
test('Run object: a load that kills the object is tried once more, then the run fails with a plain message', async () => {
  const store = new Store(), put = store.put.bind(store), planSha = await sha256(runFile(PLAN));
  let dead = false, tries = 0;
  store.put = async (...a) => (dead ? undefined : put(...a));
  const killer = { get manifest() { tries++, dead = true; throw new Error('killed'); } };
  await put({ 'run.json': { id: 'r1', status: 'approved', planner: 'hosted' }, 'plan.json': PLAN, 'ledger.jsonl': [],
    'approvals.jsonl': all(() => 'approve', planSha), meta: { events: [], calls: 0, plan_sha: planSha } });
  for (let i = 0; i < 4; i++) { // each alarm is a new instance of the object
    dead = false;
    await new RunCore(store, { slices: killer }).alarm();
    if (i === 0) assert.deepEqual([(await store.get('run.json')).status, (await store.get('meta')).loads], ['approved', 1]);
  }
  const meta = await store.get('meta');
  assert.deepEqual([(await store.get('run.json')).status, tries, meta.error], ['failed', 2, 'Loading stopped before it finished. Your approvals are saved. Start a new run.']);
  assert.equal(meta.events.filter(e => e.step === 'import').length, 1);
  assert.equal(await store.get('graph-delta.json'), undefined);
});

test('the sample run on app.html?mock=1 shows the receipt the hosted import gives its plan', async () => {
  const d = JSON.parse(read('docs/data/sample-run.json'));
  const lines = all(() => 'approve');
  const r = await importRun({ runId: '0a5a0a5a-0000-4000-8000-000000000001', plan: d.plan, lines, planSha: SHA, slices: SLICES });
  assert.deepEqual(d.load, { loaded: r.delta, check: r.check, credit: r.credit });
  // the total is what was loaded into Relate (no design rows), the same numbers the first check prints
  assert.match(r.check.checks[0].text, new RegExp(`${r.delta.total.nodes.toLocaleString('en-US')} nodes, ${r.delta.total.rels.toLocaleString('en-US')} relationships`));
  // I1: no line claims more than the check lines below it show
  assert.doesNotMatch(summary(r.delta, r.check, manifest) + read('docs/js/app.js') + read('docs/app.html'), /every fact (keeps|has)/i);
});

test('loads in one isolate run one at a time: a second waits for the first, and a failure does not block the next', async () => {
  const log = [];
  const slow = tag => async () => { log.push(`${tag} start`); await new Promise(r => setTimeout(r, 30)); log.push(`${tag} end`); return tag; };
  const fail = async () => { log.push('x start'); throw new Error('boom'); };
  const [a, x, b] = await Promise.allSettled([serial(slow('a')), serial(fail), serial(slow('b'))]);
  assert.deepEqual([a.value, x.status, b.value], ['a', 'rejected', 'b']);
  assert.deepEqual(log, ['a start', 'a end', 'x start', 'b start', 'b end']);
  // two real imports at once: each frees its database, both pass
  const [r1, r2] = await Promise.all([run(all()), run(all())]);
  assert.deepEqual([r1.check.score, r2.check.score], [4, 4]);
});

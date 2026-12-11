// The replay on app.html?mock=1 (docs/js/receipt.js over docs/data/sample-run.json). Every receipt line is recomputed
// here from the run folder (tests/fixtures/food-001, the committed copy of runs/food-001) and the ledger, and compared.
// The ledger is not committed: with no runs/ledger.jsonl (or WHYFORM_LEDGER) its test is skipped and the pinned lines
// of spec 8.3 still hold the numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TAG, day, kindOf, ownerApprovals, ownerStamp, receipt, replayLoad, replayText, sameAsPipeline } from '../../docs/js/receipt.js';

const root = new URL('../../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const json = p => JSON.parse(read(p));
const real = existsSync(new URL('runs/food-001/plan.json', root));
const RUN = real ? 'runs/food-001/' : 'tests/fixtures/food-001/';
const LEDGER = process.env.WHYFORM_LEDGER ?? fileURLToPath(new URL('runs/ledger.jsonl', root));
const D = json('docs/data/sample-run.json');
const files = dir => readdirSync(new URL(RUN + dir, root)).filter(n => n.endsWith('.json')).sort().map(n => json(`${RUN}${dir}/${n}`));
const sources = json(`${RUN}plan.json`).needs.flatMap(n => n.sources);
const lines = receipt(D), flat = lines.map(l => l.replace(/ {2,}/g, ' '));

// Task 76: each call to a tenth of a cent, so the two calls add up to the total on screen ($0.094 + $0.051 = $0.145), and the line says the meter rounds it.
test('the receipt is the five proven lines of spec 8.3, to the digit', () => {
  assert.deepEqual(flat, [
    'call 1 opus-5-5 plan the needs 3,429 in · 4,028 out · $0.094 · 40 s',
    'call 2 sonnet-5-5 map the sources 11,758 in · 2,728 out · $0.051 · 17 s',
    'fetched 10 sources · 8 ok · 2 not found (fda.gov)',
    '10 proposed · 3 import data · 5 reference only · 2 not found',
    'this run $0.145, rounded to $0.15 · all attempts $0.40',
  ]);
});

test('calls, fetches and source counts are those of the run folder', () => {
  const calls = files('calls'), fetches = files('fetches');
  assert.deepEqual(D.calls.map(c => [c.step, c.model, c.input_tokens, c.output_tokens]),
    calls.map(c => [c.step, c.response.model, c.response.usage.input_tokens, c.response.usage.output_tokens]));
  assert.deepEqual(D.fetches, fetches.map(f => ({ host: new URL(f.url).hostname, status: Number(f.status), bytes: Number(f.bytes) })));
  const bad = fetches.filter(f => Number(f.status) !== 200);
  assert.equal(flat[2], `fetched ${fetches.length} sources · ${fetches.length - bad.length} ok · ${bad.length} not found (${[...new Set(bad.map(f => new URL(f.url).hostname.replace(/^www\./, '')))].join(', ')})`);
  // every plan source was fetched once, and its kind is the rule applied to the plan
  assert.equal(sources.length, fetches.length);
  assert.deepEqual(D.sources.map(s => [s.source_id, s.kind]), sources.map(s => [s.source_id, kindOf(s)]));
  const n = k => sources.filter(s => kindOf(s) === k).length;
  assert.equal(flat[3], `${sources.length} proposed · ${n('imports')} import data · ${n('reference')} reference only · ${n('not_found')} not found`);
  assert.deepEqual(sources.filter(s => kindOf(s) === 'imports').map(s => s.mapping.tool), ['import_off_taxonomy', 'import_openfda_recalls', 'load_products']);
  assert.ok(sources.filter(s => kindOf(s) === 'reference').every(s => s.mapping.tool === 'none'));
  assert.deepEqual(D.plan, json(`${RUN}plan.json`)); // the plan itself is untouched
});

test('cost and time are those of the ledger', { skip: !existsSync(LEDGER) && 'no runs/ledger.jsonl here: set WHYFORM_LEDGER' }, () => {
  const ledger = readFileSync(LEDGER, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(l => l.run === D.plan.run);
  const settled = ledger.filter(l => l.status === 'settled'), sec = (a, b) => (Date.parse(b) - Date.parse(a)) / 1000;
  const mine = files('calls').map(c => settled.find(l => l.step === c.step && l.at === c.at));
  const usd = n => `$${n.toFixed(2)}`, usd3 = n => `$${n.toFixed(3)}`, nf = n => n.toLocaleString('en-US'), STEP = ['plan the needs', 'map the sources'];
  mine.forEach((l, i) => {
    const held = ledger.find(x => x.id === l.id && x.status === 'reserved');
    assert.equal(flat[i], `call ${i + 1} ${l.served_by.replace(/^claude-/, '')} ${STEP[i]} ${nf(l.input_tokens)} in · ${nf(l.output_tokens)} out · ${usd3(l.usd)} · ${sec(held.at, l.at)} s`);
  });
  const run = mine.reduce((a, l) => a + l.usd, 0), all = settled.reduce((a, l) => a + l.usd, 0);
  assert.equal(flat.at(-1), `this run ${usd3(run)}, rounded to ${usd(run)} · all attempts ${usd(all)}`);
  assert.equal(mine.reduce((a, l) => a + Number(l.usd.toFixed(3)), 0).toFixed(3), run.toFixed(3)); // the printed calls add up to the printed total
  assert.equal(D.attempts_usd, Number(all.toFixed(6)));
  assert.equal(D.ledger.total, Number(run.toFixed(6)));
  assert.equal(usd(D.ledger.total), '$0.15'); // the page's meter reads ledger.total
  assert.equal(D.recorded_at, ledger.find(x => x.id === mine[0].id).at);
});

test('"the same three sources" is printed only when the graph proves it', () => {
  // plan source -> lock entry by endpoint (the query is ignored), lock entry -> graph Source by id and sha256
  const lock = json('data/sources.lock.json').sources;
  const graph = new Map(json('docs/data/graph.json').nodes.filter(([l]) => l[0] === 'Source').map(([, p]) => [p.id, p.sha256]));
  const end = u => { const x = new URL(u); return x.origin + x.pathname.replace(/\/$/, ''); };
  const graphSource = s => { const e = lock.find(e => end(e.url) === end(s.url)); return e && graph.get(e.id) === e.sha256 ? e.id : null; };
  assert.deepEqual(D.sources.map(s => s.graph_source), sources.map(graphSource));
  assert.deepEqual(D.pipeline_sources, lock.filter(e => e.parser !== 'vt_design').map(e => e.id).sort());
  const ids = sources.filter(s => kindOf(s) === 'imports').map(graphSource);
  const proven = ids.every(Boolean) && [...ids].sort().join() === D.pipeline_sources.join();
  assert.equal(sameAsPipeline(D), proven);
  assert.equal(lines.some(l => /fixed pipeline/.test(l)), proven);
  // today: the product source has no entry in the lock file, so two of the three map and the sentence stays off
  assert.deepEqual(ids, ['off', 'fda', null]);
  assert.equal(proven, false);
  // a run whose three importing sources are the pipeline's three prints it, word for word
  const three = { ...D, pipeline_sources: ['fda', 'off', 'products'], sources: D.sources.map(s => (s.source_id === 'off-data-exports' ? { ...s, graph_source: 'products' } : s)) };
  assert.equal(receipt(three)[4], 'The 3 that import are the same three sources the fixed pipeline uses.');
  assert.equal(receipt(three).length, 6);
});

test('replay text: Replay and the date, never "just now", "Live run", or the owner without owner approvals', () => {
  const t = replayText(D);
  assert.equal(day(D.recorded_at), '8 Dec 2026');
  assert.deepEqual([t.banner, t.by, t.h1, t.l2, t.revise, t.decide], ['Replay of a real plan, recorded 8 Dec 2026. No model is called now.',
    'Planned by the domain agent on 8 Dec 2026', 'The domain agent planned this.', 'Two calls. Ten sources proposed.', 'Revise works on a live run.', '']);
  const all = [...Object.values(t), ...lines, ...Object.values(TAG)].join('\n');
  assert.match(all, /Replay/);
  assert.doesNotMatch(all, /just now|Live run|[Oo]wner/); // "Live run" is the live chip; "a live run" in the revise line is not it
  assert.equal(D.approvals, undefined); // the run has no approvals.jsonl yet
  // lines by anyone but the owner never read as the owner's
  const others = { ...D, approvals: [{ item: 'off-ingredients-taxonomy', kind: 'source', decision: 'approve', by: 'script', at: '2026-12-09T05:00:00Z', note: '' }] };
  assert.doesNotMatch(Object.values(replayText(others)).join('\n'), /owner/i);
  assert.deepEqual(Object.values(TAG), ['Imports data', 'Reference only: loads nothing', 'Not found']);
  assert.doesNotMatch(all, /[\u2013\u2014]/);
});

test('owner approvals: the banner line, the stamps and "Decide yourself"', () => {
  const line = (item, decision, at, extra = {}) => ({ item, kind: 'source', decision, by: 'owner', at, note: '', ...extra });
  const own = { ...D, approvals: [line('off-ingredients-taxonomy', 'reject', '2026-12-10T08:00:00Z'), line('off-ingredients-taxonomy', 'approve', '2026-12-10T09:05:00Z'),
    line('off-ingredients-taxonomy.mapping', 'approve', '2026-12-10T09:05:00Z', { kind: 'mapping' }), line('schema-offer', 'reject', '2026-12-09T09:06:00Z', { note: 'not needed' })] };
  const t = replayText(own);
  assert.equal(t.banner, "Replay of a real plan, recorded 8 Dec 2026. No model is called now. Decisions shown are the owner's, 10 Dec 2026.");
  assert.deepEqual([t.h1, t.l2, t.decide, t.by], ['Check each source.', 'Nothing loads without you.', 'Decide yourself', 'Planned by the domain agent on 8 Dec 2026']);
  assert.deepEqual(ownerApprovals(own).map(ownerStamp), ['Approved by the owner, 10 Dec 2026, 09:05 UTC', 'Set aside by the owner, 9 Dec 2026, 09:06 UTC']); // a later line wins; the banner carries the latest day
  assert.doesNotMatch(Object.values(t).join('\n'), /just now|Live run/);
});

test('the page: no fake revision, "just now" only on a live run, nothing but numbers, ids and hosts in the data', () => {
  const js = read('docs/js/app.js'), html = read('docs/app.html');
  assert.doesNotMatch(js, /M\.revised|sample-plan-2|Revising the plan with your notes/);
  assert.equal(js.match(/just now/g).length, 2); // the live by line and its comment
  assert.match(js, /rp \? rp\.by : run\.planner === 'mcp' \? planLabel\(\{\}, p\) : st\.watched && first \? 'Planned by the domain agent just now'/);
  assert.doesNotMatch(html, /just now|Nothing here is live|Live run/);
  assert.match(js, /left: \{ revises: 0, asks: 0 \}/);
  assert.deepEqual(Object.keys(D), ['_note', 'brief', 'plan', 'ledger', 'models', 'load', 'recorded_at', 'calls', 'fetches', 'attempts_usd', 'sources', 'pipeline_sources']);
  assert.deepEqual(Object.keys(D.calls[0]), ['n', 'step', 'model', 'input_tokens', 'output_tokens', 'usd', 'seconds', 'at']);
  assert.deepEqual(Object.keys(D.fetches[0]), ['host', 'status', 'bytes']);
  assert.deepEqual(Object.keys(D.sources[0]), ['source_id', 'kind', 'graph_source']);
});

test('after "Load approved" the replay never claims a load or a check: it says what a live run would load', () => {
  const manifest = json('app-worker/slices/manifest.json'), ids = ['off-ingredients-taxonomy', 'openfda-food-enforcement', 'off-data-exports'];
  const run = ok => replayLoad(D, id => (ok.includes(id) ? 'approve' : 'reject'));
  const all = run(ids);
  assert.deepEqual([all.h1, all.l2, all.line], ['Your decisions.', 'Nothing loads in a replay.', 'Replay. Nothing loads now. In a live run these load into Relate.']);
  // each sha256 is the committed slice's
  assert.deepEqual(all.rows.map(r => [r.id, r.text]), ids.map((id, i) => [id, `Would load the committed slice, sha256 ${manifest.slices[['off', 'fda', 'products'][i]].sha256.slice(0, 12)}.`]));
  // the viewer's own decisions decide: a set-aside does not load, and without the taxonomy nothing does
  assert.deepEqual(run(ids.slice(0, 1)).rows.map(r => r.loads), [true, false, false]);
  assert.equal(run(ids.slice(0, 1)).rows[1].text, 'Not approved. Does not load.');
  const none = run(ids.slice(1));
  assert.deepEqual(none.rows.map(r => r.loads), [false, false, false]);
  assert.equal(none.line, 'Replay. Nothing loads now. In a live run nothing would load from these decisions.');
  assert.match(none.rows[1].text, /^Does not load: it points at the ingredient taxonomy/);
  for (const r of [all, none, run([])]) assert.doesNotMatch(JSON.stringify(r), /Loaded|Hosted check|\d of 4|Pass|every fact/i);
  // the page: the mock never returns a load receipt, a check or "complete", and the replay leaves before loadGraph runs
  const js = read('docs/js/app.js'), mock = js.slice(js.indexOf('async function mock('), js.indexOf('// "Decide yourself"'));
  assert.ok(mock.length > 500);
  assert.doesNotMatch(mock, /loaded|check|credit|complete|M\.data\.load/);
  assert.match(js, /if \(MOCK\) return grow\.done\(\)\.then\(replayPanel\);\n  await loadGraph\(\);/); // once the tab's own loads have ended (approvepane.test.mjs: what it may then say)
  assert.equal(js.match(/loadGraph\(\)/g).length, 2); // that call and its definition
  assert.doesNotMatch(js, /MOCK \? await fetch\(new URL\('\.\.\/data\/graph\.json'/); // no "Open in the studio" from a replay
  assert.match(js, /!MOCK \? 'Sent' :/); // the viewer's verdicts are kept in the tab, not sent
});

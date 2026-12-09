// Under the hood (docs/js/hood.js): the log is the engine's hook, the console is real and read-only, nothing leaves the tab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform, CROSS_LAYER, NEAREST, IMPACT, IMPACT_WALK, WALK } from '../../docs/js/engine.js';
import { loadCatalogue } from '../../docs/js/catalogue.js';
import { guard, readOnly, MAX_QUERY } from '../../docs/js/cyguard.js';
import { answer } from '../../docs/js/hood-worker.js';
import { DEPTH, addedLine, hasMore, approvalLines, APPROVAL_JOIN, consoleTurns, STALE, WAIT, hoodCore, logLine, statusLine, RELATE, HOSTED_MCP, APP_HEALTH, COUNT, CLI, LOG_MAX } from '../../docs/js/hood.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const json = p => JSON.parse(read(p));
const US = 'daybreak-bar-us', SWAP = { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' }, BACK = { swap: SWAP.with, with: SWAP.swap };
const load = () => Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const store = json('docs/data/store.json');
const tick = () => new Promise(r => setTimeout(r, 0));
// the real bars from the committed file, loaded the way the studio loads them; no network
const hood = (wf, extra = {}) => hoodCore({ wf, pid: US, store,
  bars: async () => { const d = json('docs/data/catalogue.json'); loadCatalogue(wf, d, [d.demo.part]); }, ...extra });
const walk = (core, hops) => core.run(core.presets.find(p => p.id === 'walk').text(hops), { v: 'allergy-parent', p: US });
const refusal = (core, q, params = null) => { try { core.run(q, params); } catch (e) { return e.message; } return null; };

test('the log counts what the hook reported, folds quick repeats and keeps 12', async () => {
  const wf = await load();
  let spy = 0;
  wf.onQuery = () => { spy += 1; }; // a host listener set before the hood still hears everything
  const core = hood(wf);
  assert.equal(core.count, 2); // the count, and the walk whose answer Reset checks against
  assert.equal(core.log[0].action, 'load'); // on load: the count query
  assert.equal(core.log[0].stmts[0].text, COUNT);
  assert.deepEqual([core.counts.nodes, core.counts.rels], [json('docs/data/graph.json').nodes.length, json('docs/data/graph.json').rels.length]);
  await tick();
  for (let i = 0; i < 5; i++) { wf.act('drag', () => wf.designAt(US, 'allergy-parent', 0.1 * i, 0)); await tick(); }
  assert.equal(core.log[0].action, 'drag');
  assert.equal(core.log[0].times, 5); // one line, not five
  assert.match(logLine(core.log[0]), /^drag ×5 · [\d.]+ ms avg$/);
  assert.match(statusLine(core.log[0]), /^last query: drag · [\d.]+ ms$/);
  const res = wf.act('swap pea for whey', () => wf.edit(US, SWAP));
  assert.ok(res.lines.length);
  assert.equal(core.log[0].times, 1);
  assert.match(logLine(core.log[0]), /^swap pea for whey · \d+ queries · [\d.]+ ms$/);
  wf.lines(US); // outside any act
  assert.equal(core.log[0].action, 'query');
  for (let i = 0; i < 20; i++) { wf.act(`step ${i}`, () => wf.lines(US)); await tick(); }
  assert.equal(core.log.length, LOG_MAX);
  assert.equal(core.count, spy);
  assert.equal(core.log.reduce((a, e) => a + e.queries, 0) <= spy, true);
  core.destroy();
  wf.lines(US);
  assert.equal(core.count, spy - 1); // unhooked: the host listener is back
});

test('the walk: 1 hop finds nothing, 8 finds milk at 2 hops; reset restores the answer from before the swap', async () => {
  const wf = await load();
  const core = hood(wf, { onReset: () => wf.act('undo', () => wf.edit(US, BACK)) });
  const before = walk(core, 8);
  assert.equal(before.n, 0);
  wf.act('swap pea for whey', () => wf.edit(US, SWAP));
  assert.equal(walk(core, 1).n, 0);
  const far = walk(core, 8);
  assert.equal(far.rows[0].allergen, 'en:milk');
  assert.equal(far.rows[0].path.length - 1, 2);
  assert.equal(far.rows[0].path[0], SWAP.with);
  assert.equal(core.presets.find(p => p.id === 'walk').text(99), WALK.replace('{hops}', 8)); // the field cannot go past 8
  await core.swapped(); // loads the 1,000 bars
  assert.ok(wf.query('MATCH (p:Product {catalogue: true}) RETURN count(p) AS n')[0].n);
  const r = core.reset();
  assert.deepEqual(walk(core, 8).rows, before.rows);
  assert.equal(core.impactResult, null);
  // the host's bars stay (the host loaded them): said plainly, and not as an error
  assert.deepEqual([r.same, r.ok], [false, true]);
  assert.equal(r.text, 'The walk answers as it did at load. 11,375 nodes: the 10,374 at load and 1,001 for the real bars this page loaded.');
});

test('reset with no onReset says nothing was undone and that the walk still differs', async () => {
  const wf = await load();
  const core = hood(wf);
  wf.act('swap pea for whey', () => wf.edit(US, SWAP)); // node and relationship counts do not move
  const r = core.reset();
  assert.deepEqual([r.same, r.ok], [false, false]);
  assert.equal(r.text, 'This page gave the console nothing to undo. The walk does not answer as it did at load. 10,374 nodes · 18,834 relationships, as at load.');
  assert.equal(walk(core, 8).rows[0].allergen, 'en:milk'); // and it is true: the swap is still there
  wf.edit(US, BACK);
  const again = core.reset();
  assert.deepEqual([again.same, again.ok], [true, true]);
  assert.match(again.text, /^This page gave the console nothing to undo\. The walk answers as it did at load\. /);
});

test('reset drops the bars the hood itself loaded and reports the load counts', async () => {
  const wf = await load();
  const real = globalThis.fetch;
  globalThis.fetch = async url => ({ json: async () => json(String(url).endsWith('catalogue.json') ? 'docs/data/catalogue.json' : 'docs/data/store.json') });
  try {
    const core = hoodCore({ wf, pid: US, onReset: () => wf.edit(US, BACK) });
    wf.edit(US, SWAP);
    const im = await core.impact();
    assert.equal(im.of, 1000);
    const r = core.reset();
    assert.deepEqual([r.same, r.ok], [true, true]);
    assert.equal(r.text, 'The walk answers as it did at load. 10,374 nodes · 18,834 relationships, as at load.');
  } finally { globalThis.fetch = real; }
});

test('writes and CALL are refused with the guard message and the graph is unchanged; over 200 rows is refused', async () => {
  const wf = await load();
  const core = hood(wf);
  const n = () => wf.query('MATCH (n) RETURN count(n) AS n')[0].n, was = n();
  assert.equal(refusal(core, 'CREATE (n) RETURN n'), 'read-only: CREATE is not allowed');
  assert.equal(refusal(core, 'CALL db.labels()'), 'read-only: CALL is not allowed');
  assert.equal(refusal(core, 'MATCH (n:Viewer) DETACH DELETE n'), 'read-only: DELETE is not allowed');
  assert.equal(n(), was);
  assert.equal(refusal(core, 'MATCH (n:Ingredient) RETURN n.id AS id'), '201 rows; at most 200. Add a LIMIT.');
  assert.equal(refusal(core, 'MATCH (n RETURN n') !== null, true); // Relate's own error comes through
  assert.equal(refusal(core, ' '), 'Type a query, or pick a preset.');
  const ok = core.run('MATCH (n:Ingredient) RETURN n.id AS id ORDER BY id LIMIT 30');
  assert.deepEqual([ok.n, ok.shown.length], [30, 20]);
});

// Task 76: the depth chip. One read-only statement over the 1,000 real bars; the numbers the README and DETAILS print are its rows.
test('how deep is milk in real bars: the bars load first, then one guarded statement returns the histogram the docs print', async () => {
  const wf = await load();
  const core = hood(wf);
  assert.equal(guard(DEPTH), `${DEPTH}\nLIMIT 201`); // passes every guard a typed query gets
  assert.equal(core.run(DEPTH, { allergen: 'en:milk' }).n, 0); // no real bar in the tab yet
  const res = await core.ask(DEPTH, { allergen: 'en:milk' }); // the chip's Run: the bars join the graph first
  assert.deepEqual(res.rows, [{ hops: 0, bars: 79 }, { hops: 1, bars: 104 }, { hops: 2, bars: 71 }, { hops: 3, bars: 2 }]);
  assert.equal(res.rows.reduce((a, r) => a + r.bars, 0), 256); // the same 256 the impact walk finds
  assert.equal(core.counts.bars, 1001);
  assert.equal(addedLine(core.counts), '1,001 real-bar nodes'); // the header says why the node count grew
  wf.saveTaste(US, { density: 0.5, signal: 0.5 });
  assert.equal(addedLine(wf.query(COUNT)[0]), '1,001 real-bar nodes and 1 taste node'); // the studio's one extra node, named
  assert.equal(addedLine({ bars: 0, taste: 0 }), '');
  const readme = read('README.md').toString(), details = read('results/DETAILS.md').toString();
  assert.ok(readme.includes('Of those 256, 79 hold an ingredient that carries milk, 104 need 1 `IS_A` hop, 71 need 2 and 2 need 3'));
  assert.ok(details.includes(DEPTH) && details.includes('hops  bars\n0     79\n1     104\n2     71\n3     2\n'));
});

test('presets: the engine statements run as they are, the rest pass the guard, all are read-only', async () => {
  const wf = await load();
  const core = hood(wf);
  assert.deepEqual(core.presets.map(p => p.name), ['Across every layer', 'The walk', 'Impact of milk', 'How deep is milk in real bars', 'Approval join', 'Nearest sections']);
  const text = id => core.presets.find(p => p.id === id).text(1);
  assert.equal(text('cross'), CROSS_LAYER.trim());
  assert.equal(text('nearest'), NEAREST.trim());
  assert.equal(text('impact'), IMPACT.Allergen + IMPACT_WALK);
  for (const p of core.presets) {
    const t = p.text(1);
    readOnly(t);
    assert.ok(t.length <= MAX_QUERY, p.id);
    if (!['cross', 'nearest'].includes(p.id)) guard(t); // these two use shapes the worker refuses from strangers
    const res = core.run(t, p.params());
    assert.ok(res.n >= 0, p.id);
  }
  const ap = core.run(text('approval'));
  assert.equal(ap.n, 3);
  assert.deepEqual(Object.keys(ap.rows[0]), ['source', 'kind', 'decision', 'decided_by', 'decided_at', 'run', 'scripted', 'fixture']);
  assert.ok(!/approved_/.test(APPROVAL_JOIN));
  assert.deepEqual(approvalLines(ap.rows), ['fda: pinned in the lock file.', 'off: pinned in the lock file.', 'vt: pinned in the lock file.']);
  assert.deepEqual(approvalLines([
    { source: 'off', kind: 'source', decision: 'ask', decided_by: 'owner', scripted: false },
    { source: 'off', kind: 'source', decision: 'approve', decided_by: 'owner', decided_at: '2026-12-09T08:10:00Z', scripted: false },
    { source: 'off', kind: 'source', decision: 'approve', decided_by: 'owner', decided_at: '2026-12-09T08:10:00Z', scripted: false, fixture: 'run-loop' },
    { source: 'off', kind: 'plan', decision: 'approve', decided_by: 'owner', scripted: false },
  ]), ['off: ask (source), not a source approval.', 'off: approved by the owner, 2026-12-09.', 'off: pinned in the lock file.', 'off: approve (plan), not a source approval.']);
  assert.ok(core.run(text('nearest'), core.presets.find(p => p.id === 'nearest').params()).n > 0);
  assert.equal(refusal(core, text('cross') + ' ', { pid: US, ing: SWAP.with, allergen: 'en:milk' }), null); // trimmed: still the engine's text
  assert.equal(refusal(core, text('cross').replace('ORDER BY', 'ORDER  BY')), 'keep every relationship one way: all -> or all <-'); // edited: every guard
  wf.edit(US, SWAP);
  assert.ok(core.run(text('cross'), { pid: US, ing: SWAP.with, allergen: 'en:milk' }).n > 0);
});

test('impact and the cross-layer line equal results/impact.json after the swap', async () => {
  const wf = await load();
  const core = hood(wf);
  const imp = json('results/impact.json');
  wf.act('swap pea for whey', () => wf.edit(US, SWAP));
  const cross = await core.swapped();
  const im = core.impactResult;
  assert.deepEqual([im.a, im.b, im.of], [imp.demo_lines, imp.bars_reached, imp.n_products]);
  assert.deepEqual([im.a, im.b], [8, 256]);
  assert.match(im.text, /^Milk now reaches 8 lines on this bar: every line that reads its fact, whether or not its words changed\. The same walk finds milk in 256 of 1,000 real bars\. [\d.]+ ms\.$/);
  assert.match(cross.text, /^One statement, 8 node types, \d+ rows?, [\d.]+ ms\. Allergen to fact is computed outside the graph\.$/);
  assert.equal(cross.row_count > 0, true);
});

test('CROSS_LAYER walks the recipe as deep as the facts do (CONTAINS*1..4)', async () => {
  assert.ok(CROSS_LAYER.includes('-[:CONTAINS*1..4]->(i:Ingredient {id: $ing})'));
  assert.ok(WALK.includes('-[:CONTAINS*1..4]->'));
  const wf = await load();
  wf.edit(US, SWAP); // the allergens fact now names milk
  const deep = 'en:whey-protein'; // not in the recipe; placed four CONTAINS down, it reaches milk up IS_A
  assert.equal(wf.crossLayer(US, deep, 'en:milk').row_count, 0);
  wf.query("MATCH (p:Product {id: $p})-[:CONTAINS]->(a:Part) WITH a LIMIT 1 MATCH (i:Ingredient {id: $i}) "
    + "CREATE (a)-[:CONTAINS]->(:Part {id: 't/b'})-[:CONTAINS]->(:Part {id: 't/c'})-[:CONTAINS]->(i)", { p: US, i: deep });
  assert.ok(wf.crossLayer(US, deep, 'en:milk').row_count > 0);
});

test('system: the reason line is read from the counts; nothing leaves the origin before a ping', async () => {
  const wf = await load();
  const real = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init) => { calls.push([String(url), init]); return { ok: true, headers: { get: () => 'sid-1' }, json: async () => ({ ok: true, result: { tools: [1, 2, 3, 4, 5, 6] } }) }; };
  try {
    const core = hood(wf);
    assert.equal(core.reason(), `The browser copy keeps ${core.counts.recalls} of 1,574 recalls.`);
    assert.equal(core.counts.recalls, 221);
    wf.act('swap pea for whey', () => wf.edit(US, SWAP));
    await core.swapped();
    assert.equal(core.counts.nodes, core.loaded.nodes + 1001); // counted again once the bars joined
    assert.equal(core.reason(), 'The browser copy keeps 221 of 1,574 recalls. It also holds 1,001 nodes for the real bars.');
    core.run('RETURN 1 AS ok');
    core.reset();
    await tick();
    assert.deepEqual(calls.filter(([u]) => /^https?:/.test(u)), []); // no request left the tab
    assert.match(await core.ping('mcp'), /^6 tools · [\d.]+ ms$/);
    assert.deepEqual(calls.map(([u]) => u), [HOSTED_MCP, HOSTED_MCP, HOSTED_MCP]);
    assert.deepEqual(calls.map(([, i]) => (i.body ? JSON.parse(i.body).method : i.method)), ['initialize', 'tools/list', 'DELETE']);
    assert.equal(calls[1][1].headers['Mcp-Session-Id'], 'sid-1');
    assert.match(await core.ping('run'), /^ok · [\d.]+ ms$/);
    assert.equal(calls.at(-1)[0], APP_HEALTH);
    assert.equal(calls.length, 4);
    globalThis.fetch = async () => { throw new Error('offline'); };
    assert.equal(await core.ping('mcp'), 'Did not answer.');
    const same = hoodCore({ wf, pid: US, store: { ...store, nodes: core.counts.nodes } });
    assert.equal(same.reason(), ''); // equal counts: no reason line
    assert.match(hoodCore({ wf, pid: US, store: { ...store, recalls: 9 } }).reason(), /^The counts differ: /);
  } finally { globalThis.fetch = real; }
});

test('constants match the files they are copied from; no long dashes in the new files', () => {
  assert.ok(read('docs/vendor/relate/LICENSE-NOTE.md').toString().includes('`@relate/relate-wasm` 1.5.0'));
  assert.equal(RELATE, 'relate-wasm 1.5.0');
  assert.ok(read('docs/js/studio.js').toString().includes(HOSTED_MCP));
  const origin = /APP_ORIGIN = '([^']+)'/.exec(read('docs/js/app.js').toString())[1];
  assert.equal(APP_HEALTH, `${origin}/api/health`);
  assert.ok(read('app-worker/src/app.js').toString().includes("url.pathname === '/api/health'"));
  assert.ok(CLI.startsWith('python -m whyform cypher "')); // tests/test_cyguard.py runs this command for real
  assert.ok(read('whyform/__main__.py').toString().includes(CLI));
  for (const f of ['docs/js/hood.js', 'docs/js/hood-worker.js', 'docs/js/cyguard.js', 'docs/css/hood.css', 'whyform/cyguard.py', 'whyform/__main__.py', 'tests/fixtures/cyguard-cases.json', 'tests/scratch/hood.html']) assert.ok(!/[–—]/.test(read(f).toString()), f);
});

// A stand-in for the Web Worker: the worker module's own answer() on a second engine, with the same message order.
// silent: never answers a query. crash: errors when a query arrives. stuck: never says ready.
function fakeWorkers({ silent = false, crash = false, stuck = false } = {}) {
  const made = [];
  const make = () => {
    const w = { dead: false, onmessage: null, onerror: null,
      queue: load().then(wf => { if (!w.dead && !stuck) w.onmessage({ data: { ready: true } }); return wf; }),
      postMessage(m) {
        w.queue = w.queue.then(wf => {
          if (w.dead || stuck) return wf;
          if (crash && m.q) { w.onerror({ message: 'out of memory' }); return wf; }
          const out = silent && m.q ? null : answer(wf, structuredClone(m));
          if (out) w.onmessage({ data: out });
          return wf;
        });
      },
      terminate() { w.dead = true; } };
    made.push(w);
    return w;
  };
  return { made, make };
}

test('typed queries run on a second copy that replays the page\'s writes; presets stay on the page\'s engine', async () => {
  const wf = await load(), { made, make } = fakeWorkers();
  const core = hood(wf, { makeWorker: make });
  const HAS = 'MATCH (:Product {id: $p})-[:CONTAINS]->(i:Ingredient {id: $i}) RETURN i.id AS id';
  assert.equal(await core.ask('CREATE (n) RETURN n').catch(e => e.message), 'read-only: CREATE is not allowed');
  const n0 = core.count;
  const preset = await core.ask(core.presets.find(p => p.id === 'walk').text(8), { v: 'allergy-parent', p: US });
  assert.deepEqual([preset.second, core.count, made.length], [undefined, n0 + 1, 0]); // on the page's engine, in the log, no worker yet
  assert.equal(core.loadsSecond(HAS), true);
  const before = await core.ask(HAS, { p: US, i: SWAP.with });
  assert.deepEqual([before.n, before.second, made.length, core.loadsSecond(HAS)], [0, true, 1, false]);
  assert.equal(core.count, n0 + 1); // the page's engine ran nothing for it
  assert.equal(core.log[0].action, 'typed query, second copy');
  assert.equal(core.log[0].stmts[0].text, `${HAS}\nLIMIT 201`); // what really ran there
  wf.act('swap pea for whey', () => wf.edit(US, SWAP));
  const after = await core.ask(HAS, { p: US, i: SWAP.with });
  assert.deepEqual([after.n, after.drift], [1, null]); // the swap reached the second copy
  assert.equal(await core.ask('MATCH (n:Ingredient) RETURN n.id AS id').catch(e => e.message), '201 rows; at most 200. Add a LIMIT.');
  assert.match(await core.ask('MATCH (n RETURN n').catch(e => e.message), /^syntax error/);
  core.destroy();
  assert.equal(made[0].dead, true);
});

test('a typed query past the budget ends the worker with the worker\'s message, and the next one gets a new copy', async () => {
  const wf = await load(), slow = fakeWorkers({ silent: true }), fast = fakeWorkers();
  let n = 0;
  const core = hood(wf, { budgetMs: 40, makeWorker: () => (n++ ? fast.make() : slow.make()) });
  wf.act('swap pea for whey', () => wf.edit(US, SWAP)); // before any copy exists
  assert.equal(await core.ask('RETURN 1 AS ok').catch(e => e.message), 'the query took over 2 s; add a LIMIT or a narrower MATCH');
  assert.equal(slow.made[0].dead, true);
  const again = await core.ask('MATCH (:Product {id: $p})-[:CONTAINS]->(i:Ingredient {id: $i}) RETURN i.id AS id', { p: US, i: SWAP.with });
  assert.deepEqual([again.n, fast.made.length], [1, 1]); // rebuilt, with the earlier swap replayed
  core.destroy();
});

test('the worker path never sticks: a second Run is refused, and error, silence or a stuck load end the copy and the next query works', async () => {
  const wf = await load(), Q = 'MATCH (v:Viewer) RETURN v.id AS id';
  const kinds = [{ crash: true }, { silent: true }, { stuck: true }, {}], all = [];
  const core = hood(wf, { budgetMs: 60, loadMs: 20000, makeWorker: () => { const f = fakeWorkers(kinds[Math.min(all.length, 3)]); all.push(f); return f.make(); } });
  // two Runs while the copy loads: the second is refused at once, the first still gets its own answer (here: the crash)
  const first = core.ask(Q).catch(e => e.message);
  assert.equal(core.busy(), true);
  assert.equal(await core.ask('RETURN 2 AS two').catch(e => e.message), 'One query at a time: the last one is still running.');
  assert.equal(await first, 'The second copy stopped: out of memory. The next query loads a new one.'); // an error before any answer
  assert.deepEqual([core.busy(), all[0].made[0].dead, core.loadsSecond(Q)], [false, true, true]);
  // silent: ended at the budget, counted from the post
  assert.equal(await core.ask(Q).catch(e => e.message), 'the query took over 2 s; add a LIMIT or a narrower MATCH');
  assert.deepEqual([core.busy(), all[1].made[0].dead], [false, true]);
  // a load that never answers has its own limit
  const quick = hood(await load(), { loadMs: 50, makeWorker: fakeWorkers({ stuck: true }).make });
  assert.equal(await quick.ask(Q).catch(e => e.message), 'The second copy was not ready in under a second. The next query loads a new one.');
  assert.equal(quick.busy(), false);
  all.push(fakeWorkers({ stuck: true })); // skip the stuck kind for the main core
  const ok = await core.ask(Q);
  assert.deepEqual([ok.n, ok.second, core.busy()], [4, true, false]); // then a normal query succeeds on a new copy
  core.destroy(); quick.destroy();
});

test('a typed answer that comes back late never fills the output for another query', async () => {
  // the page's run() in three lines: take a turn, ask, then settle with the text now on screen
  const wf = await load(), core = hood(wf, { makeWorker: fakeWorkers().make });
  const A = 'MATCH (v:Viewer) RETURN v.id AS id', B = 'RETURN 2 AS two', P = APPROVAL_JOIN;
  assert.equal(STALE, 'The earlier query answered. Run this one again.');
  assert.equal(WAIT, 'One query at a time. Wait for the last one, or press Reset.');

  // edit, then Run, while A is out: the second Run is not started (the page says WAIT) and A's answer is stale under B
  let turns = consoleTurns(), my = turns.take(), a = core.ask(A);
  assert.deepEqual([core.busy(), core.isPreset(B)], [true, false]); // so run() says WAIT and takes no turn
  assert.equal((await a).n, 4);
  assert.equal(turns.settle(my, A, B), 'stale');

  // a preset chip chosen, not run, while A is out: the text is the preset's, A's answer is stale
  turns = consoleTurns(); my = turns.take(); a = core.ask(A);
  turns.take(); // choose()
  await a;
  assert.equal(turns.settle(my, A, P), 'stale');

  // a preset run while A is out answers first and keeps the output
  turns = consoleTurns(); my = turns.take(); a = core.ask(A);
  const mine = turns.take(), p = await core.ask(P);
  assert.equal(turns.settle(mine, P, P), 'show');
  assert.equal(p.n, 3);
  await a;
  assert.equal(turns.settle(my, A, P), 'keep');

  // nothing changed: the answer is shown
  turns = consoleTurns(); my = turns.take();
  await core.ask(A);
  assert.equal(turns.settle(my, A, A), 'show');

  // Reset while A is out: A is let go at once, says nothing of its own, and the console is free again
  turns = consoleTurns(); my = turns.take(); a = core.ask(A).catch(e => e);
  const r = core.reset();
  turns.take(); // the reset handler's choose()
  const err = await a;
  assert.deepEqual([err.message, err.cancelled, core.busy()], ['Stopped by Reset.', true, false]);
  assert.equal(turns.settle(my, A, P), 'stale');
  assert.equal(r.ok, true);
  assert.equal((await core.ask(A)).n, 4); // a new copy, and it answers
  core.destroy();
});

test('ran: the load\'s own statements are left out, so the second copy is not doubled', async () => {
  const ran = [];
  const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm'), onQuery: q => ran.push(q) });
  assert.ok(ran.length > 20); // every CREATE of the load is in the host's list
  wf.edit(US, SWAP);
  const core = hood(wf, { ran, makeWorker: fakeWorkers().make });
  const there = await core.ask('MATCH (n) RETURN count(n) AS nodes');
  assert.equal(there.rows[0].nodes, core.counts.nodes);
  const whey = await core.ask('MATCH (:Product {id: $p})-[:CONTAINS]->(i:Ingredient {id: $i}) RETURN i.id AS id', { p: US, i: SWAP.with });
  assert.equal(whey.n, 1);
  core.destroy();
});

test('writes the host ran before mounting reach the second copy when passed as ran', async () => {
  const wf = await load(), ran = [];
  wf.onQuery = q => ran.push(q);
  wf.edit(US, SWAP); // before the hood exists
  const core = hood(wf, { ran, makeWorker: fakeWorkers().make });
  const r = await core.ask('MATCH (:Product {id: $p})-[:CONTAINS]->(i:Ingredient {id: $i}) RETURN i.id AS id', { p: US, i: SWAP.with });
  assert.equal(r.n, 1);
  core.destroy();
});

test('Now: Show all is offered whenever an action ran more than one statement', () => {
  const one = { stmts: [{ text: 'RETURN 1' }], cut: 0 }, two = { stmts: [{ text: 'RETURN 1' }, { text: 'RETURN 2' }], cut: 0 };
  assert.equal(hasMore(one, 1), false);
  assert.equal(hasMore(one, 4), true, 'one statement longer than three lines');
  assert.equal(hasMore(two, 3), true, 'two one-line statements are three lines joined, and only one shows closed');
  assert.equal(hasMore({ stmts: [{ text: 'RETURN 1' }], cut: 3 }, 1), true);
  assert.match(read('docs/js/hood.js').toString(), /\$\('showAll'\)\.hidden = !hasMore\(e, lines\.length\);/);
});

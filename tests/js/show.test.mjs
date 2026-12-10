import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { CLUSTERS, clusterOf, stepOf, Growth, spot, pacer, placeClusters, ROOM, layers, labelsOf } from '../../docs/js/grow.js';
import { screenOf, keyTarget, spark } from '../../docs/js/show.js';
import { planView, modeOf, probe, runLive, edgePath, demoPace, DEMO } from '../../docs/js/build.js';
import { groupOf, Pulse, barHeight } from '../../docs/js/pulse.js';
import { strip, logText } from '../../docs/js/relatescreen.js';
import { PATHS, pathsAt, firstHop, layout, fill, captionBox, nameOf, radiusOf, SCENE, ROUTE, REACH, COLORS, OTHER, readScene, merge, keysOf, touched } from '../../docs/js/resultgraph.js';
import { ratio } from '../../docs/js/palette.js';
import { SECTION_BITS, NEAR, modelState, nearest } from '../../docs/js/modelscreen.js';
import { readSection } from '../../docs/js/refgraph.js';
const root = new URL('../../', import.meta.url), read = p => fs.readFileSync(new URL(p, root));
const load = (extra = {}) => Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm'), ...extra });
const sharedSeen = []; let _wf; // one engine for every read-only test (each load is about 190 MB and 2.5 s)
const shared = () => (_wf ??= load({ onQuery: q => sharedSeen.push(q.text) }).then(wf => { wf.onQuery = null; return wf; }));

// First in the file: after the loads below, Node's next timer waits tens of ms behind the engines being freed, and this test counts timers.
test('pacer: yields by the clock while visible, and never while hidden', async () => {
  const src = read('docs/js/grow.js').toString();
  assert.doesNotMatch(src.slice(src.indexOf('export function pacer'), src.indexOf('export function placeClusters')), /requestAnimationFrame/);
  const p = pacer(5, () => false); let yields = 0; const t0 = performance.now();
  while (performance.now() - t0 < 40) { const out = p({}); if (out) { yields += 1; await out; } }
  assert.ok(yields >= 2 && yields <= 12, String(yields));
  const h = pacer(1, () => true), t1 = performance.now(); let any = false; // a hidden tab: never yield, finish in one go
  while (performance.now() - t1 < 20) if (h({})) any = true;
  assert.equal(any, false);
});
test('load: onStep is awaited once per load statement, in order, and carries stats', async () => {
  const seen = [], steps = [];
  let inStep = false, overlap = false;
  const wf = await load({ onQuery: q => seen.push(q.text), onStep: async q => {
    if (inStep) overlap = true; inStep = true; steps.push(q);
    if (steps.length % 100 === 0) await new Promise(r => setTimeout(r, 0)); // a real wait on every 100th, not 7,704 timers
    inStep = false; } });
  assert.equal(steps.length, seen.length);
  assert.deepEqual(steps.map(q => q.text), seen);
  assert.equal(overlap, false); // each step finished before the next statement ran
  const made = steps.reduce((a, q) => [a[0] + q.stats.nodes_created, a[1] + q.stats.relationships_created], [0, 0]);
  const g = JSON.parse(read('docs/data/graph.json'));
  assert.deepEqual(made, [g.nodes.length, g.rels.length]);
  wf.onQuery = null; // the load is over: the count below is not one of its statements
  assert.equal(wf.query('MATCH (n) RETURN count(n) AS n')[0].n, g.nodes.length);
  assert.deepEqual(seen, (await shared(), sharedSeen)); // with onStep or without: the same statements, in the same order
});
test('hook: a refused statement reports stats null', async () => {
  const wf = await shared(); let got;
  wf.onQuery = q => { got = q; };
  try { assert.throws(() => wf.query('MATCH (n RETURN n')); assert.equal(got.stats, null); } finally { wf.onQuery = null; }
});
test('grow: every label in graph.json has exactly one cluster', () => {
  const g = JSON.parse(read('docs/data/graph.json'));
  for (const l of new Set(g.nodes.flatMap(([ls]) => ls))) assert.equal(CLUSTERS.filter(c => c.labels.includes(l)).length, 1, l);
  assert.throws(() => clusterOf('Nope'), /No cluster for label Nope/);
});
test('light theme: the demo is on white, text tokens reach 4.5:1 and each cluster has its own colour at 3:1', () => {
  const css = read('docs/css/show.css').toString(), tok = n => css.match(new RegExp(`--sc-${n}: (#[0-9a-f]{6})`))[1];
  assert.equal(tok('bg'), '#ffffff');
  for (const n of ['ink', 'dim', 'hot', 'ok']) assert.ok(ratio(tok(n), tok('bg')) >= 4.5, `${n} ${ratio(tok(n), tok('bg'))}`);
  assert.equal(new Set(CLUSTERS.map(c => c.color)).size, CLUSTERS.length);
  for (const c of CLUSTERS) { assert.match(c.color, /^#[0-9a-f]{6}$/); assert.ok(ratio(c.color, tok('bg')) >= 3, `${c.id} ${ratio(c.color, tok('bg'))}`); }
  const grow = read('docs/js/grow.js').toString(); // the canvas inks are the same tokens
  for (const n of ['ink', 'dim']) assert.ok(grow.includes(`'${tok(n)}'`), n);
});
test('edgePath: a plan edge starts at the dot and stops on the disc rim', () => {
  const nums = edgePath(10, 50, 310, 50, 100).match(/-?[\d.]+/g).map(Number);
  assert.deepEqual([nums[0], nums[1], nums.at(-2), nums.at(-1)], [10, 50, 210, 50]);
  const [x, y] = edgePath(0, 0, 300, 400, 50).match(/-?[\d.]+/g).map(Number).slice(-2);
  assert.ok(Math.abs(Math.hypot(300 - x, 400 - y) - 50) < 0.2);
  assert.doesNotMatch(edgePath(5, 5, 5, 5, 0), /NaN/);
});
test('grow: stepOf reads both load shapes', () => {
  assert.deepEqual(stepOf('UNWIND $r AS r CREATE (n:Concern:PageSlot) SET n = r'), { kind: 'node', labels: ['Concern', 'PageSlot'] });
  assert.deepEqual(stepOf('UNWIND $e AS e MATCH (a:Recall {id: e.a}), (b:Ingredient {id: e.b}) CREATE (a)-[r:LISTS]->(b) SET r = e.p'), { kind: 'rel', type: 'LISTS', from: 'Recall', to: 'Ingredient' });
  assert.deepEqual(stepOf('CREATE POINT INDEX embedding_loc IF NOT EXISTS FOR (e:Embedding) ON (e.loc)'), { kind: 'other' });
});
test('grow: the tally equals what Relate holds, and never NaN', async () => {
  const gr = new Growth();
  const wf = await load({ onStep: q => gr.add(q) });
  const g = JSON.parse(read('docs/data/graph.json'));
  assert.equal(gr.nodes, g.nodes.length); assert.equal(gr.rels, g.rels.length);
  assert.equal(CLUSTERS.reduce((a, c) => a + gr.count(c.id), 0), gr.nodes);
  assert.equal(gr.links().reduce((a, l) => a + l.n, 0), gr.rels);
  assert.equal(gr.count('ingredients'), wf.query('MATCH (n) WHERE n:Ingredient OR n:Allergen RETURN count(n) AS n')[0].n);
  gr.add({ text: 'MATCH (n RETURN n', stats: null, ms: 1 });
  assert.ok(Number.isFinite(gr.nodes) && Number.isFinite(gr.ms));
});
// The demo's load: the same statements in the plan's layer order, and a pace that only waits.
test('demo: the load in layer order holds the same graph, the plan\'s clusters first', async () => {
  const v = planView(JSON.parse(read('docs/data/live-run.json'))), first = v.needs.flatMap(n => n.sources).map(s => s.same).filter(Boolean);
  assert.deepEqual(first, ['ingredients', 'recalls']); // each tied to the cluster built from its own source; no line is drawn (cluster stays null)
  assert.ok(v.needs.flatMap(n => n.sources).every(s => s.cluster === null));
  const rank = layers(first), gr = new Growth(), seen = [], appeared = [];
  const wf = await load({ order: rank, onStep: q => { gr.add(q); const at = labelsOf(q.text); if (at) seen.push(rank(at)); for (const c of CLUSTERS) if (gr.count(c.id) && !appeared.includes(c.id)) appeared.push(c.id); } });
  const g = JSON.parse(read('docs/data/graph.json'));
  assert.deepEqual([gr.nodes, gr.rels], [g.nodes.length, g.rels.length]); // every node and relationship, each from a statement Relate ran
  assert.deepEqual(seen, [...seen].sort((a, b) => a - b)); // layer by layer, never back
  assert.deepEqual(appeared, ['ingredients', 'recalls', 'products', 'design', 'model', 'record']);
  const plain = await shared(), count = w => w.query('MATCH (n) RETURN count(n) AS n')[0].n, rels = w => w.query('MATCH ()-[r]->() RETURN count(r) AS n')[0].n;
  assert.deepEqual([count(wf), rels(wf)], [count(plain), rels(plain)]);
  assert.equal(seen.length + 2, gr.statements); // the same statements as the plain load: its two index statements have no layer
});
test('demo: the pace only waits, longer when a layer begins, and not at all in a hidden tab', async () => {
  const waits = [], rank = layers(['ingredients', 'recalls']), node = l => ({ text: `UNWIND $r AS r CREATE (n:${l}) SET n = r` });
  const pace = demoPace(() => 'plain', rank, { wait: ms => { waits.push(ms); return Promise.resolve(); }, hidden: () => false });
  for (const q of [node('Ingredient'), node('Allergen'), node('Recall'), node('Recall'), { text: 'MATCH (e:Embedding) SET e.loc = 1' }]) await pace(q);
  assert.deepEqual(waits, [32, 32, 300, 32, 32]);
  assert.equal(demoPace(() => 'plain', rank, { hidden: () => true })(node('Recall')), 'plain');
  assert.equal(DEMO, '1'); // this branch opens empty
  const html = read('docs/show.html').toString(), js = read('docs/js/build.js').toString();
  assert.match(html, /<div class="sh-stage" id="shStage"><canvas[^>]*><\/canvas><button class="pill red" id="shStart" type="button" hidden>Grow the graph<\/button><\/div>/);
  assert.match(js, /if \(!demo\) grow\(\);/); // no load before the press
  assert.match(js, /start\.addEventListener\('click', grow, \{ once: true \}\)/);
  assert.match(js, /clock\.t0 \? /); // the timer reads 0.0 until a load begins
});
test('grow: spot is deterministic and spreads', () => {
  assert.deepEqual(spot(0, 2), spot(0, 2));
  assert.ok(Math.hypot(...spot(400, 2)) > Math.hypot(...spot(4, 2)));
});
test('router: hash to screen, and the keys', () => {
  assert.equal(screenOf(''), 'build'); assert.equal(screenOf('#drag'), 'drag'); assert.equal(screenOf('#nope'), 'build');
  assert.equal(keyTarget('2', 'build'), 'hood'); assert.equal(keyTarget('3', 'build'), 'drag'); assert.equal(keyTarget(']', 'build'), 'hood');
  assert.equal(keyTarget('[', 'build'), null); assert.equal(keyTarget(']', 'model'), null); assert.equal(keyTarget('x', 'drag'), null);
});
test('build: the plan view is read from the recorded run', () => {
  const d = JSON.parse(read('docs/data/sample-run.json')), v = planView(d);
  assert.equal(v.chip, "Replay · domain agent plan, recorded 8 Dec 2026");
  assert.equal(v.needs.length, d.plan.needs.length);
  const kinds = v.needs.flatMap(n => n.sources.map(s => s.kind));
  assert.deepEqual([kinds.length, kinds.filter(k => k === 'imports').length, kinds.filter(k => k === 'reference').length, kinds.filter(k => k === 'not_found').length], [10, 3, 5, 2]);
  // The recorded plan imports a third source (off-data-exports) that maps to no graph Source, so receipt.sameAsPipeline is false:
  // no line may run from this plan to a cluster (a line reads as "the plan made this graph", NIGHT-SPEC 4 and 4.2).
  const linked = x => x.needs.flatMap(n => n.sources).filter(s => s.cluster).map(s => [s.id, s.cluster]).sort();
  assert.equal(v.links, false);
  assert.deepEqual(linked(v), []);
  const same = structuredClone(d); same.sources.find(s => s.source_id === 'off-data-exports').kind = 'reference'; // a plan whose imports are exactly the pipeline's
  const w = planView(same); assert.equal(w.links, true);
  assert.deepEqual(linked(w), [['off-ingredients-taxonomy', 'ingredients'], ['openfda-food-enforcement', 'recalls']]);
  assert.match(v.spend, /^Opus 5\.5, Sonnet 5\.5 · 2 calls · \$0\.15$/);
  assert.equal(v.note, d.brief.note);
  assert.equal(v.needs[0].name, 'Ingredient diet allergens');
  assert.deepEqual(v.needs[0].sources[1], { id: 'fda-food-allergies', kind: 'not_found', tag: 'Not found', cluster: null, same: null });
});
test('placeClusters: every disc is inside the box, at a phone size and a desktop size', () => {
  for (const [w, h] of [[343, 400], [1040, 820]]) for (const [, c] of placeClusters(w, h)) {
    assert.ok(c.x - c.r >= 0 && c.x + c.r <= w && c.y - c.r >= 0 && c.y + c.r <= h, JSON.stringify([w, h, c]));
  }
});
test('placeClusters: a 24 px margin, no two discs touch, and each disc has room for its nodes in graph.json', () => {
  const g = JSON.parse(read('docs/data/graph.json')), made = {};
  for (const [ls] of g.nodes) made[clusterOf(ls[0])] = (made[clusterOf(ls[0])] || 0) + 1;
  for (const c of CLUSTERS) assert.ok(made[c.id] <= ROOM[c.id], c.id);
  for (const [w, h] of [[343, 400], [343, 260], [1000, 620], [1040, 820]]) {
    const all = [...placeClusters(w, h).values()];
    assert.equal(all.length, CLUSTERS.length);
    for (const c of all) assert.ok(c.x - c.r >= 24 && c.x + c.r <= w - 24 && c.y - c.r >= 24 && c.y + c.r <= h - 24, JSON.stringify([w, h, c]));
    for (const a of all) for (const b of all) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r, JSON.stringify([w, h, a, b]));
  }
});

test('spark: a path for any list, never NaN', () => {
  for (const v of [[], [0, 0], [1], [3, 0, 9, 2], [NaN, 2]]) { const d = spark(v); assert.match(d, /^M/); assert.doesNotMatch(d, /NaN|Infinity/); }
  assert.equal(spark([]), 'M0 20.0H120'); assert.equal(spark([0, 0]), 'M0.0 20.0L120.0 20.0');
});

test('pulse: groups, the cap, the grow block, bar heights', () => {
  assert.equal(groupOf(null, true), 'grow'); assert.equal(groupOf('drag', false), 'drag'); assert.equal(groupOf('open canvas', false), 'drag');
  assert.equal(groupOf('swap pea for whey', false), 'swap'); assert.equal(groupOf('undo', false), 'swap'); assert.equal(groupOf(null, false), 'query');
  const p = new Pulse();
  for (let i = 0; i < 50; i++) p.add({ text: 'CREATE', ms: 2, rows: 0 }, true);
  for (let i = 0; i < 450; i++) p.add({ text: `Q${i}`, ms: i % 7, rows: 1, action: 'drag', params: { i } });
  assert.deepEqual([p.grow.statements, p.grow.ms, p.bars.length, p.total, p.bars.at(-1).text, p.last], [50, 100, 400, 500, 'Q449', 449 % 7]);
  for (const ms of [0, 0.4, 3, 5000]) { const h = barHeight(ms); assert.ok(h >= 2 && h <= 64 && Number.isFinite(h)); }
  assert.ok(barHeight(50) > barHeight(1)); assert.deepEqual(p.bars.at(-1).params, { i: 449 });
});
test('strip: four strings, grouped thousands', () => {
  const p = new Pulse(); p.add({ text: 'Q', ms: 3.21, rows: 1 });
  assert.deepEqual(strip({ nodes: 10395, rels: 23497 }, p), ['10,395', '23,497', '1', '3.2']);
});
test('logText: one line per statement', () => { assert.equal(logText('\nMATCH (n)\n  RETURN n '), 'MATCH (n) RETURN n'); });
test('the Relate graph: real statements, a small neighbourhood, a colour per label', async () => {
  const white = '#ffffff', cols = Object.values(COLORS);
  assert.ok(cols.length >= 6 && cols.length <= 8); assert.equal(new Set([...cols, OTHER]).size, cols.length + 1);
  for (const c of [...cols, OTHER]) assert.ok(ratio(c, white) >= 3, `${c} ${ratio(c, white)}`);
  const wf = await load(), P = 'daybreak-bar-us', seen = []; wf.onQuery = q => seen.push(q);
  const parts = readScene(wf, { p: P, v: 'allergy-parent' }), g = merge(parts);
  assert.deepEqual(seen.map(q => q.text), SCENE); // every part is one statement Relate ran, nothing else
  assert.ok(g.nodes.length > 40 && g.nodes.length <= 400, String(g.nodes.length));
  const ids = new Set(g.nodes.map(n => n.id)), labels = new Set(g.nodes.map(n => n.labels[0]));
  for (const r of g.rels) assert.ok(ids.has(r.start_node) && ids.has(r.end_node));
  for (const l of ['Product', 'Ingredient', 'Allergen', 'Fact', 'Claim', 'Source', 'Recall', 'Viewer']) { assert.ok(labels.has(l), l); assert.ok(COLORS[l], l); }
  const small = merge(parts, 20), kept = new Set(small.nodes.map(n => n.id)); // the cap holds, and no line is left hanging
  assert.equal(small.nodes.length, 20); for (const r of small.rels) assert.ok(kept.has(r.start_node) && kept.has(r.end_node));
  // a line lights what its statement returned (keysOf), or the nodes its parameters name (touched)
  assert.equal(keysOf(parts[0]).size, parts[0].nodes.length + parts[0].rels.length);
  const product = g.nodes.find(n => n.properties.id === P);
  assert.deepEqual([...touched(g, { p: P, ks: ['nope'], n: 3 })], [`n${product.id}`]); assert.equal(touched(g, null).size, 0);
  // the route: nothing before the swap; after it, whey up to the milk allergen, and the lines that read the fact
  const at = { p: P, ing: SWAP.with, a: 'en:milk' };
  assert.deepEqual(wf.graphOf(ROUTE, at).nodes, []);
  wf.edit(P, SWAP);
  const route = wf.graphOf(ROUTE, at), hit = wf.graphOf(REACH, at), after = merge(readScene(wf, { p: P, v: 'allergy-parent' }));
  assert.ok(route.nodes.some(n => n.properties.id === SWAP.with) && route.nodes.some(n => n.labels.includes('Allergen') && n.properties.id === 'en:milk'));
  assert.ok(route.rels.some(r => r.type === 'IS_A') && route.rels.some(r => r.type === 'CARRIES'));
  assert.ok(hit.nodes.some(n => n.labels.includes('Claim')));
  const drawn = keysOf(after); for (const k of [...keysOf(route), ...keysOf(hit)]) assert.ok(drawn.has(k), k); // every lit dot and line is on the canvas
});
test('live mode needs a local page, a key and a real (not dry) planner', () => {
  const ok = { ok: true, key: true, dry: false };
  assert.equal(modeOf(ok, 'localhost'), 'live'); assert.equal(modeOf(ok, '127.0.0.1'), 'live');
  assert.equal(modeOf(ok, 'whyform.pages.dev'), 'replay'); assert.equal(modeOf({ ...ok, dry: true }, 'whyform.pages.dev'), 'replay');
  assert.equal(modeOf({ ...ok, dry: true }, 'localhost'), 'dry'); assert.equal(modeOf({ ok: true, key: false, dry: true }, 'localhost'), 'dry');
  for (const h of [null, undefined, {}, { ...ok, key: false }, { ...ok, ok: false }, { ok: 'true', key: 'true', dry: false }]) assert.equal(modeOf(h, 'localhost'), 'replay');
});
test('no call to a local address from the public site, or without ?live=1', async () => {
  let asked = 0; const f = async () => { asked += 1; return { ok: true, json: async () => ({}) }; };
  assert.equal(await probe(f, 'whyform.pages.dev', '?live=1'), null); assert.equal(await probe(f, 'localhost', ''), null); assert.equal(asked, 0);
  await probe(f, 'localhost', '?live=1'); assert.equal(asked, 1);
  assert.equal(await probe(async () => { throw new Error('refused'); }, 'localhost', '?live=1'), null);
});
test('runLive: ticks, then the run; every failure is an error line, never a throw', async () => {
  const d = JSON.parse(read('docs/data/sample-run.json')), wait = async () => {};
  const server = replies => async (url, o) => ({ ok: true, status: 200, json: async () => replies.shift() });
  const ticks = [];
  const good = await runLive({}, { wait, onTick: t => ticks.push(t), fetchFn: server([{ id: 'live-20261210-010203' }, { status: 'planning', calls: 1, fetches: 4 }, { status: 'done', calls: 2, fetches: 10, run: d }]) });
  assert.equal(good.run.plan.needs.length, 6); assert.deepEqual(ticks[0], { calls: 1, fetches: 4 });
  assert.match((await runLive({}, { wait, fetchFn: server([{ id: 'live-20261210-010203' }, { status: 'failed', error: 'refused: the total cap is 60' }]) })).error, /total cap is 60/);
  assert.equal(typeof (await runLive({}, { wait, fetchFn: async () => { throw new Error('down'); } })).error, 'string');
  assert.equal((await runLive({}, { wait, fetchFn: async () => { throw new TypeError('Failed to fetch'); } })).error, 'The planner on this machine did not answer.');
  assert.equal(typeof (await runLive({}, { wait, fetchFn: async () => ({ ok: false, status: 409, json: async () => ({ error: 'A run is in progress.' }) }) })).error, 'string');
});
test('a live plan whose receipt could not be read still draws, with no line to a cluster', () => {
  const d = JSON.parse(read('docs/data/sample-run.json')); delete d.sources; delete d.pipeline_sources; delete d.recorded_at;
  const v = planView(d); assert.equal(v.links, false); assert.equal(v.needs.length, 6);
  assert.ok(v.needs.flatMap(n => n.sources).every(s => s.cluster === null && s.kind));
});

const SWAP = { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' };
test('graphOf: the result graph Relate itself extracts, reported to the hook once', async () => {
  const wf = await shared(), seen = []; wf.onQuery = q => seen.push(q);
  let g; try { g = pathsAt(wf, 'daybreak-bar-us', 8); } finally { wf.onQuery = null; }
  assert.equal(seen.length, 1); assert.ok(g.nodes.length > 0 && g.rels.length > 0);
  assert.equal(seen[0].text, PATHS.replace('{hops}', 8)); assert.equal(seen[0].rows, g.rows); assert.equal(seen[0].ms, g.ms);
  assert.match(g.text, /daybreak-bar-us/);
  const ids = new Set(g.nodes.map(n => n.id));
  for (const r of g.rels) assert.ok(ids.has(r.start_node) && ids.has(r.end_node));
  assert.ok(g.nodes.some(n => n.labels.includes('Product')) && g.nodes.some(n => n.labels.includes('Allergen')));
  assert.throws(() => wf.graphOf('MATCH (n RETURN n'), /syntax error/);
  assert.deepEqual(wf.graphOf('RETURN 1 AS one').nodes, []);
  assert.deepEqual(pathsAt(wf, 'daybreak-bar-us', 99).nodes.length, g.nodes.length); // clamped to 8, not refused
});
test('the walk, drawn: milk appears only after the swap, and at more than one hop', async () => {
  const wf = await load(), P = 'daybreak-bar-us';
  assert.equal(firstHop(wf, P, 'en:milk'), null);
  wf.edit(P, SWAP);
  const h = firstHop(wf, P, 'en:milk');
  assert.ok(h >= 1, String(h)); // the screen prints h, read from Relate, never a fixed number
  assert.ok(!pathsAt(wf, P, h - 1).nodes.some(n => n.properties.id === 'en:milk'));
  // the demo's own step: one hop more grows the drawing, and every dot already drawn stays where it was
  const a = layout(pathsAt(wf, P, h - 1), 560, 420), b = layout(pathsAt(wf, P, h), 560, 420, a);
  assert.ok(b.size > a.size, `${a.size} -> ${b.size}`);
  for (const [id, xy] of a) assert.deepEqual(b.get(id), xy);
  // and the grown picture reads as the path Relate returned, at any box: no line passes within a dot's radius (9) of a
  // third dot, and no two lines cross
  const g = pathsAt(wf, P, h), near = (p, s, e) => {
    const dx = e[0] - s[0], dy = e[1] - s[1], t = Math.max(0, Math.min(1, ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p[0] - s[0] - t * dx, p[1] - s[1] - t * dy);
  };
  const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  const sizes = [[560, 420], [343, 260], [520, 600], [540, 520], [544, 520], [480, 300], [488, 520], [504, 610], [800, 200]];
  for (let w = 360; w <= 1100; w += 74) for (let ht = 220; ht <= 820; ht += 60) sizes.push([w, ht]);
  for (const [w, ht] of sizes) {
    const pos = layout(g, w, ht, layout(pathsAt(wf, P, h - 1), w, ht)), ends = r => [pos.get(r.start_node), pos.get(r.end_node)];
    for (const r of g.rels) for (const n of g.nodes) {
      if (n.id === r.start_node || n.id === r.end_node) continue;
      const d = near(pos.get(n.id), ...ends(r));
      assert.ok(d > 9, `${w}x${ht}: ${r.type} line ${d.toFixed(1)} px from ${n.properties.id}`);
    }
    for (const r of g.rels) for (const q of g.rels) {
      if ([r.start_node, r.end_node].some(id => id === q.start_node || id === q.end_node)) continue;
      const [a, b] = ends(r), [c, d] = ends(q);
      assert.ok(!(side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0), `${w}x${ht}: ${r.type} crosses ${q.type}`);
    }
  }
});
// The Relate screen's own reveal: the scene as drawn (first layout, stretched), then the swap grows it. A name that sits
// on another dot reads as that dot's name, so no grown node's name may meet a dot or another shown name, or be cut off.
test('the swap, drawn on the Relate screen: the grown names stay clear of other dots and names', async () => {
  const wf = await load(), P = 'daybreak-bar-us', V = 'allergy-parent', before = merge(readScene(wf, { p: P, v: V }));
  wf.edit(P, SWAP);
  const route = wf.graphOf(ROUTE, { p: P, ing: SWAP.with, a: 'en:milk' });
  const after = merge([...readScene(wf, { p: P, v: V }), route, wf.graphOf(REACH, { p: P, a: 'en:milk' })]);
  const shown = after.nodes.filter(n => n.labels[0] === 'Allergen' || n.properties.id === P || route.nodes.some(r => r.id === n.id));
  const hits = (w, ht) => {
    const a = fill(layout(before, w, ht), w, ht), pos = layout(after, w, ht, new Map(after.nodes.filter(n => a.has(n.id)).map(n => [n.id, a.get(n.id)])), [P]);
    const box = n => captionBox(n, pos.get(n.id), w), out = [];
    for (const c of shown) if (!a.has(c.id)) { const b = box(c); if (b[0] < 0 || b[2] > w || b[1] < 0 || b[3] > ht) out.push(`${nameOf(c)} cut off`); }
    for (const c of shown) for (const n of after.nodes) {
      if (n === c || (a.has(c.id) && a.has(n.id))) continue; // two kept nodes: the first layout's, not the growth's
      const [x, y] = pos.get(n.id), b = box(c), r = radiusOf(n);
      if (x + r > b[0] && x - r < b[2] && y + r > b[1] && y - r < b[3]) out.push(`${nameOf(c)} on ${nameOf(n)}`);
      if (shown.includes(n)) { const e = box(n); if (b[0] < e[2] && e[0] < b[2] && b[1] < e[3] && e[1] < b[3]) out.push(`${nameOf(c)} x ${nameOf(n)}`); }
    }
    return out;
  };
  // the stage at 1440x900, at a projector's 1152x720, and on a phone (the key sits under the drawing there)
  for (const [w, ht] of [[966, 760], [767, 570], [349, 340], [343, 260]]) assert.deepEqual(hits(w, ht), [], `${w}x${ht}`);
  const sizes = [];
  for (let w = 360; w <= 1100; w += 74) for (let ht = 220; ht <= 820; ht += 60) sizes.push([w, ht]);
  const bad = sizes.filter(([w, ht]) => hits(w, ht).length);
  assert.ok(bad.length <= 3, `${bad.length} of ${sizes.length} boxes: ${bad.map(s => s.join('x')).join(', ')}`); // 3 tiny or odd boxes today; a ratchet
});
test('layout: deterministic, inside the box, safe on 0 and 1 node', async () => {
  const wf = await shared(), g = pathsAt(wf, 'daybreak-bar-us', 8);
  const a = layout(g, 500, 400), b = layout(g, 500, 400);
  assert.deepEqual([...a], [...b]);
  for (const [, [x, y]] of a) assert.ok(x >= 0 && x <= 500 && y >= 0 && y <= 400 && Number.isFinite(x + y));
  assert.equal(layout({ nodes: [], rels: [] }, 500, 400).size, 0);
  assert.deepEqual(layout({ nodes: [{ id: 7, labels: ['Product'], properties: {} }], rels: [] }, 500, 400).get(7), [250, 200]);
  // a graph that grows: every node already placed keeps its exact place, and all of it stays inside the box
  assert.deepEqual([...layout(g, 500, 400, a)], [...a]); // no new node: nothing moves
  const more = { nodes: [...g.nodes, { id: -1, labels: ['Allergen'], properties: { id: 'en:x' } }], rels: [...g.rels, { id: -1, type: 'CARRIES', start_node: g.nodes[0].id, end_node: -1, properties: {} }] };
  const c = layout(more, 500, 400, a);
  for (const [id, xy] of a) assert.deepEqual(c.get(id), xy);
  for (const [, [x, y]] of c) assert.ok(x >= 27.9 && x <= 472.1 && y >= 27.9 && y <= 372.1, `${x},${y}`);
  assert.deepEqual([...layout(more, 500, 400, a)], [...c]);
});

test('model screen: switches in, two numbers, 25 guesses out; a real section lands on its own dot', async () => {
  const wf = await shared(), { models } = JSON.parse(read('docs/data/latent.json')), m = models.us;
  const sid = Object.keys(m.coords)[0], on = new Set(wf.query(SECTION_BITS, { s: sid }).map(r => r.t));
  const st = modelState(m, on);
  assert.ok(Math.abs(st.xy[0] - m.coords[sid][0]) < 2e-4 && Math.abs(st.xy[1] - m.coords[sid][1]) < 2e-4);
  assert.equal(st.guesses.length, 25);
  for (const g of st.guesses) assert.ok(g.p >= 0 && g.p <= 1 && g.on === on.has(g.id));
  const near = nearest(wf, m, st.xy);
  assert.equal(near.ids.length, 3); assert.ok(near.ids.every(id => id in m.coords));
  assert.ok(near.ms >= 0 && near.ids.some(id => Math.hypot(m.coords[id][0] - st.xy[0], m.coords[id][1] - st.xy[1]) < 2e-4)); // the nearest is the section's own point
});

test('model screen: one statement gives the nearest real sections and their parts, as the graph holds them', async () => {
  const wf = await shared(), { models } = JSON.parse(read('docs/data/latent.json')), m = models.us, seen = [];
  for (const k of ['Embedding', 'point.distance', 'EMBEDS', 'HAS_ELEMENT', 'SHOWS']) assert.ok(NEAR.includes(k), k);
  const by = (a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1, sorted = s => ({ id: s.id, bbox: s.bbox ?? null, layout: s.layout ?? null, components: [...s.components].sort(by), images: [...s.images].sort(by) });
  for (const xy of [m.coords['allbirds:3'], [0, 0], [-0.9, 1.2]]) {
    wf.onQuery = q => seen.push(q);
    const near = nearest(wf, m, xy);
    wf.onQuery = null;
    assert.equal(seen.length, 1); assert.equal(seen.pop().text, NEAR); // the whole path is one statement
    assert.equal(near.sections.length, 3); assert.deepEqual(near.sections.map(s => s.id), near.ids);
    const d = near.ids.map(id => Math.hypot(m.coords[id][0] - xy[0], m.coords[id][1] - xy[1]));
    assert.ok(d[0] <= d[1] + 1e-9 && d[1] <= d[2] + 1e-9); // nearest first
    const rest = Object.keys(m.coords).filter(id => !near.ids.includes(id)).map(id => Math.hypot(m.coords[id][0] - xy[0], m.coords[id][1] - xy[1]));
    assert.ok(Math.min(...rest) >= d[2] - 1e-9); // no other section is nearer
    for (const s of near.sections) assert.deepEqual(sorted(s), sorted(readSection(wf, s.id).section ?? { id: s.id, components: [], images: [] })); // the same breakdown the Relate screen reads
  }
  assert.ok(nearest(wf, m, m.coords['allbirds:3']).ids.includes('allbirds:3')); // a pinned screenshot's section answers at its own point
});

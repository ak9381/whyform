// The Check step's Relate pane (docs/js/approvepane.js): the served slices are the hosted import's files, an approve
// loads what the hosted gate would load, loading one source at a time ends in the store the hosted check passes, and
// the pane's few words. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DROP, NOTHING, grewText, kept, wanted } from '../../docs/js/approvepane.js';
import { DROP as HOSTED_DROP, gate, hostedChecks } from '../../app-worker/src/load.js';
import { Whyform } from '../../docs/js/engine.js';
import { replayLoad } from '../../docs/js/receipt.js';

const root = new URL('../../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const NAMES = ['base', 'off', 'products', 'fda'];
const manifest = JSON.parse(read('docs/data/slices/manifest.json'));
const PLAN = JSON.parse(read('tests/fixtures/food-001/plan.json'));
const SOURCES = PLAN.needs.flatMap(n => n.sources);
const lines = said => SOURCES.flatMap(s => [{ item: s.source_id, kind: 'source', decision: said(s.source_id) ?? 'ask', plan_sha: 'p' },
  ...(s.mapping ? [{ item: `${s.source_id}.mapping`, kind: 'mapping', decision: said(s.source_id) ?? 'ask', plan_sha: 'p' }] : [])]);

test('the slices app.html serves are the hosted import\'s files, byte for byte', () => {
  for (const n of [...NAMES.map(x => `${x}.json`), 'manifest.json']) assert.equal(read(`docs/data/slices/${n}`), read(`app-worker/slices/${n}`), n);
  assert.deepEqual([...DROP].sort(), [...HOSTED_DROP].sort());
});

test('wanted: an approve loads what the hosted gate loads; a reference page, a set-aside and a not-found load nothing', () => {
  const OFF = 'off-ingredients-taxonomy', FDA = 'openfda-food-enforcement', PRODUCTS = 'off-data-exports';
  const cases = [() => 'approve', id => (id === FDA ? 'reject' : 'approve'), id => (id === OFF ? 'reject' : 'approve'),
    id => (id === FDA ? 'approve' : undefined), id => (id === OFF ? 'approve' : undefined), () => 'reject', () => undefined];
  for (const said of cases) {
    const g = gate(manifest, PLAN, lines(said), 'p'), w = wanted(manifest, PLAN, said);
    assert.deepEqual(w.load.map(x => `${x.source_id} ${x.slice}`).sort(), g.load.map(x => `${x.source_id} ${x.slice}`).sort());
    assert.deepEqual([...w.wait].sort(), g.refused.map(x => x.source_id).sort()); // approved, but the taxonomy it points at is not
  }
  assert.deepEqual(wanted(manifest, PLAN, () => 'approve').load.map(x => x.slice), ['off', 'fda', 'products']); // the taxonomy first
  assert.deepEqual(wanted(manifest, PLAN, id => (id === PRODUCTS ? 'approve' : 'reject')), { load: [], wait: [PRODUCTS] });
  // only the three sources with an import tool ever load: every other approve adds nothing
  const loads = new Set(wanted(manifest, PLAN, () => 'approve').load.map(x => x.source_id));
  assert.equal(loads.size, 3);
  assert.ok(SOURCES.filter(s => (s.mapping?.tool ?? 'none') === 'none').every(s => !loads.has(s.source_id)));
  // a source at another URL is not the locked snapshot
  const moved = structuredClone(PLAN);
  moved.needs.flatMap(n => n.sources).find(s => s.source_id === OFF).url = 'https://example.com/ingredients.txt';
  assert.deepEqual(wanted(manifest, moved, () => 'approve').load, []);
});

test('one source per approve: the store grows by what Relate created and ends as the hosted load, 4 checks of 4', async () => {
  const wf = await Whyform.load({ graphJson: { nodes: [], rels: [] }, wasmBytes: readFileSync(new URL('docs/vendor/relate/relate_bg.wasm', root)) });
  const size = () => [wf.query('MATCH (n) RETURN count(n) AS n')[0].n, wf.query('MATCH ()-[r]->() RETURN count(r) AS n')[0].n];
  assert.deepEqual(size(), [0, 0]); // empty until an approve
  const add = async n => {
    let nodes = 0, rels = 0;
    await wf.add(kept(JSON.parse(read(`docs/data/slices/${n}.json`))), { onStep: q => { nodes += q.stats.nodes_created; rels += q.stats.relationships_created; } });
    return [nodes, rels];
  };
  const sum = o => Object.values(o).reduce((a, b) => a + b, 0), all = n => [sum(manifest.slices[n].nodes), sum(manifest.slices[n].rels)];
  const base = await add('base');
  assert.deepEqual(base, [86, 108]); // what the hosted load keeps of base: no design rows
  assert.deepEqual(await add('off'), all('off'));
  assert.deepEqual(size(), [base[0] + all('off')[0], base[1] + all('off')[1]]);
  assert.equal(grewText(base[0] + all('off')[0], base[1] + all('off')[1]), '+5,996 nodes · +6,538 relationships');
  assert.deepEqual(await add('fda'), all('fda'));
  assert.deepEqual(hostedChecks(wf, manifest, ['base', 'off', 'fda']).map(c => c.ok), [true, true, true, true]);
  assert.deepEqual(await add('products'), all('products'));
  assert.deepEqual(hostedChecks(wf, manifest, NAMES).map(c => c.ok), [true, true, true, true]);
  wf.db.free();
});

test('the pane in app.html: empty at first, a stable id, at most 12 words, no model name', () => {
  const html = read('docs/app.html'), pane = /<aside class="grow" id="growPane"[^]*?<\/aside>/.exec(html)[0];
  assert.match(pane, /id="growPane" hidden [^>]*data-state="empty" data-seq="0" data-grew="0" data-nodes="0" data-rels="0"/);
  assert.match(pane, /<b id="growNodes">0<\/b> nodes · <b id="growRels">0<\/b> relationships/);
  const words = `${pane.replace(/<[^>]+>/g, ' ')} ${NOTHING}`.match(/[A-Za-z]+/g);
  assert.ok(words.length <= 12, words.join(' '));
  assert.doesNotMatch(pane, /Claude/);
  assert.ok(html.indexOf('vendor/force-graph/force-graph.min.js') < html.indexOf('js/app.js')); // the canvas library is there before the page script
  assert.doesNotMatch(read('docs/js/approvepane.js'), /Claude/);
});

test('replay words: a slice Relate holds in this tab is said to be loaded here; without it the old words stand', () => {
  const d = JSON.parse(read('docs/data/sample-run.json')), said = () => 'approve';
  const before = replayLoad(d, said), after = replayLoad(d, said, ['off', 'fda', 'products']), part = replayLoad(d, said, ['off']);
  assert.equal(before.l2, 'Nothing loads in a replay.');
  assert.ok(before.rows.every(r => /^Would load the committed slice/.test(r.text)));
  assert.deepEqual([after.l2, after.line], ['Loaded in this tab only.', 'Replay. These loaded into Relate in this tab. Nothing was sent.']);
  assert.ok(after.rows.every(r => /^Loaded in this tab from the committed slice, sha256 [0-9a-f]{12}\.$/.test(r.text)));
  assert.equal(part.l2, 'Nothing loads in a replay.'); // not every approved slice is in the tab: nothing is claimed for the rest
  assert.deepEqual(part.rows.map(r => r.text.split(' ')[0]), ['Loaded', 'Would', 'Would']);
});

// Task 70: a set-aside prints its graph consequence (spec 8.4), counted on the loaded graph, for all three kinds of source.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { setAside, graphSource, ASIDE_SOURCES, ASIDE_LINES, ASIDE_ACTION, ASIDE_NOTHING, ASIDE_PREVIEW } from '../../docs/js/sources.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const US = 'daybreak-bar-us';
const plan = JSON.parse(read('tests/fixtures/food-001/plan.json'));
const src = id => plan.needs.flatMap(n => n.sources).find(s => s.source_id === id);

test('set aside: the count is the lines that reach the source; the recall source says 0 with its records; a reference page runs nothing', async () => {
  const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
  const seen = [];
  wf.onQuery = q => seen.push(q);

  // the plan-to-graph mapping is the table the build wrote (docs/data/sample-run.json), recomputed from the graph's own urls
  const rows = wf.query(ASIDE_SOURCES), table = JSON.parse(read('docs/data/sample-run.json')).sources;
  for (const t of table) assert.equal(graphSource(rows, src(t.source_id))?.id ?? null, t.graph_source, t.source_id);
  seen.length = 0;

  // ingredients: n is computed here by walking each line to its sources, not by the statement under test
  const lines = wf.query('MATCH (c:Claim {product: $p}) RETURN c.key AS k', { p: US }).map(r => r.k);
  const cited = lines.filter(k => wf.query('MATCH (c:Claim {product: $p, key: $k})-[:USES]->(:Fact)-[:FROM_SOURCE]->(s:Source {id: "off"}) RETURN s.id AS s LIMIT 1', { p: US, k }).length);
  seen.length = 0;
  const off = setAside(wf, US, src('off-ingredients-taxonomy'));
  assert.ok(cited.length > 0 && cited.length < lines.length);
  assert.deepEqual([off.n, off.total], [cited.length, lines.length]);
  assert.deepEqual(off.lines, [`Set aside Open Food Facts ingredients taxonomy: ${cited.length} of ${lines.length} lines on this bar lose their source.`, ASIDE_PREVIEW]);
  assert.equal(ASIDE_PREVIEW, 'Preview. Nothing was removed.');
  assert.ok(seen.length >= 2 && seen.every(q => q.action === ASIDE_ACTION) && seen.some(q => q.text === ASIDE_LINES));
  assert.equal(ASIDE_ACTION, 'set aside a source');

  // recalls: a data source no line cites
  const held = wf.query('MATCH (r:Recall)-[:CITED_IN]->(:Source {id: "fda"}) RETURN count(r) AS n')[0].n;
  seen.length = 0;
  const fda = setAside(wf, US, src('openfda-food-enforcement'));
  assert.equal(fda.n, 0);
  assert.ok(held > 0);
  assert.deepEqual(fda.lines, [`No line on this bar cites this source. It holds ${held} recall records.`, ASIDE_PREVIEW]);
  assert.ok(seen.some(q => q.text === ASIDE_LINES), 'the count still runs');

  // a reference page and a page that was not fetched: no query, none claimed
  seen.length = 0;
  const ref = setAside(wf, US, src('schema-offer'));
  assert.deepEqual([ref.lines, ref.statement], [[ASIDE_NOTHING], null]);
  assert.equal(ASIDE_NOTHING, 'This page loads nothing. No line changes.');
  assert.equal(setAside(wf, US, src('fda-food-allergies')).statement, null);
  assert.equal(seen.length, 0, 'the hook sees no query');

  // a data source the loaded graph does not hold: said plainly, no count printed
  const gone = setAside(wf, US, src('off-data-exports'));
  assert.equal(gone.statement, null);
  assert.doesNotMatch(gone.lines.join(' '), /\d/);

  // nothing was removed
  assert.equal(wf.query('MATCH (c:Claim {product: $p}) RETURN count(c) AS n', { p: US })[0].n, lines.length);
});

test('the preview honesty label is never hidden, at any width or on any step', () => {
  const html = read('docs/studio.html').toString();
  assert.match(html, /<p class="preview-label" id="previewLabel">Sample numbers, fictional brand<\/p>/);
  for (const f of ['docs/css/studio.css', 'docs/css/smart.css', 'docs/css/hood.css', 'docs/css/whyform.css']) {
    const rules = read(f).toString().match(/[^{}]*\{[^{}]*\}/g) || [];
    for (const r of rules.filter(x => /preview-label|previewLabel/.test(x.split('{')[0]))) assert.doesNotMatch(r, /display:\s*none|visibility:\s*hidden|opacity:\s*0(?![.\d])|font-size:\s*0/, `${f}: ${r.trim()}`);
  }
  assert.doesNotMatch(read('docs/js/studio.js').toString(), /previewLabel'\)\.(hidden|style)/);
  // the map is measured again when the window changes shape
  assert.match(read('docs/js/studio.js').toString(), /addEventListener\('resize', \(\) => \{\s*clearTimeout\(resizeT\);/);
});

test('Design never shows an empty preview: the plain page stands in while the model view is up', () => {
  const js = read('docs/js/studio.js').toString();
  assert.match(js, /const canvasUp = view === 'design' && !\$\('#mapHost'\)\.hidden;/);
  assert.match(js, /\$\('#viewPage'\)\.hidden = s !== 'page' \|\| canvasUp;/);
  assert.match(js, /classList\.toggle\('model-on', on\);\n  setSurf\(state\.surf\);/);
});

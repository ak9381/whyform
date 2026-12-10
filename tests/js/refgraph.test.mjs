import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { guard } from '../../docs/js/cyguard.js';
import { ratio } from '../../docs/js/palette.js';
import { wireframe } from '../../docs/js/wireframe.js';
import * as R from '../../docs/js/refgraph.js';
const { REF_COLORS, PICKS, PICK_ELEMENTS, PICK_IMAGES, PICK_PATTERNS, BROKEN_DOWN, FIELD, OPEN, sectionOf, readPicks, readSection, pickedChip, pickedTitle, want } = R;
const root = new URL('../../', import.meta.url), read = p => fs.readFileSync(new URL(p, root));

const node = (id, label, properties) => ({ id, labels: [label], properties });
const rel = (id, type, start_node, end_node, properties = {}) => ({ id, type, start_node, end_node, properties });
const graph = (nodes = [], rels = []) => ({ nodes, rels, text: '', rows: rels.length, ms: 0 });
const S1 = node(1, 'Section', { id: 'a:1', bbox: [0, 0, 1440, 720], layout: 'prov-layout-two-col-split' });
const S2 = node(2, 'Section', { id: 'a:2', bbox: [0, 720, 1440, 400], layout: 'prov-layout-single-column' });
const RUN = node(9, 'Run', { id: 'food-refs-001', proposed_by: 'claude', scripted: false, fixture: '', planned_model: 'claude-sonnet-5-5', started_at: '2026-12-10T06:13:22Z' });
const C = [node(20, 'Component', { id: 'button' }), node(21, 'Component', { id: 'stat-tile' }), node(22, 'ImageRole', { id: 'hero' }), node(23, 'Pattern', { id: 'hero' }), node(24, 'Pattern', { id: 'faq' })];

test('REF_COLORS: six distinct colours, each 3:1 or better on white', () => {
  const cols = Object.values(REF_COLORS);
  assert.deepEqual(Object.keys(REF_COLORS), ['Run', 'Section', 'Component', 'ImageRole', 'Pattern', 'Technique']);
  assert.equal(new Set(cols).size, 6);
  for (const c of cols) assert.ok(ratio(c, '#ffffff') >= 3, `${c} ${ratio(c, '#ffffff')}`);
});

test('every statement passes the read-only guard', () => {
  assert.equal(OPEN.length, 5);
  for (const q of [PICKS, PICK_ELEMENTS, PICK_IMAGES, PICK_PATTERNS, BROKEN_DOWN, FIELD, ...OPEN]) assert.doesNotThrow(() => guard(q), q);
});

test('sectionOf: the wireframe input, count and variant from the relationship', () => {
  const g = [graph([S1, S2, C[0], C[1]], [rel(1, 'HAS_ELEMENT', 1, 20, { count: 2 }), rel(2, 'HAS_ELEMENT', 1, 21, { count: 3, variant: 'strip' }), rel(3, 'HAS_ELEMENT', 2, 20, { count: 5 })]),
    graph([S1, C[2]], [rel(4, 'SHOWS', 1, 22, {})])];
  const s = sectionOf(S1, g);
  assert.deepEqual(s, { id: 'a:1', bbox: [0, 0, 1440, 720], layout: 'prov-layout-two-col-split',
    components: [{ type: 'button', count: 2 }, { type: 'stat-tile', count: 3, variant: 'strip' }], images: [{ role: 'hero', count: 1 }] });
  assert.match(wireframe(s), /<\/svg>$/);
  assert.deepEqual(sectionOf(S2, []), { id: 'a:2', bbox: [0, 720, 1440, 400], layout: 'prov-layout-single-column', components: [], images: [] });
});

test('readPicks: four graphs then the count, sorted by pos, a pattern on every pick, and no picks is fine', () => {
  const seen = [], answers = {
    [PICKS]: graph([RUN, S1, S2], [rel(50, 'PICKED', 9, 1, { pos: 1, why: 'second' }), rel(51, 'PICKED', 9, 2, { pos: 0, why: 'first' })]),
    [PICK_ELEMENTS]: graph([S1, C[0]], [rel(1, 'HAS_ELEMENT', 1, 20, { count: 2 })]),
    [PICK_IMAGES]: graph(),
    [PICK_PATTERNS]: graph([S1, S2, C[3], C[4]], [rel(60, 'IS', 1, 23), rel(61, 'IS', 2, 24)]),
  };
  const wf = { graphOf: q => (seen.push(q), answers[q]), query: q => (seen.push(q), [{ n: 1776 }]) };
  const out = readPicks(wf);
  assert.deepEqual(seen, [PICKS, PICK_ELEMENTS, PICK_IMAGES, PICK_PATTERNS, BROKEN_DOWN]);
  assert.equal(out.run, RUN); assert.equal(out.n, 1776); assert.equal(out.graphs.length, 4);
  assert.deepEqual(out.picks.map(p => [p.id, p.key, p.relKey, p.why, p.pos, p.pattern]), [['a:2', 'n2', 'r51', 'first', 0, 'faq'], ['a:1', 'n1', 'r50', 'second', 1, 'hero']]);
  assert.deepEqual(out.picks[1].section.components, [{ type: 'button', count: 2 }]);
  const none = readPicks({ graphOf: () => graph(), query: () => [{ n: 1776 }] });
  assert.deepEqual([none.run, none.picks, none.n, none.graphs.length], [null, [], 1776, 4]);
});

test('pickedChip, pickedTitle: only a real Claude run says Claude', () => {
  assert.equal(pickedChip(RUN), 'Picked by the domain agent, 10 Dec 2026'); assert.equal(pickedTitle(RUN), 'food-refs-001 · claude-sonnet-5-5');
  assert.equal(pickedChip(RUN.properties), 'Picked by the domain agent, 10 Dec 2026');
  assert.equal(pickedChip({ properties: { ...RUN.properties, started_at: '2026-12-10T23:59:59-05:00' } }), 'Picked by the domain agent, 11 Dec 2026'); // UTC date
  for (const bad of [{ scripted: true }, { fixture: 'food-001' }, { proposed_by: 'builder' }, { proposed_by: undefined }]) {
    const run = { properties: { ...RUN.properties, ...bad } };
    assert.equal(pickedChip(run), '', JSON.stringify(bad)); assert.equal(pickedTitle(run), '');
  }
  for (const no of [null, undefined, {}]) { assert.equal(pickedChip(no), ''); assert.equal(pickedTitle(no), ''); }
  assert.deepEqual(want, { section: null });
  const said = fs.readdirSync(new URL('docs/js/', root)).filter(f => read(`docs/js/${f}`).includes('Picked by the domain agent'));
  assert.deepEqual(said, ['refgraph.js']); // the words live in one place
});

test('the real graph: 12 picks of 1,776, each with a pattern and a reason, and a section opens into five parts', async () => {
  const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
  const seen = []; wf.onQuery = q => seen.push(q.text);
  const { run, picks, n, graphs } = readPicks(wf);
  assert.deepEqual(seen, [PICKS, PICK_ELEMENTS, PICK_IMAGES, PICK_PATTERNS, BROKEN_DOWN]); // each one reaches the log
  assert.equal(picks.length, 12); assert.equal(n, 1776); assert.equal(graphs.length, 4);
  assert.equal(run.properties.id, 'food-refs-001'); assert.equal(pickedChip(run), 'Picked by the domain agent, 10 Dec 2026');
  assert.deepEqual(picks.map(p => p.pos), [...picks.map(p => p.pos)].sort((a, b) => a - b));
  for (const p of picks) { assert.ok(p.pattern && p.why, p.id); assert.match(wireframe(p.section), /<\/svg>$/); }
  seen.length = 0;
  const open = readSection(wf, picks[0].id);
  assert.deepEqual(seen, OPEN); assert.equal(open.parts.length, 5);
  assert.equal(open.section.id, picks[0].id); assert.equal(open.pattern, picks[0].pattern);
  assert.deepEqual(open.section, picks[0].section); // the same section, read two ways
  assert.equal(open.elements.length, open.section.components.length + open.section.images.length);
  const nope = readSection(wf, 'nope');
  assert.deepEqual({ ...nope, parts: nope.parts.map(g => [g.nodes, g.rels]) },
    { section: null, parts: Array(5).fill([[], []]), pattern: null, techniques: [], uses: [], elements: [] });
});

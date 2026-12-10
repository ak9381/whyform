import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { guard } from '../../docs/js/cyguard.js';
import { readPicks, readSection } from '../../docs/js/refgraph.js';
import { ALL_NODES, ALL_RELS, ONE, EMB_OF, EMB_ALL, LABEL_COLORS, REL_COLORS, REL_CHIPS, colorOf, relColor, tint, dayText, shotChip, shotLine, readWhole, legend, chipText, find, cardProps, partsOf, nice, anonNames } from '../../docs/js/relatecanvas.js';
const read = f => fs.readFileSync(new URL(`../../${f}`, import.meta.url));
const src = f => read(`docs/js/${f}`).toString();

test('the whole graph comes from Relate: every node and relationship, ids that match the result graphs', async () => {
  const ran = [];
  const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm'), onQuery: q => ran.push(q.text) });
  const file = JSON.parse(read('docs/data/graph.json')), at = ran.length, d = readWhole(wf);
  assert.deepEqual(ran.slice(at), [ALL_NODES, ALL_RELS]);
  assert.deepEqual([d.nodes.length, d.links.length], [file.nodes.length, file.rels.length]);
  assert.equal(d.labels.reduce((s, [, n]) => s + n, 0), d.nodes.length);
  assert.ok(d.labels.every(([, n], i, a) => !i || a[i - 1][1] >= n));
  const ids = new Set(d.nodes.map(n => n.id));
  assert.ok(d.links.every(l => ids.has(l.source) && ids.has(l.target)));
  assert.ok(d.nodes.every(n => n.name && n.label && n.val >= 1));
  // every picked section is a node of the canvas, under the key the pictures use, and opens into parts
  const { picks } = readPicks(wf), by = new Map(d.nodes.map(n => [n.id, n]));
  assert.equal(picks.length, 12);
  for (const p of picks) assert.equal(by.get(Number(p.key.slice(1)))?.label, 'Section', p.id);
  const parts = partsOf(readSection(wf, picks[0].id));
  assert.ok(parts.length > 1 && parts.every(x => ['Pattern', 'Component', 'ImageRole'].includes(x.label) && x.name && x.count >= 1));
  assert.equal(wf.graphOf(ONE, { i: by.keys().next().value }).nodes.length, 1);
  // relationship types are counted, largest first, and the ones with a chip carry a colour of their own
  assert.equal(d.rels.reduce((s, [, n]) => s + n, 0), d.links.length);
  for (const g of legend(d.rels, REL_CHIPS).slice(0, -1)) assert.ok(REL_COLORS[g.label], g.label);
  // a picked section's embedding comes from Relate: its own point, and every point of the same model
  const me = wf.query(EMB_OF, { i: Number(picks[0].key.slice(1)) })[0], all = wf.query(EMB_ALL, { m: me.model });
  assert.ok(all.length > 100 && all.some(p => p.x === me.x && p.y === me.y));
  // the chips shown by default carry a colour of their own
  for (const g of legend(d.labels).slice(0, -1)) assert.ok(LABEL_COLORS[g.label], g.label);
});

test('statements pass the guard; legend, chip, search and card are plain', () => {
  for (const q of [ALL_NODES, ALL_RELS, ONE, EMB_OF, EMB_ALL]) assert.doesNotThrow(() => guard(q), q);
  const labels = [['A', 50], ['B', 7], ['C', 2], ['D', 1]];
  assert.deepEqual(legend(labels, 2), [{ label: 'A', total: 50, labels: ['A'] }, { label: 'B', total: 7, labels: ['B'] }, { label: 'Other', total: 3, labels: ['C', 'D'] }]);
  assert.deepEqual(legend(labels, 9).map(g => g.label), ['A', 'B', 'C', 'D']);
  assert.equal(chipText(0, 5895, 'Ingredient'), '0 / 5,895 Ingredient');
  const nodes = [{ name: 'whey protein', label: 'Ingredient' }, { name: 'hero', label: 'Pattern' }, { name: 'x', label: 'Site' }];
  assert.deepEqual(find(nodes, ' WHEY ').map(n => n.name), ['whey protein']);
  assert.deepEqual(find(nodes, 'pattern').map(n => n.name), ['hero']);
  assert.deepEqual(find(nodes, 'w'), []);
  assert.deepEqual(cardProps({ id: 'a', name: 'b', bbox: [1, 2], density: 0.268, role: 'objection-handling', a: 1, b: 2, c: 3 }), [['role', 'objection handling'], ['density', '0.27'], ['a', '1'], ['b', '2']]);
  assert.equal(nice('en:pea-protein'), 'pea protein');
  assert.equal(colorOf('Nope'), '#8a8178');
});

test('no section id, no typed timing, no brand and no pick claim in the Graph lens code', () => {
  for (const f of ['relatecanvas.js', 'relatescreen.js']) {
    assert.doesNotMatch(src(f), /['"][a-z0-9-]+:\d+['"]/, f);
    assert.doesNotMatch(src(f), /\d ms/, f);
  }
  assert.doesNotMatch(src('relatecanvas.js'), /Picked by (Claude|the domain agent)|Neo4j/);
  assert.doesNotMatch(src('relatecanvas.js'), /graph\.json|fetch\(/); // the canvas reads Relate, never the file
});

test('pictures: every pick has a screenshot and our own render on disk, small, and the chip and card line say what they are', () => {
  const m = JSON.parse(read('docs/data/refshots/manifest.json')), picks = JSON.parse(read('runs/food-refs-001/references.json')).picked.map(p => p.section);
  assert.deepEqual(m.shots.map(s => s.id), picks);
  let bytes = 0;
  for (const s of m.shots) {
    assert.match(s.captured, /^\d{4}-\d\d-\d\d$/); assert.match(s.url, /^https:\/\//); assert.ok(['stored bbox', 're-located'].includes(s.method), s.id); assert.equal(s.bbox.length, 4);
    for (const f of [s.shot, s.ours]) { const n = read(`docs/${f}`).length; assert.ok(n > 2000 && n < 60000, `${f} ${n}`); bytes += n; }
  }
  assert.ok(bytes < 1e6, String(bytes));
  const shots = new Map(m.shots.map(s => [s.id, s])), one = m.shots[0];
  assert.equal(dayText('2026-12-10'), '10 Dec 2026');
  assert.equal(shotChip(shots, false), `Screenshots captured ${dayText(one.captured)}`);
  assert.equal(shotChip(shots, true), 'Our own render, fictional brand');
  assert.equal(shotChip(new Map(), false), 'Structure only'); // no manifest: the wireframes, and the chip says so
  assert.equal(shotLine(one, false), `Captured ${dayText(one.captured)} · ${new URL(one.url).host}`);
  assert.match(shotLine(one, true), /^Our own render/);
  assert.equal(shotLine(undefined, false), '');
  assert.equal(relColor('NOPE'), '#8a8178');
  assert.equal(tint('#ff0080', 0.5), 'rgba(255,0,128,0.5)');
  assert.match(src('relatescreen.js'), /fetch\(SHOTS\)/); // the only file the Graph lens reads, and it holds no graph
  assert.match(src('show.js'), /SHOTS = `data\/\$\{OURS \? 'oursshots' : 'refshots'\}\/manifest\.json`/);
});

test('?ours=1: no reference screenshot is asked for and no reference site is named', () => {
  const ref = JSON.parse(read('docs/data/refshots/manifest.json')), raw = read('docs/data/oursshots/manifest.json').toString(), ours = JSON.parse(raw);
  assert.deepEqual(ours.shots, ref.shots.map(s => ({ id: s.id, ours: s.ours }))); // the same sections, our renders only
  assert.doesNotMatch(raw, /refshots|https?:/);
  // the flag is read once, in show.js; only that line names the screenshot folder
  for (const f of fs.readdirSync(new URL('../../docs/js/', import.meta.url))) if (f !== 'show.js') assert.doesNotMatch(src(f), /refshots/, f);
  assert.match(src('show.js'), /OURS = typeof location !== 'undefined' && new URLSearchParams\(location\.search\)\.get\('ours'\) === '1'/);
  assert.match(src('show.js'), /toggleAttribute\('data-ours', OURS\)/);
  assert.match(src('relatescreen.js'), /ours: OURS, anon: OURS/);
  assert.match(src('modelscreen.js'), /fetch\(SHOTS\)/);
  assert.match(src('modelscreen.js'), /shot: s\.shot \?\? s\.ours/); // pins and cards wear our render when there is no screenshot
  assert.match(src('modelscreen.js'), /title: OURS \? \(pt \? patternName\(pt\.pattern\) : ''\)/);
  assert.match(src('map.js'), /hasAttribute\('data-ours'\) \? nice\(p\.pattern\)/);
  assert.match(read('docs/css/show.css').toString(), /\[data-ours\] \.sc-path \{ display: none; \}/);
  assert.match(src('relatecanvas.js'), /modeEl\.hidden = !\[\.\.\.shots\.values\(\)\]\.some\(s => s\.shot\)/); // no screenshot, no Reference switch
  const nodes = [{ label: 'Site', name: 'glossier' }, { label: 'Site', name: 'glossier cloud paint' }, { label: 'Section', name: 'glossier:4' }, { label: 'Section', name: 'glossier cloud paint:5' },
    { label: 'Embedding', name: 'whyform latent us/glossier:4' }, { label: 'Product', name: 'glossier' }];
  anonNames(nodes);
  assert.deepEqual(nodes.map(n => n.name), ['site 1', 'site 2', 'site 1:4', 'site 2:5', 'whyform latent us/site 1:4', 'glossier']);
});

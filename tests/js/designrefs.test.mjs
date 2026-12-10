// The Design screen's reference picks: which page blocks a pick marks, where the ring settles, and the pins on the real map.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { marks, readPins, readTile } from '../../docs/js/smart.js';
import { snap } from '../../docs/js/map.js';
import { Whyform } from '../../docs/js/engine.js';
import { wireframe } from '../../docs/js/wireframe.js';
import { PICKS, OPEN } from '../../docs/js/refgraph.js';

const root = new URL('../../', import.meta.url), read = p => fs.readFileSync(new URL(p, root));
let loaded;
const shared = () => loaded ??= Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const P = 'daybreak-bar-us', V = 'allergy-parent';

test('marks: exactly the slots whose nearest holds a picked id', () => {
  const design = {
    hero: { pattern: 'split-hero', nearest: [{ id: 'a:1' }, { id: 'b:2' }] },
    proof: { pattern: 'logo-wall', nearest: [{ id: 'c:3' }] },
    price: { pattern: 'pricing', nearest: [{ id: 'd:4' }, { id: 'b:2' }, { id: 'a:1' }] },
    bare: { pattern: 'x' },
  };
  assert.deepEqual(marks(design, ['b:2', 'zz:9']), [{ slot: 'hero', id: 'b:2' }, { slot: 'price', id: 'b:2' }]);
  assert.deepEqual(marks(design, ['a:1', 'b:2']).map(m => m.id), ['a:1', 'b:2'], 'the nearer picked section wins');
  assert.deepEqual(marks(design, []), []);
  assert.deepEqual(marks(null, ['a:1']), []);
});

test('snap: the nearest pin within the radius, or null', () => {
  const pins = [{ x: 100, y: 100, id: 'a' }, { x: 110, y: 100, id: 'b' }, { x: 400, y: 400, id: 'c' }];
  assert.equal(snap([108, 100], pins, 24).id, 'b');
  assert.equal(snap([100, 124], pins, 24).id, 'a', 'on the edge counts');
  assert.equal(snap([100, 125], pins, 24), null);
  assert.equal(snap([250, 250], pins, 24), null);
  assert.equal(snap([0, 0], [], 24), null);
  assert.equal(snap([0, 0], undefined, 24), null);
});

test('real graph: 5 of the 12 picks are pins on the US map, and each pin marks a block', async () => {
  const wf = await shared(), points = wf.sectionMap('us');
  const { picks, pins } = readPins(wf, true, points);
  assert.equal(picks.length, 12);
  assert.equal(pins.length, 5);
  const ids = picks.map(p => p.id);
  for (const pin of pins) {
    assert.equal(pin.title, '5 of 12 on this map');
    assert.match(pin.svg, /^<svg[^>]* width="40" height="30"/);
    const at = points.find(p => p.id === pin.id);
    assert.deepEqual([pin.x, pin.y], [at.x, at.y]);
    assert.ok(marks(wf.designAt(P, V, pin.x, pin.y), ids).length >= 1, pin.id);
  }
});

test('refs off: not one statement is sent, and the switch defaults to off', async () => {
  const wf = await shared(), seen = [];
  wf.onQuery = q => seen.push(q);
  try {
    assert.deepEqual(readPins(wf, false, [{ id: 'a:1', x: 0, y: 0 }]), { picks: [], pins: [] });
    assert.equal(seen.length, 0);
    readPins(wf, true, []);
    assert.equal(seen[0].text, PICKS);
    assert.ok(seen.every(q => q.action === 'picks'));
  } finally { wf.onQuery = null; }
  const js = read('docs/js/smart.js').toString();
  assert.match(js, /constructor\(host, \{[^}]*\brefs = false\b/);
  assert.equal((js.match(/readPins\(/g) || []).length, 2, 'declared once, called once');
  assert.match(js, /readPins\(wf, this\.refs,/);
});

test('readTile: one section drawn from its own two statements; none without a breakdown', async () => {
  const wf = await shared(), seen = [];
  const { pins } = readPins(wf, true, wf.sectionMap('us'));
  wf.onQuery = q => seen.push(q);
  let tile;
  try { tile = wf.act('hover', () => readTile(wf, pins[0].id)); assert.equal(readTile(wf, 'nope'), null); } finally { wf.onQuery = null; }
  assert.deepEqual(seen.slice(0, 2).map(q => [q.text, q.action]), [[OPEN[0], 'hover'], [OPEN[1], 'hover']]);
  assert.equal(tile.id, pins[0].id);
  assert.match(wireframe(tile, { w: 160 }), /^<svg/);
});

test('no section id literal, no new words', () => {
  for (const f of ['docs/js/smart.js', 'docs/js/map.js']) {
    const t = read(f).toString();
    assert.doesNotMatch(t, /['"][a-z0-9-]+:\d+['"]/, f);
    assert.doesNotMatch(t, /Picked by (Claude|the domain agent)|Neo4j/, f);
  }
});

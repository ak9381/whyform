import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { W, H, place, order, keysFor, fieldPath } from '../../docs/js/refview.js';
const src = f => fs.readFileSync(new URL(`../../docs/js/${f}`, import.meta.url), 'utf8');

test('place: 12 tiles inside the box, none overlapping, spread and docked', () => {
  assert.deepEqual([W, H], [1010, 770]);
  for (const docked of [false, true]) {
    const boxes = Array.from({ length: 12 }, (_, i) => { const [x, y, k] = place(i, docked); return [x, y, x + 176 * k, y + 132 * k]; });
    for (const [x0, y0, x1, y1] of boxes) assert.ok(x0 >= 0 && y0 >= 0 && x1 <= W && y1 <= H, `${docked} ${[x0, y0, x1, y1]}`);
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => assert.ok(a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1], `${docked} ${a} ${b}`)));
  }
  assert.ok(place(0, true)[2] < place(0, false)[2]); // docked tiles are smaller
});

test('order: by where the part sits, ties keep their order, the input is left alone', () => {
  const els = [{ t: 'a', y: 30 }, { t: 'b', y: 10 }, { t: 'c', y: 30 }, { t: 'd', y: 10 }];
  assert.deepEqual(order(els, e => e.y).map(e => e.t), ['b', 'd', 'a', 'c']);
  assert.equal(els[0].t, 'a');
});

test('keysFor: one set per statement, holding exactly what that statement returned', () => {
  const g = (nodes, rels) => ({ nodes: nodes.map(id => ({ id })), rels: rels.map(id => ({ id })) });
  const detail = { parts: [g([1, 2, 3], [10, 11]), g([1, 4], [12]), g([1, 5], [13]), g([], []), g([5, 2], [14])] };
  const sets = keysFor(detail);
  assert.equal(sets.length, 5);
  sets.forEach((s, i) => assert.deepEqual([...s].sort(), [...detail.parts[i].nodes.map(n => `n${n.id}`), ...detail.parts[i].rels.map(r => `r${r.id}`)].sort()));
  assert.equal(sets[3].size, 0);
});

test('fieldPath: one path of n dots, the same on every call, inside the box', () => {
  const d = fieldPath(1776, W, H);
  assert.equal(typeof d, 'string');
  assert.equal(d.match(/M/g).length, 1776);
  assert.equal(d.match(/h2v2h-2z/g).length, 1776);
  assert.equal(d, fieldPath(1776, W, H));
  for (const [, x, y] of d.matchAll(/M([\d.]+) ([\d.]+)/g)) assert.ok(+x + 2 <= W && +y + 2 <= H, `${x} ${y}`);
  assert.equal(fieldPath(0, W, H), '');
});

test('no section id and no typed timing in the Page lens code', () => {
  for (const f of ['refview.js', 'relatescreen.js']) {
    assert.doesNotMatch(src(f), /['"][a-z0-9-]+:\d+['"]/, f);
    assert.doesNotMatch(src(f), /\d ms/, f);
  }
  assert.doesNotMatch(src('refview.js'), /Picked by Claude|Neo4j/);
});

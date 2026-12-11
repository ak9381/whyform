// The Design screen's Relate pane (docs/js/relatepane.js): every dot is a node Relate holds, every line between dots a relationship it holds.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { touchedOf, movedFacts, layout, squash, USES, BANDS } from '../../docs/js/relatepane.js';
import { adCopy } from '../../docs/js/ads.js';
import { P, V, SWAP } from '../../docs/js/show.js';
const root = new URL('../../', import.meta.url), read = p => fs.readFileSync(new URL(p, root));
const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const plan = wf.pagePlan(P, V), market = wf.marketOf(P), keys = Object.keys(adCopy(wf.lines(P)));
const uses = wf.query(USES, { p: P, keys });
const at = (x, y) => touchedOf({ design: wf.designAt(P, V, x, y, plan), decoded: wf.decodeAt(x, y, market), uses });
const MATCH = { Technique: '(n:Technique {id: $id})', Section: '(n:Section {id: $id})', Pattern: '(n:Pattern {id: $id})', Claim: '(n:Claim {product: $p, key: $id})', Fact: '(n:Fact {product: $p, key: $id})' };
const REL = { IS: ['Section', 'Pattern'], USES: ['Claim', 'Fact'] };

test('pane: every node is in the Relate store under its label, and every line between two nodes is a relationship there', () => {
  for (const [x, y] of [[0, 0], [0.3, 0.3], [0.6, -0.3]]) {
    const g = at(x, y), by = new Map(g.nodes.map(n => [n.key, n]));
    assert.deepEqual([...new Set(g.nodes.map(n => n.label))].sort(), [...BANDS].sort());
    for (const n of g.nodes) assert.equal(wf.query(`MATCH ${MATCH[n.label]} RETURN count(n) AS c`, { id: n.id, p: P })[0].c, 1, n.key);
    for (const e of g.edges.filter(e => e.from !== 'ring')) {
      const a = by.get(e.from), b = by.get(e.to);
      assert.deepEqual([a.label, b.label], REL[e.type]);
      const q = `MATCH ${MATCH[a.label].replace('(n', '(a').replace('$id', '$a')}-[r:${e.type}]->${MATCH[b.label].replace('(n', '(b').replace('$id', '$b')} RETURN count(r) AS c`;
      assert.ok(wf.query(q, { a: a.id, b: b.id, p: P })[0].c >= 1, `${e.from} -${e.type}-> ${e.to}`);
    }
    // the ring's lines end only at what its two statements return: the techniques it decodes and the sections nearest it
    assert.ok(g.edges.filter(e => e.from === 'ring').every(e => /^(Technique|Section):/.test(e.to)));
    assert.equal(g.nodes.filter(n => n.label === 'Technique').length, 5);
  }
});

test('pane: a section is never named (its id holds its site), and no name on the pane is a site', () => {
  const g = at(0.1, 0.1), sites = new Set(wf.query('MATCH (x:Site) RETURN x.id AS id').map(r => r.id));
  for (const n of g.nodes) {
    if (n.label === 'Section') assert.equal(n.name, undefined);
    else assert.ok(n.name && !sites.has(n.name) && !/claude/i.test(n.name), n.key);
  }
});

test('pane: after the pea to whey swap the changed claim and the changed facts are marked, and only those', () => {
  const was = wf.facts(P), res = wf.edit(P, SWAP);
  try {
    const moved = movedFacts(was, wf.facts(P)), changed = new Set(res.lines.map(l => l.claim));
    assert.ok(moved.has('vegan') && !moved.has('mrp'));
    const g = touchedOf({ design: {}, decoded: {}, uses, changed, moved }), hot = g.nodes.filter(n => n.hot).map(n => n.key);
    assert.ok(hot.includes('Claim:hero.badges') && hot.includes('Fact:vegan') && !hot.includes('Claim:hero.price'));
  } finally { wf.edit(P, { swap: SWAP.with, with: SWAP.swap }); }
  assert.equal(movedFacts(null, wf.facts(P)).size, 0);
});

test('pane: the drawing keeps every node inside its box, the ring inside its zone, and a statement on one line', () => {
  const g = at(0.2, 0.2), pos = layout(g.nodes, 380, 420, [1, 0]);
  assert.equal(pos.size, g.nodes.length + 1);
  for (const [x, y] of pos.values()) assert.ok(x >= 0 && x <= 380 && y >= 0 && y <= 420);
  const [, top] = layout(g.nodes, 380, 420, [0, 1]).get('ring'), [, low] = pos.get('ring');
  assert.ok(top < low && low < pos.get(g.nodes.find(n => n.label === 'Section').key)[1]);
  assert.equal(squash('\nMATCH (a)\n   RETURN a\n'), 'MATCH (a) RETURN a');
});

test('pane: the Design screen names Relate, keeps the meter, and has the recorder\'s ids', () => {
  const html = read('docs/show.html').toString(), pane = html.match(/<aside class="sh-rp" id="dragRelate"[\s\S]*?<\/aside>/)[0];
  assert.match(pane, /Neo4j Relate · live/);
  for (const id of ['dragQ', 'dragNet', 'dragGraph', 'dragKey', 'dragCypher']) assert.ok(pane.includes(`id="${id}"`), id);
  assert.match(html, /<div id="dragAdBefore" hidden>/);
  assert.doesNotMatch(html.match(/<section data-screen="drag"[\s\S]*?<\/section>/)[0], /claude/i);
});

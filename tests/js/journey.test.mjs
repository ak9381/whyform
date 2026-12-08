// Every step says what comes next and which graph path it walks; every named relationship is real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STEPS, NEXT, BECAUSE } from '../../docs/js/journey.js';
import { Whyform } from '../../docs/js/engine.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));

test('journey: every step has a next line and a because line', () => {
  for (const s of STEPS) {
    if (s !== 'grow') assert.ok(NEXT[s]?.startsWith('Next: '), `NEXT.${s}`);
    if (s !== 'brief') assert.ok(BECAUSE[s], `BECAUSE.${s}`);
  }
  assert.deepEqual(Object.keys(BECAUSE).filter(k => !STEPS.includes(k)), []);
  for (const t of [...Object.values(NEXT), ...Object.values(BECAUSE)]) assert.doesNotMatch(t, /[–—]/);
});

test('journey: every relationship type in BECAUSE exists in the graph', async () => {
  const graph = JSON.parse(read('tests/golden/graph.json'));
  // run evidence (PLANNED, MET_BY, DECIDED, OF) is only in a graph with a completed run: the fixture run's golden graph
  const types = new Set([...graph.rels, ...JSON.parse(read('tests/golden/runs.json')).rels].map(r => r[0]));
  // LEANS is written by saveTaste, so check it on a live graph after one taste is saved.
  const wf = await Whyform.load({ graphJson: JSON.stringify(graph), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
  wf.saveTaste('daybreak-bar', { voice: 0.5 });
  if (wf.query('MATCH (:Client)-[r:LEANS]->(:TasteDim) RETURN count(r) AS n')[0].n > 0) types.add('LEANS');
  const named = Object.values(BECAUSE).flatMap(b => [...b.matchAll(/-([A-Z_]+)->/g)].map(m => m[1]));
  assert.ok(named.length >= 10);
  for (const t of named) assert.ok(types.has(t), `${t} is not a relationship in the graph`);
});

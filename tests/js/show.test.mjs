import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { screenOf, keyTarget } from '../../docs/js/show.js';
const root = new URL('../../', import.meta.url), read = p => fs.readFileSync(new URL(p, root));
const load = (extra = {}) => Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm'), ...extra });
const sharedSeen = []; let _wf; // one engine for every read-only test (each load is about 190 MB and 2.5 s)
const shared = () => (_wf ??= load({ onQuery: q => sharedSeen.push(q.text) }).then(wf => { wf.onQuery = null; return wf; }));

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
test('router: hash to screen, and the keys', () => {
  assert.equal(screenOf(''), 'build'); assert.equal(screenOf('#drag'), 'drag'); assert.equal(screenOf('#nope'), 'build');
  assert.equal(keyTarget('3', 'build'), 'hood'); assert.equal(keyTarget(']', 'build'), 'drag');
  assert.equal(keyTarget('[', 'build'), null); assert.equal(keyTarget(']', 'model'), null); assert.equal(keyTarget('x', 'drag'), null);
});

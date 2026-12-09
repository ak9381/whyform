// The two ad lines make a responsive search ad within Google's length limits (support.google.com/google-ads/answer/7684791):
// headlines up to 30 characters, descriptions up to 90. Every golden scenario is replayed in the browser engine and the ad
// after each step must match Python's (tests/golden/make_golden.py) and fit. Python side: tests/test_ads.py.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { adParts, chars, HEADLINE, DESCRIPTION, NOT_ENOUGH } from '../../docs/js/claims.js';
import { renderSurfaces } from '../../docs/js/page.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const expected = JSON.parse(read('tests/golden/expected.json'));
const load = () => Whyform.load({ graphJson: read('tests/golden/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const run = (wf, pid, s) => {
  try {
    if (s.edit) wf.edit(pid, s.edit); else if (s.approve) wf.approve(pid, ...s.approve); else wf.saveTaste(pid, s.taste);
  } catch { /* a refused step changes nothing */ }
};
const unfiltered = t => { const [h, d] = (t || '').split('\n'); return [h ? h.split(' | ') : [], d ? [d] : []]; };

test('ads: every golden state, both demo products, matches Python and fits Google limits', async () => {
  for (const [name, exp] of Object.entries(expected.scenarios)) {
    const wf = await load();
    const check = i => {
      const l = wf.lines(exp.pid);
      assert.deepEqual(adParts(l), exp.ads[i], `${name} step ${i}`);
      for (const cid of ['ad.diet', 'ad.price']) {
        if (name.startsWith('approve')) continue; // a person's own wording may run long; adParts leaves it out
        const [heads, descs] = unfiltered(l[cid]);
        for (const h of heads) assert.ok(chars(h) <= HEADLINE, `${name} ${i} ${cid} ${h}`);
        for (const d of descs) assert.ok(chars(d) <= DESCRIPTION, `${name} ${i} ${cid} ${d}`);
      }
    };
    check(0);
    exp.steps.forEach((s, i) => { run(wf, exp.pid, s); check(i + 1); });
  }
  assert.ok(expected.scenarios['us-random-50'].steps.length === 50 && expected.scenarios['in-random-50'].steps.length === 50);
});

test('ads: the surface shows each part with its count, or says there are too few lines', async () => {
  const wf = await load();
  const html = renderSurfaces({ lines: wf.lines('daybreak-bar-us') });
  assert.match(html, /Vegan\. No dairy ingredients <span class="sf-n">27\/30<\/span>/);
  assert.match(html, /Snack without the guesswork\. <span class="sf-n">70\/90<\/span>/);
  assert.match(renderSurfaces({ lines: { 'ad.price': 'Ships free\nShips free.' } }), new RegExp(NOT_ENOUGH));
});

test('ads: a rewritten ad strikes each old headline and description on its own line', async () => {
  const wf = await load();
  const lines = wf.lines('daybreak-bar-us');
  const html = renderSurfaces({ lines, changed: new Set(['ad.diet']), old: { 'ad.diet': 'One | Two\nThree.' } });
  assert.deepEqual([...html.matchAll(/<del class="sf-was">([^<]*)<\/del>/g)].map(m => m[1]), ['One', 'Two', 'Three.']);
});

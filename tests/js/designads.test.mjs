// The Design screen's ads and drag meter (docs/js/ads.js): the ads say only what the graph's claim lines say, and the meter counts real statements.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { renderAds, adCopy, adStyle, DragMeter, FORMATS, CTA } from '../../docs/js/ads.js';
import { decode, NEUTRAL } from '../../docs/js/page.js';
import { counted } from '../../docs/js/smart.js';
import { P, V, SWAP } from '../../docs/js/show.js';
const root = new URL('../../', import.meta.url), read = p => fs.readFileSync(new URL(p, root));
const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const name = wf.productName(P), k = decode(NEUTRAL, wf.palettes());
const strip = html => html.replace(/<[^>]+>/g, '\n').split('\n').map(s => s.trim()).filter(Boolean);
const badgesOf = lines => (lines['hero.badges'] || '').split(/\s*[.·]\s*/).filter(b => b && !/seriously/i.test(b));
// every piece of text on the ads is the name (whole, or as printed on the wrapper), a claim line, the button or a format label
function onlyGraphWords(html, lines) {
  const ok = new Set([name, name.replace(/ Bar$/, ''), 'DAYBREAK', CTA, ...FORMATS.map(f => f[1]), ...badgesOf(lines), ...Object.values(adCopy(lines)).filter(Boolean)]);
  for (const t of strip(html)) assert.ok(ok.has(t.replace(/&amp;/g, '&')), `not from the graph: ${t}`);
}

test('ads: three formats, and every word is the name, a claim line of the graph, or the button', () => {
  const lines = wf.lines(P), html = renderAds({ name, lines, k });
  assert.deepEqual([...html.matchAll(/class="ad ad-(\w+)"/g)].map(m => m[1]), FORMATS.map(f => f[0]));
  onlyGraphWords(html, lines);
  assert.equal(html.match(/>Vegan</g).length, 3); // the graph says vegan: each ad carries the badge
  for (const [, key, text] of html.matchAll(/<p class="[^"]*" data-claim="([^"]+)">([^<]*)<\/p>/g)) assert.equal(text, adCopy(lines)[key]);
  assert.equal(adCopy(lines)['hero.price'], lines['hero.price']);
  assert.ok(lines['ad.price'].startsWith(adCopy(lines)['ad.price'])); // the offer is the ads surface's own headline
});

test('ads: after the pea to whey swap no ad says Vegan; the lost badges show only struck through while the change is marked', () => {
  const old = wf.lines(P), res = wf.edit(P, SWAP);
  try {
    const lines = wf.lines(P), changed = new Set(res.lines.map(l => l.claim));
    assert.ok(changed.has('hero.badges') && !badgesOf(lines).includes('Vegan'));
    const shipped = renderAds({ name, lines, k });
    assert.doesNotMatch(shipped, /Vegan|No dairy/);
    onlyGraphWords(shipped, lines);
    const marked = renderAds({ name, lines, k, changed, old });
    assert.equal(marked.match(/<del>Vegan<\/del>/g).length, 3);
    assert.doesNotMatch(marked.replace(/<del>[^<]*<\/del>/g, ''), /Vegan|No dairy/);
  } finally { wf.edit(P, { swap: SWAP.with, with: SWAP.swap }); }
  assert.match(renderAds({ name, lines: wf.lines(P), k }), />Vegan</);
});

test('ads: a line the graph hides is not on the ad, and the layout follows the hero pattern and the tokens', () => {
  const lines = { ...wf.lines(P), 'ad.price': null, 'hero.badges': '' }, html = renderAds({ name, lines, k, hero: 'campaign-hero' });
  assert.doesNotMatch(html, /ad-offer|% off/);
  assert.match(html, /No diet badges/);
  assert.equal(html.match(/p-campaign-hero/g).length, 3);
  const loud = decode({ ...NEUTRAL, density: 0, signal: 1 }, wf.palettes()), quiet = decode({ ...NEUTRAL, density: 1, signal: 0 }, wf.palettes());
  assert.notEqual(adStyle(loud), adStyle(quiet));
  const at = d => renderAds({ name, lines: wf.lines(P), k: { ...d, grain: false, badgeFill: true } });
  assert.equal(at(loud), at(quiet)); // a drag moves the tokens, not the markup: nothing to rebuild per frame
  assert.ok(adStyle(loud).startsWith('--pg-display:')); // the page's own tokens first
});

test('meter: its count is the number of statements the engine really sent, and only requests inside the drag count', () => {
  const plan = wf.pagePlan(P, V), m = new DragMeter();
  let real = 0; wf.onQuery = () => { real += 1; };
  m.start(100);
  for (const [x, y] of [[0, 0], [0.3, 0.3], [0.6, -0.3]]) m.add(counted(wf, () => wf.designAt(P, V, x, y, plan)).queries, 200);
  m.add(counted(wf, () => 1).queries, 300); // a frame from a kept cell sends nothing
  wf.onQuery = null;
  assert.ok(real > 0);
  assert.equal(m.queries, real);
  m.net([{ startTime: 50 }, { startTime: 150 }, { startTime: 1200 }, { startTime: 1400 }]); // before the drag; in it; within a second of its last frame; after
  assert.equal(m.network, 2);
  m.start(2000);
  assert.deepEqual([m.queries, m.network], [0, 0]);
});

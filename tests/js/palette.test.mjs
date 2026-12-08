// Palettes with a reason (Task 49): the taste picks a house palette from the graph and every text pair the page uses
// passes WCAG 2.2 in every taste setting. Run: node --test tests/js/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { decode, renderPage, DIMS } from '../../docs/js/page.js';
import { ratio, mix, derive, swatches } from '../../docs/js/palette.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const load = (graph = 'docs/data/graph.json') => Whyform.load({ graphJson: read(graph).toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const GRID = [0, 0.25, 0.5, 0.75, 1];

test('palette: seven house palettes from the graph, each with its genre rule and file and line', async () => {
  const pals = (await load()).palettes();
  assert.deepEqual(pals.map(p => p.id), ['indigo-madder', 'turmeric-loom', 'kokum-cream', 'masala-dark', 'chilli-leaf', 'graphite-signal', 'ink-coral']);
  for (const p of pals) {
    assert.equal(p.src, 'vt');
    assert.equal(p.file, 'data/taste/palettes.yaml');
    assert.ok(p.line > 0 && p.rule && p.mood);
  }
  assert.equal(pals.filter(p => p.neutral).map(p => p.id).join(), 'kokum-cream');
  assert.equal(swatches(derive(pals[2])).find(s => s.role === 'on_accent').ratio, 7.09); // Kokum button label, as measured in the research note
});

test('palette: every text pair passes in every taste setting (5^6 grid), and every palette is reachable', async () => {
  const pals = (await load()).palettes(), seen = new Set();
  let n = 0;
  const rec = (i, v) => {
    if (i === DIMS.length) {
      const k = decode(v, pals), at = JSON.stringify(v);
      seen.add(k.palette.palette.id);
      const them = mix(k.paper, k.ink, 0.08); // .t-side.them: color-mix(ink 8%, paper)
      const pairs = [[k.ink, k.paper, 4.5, 'body text'], [k.ink, k.soft, 4.5, 'text on cards'], [k.muted, k.paper, 4.5, 'small text'],
        [k.muted, k.soft, 4.5, 'small text on cards'], [k.onBrand, k.brand, 4.5, 'button label and filled badge'],
        [k.paper, k.ink, 4.5, 'add-to-cart label'], [k.ink, them, 4.5, 'rival side'],
        [k.brand, k.paper, 3, 'accent as large text or icon'], [k.brand, k.soft, 3, 'accent on cards']];
      for (const [fg, bg, min, what] of pairs) assert.ok(ratio(fg, bg) >= min, `${what} ${ratio(fg, bg)}:1 at ${at}`);
      for (const s of swatches(k.palette.roles)) if (s.min) assert.ok(s.ratio >= s.min, `${s.role} at ${at}`);
      n += 1;
      return;
    }
    for (const x of GRID) rec(i + 1, { ...v, [DIMS[i]]: x });
  };
  rec(0, {});
  assert.equal(n, 15625);
  assert.equal(seen.size, pals.length);
});

test('palette: the page CSS sets no text in the accent, in a see-through mix or with opacity', () => {
  const css = read('docs/css/whyform.css').toString();
  // .t-stars is the one accent glyph: decorative stars (aria-hidden), held to 3:1 for icons by the grid test
  const page = css.slice(css.indexOf('/* the generated product page')).replace(/\.t-stars \{[^}]*\}/, '');
  assert.ok(!/[^-]color: var\(--pg-brand\)/.test(page), 'accent text');
  assert.ok(!/[^-]color: color-mix\(/.test(page), 'see-through text');
  assert.ok(!/\.pg-src[^}]*opacity/.test(page));
  assert.ok(!/linear-gradient/.test(page), 'the tell purple-gradient / gradient-text');
});

test('palette: tells imported as generator rules; the grid and CSS tests above keep four of them', async () => {
  const wf = await load();
  const tells = wf.query('MATCH (t:Tell) RETURN t.id AS id').map(r => r.id);
  assert.equal(tells.length, 25);
  for (const id of ['low-contrast-body', 'palette-sprawl', 'purple-gradient', 'gradient-text']) assert.ok(tells.includes(id), id);
});

test('palette: the Why view lists every colour with its role, ratio and rule; the shipped page does not', async () => {
  const wf = await load(), US = 'daybreak-bar-us';
  const k = decode({ colour: 0 }, wf.palettes());
  const args = { name: wf.productName(US), plan: [], lines: wf.lines(US), facts: wf.facts(US), recipe: [], design: { hero: { pattern: 'split-hero' } }, k };
  const html = renderPage({ ...args, showWhy: true });
  assert.ok(html.includes('colours ← Kokum and Cream</summary><p>Two calm tones'));
  for (const s of swatches(k.palette.roles)) assert.ok(html.includes(`${s.hex}, ${s.ratio}:1 against`), s.role);
  assert.ok(!renderPage({ ...args, showWhy: false }).includes('pg-pal'));
});

test('studio chrome: ochre and grey pass 4.5:1 as small text on white', () => {
  const css = read('docs/css/whyform.css').toString();
  for (const v of ['ochre', 'grey']) assert.ok(ratio(css.match(new RegExp(`--wf-${v}: (#[0-9a-f]{6})`))[1], '#ffffff') >= 4.5, v);
});

test('honest ids: a provisional pattern is labelled a candidate in the Why view', async () => {
  const wf = await load(), US = 'daybreak-bar-us', cards = wf.patternCards();
  for (const id of ['feature-grid', 'testimonial-wall', 'stats-band', 'steps-band', 'cta-band']) assert.equal(cards[id].candidate, `prov-${id}`);
  assert.equal(cards['faq-accordion'].canonical, true);
  const html = renderPage({ name: wf.productName(US), plan: [], lines: wf.lines(US), facts: wf.facts(US), recipe: [],
    design: { hero: { pattern: 'cta-band', sections: 3, example_sites: [] } }, k: decode({}, wf.palettes()), cards });
  assert.ok(html.includes('(candidate id)') && html.includes('prov-cta-band: not yet a canonical taxonomy id'));
});

// Task 77: one fix wave from the live judges I and J. Pure parts are run; page wiring is pinned in the source, as elsewhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { colOrder, NEXT_UP, STALE, WAIT } from '../../docs/js/hood.js';
import { render } from '../../docs/js/claims.js';

const read = p => fs.readFileSync(new URL(`../../${p}`, import.meta.url)).toString();

test('the console shows the types column first and runs a query asked while its copy loads', () => {
  assert.deepEqual(colOrder(['path', 'allergen', 'fact', 'types']), ['types', 'path', 'allergen', 'fact']);
  assert.deepEqual(colOrder(['hops', 'bars']), ['hops', 'bars']);
  const js = read('docs/js/hood.js'), run = js.slice(js.indexOf('  async function run() {'), js.indexOf("  $('run').addEventListener"));
  assert.match(run, /if \(!loading\) return say\(WAIT, true\);\n      queued = true;\n      return say\(NEXT_UP\);/);
  assert.match(run, /if \(queued\) \{ queued = false; if \(!failed\?\.cancelled\) return run\(\); \}/);
  assert.ok(run.indexOf('if (queued)') < run.indexOf('turns.settle('), 'the queued query runs before the earlier answer can be called stale');
  for (const s of [NEXT_UP, STALE, WAIT]) assert.doesNotMatch(s, /[\u2013\u2014]/);
  const css = read('docs/css/hood.css');
  assert.match(css, /\.hood-table th, \.hood-table td \{[^}]*max-width: 190px; overflow-wrap: anywhere; \}/);
  assert.doesNotMatch(css, /\.hood-table[^}]*text-overflow: ellipsis/); // no cell is cut
});

test('a product known only by its published list says so; every other product keeps its words', () => {
  const f = { vegan: 'no', allergens: ['en:soybeans'], certified_gluten_free: false };
  assert.equal(render('hero.badges', f, 'x'), 'No dairy ingredients · No nut ingredients');
  assert.equal(render('ad.diet', f, 'x'), 'No dairy ingredients | No nut ingredients\nNo dairy ingredients. No nut ingredients. Snack without the guesswork.');
  const l = { ...f, listed: true };
  assert.equal(render('hero.badges', l, 'x'), 'No dairy ingredients listed · No nut ingredients listed');
  assert.equal(render('ad.diet', l, 'x'), 'No dairy ingredients listed | No nut ingredients listed\nNo dairy ingredients listed. No nut ingredients listed. Read from the ingredient list.');
  for (const h of render('ad.diet', l, 'x').split('\n')[0].split(' | ')) assert.ok(h.length <= 30, h);
});

test('the replay: a set-aside opens no field, the acted card is in view, and Load approved lands on its result', () => {
  const js = read('docs/js/app.js');
  assert.match(js, /\{ id: 'reject', label: 'Set aside', key: 'sr', pressed: now\?\.decision === 'reject', ask: MOCK \? null : 'Why not\?' \}/); // no note asked in the replay
  assert.match(js, /\?\.scrollIntoView\(\{ block: 'nearest' \}\);[^\n]*\n  popup\(\{/); // the card behind the popup
  // a desktop fits the step in the window, so the result is the top of the cards' column; a phone scrolls the page to it
  assert.match(js, /show\('plan', 'load-wait', `\$\{ok\} sources approved\.`\);\n  \$\('#sPlan \.left'\)\.scrollTop = 0;[^\n]*\n  if \(narrow\(\)\) \$\('#sPlan'\)\.scrollIntoView\(\{ block: 'start' \}\);/);
});

test('the studio: the wheel zooms the graph only after a click or with a modifier; chips follow the first question; results and Why stay in view', () => {
  const canvas = read('docs/js/canvas.js'), js = read('docs/js/studio.js'), css = read('docs/css/studio.css');
  assert.match(canvas, /if \(!armed && !ev\.ctrlKey && !ev\.metaKey\) return;\n      ev\.preventDefault\(\);/);
  assert.match(js, /c = wf\.pagePlan\(pid\(\), v\.id\)\[0\]\?\.concern;\n    if \(!c \|\| s\.worry === c\) return s;/);
  for (const out of ['barOut', 'recallOut', 'catCount']) assert.match(js, new RegExp(`reveal\\(\\$\\('#${out}'\\)\\)`), out);
  assert.match(css, /\.right2 > \.preview-bar \{ position: sticky;/);
  assert.match(read('docs/css/landing.css'), /\.leaf\.low \{ top: 100% !important; transform: translate\(-50%, -100%\); \}/); // Play again is never under a card
});

test('the replay: a key pressed while focus is still on a decided card goes to the next undecided card', () => {
  const js = read('docs/js/app.js'), at = js.indexOf('if (st.verdicts.has(t.dataset.item)) return;');
  assert.ok(at > 0 && at < js.indexOf('e.preventDefault(); e.stopPropagation(); // this card took the key'));
});

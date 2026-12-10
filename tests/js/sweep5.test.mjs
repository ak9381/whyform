// QA sweep 5: the Graph step shows what the graph was built from, the recall label is not a check, the rail keeps
// schema strings out of the accessible description, focus follows the step, the kit is whole and names must be visible.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform, checkFact } from '../../docs/js/engine.js';
import { builtFrom, builtFromHtml, hostedChip, isPlan, runEvidence, BUILT_TITLE, PICK_LABEL, FALLBACK } from '../../docs/js/sources.js';
import { RECALL_LABEL } from '../../docs/js/views.js';
import { NEUTRAL, decode } from '../../docs/js/page.js';
import { brandKit } from '../../docs/js/shippack.js';
import { BECAUSE } from '../../docs/js/journey.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root)).toString();
const load = () => Whyform.load({ graphJson: read('docs/data/graph.json'), wasmBytes: fs.readFileSync(new URL('docs/vendor/relate/relate_bg.wasm', root)) });
const text = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const studio = read('docs/js/studio.js'), html = read('docs/studio.html');
const US = 'daybreak-bar-us';

test('I1: with no builder run, the Graph step shows the 3 committed sources and their lock-file entries', async () => {
  const wf = await load();
  assert.deepEqual(runEvidence(wf), [], 'no non-build run is committed today');
  const rows = builtFrom(wf);
  assert.deepEqual(rows.map(r => r.id), ['fda', 'off', 'vt']);
  const lock = JSON.parse(read('data/sources.lock.json')).sources;
  for (const r of rows) {
    const e = lock.find(x => x.id === r.id);
    assert.deepEqual([r.name, r.licence, r.url, r.pinned, r.by], [e.name, e.licence, e.url, e.pinned, 'lock file']);
    assert.ok(r.nodes > 0, r.id);
  }
  const t = text(builtFromHtml(rows));
  assert.match(t, /Open Food Facts ingredients taxonomy · ODbL 1\.0 · https:\/\/raw\.githubusercontent\.com/);
  assert.equal((t.match(/Pinned in the committed lock file, 2026-12-0\d\. Not a decision made in a builder run\./g) || []).length, 3);
  assert.match(t, /Imported 5,895 nodes and/);
  assert.doesNotMatch(t, /Approve it|Nothing loads|Owner|Claude|domain agent|[–—]/);
  assert.equal(BUILT_TITLE, 'What this graph was built from');
  assert.equal(FALLBACK, 'Built by our import script from source data.');
  assert.equal(PICK_LABEL, 'Have a builder run? Open its plan.json to approve it.');
  // the page: the fallback title and chip by default, the picker as the secondary action, no "Approve it" anywhere
  assert.match(html, /<h2 class="why-h" id="graphHead">What this graph was built from<\/h2>/); // behind Why; the h1 is "Your domain graph"
  assert.match(html, /<h1 id="graphTitle" tabindex="-1">Your domain graph<\/h1>/);
  // the short chip says Claude only for a real, complete Claude run
  assert.match(studio, /run && run\.proposed_by === 'claude' && !run\.fixture && !run\.scripted \? 'Planned by the domain agent' : 'Built by our import script'/);
  assert.doesNotMatch(html + studio, /Approve it|Nothing loads until you approve/);
  assert.match(studio, /if \(run\) paintRun\(run\); else if \(gate\.plan\) paintGate\(\); else paintBuilt\(\);/);
  assert.match(studio, /\$\('#graphLabel'\)\.textContent = FALLBACK;/);
});

test('hosted chip: at #hosted the Graph chip says who planned the run; off #hosted the pinned chip is unchanged', () => {
  const studio = read('docs/js/studio.js');
  assert.equal(hostedChip({ proposed_by: 'client' }), 'Planned by your own AI client');
  // the #hosted Graph label shares the chip's rule: an unknown planner never reads "Planned by Claude"
  assert.match(studio, /\$\{hostedChip\(run\) \?\? 'Planner not recorded'\} on /);
  assert.equal(hostedChip({ proposed_by: 'claude' }), 'Planned by the domain agent');
  for (const r of [null, { proposed_by: 'builder' }, {}]) assert.equal(hostedChip(r), null);
  // only a graph handed over from app.html (hostedText) takes the hosted chip; otherwise the pinned expression decides
  assert.match(studio, /\$\('#graphChip'\)\.textContent = \(hostedText && hostedChip\(run\)\) \|\| \(run && run\.proposed_by === 'claude' && !run\.fixture && !run\.scripted \? 'Planned by the domain agent' : 'Built by our import script'\);/);
  assert.match(studio, /const given = hostedText = location\.hash === '#hosted' \? await takeGraph\(\) : null;/);
});

test('M5: the plan picker refuses files that are not a plan, before drawing them', () => {
  const plan = JSON.parse(read('tests/fixtures/run-loop/plan.json'));
  assert.equal(isPlan(plan), true);
  for (const bad of [null, {}, { needs: [] }, { needs: [{}] }, { needs: [{ sources: [{}] }] },
    { needs: [{ sources: [{ source_id: 'x', mapping: { fields: 'a' } }] }] }, { needs: Array(201).fill({ sources: [] }) }]) {
    assert.equal(isPlan(bad), false, JSON.stringify(bad)?.slice(0, 60));
  }
  assert.match(studio, /if \(!isPlan\(j\)\) throw new Error\(NOT_PLAN\)/);
  assert.match(studio, /\$\('#gateErr'\)\.textContent = err\.message === NOT_PLAN \|\| err\.message\.startsWith\('No plan'\) \? err\.message : NOT_PLAN;/);
});

test('M3: the recall label shows the walk and says it is not a label check', () => {
  assert.equal(RECALL_LABEL, 'A real FDA recall record, shown by recall number, to show the walk. Not a label check.');
  const readme = read('README.md');
  assert.ok(readme.includes(RECALL_LABEL), 'README Results 3');
  for (const f of ['README.md', 'docs/studio.html', 'docs/index.html', 'docs/js/views.js']) {
    assert.doesNotMatch(read(f), /built to catch/i, f);
  }
});

test('M1: the rail description is the next step in words; the graph path is an aria-hidden legend', () => {
  assert.match(studio, /b\.title = i === at \+ 1 \? NEXT\[name\] \|\| '' : '';/);
  assert.match(html, /<p class="step-path mono" id="stepPath" aria-hidden="true"><\/p>/);
  assert.match(studio, /\$\('#stepPath'\)\.textContent = BECAUSE\[name\] \|\| '';/);
  // every label and type the legend names is in the README's layer table
  const readme = read('README.md'), layers = readme.slice(readme.indexOf('**What the graph models:**'), readme.indexOf('**Every decision is a traversal.**'));
  for (const w of new Set(Object.values(BECAUSE).flatMap(b => b.match(/[A-Za-z_]+/g)).filter(w => w !== 'and'))) {
    assert.match(layers, new RegExp(`\\b${w}\\b`), w);
  }
  assert.match(layers, /`Need`/); assert.match(layers, /PLANNED/); assert.match(layers, /MET_BY/);
});

test('M2: focus goes to the step heading on every step change, and to the why after the switch', () => {
  for (const id of ['briefTitle', 'graphTitle', 'tasteTitle', 'profileTitle', 'readerTitle', 'studioTitle']) {
    assert.match(html, new RegExp(`<h1 id="${id}"[^>]*tabindex="-1"`), id);
  }
  assert.match(html, /<section class="why" id="why" tabindex="-1"/);
  assert.match(studio, /if \(seen && seen !== key\) sec\.querySelector\('h1'\)\.focus\(\);/);
  assert.match(studio, /state\.undoKey = key; \$\('#tryFirst'\)\.textContent = 'Undo';/); // focus stays on the pressed button, now Undo
  assert.match(studio, /if \(ev\.key === 'Escape'\) \{ renderFacts\(\); swapButton\(old, part\)\?\.focus\(\); \}/);
});

test('M7: Download the kit includes the wordmark and the product image', () => {
  const kit = studio.match(/for \(const file of (\[[^\]]+\])\)/)[1];
  const files = JSON.parse(kit.replace(/'/g, '"'));
  for (const f of ['wordmark.svg', 'product.png', 'schema.json', 'brand.md']) assert.ok(files.includes(f), f);
  for (const f of files) assert.ok(studio.includes(`'${f}': [`), `${f} has a maker`);
});

test('M8: a name with no visible character is refused by the engine and the Brief', async () => {
  const wf = await load();
  for (const bad of ['​', '​‍⁠', ' ', '  　 ', '­', '᠎']) {
    assert.throws(() => checkFact('name', bad), /Nothing was changed/, JSON.stringify(bad));
    assert.throws(() => wf.edit(US, { fact: 'name', value: bad }), /Nothing was changed/, JSON.stringify(bad));
  }
  assert.equal(checkFact('name', 'a​b'), 'a​b');
  assert.equal(checkFact('name', '\u{1F36B}'), '\u{1F36B}');
  assert.match(studio, /err = `Up to \$\{NAME_MAX\} characters on one line\.`/);
});

test('M12: brand.md prints India notes only for the India market', async () => {
  const wf = await load();
  const k = decode(NEUTRAL, wf.palettes());
  assert.doesNotMatch(brandKit(k, 'Bar', 'us').md, /India notes|FSSAI/);
  assert.match(brandKit(k, 'Bar', 'in').md, /India notes/);
  assert.match(studio, /wf\.productName\(pid\(\)\), state\.market\)/);
});

test('M13 and M6: Grow shows the hosted MCP first; a failed fetch names the file, and a new click clears it', () => {
  assert.match(studio, /mcpServers: \{ whyform: \{ url: 'https:\/\/whyform-mcp\.told-you-so\.workers\.dev\/mcp' \} \}/);
  assert.ok(studio.indexOf("whyform-mcp.told-you-so.workers.dev/mcp") < studio.indexOf("args: ['-m', 'whyform.mcp']"));
  assert.match(studio, /Could not fetch \$\{file\}\. Check your connection\./);
  assert.match(studio, /if \(d\) \{ \$\('#kitNote'\)\.textContent = ''; dl\(d\.dataset\.dl\); \}/);
});

test('M9: a saved mid-pairs Taste step reopens the pairs, not a profile', () => {
  assert.match(studio, /else if \(step === 'taste'\) startTaste\(\);/);
});

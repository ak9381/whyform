// The Build screen's end: the tray of sections Claude picked, the replayed run, and the honest timer.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { readPicks } from '../../docs/js/refgraph.js';
import { trayItems, trayRows, liftFrom, workClock, planView } from '../../docs/js/build.js';
const root = new URL('../../', import.meta.url), read = p => fs.readFileSync(new URL(p, root));

test('tray items: one per pick, in order, labelled, and no section id in any string', async () => {
  const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
  const { picks } = readPicks(wf), items = trayItems(picks);
  assert.equal(items.length, 12);
  items.forEach((it, i) => {
    assert.equal(it.label, `Section ${i + 1}: ${picks[i].pattern}, open in Relate`);
    assert.equal(it.why, picks[i].why); assert.ok(it.why.length > 0);
    assert.match(it.svg, /^<svg[^>]*viewBox="0 0 72 54"/); assert.match(it.svg, /<\/svg>$/);
  });
  const sites = new Set(picks.map(p => p.id.split(':')[0]));
  for (const s of items.flatMap(it => Object.values(it))) {
    for (const p of picks) assert.ok(!s.includes(p.id), `${p.id} in ${s.slice(0, 80)}`);
    for (const site of sites) assert.ok(!s.toLowerCase().includes(site.toLowerCase()), `${site} in ${s.slice(0, 80)}`);
  }
  assert.deepEqual(trayItems([]), []);
  assert.equal(trayItems([{ id: 'a:1', pattern: null, why: '', section: {} }])[0].label, 'Section 1, open in Relate');
});

test('tray rows: one row of twelve at 990 px, two rows of six below', () => {
  assert.deepEqual([990, 1000, 1400].map(trayRows), [1, 1, 1]);
  assert.deepEqual([989, 712, 343].map(trayRows), [2, 2, 2]);
});

test('lift: a tile starts as a dot on the Design disc and ends where the layout put it', () => {
  // stage at (400, 100), the disc at (300, 80) inside it; a 72x54 tile laid out at (420, 500)
  assert.equal(liftFrom({ left: 420, top: 500, width: 72, height: 54 }, { left: 400, top: 100 }, { x: 300, y: 80 }), 'translate(244px, -347px) scale(0.1)');
});

test('timer: the pauses taken to paint are left out, also the one still running', async () => {
  let t = 0, release;
  const now = () => t, pace = q => (q === 'wait' ? new Promise(r => { release = r; }) : undefined);
  const w = workClock(pace, now);
  assert.equal(w.step('go'), undefined); assert.equal(w.paused(), 0);
  const p = w.step('wait'); t = 1000;           // a throttled tab: the pause lasts a second
  assert.equal(w.paused(), 1000);               // counted while it runs, so the number on screen does not climb
  release(); await p; t = 1012;
  assert.equal(w.paused(), 1000);               // 12 ms of work since
  const q = w.step('wait'); t = 1016; release(); await q;
  assert.equal(w.paused(), 1004);
});

test('the replay is the real run of 10 Dec 2026 (UTC; 11 Dec IST), with its own numbers and nothing private', () => {
  const text = read('docs/data/live-run.json').toString(), d = JSON.parse(text), v = planView(d);
  assert.equal(v.chip, "Replay · domain agent plan, recorded 10 Dec 2026");
  assert.equal(v.spend, 'Opus 5.5, Sonnet 5.5 · 2 calls · $0.11');
  assert.equal(d.plan.run, 'live-20261210-203531'); assert.equal(d.brief.note, 'We make Daybreak oat snack bars. Build what our agents should know, then design our website and ads from it, within the rules.'); assert.equal(d.plan.proposed_by, 'claude');
  assert.deepEqual([d.calls.length, d.fetches.length, d.sources.length], [2, 6, 6]);
  assert.equal(d.ledger.total, Math.round(d.calls.reduce((a, c) => a + c.usd, 0) * 1e6) / 1e6);
  assert.deepEqual(Object.keys(d.fetches[0]), ['host', 'status', 'bytes']); // no url query, no body, no header
  assert.doesNotMatch(text, /sk-[a]nt|x-api-key|authorization|bearer |api[_-]key|\/Users\//i);
  const js = read('docs/js/build.js').toString();
  assert.match(js, /fetch\('data\/live-run\.json'\)/); assert.doesNotMatch(js, /sample-run/);
});

test('Build markup: Grow again, and the timer says what it counts', () => {
  const html = read('docs/show.html').toString(), sec = html.match(/<section data-screen="build".*?<\/section>/s)[0];
  assert.match(sec, /<button[^>]*id="shAgain"[^>]*>Grow again<\/button>/);
  assert.match(sec, /title="Time running the statements\. Pauses to paint are not counted\."/);
  const css = read('docs/css/show.css').toString(), b3 = css.slice(css.indexOf('/* B3 */'));
  assert.ok(css.includes('/* B3 */'));
  for (const sel of b3.match(/^[^@{}\n][^{}\n]*(?=\{)/gm) ?? []) for (const one of sel.split(',')) assert.match(one, /\[data-screen="build"\]/, one); // scoped to Build
});

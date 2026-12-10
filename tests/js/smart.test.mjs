// The smart canvas's pure parts: dial words, the gauge, the glyphs, the path lines, and the tokens' contrast.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { techDial, gauge, wire, pathLines, liveLine, counted, statusLine, diffSlots, changedLine, TEXT } from '../../docs/js/smart.js';
import { Whyform } from '../../docs/js/engine.js';
import { FAMILY, zonesOf } from '../../docs/js/map.js';
import { ratio } from '../../docs/js/palette.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));

test('techDial is the top technique the model decodes', () => {
  assert.deepEqual(techDial({ 'grid-discipline': 0.4, 'scale-contrast': 0.81, proximity: 0.1 }), { text: 'Big vs small 81%', value: 0.81, id: 'scale-contrast' });
  assert.equal(techDial({}), null);
});

test('gauge counts new nearest sections and is hot only when the pattern changed', () => {
  const base = { pattern: 'split-hero', nearest: [{ id: 'a:0' }, { id: 'b:1' }, { id: 'c:2' }] };
  assert.deepEqual(gauge(base, base), { cells: 0, hot: false });
  assert.deepEqual(gauge({ pattern: 'split-hero', nearest: [{ id: 'a:0' }, { id: 'x:1' }, { id: 'y:2' }] }, base), { cells: 2, hot: false });
  assert.deepEqual(gauge({ pattern: 'campaign-hero', nearest: [{ id: 'x:0' }, { id: 'y:1' }, { id: 'z:2' }] }, base), { cells: 3, hot: true });
  assert.deepEqual(gauge(base, undefined), { cells: 0, hot: false });
});

test('wire: five distinct glyphs, shapes only', () => {
  const fams = ['hero', 'proof', 'answer', 'offer', 'other'];
  assert.equal(new Set(fams.map(wire)).size, 5);
  for (const f of fams) assert.doesNotMatch(wire(f), /<text|<image|fill=|stroke=|#[0-9a-f]{3}/i, f);
  assert.equal(wire('nonsense'), wire('other'));
  assert.equal(FAMILY('campaign-hero'), 'hero');
});

test('pathLines: the pick line always, the taste line only when the push is above 0', () => {
  const pick = { pattern: 'campaign-hero', nearest: [{ id: 'oatly:3', site: 'oatly' }, { id: 'x:0', site: 'x' }] };
  assert.deepEqual(pathLines('hero', pick, null), ['Picked by: ring → oatly section 4 → campaign band → hero']);
  assert.equal(pathLines('hero', pick, { dim: 'signal', technique: 'scale-contrast', push: 0, sections: 9 }).length, 1);
  assert.deepEqual(pathLines('hero', pick, { dim: 'signal', technique: 'scale-contrast', push: 0.6, sections: 9 })[1],
    'Fits your taste: signal → Big vs small → 9 sections like this');
  assert.deepEqual(pathLines('hero', { pattern: 'x' }, null), []);
});

test('pathLines on the real graph: the site and section exist, and driverFor gives no line at a neutral taste', async () => {
  const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
  const pid = 'daybreak-bar-us', seen = [];
  wf.onQuery = q => seen.push(q.action);
  const design = wf.act('drag', () => wf.designAt(pid, 'allergy-parent', 0.3, 0.2));
  assert.ok(seen.length && seen.every(a => a === 'drag'));
  for (const [slot, pick] of Object.entries(design)) {
    const [line, taste] = pathLines(slot, pick, wf.driverFor(pick.pattern, pid));
    const m = line.match(/^Picked by: ring → (\S+) section (\d+) → .+ → (\w+)$/);
    assert.ok(m, line);
    assert.equal(wf.query('MATCH (:Site {id: $s})-[:HAS]->(x:Section {id: $i}) RETURN count(x) AS n', { s: m[1], i: `${m[1]}:${m[2] - 1}` })[0].n, 1, line);
    assert.equal(taste, undefined, 'no lean saved, so nothing pushes');
  }
});

test('liveLine: layout words, never rewrite', () => {
  const design = { hero: { pattern: 'campaign-hero' }, diet: { pattern: 'bento-grid' } };
  assert.equal(liveLine(['hero', 'diet'], design), '2 sections changed layout. Hero is now campaign band.');
  assert.equal(liveLine(['diet'], design), '1 section changed layout. Diet is now tile grid.');
  assert.equal(liveLine([], design), '');
});

test('copy: fixed strings, no dashes, the words a drag may use', () => {
  assert.equal(TEXT.foot, 'No language model runs in this page. The design model is ours and runs in this tab.');
  assert.equal(TEXT.nothing, 'Nothing new here. Keeping the last layout.');
  assert.equal(TEXT.error, 'Relate could not answer that drag. The page is unchanged.');
  for (const f of ['docs/js/smart.js', 'docs/css/smart.css', 'tests/smart.html']) {
    const t = read(f).toString();
    assert.doesNotMatch(t, /[\u2013\u2014]/, f);
    assert.doesNotMatch(t, /network|neural|\bdeep\b/i, f);
  }
  for (const n of [1, 3]) { assert.match(changedLine(n), /^\d+ changed$/); assert.doesNotMatch(changedLine(n), /rewrit|[\u2013\u2014]/i); } // a drag changes layout, never the words
});

test('tokens: text colours reach 4.5:1 on the canvas ground', () => {
  const css = read('docs/css/smart.css').toString(), tok = n => css.match(new RegExp(`--sc-${n}: (#[0-9a-f]{6})`))[1];
  assert.equal(tok('bg'), '#ffffff', 'a white map for the demo');
  for (const z of [0, 1, 2, 3, 4]) assert.ok(ratio(tok(`z${z}`), tok('bg')) >= 3, `zone ${z}`);
  assert.equal(new Set([0, 1, 2, 3, 4].map(z => tok(`z${z}`))).size, 5);
  const got = Object.fromEntries(['ink', 'dim', 'hot', 'ok', 'line', 'dot'].map(n => [n, ratio(tok(n), tok('bg'))]));
  for (const n of ['ink', 'dim', 'hot', 'ok']) assert.ok(got[n] >= 4.5, `${n} ${got[n]}`);
  assert.ok(ratio(tok('ink'), tok('line')) >= 4.5, 'a boxed pattern name');
});

test('designAt site lookup: anchored on the section ids it gives the old site for every id', async () => {
  const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
  const old = 'UNWIND $ids AS i MATCH (x:Site)-[:HAS]->(s:Section {id: i}) RETURN s.id AS id, x.id AS site';
  const seen = [];
  let repeats = 0;
  for (const [pid, x, y] of [['daybreak-bar-us', 0.3, 0.2], ['daybreak-bar-us', -0.9, 0.7], ['daybreak-bar', 0.6, -0.4]]) {
    wf.onQuery = q => seen.push(q);
    const design = wf.designAt(pid, 'allergy-parent', x, y);
    wf.onQuery = null;
    const now = seen.findLast(q => /Site/.test(q.text));
    assert.match(now.text, /^MATCH \(s:Section\) WHERE s\.id IN \$ids /);
    const rows = text => wf.query(text, now.params).map(r => `${r.id} ${r.site}`);
    // the old statement repeated a row when two slots shared a nearest section; designAt keys rows by id, so one is enough
    assert.deepEqual(rows(now.text).sort(), [...new Set(rows(old))].sort());
    assert.equal(rows(now.text).length, new Set(now.params.ids).size);
    repeats += now.params.ids.length - new Set(now.params.ids).size;
    for (const pick of Object.values(design)) for (const n of pick.nearest) assert.ok(n.site, n.id);
  }
  assert.ok(repeats > 0, 'at least one position has a section two slots share, the case the old statement repeated');
});

test('counted and statusLine: every statement in a frame is counted, and "no query" only when none ran', async () => {
  const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
  const hood = [];
  wf.onQuery = q => hood.push(q);
  // a visited cell whose pattern turns hot: no designAt, but driverFor is a real statement
  const drv = counted(wf, () => wf.act('drag', () => wf.driverFor('campaign-hero', 'daybreak-bar-us')));
  assert.equal(drv.queries, 1);
  assert.ok(drv.relateMs > 0);
  assert.equal(hood.length, 1, 'the hook already set still sees it');
  assert.equal(hood[0].action, 'drag');
  assert.match(statusLine({ ...drv, ms: 9 }), /^drag · 1 query · Relate \d+ ms · frame 9 ms$/);
  assert.doesNotMatch(statusLine({ ...drv, ms: 9 }), /no query/);
  const cell = counted(wf, () => wf.act('drag', () => [wf.designAt('daybreak-bar-us', 'allergy-parent', 0.3, 0.2), wf.decodeAt(0.3, 0.2, 'us')]));
  assert.equal(cell.queries, hood.length - 1);
  assert.ok(cell.queries >= 3);
  assert.match(statusLine({ ...cell, ms: 70 }), new RegExp(`^drag · ${cell.queries} queries · Relate \\d+ ms · frame 70 ms$`));
  const none = counted(wf, () => 1);
  assert.deepEqual([none.queries, none.relateMs, none.out], [0, 0, 1]);
  assert.equal(statusLine({ ...none, ms: 5.23 }), 'drag · cell kept, no query · frame 5.2 ms');
  // a redraw the host asked for carries the hood's action name, never "drag"
  assert.equal(statusLine({ queries: 2, relateMs: 3, ms: 5, action: 'open canvas' }), 'open canvas · 2 queries · Relate 3 ms · frame 5 ms');
  assert.equal(statusLine({ ...none, ms: 5.23, action: 'change reader' }), 'change reader · cell kept, no query · frame 5.2 ms');
  const src = read('docs/js/smart.js').toString();
  assert.match(src, /refresh\(\{[^}]*as = 'open canvas' \} = \{\}\)/);
  assert.match(src, /this\.acting = as;[^\n]*\n    this\.#frame\(p\[0\], p\[1\]\);\n    this\.acting = 'drag';/, 'only frames after the redraw, from the pointer or the keys, are drags');
  assert.match(src, /wf\.act\(this\.acting, \(\) => \(\{ design:/);
  assert.match(src, /statusLine\(\{ \.\.\.ran, ms, action: this\.acting \}\)/);
  assert.throws(() => counted(wf, () => { throw new Error('x'); }));
  wf.onQuery({ ms: 0 }); // still the hood's hook after a throw
  assert.equal(hood.length, cell.queries + 2);
});

test('zonesOf: the same points always give the same zones, every point has one, and a zone sits on its clump', () => {
  const clump = (cx, cy, n) => Array.from({ length: n }, (_, i) => ({ x: cx + (i % 5) * 0.01, y: cy + Math.floor(i / 5) * 0.01 }));
  const pts = [...clump(0, 0, 20), ...clump(1, 1, 20), ...clump(0, 1, 20)];
  const a = zonesOf(pts, 3), b = zonesOf(pts, 3);
  assert.deepEqual(a, b);
  assert.equal(a.own.length, pts.length);
  assert.deepEqual(a.zones.map(z => z.n).sort(), [20, 20, 20]);
  for (const [i, p] of pts.entries()) { const z = a.zones[a.own[i]]; assert.ok(Math.abs(p.x - z.x) < 0.1 && Math.abs(p.y - z.y) < 0.1); }
  for (const z of a.zones) assert.ok(z.rx > 0 && z.ry > 0);
  assert.equal(zonesOf(pts.slice(0, 2), 5).zones.length, 2, 'never more zones than points');
});

test('the ring is where the pointer is: no easing, press anywhere, a 56 px grip', () => {
  const js = read('docs/js/map.js').toString(), css = read('docs/css/smart.css').toString();
  assert.doesNotMatch(js, /\bease\b|Math\.exp/);
  assert.match(js, /addEventListener\('pointerdown', ev => \{[\s\S]{0,200}setPointerCapture[\s\S]{0,120}move\(ev\)/);
  assert.match(css, /\.dm-grip \{ r: calc\(28px \* var\(--dm-k/);
  assert.doesNotMatch(css + read('docs/css/landing.css') + read('docs/css/studio.css'), /dm-dark|dm-dial/);
});

test('diffSlots: only slots whose pattern changed, in order; nothing before a first frame', () => {
  const a = { hero: { pattern: 'p1' }, proof: { pattern: 'p2' }, faq: { pattern: 'p3' } }, b = { hero: { pattern: 'p9' }, proof: { pattern: 'p2' }, diet: { pattern: 'p4' } };
  assert.deepEqual(diffSlots(a, b, ['hero', 'proof', 'faq', 'diet']), [{ slot: 'hero', was: 'p1', now: 'p9' }]);
  assert.deepEqual(diffSlots(null, b, ['hero']), []);
});
test('changedLine: nothing at zero, a count after', () => {
  assert.equal(changedLine(0), ''); assert.equal(changedLine(1), '1 changed'); assert.equal(changedLine(3), '3 changed');
});

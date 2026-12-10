// The decision popup and the decision tray (docs/js/decide.js): the trail's rules, what a row and a detail print, and
// the honesty rules every page that uses it keeps: "You" only for a click in this browser, a recorded decision keeps
// its replay label, nothing is sent, and no page claims an owner approval that did not happen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAX, WORD, detailHtml, diffHtml, pathHtml, rowHtml, sayLine, trailAdd, trailEarlier, trailLoad, whoLine } from '../../docs/js/decide.js';
import { ownerEntry } from '../../docs/js/receipt.js';

const read = p => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const entry = (id, more = {}) => ({ id, what: 'OFF ingredients taxonomy', decision: 'approve', who: 'You', at: '2026-12-10T09:05:00Z', ...more });

test('the trail: newest first, a recorded entry is added once, bad entries are refused, and it is capped', () => {
  let list = trailAdd([], entry('a'));
  list = trailAdd(list, entry('b', { decision: 'reject' }));
  assert.deepEqual(list.map(e => e.id), ['b', 'a']);
  assert.equal(trailAdd(list, entry('a')), list); // the same id again changes nothing
  for (const bad of [null, {}, entry('c', { decision: 'approved' }), entry('c', { at: 'soon' }), entry('c', { what: 7 }), { ...entry('c'), id: 3 }]) assert.equal(trailAdd(list, bad), list);
  let long = [];
  for (let i = 0; i < MAX + 5; i++) long = trailAdd(long, entry(`e${i}`));
  assert.equal(long.length, MAX);
  assert.equal(long[0].id, `e${MAX + 4}`);
});

test('the trail in storage: a blocked or broken store gives an empty trail, and only valid entries come back', () => {
  const store = v => ({ getItem: () => v });
  assert.deepEqual(trailLoad({ getItem() { throw new Error('blocked'); } }, 'k'), []);
  for (const v of [null, 'not json', '{"a":1}', '7']) assert.deepEqual(trailLoad(store(v), 'k'), []);
  assert.deepEqual(trailLoad(store(JSON.stringify([entry('a'), { id: 'x' }, null, entry('b', { decision: 'ask' })])), 'k').map(e => e.id), ['a', 'b']);
});

test('a row and its detail: what, the decision, who and when, the reason path, and where it went; text is escaped', () => {
  const e = entry('a', { what: '<b>Badges</b>', tag: 'replay', path: ['recipe', 'whey protein', 'Badges'], before: 'Vegan.', after: 'Contains milk.', note: 'too "old"', where: 'Kept in this tab.' });
  const row = rowHtml(e), detail = detailHtml(e);
  assert.match(row, /^<li><button type="button" class="dt-row" data-id="a">/);
  assert.ok(row.includes('&lt;b&gt;Badges&lt;/b&gt;') && !row.includes('<b>Badges'));
  assert.ok(row.includes(`<span class="dt-dec approve">${WORD.approve}</span>`));
  assert.match(whoLine(e), /^You · replay · .*\d/);
  assert.ok(row.includes(pathHtml(e.path)) && detail.includes(pathHtml(e.path)));
  assert.equal(pathHtml(e.path).match(/→/g).length, 2);
  assert.match(pathHtml(e.path), /aria-label="Path: recipe, then whey protein, then Badges"/);
  assert.equal(pathHtml([]), '');
  assert.equal(pathHtml(null), '');
  assert.ok(detail.includes(diffHtml('Vegan.', 'Contains milk.')) && detail.includes('too &quot;old&quot;') && detail.includes('Kept in this tab.'));
  assert.deepEqual(Object.keys(WORD), ['approve', 'reject', 'ask', 'use']);
  assert.equal(WORD.reject, 'Set aside'); // the word used everywhere else in Whyform
});

test('honesty: a recorded owner decision keeps its replay label and is never "You"', () => {
  const e = ownerEntry({ item: 'off-data-exports', decision: 'reject', note: 'Too old.', at: '2026-12-09T09:06:00Z' });
  assert.deepEqual([e.who, e.tag, e.decision, e.note], ['Owner', 'replay, recorded 9 Dec 2026', 'reject', 'Too old.']);
  assert.equal(e.where, 'Replay · recorded 9 Dec 2026, 09:06 UTC. Read from the recorded run, not decided in this browser.');
  assert.equal(e.id, 'rec:off-data-exports:2026-12-09T09:06:00Z'); // stable: a reload does not add it twice
  const full = { ...e, what: 'OFF data exports' }; // the page adds the name it shows
  assert.equal(trailAdd(trailAdd([], full), { ...full }).length, 1);
  const app = read('docs/js/app.js');
  // only a line the recorded run marks as the owner's, with its time, enters the trail that way
  assert.match(app, /if \(MOCK\) for \(const \[item, v\] of st\.verdicts\) if \(v\.by === 'owner' && v\.at\) trail\.add\(\{ \.\.\.ownerEntry\(/);
  // the viewer's own clicks in the replay are tagged replay and say they were not sent
  assert.match(app, /\.\.\.\(MOCK \? \{ tag: 'replay' \} : \{\}\),\n    where: MOCK \? 'Replay\. Kept in this tab, not sent\.'/);
  assert.match(app, /where: MOCK \? 'Replay\. Nothing was sent and nothing loads\.' : 'Sent to Whyform\. Only approved sources load\.'/);
});

test('honesty: the tray sends nothing, writes only its own storage key, and says where the trail is kept', () => {
  const js = read('docs/js/decide.js');
  assert.doesNotMatch(js, /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|navigator\.|\b(alert|confirm|prompt)\(/);
  assert.equal(js.match(/setItem\(/g).length, 1);
  assert.match(js, /let K = `wf\.decisions\.\$\{key\}`;/);
  assert.match(js, /keep \? 'Kept in this browser\. Nothing is sent\.' : 'Kept until this page closes\. Nothing is sent\.'/);
  assert.match(js, /who: 'You', at: new Date\(\)\.toISOString\(\), \.\.\.e/); // "You" is only the default for a click made here
  // a native modal dialog: focus stays inside and Esc closes
  assert.equal(js.match(/\.showModal\(\)/g).length, 2);
  assert.doesNotMatch(js, /role="dialog"/);
});

test('honesty: every approve moment goes through the popup, and no owner approval is claimed anywhere new', () => {
  const app = read('docs/js/app.js'), studio = read('docs/js/studio.js');
  // app: a card only opens the popup; a verdict is recorded from the popup's onPick and nowhere else
  assert.match(app, /data-d="open" aria-haspopup="dialog"/);
  assert.doesNotMatch(app, /data-d="approve"|data-d="reject"|note-form/);
  assert.equal(app.match(/\bverdict\(/g).length, 3); // its definition and the popup's two calls: one source, and "Approve all"
  assert.match(app, /\$\('#loadBtn'\)\.addEventListener\('click', \(\) => \{\n(?:[^\n]*\n){1,3}  popup\(\{/); // Load approved asks first
  assert.match(app, /onPick\(d, _, from\) \{ if \(d === 'load'\) send\('approve', from\); \}/);
  // studio: the gate has no "approve all"; the claim review writes approved only through wf.approve
  const gate = studio.slice(studio.indexOf('function openGate'), studio.indexOf('function stateText'));
  assert.doesNotMatch(gate, /Approve all|'all'/);
  assert.match(studio, /keep: !DEMO \}\);/); // the demo mode keeps nothing in storage
  assert.match(studio, /where: decision === 'approve' \? 'Written to the graph in this tab: this line is approved in this wording\.' : 'Left as a draft\. Nothing was written\.'/);
  assert.match(studio, /\{ wf\.approve\(pid\(\), x\.claim\); aside\.delete\(x\.claim\); log\(x, 'approve', from\); \}/);
  // no (:Decision) node is written: the trail says where it is kept, and the graph keeps its counts
  assert.doesNotMatch(app + studio + read('docs/js/decide.js'), /:Decision\b/);
  // the Build screen's "Owner approval: not yet" is pinned in tests/test_docs.py; this work does not touch show.html
  for (const page of ['docs/app.html', 'docs/studio.html']) {
    const html = read(page);
    assert.match(html, /<link rel="stylesheet" href="css\/decide\.css">/);
    assert.match(html, /<span class="tray-at[^"]*" id="trayAt"><\/span>/);
  }
});

test('screen reader: the popup is named and described, and a decision is announced with the tray count where it can be heard', () => {
  assert.equal(sayLine(entry('a'), 1, 1), 'Approved: OFF ingredients taxonomy. 1 decision in the tray.');
  assert.equal(sayLine(entry('a', { decision: 'reject' }), 1, 3), 'Set aside: OFF ingredients taxonomy. 3 decisions in the tray.');
  assert.equal(sayLine(entry('a'), 5, 8), '5 decisions added. 8 decisions in the tray.'); // Approve all: one line, not five
  const js = read('docs/js/decide.js');
  assert.match(js, /setAttribute\('aria-labelledby', 'dcTitle'\); dlg\.setAttribute\('aria-describedby', 'dcBody'\)/);
  assert.match(js, /class="dc-body" id="dcBody"/);
  assert.match(js, /<p class="sr-only dc-live" role="status"><\/p>/); // inside the modal: the page behind it is inert
  assert.match(js, /\(dlg\?\.open \? dlg\.firstChild : live\)\.textContent = sayLine\(e, added, list\.length\)/);
  assert.match(js, /d\.querySelector\('\.dc-box'\)\?\.remove\(\);/);
  assert.match(js, /if \(b\) \{ e\.preventDefault\(\); e\.stopPropagation\(\); b\.click\(\); \}/); // S in the popup opens its note; the page's own A/S listener never sees the key // a new popup keeps the live line
  assert.match(js, /if \(!from \|\| still\(\) \|\| !to\.animate\) return bump\(\);/); // reduced motion: no fly-to
});

test('the Load popup counts what loads: an approved reference page is named apart, as the result counts it', () => {
  const js = read('docs/js/app.js');
  assert.match(js, /const loads = ok\.filter\(s => kindOf\(s\) === 'imports'\), refs = ok\.length - loads\.length;/);
  assert.match(js, /title: `Load \$\{loads\.length\} source/);
  assert.match(js, /approved for reference: nothing loads from/);
});

test('Keep it true: the Review button is not one of the line buttons (it has no path to draw)', () => {
  const js = read('docs/js/studio.js');
  assert.equal(js.match(/'\.why-list button\[data-claim\]'/g).length, 2);
  assert.doesNotMatch(js, /'\.why-list button'/);
});

test('one trail per run: a new run starts empty, earlier runs and the old shared list are kept and listed apart', () => {
  const at = h => `2026-12-11T${h}:00:00Z`;
  const store = { getItem(k) { return this[k] ?? null; },
    'wf.decisions.app': JSON.stringify([entry('old', { at: at('08') })]), // from before trails were per run
    'wf.decisions.app.run-1': JSON.stringify([entry('r1', { at: at('10') })]),
    'wf.decisions.app.run-2': JSON.stringify([entry('r2', { at: at('11') })]),
    'wf.decisions.app-replay': JSON.stringify([entry('replay')]), 'wf.decisions.studio': JSON.stringify([entry('studio')]), 'other': 'x' };
  assert.deepEqual(trailLoad(store, 'wf.decisions.app.run-3'), []);
  assert.deepEqual(trailLoad(store, 'wf.decisions.app.run-2').map(e => e.id), ['r2']);
  assert.deepEqual(trailEarlier(store, 'app.run-2').map(e => e.id), ['r1', 'old']); // newest first; never the replay's or the studio's
  assert.deepEqual(trailEarlier(store, 'app-replay'), []);
  assert.deepEqual(trailEarlier(store, 'studio'), []);
  assert.deepEqual(trailEarlier(null, 'app.x'), []);
  const app = read('docs/js/app.js'), js = read('docs/js/decide.js');
  assert.match(app, /const trailKey = \(\) => `app\.\$\{st\.id \?\? 'new'\}`;/);
  assert.match(app, /tray\(\{ key: MOCK \? 'app-replay' : trailKey\(\), mount/);
  assert.match(app, /st\.id = r\.body\.id, st\.watched = true;\n    trail\.rekey\(trailKey\(\)\);/); // a run started in this tab
  assert.doesNotMatch(js, /removeItem|\.clear\(\)/); // old keys are never deleted
});

test('the note in the popup is a textarea that grows and wraps, so a long reason is never clipped on a narrow screen', () => {
  const js = read('docs/js/decide.js'), css = read('docs/css/decide.css');
  assert.match(js, /<textarea id="dcNote" rows="1" [^>]*maxlength="200"/);
  assert.doesNotMatch(js, /<input id="dcNote"/);
  assert.match(js, /input\.style\.height = 'auto'; input\.style\.height = `\$\{input\.scrollHeight \+ 2\}px`;/);
  assert.match(js, /if \(e\.key === 'Enter' && !e\.isComposing\) \{ e\.preventDefault\(\); f\.requestSubmit\(\); \}/); // Enter still sends
  assert.match(js, /input\.value\.replace\(\/\\s\+\/g, ' '\)\.trim\(\)/); // a pasted line break never reaches the note
  assert.match(css, /\.dc-note textarea \{[^}]*min-width: 0;[^}]*resize: none;[^}]*overflow-wrap: anywhere;/);
});

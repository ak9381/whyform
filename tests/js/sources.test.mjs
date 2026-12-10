// The studio's Graph step: plan items match the Python gate, the saved run reads back as Python reads it, and labels stay true.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { CLIENT_LABEL, planItems, checkDecision, approvalsJsonl, proposedChip, runChip, decisionLine, runEvidence, mappingWords, FALLBACK, planLabel, openedLabel, sourceChip,
  gateChip, notFetched, saveText, planSha, keptDecisions, NOT_FETCHED } from '../../docs/js/sources.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const expected = JSON.parse(read('tests/golden/expected.json'));

test('sources: plan items are the gate items, in order', () => {
  const plan = JSON.parse(read('tests/fixtures/run-loop/plan.json'));
  assert.deepEqual(planItems(plan).map(x => [x.item, x.kind]), expected.plan_items);
});

test('sources: the saved run reads back from the graph as the Python engine reads it', async () => {
  const wf = await Whyform.load({ graphJson: read('tests/golden/runs.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
  assert.deepEqual(runEvidence(wf), expected.run_evidence);
});

test('sources: decisions follow the gate rules and export in its line format', () => {
  assert.throws(() => checkDecision('reject', ' '), /reason/);
  assert.throws(() => checkDecision('ask', ''), /question/);
  assert.throws(() => checkDecision('use', 'http://example.org'), /https/);
  assert.throws(() => checkDecision('maybe'), /approve/);
  assert.equal(checkDecision('use', ' https://www.fda.gov/food '), 'https://www.fda.gov/food');
  const text = approvalsJsonl([{ item: 'off', kind: 'source', decision: 'approve', at: '2026-12-09T10:00:00Z' },
    { item: 'off.mapping', kind: 'mapping', decision: 'reject', note: 'fields are wrong', at: '2026-12-09T10:01:00Z' }]);
  const lines = text.trimEnd().split('\n').map(x => JSON.parse(x));
  assert.deepEqual(Object.keys(lines[0]), ['item', 'kind', 'decision', 'by', 'via', 'at', 'note']);
  assert.deepEqual(lines.map(x => [x.via, x.by, x.note]), [['studio', 'owner', ''], ['studio', 'owner', 'fields are wrong']]);
});

test('sources: the chip follows proposed_by, and a scripted run is never owner-approved', () => {
  assert.equal(proposedChip('claude'), 'Domain agent proposed');
  assert.equal(proposedChip('builder'), 'Builder proposed');
  assert.equal(proposedChip('claude', 'hand-written responses'), 'Hand-written fixture');
  assert.equal(runChip({ proposed_by: 'claude', planned_at: '2026-12-09T08:00:00Z', scripted: false }),
    'Recorded run. Planned by the domain agent on 2026-12-09. Imported by deterministic tools. No model runs on this page.');
  assert.equal(runChip({ proposed_by: 'builder', scripted: false }), FALLBACK);
  const [run] = expected.run_evidence;
  assert.equal(run.scripted, true);
  assert.doesNotMatch(runChip(run), /Planned by (Claude|the domain agent)|Owner/);
  for (const s of run.needs.flatMap(n => n.sources)) for (const d of s.decisions) assert.doesNotMatch(decisionLine(d), /Owner/);
  assert.equal(decisionLine({ by: 'owner', kind: 'source', decision: 'approve', at: '2026-12-09T08:00:00Z' }), 'Owner approved, 2026-12-09');
  assert.equal(decisionLine({ by: 'owner', kind: 'source', decision: 'reject', note: 'old data' }), 'Rejected: old data');
  assert.match(decisionLine({ by: 'owner', kind: 'source', decision: 'use', note: 'https://x.org/' }), /^Owner pointed to this source/);
  for (const t of [FALLBACK, runChip(run), mappingWords(null)]) assert.doesNotMatch(t, /[–—]/);
});

test('sources: an opened plan is labelled by the gate.label rule, and never "Claude proposed" for a fixture or template', () => {
  // the same rule as gate.label; the site says 'domain agent' where the builder's own label says Claude
  const site = s => s.replace('by Claude', 'by the domain agent').replace('Claude', 'domain agent');
  for (const c of expected.plan_labels) assert.equal(planLabel(c.run, { proposed_by: c.proposed_by }), site(c.out), JSON.stringify(c));
  const fixture = JSON.parse(read('tests/fixtures/run-loop/run.json'));
  const plan = JSON.parse(read('tests/fixtures/run-loop/plan.json'));
  assert.equal(plan.proposed_by, 'claude');
  assert.equal(sourceChip(fixture, plan, 'claude'), 'Hand-written fixture');
  assert.equal(sourceChip({ model_calls: 2 }, { proposed_by: 'builder' }, 'builder'), 'Builder proposed');
  assert.equal(sourceChip({ model_calls: 0 }, plan, 'claude'), 'Recorded');
  assert.equal(sourceChip({ model_calls: 2 }, plan, 'claude'), 'Domain agent proposed');
  assert.equal(sourceChip(null, plan, 'claude'), 'File says: domain agent');
  assert.equal(openedLabel(null, plan), 'Plan file you opened. It says: proposed by domain agent. Not checked on this page.');
  assert.match(openedLabel(fixture, plan), /hand-written fixture/);
  assert.match(runChip({ fixture: 'x', scripted: false, proposed_by: 'claude' }), /^Hand-written fixture run, not a real domain agent run\. No model/);
});

test('sources: a plan from the owner\'s own AI client says so, the same words as gate.label', () => {
  assert.equal(CLIENT_LABEL, 'Planned by your own AI client');
  for (const run of [{}, { model_calls: 2 }, { model_calls: 2, fixture: 'x' }]) assert.equal(planLabel(run, { proposed_by: 'client' }), CLIENT_LABEL);
  assert.equal(planLabel({ scripted: true }, { proposed_by: 'client' }), `${CLIENT_LABEL}; approvals by a test script, not the owner`);
  assert.equal(proposedChip('client'), CLIENT_LABEL);
  assert.equal(sourceChip({ model_calls: 0 }, { proposed_by: 'client' }, 'client'), CLIENT_LABEL);
  assert.match(String(read('whyform/builder/gate.py')), /base = 'Planned by your own AI client'/);
});

// Task 63a: the snags of the approval dry run.
const studioJs = String(read('docs/js/studio.js'));
const food = JSON.parse(read('tests/fixtures/food-001/plan.json'));

test('gate chip: an opened Claude plan with its run.json says so; any other opened plan, and the judge path, keep the pinned chip', () => {
  const claude = { proposed_by: 'claude' };
  assert.equal(gateChip({ model_calls: 2 }, claude), 'Planned by the domain agent in a recorded run');
  for (const [run, plan] of [[null, claude], [{ model_calls: 0 }, claude], [{ model_calls: 2, fixture: 'x' }, claude], [{ model_calls: 2, scripted: true }, claude],
    [{ model_calls: 2 }, { proposed_by: 'builder' }], [{ model_calls: 2 }, { proposed_by: 'client' }]]) assert.equal(gateChip(run, plan), 'Built by our import script', JSON.stringify([run, plan]));
  // with no plan opened the pinned expression alone decides; the gate chip is painted only for an opened plan and no run
  assert.match(studioJs, /\(run && run\.proposed_by === 'claude' && !run\.fixture && !run\.scripted \? 'Planned by the domain agent' : 'Built by our import script'\);[^\n]*\n  if \(!run && gate\.plan\) \$\('#graphChip'\)\.textContent = gateChip\(gateRun\(\), gate\.plan\);/);
  assert.match(String(read('docs/studio.html')), /<p class="chip-label" id="graphChip">Built by our import script<\/p>/);
});

test('gate save: the button never approves; it names what is undecided and, after a save, that a second press downloads again', () => {
  assert.equal(saveText(16, false), 'Save. 16 items still undecided');
  assert.equal(saveText(1, false), 'Save. 1 item still undecided');
  assert.equal(saveText(0, false), 'Save approvals');
  assert.equal(saveText(3, true), 'Saved. Download again');
  assert.match(studioJs, /\$\('#gateSave'\)\.onclick = saveApprovals;/);
  assert.doesNotMatch(studioJs, /record\([^)]*'approve'|Approve the \$\{|gateApprove/); // only decide() on a row's own button records an approve
  assert.doesNotMatch(studioJs.slice(studioJs.indexOf('function paintGate'), studioJs.indexOf('function drawGraph')), /\b(confirm|alert|prompt)\(/);
});

test('gate: a source that was not fetched cannot be approved, here or in gate.py', () => {
  const srcs = food.needs.flatMap(n => n.sources);
  assert.deepEqual(srcs.filter(notFetched).map(s => s.source_id), ['fda-food-allergies', 'fda-gluten-free-labeling']);
  assert.equal(notFetched({ fetch: null }), false); // a template source has no fetch record
  assert.equal(notFetched({ fetch: { status: 'blocked', sha256: 'x' } }), true);
  assert.equal(notFetched({ fetch: { status: 200, sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' } }), true); // 0 bytes
  assert.equal(NOT_FETCHED, 'Not fetched. Nothing to approve.');
  assert.match(String(read('whyform/builder/gate.py')), /NOT_FETCHED = 'Not fetched\. Nothing to approve\.'/);
  assert.match(studioJs, /disabled: d === 'approve' && dead/); // the popup's Approve is off, and record() refuses it too
  assert.match(studioJs, /if \(decision === 'approve' && x\.kind === 'source' && notFetched\(x\.source\)\) throw new Error\(NOT_FETCHED\);/);
  assert.match(String(read('docs/js/decide.js')), /\$\{a\.disabled \? ' disabled' : ''\}/);
});

test('gate: decisions kept in the tab come back for the same plan only, by the gate rules', async () => {
  const text = String(read('tests/fixtures/food-001/plan.json'));
  assert.match(await planSha(text), /^[0-9a-f]{64}$/);
  assert.notEqual(await planSha(text), await planSha(text + ' '));
  const at = '2026-12-09T10:00:00Z';
  const kept = keptDecisions(food, [
    { item: 'off-ingredients-taxonomy', kind: 'source', decision: 'approve', note: '', at },
    { item: 'fda-food-allergies', kind: 'source', decision: 'reject', note: 'URL returns 404', at },
    { item: 'fda-gluten-free-labeling', kind: 'source', decision: 'approve', note: '', at }, // not fetched
    { item: 'not-in-this-plan', kind: 'source', decision: 'approve', note: '', at },
    { item: 'off-data-exports', kind: 'source', decision: 'reject', note: ' ', at }, // no reason
    { item: 'off-data-exports', kind: 'mapping', decision: 'approve', note: '', at }, null]); // wrong kind
  assert.deepEqual(kept.map(d => d.item), ['off-ingredients-taxonomy', 'fda-food-allergies']);
  assert.deepEqual(keptDecisions(food, null), []);
  assert.match(studioJs, /sessionStorage\.setItem\(`\$\{GATE_KEY\}\.\$\{gate\.sha\}`/);
  assert.match(studioJs, /if \(next\.plan && gate\.plan && next\.sha !== gate\.sha && gate\.decisions\.size\) gate\.pending = next;/);
});

test('gate labels: "Set aside" records "reject", a Fields row has no other source to point to, and no stray full stop', () => {
  assert.match(studioJs, /\['reject', 'Set aside'\]/);
  assert.doesNotMatch(studioJs, />Reject<|'Reject'|Rejected:/);
  assert.match(studioJs, /\.filter\(\(\[d\]\) => d !== 'use' \|\| x\.kind === 'source'\)/);
  assert.match(studioJs, /pressed: now === d/);
  assert.match(String(read('docs/js/decide.js')), /aria-pressed="\$\{a\.pressed\}"/);
  const none = food.needs.flatMap(n => n.sources).find(s => s.mapping?.tool === 'none').mapping;
  assert.equal(mappingWords({ ...none, fields: [] }), 'Tool none. Feeds no fact. Used by no line yet.');
  for (const s of food.needs.flatMap(n => n.sources)) assert.doesNotMatch(mappingWords(s.mapping), /\. \.|[\u2013\u2014]/);
  assert.match(studioJs, /const PY = 'python -m whyform\.builder';/);
  assert.equal(notFetched({ fetch: { status: '200', sha256: 'x' } }), true); // int only, as gate.py
  assert.match(studioJs, /\$\('#graphBody'\)\.after\(\$\('#tileWhyHead'\), \$\('#tileWhy'\)\);/); // today's bullets sit below an opened plan
  assert.match(studioJs, /--from ~\/Downloads\/approvals\.jsonl/);
});

test('public pages: no file under docs/ names a private folder', () => {
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(new URL(`${e.name}/`, d)) : [new URL(e.name, d)]));
  for (const f of walk(new URL('docs/', root))) assert.doesNotMatch(fs.readFileSync(f, 'latin1'), /taxonomyUIUX|\/Users\//, f.pathname);
});

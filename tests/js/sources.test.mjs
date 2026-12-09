// The studio's Graph step: plan items match the Python gate, the saved run reads back as Python reads it, and labels stay true.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { CLIENT_LABEL, planItems, checkDecision, approvalsJsonl, proposedChip, runChip, decisionLine, runEvidence, mappingWords, FALLBACK, planLabel, openedLabel, sourceChip } from '../../docs/js/sources.js';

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
  assert.equal(proposedChip('claude'), 'Claude proposed');
  assert.equal(proposedChip('builder'), 'Builder proposed');
  assert.equal(proposedChip('claude', 'hand-written responses'), 'Hand-written fixture');
  assert.equal(runChip({ proposed_by: 'claude', planned_at: '2026-12-09T08:00:00Z', scripted: false }),
    'Recorded run. Planned by Claude on 2026-12-09. Imported by deterministic tools. No model runs on this page.');
  assert.equal(runChip({ proposed_by: 'builder', scripted: false }), FALLBACK);
  const [run] = expected.run_evidence;
  assert.equal(run.scripted, true);
  assert.doesNotMatch(runChip(run), /Planned by Claude|Owner/);
  for (const s of run.needs.flatMap(n => n.sources)) for (const d of s.decisions) assert.doesNotMatch(decisionLine(d), /Owner/);
  assert.equal(decisionLine({ by: 'owner', kind: 'source', decision: 'approve', at: '2026-12-09T08:00:00Z' }), 'Owner approved, 2026-12-09');
  assert.equal(decisionLine({ by: 'owner', kind: 'source', decision: 'reject', note: 'old data' }), 'Rejected: old data');
  assert.match(decisionLine({ by: 'owner', kind: 'source', decision: 'use', note: 'https://x.org/' }), /^Owner pointed to this source/);
  for (const t of [FALLBACK, runChip(run), mappingWords(null)]) assert.doesNotMatch(t, /[–—]/);
});

test('sources: an opened plan is labelled by the gate.label rule, and never "Claude proposed" for a fixture or template', () => {
  for (const c of expected.plan_labels) assert.equal(planLabel(c.run, { proposed_by: c.proposed_by }), c.out, JSON.stringify(c));
  const fixture = JSON.parse(read('tests/fixtures/run-loop/run.json'));
  const plan = JSON.parse(read('tests/fixtures/run-loop/plan.json'));
  assert.equal(plan.proposed_by, 'claude');
  assert.equal(sourceChip(fixture, plan, 'claude'), 'Hand-written fixture');
  assert.equal(sourceChip({ model_calls: 2 }, { proposed_by: 'builder' }, 'builder'), 'Builder proposed');
  assert.equal(sourceChip({ model_calls: 0 }, plan, 'claude'), 'Recorded');
  assert.equal(sourceChip({ model_calls: 2 }, plan, 'claude'), 'Claude proposed');
  assert.equal(sourceChip(null, plan, 'claude'), 'File says: claude');
  assert.equal(openedLabel(null, plan), 'Plan file you opened. It says: proposed by claude. Not checked on this page.');
  assert.match(openedLabel(fixture, plan), /hand-written fixture/);
  assert.match(runChip({ fixture: 'x', scripted: false, proposed_by: 'claude' }), /^Hand-written fixture run, not a real Claude run\. No model/);
});

test('sources: a plan from the owner\'s own AI client says so, the same words as gate.label', () => {
  assert.equal(CLIENT_LABEL, 'Planned by your own AI client');
  for (const run of [{}, { model_calls: 2 }, { model_calls: 2, fixture: 'x' }]) assert.equal(planLabel(run, { proposed_by: 'client' }), CLIENT_LABEL);
  assert.equal(planLabel({ scripted: true }, { proposed_by: 'client' }), `${CLIENT_LABEL}; approvals by a test script, not the owner`);
  assert.equal(proposedChip('client'), CLIENT_LABEL);
  assert.equal(sourceChip({ model_calls: 0 }, { proposed_by: 'client' }, 'client'), CLIENT_LABEL);
  assert.match(String(read('whyform/builder/gate.py')), /base = 'Planned by your own AI client'/);
});

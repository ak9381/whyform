// "Replay an FDA recall" in the studio: one record by number from docs/data/recall.json, never FDA's free text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recallHtml, RECALL_LABEL } from '../../docs/js/views.js';

const read = p => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('the recall panel shows the number, class, tokens, one hop and the walk, and no FDA free text', () => {
  const r = JSON.parse(read('docs/data/recall.json'));
  const html = recallHtml(r);
  for (const s of [r.recall_number, r.classification, 'Printed ingredients we matched: cream cheese', 'One hop: nothing',
    'cream cheese -&gt; cheese -&gt; dairy -&gt; carries milk', RECALL_LABEL]) assert.ok(html.includes(s), s);
  const verbatim = new URL('../../data/sources/openfda-food-enforcement/records.json', import.meta.url); // gitignored
  if (fs.existsSync(verbatim)) {
    const src = JSON.parse(fs.readFileSync(verbatim, 'utf8')).find(x => x.recall_number === r.recall_number);
    for (const k of ['recalling_firm', 'reason_for_recall', 'product_description']) assert.ok(!html.includes(src[k]), k);
  }
  assert.ok(!/prevent|\bsafe\b/i.test(html));
});

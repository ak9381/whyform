// docs/js/cyguard.js is a copy of the worker's read-only guards: the same accept, rewrite or error for every query.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as worker from '../../worker/src/mcp.js';
import * as tab from '../../docs/js/cyguard.js';

// Every case with the answer both JS guards must give; tests/test_cyguard.py holds the Python port to the same file.
// To add a case: add {"q": ...} to the file, run this test once with WRITE_CASES=1, and read the diff.
const CASES_URL = new URL('../fixtures/cyguard-cases.json', import.meta.url);
const CASES = JSON.parse(fs.readFileSync(CASES_URL));
const QUERIES = CASES.map(c => c.q);

const answer = (guard, q) => { try { return { ok: guard(q) }; } catch (e) { return { error: e.message }; } };

test('the tab guard answers as the worker guard on every query', () => {
  assert.ok(QUERIES.length >= 20);
  const seen = { ok: 0, rewritten: 0, error: 0 };
  if (process.env.WRITE_CASES) fs.writeFileSync(CASES_URL, JSON.stringify(QUERIES.map(q => ({ q, ...answer(worker.guard, q) })), null, 1) + '\n');
  for (const [i, q] of QUERIES.entries()) {
    const w = answer(worker.guard, q);
    assert.deepEqual({ q, ...w }, CASES[i], q.slice(0, 80));
    assert.deepEqual(answer(tab.guard, q), w, q.slice(0, 80));
    seen[w.error ? 'error' : w.ok === q ? 'ok' : 'rewritten'] += 1;
  }
  assert.ok(seen.ok && seen.rewritten && seen.error, JSON.stringify(seen)); // the table covers all three outcomes
  assert.equal(answer(tab.guard, 'CREATE (n) RETURN n').error, 'read-only: CREATE is not allowed');
  assert.equal(answer(tab.guard, 'CALL db.labels()').error, 'read-only: CALL is not allowed');
});

test('the limits and the after-run messages are the worker\'s', () => {
  for (const k of ['MAX_ROWS', 'CYPHER_MS', 'MAX_QUERY', 'MAX_HOPS']) assert.equal(tab[k], worker[k], k);
  assert.deepEqual([tab.MAX_ROWS, tab.CYPHER_MS, tab.MAX_QUERY, tab.MAX_HOPS], [200, 2000, 2048, 8]);
  const rows = n => Array.from({ length: n }, (_, i) => ({ i }));
  // the worker's cypher tool on a fake engine: too many rows, then too slow (the clock is stepped, nothing waits)
  const tool = (n, slowBy = 0) => {
    const real = Date.now;
    let t = 0;
    try {
      Date.now = () => t;
      return new worker.Tools({ query: () => { t += slowBy; return rows(n); } }).cypher({ query: 'RETURN 1 AS ok' });
    } catch (e) { return e.message; } finally { Date.now = real; }
  };
  const mine = (n, ms = 0) => { try { return tab.settle(rows(n), ms); } catch (e) { return e.message; } };
  assert.equal(mine(201), tool(201));
  assert.equal(mine(201), '201 rows; at most 200. Add a LIMIT.');
  assert.equal(mine(1, 2001), tool(1, 2001));
  assert.equal(mine(1, 2001), 'the query took over 2 s; add a LIMIT or a narrower MATCH');
  assert.deepEqual(mine(200), tool(200));
});

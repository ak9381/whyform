// docs/js/cyguard.js is a copy of the worker's read-only guards: the same accept, rewrite or error for every query.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as worker from '../../worker/src/mcp.js';
import * as tab from '../../docs/js/cyguard.js';

const QUERIES = [
  'MATCH (n:Ingredient) RETURN n.id AS id', // LIMIT appended
  'MATCH (n:Ingredient) RETURN n.id AS id LIMIT 5',
  'MATCH (n:Ingredient) RETURN n.id AS id LIMIT 99999', // clamped
  'MATCH (n:Ingredient) RETURN n.id AS id LIMIT 10 + 5',
  'MATCH (n:Ingredient) RETURN n.id AS id LIMIT $n',
  'MATCH (n:Ingredient) WITH n LIMIT 5000 RETURN n.id AS id;  ',
  'CREATE (n) RETURN n',
  'MATCH (n) SET n.x = 1 RETURN n',
  'MATCH (n) DETACH DELETE n',
  'MERGE (n:X {id: 1}) RETURN n',
  'MATCH (n) REMOVE n.x RETURN n',
  'DROP INDEX embedding_loc',
  'CALL db.labels()',
  'call db.labels() yield label return label',
  'LOAD CSV FROM "x" AS r RETURN r',
  'FOREACH (x IN [1] | CREATE (:N))',
  "MATCH (n:Ingredient {id: 'CREATE'}) RETURN n.id AS id", // keywords inside strings pass
  'MATCH (n:Ingredient) WHERE n.id = "DELETE me" RETURN n.id AS id',
  'MATCH (n:Ingredient) RETURN n.id AS id // SET nothing\n',
  'MATCH (n:Ingredient) /* CALL */ RETURN n.`set` AS id',
  "MATCH (n:Ingredient) WHERE n.id CONTAINS 'LIMIT 9999' RETURN n.id AS id",
  'MATCH (a:Ingredient {id: $i})-[:IS_A*0..99]->(b) RETURN b.id AS id',
  'MATCH (a:Ingredient {id: $i})-[:IS_A*]->(b) RETURN b.id AS id',
  'MATCH (a:Ingredient {id: $i})-[:IS_A*0..8]->(b) RETURN b.id AS id',
  'MATCH (a:Ingredient {id: $i})-[:IS_A*3]->(b) RETURN b.id AS id',
  'MATCH (a {id: 1})-[:A*1..2]->(b)-[:B*1..2]->(c)-[:C*1..2]->(d) RETURN d',
  'MATCH (a:Ingredient {id: $i})-[:IS_A]->(b)<-[:IS_A]-(c) RETURN c.id AS id',
  'MATCH (a:Ingredient {id: $i})-[:IS_A]-(b) RETURN b.id AS id',
  'MATCH (a:Ingredient), (b:Allergen) RETURN a.id, b.id',
  'MATCH (a:Ingredient) RETURN a.id AS id UNION MATCH (b:Allergen) RETURN b.id AS id',
  'UNWIND range(1, 1000000) AS i RETURN i',
  'MATCH (n:Ingredient) RETURN reduce(a = 0, x IN [1, 2] | a + x) AS s',
  'UNWIND $a AS a UNWIND $b AS b RETURN a, b',
  `MATCH (n:Ingredient) WHERE n.id = '${'x'.repeat(2100)}' RETURN n.id AS id`, // over-long text
  'RETURN 1 AS ok',
  '',
];

const answer = (guard, q) => { try { return { ok: guard(q) }; } catch (e) { return { error: e.message }; } };

test('the tab guard answers as the worker guard on every query', () => {
  assert.ok(QUERIES.length >= 20);
  const seen = { ok: 0, rewritten: 0, error: 0 };
  for (const q of QUERIES) {
    const w = answer(worker.guard, q);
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

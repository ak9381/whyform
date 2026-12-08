// The hosted MCP endpoint (worker/src/mcp.js): JSON-RPC handler, read-only Cypher guard, what-if undo, limits, and
// parity with the local Python server (tests/golden/worker_mcp.json from scripts/make_worker_golden.py).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { MAX_ROWS, TOOLS, Tools, guard, handle, limiter, readOnly, slice } from '../../worker/src/mcp.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const golden = JSON.parse(read('tests/golden/worker_mcp.json'));
const tools = new Tools(await Whyform.load({ graphJson: slice(JSON.parse(read('docs/data/graph.json'))), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') }));
let n = 0;
const rpc = (method, params) => handle({ jsonrpc: '2.0', id: ++n, method, ...(params === undefined ? {} : { params }) }, () => tools);
const call = (name, args) => {
  const r = rpc('tools/call', { name, arguments: args }).result;
  return [r.isError, r.isError ? r.content[0].text : JSON.parse(r.content[0].text)];
};

test('handshake, ping, tools/list and protocol errors', () => {
  assert.equal(rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {} }).result.protocolVersion, '2025-06-18');
  assert.equal(rpc('initialize', { protocolVersion: '1900-01-01' }).result.protocolVersion, '2025-06-18');
  assert.deepEqual(rpc('ping').result, {});
  assert.deepEqual(rpc('tools/list').result.tools.map(t => t.name).sort(), ['change_recipe', 'cypher', 'edit_fact', 'grow', 'products', 'why']);
  assert.equal(rpc('nope').error.code, -32601);
  assert.equal(rpc('ping', [1]).error.code, -32602);
  assert.equal(rpc('tools/call', { name: 'approve_line', arguments: {} }).error.code, -32602); // not hosted
  assert.equal(rpc('tools/call', { name: 'edit_fact', arguments: { product: 'daybreak-bar', fact: 'savings', value: 1 } }).error.code, -32602);
  assert.equal(rpc('tools/call', { name: 'grow', arguments: { product: 'daybreak-bar', x: 1 } }).error.code, -32602);
  assert.match(call('grow', { product: 'nope' })[1], /no product 'nope'/);
});

test('the shared tools keep the local schemas; the two that write say they are what-ifs', () => {
  for (const local of golden.tools) {
    const hosted = TOOLS.find(t => t.name === local.name);
    if (!hosted) continue;
    assert.deepEqual(hosted.inputSchema, local.inputSchema, local.name);
    assert.ok(hosted.description.startsWith(local.description.replace(/\.$/, '')), local.name);
    assert.equal(hosted.description.endsWith('Hosted: what-if, not kept.'), ['edit_fact', 'change_recipe'].includes(local.name), local.name);
  }
});

test('read-only guard: writes and CALL are refused, words inside strings, names and comments are not', () => {
  for (const q of ['MATCH (n) DETACH DELETE n', 'create (:X)', "MATCH (f:Fact) set f.value = '1'", 'CALL db.labels()',
    'MATCH (n) /* x */ SET n.a = 1', 'MERGE (:A)', 'MATCH (n) REMOVE n.x', 'FOREACH (x IN [1] | CREATE (:A))', 'LOAD CSV FROM "x" AS r RETURN r',
    "RETURN 'it''s' AS a // x\nCREATE (:A)", 'DROP INDEX x']) assert.throws(() => readOnly(q), /read-only/, q);
  for (const q of ["RETURN 'CREATE' AS x", 'RETURN "set it" AS x', '// DELETE\nRETURN 1 AS x', '/* MERGE\n */ RETURN 1 AS x',
    'MATCH (n) RETURN n.`set` AS x LIMIT 1', "RETURN 'a\\'CREATE' AS x", 'MATCH (n:Settings) RETURN n LIMIT 1']) assert.doesNotThrow(() => readOnly(q), q);
  const [err, msg] = call('cypher', { query: 'MATCH (n) DETACH DELETE n' });
  assert.ok(err);
  assert.match(msg, /DELETE is not allowed/);
  assert.match(call('cypher', { query: 'MATCH (i:Ingredient) RETURN i.id AS id' })[1], new RegExp(`at most ${MAX_ROWS}`));
  assert.equal(call('cypher', { query: 'MATCH (i:Ingredient) RETURN count(i) AS n' })[1][0].n > 5000, true); // the graph is intact
});

test('cost guard: shapes that grow the shared wasm memory or run past the CPU limit are refused', () => {
  // each of these, measured in Node on this graph, grew memory past 128 MB or ran over 30 s
  for (const [q, why] of [
    ['WITH range(1,1200000) AS r RETURN size(r)', /range/],
    ['UNWIND range(1,3000) AS x UNWIND range(1,3000) AS y RETURN count(*)', /range/],
    ['MATCH (a:Recall),(b:Ingredient) WITH collect(b.id) AS l RETURN size(l) AS n', /cartesian/],
    ['MATCH (a:Recall) MATCH (b:Ingredient) RETURN count(*)', /cartesian/],
    ['MATCH (a:Ingredient)-[:IS_A*1..3]-(b) RETURN count(*) AS n', /one way/],
    ['MATCH (a:Ingredient)-[:IS_A]->(p)<-[:IS_A]-(s) RETURN count(*) AS n', /one way/],
    ['MATCH (a:Ingredient) WITH collect(a) AS l UNWIND l AS x UNWIND l AS y RETURN count(*)', /one UNWIND or IN/],
    ['MATCH (a:Ingredient) WITH collect(a.id) AS l UNWIND l AS y RETURN sum(size([x IN l | x + y])) AS n', /one UNWIND or IN/],
    ['MATCH (a:Ingredient) WITH collect(a.id) AS l RETURN reduce(s = "", x IN l | s + s) AS s', /reduce/],
    ['MATCH (a)-[:IS_A*]->(b) RETURN b', /upper bound/], ['MATCH (a)-[*2..]->(b) RETURN b', /upper bound/],
    ['MATCH (a)-[*1..9]->(b) RETURN b', /upper bound/], ['MATCH (a)-[*12]->(b) RETURN b', /upper bound/],
    ['MATCH (a)-[*1..2]->()-[*1..2]->()-[*1..2]->(b) RETURN b', /at most 2 variable-length/],
    ['RETURN 1 AS x // ' + 'x'.repeat(2100), /over 2048/],
  ]) assert.throws(() => guard(q), why, q);
  for (const q of golden.calls.filter(c => c.name === 'cypher').map(c => c.arguments.query).concat([
    'MATCH (:Ingredient {id: "en:ghee"})<-[:IS_A*1..4]-(a) RETURN a.id AS id', 'MATCH (p:Product {id: "a"}), (q:Product {id: "b"}) RETURN p, q',
    'MATCH (r:Recall)-[:LISTS]->(i:Ingredient) WITH i, count(r) AS n MATCH (i)-[:IS_A*1..8]->(a) RETURN a.id, n',
    'MATCH (cl:Claim {id: $c})-[:USES]->(f:Fact) OPTIONAL MATCH (f)-[:FROM_SOURCE]->(s:Source) RETURN f.key, collect(s.id) AS src',
    'MATCH (i:Ingredient) WHERE i.id IN $ids RETURN i.id', 'RETURN "range(" AS s'])) assert.doesNotThrow(() => guard(q), q);
  assert.equal(guard('MATCH (n) RETURN n;'), `MATCH (n) RETURN n\nLIMIT ${MAX_ROWS + 1}`); // a LIMIT is added when missing
  assert.equal(guard('MATCH (n) RETURN n LIMIT 5'), 'MATCH (n) RETURN n LIMIT 5');
  // an explicit big LIMIT, at the end or inside WITH, is clamped, and the final RETURN is always capped
  assert.equal(guard('MATCH (n) RETURN n LIMIT 1000000'), `MATCH (n) RETURN n LIMIT ${MAX_ROWS + 1}`);
  assert.equal(guard('MATCH (n) WITH n LIMIT 100000 RETURN n.id AS id'), `MATCH (n) WITH n LIMIT ${MAX_ROWS + 1} RETURN n.id AS id\nLIMIT ${MAX_ROWS + 1}`);
  assert.equal(guard('RETURN "LIMIT 9999" AS s LIMIT 3'), 'RETURN "LIMIT 9999" AS s LIMIT 3'); // text inside a string is left alone
  for (const q of ['MATCH (n) RETURN n LIMIT $n', 'MATCH (n) RETURN n LIMIT 10 * 1000']) assert.throws(() => guard(q), /plain number/, q);
  assert.throws(() => guard('MATCH (n:Fact) RETURN n.id UNION MATCH (m {id: "x"}) RETURN m.id'), /UNION/);
  assert.match(call('cypher', { query: 'MATCH (i:Ingredient) RETURN i.id AS id LIMIT 1000000' })[1], new RegExp(`at most ${MAX_ROWS}`));
  assert.match(call('cypher', { query: 'MATCH (i:Ingredient) WITH i LIMIT 100000 RETURN i.id AS id' })[1], new RegExp(`at most ${MAX_ROWS}`));
  // a name reused after WITH, or a labelled start, is a new scan, not the variable from before
  for (const q of ['MATCH (a:Recall) WITH count(a) AS c MATCH (a:Ingredient) MATCH (b:Ingredient) RETURN c',
    'MATCH (a:Recall) WITH count(*) AS c MATCH (a) RETURN c', 'UNWIND $x AS a MATCH (a:Ingredient) MATCH (b:Recall) RETURN a']) assert.throws(() => guard(q), /cartesian/, q);
});

test('a what-if never leaves the graph changed: change_recipe, edit_fact, then grow shows the base lines', () => {
  const snap = () => ['daybreak-bar', 'daybreak-bar-us'].map(p => [call('grow', { product: p })[1], tools.wf.recipe(p), tools.wf.facts(p), tools.wf.productName(p)]);
  const base = snap();
  const [, swap] = call('change_recipe', { product: 'daybreak-bar', action: 'swap', ingredient: 'en:coconut-oil', with: 'en:ghee' });
  assert.equal(swap.lines.find(l => l.claim === 'faq.allergens').after, 'Contains: milk, nuts.');
  call('change_recipe', { product: 'daybreak-bar', action: 'remove', ingredient: 'en:almond' });
  call('change_recipe', { product: 'daybreak-bar', action: 'add', ingredient: 'en:peanut', part: 'chocolate chips' });
  call('edit_fact', { product: 'daybreak-bar-us', fact: 'name', value: 'Renamed' });
  call('edit_fact', { product: 'daybreak-bar-us', fact: 'mrp', value: 10 });
  assert.ok(call('change_recipe', { product: 'daybreak-bar', action: 'swap', ingredient: 'en:coconut-oil', with: 'en:nope' })[0]); // fails, still restored
  const [bad, msg] = call('change_recipe', { product: 'daybreak-bar', action: 'swap', ingredient: 'en:pea-protein', with: 'en:whey-protein-isolate' });
  assert.ok(bad);
  assert.match(msg, /'en:pea-protein' is not in daybreak-bar\. Its ingredients: en:\S+, .*en:sea-salt/); // names the recipe to pick from
  assert.deepEqual(snap(), base);
  // the session remembers the path of its last what-if, as the local server does
  assert.deepEqual(call('why', { product: 'daybreak-bar', claim: 'faq.allergens' })[1].path, ['chocolate chips', 'en:peanut', 'faq.allergens']);
});

test('parity: ten calls give the same reply as the local Python server', async () => {
  const fresh = new Tools(await Whyform.load({ graphJson: slice(JSON.parse(read('docs/data/graph.json'))), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') }));
  for (const c of golden.calls) {
    const r = handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: c.name, arguments: c.arguments } }, () => fresh).result;
    assert.equal(r.isError, false, c.name);
    assert.deepEqual(JSON.parse(r.content[0].text), c.reply, `${c.name} ${JSON.stringify(c.arguments)}`);
  }
});

test('rate limit: a fixed window of 30 a minute per key', () => {
  const ok = limiter(30), t = 120000;
  for (let i = 0; i < 30; i++) assert.ok(ok('ip', t + i));
  assert.equal(ok('ip', t + 31), false);
  assert.ok(ok('other', t + 31));
  assert.ok(ok('ip', t + 60000));
});

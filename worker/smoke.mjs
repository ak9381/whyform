// 20 MCP calls over two sessions against a Whyform endpoint, with wall times. Exit 1 on any failure.
// node worker/smoke.mjs [url]   (default http://localhost:8787/mcp, start it with: cd worker && npx wrangler dev)
const URL_ = process.argv[2] || 'http://localhost:8787/mcp';
const H = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18' };
let n = 0, bad = 0;

async function rpc(sid, method, params = {}) {
  const t = performance.now();
  const res = await fetch(URL_, { method: 'POST', headers: sid ? { ...H, 'Mcp-Session-Id': sid } : H, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }) });
  const ms = Math.round(performance.now() - t), body = await res.json();
  return { res, body, ms };
}

async function session(tag) {
  const { res, ms } = await rpc(null, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } });
  const sid = res.headers.get('mcp-session-id');
  console.log(`${tag} initialize ${res.status} ${ms} ms`);
  await fetch(URL_, { method: 'POST', headers: { ...H, 'Mcp-Session-Id': sid }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
  return sid;
}

const calls = [
  ['tools/list', {}, b => b.result.tools.length === 6],
  ['products', {}, r => r.length === 2],
  ['why', { product: 'daybreak-bar', claim: 'faq.allergens' }, r => r.no_change_yet],
  ['change_recipe', { product: 'daybreak-bar', action: 'swap', ingredient: 'en:coconut-oil', with: 'en:ghee' }, r => r.lines.some(l => l.after === 'Contains: milk, nuts.')],
  ['why', { product: 'daybreak-bar', claim: 'faq.allergens' }, r => r.path.join('>') === 'recipe>en:ghee>en:butterfat>en:milkfat>en:dairy>faq.allergens'],
  ['grow', { product: 'daybreak-bar' }, r => Object.values(r).find(s => s['faq.allergens'])['faq.allergens'].line === 'Contains: nuts.'], // the what-if was undone
  ['edit_fact', { product: 'daybreak-bar-us', fact: 'mrp', value: 10 }, r => r.lines.length > 0],
  ['cypher', { query: 'MATCH (:Ingredient {id: $i})-[:IS_A]->(p) RETURN p.id AS id', params: { i: 'en:ghee' } }, r => r[0].id === 'en:butterfat'],
  ['cypher', { query: 'MATCH (n) DETACH DELETE n' }, null], // refused: isError
];

const times = [];
for (const tag of ['a', 'b']) {
  const sid = await session(tag);
  for (const [name, args, ok] of calls) {
    const { res, body, ms } = name === 'tools/list' ? await rpc(sid, name) : await rpc(sid, 'tools/call', { name, arguments: args });
    const r = body.result;
    const pass = res.ok && (name === 'tools/list' ? ok(body) : ok ? !r.isError && ok(JSON.parse(r.content[0].text)) : r.isError);
    bad += !pass;
    times.push(ms);
    console.log(`${tag} ${name.padEnd(13)} ${res.status} ${String(ms).padStart(5)} ms ${pass ? 'ok' : 'FAIL ' + JSON.stringify(body).slice(0, 200)}`);
  }
}
console.log(`${n} calls, ${bad} failed`);
process.exit(bad ? 1 : 0);

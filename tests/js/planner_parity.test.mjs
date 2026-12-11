// The hosted planner (app-worker/src/planner.js, plan-core.js) against the real food-001 run of the Python builder.
// The gate: fed the recorded Claude responses and fetch records, it builds the same two request bodies and the same
// plan.json bytes. Then plan-core's rules on their own. No network and no key: fetch is stubbed, env is fake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AccountsCore } from '../../app-worker/src/app.js';
import { plan, worstCase, PlanFailed, SYSTEM_NEEDS, SYSTEM_NEEDS_V1 } from '../../app-worker/src/planner.js';
import { allowed, asData, timeoutFor, TIMEOUT_MS, checkMappings, checkNeeds, excerpt, fetchRecord, pyJson, pyRepr, runFile, urlProblem, validatePlan }
  from '../../app-worker/src/plan-core.js';

const DIR = new URL('../fixtures/food-001/', import.meta.url);
const raw = p => readFileSync(new URL(p, DIR), 'utf8');
const json = p => JSON.parse(raw(p));
const INPUTS = JSON.parse(readFileSync(new URL('../../app-worker/src/food-inputs.json', import.meta.url), 'utf8'));
const ENV = { ANTHROPIC_API_KEY: 'fake-key-for-tests' };
const pad = i => String(i).padStart(3, '0');
const CALLS = [1, 2].map(i => json(`calls/${pad(i)}.json`));
const FETCHES = Array.from({ length: 10 }, (_, i) => json(`fetches/${pad(i + 1)}.json`));

// The Accounts object, holding one started run, so reserve and settle are the real ones.
class Store {
  m = new Map();
  async get(k) { return structuredClone(this.m.get(k)); }
  async put(k, v) { for (const [a, b] of Object.entries(typeof k === 'object' ? k : { [k]: v })) this.m.set(a, structuredClone(b)); }
}
async function accounts(runId) {
  const a = new AccountsCore(new Store());
  await a.addInvite('a'.repeat(64));
  assert.equal((await a.start('a'.repeat(64), '10.9.0.1', runId)).ok, true);
  return a;
}

// Replays the recorded Claude calls in order, as the Python dry run does, and keeps what was sent.
function claude(calls) {
  const sent = [];
  let i = 0;
  const http = async (url, init) => {
    sent.push({ url, init });
    const rec = calls[Math.floor(i / 2)];
    if (url.endsWith('/messages/count_tokens?beta=true')) { i++; return Response.json({ input_tokens: rec.counted_input_tokens }); }
    assert.equal(url, 'https://api.anthropic.com/v1/messages?beta=true');
    i++;
    return Response.json(rec.response);
  };
  return { http, sent };
}

// Recorded fetch records, by order, failing on a different URL as fetch.get does in a dry run.
function recorded(list) {
  let i = 0;
  return async url => { const rec = list[i++]; assert.equal(rec.url, url); return rec; };
}

test('food-001: the JS planner builds the recorded request bodies and plan.json byte for byte', async () => {
  // the writer is Python's: re-writing a recorded file gives its bytes back
  for (const p of ['calls/001.json', 'calls/002.json', 'fetches/004.json', 'plan.json']) assert.equal(runFile(json(p)), raw(p), p);

  const acc = await accounts('run-food-001'), { http, sent } = claude(CALLS);
  const out = await plan({ runId: 'food-001', builderVersion: '1', brief: json('brief.json'), inputs: INPUTS, env: ENV,
    accounts: { reserve: (id, usd) => acc.reserve('run-food-001', usd), settle: (id, usd) => acc.settle('run-food-001', usd) },
    fetch: http, get: recorded(FETCHES) });

  assert.equal(out.calls.length, 2);
  for (const [i, c] of out.calls.entries()) {
    assert.equal(pyJson(c.request, { indent: 2 }), pyJson(CALLS[i].request, { indent: 2 }), `request ${i + 1}`);
    assert.deepEqual(c.request, CALLS[i].request);
    assert.equal(c.step, CALLS[i].step);
  }
  assert.equal(runFile(out.plan), raw('plan.json'));
  assert.equal(out.fetches.length, 10);

  // wire: count body is the subset, betas go in a header, the key only in x-api-key
  const [count, create] = [JSON.parse(sent[0].init.body), JSON.parse(sent[1].init.body)];
  assert.deepEqual(Object.keys(count).sort(), ['messages', 'model', 'output_config', 'system', 'thinking']);
  assert.equal('betas' in create, false);
  assert.deepEqual(create.fallbacks, [{ model: 'claude-opus-4-8' }]);
  assert.equal(sent[1].init.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
  assert.equal(sent[1].init.headers['x-api-key'], ENV.ANTHROPIC_API_KEY);
  assert.equal(JSON.stringify(out).includes(ENV.ANTHROPIC_API_KEY), false);

  // money: the reservation and settlement match runs/ledger.jsonl for this run (0.758576 and 0.094276 for call 1)
  const run = await acc.store.get('run:run-food-001');
  assert.deepEqual(run.ledger.map(l => [l.status, l.usd]), [
    ['reserved', 0.758576], ['settled', 0.094276], ['reserved', 0.37879], ['settled', 0.050796]]);
  assert.equal(run.open, null);
});

test('a refused reservation stops the pass before the call', async () => {
  const { http, sent } = claude(CALLS);
  const err = await plan({ runId: 'r', brief: json('brief.json'), inputs: INPUTS, env: ENV, fetch: http, get: recorded(FETCHES),
    accounts: { reserve: async () => ({ ok: false, message: 'Refused: cap.' }), settle: async () => assert.fail('no settle') } })
    .catch(e => e);
  assert.ok(err instanceof PlanFailed);
  assert.equal(err.message, 'Refused: cap.');
  assert.equal(sent.length, 1); // the count only
});

test('a failed call settles at its worst case; a missing key makes no request', async () => {
  const settled = [];
  const acc = { reserve: async () => ({ ok: true }), settle: async (id, usd) => settled.push(usd) };
  const http = async url => url.includes('count_tokens') ? Response.json({ input_tokens: 100 }) : new Response('', { status: 529 });
  const err = await plan({ runId: 'r', brief: json('brief.json'), inputs: INPUTS, env: ENV, fetch: http, accounts: acc }).catch(e => e);
  assert.equal(err.message, 'The model API answered 529.');
  assert.deepEqual(settled, [worstCase('claude-opus-5-5', 100, 16000)]);
  const none = await plan({ runId: 'r', brief: json('brief.json'), inputs: INPUTS, env: {}, accounts: acc,
    fetch: async () => assert.fail('no request without a key') }).catch(e => e);
  assert.equal(none.message, 'The hosted model key is not set.');
});

test('invalid output is retried once with the reason, then fails and is kept', async () => {
  const bad = { ...CALLS[0].response, content: [{ type: 'text', text: '{"needs": [], "answers": []}' }] };
  const bodies = [];
  const http = async (url, init) => {
    if (url.includes('count_tokens')) return Response.json({ input_tokens: 10 });
    bodies.push(JSON.parse(init.body));
    return Response.json(bad);
  };
  const err = await plan({ runId: 'r', brief: json('brief.json'), inputs: INPUTS, env: ENV, fetch: http,
    accounts: { reserve: async () => ({ ok: true }), settle: async () => ({ ok: true }) } }).catch(e => e);
  assert.equal(bodies.length, 2);
  assert.match(bodies[1].messages[0].content, /Your previous answer was invalid: the plan has no needs\nPrevious answer:\n\{"needs": \[\]/);
  assert.deepEqual(err.invalid.errors, ['the plan has no needs']);
  assert.equal(err.calls.length, 2);
});

// ---- plan-core ----

test('allow-list and URL rules match fetch.py', () => {
  const ok = ['https://api.fda.gov/food/enforcement.json', 'https://www.fda.gov/food',
    'https://raw.githubusercontent.com/openfoodfacts/openfoodfacts-server/x/ingredients.txt',
    'https://github.com/openfoodfacts/openfoodfacts-server', 'https://world.openfoodfacts.org/',
    'https://wiki.openfoodfacts.org/x', 'https://schema.org/Product', 'https://api.fda.gov:443/x'];
  const bad = ['http://api.fda.gov/x', 'https://evil.com/', 'https://fda.gov.evil.com/', 'https://github.com/someone/x',
    'https://raw.githubusercontent.com/other/x', 'https://user@api.fda.gov/', 'ftp://schema.org/',
    'https://api.fda.gov:99999/', 'https://api.fda.gov:abc/', 'https://[::1/', 'https://api.fda.gov:8443/', 'https://schema.org/a b'];
  for (const u of ok) assert.equal(allowed(u), true, u);
  for (const u of bad) assert.equal(allowed(u), false, u);
  assert.equal(allowed('https://example.org/a', ['example.org']), true);
  // the same words as Python, since they reach a retry prompt
  assert.equal(urlProblem('https://api.fda.gov:8443/'), "'https://api.fda.gov:8443/' names port 8443; use the default https port");
  assert.equal(urlProblem('https://api.fda.gov:abc/'), `'https://api.fda.gov:abc/' is not a valid URL (port could not be cast to integer value as 'abc')`);
  assert.equal(urlProblem('https://[::1/'), "'https://[::1/' is not a valid URL (invalid ipv6 url)");
  assert.equal(urlProblem('https://user:pw@schema.org/'), "'https://user:pw@schema.org/' carries a user name or password");
  assert.equal(urlProblem('https:///x'), "'https:///x' has no host");
  // no "@" in the authority, even with an empty user; U+FEFF anywhere counts as a space (fetch.py says the same)
  for (const u of ['https://:@schema.org/', 'https://@schema.org/', 'https://a@b@schema.org/']) {
    assert.equal(urlProblem(u), `'${u}' carries a user name or password`);
    assert.equal(allowed(u), false, u);
  }
  assert.equal(urlProblem('https://schema.org/a@b?c=@'), null);
  for (const u of ['https://schema.org/a?q=\ufeffb', '\ufeffhttps://schema.org/a', 'https://schema.org/a\ufeff']) {
    assert.match(urlProblem(u), /(contains spaces or control characters|is not https)$/, u);
    assert.equal(allowed(u), false, u);
  }
});

// C1: urlsplit and the WHATWG parser must agree before anything is sent. The words match fetch.url_problem.
const TWO_READINGS = ['https://example.com\\.fda.gov/x', 'https://raw.githubusercontent.com/openfoodfacts/../someone/repo/x',
  'https://raw.githubusercontent.com/openfoodfacts/%2e%2e/someone/repo/x', 'https://github.com/openfoodfacts/%2E%2e/someone/x',
  'https://github.com/openfoodfacts/..%2Fsomeone/x', 'https://github.com/openfoodfacts/./x', 'https://github.com/openfoodfacts/..',
  'https://api.fda.gov/a%5c..%5cb'];
test('C1: a URL two parsers read differently is blocked and never fetched', async () => {
  let calls = 0;
  const http = async () => (calls++, new Response('x'));
  for (const u of TWO_READINGS) {
    assert.equal(allowed(u), false, u);
    assert.equal(urlProblem(u), `${pyRepr(u)} contains a backslash, an encoded dot or slash, or a dot segment`, u);
    const rec = await fetchRecord(u, [], { fetch: http });
    assert.deepEqual([rec.status, rec.bytes, rec.note === urlProblem(u)], ['blocked', 0, true], u);
  }
  assert.equal(urlProblem('https://example.com\\.fda.gov/x'), "'https://example.com\\\\.fda.gov/x' contains a backslash, an encoded dot or slash, or a dot segment");
  // not refused by the words above, but the two parsers still disagree on host or path: off the list
  assert.equal(allowed('https://schema.org\\@evil.com/'), false);
  // a host or path the WHATWG parser would rewrite: the same words as fetch.py, and no fetch (tests/test_builder_core.py has the same lists)
  for (const [list, why] of [[['https://api.fda%2egov/x', 'https://API.FDA.GOV\u3002evil.com/', 'https://caf\u00e9.fda.gov/', 'https://xn--a.fda.gov/', 'https://0x7f.1/', 'https://1.2.3/x'], 'has a host that is not plain letters, digits, dots and hyphens'],
    [['https://schema.org/caf\u00e9', 'https://schema.org/a"b', 'https://schema.org/a<b>', 'https://schema.org/a{b}', 'https://schema.org/a`b', 'https://schema.org/a^b', 'https://schema.org/a|b', 'https://github.com/openfoodfacts/[x]'], 'has a character in its path that must be percent-encoded']]) {
    for (const u of list) {
      assert.equal(urlProblem(u), `${pyRepr(u)} ${why}`, u);
      assert.equal(allowed(u, ['0x7f.1', '1.2.3']), false, u);
      assert.equal((await fetchRecord(u, [], { fetch: http })).status, 'blocked', u);
    }
  }
  assert.equal(calls, 0);
  // a redirect to such a URL is refused too
  const hop = async url => (calls++, url === 'https://schema.org/a'
    ? new Response(null, { status: 302, headers: { location: 'https://github.com/openfoodfacts/%2e%2e/someone/x' } }) : new Response('leak'));
  const moved = await fetchRecord('https://schema.org/a', [], { fetch: hop });
  assert.deepEqual([moved.status, moved.bytes, calls], ['error: URLError', 0, 1]);
  // dots in a name, an encoded character in the query and every recorded food-001 URL still pass
  for (const u of ['https://schema.org/a..b/.c', "https://schema.org/a~b_(c)'d;e=f,g+h!$&*:@", 'https://schema.org/a%20b', 'https://api.fda.gov/food/enforcement.json?search=a%2Fb', ...FETCHES.map(f => f.url)]) {
    assert.equal(urlProblem(u), null, u);
    assert.equal(allowed(u), true, u);
  }
});

function stub(routes) {
  const seen = [];
  const http = async (url, init) => {
    seen.push(url);
    assert.equal(init.method, 'GET');
    assert.equal(init.redirect, 'manual');
    const r = routes[url];
    if (!r) assert.fail(`fetched ${url}`);
    return typeof r === 'function' ? r() : r;
  };
  return { http, seen };
}

test('fetch: off the list is recorded, not fetched; redirects off the list are refused', async () => {
  const { http, seen } = stub({
    'https://schema.org/a': () => new Response(null, { status: 301, headers: { location: '/b' } }),
    'https://schema.org/b': () => new Response('hello'),
    'https://schema.org/out': () => new Response(null, { status: 302, headers: { location: 'https://evil.com/x' } }),
    'https://schema.org/gone': () => new Response('nope', { status: 404 }),
  });
  const blocked = await fetchRecord('https://evil.com/', [], { fetch: http });
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.note, 'host not on the allow-list');
  assert.equal(seen.length, 0);
  const moved = await fetchRecord('https://schema.org/a', [], { fetch: http });
  assert.deepEqual([moved.status, moved.text, moved.bytes, moved.url], [200, 'hello', 5, 'https://schema.org/a']);
  const off = await fetchRecord('https://schema.org/out', [], { fetch: http });
  assert.deepEqual([off.status, off.note, off.bytes], ['error: URLError', '', 0]);
  assert.equal(seen.includes('https://evil.com/x'), false);
  assert.equal((await fetchRecord('https://schema.org/gone', [], { fetch: http })).status, 404);
  // the empty body's hash, as hashlib gives it
  assert.equal(blocked.sha256, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
});

test('fetch: a body over 2 MB is cut and marked truncated; a network error is a status', async () => {
  const big = new Uint8Array(2 * 1024 * 1024 + 500).fill(120);
  const { http } = stub({ 'https://schema.org/big': () => new Response(big), 'https://schema.org/down': () => { throw new TypeError('network'); } });
  const r = await fetchRecord('https://schema.org/big', [], { fetch: http });
  assert.deepEqual([r.status, r.bytes, r.truncated, r.text.length], [200, 2 * 1024 * 1024, true, 2000]);
  assert.equal((await fetchRecord('https://schema.org/down', [], { fetch: http })).status, 'error: URLError');
});

test('excerpt: openFDA keeps field names and recall ids only; the bytes match Python', () => {
  const doc = { meta: { results: { total: 1 } }, results: [{
    recall_number: 'F-0001-2026', classification: 'Class I', report_date: '20260101',
    recalling_firm: 'Acme Snacks', address_1: '1 Main St', reason_for_recall: 'Undeclared milk in Acme Bar',
    product_description: 'Acme Bar 50 g, lot 123', openfda: { brand: ['Acme'] } }] };
  const e = excerpt('https://api.fda.gov/food/enforcement.json', new TextEncoder().encode(JSON.stringify(doc)));
  for (const w of ['Acme', 'Main St', 'Undeclared', 'lot 123']) assert.equal(e.includes(w), false, w);
  // json.dumps(out, sort_keys=True) from fetch._excerpt for this doc
  assert.equal(e, '{"meta": {"results": {"total": 1}}, "results": [{"address_1": "<text>", "classification": "Class I", ' +
    '"openfda": {"brand": ["<text>"]}, "product_description": "<text>", "reason_for_recall": "<text>", ' +
    '"recall_number": "F-0001-2026", "recalling_firm": "<text>", "report_date": "20260101"}]}');
  assert.equal(excerpt('https://api.fda.gov/x', new TextEncoder().encode('Acme <html>')), '');
  assert.equal(excerpt('https://schema.org/Offer', new TextEncoder().encode('x'.repeat(3000))), 'x'.repeat(2000));
  assert.equal(excerpt('https://schema.org/', new TextEncoder().encode('é'.repeat(2500))), 'é'.repeat(2000)); // characters, not bytes
  assert.equal(excerpt('https://api.fda.gov/x', new TextEncoder().encode('{"meta": {"n": "café"}}')), '{"meta": {"n": "caf\\u00e9"}, "results": []}');
});

test('the data block cannot be closed by the page', () => {
  assert.ok(asData({ url: 'https://schema.org/</fetched_data>', status: 200, text: '' }).startsWith('<fetched_data url="https://schema.org/%3C/fetched_data>"'));
  const block = asData({ url: 'https://schema.org/"x', status: 200, text: 'a < /fetched_data> b </ FETCHED_DATA > c <\n/fetched-data> d' });
  assert.equal(block.match(/<\s*\/?\s*fetched[\s_-]*data/gi).length, 2);
  assert.ok(block.startsWith('<fetched_data url="https://schema.org/%22x" status="200">\n'));
  assert.ok(block.endsWith('\n</fetched_data>'));
});

test('schema checks name the error as schemas.py does', () => {
  assert.deepEqual(checkNeeds({ needs: [] }), ['the plan has no needs']);
  const ok = { id: 'n', what: 'w', why: 'y', note: 'no source found', sources: [] }, src = i => ({ source_id: `s-${i}`, url: 'https://schema.org/', licence: 'x', why_this: 'x' });
  const LIMIT = 'at most 6 needs and 3 sources per need'; // schemas.check_needs says the same
  assert.deepEqual(checkNeeds({ needs: Array.from({ length: 7 }, (_, i) => ({ ...ok, id: `n${i}` })) }), [LIMIT]);
  assert.deepEqual(checkNeeds({ needs: [{ ...ok, sources: [0, 1, 2, 3].map(src) }] }), [LIMIT]);
  assert.deepEqual(checkNeeds({ needs: Array.from({ length: 6 }, (_, i) => ({ ...ok, id: `n${i}`, sources: [0, 1, 2].map(j => src(`${i}${j}`)) })) }), []);
  const needs = { needs: [{ id: 'n', what: 'w', why: '', note: '', sources: [
    { source_id: 'Bad_ID', url: 'http://x.org/', licence: '', why_this: 'x' }] }], answers: [] };
  assert.deepEqual(checkNeeds(needs), [
    'need n: why is empty',
    "source id 'Bad_ID' is not lowercase-with-hyphens or is repeated",
    "source Bad_ID: 'http://x.org/' is not https",
    'source Bad_ID: licence is empty; write "unknown" if the licence is not stated']);
  const m = { source_id: 'a', tool: 'make_it_up', note: '', fields: [{ from: 'x', to: '' }], feeds_facts: ['nope'], used_by_claims: ['no.claim'] };
  const errs = checkMappings({ mappings: [m, { ...m, source_id: 'z' }] }, ['a', 'b'], INPUTS);
  assert.equal(errs[0], "mapping for 'z', which is not a counted source");
  assert.equal(errs[1], "no mapping for source 'b'");
  assert.match(errs[2], /^mapping a: tool 'make_it_up' is not one of the builder tools \['fetch_off_taxonomy', /);
  assert.ok(errs.includes('mapping a: a field mapping is empty'));
  assert.ok(errs.includes("mapping a: unknown fact 'nope'"));
  assert.ok(errs.includes("mapping a: unknown claim 'no.claim'"));
  assert.deepEqual(checkMappings({}, [], INPUTS), ['no mappings list']);
  const p = json('plan.json');
  assert.deepEqual(validatePlan(p, INPUTS), []);
  p.needs[0].sources[0].counted = false;
  assert.ok(validatePlan(p, INPUTS).some(e => e.includes('counted must be True')));
});

test('pyJson writes Python json.dumps bytes', () => {
  assert.equal(pyJson({ b: [], a: { z: 1, y: 'ü' } }, { indent: 1, sort: true }), '{\n "a": {\n  "y": "ü",\n  "z": 1\n },\n "b": []\n}');
  assert.equal(pyJson({ a: ' \n"' }, { ascii: true }), '{"a": "\\u2028\\n\\""}');
});

test('redirects: one hosted pass shares a hop budget; a redirect past it is recorded with its 3xx status', async () => {
  const { http, seen } = stub({
    'https://schema.org/a': () => new Response(null, { status: 301, headers: { location: 'https://schema.org/b' } }),
    'https://schema.org/b': () => new Response(null, { status: 301, headers: { location: 'https://schema.org/c' } }),
  });
  const hops = { left: 1 };
  const rec = await fetchRecord('https://schema.org/a', [], { fetch: http, hops });
  assert.deepEqual([rec.status, rec.bytes, seen], [301, 0, ['https://schema.org/a', 'https://schema.org/b']]);
  assert.ok(hops.left <= 0);
});

test('fda.gov: the scrub follows the final host; only open.fda.gov keeps an excerpt; api.fda.gov is scrubbed', async () => {
  const record = JSON.stringify({ results: [{ recall_number: 'F-1', recalling_firm: 'Acme Snacks' }] });
  const { http } = stub({
    'https://www.fda.gov/go': () => new Response(null, { status: 302, headers: { location: 'https://api.fda.gov/food/x.json' } }),
    'https://api.fda.gov/food/x.json': () => new Response(record),
    'https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/acme': () => new Response('Acme Snacks recalls bars'),
  });
  const moved = await fetchRecord('https://www.fda.gov/go', [], { fetch: http });
  assert.equal(moved.url, 'https://www.fda.gov/go');
  assert.equal(moved.text.includes('Acme'), false);
  assert.equal(moved.text.includes('"recalling_firm": "<text>"'), true);
  const page = await fetchRecord('https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/acme', [], { fetch: http });
  assert.deepEqual([page.status, page.text, page.bytes > 0], [200, '', true]);
  const enc = s => new TextEncoder().encode(s);
  for (const u of ['https://fda.gov/x/Enforcement-Reports', 'https://www.accessdata.fda.gov/RECALL/x', 'https://www.fda.gov/food/labeling',
    'https://www.accessdata.fda.gov/scripts/ires/index.cfm?Product=1', 'https://www.fda.gov/media/12345/download']) assert.equal(excerpt(u, enc('Acme')), '', u);
  assert.equal(excerpt('https://open.fda.gov/apis/food/', enc('docs '.repeat(10))), 'docs '.repeat(10));
});

test('a failed settle stops the pass with its message', async () => {
  const { http } = claude(CALLS);
  const err = await plan({ runId: 'r', brief: json('brief.json'), inputs: INPUTS, env: ENV, fetch: http, get: recorded(FETCHES),
    accounts: { reserve: async () => ({ ok: true }), settle: async () => ({ ok: false, message: 'This run has no call reserved.' }) } })
    .catch(e => e);
  assert.ok(err instanceof PlanFailed);
  assert.equal(err.message, 'This run has no call reserved.');
});

test('needs prompt: a new run is told to keep off www.fda.gov pages; a version 1 run sends the recorded prompt', async () => {
  assert.equal(CALLS[0].request.system, SYSTEM_NEEDS_V1);
  assert.match(SYSTEM_NEEDS, /use api\.fda\.gov, or open\.fda\.gov for its documentation\. Do not propose www\.fda\.gov pages/);
  const { http, sent } = claude(CALLS);
  await plan({ runId: 'r', brief: json('brief.json'), inputs: INPUTS, env: ENV, fetch: http, get: recorded(FETCHES),
    accounts: { reserve: async () => ({ ok: true }), settle: async () => ({ ok: true }) } });
  assert.equal(JSON.parse(sent[0].init.body).system, SYSTEM_NEEDS);
});

test('the pinned GitHub raw host gets 25 s for the whole fetch; every other host keeps 10 s', () => {
  assert.equal(TIMEOUT_MS, 10_000);
  assert.equal(timeoutFor('https://raw.githubusercontent.com/openfoodfacts/openfoodfacts-server/ebb4273df717e176456c15b48099d948163df6b9/taxonomies/food/ingredients.txt'), 25_000);
  for (const u of ['https://api.fda.gov/food/enforcement.json', 'https://github.com/openfoodfacts/x', 'https://world.openfoodfacts.org/'])
    assert.equal(timeoutFor(u), 10_000, u);
});

// The planner's rules with no model call, no key and no env: the food allow-list, the fetch rules, the excerpt with
// the openFDA scrub, the <fetched_data> block, the checks on needs, mappings and plan.json, and the plan assembly.
// A port of whyform/builder/fetch.py and schemas.py and of the assembly in plan.py, byte for byte where the bytes
// reach a model request or a run file. planner.js (hosted Claude) and the MCP agent (mcp.js) both use it.

export const HOSTS = ['api.fda.gov', 'world.openfoodfacts.org', 'wiki.openfoodfacts.org', 'schema.org'];
export const HOST_SUFFIX = '.fda.gov';
export const GITHUB = { 'github.com': '/openfoodfacts/', 'raw.githubusercontent.com': '/openfoodfacts/' };
export const CAP_BYTES = 2 * 1024 * 1024;
export const TIMEOUT_MS = 10_000;
// The pinned Open Food Facts taxonomy (3.1 MB, read up to CAP_BYTES) on raw.githubusercontent.com timed out once at 10 s
// for the whole fetch; urllib's 10 s is per socket read, so the CLI never did. 25 s keeps the worst plan pass (18 fetches)
// far under a Durable Object alarm's 15 minutes.
export const SLOW_HOSTS = { 'raw.githubusercontent.com': 25_000 };
export const timeoutFor = url => SLOW_HOSTS[new URL(url).hostname] ?? TIMEOUT_MS;
export const USER_AGENT = 'whyform-builder/1.0';
export const EXCERPT = 2000;
const FDA_KEEP = ['recall_number', 'event_id', 'classification', 'report_date', 'status']; // no FDA free text, ever
const MAX_REDIRECTS = 10; // urllib's max_redirections
// One hosted plan pass, one alarm, at most 50 subrequests on the free plan. Claude: at most 4 calls (2 asks, each with
// one retry) x 2 requests (count_tokens, messages) = 8. Accounts: 4 reserves + 4 settles = 8, plus 1 finish = 9.
// Sources: at most 6 needs x 3 = 18 fetches (checkNeeds). Redirects: REDIRECT_BUDGET = 12 hops for the whole pass.
// 8 + 9 + 18 + 12 = 47, under 50. The Python CLI has no such limit and follows up to MAX_REDIRECTS per fetch.
export const REDIRECT_BUDGET = 12;
export const MAX_NEEDS = 6, MAX_SOURCES = 3;

// ---- Python's json.dumps and repr, so the bytes match the Python builder ----

// json.dumps(x, indent=indent, sort_keys=sort, ensure_ascii=ascii). Separators are Python's defaults.
// shortcut: numbers print as JS prints them (Python writes 2.0 and 1e-07 differently); the planner's files hold
// integers only, so it never shows. Upgrade if a float ever reaches a run file.
export function pyJson(x, { indent = null, sort = false, ascii = false } = {}, level = 0) {
  if (x === null || x === undefined) return 'null';
  if (typeof x === 'boolean' || typeof x === 'number') return String(x);
  if (typeof x === 'string') {
    const s = JSON.stringify(x);
    return ascii ? s.replace(/[^\x20-\x7e]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) : s;
  }
  const o = { indent, sort, ascii }, arr = Array.isArray(x);
  const keys = arr ? null : sort ? Object.keys(x).sort() : Object.keys(x);
  const items = arr ? x.map(v => pyJson(v, o, level + 1)) : keys.map(k => pyJson(k, o) + ': ' + pyJson(x[k], o, level + 1));
  const [open, close] = arr ? ['[', ']'] : ['{', '}'];
  if (!items.length) return open + close;
  if (indent === null) return open + items.join(', ') + close;
  const pad = '\n' + ' '.repeat(indent * (level + 1));
  return open + pad + items.join(',' + pad) + '\n' + ' '.repeat(indent * level) + close;
}

// runs.write_json: the bytes of every run file (plan.json, calls/NNN.json, fetches/NNN.json).
export const runFile = obj => pyJson(obj, { indent: 2 }) + '\n';

// Python repr of a string, list or None, as error messages print it.
// shortcut: non-printable means C0, DEL to NBSP and soft hyphen; Python's full Unicode printable table is wider.
export function pyRepr(x) {
  if (x === null || x === undefined) return 'None';
  if (Array.isArray(x)) return '[' + x.map(pyRepr).join(', ') + ']';
  if (typeof x !== 'string') return typeof x === 'boolean' ? (x ? 'True' : 'False') : String(x);
  const q = x.includes("'") && !x.includes('"') ? '"' : "'";
  const esc = { '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t', [q]: '\\' + q };
  return q + [...x].map(c => {
    if (esc[c]) return esc[c];
    const n = c.codePointAt(0);
    return n < 0x20 || (n >= 0x7f && n <= 0xa0) || n === 0xad ? '\\x' + n.toString(16).padStart(2, '0') : c;
  }).join('') + q;
}
const pyStr = x => (x === null || x === undefined ? 'None' : String(x));

// ---- URLs: urllib.parse.urlsplit, the parts url_problem and allowed read ----

// Throws as Python does: a bad IPv6 netloc, or a port that is not a number in 0 to 65535 (read as .port).
export function urlsplit(url) {
  url = String(url).replace(/^[\x00-\x20]+/, '').replace(/[\t\r\n]/g, '');
  let scheme = '', rest = url;
  const m = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(url);
  if (m) { scheme = m[1].toLowerCase(); rest = url.slice(m[0].length); }
  let netloc = '';
  if (rest.startsWith('//')) {
    const end = rest.slice(2).search(/[/?#]/);
    netloc = end < 0 ? rest.slice(2) : rest.slice(2, 2 + end);
    rest = end < 0 ? '' : rest.slice(2 + end);
    if (netloc.includes('[') !== netloc.includes(']')) throw new Error('Invalid IPv6 URL');
  }
  const path = rest.split(/[?#]/)[0];
  const at = netloc.lastIndexOf('@'), info = at < 0 ? null : netloc.slice(0, at), hostinfo = netloc.slice(at + 1);
  const colon = info === null ? -1 : info.indexOf(':');
  const username = info === null ? null : colon < 0 ? info : info.slice(0, colon);
  const password = colon < 0 ? null : info.slice(colon + 1);
  let host, port;
  if (hostinfo.includes('[')) {
    const br = hostinfo.slice(hostinfo.indexOf('[') + 1), close = br.indexOf(']');
    host = close < 0 ? br : br.slice(0, close);
    const after = close < 0 ? '' : br.slice(close + 1);
    port = after.includes(':') ? after.slice(after.indexOf(':') + 1) : '';
  } else {
    const c = hostinfo.indexOf(':');
    host = c < 0 ? hostinfo : hostinfo.slice(0, c);
    port = c < 0 ? '' : hostinfo.slice(c + 1);
  }
  if (port) {
    if (!/^[0-9]+$/.test(port)) throw new Error(`Port could not be cast to integer value as ${pyRepr(port)}`);
    port = Number(port);
    if (port > 65535) throw new Error('Port out of range 0-65535');
  } else port = null;
  return { scheme, host: host ? host.toLowerCase() : null, port, username, password, path };
}

// fetch.url_problem: a plain reason a URL cannot be fetched at all, or null. Never throws.
export function urlProblem(url) {
  let u;
  try { u = urlsplit(url); } catch (e) { return `${pyRepr(String(url))} is not a valid URL (${e.message.toLowerCase()})`; }
  const r = pyRepr(String(url));
  if (u.scheme !== 'https') return `${r} is not https`;
  if (!u.host) return `${r} has no host`;
  if (u.username !== null) return `${r} carries a user name or password`;
  if (u.port !== null && u.port !== 443) return `${r} names port ${u.port}; use the default https port`;
  if (/[\s\x00-\x1f]/.test(String(url))) return `${r} contains spaces or control characters`;
  // two URL parsers read these differently (urlsplit and WHATWG), so the allow-list would not bind what is sent
  if (String(url).includes('\\') || /%(2e|2f|5c)/i.test(u.path) || u.path.split('/').some(s => s === '.' || s === '..')) {
    return `${r} contains a backslash, an encoded dot or slash, or a dot segment`;
  }
  // a host or path the WHATWG parser would rewrite (the same rule as fetch.py)
  if (!/^[a-z0-9.-]+$/.test(u.host) || u.host.includes('xn--') || /(^|\.)(\d+|0x[0-9a-f]*)\.?$/.test(u.host)) {
    return `${r} has a host that is not plain letters, digits, dots and hyphens`;
  }
  if (!/^[A-Za-z0-9._~%/!$&'()*+,;=:@-]*$/.test(u.path)) return `${r} has a character in its path that must be percent-encoded`;
  return null;
}

// The URL as fetch will read it (WHATWG), or null when that reading differs from urlsplit's on host or path: the
// allow-list is decided on the same parse the HTTP client uses, and exactly this href is fetched.
function sent(url) {
  if (urlProblem(url)) return null;
  let w;
  try { w = new URL(url); } catch { return null; }
  const u = urlsplit(url);
  return w.protocol === 'https:' && w.hostname === u.host && w.pathname === (u.path || '/') ? w : null;
}

// fetch.allowed: the food pack's allow-list, plus any host the owner named.
export function allowed(url, extraHosts = []) {
  const w = sent(url), host = w?.hostname;
  if (!w) return false;
  if (Object.hasOwn(GITHUB, host)) return w.pathname.startsWith(GITHUB[host]);
  return HOSTS.includes(host) || host === 'fda.gov' || host.endsWith(HOST_SUFFIX) || extraHosts.includes(host);
}

// ---- Fetch ----

// The first n code points, as a Python slice counts them.
const head = (s, n) => { let i = 0, k = 0; for (const c of s) { if (k++ === n) return s.slice(0, i); i += c.length; } return s; };

// fetch._excerpt: the first EXCERPT characters. url is the final URL, after redirects. For api.fda.gov the record
// keeps its field names, but every value outside FDA_KEEP becomes "<text>": firms, addresses and reasons never leave
// here. open.fda.gov (the API's documentation) keeps its excerpt. Every other fda.gov page keeps nothing: recall
// pages, enforcement reports and warning letters can sit under any path there.
export function excerpt(url, bytes) {
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  let u = { host: null, path: '' };
  try { u = urlsplit(url); } catch { /* not a URL: not an fda.gov host */ }
  const host = u.host ?? '';
  if (host !== 'api.fda.gov') {
    if ((host === 'fda.gov' || host.endsWith(HOST_SUFFIX)) && host !== 'open.fda.gov') return '';
    return head(text, EXCERPT);
  }
  let doc;
  try { doc = JSON.parse(text); } catch { return ''; }
  const scrub = (x, key = null) => {
    if (Array.isArray(x)) return x.map(v => scrub(v, key));
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, scrub(v, k)]));
    return FDA_KEEP.includes(key) || key === null || typeof x !== 'string' ? x : '<text>';
  };
  const isDict = doc && typeof doc === 'object' && !Array.isArray(doc);
  const out = isDict ? { meta: doc.meta ?? null, results: (Array.isArray(doc.results) ? doc.results : []).slice(0, 1).map(r => scrub(r)) } : {};
  return head(pyJson(out, { sort: true, ascii: true }), EXCERPT);
}

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
export const nowStamp = () => new Date().toISOString().slice(0, 19) + 'Z';

// The body, at most CAP_BYTES + 1 bytes read.
async function readCapped(res) {
  const chunks = [];
  let n = 0;
  const reader = res.body?.getReader();
  while (reader && n <= CAP_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value), n += value.length;
  }
  await reader?.cancel().catch(() => {});
  const all = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) all.set(c, o), o += c.length;
  return all;
}

// fetch._live: (status, bytes, truncated, final URL). GET only, a generic user agent, redirects followed by hand and refused
// off the list, 10 s for the whole fetch (25 s from raw.githubusercontent.com: SLOW_HOSTS). Errors become a status string; nothing throws. hops: { left }, shared by every
// fetch of one hosted plan pass (REDIRECT_BUDGET); a redirect past it is recorded with its 3xx status and does not count.
// shortcut: Workers fetch asks for and decodes gzip, urllib does not, so a hosted live fetch's bytes, sha256 and
// text can differ from a CLI live fetch of the same URL; replay uses the records, so it is unaffected.
async function live(url, extraHosts, http, hops) {
  const signal = AbortSignal.timeout(timeoutFor(url)), start = url;
  try {
    for (let hop = 0; ; hop++) {
      if (!allowed(url, extraHosts)) return ['error: URLError', new Uint8Array(0), false, start]; // never send what the list did not pass
      const res = await http(sent(url).href, { method: 'GET', redirect: 'manual', headers: { 'User-Agent': USER_AGENT }, signal });
      const loc = res.headers.get('location');
      if ([301, 302, 303, 307, 308].includes(res.status) && loc && hop < MAX_REDIRECTS && (!hops || hops.left-- > 0)) {
        await res.body?.cancel().catch(() => {});
        const next = new URL(loc, url).href;
        if (!allowed(next, extraHosts)) return ['error: URLError', new Uint8Array(0), false, url];
        url = next;
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        await res.body?.cancel().catch(() => {});
        return [res.status, new Uint8Array(0), false, url];
      }
      const data = await readCapped(res);
      return [res.status, data.slice(0, CAP_BYTES), data.length > CAP_BYTES, url];
    }
  } catch (e) {
    return [`error: ${e?.name === 'TimeoutError' ? 'TimeoutError' : 'URLError'}`, new Uint8Array(0), false, start];
  }
}

// fetch.get, live: one fetch record, the shape of fetches/NNN.json. A URL off the list is recorded, not fetched.
export async function fetchRecord(url, extraHosts = [], { fetch: http = globalThis.fetch, now = nowStamp, hops = null } = {}) {
  const note = urlProblem(url) || (allowed(url, extraHosts) ? '' : 'host not on the allow-list');
  const [status, data, truncated, final] = note ? ['blocked', new Uint8Array(0), false, url] : await live(url, extraHosts, http, hops);
  return { url, at: now(), status, note, bytes: data.length, truncated,
    sha256: hex(await crypto.subtle.digest('SHA-256', data)), text: excerpt(final, data) };
}

const TAG = /<\s*\/?\s*fetched[\s_-]*data/gi; // any spacing or case of the block's own tags

// fetch.as_data: a fetched excerpt as a marked data block. The page cannot close the block early.
export function asData(rec) {
  const text = rec.text.replace(TAG, m => '&lt;' + m.slice(1));
  const url = rec.url.replaceAll('"', '%22').replaceAll('<', '%3C');
  return `<fetched_data url="${url}" status="${rec.status}">\n${text}\n</fetched_data>`;
}

// ---- Schemas (schemas.py) ----

const obj = (props, extra = {}) => ({ type: 'object', properties: props, required: Object.keys(props), additionalProperties: false, ...extra });
const STR = { type: 'string' }, STRS = { type: 'array', items: STR };

export const NEEDS_SCHEMA = obj({
  needs: { type: 'array', items: obj({
    id: STR, what: STR, why: STR, note: STR,
    sources: { type: 'array', items: obj({ source_id: STR, url: STR, licence: STR, why_this: STR }) },
  }) },
  answers: { type: 'array', items: obj({ item: STR, question: STR, answer: STR }) },
});

export const MAPPING_SCHEMA = obj({
  mappings: { type: 'array', items: obj({
    source_id: STR, tool: STR, note: STR,
    fields: { type: 'array', items: obj({ from: STR, to: STR }) },
    feeds_facts: STRS, used_by_claims: STRS,
  }) },
});

const SOURCE_ID = /^[a-z0-9][a-z0-9-]{0,60}\n?$/; // Python's $ also matches before one final newline
const NO_TOOL = 'none';
const text = x => typeof x === 'string' && x.trim() !== '';

// The planner's needs and sources.
export function checkNeeds(out) {
  const errs = [], ids = new Set(), sids = new Set();
  const needs = out && typeof out === 'object' && !Array.isArray(out) ? out.needs : null;
  if (!needs?.length) return ['the plan has no needs'];
  if (needs.length > MAX_NEEDS || needs.some(n => (n.sources ?? []).length > MAX_SOURCES)) {
    errs.push(`at most ${MAX_NEEDS} needs and ${MAX_SOURCES} sources per need`);
  }
  for (const n of needs) {
    if (!text(n.id) || ids.has(n.id)) errs.push(`need id ${pyRepr(n.id)} is empty or repeated`);
    ids.add(n.id);
    for (const k of ['what', 'why']) if (!text(n[k])) errs.push(`need ${pyStr(n.id)}: ${k} is empty`);
    if (!n.sources?.length && !text(n.note)) errs.push(`need ${pyStr(n.id)}: no source and no note; say "no source found"`);
    for (const s of n.sources ?? []) {
      const sid = s.source_id ?? '';
      if (!SOURCE_ID.test(sid || '') || sids.has(sid)) errs.push(`source id ${pyRepr(sid)} is not lowercase-with-hyphens or is repeated`);
      sids.add(sid);
      const problem = urlProblem(s.url ?? '');
      if (problem) errs.push(`source ${pyStr(sid)}: ${problem}`);
      for (const k of ['licence', 'why_this']) {
        if (!text(s[k])) errs.push(`source ${pyStr(sid)}: ${k} is empty; write "unknown" if the licence is not stated`);
      }
    }
  }
  return errs;
}

// ctx: { tools, facts, claims } of the domain pack (app-worker/src/food-inputs.json).
export function checkMapping(m, where, ctx) {
  const errs = [], tools = ctx.tools.map(t => t.name);
  if (m.tool === NO_TOOL) {
    if (m.fields?.length || !text(m.note)) errs.push(`${where}: tool "none" needs no fields and a note, for example "no tool for this source"`);
  } else if (!tools.includes(m.tool)) errs.push(`${where}: tool ${pyRepr(m.tool)} is not one of the builder tools ${pyRepr(tools)}`);
  for (const f of m.fields ?? []) if (!(text(f.from) && text(f.to))) errs.push(`${where}: a field mapping is empty`);
  const claims = ctx.claims.map(c => c.id);
  for (const f of m.feeds_facts ?? []) if (!ctx.facts.includes(f)) errs.push(`${where}: unknown fact ${pyRepr(f)}`);
  for (const c of m.used_by_claims ?? []) if (!claims.includes(c)) errs.push(`${where}: unknown claim ${pyRepr(c)}`);
  return errs;
}

export function checkMappings(out, countedIds, ctx) {
  if (!out || typeof out !== 'object' || !Array.isArray(out.mappings)) return ['no mappings list'];
  const got = out.mappings.map(m => m.source_id);
  const errs = got.filter(s => !countedIds.includes(s)).map(s => `mapping for ${pyRepr(s)}, which is not a counted source`);
  errs.push(...countedIds.filter(s => !got.includes(s)).map(s => `no mapping for source ${pyRepr(s)}`));
  // shortcut: Python walks set(got), whose order is a hash order; the messages match, their order may not
  errs.push(...[...new Set(got)].filter(s => got.filter(g => g === s).length > 1).map(s => `two mappings for source ${pyRepr(s)}`));
  for (const m of out.mappings) errs.push(...checkMapping(m, `mapping ${pyStr(m.source_id)}`, ctx));
  return errs;
}

// schemas.validate_plan: every error in a plan.json. An empty list means valid.
export function validatePlan(p, ctx) {
  const errs = checkNeeds(p), by = x => ['claude', 'builder', 'client'].includes(x); // client: the user's own AI client (MCP)
  if (!by(p.proposed_by)) errs.push('proposed_by must be claude, builder or client');
  for (const n of p.needs ?? []) {
    if (!by(n.proposed_by)) errs.push(`need ${pyStr(n.id)}: proposed_by missing`);
    for (const s of n.sources ?? []) {
      const sid = pyStr(s.source_id), f = s.fetch, ok = f === null || f === undefined || f.status === 200;
      if (s.counted !== ok) errs.push(`source ${sid}: counted must be ${ok ? 'True' : 'False'} (a source counts only if its URL returned 200)`);
      if (!by(s.proposed_by) || typeof s.reused !== 'boolean') errs.push(`source ${sid}: proposed_by or reused missing`);
      const m = s.mapping;
      if (m === null || m === undefined) {
        if (s.counted) errs.push(`source ${sid}: a counted source needs a mapping`);
        continue;
      }
      if (!s.counted) errs.push(`source ${sid}: a source that did not return 200 cannot have a mapping`);
      if (!by(m.proposed_by)) errs.push(`source ${sid}: mapping proposed_by missing`);
      errs.push(...checkMapping(m, `source ${sid}`, ctx));
    }
  }
  return errs;
}

// ---- Plan assembly (plan.py) ----

// plan._feedback: the owner's reject, use and ask lines, for a revise pass.
export const feedbackOf = approvalLines => approvalLines.filter(x => x.decision !== 'approve')
  .map(x => ({ item: x.item, kind: x.kind, decision: x.decision, note: x.note }));

// Hosts the owner named in a "use" line: fetched in this pass as if on the list.
export function ownerHosts(feedback) {
  const hosts = new Set();
  for (const f of feedback) {
    if (f.decision !== 'use') continue;
    try { const h = urlsplit(f.note).host; if (h) hosts.add(h); } catch { /* not a URL */ }
  }
  return [...hosts].sort();
}

// The previous plan as the planner sees it on a revise pass: only what it wrote itself and the owner saw.
export const previousPlanOf = plan => plan.needs.map(n => ({ id: n.id, what: n.what, why: n.why,
  sources: n.sources.map(s => ({ source_id: s.source_id, url: s.url, licence: s.licence })) }));

// Sources whose URL returned 200, with their need.
export const countedSources = (needs, fetched) => needs.needs.flatMap(n => n.sources
  .filter(s => fetched.get(s.url).status === 200).map(s => ({ ...s, need: n.id, what: n.what })));

// plan.json from the two passes. fetched: url -> fetch record; records: url -> "fetches/NNN.json";
// mappings: source_id -> mapping. by: 'claude' (hosted planner) or 'client' (MCP). Throws the errors of validatePlan.
export function assemblePlan({ run, domain, needs, needsModel, mappings, mappingModel, fetched, records, approved = [], ctx, by = 'claude' }) {
  const source = s => {
    const rec = fetched.get(s.url), ok = rec.status === 200, m = mappings.get(s.source_id);
    return { source_id: s.source_id, url: s.url, licence: s.licence, why_this: s.why_this,
      reused: approved.some(a => a.url === s.url), proposed_by: by,
      fetch: { status: rec.status, record: records.get(s.url) ?? null, sha256: rec.sha256 },
      counted: ok,
      mapping: ok && m ? { tool: m.tool, fields: m.fields, feeds_facts: m.feeds_facts, used_by_claims: m.used_by_claims,
        note: m.note, proposed_by: by } : null };
  };
  const p = { run, domain, proposed_by: by, models: { needs: needsModel, mapping: mappingModel },
    needs: needs.needs.map(n => ({ id: n.id, what: n.what, why: n.why, note: n.note, proposed_by: by,
      sources: n.sources.map(source) })),
    answers: needs.answers };
  const errs = validatePlan(p, ctx);
  if (errs.length) throw Object.assign(new Error(errs.join('; ')), { invalid: { step: 'plan', errors: errs, output: p } });
  return p;
}

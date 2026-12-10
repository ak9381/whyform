// whyform-app, the hosted API. The front Worker checks the origin, the body size, the invite code and Turnstile, then
// talks to one Accounts object (codes, caps, ledger, rate limits, kill switch) and one Run object per run (run.js).
// A hosted run is read with the invite code that started it; an MCP run with its access token or approval secret.
// Free of Cloudflare imports, so Node tests drive it with a fake env. Logs carry the method, route, run id and status
// only: never the brief, the plan, a code or a header.

// PROD-PLAN section 3. Money is counted in micro dollars so sums stay exact.
export const CAPS = {
  totalUsd: 20, dayUsd: 5, dayRuns: 40, runUsd: 2.5,
  codeUsd: 5, codeRuns: 10, codeDayRuns: 3,
  active: 3, codeActive: 1,
  callsPerMinute: 30, failsPerIpHour: 5, startsPerIpDay: 20,
  revisesPerRun: 1, asksPerRun: 3, askChars: 200, mcpFetches: 18, mcpSubmits: 3, // for the Run object (run.js)
  field: 80, note: 600,
  // MCP agent (mcp.js, PROD-PLAN 2b). keyPerMinute: page polls with an MCP key (one GET every 3 s, plus posts).
  mcpIpDayRuns: 5, mcpDayRuns: 100, mcpIpActive: 1, mcpIpPerMinute: 30, keyPerMinute: 60, seenPerMinute: 30,
  mcpIdleMs: 20 * 60 * 1000, marks: 1000, markMs: 15 * 60 * 1000,
  ipDayRequests: 1800, // isolateLimit, below
};

// The free plan allows 100,000 Durable Object requests a day for everyone. Worst case for one address in a day:
// every request that reaches an object makes at most 5 object requests (an MCP tool call: mcpGate, locked, access,
// mcpCall, then the Run method; a hosted start: auth, start, init, cancel). ipDayRequests 1,800 x 5 = 9,000. Its
// hosted plan passes add at most 20 starts x 2 passes x 9 Accounts calls = 360. 9,360, under 10,000.
// ping, tools/list, initialize without a connect code, notifications and a cached /api/health make none.
// shortcut: counts live in each isolate's memory, so an address spread over N isolates gets N times this; upgrade to
// the Workers Rate Limiting binding if it is on the free plan.
const hits = new Map();
export function isolateLimit(key, max, windowMs, now = Date.now()) {
  const w = Math.floor(now / windowMs), c = hits.get(key);
  if (!c && hits.size >= 10000) hits.delete(hits.keys().next().value); // drop the oldest, not everyone's counts
  if (!c || c.w !== w) return hits.set(key, { w, n: 1 }), true;
  return ++c.n <= max;
}
// The key every per-address limit counts on: an IPv6 address by its /64 (one home line owns all 2^64 of them), an
// IPv4 address as it is.
export function addrKey(ip) {
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.toLowerCase().split('%')[0].split('::');
  const h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : 8 - h.length - t.length - (ip.includes('.') ? 1 : 0); // a dotted tail is two groups
  return [...h, ...Array(Math.max(0, zeros)).fill('0'), ...t].slice(0, 4).map(g => g.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
export const OVER_DAY = 'This address has made too many requests today. Try again after midnight UTC.';
const HEALTH_MS = 30_000;
let health = { at: -Infinity, body: null }; // per isolate: at most one Accounts read per 30 s
export const MAX_BODY = 64 * 1024;
// shortcut: a run that never calls finish() frees its slot after an hour; Task 56 calls finish() when a run ends
export const ACTIVE_MS = 60 * 60 * 1000;
export const ORIGIN = 'https://whyform.pages.dev', DEV_ORIGIN = 'http://localhost:8790';
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, HASH = /^[0-9a-f]{64}$/;
const BRIEF_FIELDS = ['domain', 'market', 'sells', 'note', 'example_product'], BRIEF_NEEDS = ['domain', 'market', 'sells', 'note'];

const PAUSED = 'Hosted runs are paused.';
export const MCP_PAUSED = 'Whyform runs are paused. Try again later.';
const USED_UP = "Today's hosted runs are used up. Try after midnight UTC, or open the recorded run.";
const BAD_CODE = 'That invite code is not valid.';
const HUMAN_FAILED = 'The human check failed. Reload the page and try again.';
export const NO_RUN = 'Run not found.';

export const sha256 = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
  .map(b => b.toString(16).padStart(2, '0')).join('');
const micro = usd => Math.round(usd * 1e6), usd = m => `$${(m / 1e6).toFixed(2)}`;
export const OK = { ok: true };
export const no = (status, message, extra = {}) => ({ ok: false, status, message, ...extra });
const dayOf = now => new Date(now).toISOString().slice(0, 10);
const toMidnight = now => 86400 - Math.floor(now / 1000) % 86400;
const prune = (active, now) => { for (const [id, at] of Object.entries(active)) if (now - at >= ACTIVE_MS) delete active[id]; return Object.keys(active); };

// The one object that holds every code, cap, counter and ledger line. Keys: global, code:<sha256>, run:<id>, ip:<ip>.
// Its methods are called over Durable Object RPC: by the front Worker, and by the planner and the Run object
// (reserve before each model call, settle after, finish when the run ends).
export class AccountsCore {
  constructor(store, now = Date.now) {
    // marks: connect codes seen on initialize; lastCall: an MCP run's last tool call. Both in memory only.
    Object.assign(this, { store, now, calls: new Map(), marks: new Map(), lastCall: new Map() });
  }

  async global() {
    const g = (await this.store.get('global')) ?? { paused: false, usd: 0, day: '', dayUsd: 0, dayRuns: 0, active: {} }, d = dayOf(this.now());
    return g.day === d ? g : { ...g, day: d, dayUsd: 0, dayRuns: 0, mcpRuns: 0 };
  }

  async ip(ip) {
    const now = this.now(), h = Math.floor(now / 3600000), d = dayOf(now), r = (await this.store.get(`ip:${ip}`)) ?? {};
    return { h, fails: r.h === h ? r.fails : 0, d, starts: r.d === d ? r.starts : 0 };
  }

  async status() {
    return { paused: (await this.global()).paused };
  }

  // An address with 5 wrong codes (or admin tokens) this clock hour is locked until the next hour.
  async locked(ip) {
    const r = await this.ip(ip);
    return r.fails >= CAPS.failsPerIpHour ? no(429, 'Too many wrong codes from this address. Try again in an hour.', { retry: (r.h + 1) * 3600 - Math.floor(this.now() / 1000) }) : OK;
  }

  // hash is null for a missing or malformed code. Checks the address lock, the code, the per-code call rate and,
  // when runId is given, that this code started that run.
  async auth(hash, ip, runId) {
    const now = this.now(), r = await this.ip(ip), lock = await this.locked(ip);
    if (!lock.ok) return lock;
    if (!hash || !(await this.store.get(`code:${hash}`))) {
      await this.store.put(`ip:${ip}`, { ...r, fails: r.fails + 1 });
      return no(401, BAD_CODE);
    }
    if (!this.limit(hash, CAPS.callsPerMinute).ok) return no(429, `At most ${CAPS.callsPerMinute} calls a minute per code.`, { retry: 60 });
    if (runId && (await this.store.get(`run:${runId}`))?.code !== hash) return no(404, NO_RUN);
    return OK;
  }

  // At most `max` calls in this clock minute for `key` (callers prefix their keys).
  // shortcut: the per-minute count lives in this object's memory and resets if it is evicted; fine at these rates
  limit(key, max) {
    const w = Math.floor(this.now() / 60000), c = this.calls.get(key);
    if (!c && this.calls.size >= 10000) this.calls.delete(this.calls.keys().next().value); // the oldest, not everyone's
    if (!c || c.w !== w) this.calls.set(key, { w, n: 1 });
    else if (++c.n > max) return no(429, `At most ${max} calls a minute. Wait a minute and try again.`, { retry: 60 });
    return OK;
  }

  // ---- MCP agent (mcp.js): no code, no money. Keys: mcpip:<ip>, run:<id> = { mcp: ip } ----

  // A tool call, or an initialize with a connect code (mcp.js answers other methods itself): 30 a minute per
  // address, the kill switch for tool calls, and on initialize the connect line's mark (seen: the SHA-256 of the page's connect code, when the client's URL carries one).
  // shortcut: marks live in this object's memory (at most 1,000, oldest dropped, 15 minutes); if the object restarts
  // a mark is lost and the page's line just keeps waiting. Never written to storage: the route has no auth.
  async mcpGate(ip, tool, seen) {
    const lim = this.limit(`mcpip:${ip}`, CAPS.mcpIpPerMinute);
    if (!lim.ok) return lim;
    if (seen && HASH.test(seen)) {
      this.marks.delete(seen);
      if (this.marks.size >= CAPS.marks) this.marks.delete(this.marks.keys().next().value);
      this.marks.set(seen, this.now());
    }
    if (tool && (await this.global()).paused) return no(503, MCP_PAUSED);
    return OK;
  }

  // After the run key checks out: 30 tool calls a minute per run, and the run counts as active from now.
  // shortcut: lastCall is in memory; after a restart an open run's idle time counts from its start (frees sooner)
  mcpCall(runId) {
    const lim = this.limit(`mcp:${runId}`, CAPS.callsPerMinute);
    if (lim.ok) {
      if (this.lastCall.size > 10000) this.lastCall.clear();
      this.lastCall.set(runId, this.now());
    }
    return lim;
  }

  // start_run: 5 runs per address a day, 100 a day in all, 1 open per address. Nothing is spent, so no money caps.
  async mcpStart(ip, runId) {
    const now = this.now(), g = await this.global(), d = dayOf(now), r = (await this.store.get(`mcpip:${ip}`)) ?? {};
    if (g.paused) return no(503, MCP_PAUSED);
    const mine = { d, runs: r.d === d ? r.runs : 0, active: r.active ?? {} };
    for (const [id, at] of Object.entries(mine.active)) if (now - Math.max(at, this.lastCall.get(id) ?? 0) >= CAPS.mcpIdleMs) delete mine.active[id];
    if (Object.keys(mine.active).length >= CAPS.mcpIpActive) {
      return no(409, 'A run from this address is still open. Finish it (a human approves it), delete it, or leave it 20 minutes with no tool call.');
    }
    if (mine.runs >= CAPS.mcpIpDayRuns) return no(429, `At most ${CAPS.mcpIpDayRuns} runs a day from one address. Try again after midnight UTC.`, { retry: toMidnight(now) });
    if ((g.mcpRuns ?? 0) >= CAPS.mcpDayRuns) return no(429, `Today's ${CAPS.mcpDayRuns} runs are used up. Try again after midnight UTC.`, { retry: toMidnight(now) });
    mine.runs++, mine.active[runId] = now, g.mcpRuns = (g.mcpRuns ?? 0) + 1;
    await this.store.put({ global: g, [`mcpip:${ip}`]: mine, [`run:${runId}`]: { mcp: ip, at: new Date(now).toISOString() } });
    return OK;
  }

  // GET /api/mcp/seen: has a call carrying this connect code arrived? Read once, then forgotten.
  async seen(hash, ip) {
    const lim = this.limit(`seen:${ip}`, CAPS.seenPerMinute);
    if (!lim.ok) return lim;
    const at = this.marks.get(hash), hit = at !== undefined && this.now() - at < CAPS.markMs;
    this.marks.delete(hash);
    return { ok: true, seen: hit };
  }

  // A new run, after auth and Turnstile. It needs room for its whole $2.50 cap in the code, daily and total pools.
  async start(hash, ip, runId) {
    const now = this.now(), g = await this.global(), r = await this.ip(ip), code = await this.store.get(`code:${hash}`), room = micro(CAPS.runUsd);
    if (g.paused) return no(503, PAUSED);
    if (!code) return no(401, BAD_CODE);
    if (r.starts >= CAPS.startsPerIpDay) return no(429, `At most ${CAPS.startsPerIpDay} run starts a day from one address. Try again after midnight UTC.`, { retry: toMidnight(now) });
    const mine = prune(code.active, now);
    if (mine.length >= CAPS.codeActive) return no(409, 'You have a run in progress. Open it.', { run: mine[0] });
    if (prune(g.active, now).length >= CAPS.active) return no(429, 'Three hosted runs are in progress. Try again in a few minutes.', { retry: 60 });
    if (code.day !== g.day) Object.assign(code, { day: g.day, dayRuns: 0 });
    if (code.runs >= CAPS.codeRuns) return no(403, `This invite code has used its ${CAPS.codeRuns} runs.`);
    if (code.dayRuns >= CAPS.codeDayRuns) return no(429, `This invite code has used its ${CAPS.codeDayRuns} runs for today. Try after midnight UTC.`, { retry: toMidnight(now) });
    if (code.usd + room > micro(CAPS.codeUsd)) return no(403, `This invite code has used its $${CAPS.codeUsd} budget.`);
    if (g.usd + room > micro(CAPS.totalUsd)) return no(503, 'The hosted pool is used up. Open the recorded run.');
    if (g.dayRuns >= CAPS.dayRuns || g.dayUsd + room > micro(CAPS.dayUsd)) return no(429, USED_UP, { retry: toMidnight(now) });
    code.active[runId] = g.active[runId] = now;
    code.runs++, code.dayRuns++, g.dayRuns++;
    await this.store.put({
      global: g, [`code:${hash}`]: code, [`ip:${ip}`]: { ...r, starts: r.starts + 1 },
      [`run:${runId}`]: { code: hash, at: new Date(now).toISOString(), usd: 0, open: null, ledger: [] },
    });
    return OK;
  }

  // Before each model call: the call's worst case. Refused if it would pass the run, code, daily or total cap.
  // One open reservation per run; it counts at its worst case until settled.
  async reserve(runId, usdWorstCase) {
    if (!(Number.isFinite(usdWorstCase) && usdWorstCase > 0)) return no(400, 'A reservation needs a positive dollar amount.');
    const g = await this.global(), run = await this.store.get(`run:${runId}`);
    if (!run) return no(404, NO_RUN);
    if (g.paused) return no(503, PAUSED);
    if (run.open) return no(409, 'This run already has a call reserved. Settle it first.');
    const code = await this.store.get(`code:${run.code}`), u = micro(usdWorstCase);
    for (const [spent, cap, name] of [[run.usd, CAPS.runUsd, 'run'], [code.usd, CAPS.codeUsd, 'code'], [g.dayUsd, CAPS.dayUsd, 'daily'], [g.usd, CAPS.totalUsd, 'total']]) {
      if (spent + u > micro(cap)) return no(402, `Refused: this call could cost ${usd(u)} and the ${name} cap is ${usd(micro(cap))} (${usd(spent)} spent).`);
    }
    run.open = { usd: u, day: g.day };
    run.usd += u, code.usd += u, g.usd += u, g.dayUsd += u;
    run.ledger.push({ at: new Date(this.now()).toISOString(), status: 'reserved', usd: u / 1e6 });
    await this.store.put({ global: g, [`code:${run.code}`]: code, [`run:${runId}`]: run });
    return OK;
  }

  // After the call: replace the open worst case with the real cost. The cost is clamped to the reservation, so the
  // caps hold; an overage (a bug, since max_retries is 0) is logged as a number.
  async settle(runId, usdActual) {
    if (!(Number.isFinite(usdActual) && usdActual >= 0)) return no(400, 'A settlement needs a dollar amount of zero or more.');
    const g = await this.global(), run = await this.store.get(`run:${runId}`);
    if (!run) return no(404, NO_RUN);
    if (!run.open) return no(409, 'This run has no call reserved.');
    const real = Math.min(micro(usdActual), run.open.usd), code = await this.store.get(`code:${run.code}`), delta = real - run.open.usd;
    if (micro(usdActual) > real) console.log(JSON.stringify({ m: 'settle', run: runId, overUsd: (micro(usdActual) - real) / 1e6 }));
    run.usd += delta, code.usd += delta, g.usd += delta;
    if (run.open.day === g.day) g.dayUsd += delta; // a call reserved yesterday stays on yesterday
    run.open = null;
    run.ledger.push({ at: new Date(this.now()).toISOString(), status: 'settled', usd: real / 1e6 });
    await this.store.put({ global: g, [`code:${run.code}`]: code, [`run:${runId}`]: run });
    return OK;
  }

  // The run ended (complete, failed or deleted): its code and the system get the slot back.
  async finish(runId) {
    const g = await this.global(), run = await this.store.get(`run:${runId}`);
    if (!run) return no(404, NO_RUN);
    if (run.mcp) { // an MCP run frees its address's slot
      const r = await this.store.get(`mcpip:${run.mcp}`);
      if (r) delete r.active[runId], await this.store.put(`mcpip:${run.mcp}`, r);
      return OK;
    }
    const code = await this.store.get(`code:${run.code}`);
    delete g.active[runId], delete code.active[runId];
    await this.store.put({ global: g, [`code:${run.code}`]: code });
    return OK;
  }

  // The Run object could not be created right after start(): undo what start() counted.
  async cancel(runId, ip) {
    const g = await this.global(), run = await this.store.get(`run:${runId}`);
    if (!run) return no(404, NO_RUN);
    const code = await this.store.get(`code:${run.code}`), r = await this.ip(ip);
    delete g.active[runId], delete code.active[runId];
    code.runs--, code.dayRuns--, g.dayRuns--;
    await this.store.put({ global: g, [`code:${run.code}`]: code, [`ip:${ip}`]: { ...r, starts: Math.max(0, r.starts - 1) } });
    await this.store.delete(`run:${runId}`);
    return OK;
  }

  async addInvite(hash) {
    if (!HASH.test(hash)) return no(400, 'Send the SHA-256 of the code as 64 hex characters.');
    if (await this.store.get(`code:${hash}`)) return no(409, 'That code is already stored.');
    await this.store.put(`code:${hash}`, { created: new Date(this.now()).toISOString(), usd: 0, runs: 0, day: '', dayRuns: 0, active: {} });
    return OK;
  }

  async setPaused(paused) {
    await this.store.put('global', { ...(await this.global()), paused });
    return OK;
  }
}

export function checkBrief(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return 'Send a brief.';
  const extra = Object.keys(b).find(k => !BRIEF_FIELDS.includes(k));
  if (extra) return `The brief has an unknown field: ${extra.slice(0, 40)}.`;
  for (const k of BRIEF_NEEDS) if (typeof b[k] !== 'string' || !b[k].trim()) return `The brief needs a ${k}.`;
  if ('example_product' in b && typeof b.example_product !== 'string') return 'The brief needs example_product as text.';
  if (b.note.length > CAPS.note) return `Keep the note under ${CAPS.note} characters.`;
  const long = BRIEF_FIELDS.find(k => k !== 'note' && b[k]?.length > CAPS.field);
  if (long) return `Keep the ${long} field under ${CAPS.field} characters.`;
  if (b.domain !== 'food') return 'Only the food domain runs here for now.';
  return null;
}

async function turnstile(token, secret, ip, hosts) {
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  const form = new FormData();
  form.append('secret', secret), form.append('response', token), form.append('remoteip', ip);
  try {
    const j = await (await fetch(SITEVERIFY, { method: 'POST', body: form })).json();
    return j.success === true && hosts.includes(j.hostname);
  } catch {
    return false;
  }
}

// The body, read as a stream and dropped past `max` bytes whatever Content-Length says. null when too big.
export async function readBody(req, max = MAX_BODY) {
  if (!req.body) return '';
  const reader = req.body.getReader(), parts = [];
  let size = 0;
  for (let r; !(r = await reader.read()).done;) {
    size += r.value.byteLength;
    if (size > max) return reader.cancel(), null;
    parts.push(r.value);
  }
  const all = new Uint8Array(size);
  parts.reduce((at, p) => (all.set(p, at), at + p.byteLength), 0);
  return new TextDecoder().decode(all);
}

export const app = {
  async fetch(req, env) {
    const url = new URL(req.url), origin = req.headers.get('origin'), from = req.headers.get('cf-connecting-ip') || 'local', ip = addrKey(from);
    // DEV (wrangler dev only): any localhost port may call, e.g. docs/ served on 8101
    const allowed = origin === ORIGIN || (!!env.DEV && /^http:\/\/localhost:\d+$/.test(origin ?? ''));
    const cors = { Vary: 'Origin', ...(allowed ? {
      'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '600',
    } : {}) };
    const m = /^\/api\/runs\/([^/]+)(?:\/(approvals|graph))?$/.exec(url.pathname), runId = m && UUID.test(m[1]) ? m[1] : null;
    const send = (status, body, headers = {}) => {
      console.log(JSON.stringify({ m: req.method, route: m ? `runs/${m[2] ?? ':id'}` : url.pathname.slice(0, 40), run: runId, status }));
      if (typeof body === 'string') return new Response(body, { status, headers: { ...cors, 'Content-Type': 'application/json', ...headers } }); // JSON text as is
      return body === null ? new Response(null, { status, headers: { ...cors, ...headers } }) : Response.json(body, { status, headers: { ...cors, ...headers } });
    };
    const fail = r => send(r.status, { error: r.message, ...(r.run ? { run: r.run } : {}) }, r.retry ? { 'Retry-After': String(r.retry) } : {});
    const accounts = env.ACCOUNTS.get(env.ACCOUNTS.idFromName('accounts'));
    // DEV: Cloudflare's always-pass test secret answers with the hostname example.com
    const human = token => turnstile(token, env.TURNSTILE_SECRET, from, env.DEV ? ['whyform.pages.dev', 'localhost', 'example.com'] : ['whyform.pages.dev']);
    const body = async () => {
      if (Number(req.headers.get('content-length')) > MAX_BODY) return no(413, `Request over ${MAX_BODY / 1024} KB.`);
      const text = await readBody(req);
      if (text === null) return no(413, `Request over ${MAX_BODY / 1024} KB.`);
      try {
        const v = JSON.parse(text);
        return v && typeof v === 'object' && !Array.isArray(v) ? { ok: true, v } : no(400, 'Send one JSON object.');
      } catch {
        return no(400, 'Send one JSON object.');
      }
    };

    if (origin !== null && !allowed) return send(403, { error: 'This origin may not call the Whyform API.' });
    if (req.method === 'OPTIONS') return send(204, null);
    if (url.pathname === '/api/health' && req.method === 'GET') {
      if (Date.now() - health.at >= HEALTH_MS) health = { at: Date.now(), body: { ok: true, ...(await accounts.status()) } };
      return send(200, health.body);
    }
    if (!isolateLimit(`day:${ip}`, CAPS.ipDayRequests, 86400000)) return send(429, { error: OVER_DAY }, { 'Retry-After': String(toMidnight(Date.now())) });

    if (url.pathname.startsWith('/api/admin/')) {
      if (!env.ADMIN_TOKEN) return send(404, { error: 'Not found.' });
      const lock = await accounts.locked(ip); // before the compare, so a locked address cannot keep guessing
      if (!lock.ok) return fail(lock);
      const given = (req.headers.get('authorization') ?? '').replace(/^Bearer /, '');
      if (await sha256(given) !== await sha256(env.ADMIN_TOKEN)) return fail(await accounts.auth(null, ip)); // counts as a wrong code
      if (req.method !== 'POST') return send(405, { error: 'Use POST.' }, { Allow: 'POST' });
      const b = await body();
      if (!b.ok) return fail(b);
      if (url.pathname === '/api/admin/invites') {
        const r = await accounts.addInvite(b.v.hash);
        return r.ok ? send(201, { ok: true }) : fail(r);
      }
      if (url.pathname === '/api/admin/pause') {
        if (typeof b.v.paused !== 'boolean') return send(400, { error: 'Send {"paused": true} or {"paused": false}.' });
        await accounts.setPaused(b.v.paused);
        health.at = -Infinity; // this isolate's health shows the change at once; others within 30 s
        return send(200, { ok: true, paused: b.v.paused });
      }
      return send(404, { error: 'Not found.' });
    }

    // The connect line on app.html: did a call carrying this page's connect code reach /mcp? Says nothing else.
    if (url.pathname === '/api/mcp/seen' && req.method === 'GET') {
      const c = url.searchParams.get('c') ?? '';
      if (!/^[0-9a-f]{32}$/.test(c)) return send(400, { error: 'Send c, the 32 hex connect code.' });
      const r = await accounts.seen(await sha256(c), ip);
      return r.ok ? send(200, { seen: r.seen }) : fail(r);
    }

    const isStart = url.pathname === '/api/runs';
    if (!isStart && !runId) return send(404, { error: 'Not found.' });
    const bearer = req.headers.get('authorization') ?? '', code = /^Bearer ([0-9a-f]{32})$/.exec(bearer)?.[1];
    const key = runId && /^Bearer ([0-9a-f]{64})$/.exec(bearer)?.[1]; // an MCP run's access token or approval secret
    let role = null;
    if (key) {
      const lock = await accounts.locked(ip);
      if (!lock.ok) return fail(lock);
      const r = await env.RUN.get(env.RUN.idFromName(runId)).access(key);
      if (!r.ok) return await accounts.auth(null, ip), fail(r); // counts as a wrong code
      const lim = await accounts.limit(`key:${r.role}:${runId}`, CAPS.keyPerMinute); // the agent cannot starve its human's page
      if (!lim.ok) return fail(lim);
      role = r.role;
    } else {
      const a = await accounts.auth(code ? await sha256(code) : null, ip, runId);
      if (!a.ok) return fail(a);
    }

    if (isStart) {
      if (req.method !== 'POST') return send(405, { error: 'Use POST.' }, { Allow: 'POST' });
      const b = await body();
      if (!b.ok) return fail(b);
      const bad = checkBrief(b.v.brief);
      if (bad) return send(400, { error: bad });
      if (!env.TURNSTILE_SECRET) return send(503, { error: 'The human check is not set up yet.' });
      if (!(await human(b.v.turnstile))) return send(403, { error: HUMAN_FAILED });
      const hash = await sha256(code), id = crypto.randomUUID(), s = await accounts.start(hash, ip, id);
      if (!s.ok) return fail(s);
      const made = await env.RUN.get(env.RUN.idFromName(id)).init(id, b.v.brief).catch(() => no(500, 'The run could not be created. Try again.'));
      if (!made.ok) return await accounts.cancel(id, ip), fail(made);
      return send(201, { id });
    }

    const run = env.RUN.get(env.RUN.idFromName(runId)), only = (method, allow) => req.method === method || send(405, { error: `Use ${allow}.` }, { Allow: allow });
    if (m[2] === 'graph') {
      const ok = only('GET', 'GET');
      if (ok !== true) return ok;
      const r = await run.graph(); // a string from the Run object: this Worker passes it on without parsing it
      return r.ok ? send(200, r.text, { 'Cache-Control': 'no-store' }) : fail(r);
    }
    if (m[2] === 'approvals') {
      const ok = only('POST', 'POST');
      if (ok !== true) return ok;
      const b = await body();
      if (!b.ok) return fail(b);
      if (role === 'token') return send(403, { error: 'Approvals need the approval link, not the agent key.' });
      if (role === 'secret') { // an MCP run: the person who opened the approval link passes Turnstile on each post
        if (!env.TURNSTILE_SECRET) return send(503, { error: 'The human check is not set up yet.' });
        if (!(await human(b.v.turnstile))) return send(403, { error: HUMAN_FAILED });
      }
      const { turnstile: _, ...decisions } = b.v;
      const r = await run.approve(decisions);
      return r.ok ? send(200, r) : fail(r);
    }
    if (req.method === 'GET') {
      const r = await run.get();
      return r.ok ? send(200, r.run) : fail(r);
    }
    if (req.method === 'DELETE') {
      await run.wipe();
      await accounts.finish(runId); // a hosted run's code slot, or an MCP run's address slot
      return send(204, null);
    }
    return send(405, { error: 'Use GET or DELETE.' }, { Allow: 'GET, DELETE' });
  },
};

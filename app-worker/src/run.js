// One run, one Durable Object. Its storage keys are the file names the Python CLI writes in runs/<id>/, so a later
// receipts export unpacks as is: run.json, brief.json, plan.json (plan.vN.json, plan.invalid.json), approvals.jsonl
// (a list of lines, append only), calls/NNN.json, fetches/NNN.json, ledger.jsonl (this run's lines). One more key,
// meta, holds progress events, counters and the MCP key hashes.
// A hosted run plans on an alarm and spends through the Accounts object. An MCP run (Task 60) makes no model call and
// spends nothing: the client's model fetches through recordFetch and sends its plan to submitPlan, which runs
// plan-core's checks. Logs carry the method, run id, step, state and cost only.
import { CAPS, MAX_BODY, NO_RUN, no, sha256 } from './app.js';
import { MAPPING_SCHEMA, NEEDS_SCHEMA, asData, assemblePlan, checkMappings, checkNeeds, countedSources, fetchRecord, runFile }
  from './plan-core.js';
import { BUILDER_VERSION, PRICES, PlanFailed, plan as hostedPlan } from './planner.js';
import INPUTS from './food-inputs.json' with { type: 'json' };
import { COUNTS_DIFFER, HOSTED_CHECK, importRun, merge, runRows, serial, summary } from './load.js';

export const STATES = ['new', 'planning', 'planned', 'approved', 'imported', 'complete', 'failed'];
export const MCP_BY = 'client model via MCP';
const DECISIONS = ['approve', 'reject', 'use', 'ask'];
export const NO_USE = 'Naming a new source is not open yet. Reject with a reason instead.'; // PROD-PLAN 3: no owner-named hosts on Friday
const OPEN = ['new', 'planning', 'planned']; // an MCP run still takes fetches and plans
const NOT_FETCHED = 'Not fetched. Nothing to approve.'; // gate.py and the studio refuse the same approve with the same words
const EMPTY_SHA = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
// gate.unfetched: a recorded fetch that did not return 2xx, or returned 0 bytes
const notFetched = f => Boolean(f) && (!(Number.isInteger(f.status) && f.status >= 200 && f.status < 300) || f.sha256 === EMPTY_SHA);
const MAX_LINES = 200; // approvals.jsonl is one stored value and every poll returns it
const LOAD_STOPPED = 'Loading stopped before it finished. Your approvals are saved. Start a new run.';
const pad = n => String(n).padStart(3, '0');
const round6 = x => Math.round(x * 1e6) / 1e6;
const planSha = p => sha256(runFile(p)); // of the plan.json bytes the CLI would write
const randomHex = bytes => [...crypto.getRandomValues(new Uint8Array(bytes))].map(b => b.toString(16).padStart(2, '0')).join('');

// ledger.spent: settled dollars, plus the worst case of every reservation never settled.
export function spent(lines) {
  const settled = new Set(lines.filter(x => x.status === 'settled').map(x => x.id));
  return round6(lines.reduce((sum, x) => sum + (x.status === 'settled' || !settled.has(x.id) ? x.usd : 0), 0));
}

// The part of spent() that is a worst case still held for a call in flight (a reservation with no settled line).
export function held(lines) {
  const settled = new Set(lines.filter(x => x.status === 'settled').map(x => x.id));
  return round6(lines.reduce((sum, x) => sum + (x.status === 'reserved' && !settled.has(x.id) ? x.usd : 0), 0));
}

// A fetch event names the host it read, so the page can hang it on the graph before the plan lands.
export function fetchEvent(url, status) {
  let h = '';
  try { h = new URL(url).host.replace(/^www\./, ''); } catch { /* not a URL */ }
  return { text: status === 200 ? `Read ${h}.` : `${h} did not answer (${status}). Not used.`, host: h, status };
}

// gate.items: every (item, kind) the owner can decide on.
export const planItems = p => p.needs.flatMap(n => n.sources.flatMap(s =>
  [[s.source_id, 'source'], ...(s.mapping ? [[`${s.source_id}.mapping`, 'mapping']] : [])]));

// gate.parse, as plain sentences.
function decisionProblem(decision, note) {
  if (!DECISIONS.includes(decision)) return 'Each decision is approve, reject, use or ask.';
  if (decision === 'reject' && !note) return 'A reject needs a reason.';
  if (decision === 'ask' && !note) return 'An ask needs a question.';
  if (decision === 'use') return NO_USE; // the CLI still takes use lines; the hosted planner does not fetch owner hosts
  return null;
}

// The shape structured output enforces on the hosted planner: types, required keys, no extra keys.
function fits(v, s, at, errs) {
  if (errs.length >= 20) return errs;
  if (s.type === 'string') { if (typeof v !== 'string') errs.push(`${at} must be text`); }
  else if (s.type === 'array') {
    if (!Array.isArray(v)) errs.push(`${at} must be a list`);
    else v.forEach((x, i) => fits(x, s.items, `${at}[${i}]`, errs));
  } else if (!v || typeof v !== 'object' || Array.isArray(v)) errs.push(`${at} must be an object`);
  else {
    for (const k of Object.keys(v)) if (!(k in s.properties)) errs.push(`${at}.${k.slice(0, 40)} is not a field`);
    for (const k of s.required) k in v ? fits(v[k], s.properties[k], `${at}.${k}`, errs) : errs.push(`${at}.${k} is missing`);
  }
  return errs;
}

export class RunCore {
  // accounts: the Accounts object (reserve, settle, finish). fetch: HTTP for Claude and the sources. record: one URL
  // to a fetch record (tests pass recorded ones).
  // slices: { manifest, texts, wasm } for the hosted import (index.js binds the bundled files; tests read them).
  constructor(store, { env = {}, accounts = null, fetch = (...a) => globalThis.fetch(...a), record = fetchRecord, now = Date.now, slices = null } = {}) {
    Object.assign(this, { store, env, accounts, http: fetch, record, now, slices, inflight: new Set(), loading: null });
  }

  stamp() { return new Date(this.now()).toISOString().slice(0, 19) + 'Z'; } // runs.now()

  async note(step, text, extra = {}) {
    const meta = await this.store.get('meta');
    if (!meta) return; // wiped while a step ran
    meta.events.push({ at: this.stamp(), step, text, ...extra });
    await this.store.put('meta', meta);
  }

  // planner: 'hosted' (the front Worker, after Accounts.start) or 'mcp' (Task 60). An MCP run returns its access
  // token and approval secret once; only their SHA-256 is stored.
  async init(id, brief, planner = 'hosted') {
    if (await this.store.get('run.json')) return no(409, 'This run already exists.');
    if (planner !== 'hosted' && planner !== 'mcp') return no(400, 'The planner is hosted or mcp.');
    const mcp = planner === 'mcp', keys = mcp ? { token: randomHex(32), secret: randomHex(32) } : {};
    const run = { id, domain: brief.domain, started_at: this.stamp(), status: 'new', scripted: false, model_calls: 0, models: [],
      builder_version: BUILDER_VERSION, planner, ...(mcp ? { planned_by: MCP_BY } : {}) };
    const meta = { events: [{ at: run.started_at, step: 'new', text: 'Run created.' }], calls: 0, fetches: 0, versions: 0,
      revises: 0, asks: 0, submits: 0, pass: false, urls: {},
      ...(mcp ? { token: await sha256(keys.token), secret: await sha256(keys.secret) } : {}) };
    await this.store.put({ 'run.json': run, 'brief.json': brief, meta, 'approvals.jsonl': [], 'ledger.jsonl': [] });
    if (!mcp) await this.store.setAlarm(this.now());
    return { ok: true, ...keys };
  }

  // An MCP run's key: 'token' (the agent's access token) or 'secret' (the approval link). A hosted run has neither.
  async access(key) {
    const h = typeof key === 'string' ? await sha256(key) : null, meta = await this.store.get('meta');
    const role = !meta?.token ? null : h === meta.secret ? 'secret' : h === meta.token ? 'token' : null;
    return role ? { ok: true, role } : no(401, 'That run key is not valid.');
  }

  // The status a page polls: state, progress events and cost so far, plus the brief, plan and approvals it shows.
  async get() {
    const run = await this.store.get('run.json');
    if (!run) return no(404, NO_RUN);
    const meta = await this.store.get('meta'), hosted = run.planner === 'hosted', ledger = await this.store.get('ledger.jsonl');
    return { ok: true, run: {
      id: run.id, planner: run.planner, state: run.status, started_at: run.started_at, events: meta.events,
      cost_usd: spent(ledger), held_usd: held(ledger), ...(meta.error ? { error: meta.error } : {}),
      brief: await this.store.get('brief.json'), plan: (await this.store.get('plan.json')) ?? null, plan_sha: meta.plan_sha ?? null,
      approvals: await this.store.get('approvals.jsonl'),
      ...(await this.receipt()),
      left: hosted ? { revises: CAPS.revisesPerRun - meta.revises, asks: CAPS.asksPerRun - meta.asks }
        : { asks: CAPS.asksPerRun - meta.asks, fetches: CAPS.mcpFetches - meta.fetches, submits: CAPS.mcpSubmits - meta.submits },
    } };
  }

  // ---- Hosted: one plan pass per alarm ----

  async alarm() {
    const run = await this.store.get('run.json'), meta = await this.store.get('meta');
    if (run?.status === 'approved') return void await this.load(); // the import, on the alarm the approval set
    if (!run || run.planner !== 'hosted' || !['new', 'planning'].includes(run.status)) return;
    // an alarm retried after the object died mid-pass: its open reservation stays counted at the worst case
    if (meta.pass) return this.end(run.id, 'failed', 'The planning step stopped before it finished. Start a new run.');
    const revise = run.status === 'planning'; // the approvals route set it for a revise pass
    run.status = 'planning', meta.pass = true;
    meta.events.push({ at: this.stamp(), step: 'plan', text: revise ? 'Revising the plan with your notes.' : 'Planning started.' });
    await this.store.put({ 'run.json': run, meta });

    const approvals = await this.store.get('approvals.jsonl'), previous = revise ? await this.store.get('plan.json') : null;
    let out, err;
    try {
      out = await hostedPlan({ runId: run.id, brief: await this.store.get('brief.json'), inputs: INPUTS, approvals, revise,
        previousPlan: previous, fetchOffset: meta.fetches, builderVersion: run.builder_version, env: this.env, accounts: this.ledgered(run.id), fetch: this.http,
        onCall: rec => this.saveCall(rec),
        get: async (url, hosts, hops) => {
          const rec = await this.record(url, hosts, { fetch: this.http, hops });
          const ev = fetchEvent(url, rec.status);
          await this.note('fetch', ev.text, { host: ev.host, status: ev.status });
          return rec;
        } });
    } catch (e) {
      err = e;
    }
    const sha = out ? await planSha(out.plan) : null; // hashed before the reads, so nothing runs between read and write
    const now = await this.store.get('run.json'), m = await this.store.get('meta');
    if (!now) return; // deleted while planning
    const { fetches = [] } = out ?? err, puts = {};
    const files = Array.from({ length: m.calls - meta.calls }, (_, i) => `calls/${pad(meta.calls + i + 1)}.json`); // this pass's calls
    fetches.forEach((f, i) => { puts[`fetches/${pad(m.fetches + i + 1)}.json`] = f; });
    m.fetches += fetches.length, m.pass = false;
    if (out) {
      if (previous) {
        puts[`plan.v${++m.versions}.json`] = previous;
        now.revisions = [...(now.revisions ?? []), { pass: (now.revisions?.length ?? 0) + 1, approvals_lines: approvals.length, calls: files }];
      }
      puts['plan.json'] = out.plan, now.status = 'planned', m.plan_sha = sha;
      m.events.push({ at: this.stamp(), step: 'planned', text: `The plan is ready: ${planItems(out.plan).length} items to review.` });
    } else if (err.invalid) puts['plan.invalid.json'] = err.invalid;
    await this.store.put({ ...puts, 'run.json': now, meta: m });
    if (!out) return this.end(run.id, 'failed', err instanceof PlanFailed || err.invalid ? `Planning failed: ${err.message}` : 'Planning failed. Start a new run.');
    await this.log('alarm', run.id, revise ? 'plan.revise' : 'plan', 'planned');
  }

  // One call record, written as soon as its call is settled (with its ledger line), and counted in run.json.
  async saveCall(rec) {
    const run = await this.store.get('run.json'), meta = await this.store.get('meta');
    if (!run) return; // wiped while planning
    run.model_calls++, run.models = [...new Set([...run.models, rec.response.model ?? rec.request.model])].sort();
    await this.store.put({ [`calls/${pad(++meta.calls)}.json`]: rec, 'run.json': run, meta });
  }

  // The run stops (failed) or stops spending (approved): the hosted slot goes back to the Accounts object.
  async end(id, state, error = null) {
    const run = await this.store.get('run.json'), meta = await this.store.get('meta');
    run.status = state, meta.pass = false;
    if (error) meta.error = error, meta.events.push({ at: this.stamp(), step: state, text: error });
    await this.store.put({ 'run.json': run, meta });
    await this.accounts?.finish(id); // a hosted run's code slot, or an MCP run's address slot
    await this.log('end', id, state, state);
  }

  async log(m, run, step, state) {
    console.log(JSON.stringify({ m, run, step, state, usd: spent((await this.store.get('ledger.jsonl')) ?? []) }));
  }

  // The Accounts object, with each reserve and settle also written as a ledger.py line in this run's ledger.jsonl.
  // shortcut: total_usd is this run's total (the hosted pool total lives in the Accounts object)
  ledgered(runId) {
    let open = null;
    const add = async line => {
      const lines = await this.store.get('ledger.jsonl');
      if (!lines) return; // wiped
      lines.push({ ...line, total_usd: round6(spent(lines) + line.usd - (line.status === 'settled' ? open.usd : 0)) });
      await this.store.put('ledger.jsonl', lines);
    };
    return {
      reserve: async (id, usd, info = {}) => {
        // deleted mid-pass: no new call. A call already in flight still settles, so nothing stays open.
        if (!(await this.store.get('run.json'))) return no(410, 'This run was deleted.');
        const r = await this.accounts.reserve(id, usd);
        if (!r.ok) return r;
        open = { id: randomHex(6), usd: round6(usd), ...info };
        await add({ id: open.id, at: this.stamp(), run: runId, step: info.step, model: info.model, status: 'reserved',
          input_tokens: info.input_tokens, max_tokens: info.max_tokens, usd: open.usd });
        await this.note(info.step, `Asking ${info.model} (${info.step}).`, { model: info.model });
        return r;
      },
      settle: async (id, usd, info = {}) => {
        const r = await this.accounts.settle(id, usd);
        if (!r.ok || !open) return r;
        const u = info.usage ?? {}, served = info.served ?? open.model;
        const note = info.failed ? 'the call failed; settled at the reserved worst case'
          : !PRICES[served] ? `served by ${served}, which has no price here; settled at the reserved worst case`
          : served !== open.model ? `fallback to ${served}; priced at both models` : '';
        await add({ id: open.id, at: this.stamp(), run: runId, step: open.step, model: open.model, served_by: served, status: 'settled',
          ...Object.fromEntries(['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'].map(k => [k, u[k] ?? 0])),
          usd: round6(Math.min(usd, open.usd)), note }); // the Accounts object clamps the same way
        open = null;
        return r;
      },
    };
  }

  // ---- Approvals: only the authenticated approvals route calls this ----

  // body: { plan_sha, decisions: [{ item, kind, decision, note }], next?: 'approve' | 'revise' }. plan_sha is the one
  // GET returned: an approval binds to the plan the owner saw. Lines are appended as { item, kind, decision,
  // by: 'owner', via: 'studio-hosted', at: server time, note, plan_sha }, all or none. Only lines for the current
  // plan count toward approve and revise.
  async approve(body) {
    const run = await this.store.get('run.json');
    if (!run) return no(404, NO_RUN);
    if (run.status !== 'planned') return no(409, ['new', 'planning'].includes(run.status) ? 'This run has no plan to approve yet.' : 'This run is past approval.');
    const p = await this.store.get('plan.json'), meta = await this.store.get('meta'), lines = await this.store.get('approvals.jsonl');
    if (body.plan_sha !== meta.plan_sha) return no(409, 'The plan changed. Review it again.');
    const known = new Set(planItems(p).map(([i, k]) => `${i}\n${k}`)), list = body.decisions ?? [], next = body.next;
    if (!Array.isArray(list) || list.length > 50) return no(400, 'Send decisions as a list of at most 50.');
    if (next !== undefined && next !== 'approve' && next !== 'revise') return no(400, 'next is approve or revise.');
    if (lines.length + list.length > MAX_LINES) return no(409, `This run has its ${MAX_LINES} decisions. Start a new run.`);
    const dead = new Set(p.needs.flatMap(n => n.sources).filter(s => notFetched(s.fetch)).map(s => s.source_id));
    const at = this.stamp(), add = [];
    let asks = meta.asks;
    for (const x of list) {
      if (!x || typeof x !== 'object' || !known.has(`${x.item}\n${x.kind}`)) return no(400, 'A decision names an item that is not in this plan.');
      if ((x.note ?? '') !== '' && typeof x.note !== 'string') return no(400, 'A note is text.');
      const note = (x.note ?? '').trim();
      if (note.length > CAPS.askChars) return no(400, `Keep each note to ${CAPS.askChars} characters or fewer.`);
      const bad = decisionProblem(x.decision, note);
      if (bad) return no(400, bad);
      if (x.decision === 'approve' && x.kind === 'source' && dead.has(x.item)) return no(400, NOT_FETCHED);
      if (x.decision === 'ask' && ++asks > CAPS.asksPerRun) return no(400, `At most ${CAPS.asksPerRun} questions per run.`);
      add.push({ item: x.item, kind: x.kind, decision: x.decision, by: 'owner', via: 'studio-hosted', at, note, plan_sha: meta.plan_sha });
    }
    if (!add.length && next === undefined) return { ok: true, state: run.status, added: 0 }; // nothing to write
    const all = [...lines, ...add], current = all.filter(l => l.plan_sha === meta.plan_sha);
    if (next === 'approve') {
      const said = Object.fromEntries(current.map(l => [`${l.item}\n${l.kind}`, l.decision])); // tools.decisions: a later line wins
      if (!p.needs.some(n => n.sources.some(s => s.mapping && said[`${s.source_id}\nsource`] === 'approve' && said[`${s.source_id}.mapping\nmapping`] === 'approve'))) {
        return no(409, 'Approve at least one source and its mapping first.');
      }
    }
    if (next === 'revise') {
      const mcp = run.planner === 'mcp'; // an MCP revise reopens submit_plan for the client; its submits are the cap
      if (mcp ? meta.submits >= CAPS.mcpSubmits : meta.revises >= CAPS.revisesPerRun) {
        return no(409, mcp ? 'Your AI client has used its plan submits. Approve what you can.' : 'This run has used its one revise.');
      }
      if (!current.some(l => l.decision !== 'approve')) return no(409, 'Add a reject, use or ask note before you revise.');
      run.status = 'planning', meta.revises++;
    }
    meta.asks = asks;
    if (add.length) meta.events.push({ at, step: 'approvals', text: `${add.length} decisions recorded.` });
    await this.store.put({ 'approvals.jsonl': all, 'run.json': run, meta });
    if (next === 'revise' && run.planner === 'hosted') await this.store.setAlarm(this.now());
    if (next === 'approve') await this.end(run.id, 'approved'), await this.store.setAlarm(this.now()); // the import runs next
    return { ok: true, state: next === 'approve' ? 'approved' : run.status, added: add.length };
  }

  // ---- MCP (Task 60 wires these to tools): no model, no money ----

  // any: also past approval (status, link, import and check), not only while the run takes fetches and plans.
  async mcp(token, any = false) {
    const h = typeof token === 'string' ? await sha256(token) : null; // before the reads: callers write meta back with no other await between
    const run = await this.store.get('run.json');
    if (!run || run.planner !== 'mcp') return no(404, NO_RUN);
    const meta = await this.store.get('meta');
    if (!h || h !== meta.token) return no(401, 'That run key is not valid.');
    if (!any && !OPEN.includes(run.status)) return no(409, 'This plan is approved. It takes no more fetches or plans.');
    return { ok: true, run, meta };
  }

  // One source fetch under plan-core's rules (no owner-named hosts). A URL already fetched in this run comes back
  // from its record and does not count. Returns the excerpt as a <fetched_data> block for the client's model.
  async recordFetch(token, url) {
    const g = await this.mcp(token);
    if (!g.ok) return g;
    const { run, meta } = g;
    if (typeof url !== 'string' || !url || url.length > 2048 || url in {}) return no(400, 'Send one URL.'); // meta.urls is a plain object
    let file = meta.urls[url];
    const fresh = !file;
    if (fresh) {
      if (meta.fetches >= CAPS.mcpFetches) return no(429, `This run has used its ${CAPS.mcpFetches} fetches.`);
      file = meta.urls[url] = `fetches/${pad(++meta.fetches)}.json`; // the slot is taken before the fetch starts
      run.status = run.status === 'new' ? 'planning' : run.status;
      await this.store.put({ meta, 'run.json': run });
    }
    // a new slot, or one whose fetch died with an earlier instance of this object: fetch it (counted once)
    if (!this.inflight.has(url) && !(await this.store.get(file))) {
      this.inflight.add(url);
      try { await this.store.put(file, await this.record(url, [], { fetch: this.http })); } finally { this.inflight.delete(url); }
      if (fresh) {
        const ev = fetchEvent(url, (await this.store.get(file)).status);
        await this.note('fetch', ev.text, { host: ev.host, status: ev.status });
      }
    }
    const rec = await this.store.get(file);
    if (!rec) return no(409, 'That URL is still being fetched. Try again in a moment.');
    return { ok: true, record: file, status: rec.status, note: rec.note, sha256: rec.sha256, data: asData(rec),
      fetches_left: CAPS.mcpFetches - (await this.store.get('meta')).fetches };
  }

  // The client model's plan: { needs, answers, mappings } in the shapes of NEEDS_SCHEMA and MAPPING_SCHEMA, every
  // source URL fetched first with recordFetch. Every submit counts, valid or not. A valid one becomes plan.json with
  // planned_by 'client model via MCP'; a later one is a revise and keeps the old plan as plan.vN.json.
  async submitPlan(token, out) {
    const g = await this.mcp(token);
    if (!g.ok) return g;
    const { run, meta } = g;
    if (run.status === 'planned' && (await this.store.get('approvals.jsonl')).some(l => l.plan_sha === meta.plan_sha)) {
      return no(409, 'The owner is reviewing this plan. Wait for their answer.');
    }
    if (meta.submits >= CAPS.mcpSubmits) return no(429, `This run has used its ${CAPS.mcpSubmits} plan submits.`);
    if (JSON.stringify(out ?? null).length > MAX_BODY) return no(413, `A plan over ${MAX_BODY / 1024} KB.`);
    meta.submits++;
    await this.store.put('meta', meta);
    const left = CAPS.mcpSubmits - meta.submits, bad = errors => this.rejectPlan(errors, out, left);
    if (!out || typeof out !== 'object' || Array.isArray(out)) return bad(['plan must be an object']);
    const { mappings, ...needs } = out;
    let errs = [...fits(needs, NEEDS_SCHEMA, 'plan', []), ...fits({ mappings }, MAPPING_SCHEMA, 'plan', [])];
    if (errs.length) return bad(errs);
    if ((errs = checkNeeds(needs)).length) return bad(errs);
    const fetched = new Map(), records = new Map();
    for (const s of needs.needs.flatMap(n => n.sources)) {
      const file = meta.urls[s.url], rec = file && await this.store.get(file);
      if (!rec) errs.push(`source ${s.source_id}: fetch its URL first`);
      else fetched.set(s.url, rec), records.set(s.url, file);
    }
    if (errs.length) return bad(errs);
    const counted = countedSources(needs, fetched).map(s => s.source_id);
    if ((errs = checkMappings({ mappings }, counted, INPUTS)).length) return bad(errs);
    let p;
    try {
      p = assemblePlan({ run: run.id, domain: run.domain, needs, needsModel: null, mappings: new Map(mappings.map(m => [m.source_id, m])),
        mappingModel: null, fetched, records, approved: [], ctx: INPUTS, by: 'client' });
    } catch (e) {
      return bad(e.invalid?.errors ?? ['the plan could not be assembled']);
    }
    p.planned_by = MCP_BY;
    const sha = await planSha(p);
    if (sha === meta.plan_sha && (await this.store.get('approvals.jsonl')).some(l => l.plan_sha === sha)) { // after a revise
      meta.submits--; // not counted: nothing was submitted
      await this.store.put('meta', meta);
      return no(409, 'Nothing changed. Revise the plan before you submit it again.', { submits_left: left + 1 });
    }
    const previous = await this.store.get('plan.json'), m = await this.store.get('meta'), puts = { 'plan.json': p };
    m.plan_sha = sha;
    if (previous) puts[`plan.v${++m.versions}.json`] = previous;
    run.status = 'planned';
    m.events.push({ at: this.stamp(), step: 'planned', text: `The plan is ready: ${planItems(p).length} items to review.` });
    await this.store.put({ ...puts, 'run.json': run, meta: m });
    await this.log('submitPlan', run.id, 'plan', 'planned');
    return { ok: true, state: 'planned', items: planItems(p).length, submits_left: left };
  }

  // approval_link: a new approval secret for the human. The old link stops working. Only the agent's token asks.
  async newSecret(token) {
    const g = await this.mcp(token, true);
    if (!g.ok) return g;
    const secret = randomHex(32);
    g.meta.secret = await sha256(secret);
    await this.store.put('meta', g.meta);
    return { ok: true, secret };
  }

  // ---- Hosted import and check (load.js): the approved slices into relate-wasm, then 4 checks ----

  // One load at a time in this object; the alarm and an MCP import_approved share it.
  load() {
    return this.loading ??= this.loadOnce().finally(() => { this.loading = null; });
  }

  async loadOnce() {
    const run = await this.store.get('run.json');
    if (run?.status !== 'approved') return;
    const meta = await this.store.get('meta'), p = await this.store.get('plan.json'), lines = await this.store.get('approvals.jsonl');
    const stop = async (error, puts = {}) => {
      if (!(await this.store.get('run.json'))) return; // deleted while loading: write nothing back
      run.status = 'failed', meta.error = error, meta.events.push({ at: this.stamp(), step: 'import', text: error });
      await this.store.put({ ...puts, 'run.json': run, meta });
      await this.log('load', run.id, 'import', 'failed');
    };
    // the "started" mark, as meta.pass is for a plan pass: a load that killed the object (memory) is tried once more on
    // the next alarm or import_approved call, then the run fails. Written with the reads above, before any other await.
    if ((meta.loads ?? 0) >= 2) return stop(LOAD_STOPPED);
    meta.loads = (meta.loads ?? 0) + 1;
    await this.store.put('meta', meta);
    if (!this.slices) return stop('Loading is not set up on this server. Your approvals are saved.');
    if (await planSha(p) !== meta.plan_sha) return stop('The plan does not match the one you approved. Nothing was loaded.');
    let r;
    try {
      r = await importRun({ runId: run.id, plan: p, lines, planSha: meta.plan_sha, slices: this.slices });
    } catch {
      return stop(LOAD_STOPPED);
    }
    if (!(await this.store.get('run.json'))) return; // deleted while loading
    if (!r.ok) return stop(r.error);
    const n = Object.keys(r.delta.sources).length, at = this.stamp();
    meta.events.push({ at, step: 'import', text: `Loaded ${n} approved source${n === 1 ? '' : 's'} into Relate.` },
      { at, step: 'check', text: HOSTED_CHECK(r.check.score) });
    run.status = r.check.passed ? 'complete' : 'failed';
    if (!r.check.passed) meta.error = r.check.checks[0].ok ? `${HOSTED_CHECK(r.check.score)} The run stopped.` : COUNTS_DIFFER;
    await this.store.put({ 'graph-delta.json': r.delta, 'check.json': r.check, 'run.json': run, meta });
    await this.log('load', run.id, 'check', run.status);
  }

  // What the status view adds once loaded: the graph delta and the hosted check, with the credit line.
  async receipt() {
    const delta = await this.store.get('graph-delta.json');
    return delta ? { loaded: delta, check: await this.store.get('check.json'), credit: this.slices?.manifest.credit ?? null } : {};
  }

  // GET /api/runs/:id/graph: base plus the approved slices plus this run's Run, Need and Approval nodes, as the
  // studio's Whyform.load({ graphJson }) reads it. Rebuilt on each call, never stored. Returns { ok, text }.
  async graph() {
    const run = await this.store.get('run.json');
    if (!run) return no(404, NO_RUN);
    if (run.status !== 'complete' || !this.slices) {
      return no(409, run.status === 'approved' ? 'Loading into Relate. Try again in a moment.' : 'Nothing is loaded for this run.');
    }
    const delta = await this.store.get('graph-delta.json'), { manifest, texts } = this.slices;
    const names = ['base', ...['off', 'products', 'fda'].filter(n => Object.values(delta.sources).some(x => x.slice === n))];
    const calls = await this.callTimes(), meta = await this.store.get('meta');
    const rows = { run, plan: await this.store.get('plan.json'), lines: await this.store.get('approvals.jsonl'), delta,
      cost: spent(await this.store.get('ledger.jsonl')), note: (await this.store.get('brief.json')).note,
      plannedAt: calls[0] ?? meta.events.find(e => e.step === 'planned')?.at ?? run.started_at };
    return serial(() => { // with the loads (load.js serial): one big graph in memory per isolate at a time
      const g = merge(names.map(n => JSON.parse(texts[n])));
      const own = runRows(manifest, g.nodes.filter(([l]) => l[0] === 'Source').map(([, x]) => x.id), rows);
      return { ok: true, text: JSON.stringify({ credit: manifest.credit, nodes: [...g.nodes, ...own.nodes], rels: [...g.rels, ...own.rels] }) };
    });
  }

  async callTimes() { // read_runs planned_at: the first plan call's time
    const meta = await this.store.get('meta'), out = [];
    for (let i = 1; i <= meta.calls; i++) {
      const c = await this.store.get(`calls/${pad(i)}.json`);
      if (c?.step?.startsWith('plan')) out.push(c.at);
    }
    return out;
  }

  // The MCP tools: import_approved loads now if the alarm has not yet; check reads the result.
  async loaded(token) {
    const g = await this.mcp(token, true);
    if (!g.ok) return g;
    if (g.run.status === 'approved') await this.load();
    const run = await this.store.get('run.json'), meta = await this.store.get('meta');
    if (['new', 'planning', 'planned'].includes(run.status)) return no(409, 'Nothing is approved yet. Give your human the approval link and wait.');
    const delta = await this.store.get('graph-delta.json');
    if (!delta) return no(409, meta.error ?? 'Nothing was loaded.');
    return { ok: true, run, delta, check: await this.store.get('check.json'), error: meta.error ?? null };
  }

  async importApproved(token) {
    const r = await this.loaded(token);
    return r.ok ? { ok: true, text: summary(r.delta, r.check, this.slices.manifest) + (r.error ? `\n${r.error}` : '') } : r;
  }

  async check(token) {
    const r = await this.loaded(token);
    if (!r.ok) return r;
    return { ok: true, text: [HOSTED_CHECK(r.check.score), ...r.check.checks.map(c => `${c.ok ? 'Pass' : 'Fail'}: ${c.text}`)].join('\n') };
  }

  async rejectPlan(errors, output, left) {
    await this.store.put('plan.invalid.json', { step: 'plan', errors, output });
    await this.note('plan', `A submitted plan had ${errors.length} problems.`);
    return no(422, 'The plan has problems. Fix them and submit again.', { errors: errors.slice(0, 20), submits_left: left });
  }

  async wipe() {
    await this.store.deleteAlarm();
    await this.store.deleteAll();
    return { ok: true };
  }
}

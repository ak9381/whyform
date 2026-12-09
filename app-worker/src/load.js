// Hosted import and check (PROD-PLAN 2, Import and Check Friday). No parser runs here: the Python build split the
// committed export into per-source slices (whyform/slices.py, app-worker/slices/). This file checks the owner's
// approvals with the rules of tools.gate, verifies each slice's sha256, loads base plus the approved slices into
// relate-wasm, compares the counts with the ones Python wrote, and runs the hosted check: 4 checks. The full check
// (rebuild, pack binding, byte compare) stays in the Python CLI. Slices carry no FDA free text (derived tokens only).
import { Whyform } from '../../docs/js/engine.js';
import { sha256 } from './app.js';
import { urlsplit } from './plan-core.js';

export const LOADED_FROM = 'Loaded from the committed, parsed snapshot of this source';
export const HOSTED_CHECK = n => `Hosted check: ${n} of 4. Full check: run the CLI on your machine.`;
export const NO_TAXONOMY = 'Approve at least the ingredient taxonomy to build a graph.';
export const BAD_HASH = 'A source file does not match its lock. Nothing was loaded.';
export const COUNTS_DIFFER = 'The hosted load differs from the Python export. Run stopped. It is in our logs.'; // no alert is wired: a log line only
const ORDER = ['base', 'off', 'products', 'fda'];

// Run objects can share an isolate, and wasm-bindgen's memory is module-global: one load or graph build at a time
// per isolate, so two approvals close together never hold two graphs at once.
// shortcut: measured in Node only (about 50 MB wasm, 40 MB heap per load); measure one load plus one /graph on the
// first deploy (wrangler tail, the object's memory) before trusting the 128 MB isolate limit.
let queue = Promise.resolve();
export function serial(work) {
  const run = queue.then(work, work);
  queue = run.catch(() => {});
  return run;
}
const SLICE_OF = { import_off_taxonomy: 'off', load_products: 'products', import_openfda_recalls: 'fda' };
const PLAN_TO_LOCK = { 'openfda-food-enforcement': 'fda' }; // tools.PLAN_TO_LOCK
// Design data no check reads: kept out of relate-wasm here, as the live MCP object does (worker/src/mcp.js DROP), so a
// load fits the object's 128 MB with room. GET /graph still serves it to the studio, merged as JSON.
export const DROP = new Set(['Site', 'Section', 'Pattern', 'Technique', 'Embedding', 'Model', 'Loading', 'Component', 'Tell', 'Palette', 'Genre']);
const kept = g => ({ nodes: g.nodes.filter(([l]) => !DROP.has(l[0])), // by first label, as the manifest counts nodes
  rels: g.rels.filter(([, a, b]) => !DROP.has(a.split('|')[0]) && !DROP.has(b.split('|')[0])) });

// tools.same_endpoint: same scheme, host and path; the query is ignored.
export function sameEndpoint(a, b) {
  try {
    const x = urlsplit(a), y = urlsplit(b);
    return x.scheme === y.scheme && x.host === y.host && x.path.replace(/\/+$/, '') === y.path.replace(/\/+$/, '');
  } catch { return false; }
}

// tools.lock_id, over the lock entries the manifest carries.
export function lockId(manifest, sourceId, url) {
  const e = url && Object.values(manifest.slices).find(s => s.lock && sameEndpoint(s.lock.url, url));
  return e ? e.lock.id : PLAN_TO_LOCK[sourceId] ?? sourceId;
}

// tools.gate for every plan source with an import tool, in plan order. Only lines for the current plan count; a later
// line wins. Returns { load: [{ source_id, slice }], refused: [{ source_id, why }] }. A rejected source never loads.
export function gate(manifest, plan, lines, planSha) {
  const said = {};
  for (const l of lines) if (l.plan_sha === planSha) said[`${l.item}\n${l.kind}`] = l.decision;
  const load = [], refused = [], taken = new Set();
  for (const s of plan.needs.flatMap(n => n.sources)) {
    const tool = s.mapping?.tool, slice = SLICE_OF[tool];
    if (!slice || said[`${s.source_id}\nsource`] !== 'approve' || said[`${s.source_id}.mapping\nmapping`] !== 'approve') continue;
    const m = manifest.slices[slice];
    let why = null;
    if (m.lock && lockId(manifest, s.source_id, s.url) !== m.lock.id) why = `${tool}: source ${s.source_id} is not the ${m.lock.id} snapshot`;
    else if (m.lock && !sameEndpoint(s.url, m.lock.url)) why = `${tool}: the approved URL ${s.url} is not the locked URL ${m.lock.url}`;
    else if (taken.has(slice)) why = `${tool}: ${slice} is already imported in this run`;
    if (why) refused.push({ source_id: s.source_id, why });
    else taken.add(slice), load.push({ source_id: s.source_id, slice });
  }
  // tools.py: recalls and products point at the taxonomy's ingredients
  for (const x of [...load]) {
    const missing = manifest.slices[x.slice].needs.filter(d => !taken.has(d));
    if (missing.length) {
      load.splice(load.indexOf(x), 1), taken.delete(x.slice);
      refused.push({ source_id: x.source_id, why: `${manifest.slices[x.slice].tool}: approve the ingredient taxonomy too; this source points at its ingredients` });
    }
  }
  return { load, refused };
}

// Every slice text must hash to its manifest sha256. Returns the names that do not.
export async function badHashes(manifest, texts, names) {
  const bad = [];
  for (const n of names) if (typeof texts[n] !== 'string' || await sha256(texts[n]) !== manifest.slices[n].sha256) bad.push(n);
  return bad;
}

// whyform/slices.py merge: rows back in graph.json order, from base plus the given slices.
export function merge(parts) {
  const out = {};
  for (const k of ['nodes', 'rels']) {
    const rows = [];
    for (const p of parts) {
      let i = 0;
      for (const [start, n] of p.at[k]) for (let j = 0; j < n; j++) rows.push([start + j, p[k][i++]]);
    }
    out[k] = rows.sort((a, b) => a[0] - b[0]).map(r => r[1]);
  }
  return out;
}

// The Python counts for what is loaded: node counts by first label, relationship counts by "TYPE From To".
const sum = (manifest, names, k) => {
  const out = {};
  for (const n of names) {
    for (const [x, c] of Object.entries(manifest.slices[n][k])) {
      if (!x.split(' ').slice(k === 'rels' ? 1 : 0).some(l => DROP.has(l))) out[x] = (out[x] ?? 0) + c;
    }
  }
  return out;
};
const sameCounts = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

// The 4 hosted checks on a loaded graph. names: the slices loaded (base first).
export function hostedChecks(wf, manifest, names) {
  const q = (c, p) => wf.query(c, p);
  const nodes = Object.fromEntries(q('MATCH (x) RETURN labels(x)[0] AS l, count(x) AS n').map(r => [r.l, r.n]));
  const rels = Object.fromEntries(q('MATCH (a)-[x]->(b) RETURN type(x) + " " + labels(a)[0] + " " + labels(b)[0] AS t, count(x) AS n')
    .map(r => [r.t, r.n]));
  const want = { nodes: sum(manifest, names, 'nodes'), rels: sum(manifest, names, 'rels') };
  const counted = sameCounts(nodes, want.nodes) && sameCounts(rels, want.rels);
  const tax = manifest.slices.off.lock, lines = tax.lines;
  // steps._citations: src is the locked taxonomy Source, line is a line of its file
  const cite = 'WHERE NOT (x.src = $s AND x.line >= 1 AND x.line <= $n AND toInteger(x.line) = x.line) RETURN count(*) AS n';
  const p = { s: tax.id, n: lines };
  const have = q('MATCH (s:Source {id: $s}) RETURN count(s) AS n', p)[0].n === 1;
  const ing = q('MATCH (x:Ingredient) RETURN count(x) AS n')[0].n;
  const isa = q('MATCH ()-[x:IS_A]->() RETURN count(x) AS n')[0].n, car = q('MATCH ()-[x:CARRIES]->() RETURN count(x) AS n')[0].n;
  const badCite = q(`MATCH (x:Ingredient) ${cite}`, p)[0].n + q(`MATCH ()-[x:IS_A]->() ${cite}`, p)[0].n + q(`MATCH ()-[x:CARRIES]->() ${cite}`, p)[0].n;
  const fda = manifest.slices.fda.lock.id;
  const recalls = q('MATCH (x:Recall) RETURN count(x) AS n')[0].n;
  const badRecall = q('MATCH (x:Recall) OPTIONAL MATCH (x)-[c:CITED_IN]->(:Source {id: $f}) WHERE c.record = x.id '
    + 'WITH x, count(c) AS k WHERE k <> 1 RETURN count(x) AS n', { f: fda })[0].n
    + q('MATCH (:Recall)-[c:CITED_IN]->() RETURN count(c) AS n')[0].n - recalls; // and no CITED_IN anywhere else
  // steps._store cited_sources_approved: every source a fact cites is one this run approved and loaded
  const loaded = new Set(names.map(n => manifest.slices[n].lock?.id).filter(Boolean));
  const cited = new Set([...q('MATCH (i:Ingredient) RETURN DISTINCT i.src AS s'), ...q('MATCH ()-[x:IS_A]->() RETURN DISTINCT x.src AS s'),
    ...q('MATCH ()-[x:CARRIES]->() RETURN DISTINCT x.src AS s'), ...q('MATCH (:Recall)-[:CITED_IN]->(s:Source) RETURN DISTINCT s.id AS s')].map(r => r.s));
  const stray = [...cited].filter(s => !loaded.has(s)).map(String).sort();
  return [
    { id: 'counts', ok: counted, text: counted ? `Counts match the Python export: ${nf(total(nodes))} nodes, ${nf(total(rels))} relationships.`
      : `Counts differ from the Python export: ${nf(total(nodes))} nodes, ${nf(total(rels))} relationships; expected ${nf(total(want.nodes))} and ${nf(total(want.rels))}.` },
    { id: 'citations', ok: have && badCite === 0, text: `${nf(ing)} ingredients, ${nf(isa)} IS_A and ${nf(car)} CARRIES: ${badCite} without a src and line in the locked taxonomy.` },
    { id: 'recalls', ok: badRecall === 0, text: recalls ? `${nf(recalls)} recalls: ${badRecall} without exactly one CITED_IN to its openFDA record.` : 'No recalls loaded: nothing to cite.' },
    { id: 'approved', ok: stray.length === 0, text: stray.length ? `Cited but not approved: ${stray.join(', ')}.` : 'Every source a fact cites was approved in this run.' },
  ];
}
const total = o => Object.values(o).reduce((a, b) => a + b, 0);
const nf = n => n.toLocaleString('en-US');

// The whole hosted import and check for one run. slices: { manifest, texts: { base, off, ... }, wasm }.
// Returns { ok, delta, check } or { ok: false, error }.
const engineLoad = (graphJson, wasmBytes) => Whyform.load({ graphJson, wasmBytes });
export async function importRun({ runId, plan, lines, planSha, slices, load = engineLoad }) {
  const { manifest, texts, wasm } = slices;
  const g = gate(manifest, plan, lines, planSha);
  if (!g.load.some(x => x.slice === 'off')) return { ok: false, error: NO_TAXONOMY, refused: g.refused };
  const names = ['base', ...ORDER.filter(n => g.load.some(x => x.slice === n))];
  // only the slices that load are hashed: one not loaded cannot reach this run's graph
  if ((await badHashes(manifest, texts, names)).length) return { ok: false, error: BAD_HASH, refused: g.refused };
  const checks = await serial(async () => {
    const wf = await load(kept(merge(names.map(n => JSON.parse(texts[n])))), wasm);
    try { return hostedChecks(wf, manifest, names); } finally { wf.db?.free?.(); } // the wasm memory is reused by the next load
  });
  const sources = {};
  for (const x of g.load) {
    const m = manifest.slices[x.slice];
    sources[x.source_id] = { tool: m.tool, slice: x.slice, lock: m.lock?.id ?? null, sha256: m.sha256, nodes: m.nodes, rels: m.rels,
      ...(m.python_import ? { python_import: m.python_import } : {}) };
  }
  const delta = { run: runId, via: 'hosted', loaded_from: 'committed parsed snapshots (app-worker/slices)', sources,
    base: { sha256: manifest.slices.base.sha256 }, refused: g.refused,
    total: { nodes: names.reduce((a, n) => a + total(manifest.slices[n].nodes), 0), rels: names.reduce((a, n) => a + total(manifest.slices[n].rels), 0) } };
  const passed = checks.filter(c => c.ok).length;
  const check = { run: runId, hosted: true, passed: passed === 4, score: passed, checks,
    full_check: 'python -m whyform.builder check <run>, on your machine, for a run made with the CLI' };
  return { ok: true, delta, check, credit: manifest.credit };
}

// engine.add_runs for one hosted run, as graph rows: Run, its Needs (PLANNED, MET_BY) and Approvals (DECIDED, OF),
// IMPORTED per loaded source. A proposed source with no Source node gets one with candidate: true.
export function runRows(manifest, have, { run, plan, lines, delta, cost, note, plannedAt }) {
  const nodes = [], rels = [], id = run.id, key = (l, v) => `${l}|${v}`;
  nodes.push([['Run'], { id, domain: run.domain, note, started_at: run.started_at, planned_at: plannedAt, status: run.status,
    scripted: false, fixture: '', model_calls: run.model_calls, models: run.models, cost_usd: cost,
    proposed_by: plan.proposed_by, planned_model: plan.models?.needs || '' }]);
  const urls = Object.fromEntries(plan.needs.flatMap(n => n.sources).map(s => [s.source_id, s.url]));
  const seen = new Set(have);
  plan.needs.forEach((n, i) => {
    const need = `${id}/${n.id}`;
    nodes.push([['Need'], { id: need, what: n.what, why: n.why, pos: i }]);
    rels.push(['PLANNED', key('Run', id), key('Need', need), {}]);
    n.sources.forEach((s, j) => {
      const src = lockId(manifest, s.source_id, s.url);
      if (!seen.has(src)) seen.add(src), nodes.push([['Source'], { id: src, name: src, url: s.url, licence: s.licence, candidate: true }]);
      rels.push(['MET_BY', key('Need', need), key('Source', src), { proposed_by: s.proposed_by, reused: s.reused, pos: j }]);
    });
  });
  lines.forEach((a, k) => {
    const aid = `${id}/${k + 1}`, item = a.item.replace(/\.mapping$/, ''), src = lockId(manifest, item, urls[item]);
    nodes.push([['Approval'], { id: aid, seq: k + 1, item: a.item, kind: a.kind, decision: a.decision, by: a.by, via: a.via, at: a.at, note: a.note }]);
    rels.push(['DECIDED', key('Run', id), key('Approval', aid), {}]);
    if (seen.has(src)) rels.push(['OF', key('Approval', aid), key('Source', src), {}]);
  });
  for (const [sid, x] of Object.entries(delta?.sources ?? {})) { // read_runs: the lock id, or the plan's own source id
    const src = x.lock ?? lockId(manifest, sid);
    if (seen.has(src)) rels.push(['IMPORTED', key('Run', id), key('Source', src), { nodes: total(x.nodes), rels: total(x.rels) }]);
  }
  return { nodes, rels };
}

// The words a person or an agent reads after a load (PROD-PLAN 1, step 6). FDA rows carry no free text.
export function summary(delta, check, manifest) {
  const rows = Object.entries(delta.sources), n = rows.length;
  return [`Loaded ${n} approved source${n === 1 ? '' : 's'} into Relate. Every fact keeps its source line.`,
    ...rows.map(([sid, x]) => `${sid} (${x.tool}): ${total(x.nodes).toLocaleString('en-US')} nodes, ${total(x.rels).toLocaleString('en-US')} relationships. `
      + `${LOADED_FROM} (sha256 ${x.sha256.slice(0, 12)}).`),
    ...delta.refused.map(x => `Not loaded: ${x.source_id}. ${x.why}.`),
    ...(rows.some(([, x]) => x.slice === 'fda') ? [] : [NO_RECALLS]),
    HOSTED_CHECK(check.score), manifest.credit].join('\n');
}
export const NO_RECALLS = 'Recalls not loaded. Keep it true will skip the recall replay.';

// The studio's Graph step: the builder plan, the owner's approval gate, and the saved run read back from the graph.
// Pure functions; studio.js draws them. No model runs here and nothing is uploaded: approvals leave as a downloaded file.

import { kindOf } from './receipt.js';

export const DECISIONS = ['approve', 'reject', 'use', 'ask'];
export const FALLBACK = 'Built by our import script from source data.';
export const SAVED_NOTE = 'Approvals are saved to a file you commit. Nothing is uploaded.';
export const BUILT_TITLE = 'What this graph was built from';
export const PICK_LABEL = 'Have a builder run? Open its plan.json to approve it.';
export const NOT_PLAN = 'This is not a plan the builder wrote.';
export const CLIENT_LABEL = 'Planned by your own AI client'; // an MCP plan: gate.py label() says the same
export const NOT_FETCHED = 'Not fetched. Nothing to approve.'; // gate.py refuses the same approve with the same words
export const PLAN_MAX = 200; // needs; a bigger file is not a plan a person reads item by item

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const link = url => /^https:\/\//.test(url || '') ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>` : esc(url);

// The shape planItems and mappingWords read. Anything else is refused before it is drawn.
export function isPlan(j) {
  return Boolean(j) && Array.isArray(j.needs) && j.needs.length > 0 && j.needs.length <= PLAN_MAX
    && j.needs.every(n => n && Array.isArray(n.sources) && n.sources.every(s => s && typeof s.source_id === 'string'
      && (!s.mapping || (Array.isArray(s.mapping.fields) && Array.isArray(s.mapping.feeds_facts) && Array.isArray(s.mapping.used_by_claims)))));
}

// With no builder run in the graph: the committed build's sources, each approved by the lock file, not by a person.
const BUILT_Q = 'MATCH (r:Run {id: "build"})-[i:IMPORTED]->(s:Source) OPTIONAL MATCH (r)-[:DECIDED]->(a:Approval)-[:OF]->(s) '
  + 'RETURN s.id AS id, s.name AS name, s.licence AS licence, s.url AS url, s.pinned AS pinned, a.by AS by, a.at AS at, '
  + 'i.nodes AS nodes, i.rels AS rels ORDER BY id';
export const builtFrom = wf => wf.query(BUILT_Q);
export function builtFromHtml(rows) {
  return rows.map(s => `<div class="gate-src">
    <p><b>${esc(s.name)}</b> · ${esc(s.licence)} · ${link(s.url)}</p>
    <p class="mono gate-pin">Pinned: ${esc(s.pinned)}</p>
    <ul><li>${s.by === 'lock file' ? `Pinned in the committed lock file, ${esc(String(s.at || '').slice(0, 10))}. Not a decision made in a builder run.` : 'No decision recorded.'}</li></ul>
    <p class="mono">Imported ${Number(s.nodes).toLocaleString('en-US')} nodes and ${Number(s.rels).toLocaleString('en-US')} relationships.</p>
  </div>`).join('');
}

// Every source and every mapping in a plan, as items the owner decides on (Python: whyform/builder/gate.py items).
export function planItems(plan) {
  const out = [];
  for (const n of plan.needs) {
    for (const s of n.sources) {
      out.push({ item: s.source_id, kind: 'source', need: n, source: s });
      if (s.mapping) out.push({ item: `${s.source_id}.mapping`, kind: 'mapping', need: n, source: s });
    }
  }
  return out;
}

// The same rules as gate.parse: a reject needs a reason, an ask a question, a use an https URL. Returns the note.
export function checkDecision(decision, note = '') {
  if (!DECISIONS.includes(decision)) throw new Error(`${decision}: use approve, reject, use or ask`);
  const n = String(note ?? '').trim();
  if ((decision === 'reject' || decision === 'ask') && !n) throw new Error(`${decision} needs a ${decision === 'reject' ? 'reason' : 'question'}`);
  if (decision === 'use') {
    let ok = false;
    try { ok = new URL(n).protocol === 'https:'; } catch { /* not a URL */ }
    if (!ok) throw new Error('use needs an https URL');
  }
  return n;
}

// approvals.jsonl in the gate's exact line format, one line per decision, for approve --from.
export function approvalsJsonl(decisions) {
  return decisions.map(d => JSON.stringify({
    item: d.item, kind: d.kind, decision: d.decision, by: 'owner', via: 'studio', at: d.at, note: checkDecision(d.decision, d.note),
  }) + '\n').join('');
}

export function proposedChip(by, fixture = '') {
  if (fixture) return 'Hand-written fixture';
  return { claude: 'Domain agent proposed', builder: 'Builder proposed', owner: 'Owner proposed', client: CLIENT_LABEL }[by] || 'Proposed';
}

// Who made a plan, by the same rule as whyform/builder/gate.py label(run, plan, dry=False). Files opened from disk are
// not a replay, so only a run.json with model calls and no fixture flag says the domain agent.
export function planLabel(run, plan) {
  let base;
  if (plan.proposed_by === 'builder') base = 'hand-written template (no model call)';
  else if (plan.proposed_by === 'client') base = CLIENT_LABEL;
  else if (run.fixture) base = 'hand-written fixture (not a real domain agent run)';
  else if (!run.model_calls) base = 'recorded (replay of a saved domain agent run)';
  else base = 'proposed by the domain agent';
  return base + (run.scripted ? '; approvals by a test script, not the owner' : '');
}

// The line over an opened plan. Without its run.json the page cannot check who made it, and says so.
// the site's name for the file value 'claude'; any other value is quoted as the file has it
const said = by => (by === 'claude' ? 'domain agent' : by);
export function openedLabel(run, plan) {
  if (!run) return `Plan file you opened. It says: proposed by ${said(plan.proposed_by)}. Not checked on this page.`;
  return `Plan file you opened, with its run.json: ${planLabel(run, plan)}.`;
}

// The short Graph chip while a plan is open. It names the domain agent only when the plan's own run.json shows a real domain agent plan;
// any other opened plan keeps the page's pinned chip.
export const gateChip = (run, plan) => (run && planLabel(run, plan) === 'proposed by the domain agent' ? 'Planned by the domain agent in a recorded run' : 'Built by our import script');

// A source whose recorded fetch did not return 2xx, or returned 0 bytes, has nothing to approve (gate.py unfetched).
const EMPTY_SHA = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
export const notFetched = s => Boolean(s.fetch) && (!(Number.isInteger(s.fetch.status) && s.fetch.status >= 200 && s.fetch.status < 300) || s.fetch.sha256 === EMPTY_SHA);

// The save button never approves: it writes only what was decided, and after a save a second press is a choice.
export const saveText = (n, saved) => (saved ? 'Saved. Download again' : n ? `Save. ${n} item${n === 1 ? '' : 's'} still undecided` : 'Save approvals');

// The key the tab keeps a plan's decisions under, so a reload or a second plan does not lose them.
export async function planSha(text) {
  if (!globalThis.crypto?.subtle) return text; // shortcut: no SubtleCrypto off https and localhost, so the text is its own key
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Decisions read back from the tab: only this plan's items, by the gate's rules, and never an approve of an unfetched source.
export function keptDecisions(plan, list) {
  const items = new Map(planItems(plan).map(x => [x.item, x]));
  return (Array.isArray(list) ? list : []).filter(d => {
    const x = d && items.get(d.item);
    if (!x || x.kind !== d.kind || (d.decision === 'approve' && x.kind === 'source' && notFetched(x.source))) return false;
    try { checkDecision(d.decision, d.note); return true; } catch { return false; }
  });
}

// The chip on each source of an opened plan. "Domain agent proposed" only when run.json shows a real domain agent plan.
export function sourceChip(run, plan, by) {
  if (!run) return `File says: ${said(by)}`;
  const label = planLabel(run, plan);
  if (label.startsWith('hand-written template')) return 'Builder proposed';
  if (label.startsWith('hand-written fixture')) return 'Hand-written fixture';
  if (label.startsWith('recorded')) return 'Recorded';
  return proposedChip(by);
}

export function mappingWords(m) {
  if (!m) return 'No mapping: nothing from this source is imported.';
  const fields = m.fields.map(f => `${f.from} becomes ${f.to}`).join('; ');
  return `Tool ${m.tool}. ${fields ? `${fields}. ` : ''}Feeds ${m.feeds_facts.join(', ') || 'no fact'}. Used by ${m.used_by_claims.join(', ') || 'no line yet'}.`;
}

const day = at => String(at || '').slice(0, 10);

// The chip over a saved run. A fixture or scripted run is never shown as the domain agent's plan or as owner-approved.
// The short Graph chip for a hosted run's graph (studio.html#hosted): who planned it. Null for any other run.
export const hostedChip = run => ({ client: 'Planned by your own AI client', claude: 'Planned by the domain agent' }[run?.proposed_by] ?? null);

export function runChip(run) {
  if (run.fixture) return `Hand-written fixture run, not a real domain agent run.${run.scripted ? ' Approved by a test script, not the owner.' : ''} No model runs on this page.`;
  if (run.scripted) return 'Scripted test run. Approved by a test script, not the owner. No model runs on this page.';
  if (run.proposed_by === 'builder') return FALLBACK;
  return `Recorded run. Planned by the domain agent on ${day(run.planned_at)}. Imported by deterministic tools. No model runs on this page.`;
}

export function decisionLine(d) {
  const who = d.by === 'owner' ? 'Owner' : 'Test script';
  if (d.decision === 'approve') return `${who} approved${d.kind === 'mapping' ? ' the mapping' : ''}, ${day(d.at)}`;
  if (d.decision === 'reject') return `Rejected${d.kind === 'mapping' ? ' the mapping' : ''}: ${d.note}`;
  if (d.decision === 'use') return `${who} pointed to this source: ${d.note}`;
  return `${who} asked: ${d.note}`;
}

// Read back every builder run from the graph, with the same queries as whyform/engine.py run_evidence.
const RUN_Q = 'MATCH (r:Run) WHERE r.id <> "build" AND r.kind IS NULL RETURN r.id AS id, r.note AS note, r.planned_at AS planned_at, '
  + 'r.proposed_by AS proposed_by, r.planned_model AS model, r.scripted AS scripted, r.fixture AS fixture, '
  + 'r.status AS status, r.model_calls AS model_calls ORDER BY id';
const NEED_Q = 'MATCH (:Run {id: $r})-[:PLANNED]->(n:Need) RETURN n.id AS id, n.what AS what, n.why AS why ORDER BY n.pos';
const SOURCE_Q = 'MATCH (:Need {id: $n})-[m:MET_BY]->(s:Source) OPTIONAL MATCH (:Run {id: $r})-[i:IMPORTED]->(s) '
  + 'RETURN s.id AS id, s.name AS name, s.licence AS licence, s.url AS url, s.candidate AS candidate, '
  + 'm.proposed_by AS proposed_by, m.reused AS reused, i.nodes AS nodes, i.rels AS rels ORDER BY m.pos';
const DECISION_Q = 'MATCH (:Run {id: $r})-[:DECIDED]->(a:Approval)-[:OF]->(:Source {id: $s}) '
  + 'RETURN a.item AS item, a.kind AS kind, a.decision AS decision, a.by AS by, a.at AS at, a.note AS note ORDER BY a.seq';

export function runEvidence(wf) {
  return wf.query(RUN_Q).map(r => ({
    ...r,
    needs: wf.query(NEED_Q, { r: r.id }).map(n => ({
      ...n,
      sources: wf.query(SOURCE_Q, { r: r.id, n: n.id }).map(s => ({ ...s, decisions: wf.query(DECISION_Q, { r: r.id, s: s.id }) })),
    })),
  }));
}

// What the visual-taxonomy import counts, by kind, read from the graph (whyform/vt.py write: genres, palettes, components
// and tells). The Graph step's Design tile names these, so its number is a count of real things, not a vague "design".
export const DESIGN_KINDS = [['Genre', 'genres'], ['Palette', 'palettes'], ['Component', 'components'], ['Tell', 'tells']];
export const designParts = wf => DESIGN_KINDS.map(([label, word]) => [word, wf.query(`MATCH (x:${label} {src: "vt"}) RETURN count(x) AS n`)[0].n]);

// ---------- a set-aside, said in the graph's numbers. A preview: nothing is removed. ----------
export const ASIDE_SOURCES = 'MATCH (s:Source) RETURN s.id AS id, s.name AS name, s.url AS url ORDER BY id';
export const ASIDE_LINES = 'MATCH (s:Source {id: $s})<-[:FROM_SOURCE]-(f:Fact)<-[:USES]-(c:Claim) WHERE c.product = $p RETURN count(DISTINCT c) AS n';
export const ASIDE_TOTAL = 'MATCH (c:Claim {product: $p}) RETURN count(c) AS total';
export const ASIDE_HOLDS = 'MATCH (r:Recall)-[:CITED_IN]->(:Source {id: $s}) RETURN count(r) AS n';
export const ASIDE_ACTION = 'set aside a source';
export const ASIDE_PREVIEW = 'Preview. Nothing was removed.';
export const ASIDE_NOTHING = 'This page loads nothing. No line changes.';

// The build's rule for the plan-to-graph table (scripts/make_sample_run.py same_endpoint): same scheme, host and path; the query is ignored.
const endpoint = u => { try { const x = new URL(u); return `${x.protocol}//${x.hostname}${x.pathname.replace(/\/+$/, '')}`; } catch { return null; } };
export const graphSource = (rows, s) => rows.find(r => endpoint(r.url) && endpoint(r.url) === endpoint(s.url)) ?? null;

// s: a plan source. A source that imports data runs the count on the loaded graph, inside one act; a page that loads
// nothing runs no query and claims none. Returns { lines, statement, params, n, total }: statement is null when no count ran
// (asked: true when only the lookup of the graph's sources ran).
export function setAside(wf, pid, s) {
  const kind = kindOf(s), none = { statement: null, params: null, n: null, total: null };
  if (kind === 'reference') return { ...none, lines: [ASIDE_NOTHING] };
  if (kind === 'not_found') return { ...none, lines: ['This source was not fetched. It loads nothing. No line changes.'] };
  return wf.act(ASIDE_ACTION, () => {
    const g = graphSource(wf.query(ASIDE_SOURCES), s);
    if (!g) return { ...none, asked: true, lines: ['This source is not in the graph this tab loaded. No line here cites it.'] };
    const params = { s: g.id, p: pid }, n = wf.query(ASIDE_LINES, params)[0].n, total = wf.query(ASIDE_TOTAL, { p: pid })[0].total;
    const num = v => Number(v).toLocaleString('en-US');
    const first = n ? `Set aside ${g.name}: ${num(n)} of ${num(total)} lines on this bar lose their source.`
      : `No line on this bar cites this source. It holds ${num(wf.query(ASIDE_HOLDS, { s: g.id })[0].n)} recall records.`;
    return { lines: [first, ASIDE_PREVIEW], statement: ASIDE_LINES, params, n, total };
  });
}

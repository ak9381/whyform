// The studio's Graph step: the builder plan, the owner's approval gate, and the saved run read back from the graph.
// Pure functions; studio.js draws them. No model runs here and nothing is uploaded: approvals leave as a downloaded file.

export const DECISIONS = ['approve', 'reject', 'use', 'ask'];
export const FALLBACK = 'Builder: a fixed pipeline. No AI model ran.';
export const SAVED_NOTE = 'Approvals are saved to a file you commit. Nothing is uploaded.';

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
  return { claude: 'Claude proposed', builder: 'Builder proposed', owner: 'Owner proposed' }[by] || 'Proposed';
}

export function mappingWords(m) {
  if (!m) return 'No mapping: nothing from this source is imported.';
  const fields = m.fields.map(f => `${f.from} becomes ${f.to}`).join('; ');
  return `Tool ${m.tool}. ${fields}. Feeds ${m.feeds_facts.join(', ') || 'no fact'}. Used by ${m.used_by_claims.join(', ') || 'no line yet'}.`;
}

const day = at => String(at || '').slice(0, 10);

// The chip over a saved run. A scripted run (approved by a test script) is never shown as owner-approved.
export function runChip(run) {
  if (run.scripted) return 'Scripted test run with hand-written responses. Not approved by the owner. No model runs on this page.';
  if (run.proposed_by === 'builder') return FALLBACK;
  return `Recorded run. Planned by Claude on ${day(run.planned_at)}. Imported by deterministic tools. No model runs on this page.`;
}

export function decisionLine(d) {
  const who = d.by === 'owner' ? 'Owner' : 'Test script';
  if (d.decision === 'approve') return `${who} approved${d.kind === 'mapping' ? ' the mapping' : ''}, ${day(d.at)}`;
  if (d.decision === 'reject') return `Rejected${d.kind === 'mapping' ? ' the mapping' : ''}: ${d.note}`;
  if (d.decision === 'use') return `${who} pointed to this source: ${d.note}`;
  return `${who} asked: ${d.note}`;
}

// Read back every builder run from the graph, with the same queries as whyform/engine.py run_evidence.
const RUN_Q = 'MATCH (r:Run) WHERE r.id <> "build" RETURN r.id AS id, r.note AS note, r.planned_at AS planned_at, '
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

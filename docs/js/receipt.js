// The replay's words (app.html?mock=1), all computed from docs/data/sample-run.json, which scripts/make_sample_run.py
// builds from the real run folder and the ledger. Pure: no DOM, no clock. tests/js/receipt.test.mjs recomputes every
// line from the run folder.
const nf = n => Number(n).toLocaleString('en-US');
const usd = n => `$${Number(n).toFixed(2)}`;
const WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const word = n => WORDS[n] ?? String(n);
const plural = (n, w) => `${w}${n === 1 ? '' : 's'}`;
const STEP = { 'plan.needs': 'plan the needs', 'plan.mapping': 'map the sources' };
const bare = h => String(h).replace(/^www\./, '');

// 8 Dec 2026, in UTC so every viewer reads the same day
export const day = iso => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const time = iso => `${day(iso)}, ${new Date(iso).toISOString().slice(11, 16)} UTC`;

export const TAG = { imports: 'Imports data', reference: 'Reference only: loads nothing', not_found: 'Not found' };
// the rule of scripts/make_sample_run.py kind(), for any plan source
export const kindOf = s => (s.fetch?.status !== 200 ? 'not_found' : (s.mapping?.tool ?? 'none') !== 'none' ? 'imports' : 'reference');

// True only when every source that imports maps to a graph Source and those are exactly the fixed pipeline's food sources.
export function sameAsPipeline(d) {
  const ids = d.sources.filter(s => s.kind === 'imports').map(s => s.graph_source);
  return ids.length > 0 && ids.every(Boolean) && [...ids].sort().join() === [...d.pipeline_sources].sort().join();
}

export function receipt(d) {
  const count = k => d.sources.filter(s => s.kind === k).length, ok = d.fetches.filter(f => f.status === 200).length, bad = d.fetches.filter(f => f.status !== 200);
  const n = count('imports');
  return [
    ...d.calls.map(c => `call ${c.n}  ${c.model}  ${STEP[c.step] ?? c.step}  ${nf(c.input_tokens)} in · ${nf(c.output_tokens)} out · ${usd(c.usd)} · ${c.seconds} s`),
    `fetched ${d.fetches.length} ${plural(d.fetches.length, 'source')} · ${ok} ok${bad.length ? ` · ${bad.length} not found (${[...new Set(bad.map(f => bare(f.host)))].join(', ')})` : ''}`,
    `${d.sources.length} proposed · ${n} import data · ${count('reference')} reference only · ${count('not_found')} not found`,
    ...(sameAsPipeline(d) ? [`The ${n} that import are the same ${word(n).toLowerCase()} sources the fixed pipeline uses.`] : []),
    `this run ${usd(d.calls.reduce((a, c) => a + c.usd, 0))} · all attempts ${usd(d.attempts_usd)}`,
  ];
}

// The owner's own decisions on sources, the latest per item. Lines by anyone else never count as the owner's.
export function ownerApprovals(d) {
  const out = new Map();
  for (const l of d.approvals ?? []) if (l.by === 'owner' && l.kind === 'source' && ['approve', 'reject'].includes(l.decision)) out.set(l.item, l);
  return [...out.values()];
}
export const ownerStamp = l => `${l.decision === 'approve' ? 'Approved' : 'Set aside'} by the owner, ${time(l.at)}`;

export function replayText(d) {
  const own = ownerApprovals(d), when = day(d.recorded_at);
  return {
    banner: `Replay of a real plan, recorded ${when}. No model is called now.${own.length ? ` Decisions shown are the owner's, ${day(own.at(-1).at)}.` : ''}`,
    by: `Planned by Claude on ${when}`,
    h1: own.length ? 'Check each source.' : 'Claude planned this.',
    l2: own.length ? 'Nothing loads without you.' : `${word(d.calls.length)} ${plural(d.calls.length, 'call')}. ${word(d.sources.length)} ${plural(d.sources.length, 'source')} proposed.`,
    meter: `${usd(d.calls.reduce((a, c) => a + c.usd, 0))} spent`,
    revise: 'Revise works on a live run.',
    decide: own.length ? 'Decide yourself' : '',
  };
}

// The replay's words (app.html?mock=1), all computed from docs/data/sample-run.json, which scripts/make_sample_run.py
// builds from the real run folder and the ledger. Pure: no DOM, no clock. tests/js/receipt.test.mjs recomputes every
// line from the run folder.
const nf = n => Number(n).toLocaleString('en-US');
const usd = n => `$${Number(n).toFixed(2)}`;
const usd3 = n => `$${Number(n).toFixed(3)}`; // each call to a tenth of a cent, so the calls add up to the run's total on screen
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
    ...d.calls.map(c => `call ${c.n}  ${String(c.model).replace(/^claude-/, '')}  ${STEP[c.step] ?? c.step}  ${nf(c.input_tokens)} in · ${nf(c.output_tokens)} out · ${usd3(c.usd)} · ${c.seconds} s`),
    `fetched ${d.fetches.length} ${plural(d.fetches.length, 'source')} · ${ok} ok${bad.length ? ` · ${bad.length} not found (${[...new Set(bad.map(f => bare(f.host)))].join(', ')})` : ''}`,
    `${d.sources.length} proposed · ${n} import data · ${count('reference')} reference only · ${count('not_found')} not found`,
    ...(sameAsPipeline(d) ? [`The ${n} that import are the same ${word(n).toLowerCase()} sources the fixed pipeline uses.`] : []),
    `this run ${usd3(d.calls.reduce((a, c) => a + c.usd, 0))}, rounded to ${usd(d.calls.reduce((a, c) => a + c.usd, 0))} · all attempts ${usd(d.attempts_usd)}`,
  ];
}

// The owner's own decisions on sources, the latest per item. Lines by anyone else never count as the owner's.
export function ownerApprovals(d) {
  const out = new Map();
  for (const l of d.approvals ?? []) if (l.by === 'owner' && l.kind === 'source' && ['approve', 'reject'].includes(l.decision)) out.set(l.item, l);
  return [...out.values()];
}
export const ownerStamp = l => `${l.decision === 'approve' ? 'Approved' : 'Set aside'} by the owner, ${time(l.at)}`;
// The same recorded line as a decision-tray entry (decide.js). It keeps its own label: the owner's, read from the recorded
// run, never "You" and never a decision made in this browser.
export const ownerEntry = l => ({ id: `rec:${l.item}:${l.at}`, decision: l.decision, note: l.note ?? '', who: 'Owner', tag: `replay, recorded ${day(l.at)}`, at: l.at,
  where: `Replay · recorded ${time(l.at)}. Read from the recorded run, not decided in this browser.` });

export function replayText(d) {
  const own = ownerApprovals(d), when = day(d.recorded_at);
  return {
    banner: `Replay of a real plan, recorded ${when}. No model is called now.${own.length ? ` Decisions shown are the owner's, ${day(own.map(l => l.at).sort().at(-1))}.` : ''}`,
    by: `Planned by the domain agent on ${when}`,
    h1: own.length ? 'Check each source.' : 'The domain agent planned this.',
    l2: own.length ? 'Nothing loads without you.' : `${word(d.calls.length)} ${plural(d.calls.length, 'call')}. ${word(d.sources.length)} ${plural(d.sources.length, 'source')} proposed.`,
    revise: 'Revise works on a live run.',
    decide: own.length ? 'Decide yourself' : '',
  };
}

// After "Load approved" in the replay: what a live run would load from the viewer's own decisions. Nothing loads here and
// nothing is checked. said(source_id) is 'approve' or not. Each sha256 is the committed slice's (app-worker/slices/manifest.json).
// As in the hosted import, nothing loads without the ingredient taxonomy: the other sources point at its ingredients.
// inTab: the slices Relate holds in this tab (app.html's pane loads one per approve); those rows say so.
export function replayLoad(d, said, inTab = []) {
  const src = Object.entries(d.load.loaded.sources), base = src.some(([id, x]) => x.slice === 'off' && said(id) === 'approve');
  const rows = src.map(([id, x]) => {
    const loads = base && said(id) === 'approve';
    return { id, loads, text: loads && inTab.includes(x.slice) ? `Loaded in this tab from the committed slice, sha256 ${x.sha256.slice(0, 12)}.`
      : loads ? `Would load the committed slice, sha256 ${x.sha256.slice(0, 12)}.`
      : said(id) === 'approve' ? 'Does not load: it points at the ingredient taxonomy, which is not approved.' : 'Not approved. Does not load.' };
  });
  if (rows.some(r => r.loads) && rows.every(r => !r.loads || inTab.includes(d.load.loaded.sources[r.id].slice))) {
    return { h1: 'Your decisions.', l2: 'Loaded in this tab only.', rows, line: 'Replay. These loaded into Relate in this tab. Nothing was sent.' };
  }
  return { h1: 'Your decisions.', l2: 'Nothing loads in a replay.', rows,
    line: `Replay. Nothing loads now. In a live run ${rows.some(r => r.loads) ? 'these load into Relate.' : 'nothing would load from these decisions.'}` };
}

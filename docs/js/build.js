// The Build screen, left column: Claude's recorded plan, read from docs/data/sample-run.json and labelled a replay.
// Importable in Node (the tests): every DOM touch is guarded.
import { day, kindOf, TAG, sameAsPipeline } from './receipt.js';
import { nice } from './labels.js';
import { esc } from './views.js';
import { CLUSTERS } from './grow.js';

// the rule of app.js modelName (app.js runs a page, so it is not imported): claude-opus-5-5 reads Opus 5.5
const modelName = id => String(id ?? '').replace(/^claude-([a-z]+)-(\d+)-(\d+)$/, (_, m, a, b) => `${m[0].toUpperCase()}${m.slice(1)} ${a}.${b}`);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

export function planView(d) {
  const links = sameAsPipeline(d), byId = new Map(d.sources.map(s => [s.source_id, s]));
  return {
    chip: `Replay · Claude's plan, recorded ${day(d.recorded_at)}`,
    note: d.brief.note,
    needs: d.plan.needs.map(n => ({ id: n.id, name: cap(nice(n.id)), sources: n.sources.map(s => {
      const row = byId.get(s.source_id), kind = row?.kind ?? kindOf(s);
      // a cluster only for a source that imports into the pipeline's own graph Source, and only when the whole plan matches the pipeline
      const cluster = (links && kind === 'imports' && row?.graph_source && CLUSTERS.find(c => c.source === row.graph_source)?.id) || null;
      return { id: s.source_id, kind, tag: TAG[kind], cluster };
    }) })),
    spend: `${[...new Set(d.calls.map(c => modelName(c.model)))].join(', ')} · ${d.calls.length} calls · $${d.ledger.total.toFixed(2)}`,
    links,
  };
}

export function mountPlan(host, d, chip = planView(d).chip) {
  const v = planView(d);
  const dot = s => `<i class="sh-dot ${s.kind}" role="img" title="${esc(s.tag)}" aria-label="${esc(s.tag)}" data-source="${esc(s.id)}"${s.cluster ? ` data-cluster="${s.cluster}"` : ''}></i>`;
  host.innerHTML = `<p class="sh-chip sh-replay">${esc(chip)}</p>
<blockquote class="sh-note">${esc(v.note)}</blockquote>
<ol class="sh-needs" data-names tabindex="0" aria-label="Needs in the plan">
${v.needs.map((n, i) => `<li style="--i:${i}"><span>${esc(n.name)}</span> <span class="sh-dots">${n.sources.map(dot).join('')}</span></li>`).join('\n')}
</ol>
<p class="sh-spend">${esc(v.spend)}</p>
<p class="sh-chip">Owner approval: not yet</p>`;
}

if (typeof document !== 'undefined') {
  const host = document.getElementById('shPlan');
  fetch('data/sample-run.json').then(r => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then(d => mountPlan(host, d))
    .catch(() => { host.innerHTML = '<p class="sh-note">The replay could not load.</p>'; });
}

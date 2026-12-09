// The Build screen. Left: Claude's recorded plan, read from docs/data/sample-run.json and labelled a replay.
// Right: the graph as Relate writes it in this tab, painted from the tally of its own stats.
// Importable in Node (the tests): every DOM touch is guarded.
import { day, kindOf, TAG, sameAsPipeline } from './receipt.js';
import { nice } from './labels.js';
import { esc } from './views.js';
import { CLUSTERS, pacer, placeClusters, paintGrowth } from './grow.js';
import { engine, onShow, growth, clock } from './show.js';
import { COUNT } from './hood.js';
import { TEXT } from './smart.js';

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
<blockquote class="sh-note" data-names>${esc(v.note)}</blockquote>
<ol class="sh-needs" data-names tabindex="0" aria-label="Needs in the plan">
${v.needs.map((n, i) => `<li style="--i:${i}"><span>${esc(n.name)}</span> <span class="sh-dots">${n.sources.map(dot).join('')}</span></li>`).join('\n')}
</ol>
<p class="sh-spend">${esc(v.spend)}</p>
<p class="sh-chip">Owner approval: not yet</p>`;
}

if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id), host = $('shPlan');
  fetch('data/sample-run.json').then(r => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then(d => mountPlan(host, d))
    .catch(() => { host.innerHTML = '<p class="sh-note">The replay could not load.</p>'; });

  const stage = $('shStage'), canvas = $('shCanvas'), ctx = canvas.getContext('2d'), end = $('shEnd'), line = $('shLine'), again = $('shAgain');
  const out = { nodes: $('shNodes'), rels: $('shRels'), statements: $('shStatements') }, secs = $('shSecs');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, n = x => x.toLocaleString('en-US');
  let places = null, done = false;
  const grew = new Map(); // cluster id -> [count, when it last rose]
  // The canvas is its box times devicePixelRatio, measured again whenever the box changed. False while Build is not on screen.
  const fit = () => {
    const d = devicePixelRatio || 1, w = stage.clientWidth, h = stage.clientHeight, cw = Math.round(w * d), ch = Math.round(h * d);
    if (!w || !h) return false;
    if (!places || canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; ctx.setTransform(d, 0, 0, d, 0, 0); places = placeClusters(w, h); }
    return true;
  };
  const draw = now => {
    for (const k in out) out[k].textContent = n(growth[k]);
    secs.textContent = (((clock.t1 || performance.now()) - clock.t0) / 1000).toFixed(1);
    for (const el of host.querySelectorAll('[data-cluster]')) { // a plan source linked to a cluster lights while that cluster grows
      const id = el.dataset.cluster, c = growth.count(id), was = grew.get(id) ?? [0, -1e9], at = c > was[0] ? performance.now() : was[1];
      grew.set(id, [c, at]);
      el.classList.toggle('on', !done && performance.now() - at < 300);
    }
    return fit() && paintGrowth(ctx, growth, places, now);
  };
  const frame = now => { if (draw(now) || !done) requestAnimationFrame(frame); }; // stops once the load is over and its last dots have settled
  const settled = () => { if (done) draw(Infinity); };

  engine.grow(pacer(24)).then(wf => {
    done = true;
    draw(still || document.hidden ? Infinity : performance.now());
    const c = wf.act('count', () => wf.query(COUNT)[0]);
    line.textContent = `${n(c.nodes)} nodes · ${n(c.rels)} relationships`;
    canvas.setAttribute('aria-label', line.textContent);
    end.hidden = false;
  }, () => {
    done = true;
    line.textContent = TEXT.failed; again.textContent = 'Try again'; $('shDesign').hidden = true;
    canvas.setAttribute('aria-label', TEXT.failed);
    end.hidden = false;
  });
  if (!still) requestAnimationFrame(frame); // under reduced motion the picture is painted once, at the end
  addEventListener('resize', settled);
  onShow('build', Object.assign(settled, { again: settled })); // back on Build, or first here after another screen loaded the graph
  again.addEventListener('click', () => { location.hash = '#build'; location.reload(); });
}

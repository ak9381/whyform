// The Build screen. Left: the domain agent's recorded plan, read from docs/data/live-run.json (scripts/make_live_run.py) and labelled a replay.
// Right: the graph as Relate writes it in this tab, painted from the tally of its own stats.
// With ?live=1 on this machine and scripts/live_plan.py answering, the plan is asked for now; in every other case it is the replay.
// Importable in Node (the tests): every DOM touch is guarded.
import { day, kindOf, TAG, sameAsPipeline } from './receipt.js';
import { nice } from './labels.js';
import { esc } from './views.js';
import { CLUSTERS, pacer, placeClusters, paintGrowth, layers, labelsOf } from './grow.js';
import { engine, onShow, growth, clock } from './show.js';
import { COUNT } from './hood.js';
import { TEXT } from './smart.js';
import { wireframeNode } from './wireframe.js';
import { readPicks, pickedChip, pickedTitle, want } from './refgraph.js';

// the rule of app.js modelName (app.js runs a page, so it is not imported): claude-opus-5-5 reads Opus 5.5
const modelName = id => String(id ?? '').replace(/^claude-([a-z]+)-(\d+)-(\d+)$/, (_, m, a, b) => `${m[0].toUpperCase()}${m.slice(1)} ${a}.${b}`);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const COLOR = Object.fromEntries(CLUSTERS.map(c => [c.id, c.color])), NAME = Object.fromEntries(CLUSTERS.map(c => [c.id, c.name]));

// A plan edge, in the box's own pixels: from a source dot at (x1, y1) to the rim of its cluster's disc (cx, cy, r).
// It leaves level and lands on the rim along the straight line, so it reads as a line to that disc and stops there.
export function edgePath(x1, y1, cx, cy, r) {
  const d = Math.hypot(cx - x1, cy - y1) || 1, x2 = cx - (cx - x1) / d * r, y2 = cy - (cy - y1) / d * r, f = v => Math.round(v * 10) / 10;
  return `M${f(x1)} ${f(y1)}C${f(x1 + (x2 - x1) * 0.4)} ${f(y1)} ${f(x2 - (cx - x1) / d * 60)} ${f(y2 - (cy - y1) / d * 60)} ${f(x2)} ${f(y2)}`;
}

// The tray under the graph: one item per pick, in the order readPicks gives. No string here holds a section or site id.
export const trayItems = picks => picks.map((p, i) => ({ label: `Section ${i + 1}${p.pattern ? `: ${p.pattern}` : ''}, open in Relate`, why: p.why ?? '', svg: wireframeNode(p.section, 72).svg }));
export const trayRows = growWidth => (growWidth >= 990 ? 1 : 2); // twelve 72 px tiles and their gaps need about 974 px
// Where a tile starts its lift: a dot on the Design disc (a point inside the stage), given the box the layout gave the tile.
export const liftFrom = (tile, stage, disc) => `translate(${Math.round(stage.left + disc.x - tile.left - tile.width / 2)}px, ${Math.round(stage.top + disc.y - tile.top - tile.height / 2)}px) scale(0.1)`;

// The load pauses so the picture can paint. A tab Chrome throttles (a covered window, a debugger) stretches each pause to
// about a second, and the wall clock then reads minutes for a load that ran seconds. paused() is the time spent in those pauses.
export function workClock(pace, now = () => performance.now()) {
  let waited = 0, since = null;
  return {
    step: q => { const p = pace(q); if (!p) return; since = now(); return p.then(() => { waited += now() - since; since = null; }); },
    paused: () => waited + (since === null ? 0 : now() - since),
  };
}

// The Build screen opens on an empty graph and waits for a press ('1', the default); ?demo=0 grows it at once.
export const DEMO = '1';
// The demo's pace: a wait after every statement, a longer one when the next layer has begun. It only waits: every statement
// is still run by Relate and every count is still Relate's. rank: grow.js layers().
export function demoPace(pace, rank, { gap = 32, beat = 300, wait = ms => new Promise(r => setTimeout(r, ms)), hidden = () => document.hidden } = {}) {
  let last = null;
  return q => {
    if (hidden()) return pace(q); // Chrome slows a hidden tab's timers to about one a second
    const at = labelsOf(q.text), k = at ? rank(at) : last, ms = last !== null && k !== last ? beat : gap;
    last = k;
    return wait(ms);
  };
}

export const LOCAL = 'http://127.0.0.1:8791'; // scripts/live_plan.py
export const LIVE_TEXT = { ready: 'Live · domain agent, from this machine', planning: 'Live · domain agent is planning now', done: t => `Live · domain agent planned this at ${t}` };
export const DRY_TEXT = 'Dry run · recorded calls';
const isLocal = host => host === 'localhost' || host === '127.0.0.1';

export function modeOf(health, host) {
  if (!isLocal(host) || health?.ok !== true) return 'replay';
  if (health.dry === true) return 'dry';
  return health.key === true && health.dry === false ? 'live' : 'replay';
}

// No request at all unless the page is local and asked with ?live=1: a refused connection is a console error.
export async function probe(fetchFn = fetch, host = location.hostname, search = location.search) {
  if (!isLocal(host) || new URLSearchParams(search).get('live') !== '1') return null;
  try {
    const r = await fetchFn(`${LOCAL}/health`, { signal: AbortSignal.timeout(800) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

// Starts one run and polls it every 2 s for at most five minutes. Never throws: { run } or { error }.
export async function runLive(body, { fetchFn = fetch, wait = ms => new Promise(r => setTimeout(r, ms)), onTick } = {}) {
  try {
    const ask = async (path, init) => {
      const r = await fetchFn(LOCAL + path, init).catch(() => { throw new Error('The planner on this machine did not answer.'); }); // not the browser's own words
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `The planner answered ${r.status}.`);
      return j;
    };
    const { id } = await ask('/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    for (let i = 0; i < 150; i++) {
      await wait(2000);
      const s = await ask(`/runs/${id}`);
      if (s.status === 'failed') return { error: s.error || 'The run failed.' };
      onTick?.({ calls: s.calls, fetches: s.fetches });
      if (s.status === 'done') return { run: s.run };
    }
    return { error: 'No plan after five minutes.' };
  } catch (e) { return { error: e.message }; }
}

export function planView(d) {
  // a plan made now may come without its receipt (sources, pipeline_sources): it still draws, with no line to a cluster
  const links = !!d.sources && !!d.pipeline_sources && sameAsPipeline(d), byId = new Map((d.sources ?? []).map(s => [s.source_id, s]));
  return {
    chip: `Replay · domain agent plan, recorded ${day(d.recorded_at)}`,
    note: d.brief.note,
    needs: d.plan.needs.map(n => ({ id: n.id, name: cap(nice(n.id)), sources: n.sources.map(s => {
      const row = byId.get(s.source_id), kind = row?.kind ?? kindOf(s);
      // a cluster only when the whole plan matches the pipeline (links: a line reads as "the plan made
      // this graph"), and then only for a source whose own receipt row imports into one of the pipeline's graph Sources
      // same: the cluster built from the very source this row imports. It ties one card to one cluster and draws no line.
      const same = (kind === 'imports' && row?.graph_source && d.pipeline_sources?.includes(row.graph_source) && CLUSTERS.find(c => c.source === row.graph_source)?.id) || null;
      return { id: s.source_id, kind, tag: TAG[kind], cluster: links ? same : null, same };
    }) })),
    spend: `${[...new Set(d.calls.map(c => modelName(c.model)))].join(', ')} · ${d.calls.length} calls · $${d.ledger.total.toFixed(2)}`,
    links,
  };
}

export function mountPlan(host, d, chip = planView(d).chip) {
  const v = planView(d);
  const dot = s => `<i class="sh-dot ${s.kind}" role="img" title="${esc(s.tag)}" aria-label="${esc(s.tag)}" data-source="${esc(s.id)}"${s.same ? ` data-same="${s.same}"` : ''}${s.cluster ? ` data-cluster="${s.cluster}" style="--c:${COLOR[s.cluster]}"` : ''}></i>`;
  host.innerHTML = `<p class="sh-chip sh-replay">${esc(chip)}</p>
<blockquote class="sh-note" data-names>${esc(v.note)}</blockquote>
<ol class="sh-needs" data-names tabindex="0" aria-label="Needs in the plan">
${v.needs.map((n, i) => `<li style="--i:${i}"><span>${esc(n.name)}</span> <span class="sh-dots">${n.sources.map(dot).join('')}</span></li>`).join('\n')}
</ol>
<p class="sh-spend">${esc(v.spend)}</p>`;
}

if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id), host = $('shPlan');
  const sample = () => fetch('data/live-run.json').then(r => (r.ok ? r.json() : Promise.reject(new Error(r.status))));
  const replay = () => sample().then(d => mountPlan(host, d)).catch(() => { host.innerHTML = '<p class="sh-note">The replay could not load.</p>'; });

  const stage = $('shStage'), canvas = $('shCanvas'), ctx = canvas.getContext('2d'), end = $('shEnd'), line = $('shLine'), again = $('shAgain');
  const out = { nodes: $('shNodes'), rels: $('shRels'), statements: $('shStatements') }, secs = $('shSecs');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, n = x => x.toLocaleString('en-US');
  const demo = (new URLSearchParams(location.search).get('demo') ?? DEMO) === '1', start = $('shStart');
  let places = null, done = false, work = workClock(pacer());
  const grew = new Map(); // cluster id -> [count, when it last rose]
  // The plan's edges: one path per source that became a cluster, redrawn from where the dot and the disc are now.
  const edges = $('shEdges'), box = edges.parentNode;
  const wire = () => {
    if (!places) return;
    const o = box.getBoundingClientRect(), st = stage.getBoundingClientRect();
    edges.innerHTML = [...host.querySelectorAll('[data-cluster]')].filter(el => !demo || growth.count(el.dataset.cluster)).map(el => {
      const b = el.getBoundingClientRect(), p = places.get(el.dataset.cluster);
      return `<path${el.classList.contains('on') ? ' class="on"' : ''} stroke="${COLOR[el.dataset.cluster]}" d="${edgePath(b.right + 3 - o.left, b.top + b.height / 2 - o.top, st.left - o.left + p.x, st.top - o.top + p.y, p.r + 4)}"/>`;
    }).join('');
  };
  host.addEventListener('animationend', wire); // a need's card has slid into place
  // The canvas is its box times devicePixelRatio, measured again whenever the box changed. False while Build is not on screen.
  const fit = () => {
    const d = devicePixelRatio || 1, w = stage.clientWidth, h = stage.clientHeight, cw = Math.round(w * d), ch = Math.round(h * d);
    if (!w || !h) return false;
    if (!places || canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; ctx.setTransform(d, 0, 0, d, 0, 0); places = placeClusters(w, h); }
    return true;
  };
  const draw = now => {
    for (const k in out) out[k].textContent = n(growth[k]);
    secs.textContent = (clock.t0 ? Math.max(0, (clock.t1 || performance.now()) - clock.t0 - work.paused()) / 1000 : 0).toFixed(1); // 0.0 until a load begins
    if (demo) for (const el of host.querySelectorAll('[data-same]')) if (growth.count(el.dataset.same)) { // a card lights once the cluster built from its own source has nodes
      const li = el.closest('li');
      li.classList.add('lit'); li.title = `${NAME[el.dataset.same]} is built from this source. The graph file is from the fixed pipeline.`;
    }
    for (const el of host.querySelectorAll('[data-cluster]')) { // a plan source linked to a cluster lights while that cluster grows
      const id = el.dataset.cluster, c = growth.count(id), was = grew.get(id) ?? [0, -1e9], at = c > was[0] ? performance.now() : was[1];
      grew.set(id, [c, at]);
      el.classList.toggle('on', !done && performance.now() - at < 300);
    }
    if (!fit()) return false;
    wire();
    return paintGrowth(ctx, growth, places, now, demo);
  };
  const frame = now => { if (draw(now) || !done) requestAnimationFrame(frame); }; // stops once the load is over and its last dots have settled
  const settled = () => { if (done) draw(Infinity); };

  // The domain agent's picks, as wireframe tiles under the graph. They lift out of the Design disc once; each one opens in Relate.
  const tray = (run, picks, sections) => {
    const ol = Object.assign(document.createElement('ol'), { id: 'shPicks' }), chips = Object.assign(document.createElement('p'), { className: 'sh-picked' });
    ol.setAttribute('aria-label', 'Picked sections');
    trayItems(picks).forEach((it, i) => {
      const a = Object.assign(document.createElement('a'), { href: '#hood', innerHTML: it.svg });
      a.setAttribute('aria-label', it.label);
      if (it.why) a.firstElementChild.prepend(Object.assign(document.createElementNS('http://www.w3.org/2000/svg', 'title'), { textContent: it.why }));
      a.addEventListener('click', () => { want.section = picks[i].id; });
      ol.appendChild(document.createElement('li')).appendChild(a);
    });
    const chip = (text, title) => { if (text) chips.appendChild(Object.assign(document.createElement('span'), { className: 'sh-chip', textContent: text, title })); };
    chip(`${picks.length} of ${n(sections)} sections`, '');
    chip(pickedChip(run), pickedTitle(run)); // the picks run is not the plan run on the left: its chip stays its own
    const rows = () => { const w = stage.parentNode.offsetWidth; if (w) ol.dataset.rows = trayRows(w); }; // 0 while Build is not on screen
    rows(); addEventListener('resize', rows); onShow('build', Object.assign(rows, { again: rows }));
    stage.after(ol, chips);
    draw(still || document.hidden ? Infinity : performance.now()); // the stage gave up height: the picture is placed again before the tiles are measured against it
    const disc = places?.get('design');
    if (still || document.hidden || !disc || !stage.clientWidth) return;
    const st = stage.getBoundingClientRect();
    [...ol.children].forEach((li, i) => li.animate([{ transform: liftFrom(li.getBoundingClientRect(), st, disc), opacity: .9 }, { transform: 'none', opacity: 1 }],
      { duration: 600, delay: i * 60, easing: 'cubic-bezier(.2, .7, .2, 1)', fill: 'backwards' }));
  };

  let grown = false;
  const grow = () => { // once: on the "Grow the graph" press in the replay (at once with ?demo=0), after the plan (or the choice of the replay) when a planner answers
    if (grown) return;
    grown = true;
    start.hidden = true; box.dataset.state = 'growing';
    const rank = layers([...host.querySelectorAll('[data-same]')].map(el => el.dataset.same)); // the plan's clusters first, in the plan's order
    if (demo && !still) work = workClock(demoPace(pacer(), rank));
    engine.grow(q => work.step(q), demo ? rank : undefined).then(wf => {
      done = true; box.dataset.state = 'grown';
      draw(still || document.hidden ? Infinity : performance.now());
      const c = wf.act('count', () => wf.query(COUNT)[0]);
      line.textContent = `${n(c.nodes)} nodes · ${n(c.rels)} relationships`;
      canvas.setAttribute('aria-label', line.textContent);
      line.classList.add('sr-only'); // the counts above it already show these two numbers
      end.hidden = false;
      const { run, picks, n: sections } = wf.act('picks', () => readPicks(wf));
      if (picks.length) tray(run, picks, sections);
    }, () => {
      done = true; box.dataset.state = 'failed';
      line.textContent = TEXT.failed; again.textContent = 'Try again'; again.removeAttribute('aria-label'); $('shDesign').hidden = true;
      canvas.setAttribute('aria-label', TEXT.failed);
      end.hidden = false;
    });
    if (!still) requestAnimationFrame(frame); // under reduced motion the picture is painted once, at the end
  };
  addEventListener('resize', settled);
  onShow('build', Object.assign(() => { grow(); settled(); }, { again: settled })); // back on Build, or first here after another screen loaded the graph
  again.addEventListener('click', () => { location.hash = '#build'; location.reload(); });

  probe().then(async health => {
    const mode = modeOf(health, location.hostname);
    if (mode === 'replay') {
      if (!demo) grow();
      await replay();
      if (demo && !grown) { // the empty start: nothing is asked of Relate until the press
        box.dataset.state = 'empty'; start.hidden = false; draw(Infinity);
        start.addEventListener('click', grow, { once: true });
        for (const f of ['../data/graph.json', '../vendor/relate/relate_bg.wasm']) fetch(new URL(f, import.meta.url)).catch(() => {}); // warms the cache, so the press is answered at once
      }
      if (document.documentElement.dataset.live === 'true' && !isLocal(location.hostname)) // the hosted run happens in app.html's own gate
        host.querySelector('.sh-replay')?.insertAdjacentHTML('afterend', '<a class="pill red" href="app.html">Run it live</a>');
      return;
    }
    // dry mode: the same controls and flow, and no chip that says Live
    const text = mode === 'live' ? LIVE_TEXT : { ready: DRY_TEXT, planning: DRY_TEXT, done: () => DRY_TEXT };
    const chip = Object.assign(document.createElement('p'), { className: `sh-chip ${mode === 'live' ? 'sh-live' : 'sh-replay'}`, textContent: text.ready });
    host.replaceChildren(chip, $('liveTpl').content.cloneNode(true));
    const form = host.querySelector('form'), note = $('shNote'), ask = $('shAsk'), tick = $('shTick');
    sample().then(d => { note.value ||= d.brief.note; }, () => {});
    let left = false; // the replay was chosen, or an error fell back to it: a run that lands later is not shown
    const fallback = async msg => {
      left = true;
      await replay();
      if (msg) { const p = Object.assign(document.createElement('p'), { className: 'sh-err', textContent: msg }); p.setAttribute('role', 'alert'); host.prepend(p); }
      grow();
    };
    $('shWatch').addEventListener('click', () => fallback());
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (ask.disabled) return;
      ask.disabled = note.readOnly = true;
      chip.textContent = text.planning;
      const out = await runLive({ note: note.value.trim() }, { onTick: t => { tick.textContent = `${t.calls} calls · ${t.fetches} pages read`; } });
      if (left) return;
      if (out.error) return fallback(out.error);
      try {
        mountPlan(host, out.run, text.done(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })));
        if (mode === 'live') host.querySelector('.sh-chip').className = 'sh-chip sh-live';
      } catch { return fallback('The plan could not be shown.'); }
      grow();
    });
  });
}

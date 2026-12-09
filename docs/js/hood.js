// Under the hood: what Relate did for each action in this tab, and a read-only Cypher console on the same copy.
// Everything shown comes from the engine's query hook (wf.onQuery) or from a statement run here. Nothing is staged.
//   const hood = mountHood(host, { wf, pid, live, onReset, bars });
// hoodCore is the same thing without a page (state and actions only); tests drive it.
// Mount before the page's first write: typed queries run on a second copy that replays the writes the hood saw.
// A host that must write first passes them as `ran` (the {text, params} its own wf.onQuery collected).
import { WALK, CROSS_LAYER, NEAREST, IMPACT, IMPACT_WALK, impactKeys, approvalWords } from './engine.js';
import { loadCatalogue } from './catalogue.js';
import { guard, readOnly, settle, MAX_HOPS, MAX_ROWS, CYPHER_MS } from './cyguard.js';

export const RELATE = 'relate-wasm 1.5.0'; // docs/vendor/relate/LICENSE-NOTE.md
export const HOSTED_MCP = 'https://whyform-mcp.told-you-so.workers.dev/mcp'; // as studio.js
export const APP_HEALTH = 'https://whyform-app.told-you-so.workers.dev/api/health'; // APP_ORIGIN in app.js
// relate-db 1.5.0 ships no command of its own; this one (whyform/__main__.py) reads a temporary copy of the store with the console's guards.
export const CLI = 'python -m whyform cypher "MATCH (n) RETURN count(n) AS nodes"';
export const COUNT = 'MATCH (n) OPTIONAL MATCH (n)-[r]->() RETURN count(DISTINCT n) AS nodes, count(r) AS rels, '
  + 'count(DISTINCT CASE WHEN n:Recall THEN n END) AS recalls, '
  + 'count(DISTINCT CASE WHEN n.catalogue = true OR n.supplier = true THEN n END) AS bars, ' // bars: the real bars and their shared part, once loaded
  + 'count(DISTINCT CASE WHEN n:Client THEN n END) AS taste'; // the node a saved taste adds (the studio, never the landing)
// How deep the allergen sits in each real bar that reaches it: the fewest IS_A hops from an ingredient of the bar to one that carries it.
export const DEPTH = 'MATCH (:Allergen {id: $allergen})<-[:CARRIES]-(x:Ingredient)\n'
  + 'MATCH up=(x)<-[:IS_A*0..8]-(i:Ingredient)\n'
  + 'MATCH (i)<-[:CONTAINS*1..2]-(p:Product {catalogue: true})\n'
  + 'WITH p, min(length(up)) AS hops\n'
  + 'RETURN hops, count(p) AS bars\n'
  + 'ORDER BY hops';
// Nodes that were not in the graph file, by what the count statement found: the header says so whenever there are any.
export const addedLine = c => [c.bars && `${num(c.bars)} real-bar nodes`, c.taste && `${num(c.taste)} taste node${c.taste === 1 ? '' : 's'}`].filter(Boolean).join(' and ');
// Every decision line on every source, with what is needed to read it straight: its kind, who decided, the run, and
// whether that run was scripted or a fixture. Same column names as CROSS_LAYER.
export const APPROVAL_JOIN = 'MATCH (r:Run)-[:DECIDED]->(ap:Approval)-[:OF]->(s:Source)\n'
  + 'RETURN s.id AS source, ap.kind AS kind, ap.decision AS decision, ap.by AS decided_by, ap.at AS decided_at, '
  + 'r.id AS run, r.scripted AS scripted, r.fixture AS fixture\n'
  + 'ORDER BY source, decided_at';
// One plain sentence per row: only an approve line on a source can be an approval, and approvalWords decides whose.
export const approvalLines = rows => rows.map(r => `${r.source}: ${r.decision === 'approve' && r.kind === 'source' ? approvalWords(r) : `${r.decision} (${r.kind}), not a source approval`}.`);
const BARS = 'MATCH (p:Product {catalogue: true}) RETURN count(p) AS n';
export const LOG_MAX = 12, FOLD_MS = 300, SHOWN_ROWS = 20, PING_MS = 8000;
const KEY = 'wf-hood';

export const fmtMs = ms => (ms < 10 ? (Math.round(ms * 10) / 10).toFixed(1) : String(Math.round(ms)));
const num = n => Number(n).toLocaleString('en-US');
const plural = (n, word) => `${num(n)} ${n === 1 ? word : word.replace(/y$/, 'ie') + 's'}`;
const bare = id => String(id).replace(/^[a-z]+:/, '').replaceAll('-', ' ');
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// One log line: `drag ×14 · 9.0 ms avg` for folded repeats, else `swap · 6 queries · 41 ms`.
export const logLine = e => e.note ?? (e.times > 1 ? `${e.action} ×${e.times} · ${fmtMs(e.ms / e.times)} ms avg`
  : `${e.action} · ${plural(e.queries, 'query')} · ${fmtMs(e.ms)} ms`);
// Now shows one statement closed: "Show all" is offered whenever the action ran more than one, or the one runs past three lines.
export const hasMore = (e, lines) => e.stmts.length + e.cut > 1 || lines > 3;
export const nowLine = e => `${plural(e.queries, 'query')} · ${fmtMs(e.ms)} ms · ${plural(e.rows, 'row')}`;
export const statusLine = e => `last query: ${e.action} · ${fmtMs(e.last)} ms`; // the last statement's own time

// Whose answer may fill the console's output. Run, Reset and choosing a preset each take a turn; an answer that comes
// back late is shown only if it is still its turn and the text is still what was asked.
//   'show': fill the output. 'keep': a later Run already answered for the text on screen, leave it. 'stale': clear it and say so.
export function consoleTurns() {
  let turn = 0, done = null; // done: {turn, text} of the answer now on screen
  return {
    take: () => ++turn,
    settle(my, asked, now) {
      if (my === turn && asked === now) { done = { turn, text: asked }; return 'show'; }
      return done && done.turn === turn && done.text === now ? 'keep' : 'stale';
    },
  };
}
export const STALE = 'The earlier query answered. Run this one again.';
export const WAIT = 'One query at a time. Wait for the last one, or press Reset.';
export const NEXT_UP = 'Still loading the console\'s copy. Your query runs as soon as it is ready.';
// The proof column leads: a result with `types` (the cross-layer statement's node types) shows it first, not four screens to the right.
export const colOrder = cols => [...cols.filter(c => c === 'types'), ...cols.filter(c => c !== 'types')];
// The load's own statements (engine.js Whyform.load): never replayed, the second copy runs its own load.
const LOAD_SHAPES = /^(UNWIND \$r AS r CREATE \(n:|UNWIND \$e AS e MATCH \(a:\w+ \{id: e\.a\}\)|MATCH \(e:Embedding\) SET e\.loc = point|CREATE POINT INDEX embedding_loc)/;

export function hoodCore({ wf, pid, viewer = 'allergy-parent', ingredient = 'en:whey-protein-isolate', allergen = 'en:milk',
  live = false, onReset, bars, store, fetch: fetchFn, makeWorker, budgetMs = CYPHER_MS, loadMs = 120000, ran = [], onChange = () => {} }) {
  const net = (...a) => (fetchFn ?? globalThis.fetch)(...a);
  const core = { count: 0, log: [], loaded: null, now: null, store: null, impactResult: null, cross: null, live };
  let open = false; // true while one synchronous act is still reporting

  // ---------- the hook: every statement the engine really sent ----------
  let second = null, ready = null, waiting = null, askId = 0; // the console's second copy (below)
  const isWrite = text => { try { readOnly(text); return false; } catch { return true; } };
  // Every write the page's engine ran, in order, for the console's second copy: those since the hood opened (from the
  // hook) and, before them, `ran`: what the host says it ran before mounting ({text, params} from its own onQuery; the
  // load's own statements may be in it and are left out).
  const writes = ran.filter(q => !q.error && isWrite(q.text) && !LOAD_SHAPES.test(q.text)).map(q => ({ w: q.text, params: q.params }));
  function record(q, counted = true) {
    if (counted) core.count += 1;
    const action = q.action ?? 'query', at = performance.now();
    let e = core.log[0];
    if (!open || !e || e.action !== action) {
      if (e && e.action === action && at - q.ms - e.at < FOLD_MS) { e.times += 1; e.stmts = []; e.cut = 0; } // a repeat that starts within 300 ms folds in
      else { e = { action, times: 1, queries: 0, ms: 0, rows: 0, stmts: [], cut: 0, last: 0, at }; core.log.unshift(e); core.log.length = Math.min(core.log.length, LOG_MAX); }
      open = true;
      queueMicrotask(() => { open = false; });
    }
    e.queries += 1; e.ms += q.ms; e.rows += q.rows; e.at = at; e.last = q.ms;
    if (e.stmts.length < 20) e.stmts.push(q); else e.cut += 1;
    core.now = e;
    onChange('log');
  }
  const before = wf.onQuery;
  wf.onQuery = q => {
    try {
      record(q);
      if (!q.error && isWrite(q.text)) { const w = { w: q.text, params: q.params }; writes.push(w); second?.postMessage(w); }
    } finally { before?.(q); }
  };

  // A log line for something the page did without Relate (the model file's load): no query is counted for it.
  core.note = text => {
    core.log.unshift({ note: text, action: text, times: 1, queries: 0, ms: 0, rows: 0, stmts: [], cut: 0, last: 0, at: performance.now() });
    core.log.length = Math.min(core.log.length, LOG_MAX);
    onChange('log');
  };

  const counts = () => wf.query(COUNT)[0];
  const walkNow = () => JSON.stringify(wf.query(WALK.replace('{hops}', MAX_HOPS), { v: viewer, p: pid }));
  let walkAtLoad;
  core.loaded = wf.act('load', () => { const c = counts(); walkAtLoad = walkNow(); return c; }); // the walk's answer, kept for Reset to check against
  core.counts = core.loaded;
  if (store) core.store = store;
  else if (store !== null) Promise.resolve().then(() => net(new URL('../data/store.json', import.meta.url))).then(r => r.json()).then(s => { core.store = s; onChange('system'); }).catch(() => {});

  // Why the browser and the store differ, only when the numbers say so.
  core.reason = () => {
    const s = core.store, c = core.counts, own = c.nodes - c.bars - (c.taste || 0);
    if (!s || s.nodes === c.nodes) return '';
    const extra = (c.bars ? ` It also holds ${num(c.bars)} nodes for the real bars.` : '') + (c.taste ? ` Your saved taste adds ${num(c.taste)}.` : '');
    return s.nodes - own === s.recalls - c.recalls ? `The browser copy keeps ${num(c.recalls)} of ${num(s.recalls)} recalls.${extra}`
      : `The counts differ: ${num(c.nodes)} nodes here, ${num(s.nodes)} in the store.`;
  };

  // ---------- console ----------
  let nearest = null;
  const nearestParams = () => (nearest ??= wf.act('console', () => ({ model: `whyform-latent-${wf.marketOf(pid)}`, x: 0, y: 0, r: 0.8,
    slots: wf.query('MATCH (s:PageSlot) RETURN s.id AS id ORDER BY id').map(r => r.id) })));
  core.presets = [
    { id: 'cross', name: 'Across every layer', text: () => CROSS_LAYER.trim(), params: () => ({ pid, ing: ingredient, allergen }) },
    { id: 'walk', name: 'The walk', hops: 1, text: h => WALK.replace('{hops}', clampHops(h)), params: () => ({ v: viewer, p: pid }) },
    { id: 'impact', name: `Impact of ${bare(allergen)}`, text: () => IMPACT.Allergen + IMPACT_WALK, params: () => ({ id: allergen, keys: impactKeys('Allergen') }) },
    { id: 'depth', name: `How deep is ${bare(allergen)} in real bars`, text: () => DEPTH, params: () => ({ allergen }) },
    { id: 'approval', name: 'Approval join', text: () => APPROVAL_JOIN, params: () => null, plain: approvalLines },
    { id: 'nearest', name: 'Nearest sections', text: () => NEAREST.trim(), params: nearestParams },
  ];
  // The engine's own statements, byte for byte, run as the engine runs them. Anything else gets every guard.
  const own = new Set([CROSS_LAYER.trim(), NEAREST.trim(), IMPACT.Allergen + IMPACT_WALK]);

  // Runs one console query. Returns {rows, shown, n, ms} or throws the guard's or Relate's own message.
  core.run = (text, params = null) => {
    text = String(text).trim();
    if (!text) throw new Error('Type a query, or pick a preset.');
    const mineOwn = own.has(text), q = mineOwn ? text : guard(text);
    if (mineOwn) readOnly(text);
    const t0 = performance.now();
    const rows = wf.act('console', () => wf.query(q, params));
    const ms = performance.now() - t0;
    if (!mineOwn) settle(rows, ms);
    return { rows, shown: rows.slice(0, SHOWN_ROWS), n: rows.length, ms };
  };

  // ---------- typed queries: a second copy in a worker, so a slow query cannot freeze the page ----------
  // The copy loads on the first typed query, replays this page's writes, and is ended (and later rebuilt) when a
  // query passes the time budget. Presets stay on the page's own engine, where the log sees them.
  const make = makeWorker ?? (typeof Worker === 'undefined' ? null : () => new Worker(new URL('./hood-worker.js', import.meta.url), { type: 'module' }));
  // Ending the worker is the only way to stop it. Whatever went wrong, nothing stays pending and the next typed query builds a new copy.
  const endSecond = () => { second?.terminate(); second = null; ready = null; waiting = null; core.drift = null; };
  function secondCopy() {
    if (ready) return ready;
    const w = second = make();
    const broke = err => { if (second !== w) return; const p = waiting; endSecond(); p?.no(err); };
    ready = new Promise((ok, no) => {
      w.onmessage = ev => {
        const m = ev.data;
        if (m.ready) ok(w);
        else if (m.failed) { no(new Error(`The second copy did not load: ${m.failed}`)); broke(new Error('The second copy stopped.')); }
        else if (m.drift) core.drift = m.drift; // a replayed write failed there: said beside the next answer
        else if (waiting?.id === m.id) { const p = waiting; waiting = null; m.error ? p.no(new Error(m.error)) : p.ok(m); }
      };
      w.onerror = ev => { const err = new Error(`The second copy stopped: ${ev?.message || 'worker error'}. The next query loads a new one.`); no(err); broke(err); };
    });
    ready.catch(() => {}); // the asker hears it through within()
    for (const m of writes) w.postMessage(m);
    return ready;
  }
  // One message to the worker and its one answer.
  const call = (w, msg) => new Promise((ok, no) => { waiting = { id: msg.id, ok, no }; w.postMessage(msg); });
  // p, or after ms: the worker is ended and `words` is the error.
  let abort = null;
  const within = (p, ms, words) => new Promise((ok, no) => {
    const t = setTimeout(() => { endSecond(); no(new Error(words)); }, ms);
    abort = no;
    p.then(ok, no).finally(() => { clearTimeout(t); if (abort === no) abort = null; });
  });
  // Reset's way out: end the copy and let go of a typed query that is still out.
  core.cancel = () => { const a = abort; endSecond(); a?.(Object.assign(new Error('Stopped by Reset.'), { cancelled: true })); };
  const presetTexts = new Set([...own, APPROVAL_JOIN, DEPTH, ...Array.from({ length: MAX_HOPS + 1 }, (_, h) => WALK.replace('{hops}', h))]);
  const isPreset = text => presetTexts.has(text);
  // true when Run will first have to load the second copy (the page says so while it waits)
  core.loadsSecond = text => Boolean(make) && !second && !isPreset(String(text).trim()) && String(text).trim() !== '';

  core.isPreset = text => isPreset(String(text).trim());
  core.busy = () => busy;
  let busy = false;

  // What the console's Run calls. Presets: the page's engine, at once. Anything else: guarded, then the second copy,
  // one at a time. The copy gets loadMs to load and loadMs to catch up on replayed writes; the query's own 2 s start when it is posted.
  core.ask = async (text, params = null) => {
    text = String(text).trim();
    if (text === DEPTH) { await ensureBars(); sawBars(); } // the real bars join the graph first, as for the impact walk
    if (!text || isPreset(text) || !make) return core.run(text, params);
    const q = guard(text);
    if (busy) throw new Error('One query at a time: the last one is still running.');
    busy = true;
    try {
      const late = `The second copy was not ready in ${loadMs < 1000 ? 'under a second' : `${Math.round(loadMs / 1000)} s`}. The next query loads a new one.`;
      const w = await within(secondCopy(), loadMs, late);
      await within(call(w, { id: ++askId, sync: true }), loadMs, late); // every replayed write has been applied
      const m = await within(call(w, { id: ++askId, q, params }), budgetMs, `the query took over ${CYPHER_MS / 1000} s; add a LIMIT or a narrower MATCH`);
      if (m.rows.length > MAX_ROWS) settle(m.rows, 0);
      record({ text: q, params, rows: m.rows.length, ms: m.ms, action: 'typed query, second copy' }, false);
      return { rows: m.rows, shown: m.rows.slice(0, SHOWN_ROWS), n: m.rows.length, ms: m.ms, second: true, drift: core.drift ?? null };
    } finally { busy = false; }
  };

  // ---------- impact: the allergen's reach on this bar and on the real bars ----------
  let barsLoad = null, mine = false, barsSeen = 0;
  const IMPACT_NAME = `impact of ${bare(allergen)}`;
  const ensureBars = () => (barsLoad ??= (async () => {
    if (bars) return void await bars(); // the host loads them (and owns them)
    if (wf.act(IMPACT_NAME, () => wf.query(BARS)[0].n)) return;
    const data = await (await net(new URL('../data/catalogue.json', import.meta.url))).json();
    wf.act('load real bars', () => loadCatalogue(wf, data, [data.demo.part]));
    mine = true;
  })().catch(err => { barsLoad = null; throw err; }));

  const sawBars = () => {
    const of = wf.act(IMPACT_NAME, () => wf.query(BARS)[0].n);
    if (of !== barsSeen) { barsSeen = of; core.counts = wf.act(IMPACT_NAME, counts); onChange('log'); } // the bars joined the graph: count again
    return of;
  };
  core.impact = async () => {
    await ensureBars();
    const t0 = performance.now();
    const rows = wf.act(IMPACT_NAME, () => wf.impact('Allergen', allergen));
    const ms = performance.now() - t0, of = sawBars();
    const a = rows.find(r => r.id === pid)?.lines.length ?? 0, b = rows.filter(r => r.catalogue).length;
    core.impactResult = { a, b, of, ms, statement: IMPACT.Allergen + IMPACT_WALK,
      text: `${cap(bare(allergen))} now reaches ${plural(a, 'line')} on this bar: every line that reads its fact, whether or not its words changed. The same walk finds ${bare(allergen)} in ${num(b)} of ${num(of)} real bars. ${fmtMs(ms)} ms.` };
    onChange('impact');
    return core.impactResult;
  };

  // The host calls this after its swap (and after its undo): the cross-layer statement, then the impact walk.
  core.swapped = async () => {
    const c = wf.act('across every layer', () => wf.crossLayer(pid, ingredient, allergen));
    core.cross = { ...c, text: `One statement, ${num(c.node_types.length)} node types, ${plural(c.row_count, 'row')}, ${fmtMs(c.ms)} ms.`
      + (c.computed_outside ? ` ${cap(c.computed_outside)} is computed outside the graph.` : '') };
    onChange('impact');
    await core.impact();
    return core.cross;
  };

  // Undo the host's swap (if the host gave an onReset), drop the bars this hood added, then check with real statements:
  // the walk at 8 hops against its answer at load, and the counts. The message says only what those two checks found.
  core.reset = () => {
    if (busy) core.cancel(); // a typed query still out is let go; an idle second copy is kept
    let walkSame;
    wf.act('reset', () => {
      onReset?.();
      if (mine) {
        wf.query('MATCH (p:Product {catalogue: true}) DETACH DELETE p');
        wf.query('MATCH (s:Part {supplier: true}) DETACH DELETE s');
        mine = false; barsLoad = null; barsSeen = 0;
      }
      core.counts = counts();
      walkSame = walkNow() === walkAtLoad;
    });
    core.impactResult = null; core.cross = null;
    const c = core.counts, l = core.loaded;
    const countsSame = c.nodes === l.nodes && c.rels === l.rels;
    const onlyBars = !countsSame && c.bars > l.bars && c.nodes - c.bars === l.nodes - l.bars; // bars the page loaded, not this hood
    const text = [onReset ? null : 'This page gave the console nothing to undo.',
      walkSame ? 'The walk answers as it did at load.' : 'The walk does not answer as it did at load.',
      countsSame ? `${num(c.nodes)} nodes · ${num(c.rels)} relationships, as at load.`
        : onlyBars ? `${num(c.nodes)} nodes: the ${num(l.nodes)} at load and ${num(c.bars - l.bars)} for the real bars this page loaded.`
          : `${num(c.nodes)} nodes now, ${num(l.nodes)} at load.`].filter(Boolean).join(' ');
    onChange('all');
    return { same: walkSame && countsSame, ok: walkSame && (countsSame || onlyBars), text };
  };

  // ---------- pings: the only requests that leave the origin, one per press ----------
  core.ping = async kind => {
    try {
      if (kind === 'mcp') { // the endpoint wants a session first: initialize, then the one tools/list that is timed, then the session is closed
        const post = (method, sid) => net(HOSTED_MCP, { method: 'POST', signal: AbortSignal.timeout(PING_MS), headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
          ...(sid ? { 'Mcp-Session-Id': sid } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method,
          ...(sid ? {} : { params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'whyform-hood', version: '1' } } }) }) });
        const sid = (await post('initialize')).headers.get('Mcp-Session-Id');
        const t1 = performance.now();
        const tools = (await (await post('tools/list', sid)).json()).result.tools;
        const ms = performance.now() - t1;
        net(HOSTED_MCP, { method: 'DELETE', headers: { 'Mcp-Session-Id': sid } }).catch(() => {});
        return `${plural(tools.length, 'tool')} · ${fmtMs(ms)} ms`;
      }
      const t0 = performance.now();
      const r = await net(APP_HEALTH, { signal: AbortSignal.timeout(PING_MS) });
      if (!r.ok || !(await r.json()).ok) throw new Error('not ok');
      return `ok · ${fmtMs(performance.now() - t0)} ms`;
    } catch { return 'Did not answer.'; }
  };

  core.destroy = () => { wf.onQuery = before; endSecond(); };
  return core;
}

const clampHops = h => Math.max(0, Math.min(MAX_HOPS, Math.trunc(Number(h)) || 0));

// ---------- the page part ----------
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEYWORDS = /\b(OPTIONAL MATCH|MATCH|WHERE|RETURN|WITH|UNWIND|ORDER BY|LIMIT|CREATE|SET|DETACH DELETE|DELETE|MERGE|CASE|WHEN|THEN|ELSE|END|AS|DISTINCT)\b/g;
const cypherHtml = text => esc(text).replace(KEYWORDS, '<b>$1</b>');
const paramsText = p => { const s = JSON.stringify(p); return s.length > 240 ? `${s.slice(0, 240)}... (${num(s.length)} characters)` : s; };
const cell = v => (typeof v === 'string' ? v : JSON.stringify(v));

const TEMPLATE = `
<header class="hood-head">
  <h2>Under the hood</h2>
  <button type="button" class="hood-close" data-h="close">Close</button>
  <p class="hood-meta"><span data-h="relate"></span> <span data-h="counts"></span><span data-h="added"></span></p>
</header>
<section class="hood-block" aria-labelledby="hoodNowH">
  <h3 id="hoodNowH">Now</h3>
  <p class="hood-action" data-h="nowAction"></p>
  <p class="hood-nums" data-h="nowNums"></p>
  <pre class="hood-cy" data-h="nowCy" tabindex="0" aria-label="Cypher sent to Relate"></pre>
  <button type="button" class="hood-link" data-h="showAll" aria-expanded="false">Show all</button>
</section>
<section class="hood-block" aria-labelledby="hoodConH">
  <h3 id="hoodConH">Console</h3>
  <div class="hood-presets" role="group" aria-label="Presets" data-h="presets"></div>
  <label class="hood-hops" data-h="hopsRow" hidden>Hops, 0 to 8 <input type="number" min="0" max="8" step="1" value="1" inputmode="numeric" data-h="hops"></label>
  <label class="hood-label" for="hoodText">Cypher, read-only</label>
  <textarea id="hoodText" data-h="text" rows="7" spellcheck="false" data-gramm="false" autocapitalize="off" autocomplete="off"></textarea>
  <label class="hood-label" for="hoodParams">Parameters, as JSON</label>
  <input id="hoodParams" data-h="params" type="text" spellcheck="false" autocapitalize="off" autocomplete="off">
  <div class="hood-row">
    <button type="button" class="hood-run" data-h="run">Run</button>
    <button type="button" class="hood-btn" data-h="reset">Reset</button>
    <span class="hood-hint" data-h="hint"></span>
  </div>
  <p class="hood-out" data-h="out" role="status"></p>
  <div class="hood-table" data-h="table" tabindex="0" role="region" aria-label="Query result" hidden></div>
  <p class="hood-say hood-plain" data-h="plain" hidden></p>
  <p class="hood-note">Typed queries run in this tab on the console's own copy. Nothing typed here is sent anywhere.</p>
  <p class="hood-note">Guards: read-only, 2,048 characters, 8 hops, 200 rows, 2 s. Every relationship one way (all -> or all <-). Every pattern joined, or matched by id.</p>
  <details class="hood-note"><summary>How queries run</summary>Presets run on this page's engine, as the engine runs them. Typed queries get the hosted MCP server's limits and run on a second copy in a worker, kept in step by replaying this page's writes; one that passes 2 s is ended.</details>
</section>
<section class="hood-block" aria-labelledby="hoodImpH">
  <h3 id="hoodImpH">Impact</h3>
  <p class="hood-say" data-h="impact">Not run yet.</p>
  <p class="hood-say" data-h="cross" hidden></p>
  <div class="hood-row"><button type="button" class="hood-btn" data-h="impactRun">Run</button></div>
  <pre class="hood-cy" data-h="impactCy" tabindex="0" aria-label="The impact walk" hidden></pre>
</section>
<section class="hood-block" aria-labelledby="hoodSrcH" data-h="sourcesBlock" hidden>
  <h3 id="hoodSrcH">Sources</h3>
  <div data-h="sources"></div>
</section>
<section class="hood-block" aria-labelledby="hoodLogH">
  <h3 id="hoodLogH">Log <span class="hood-count" data-h="count"></span></h3>
  <ol class="hood-log" data-h="log"></ol>
</section>
<section class="hood-block" aria-labelledby="hoodSysH">
  <h3 id="hoodSysH">One schema, four runtimes.</h3>
  <ul class="hood-sys" data-h="sys"></ul>
  <p class="hood-say">One schema, same Cypher, four runtimes. <span data-h="reason"></span></p>
</section>`;

export function mountHood(host, opts) {
  const doc = host.ownerDocument, win = doc.defaultView;
  const el = doc.createElement('aside');
  el.className = 'hood';
  el.setAttribute('role', 'complementary');
  el.setAttribute('aria-label', 'Under the hood');
  el.innerHTML = TEMPLATE;
  const $ = k => el.querySelector(`[data-h="${k}"]`);
  const toggle = doc.createElement('button');
  toggle.type = 'button'; toggle.className = 'hood-toggle'; toggle.textContent = 'Under the hood';
  const status = doc.createElement('p');
  status.className = 'hood-status';

  let dirty = false, picked = null, showAll = false, pings = {};
  const core = hoodCore({ ...opts, onChange: () => { if (!dirty) { dirty = true; win.requestAnimationFrame(render); } } });

  // ---------- open state ----------
  const narrow = () => win.matchMedia('(max-width: 980px)').matches;
  let isOpen = win.matchMedia('(min-width: 1280px)').matches;
  try { const s = win.sessionStorage.getItem(KEY); if (s) isOpen = s === '1'; } catch { /* storage is blocked: the width decides */ }
  function setOpen(v, keep = true) {
    isOpen = v;
    el.hidden = !v;
    toggle.setAttribute('aria-pressed', String(v));
    doc.documentElement.dataset.hood = v ? 'open' : 'closed';
    if (keep) try { win.sessionStorage.setItem(KEY, v ? '1' : '0'); } catch { /* not kept */ }
    opts.onToggle?.(v);
  }
  toggle.addEventListener('click', () => { setOpen(!isOpen); if (isOpen && narrow()) $('close').focus(); });
  $('close').addEventListener('click', () => { setOpen(false); toggle.focus(); });
  el.addEventListener('keydown', ev => { if (ev.key === 'Escape' && narrow()) { setOpen(false); toggle.focus(); } });

  // ---------- console ----------
  const text = $('text'), params = $('params'), out = $('out'), table = $('table');
  let preset = null;
  for (const p of core.presets) {
    const b = doc.createElement('button');
    b.type = 'button'; b.className = 'hood-chip'; b.textContent = p.name; b.dataset.id = p.id; b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => choose(p));
    $('presets').append(b);
  }
  function choose(p) {
    turns.take(); // a chip changes the text: an answer still out is no longer for what is on screen
    preset = p;
    for (const b of $('presets').children) b.setAttribute('aria-pressed', String(b.dataset.id === p.id));
    $('hopsRow').hidden = p.id !== 'walk';
    text.value = p.text($('hops').value);
    const v = p.params();
    params.value = v ? JSON.stringify(v) : '';
  }
  text.addEventListener('input', () => { for (const b of $('presets').children) b.setAttribute('aria-pressed', 'false'); $('hopsRow').hidden = true; preset = null; });
  $('hops').addEventListener('input', () => { if (preset?.id === 'walk') text.value = preset.text($('hops').value); });
  function say(msg, bad = false) { out.textContent = msg; out.classList.toggle('bad', bad); }
  const turns = consoleTurns();
  let loading = false, queued = false; // Run pressed while the first typed query is still loading the second copy: it runs next, with no second press
  async function run() {
    let p = null;
    if (params.value.trim()) {
      try { p = JSON.parse(params.value); } catch { return say('The parameters are not valid JSON.', true); }
    }
    const asked = text.value.trim(), was = preset;
    if (core.busy() && !core.isPreset(asked)) { // a typed query is still out (button, Cmd or Ctrl Enter, Enter: all come here)
      if (!loading) return say(WAIT, true);
      queued = true;
      return say(NEXT_UP);
    }
    const my = turns.take();
    table.hidden = true; $('plain').hidden = true;
    let res, failed = null;
    loading = core.loadsSecond(asked);
    say(loading ? 'Loading a second copy for your queries' : 'Running...');
    try { res = await core.ask(asked, p); } catch (err) { failed = err; }
    loading = false;
    if (queued) { queued = false; if (!failed?.cancelled) return run(); } // the query now on screen, asked while the copy loaded
    const fate = turns.settle(my, asked, text.value.trim());
    if (fate === 'keep' || failed?.cancelled) return; // a later Run owns the output, or Reset stopped this one and said its own line
    if (fate === 'stale') { table.hidden = true; $('plain').hidden = true; return say(failed ? `The earlier query did not answer: ${failed.message}` : STALE, Boolean(failed)); }
    if (failed) return say(failed.message, true);
    say(`${plural(res.n, 'row')} · ${fmtMs(res.ms)} ms${res.n > SHOWN_ROWS ? ` · first ${SHOWN_ROWS} of up to ${MAX_ROWS} shown` : ''}${res.second ? ' · on the console\'s own copy' : ''}`
      + (res.drift ? ` · the second copy is out of step: ${res.drift}` : ''), Boolean(res.drift));
    if (!res.n) return;
    const cols = colOrder(Object.keys(res.shown[0]));
    table.innerHTML = `<table><thead><tr>${cols.map(c => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>${
      res.shown.map(r => `<tr>${cols.map(c => `<td>${esc(cell(r[c]))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    table.hidden = false;
    if (was?.plain && asked === was.text()) { $('plain').textContent = was.plain(res.shown).join(' '); $('plain').hidden = false; }
  }
  $('run').addEventListener('click', run);
  text.addEventListener('keydown', ev => { if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); run(); } });
  params.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); run(); } });
  $('hint').textContent = /Mac|iPhone|iPad/.test(win.navigator.platform || '') ? 'Cmd Enter runs' : 'Ctrl Enter runs';
  $('reset').addEventListener('click', () => {
    let r;
    try { r = core.reset(); } catch (err) { return say(err.message, true); }
    table.hidden = true; $('plain').hidden = true;
    $('hops').value = 1;
    choose(core.presets[0]); // takes a turn: nothing that was out can fill the output now
    say(r.text, !r.ok);
  });

  // ---------- impact ----------
  async function impact(fn) {
    $('impactRun').disabled = true;
    try { await fn(); } catch (err) { $('impact').textContent = `The impact walk did not run: ${err.message}`; }
    $('impactRun').disabled = false;
  }
  $('impactRun').addEventListener('click', () => impact(core.impact));

  // ---------- now, log ----------
  $('showAll').addEventListener('click', () => { showAll = !showAll; render(); });
  $('log').addEventListener('click', ev => {
    const b = ev.target.closest('button[data-i]');
    if (b) { picked = core.log[Number(b.dataset.i)]; showAll = false; render(); }
  });

  // ---------- system ----------
  function sysBox(key, name, lines, ping) {
    const li = doc.createElement('li');
    li.dataset.box = key;
    li.innerHTML = `<h4>${esc(name)}</h4>${lines.map(l => `<p${l.cls ? ` class="${l.cls}"` : ''}${l.h ? ` data-h="${l.h}"` : ''}>${esc(l.t ?? '')}</p>`).join('')}`;
    if (ping) {
      const b = doc.createElement('button');
      b.type = 'button'; b.className = 'hood-btn'; b.textContent = 'Ping';
      const o = doc.createElement('p');
      o.setAttribute('role', 'status');
      o.textContent = 'Nothing asked yet.';
      b.addEventListener('click', async () => { b.disabled = true; o.textContent = 'Asking...'; o.textContent = await core.ping(ping); b.disabled = false; });
      li.append(b, o);
    }
    return li;
  }
  $('sys').append(
    sysBox('browser', 'Browser tab', [{ t: RELATE }, { h: 'sysLive', cls: 'live' }, { h: 'sysLast' }, { h: 'sysNodes' }]),
    core.live ? sysBox('run', 'Run object', [{ t: 'relate-wasm in a Durable Object, one per run' }, { t: 'Asked only when you press Ping.', cls: 'quiet' }], 'run')
      : sysBox('run', 'Run object', [{ t: 'relate-wasm in a Durable Object, one per run' }, { t: 'Not deployed yet.', cls: 'quiet' }]),
    sysBox('cli', 'CLI', [{ t: 'relate-db 1.5.0 (Python) · whyform.rl' }, { h: 'sysStore' }, { t: 'From the committed store', cls: 'quiet' }, { t: CLI, cls: 'cmd' }]),
    sysBox('mcp', 'MCP servers', [{ t: 'Hosted and local' }, { t: 'What-if only.', cls: 'quiet' }], 'mcp'),
  );

  function render() {
    dirty = false;
    const c = core.counts;
    $('relate').textContent = `${RELATE} · this tab`;
    $('counts').textContent = `${num(c.nodes)} nodes · ${num(c.rels)} relationships`;
    $('added').textContent = addedLine(c) ? `with ${addedLine(c)}` : ''; // its own line, kept when empty, so nothing below moves when the bars load
    const e = picked && core.log.includes(picked) ? picked : core.now;
    if (e) {
      $('nowAction').textContent = e.times > 1 ? `${e.action} ×${e.times}` : e.action;
      $('nowNums').textContent = nowLine(e);
      const one = s => s.text.trim() + (s.params ? `\n// ${paramsText(s.params)}` : '') + (s.error ? `\n// ${s.error}` : '');
      const lead = e.stmts.reduce((a, s) => (s.text.length > a.text.length ? s : a), e.stmts[0]); // closed, Now leads with the action's longest statement, not a one-line lookup
      const all = e.stmts.map(one).join('\n\n')
        + (e.cut ? `\n\n// ${plural(e.cut, 'more statement')} not kept` : '') + (e.times > 1 ? `\n\n// the last of ${e.times} repeats` : '');
      const lines = all.split('\n');
      $('nowCy').innerHTML = cypherHtml(showAll ? all : (lead ? one(lead) : all).split('\n').slice(0, 3).join('\n'));
      $('showAll').hidden = !hasMore(e, lines.length);
      $('showAll').textContent = showAll ? 'Show less' : 'Show all';
      $('showAll').setAttribute('aria-expanded', String(showAll));
      status.textContent = statusLine(core.now);
    }
    $('count').textContent = plural(core.count, 'query');
    $('log').innerHTML = core.log.map((l, i) => `<li><button type="button" data-i="${i}"${l === e ? ' aria-current="true"' : ''}>${esc(logLine(l))}</button></li>`).join('');
    const im = core.impactResult;
    $('impact').textContent = im ? im.text : 'Not run yet.';
    $('impactCy').hidden = !im;
    if (im) $('impactCy').innerHTML = cypherHtml(im.statement);
    $('cross').hidden = !core.cross;
    if (core.cross) $('cross').textContent = core.cross.text;
    $('sysLive').textContent = `Live: ${plural(core.count, 'query')}`;
    $('sysLast').textContent = core.now ? `${fmtMs(core.now.last)} ms last` : '';
    $('sysNodes').textContent = `${num(c.nodes)} nodes`;
    $('sysStore').textContent = core.store ? `${num(core.store.nodes)} nodes · ${num(core.store.rels)} relationships · single file` : 'Single file';
    $('reason').textContent = core.reason();
  }

  host.append(el);
  choose(core.presets[0]);
  setOpen(isOpen, false);
  render();

  const sources = $('sources');
  return {
    el, toggle, status, sources, core,
    open: v => setOpen(Boolean(v)),
    // Task 70 fills the Sources block: pass a node (or nothing to empty and hide it).
    setSources(node) { sources.replaceChildren(...(node ? [node] : [])); $('sourcesBlock').hidden = !node; },
    swapped: () => impact(core.swapped),
    note: text => core.note(text),
    destroy() { core.destroy(); el.remove(); toggle.remove(); status.remove(); },
  };
}

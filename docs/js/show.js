// The demo page: four screens switched by the hash, on one relate-wasm engine. Importable in Node (the tests): every DOM touch is guarded.
import { Whyform } from './engine.js';
import { Growth } from './grow.js';
import { SmartCanvas, CELL } from './smart.js';
import { Pulse } from './pulse.js';
import { renderAds, adStyle, adCopy, DragMeter } from './ads.js';
import { mountPane, movedFacts, USES } from './relatepane.js';

export const SCREENS = ['build', 'hood', 'drag', 'model'];
export const P = 'daybreak-bar-us', V = 'allergy-parent';
// ?ours=1, for the page's whole session (the screens switch by the hash, so the query stays): our own wireframes and
// renders only. No reference screenshot is asked for and no reference site is named.
export const OURS = typeof location !== 'undefined' && new URLSearchParams(location.search).get('ours') === '1';
export const SHOTS = `data/${OURS ? 'oursshots' : 'refshots'}/manifest.json`; // which sections have a picture
export const SWAP = { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' }, BACK = { swap: SWAP.with, with: SWAP.swap };

export const screenOf = hash => (SCREENS.includes(String(hash).slice(1)) ? String(hash).slice(1) : 'build');
export function keyTarget(key, current) {
  if (/^[1-4]$/.test(key)) return SCREENS[key - 1];
  const step = { '[': -1, ']': 1 }[key];
  return (step && SCREENS[SCREENS.indexOf(current) + step]) || null;
}

// The Design screen's ticker: an SVG path for the last 60 Relate-ms-per-frame values, a flat line at the bottom when there is nothing to show.
export function spark(values, w = 120, h = 20) {
  const v = values.slice(-60).map(n => (Number.isFinite(n) && n > 0 ? n : 0)), max = Math.max(...v, 0) || 1;
  if (v.length < 2) return `M0 ${(h - (v[0] || 0) / max * (h - 2)).toFixed(1)}H${w}`;
  return v.map((n, i) => `${i ? 'L' : 'M'}${(i * w / (v.length - 1)).toFixed(1)} ${(h - n / max * (h - 2)).toFixed(1)}`).join('');
}

// One load for the page. Whoever asks first decides the pacing; everyone after gets the same promise.
let loading, wf = null, current = null;
const shows = []; // { name, fn, ran }
export function engine() { return engine.grow(); }
// Every load is tallied, whoever started it, so Build has its picture even when another screen was opened first.
export const growth = new Growth(), clock = { t0: 0, t1: 0 }; // clock: when the load began and ended (performance.now)
// Every statement of this tab: the load's (wf is not set until it ends) and everything after. Set before any mountHood, which chains on top.
export const pulse = new Pulse();
export let design = null; // the Design screen's canvas, once it exists
engine.grow = (onStep, order) => (loading ??= (clock.t0 = performance.now(), Whyform.load({ order, onQuery: q => pulse.add(q, !wf), onStep: q => { growth.add(q); return onStep?.(q); } }))
  .then(w => { clock.t1 = performance.now(); wf = w; fire(); return w; }));

export function onShow(name, fn) { shows.push({ name, fn, ran: false }); fire(); }
// Runs what the current screen registered: fn(wf) the first time it is shown with the engine ready, fn.again() on later shows.
function fire(again = false) {
  if (!wf) return;
  for (const s of shows) if (s.name === current) {
    if (!s.ran) { s.ran = true; s.fn(wf); } else if (again) s.fn.again?.();
  }
}

if (typeof document !== 'undefined') {
  document.documentElement.toggleAttribute('data-ours', OURS); // show.css hides the path lines; map.js drops the site from a dot's words
  const links = [...document.querySelectorAll('.sh-bar nav a')], say = document.getElementById('shSay'), bar = document.querySelector('.sh-load');
  const route = () => {
    const name = screenOf(location.hash);
    if (name === current) return;
    current = name;
    for (const s of document.querySelectorAll('[data-screen]')) s.hidden = s.dataset.screen !== name;
    for (const a of links) a.getAttribute('href') === `#${name}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
    const h1 = document.querySelector(`[data-screen="${name}"] h1`);
    h1.focus({ preventScroll: true });
    say.textContent = h1.textContent;
    // Build grows the graph itself, with the picture; any other screen shown before the engine is ready gets the thin line
    bar.hidden = name === 'build' || !!wf;
    if (!bar.hidden) engine().then(() => { bar.hidden = true; }, err => { bar.textContent = `The graph did not load: ${err.message}`; });
    fire(true);
  };
  addEventListener('hashchange', route);
  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable]')) return; // the map keeps focus after a drag and uses only the arrows, so the screen keys work from it
    const to = keyTarget(e.key, current);
    if (to) location.hash = to;
  });
  // Design: the canvas is made the first time the screen is shown with the engine ready (the map is measured while visible), and keeps its state after.
  let pane = null;
  onShow('drag', Object.assign(wf => {
    const host = document.getElementById('dragCanvas'), path = document.getElementById('dragSpark'), last = document.getElementById('dragLast'), ms = [];
    const ads = document.getElementById('dragAds'), adRow = document.getElementById('dragAdRow'), before = document.getElementById('dragAdBefore'), side = document.getElementById('dragRelate'), qOut = document.getElementById('dragQ'), netOut = document.getElementById('dragNet');
    const set = (el, text) => { if (el.textContent !== text) el.textContent = text; }; // an unchanged line is not written: a write lays its box out again
    // the meter's numbers are the drag's own totals; the screen shows them at most ten times a second, and always the last ones
    let countT = 0;
    const meter = new DragMeter(), count = () => { countT ||= setTimeout(() => { countT = 0; set(qOut, meter.queries.toLocaleString('en')); set(netOut, String(meter.network)); }, 100); };
    let adHtml = '', adCss = '';
    // every network request the tab makes during a drag, whatever made it
    if (typeof PerformanceObserver !== 'undefined') new PerformanceObserver(list => { meter.net(list.getEntries()); count(); }).observe({ type: 'resource' });
    // the ring starts up and left of centre, as the landing does
    const pts = wf.act('open canvas', () => wf.sectionMap(wf.marketOf(P)));
    const span = (k, f) => { const v = pts.map(p => p[k]), lo = Math.min(...v); return lo + (Math.max(...v) - lo) * f; };
    // The Relate pane: every statement of the tab from here on goes to its ticker (smart.js counted() keeps this hook), and each frame's nodes to its graph.
    const screen = host.closest('[data-screen]');
    pane = mountPane({ canvas: document.getElementById('dragGraph'), key: document.getElementById('dragKey'), list: document.getElementById('dragCypher'), hidden: () => screen.hidden });
    const hook = wf.onQuery; wf.onQuery = q => { hook?.(q); pane.query(q); };
    const uses = wf.act('open canvas', () => wf.query(USES, { p: P, keys: Object.keys(adCopy(wf.lines(P))) }));
    const x0 = span('x', 0), y0 = span('y', 0), xw = span('x', 1) - x0 || 1, yh = span('y', 1) - y0 || 1, cell = v => (Math.round(v / CELL) * CELL).toFixed(2); // the point as the statement gets it
    let facts = null, moved = new Set();
    design = new SmartCanvas(host, { wf, pid: P, viewer: V, fill: true, refs: true, pos: [span('x', matchMedia('(max-width: 600px)').matches ? 0.14 : 0.25), span('y', 0.8)],
      onStart: () => { meter.start(performance.now()); count(); before.hidden = true; },
      onDesign: ({ queries, relateMs, k, design: d, decoded, pos, action, args, changed, old }) => {
        if (action === 'drag') { meter.add(queries, performance.now()); count(); }
        // the ads: the same lines and the same tokens as the page, redrawn only when their markup differs
        const html = renderAds({ name: args.name, lines: args.lines, k, hero: d.hero?.pattern, changed, old });
        if (html !== adHtml) {
          // an edit (the Relate screen's swap) rewrote an ad line: the ads as they were stay above the new ones until the next drag
          if (action !== 'drag') { before.hidden = !(adHtml && changed?.size); if (!before.hidden) { before.querySelector('div').innerHTML = adHtml; before.style.cssText = adCss; } }
          adRow.innerHTML = adHtml = html;
        }
        if (args.facts !== facts) { moved = changed?.size ? movedFacts(facts, args.facts) : new Set(); facts = args.facts; } // read again only on a redraw
        pane.update({ design: d, decoded, uses, changed: changed ?? new Set(), moved, queries, action, at: [(pos[0] - x0) / xw, (pos[1] - y0) / yh], where: `$x ${cell(pos[0])}  $y ${cell(pos[1])}` });
        const css = adStyle(k);
        if (css !== adCss) adRow.style.cssText = adCss = css;
        ms.push(relateMs); if (ms.length > 60) ms.shift(); path.setAttribute('d', spark(ms));
        set(last, queries ? `${queries} ${queries === 1 ? 'query' : 'queries'} · ${relateMs.toFixed(1)} ms` : 'no query');
      } });
    host.append(ads, side); // under the map (show.css keeps that row free from the start, so the map was measured at its final box)
    host.querySelector('.sc-foot').remove(); // that line speaks for a page with no language model; this page has the Build screen
    host.querySelector('.sc-status').prepend(document.querySelector('.sh-ticker'));
    // the ticker carries the frame's numbers, so the canvas's longer line of the same numbers steps aside; its prompt and its error lines still show
    const state = host.querySelector('.sc-state');
    new MutationObserver(() => { state.hidden = state.textContent.includes(' · '); }).observe(state, { childList: true });
    document.querySelector('.sh-bar').append(host.querySelector('p[aria-live]')); // the screen reader's line, kept out of the screen's words
    host.querySelector('.sc-map').append(document.querySelector('[data-screen="drag"] > .sh-chip'));
  }, { again: () => pane.show() })); // what the pane was given while the screen was away is drawn now
  bar.textContent = 'Loading the graph · relate-wasm 1.5.0';
  route();
}

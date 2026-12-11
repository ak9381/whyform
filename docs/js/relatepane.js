// The Design screen's Relate pane: the nodes this drag's statements touch, drawn small, and the newest statements with their ms.
// Nothing here asks Relate during a drag: the nodes are the ids the frame's own statements returned (smart.js), the lines are
// the engine's query hook. The pane draws at most about 18 times a second, in its own timer, never inside a drag frame.
import { colorOf } from './relatecanvas.js';
import { plainName, patternName } from './labels.js';
import { fmtMs } from './hood.js';

// The facts each ad line is made from: one statement when the canvas opens (show.js), so the Claim and Fact dots carry real USES lines.
export const USES = 'MATCH (cl:Claim {product: $p})-[:USES]->(f:Fact) WHERE cl.key IN $keys RETURN cl.key AS claim, collect(f.key) AS facts';
export const BANDS = ['Technique', 'Section', 'Pattern', 'Claim', 'Fact']; // top to bottom; the ring sits between Technique and Section
const Y = { Technique: 0.06, Section: 0.56, Pattern: 0.66, Claim: 0.86, Fact: 0.92 }, ZONE = [0.22, 0.45]; // shares of the drawing's height
const HZ = 55, GLOW = 650; // ms between drawings; ms a touched node stays lit

// One line of the ticker: the statement as sent, on one line.
export const squash = text => String(text).replace(/\s+/g, ' ').trim();

// What the frame's statements touched, as a small graph. design: Whyform.designAt (each slot's pattern and its nearest real sections);
// decoded: Whyform.decodeAt (technique id to likelihood; the top `techs` are drawn); uses: rows of USES; changed: claim keys the last
// edit rewrote; moved: fact keys whose value it changed. Edges from 'ring' are the statements' own start: the point the ring is at.
// A section has no name here: its id holds its site.
export function touchedOf({ design, decoded, uses = [], changed = new Set(), moved = new Set() }, techs = 5) {
  const nodes = [], edges = [], seen = new Set(), lines = new Set();
  const add = (label, id, more) => { const key = `${label}:${id}`; if (!seen.has(key)) { seen.add(key); nodes.push({ key, label, id, ...more }); } return key; };
  const link = (from, to, type) => { const k = `${from}>${to}`; if (!lines.has(k)) { lines.add(k); edges.push({ from, to, type }); } };
  for (const [id, p] of Object.entries(decoded || {}).sort((a, b) => b[1] - a[1]).slice(0, techs)) link('ring', add('Technique', id, { name: plainName(id), p }), 'FOR');
  for (const pick of Object.values(design || {})) {
    const p = add('Pattern', pick.pattern, { name: patternName(pick.pattern) });
    for (const n of pick.nearest || []) { const s = add('Section', n.id); link('ring', s, 'EMBEDS'); link(s, p, 'IS'); }
  }
  for (const u of uses) {
    const c = add('Claim', u.claim, { name: u.claim, hot: changed.has(u.claim) });
    for (const f of u.facts) link(c, add('Fact', f, { name: f, hot: moved.has(f) }), 'USES');
  }
  return { nodes, edges };
}

// The fact keys whose value differs between two reads of wf.facts.
export const movedFacts = (was, now) => new Set(Object.keys(now || {}).filter(k => was && JSON.stringify(was[k]) !== JSON.stringify(now[k])));

// Where each node goes in a w by h drawing: one row per label, spread evenly; the ring inside its zone at `at` ([0..1, 0..1], y up).
export function layout(nodes, w, h, at = [0.5, 0.5]) {
  const pos = new Map(), pad = 26;
  for (const label of BANDS) {
    const row = nodes.filter(n => n.label === label);
    row.forEach((n, i) => pos.set(n.key, [pad + (i + 0.5) * (w - 2 * pad) / row.length, Y[label] * h]));
  }
  pos.set('ring', [pad + at[0] * (w - 2 * pad), (ZONE[1] - at[1] * (ZONE[1] - ZONE[0])) * h]);
  return pos;
}

// canvas: where the graph is drawn; key: a <ul> for the five labels and their colours; list: an <ol> for the three newest statements; hidden(): true while the screen is not shown.
export function mountPane({ canvas, list, key, hidden = () => false }) {
  const ctx = canvas.getContext('2d'), css = getComputedStyle(canvas), mono = css.getPropertyValue('--mono') || 'monospace';
  const ink = '#1a1714', dim = '#6b645d', hot = '#c8371f', still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rows = [0, 1, 2].map(() => { const li = document.createElement('li'), code = document.createElement('code'), ms = document.createElement('span'); li.append(code, ms); list.append(li); return { code, ms, text: '', t: '' }; });
  for (const l of BANDS) { const li = document.createElement('li'); li.textContent = l; li.style.setProperty('--c', colorOf(l)); key.append(li); }
  const seen = []; // the three newest statements, newest first
  let w = 0, h = 0, state = null, graph = { nodes: [], edges: [] }, cur = new Map(), lit = new Set(), litAt = -1e9, changedAt = -1e9, timer = 0, stale = false, typed = false, asked = null;
  new ResizeObserver(([e]) => {
    const k = Math.min(2, devicePixelRatio || 1); ({ width: w, height: h } = e.contentRect);
    canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); ctx.setTransform(k, 0, 0, k, 0, 0); draw(performance.now());
  }).observe(canvas);

  const schedule = () => { timer ||= setTimeout(tick, HZ); };
  function tick() {
    timer = 0;
    if (hidden()) return; // the next update or show draws
    const now = performance.now();
    if (stale) {
      stale = false; graph = touchedOf(state);
      // a frame that asked Relate lights what it asked for: a drag asks for techniques, sections and patterns; a redraw reads the claims and facts too
      if (asked) { litAt = now; lit = new Set(graph.nodes.filter(n => asked !== 'drag' || !/Claim|Fact/.test(n.label)).map(n => n.key)); asked = null; }
    }
    if (typed) { typed = false; rows.forEach((r, i) => { const q = seen[i], text = q ? q.text : '', t = q ? `${fmtMs(q.ms)} ms` : ''; if (r.text !== text) r.code.textContent = r.text = text; if (r.t !== t) r.ms.textContent = r.t = t; }); }
    draw(now);
    if (!still && now - changedAt < GLOW + 200) schedule(); // nodes still gliding, or a glow still fading
  }

  function draw(now) {
    if (!w || !h || !state) return;
    const want = layout(graph.nodes, w, h, state.at), ring = want.get('ring'), glow = still ? 0 : Math.max(0, 1 - (now - litAt) / GLOW), next = new Map();
    for (const [key, to] of want) { // a node glides to its place; a new one leaves from the ring
      const from = still || key === 'ring' ? to : cur.get(key) ?? ring;
      next.set(key, [from[0] + (to[0] - from[0]) * 0.5, from[1] + (to[1] - from[1]) * 0.5]);
    }
    cur = next;
    ctx.clearRect(0, 0, w, h);
    ctx.font = `11px ${mono}`; ctx.textBaseline = 'middle';
    // the ring's zone: the map, small
    ctx.strokeStyle = '#e3dfda'; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(8.5, ZONE[0] * h - 12.5, w - 17, (ZONE[1] - ZONE[0]) * h + 25, 8); ctx.stroke();
    ctx.fillStyle = dim; ctx.textAlign = 'right'; ctx.fillText(state.where, w - 16, ZONE[0] * h);
    for (const e of graph.edges) {
      const a = cur.get(e.from), b = cur.get(e.to), on = glow && (lit.has(e.to) || lit.has(e.from));
      ctx.strokeStyle = e.from === 'ring' ? hot : '#b3aca4'; ctx.globalAlpha = e.from === 'ring' ? 0.22 + 0.6 * (on ? glow : 0) : 0.9; ctx.lineWidth = on ? 1.6 : 1;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      if (on && e.from === 'ring') { const t = 1 - glow; ctx.globalAlpha = 1; ctx.fillStyle = hot; ctx.beginPath(); ctx.arc(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 2.2, 0, 7); ctx.fill(); } // the question on its way
    }
    ctx.globalAlpha = 1;
    const nth = {};
    for (const n of graph.nodes) {
      const i = nth[n.label] = (nth[n.label] ?? -1) + 1;
      const [x, y] = cur.get(n.key), c = colorOf(n.label), r = n.label === 'Section' || n.label === 'Fact' ? 4.5 : n.label === 'Technique' ? 5 + 7 * Math.sqrt(n.p) : 7;
      if (glow && lit.has(n.key)) { ctx.strokeStyle = c; ctx.globalAlpha = glow; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r + 3 + 9 * (1 - glow), 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      if (n.hot) { ctx.strokeStyle = hot; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, r + 3.5, 0, 7); ctx.stroke(); }
      if (!n.name || (n.label === 'Fact' && !n.hot)) continue; // a fact is named only when the edit changed it
      const dy = n.label === 'Claim' ? -16 : n.label === 'Fact' ? 14 + 12 * (i % 2) : 20 + 13 * (i % 3); // neighbours' names on three lines
      const tw = ctx.measureText(n.name).width, tx = Math.max(4 + tw / 2, Math.min(w - 4 - tw / 2, x));
      ctx.textAlign = 'center'; ctx.fillStyle = n.hot ? hot : ink; ctx.fillText(n.name, tx, y + dy);
    }
    // the ring: where the statements start
    ctx.fillStyle = 'rgba(200,55,31,.14)'; ctx.strokeStyle = hot; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(ring[0], ring[1], 9, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = hot; ctx.beginPath(); ctx.arc(ring[0], ring[1], 3, 0, 7); ctx.fill();
  }

  return {
    // After a frame. s: { design, decoded, uses, changed, moved, at: [0..1, 0..1], where: the point as text, queries, action }.
    // Called inside the drag's frame, so it only keeps what it is given: the drawing is the timer's.
    update(s) { state = s; stale = true; changedAt = performance.now(); if (s.queries) asked = s.action; schedule(); },
    // The engine's query hook: every statement really sent.
    query(q) { seen.unshift({ text: squash(q.text), ms: q.ms }); seen.length = Math.min(seen.length, 3); typed = true; schedule(); },
    show() { changedAt = performance.now(); schedule(); },
  };
}

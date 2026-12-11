// The growth tally: what Relate reports it created, statement by statement, summed per cluster. No count is invented here.
// color: one hue per cluster, each at least 3:1 on the white ground (a test holds them there).
export const CLUSTERS = [
  { id: 'ingredients', name: 'Ingredients', color: '#1d7a6c', labels: ['Ingredient', 'Allergen'], source: 'off' },
  { id: 'recalls', name: 'Recalls', color: '#b5341f', labels: ['Recall'], source: 'fda' },
  { id: 'products', name: 'Products', color: '#2e58a6', labels: ['Product', 'Part', 'Fact', 'Claim', 'Loading', 'Viewer', 'Pack'], source: null },
  { id: 'design', name: 'Design', color: '#87489c', labels: ['Site', 'Section', 'Pattern', 'Component', 'ImageRole', 'Technique', 'Tell', 'Role', 'Palette', 'Genre', 'Concern', 'Slot', 'PageSlot', 'TasteDim', 'TastePole'], source: null },
  { id: 'model', name: 'Model', color: '#8a6012', labels: ['Embedding', 'Model'], source: null },
  { id: 'record', name: 'Record', color: '#6e6862', labels: ['Source', 'Approval', 'Run'], source: null },
];
const BY_LABEL = new Map(CLUSTERS.flatMap(c => c.labels.map(l => [l, c.id])));
const ORDER = new Map(CLUSTERS.map((c, i) => [c.id, i]));

export function clusterOf(label) {
  const id = BY_LABEL.get(label);
  if (!id) throw new Error(`No cluster for label ${label}`);
  return id;
}

// The two statement shapes of Whyform.load in engine.js; anything else (the point index, a page's own query) is 'other'.
const NODE = /^UNWIND \$r AS r CREATE \(n:([\w:]+)\)/;
const REL = /^UNWIND \$e AS e MATCH \(a:(\w+)[^)]*\), \(b:(\w+)[^)]*\) CREATE \(a\)-\[r:(\w+)\]->\(b\)/;
export function stepOf(text) {
  let m = NODE.exec(text);
  if (m) return { kind: 'node', labels: m[1].split(':') };
  m = REL.exec(text);
  if (m) return { kind: 'rel', type: m[3], from: m[1], to: m[2] };
  return { kind: 'other' };
}

// The demo's load order: the clusters named first (the plan's), then the rest. A node statement is in its cluster's layer,
// a relationship in the later of its two ends' layers. Takes the labels a statement touches; null for a statement of neither shape.
export const layers = (first = []) => {
  const ids = [...new Set([...first, ...CLUSTERS.map(c => c.id)])];
  return labels => Math.max(...labels.map(l => ids.indexOf(clusterOf(l))));
};
export const labelsOf = text => { const s = stepOf(text); return s.kind === 'node' ? [s.labels[0]] : s.kind === 'rel' ? [s.from, s.to] : null; };

export class Growth {
  nodes = 0; rels = 0; statements = 0; ms = 0;
  #count = new Map(); #links = new Map();
  add(q) {
    this.statements += 1; this.ms += q.ms || 0;
    if (!q.stats) return;
    const s = stepOf(q.text);
    if (s.kind === 'node') {
      const c = clusterOf(s.labels[0]), n = q.stats.nodes_created || 0;
      this.nodes += n; this.#count.set(c, this.count(c) + n);
    } else if (s.kind === 'rel') {
      const [a, b] = [clusterOf(s.from), clusterOf(s.to)].sort((x, y) => ORDER.get(x) - ORDER.get(y));
      const k = `${a}|${b}`, n = q.stats.relationships_created || 0;
      this.rels += n; this.#links.set(k, (this.#links.get(k) || 0) + n);
    }
  }
  count(clusterId) { return this.#count.get(clusterId) || 0; }
  links() { return [...this.#links].map(([k, n]) => { const [a, b] = k.split('|'); return { a, b, n }; }); }
}

// Sunflower offset of dot i: golden angle, radius growing with the square root so the disc fills evenly.
export const spot = (i, gap) => { const r = gap * Math.sqrt(i + 0.5), t = i * 2.399963229728653; return [r * Math.cos(t), r * Math.sin(t)]; };

// The loader's pace: run statements for budgetMs, then let the page draw. A hidden tab never yields:
// Chrome slows its chained timers to about one a second, and 300 yields would take minutes.
export function pacer(budgetMs = 12, hidden = () => document.hidden) {
  let last = performance.now();
  return () => {
    if (hidden() || performance.now() - last < budgetMs) return;
    return new Promise(r => setTimeout(() => { last = performance.now(); r(); }, 0));
  };
}

// Layout only, never shown: how many dots each disc leaves room for. A test holds graph.json under these.
export const ROOM = { ingredients: 6000, recalls: 240, products: 180, design: 2400, model: 2000, record: 8 };
const rho = id => Math.max(0.2, Math.sqrt(ROOM[id] / ROOM.ingredients)); // disc area follows the node count; the small ones stay visible
// Centres in units of the Ingredients radius. WIDE: a desktop box. ROW: a phone, the three big discs on one base line and the three small ones under them, a label's width apart.
const WIDE = { ingredients: [0, 0], design: [1.75, -0.6], model: [1.7, 0.8], recalls: [2.75, -0.75], products: [2.8, 0], record: [2.75, 0.75] };
const ROW = { ingredients: [0, 0], design: [1.79, 0.36], model: [3.16, 0.42], recalls: [-0.4, 1.9], products: [1.37, 1.9], record: [3.14, 1.9] };
const PAD_TOP = 24, PAD_BOTTOM = 40; // the 24 px margin, plus room for the two label lines under a disc

export function placeClusters(w, h) {
  const row = w < 520 || w / h < 1.15, at = row ? ROW : WIDE, padX = row ? 30 : 44, ids = CLUSTERS.map(c => c.id); // padX: the margin plus the label that overhangs an edge disc
  const lo = k => Math.min(...ids.map(id => at[id][k] - rho(id))), hi = k => Math.max(...ids.map(id => at[id][k] + rho(id)));
  const bw = hi(0) - lo(0), bh = hi(1) - lo(1), s = Math.max(1, Math.min((w - 2 * padX) / bw, (h - PAD_TOP - PAD_BOTTOM) / bh));
  const ox = (w - bw * s) / 2 - lo(0) * s, oy = PAD_TOP + (h - PAD_TOP - PAD_BOTTOM - bh * s) / 2 - lo(1) * s;
  return new Map(ids.map(id => [id, { x: ox + at[id][0] * s, y: oy + at[id][1] * s, r: rho(id) * s }]));
}

const INK = '#1f1c19', DIM = '#625b54'; // the .sh tokens of show.css, which a canvas cannot read without a style lookup per frame
const FRESH_MS = 400, NAMES = new Map(CLUSTERS.map(c => [c.id, c.name])), COLOR = new Map(CLUSTERS.map(c => [c.id, c.color]));
const painted = new WeakMap(); // per canvas context: the layer of settled dots and how far each cluster is drawn

// Paints the tally as nodes and edges: a ringed disc per cluster in its own colour, a line between two clusters once Relate has created a relationship across them.
// Settled dots are drawn once onto an offscreen layer; a frame adds only the new ones, in ink until they settle.
// Returns true while a dot younger than 400 ms is still fresh, so the caller knows to paint again. now = Infinity paints everything settled.
// bare: a cluster Relate has made no node for is not drawn yet (the demo's empty start).
export function paintGrowth(ctx, growth, places, now, bare = false) {
  const cv = ctx.canvas;
  let s = painted.get(ctx);
  if (!s || s.places !== places || s.layer.width !== cv.width || s.layer.height !== cv.height) {
    const layer = document.createElement('canvas');
    layer.width = cv.width; layer.height = cv.height;
    const l = layer.getContext('2d');
    l.setTransform(ctx.getTransform());
    painted.set(ctx, s = { places, layer, l, seen: new Map(), fresh: [] });
  }
  const dots = (c, { id, from, to }, fill) => {
    const p = places.get(id), gap = Math.min(8, p.r / Math.sqrt(ROOM[id])), d = Math.min(3, Math.max(1, gap * 0.6));
    c.fillStyle = fill;
    for (let i = from; i < to; i++) {
      const [dx, dy] = spot(i, gap);
      if (d < 2) c.fillRect(p.x + dx - d / 2, p.y + dy - d / 2, d, d);
      else { c.beginPath(); c.arc(p.x + dx, p.y + dy, d / 2, 0, 6.2832); c.fill(); }
    }
  };
  for (const [id] of places) {
    const n = growth.count(id), from = s.seen.get(id) || 0;
    if (n > from) { s.fresh.push({ id, from, to: n, t: now }); s.seen.set(id, n); }
  }
  s.fresh = s.fresh.filter(b => now - b.t < FRESH_MS || (dots(s.l, b, COLOR.get(b.id)), false)); // Infinity - Infinity is NaN: settled

  const flat = fn => { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); fn(); ctx.restore(); };
  flat(() => ctx.clearRect(0, 0, cv.width, cv.height));
  ctx.lineCap = 'round';
  for (const { a, b, n } of growth.links()) if (a !== b) { // an edge wears both ends' colours
    const p = places.get(a), q = places.get(b), bend = 0.12, g = ctx.createLinearGradient(p.x, p.y, q.x, q.y);
    g.addColorStop(0, COLOR.get(a)); g.addColorStop(1, COLOR.get(b));
    ctx.strokeStyle = g; ctx.globalAlpha = 0.75; ctx.lineWidth = 1.5 + 2 * Math.log10(1 + n);
    ctx.beginPath(); ctx.moveTo(p.x, p.y);
    ctx.quadraticCurveTo((p.x + q.x) / 2 - (q.y - p.y) * bend, (p.y + q.y) / 2 + (q.x - p.x) * bend, q.x, q.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.lineWidth = 1.5;
  const shown = [...places].filter(([id]) => !bare || growth.count(id) > 0);
  for (const [id, p] of shown) { // the node: white over the edge ends, a wash and a ring of its colour
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 4, 0, 6.2832);
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.globalAlpha = 0.07; ctx.fillStyle = COLOR.get(id); ctx.fill();
    ctx.globalAlpha = 1; ctx.strokeStyle = COLOR.get(id); ctx.stroke();
  }
  flat(() => ctx.drawImage(s.layer, 0, 0));
  for (const b of s.fresh) dots(ctx, b, INK);
  ctx.font = '500 12px "IBM Plex Mono", ui-monospace, monospace'; ctx.textAlign = 'center';
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.lineJoin = 'round'; // a white halo: a label stays readable over an edge or a neighbour's rim
  const say = (t, x, y) => { ctx.strokeText(t, x, y); ctx.fillText(t, x, y); };
  for (const [id, p] of shown) { ctx.fillStyle = COLOR.get(id); say(NAMES.get(id), p.x, p.y + p.r + 18); }
  ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace'; ctx.fillStyle = DIM;
  for (const [id, p] of shown) say(growth.count(id).toLocaleString('en-US'), p.x, p.y + p.r + 31);
  return s.fresh.length > 0;
}

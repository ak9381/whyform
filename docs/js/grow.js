// The growth tally: what Relate reports it created, statement by statement, summed per cluster. No count is invented here.
export const CLUSTERS = [
  { id: 'ingredients', name: 'Ingredients', labels: ['Ingredient', 'Allergen'], source: 'off' },
  { id: 'recalls', name: 'Recalls', labels: ['Recall'], source: 'fda' },
  { id: 'products', name: 'Products', labels: ['Product', 'Part', 'Fact', 'Claim', 'Loading', 'Viewer', 'Pack'], source: null },
  { id: 'design', name: 'Design', labels: ['Site', 'Section', 'Pattern', 'Component', 'Technique', 'Tell', 'Role', 'Palette', 'Genre', 'Concern', 'Slot', 'PageSlot', 'TasteDim', 'TastePole'], source: null },
  { id: 'model', name: 'Model', labels: ['Embedding', 'Model'], source: null },
  { id: 'record', name: 'Record', labels: ['Source', 'Approval', 'Run'], source: null },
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

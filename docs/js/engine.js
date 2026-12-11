// Whyform in the browser: the same Relate graph and the same Cypher as whyform/engine.py,
// run on Relate compiled to WebAssembly. Load docs/data/graph.json (python -m whyform.export).
import init, { RelateDb, renderResult } from '../vendor/relate/relate.js';
import { BASE, DERIVED, derive, pyRoundN } from './pricing.js';
import { CLAIMS, render } from './claims.js';

const FOOD = ['allergens', 'vegan', 'vegetarian'];
const EXTRA = ['review_avg', 'review_count', 'rival_price', 'in_stock'];
const EDITABLE = [...BASE, ...EXTRA, 'name'];
export const NAME_MAX = 60; // code points
// Control, line or paragraph separators, BOM and bidi overrides: never in a name (Python: engine.NAME_BAD, same class).
const NAME_BAD = /[\x00-\x1f\x7f-\x9f\u2028\u2029\ufeff\u202a-\u202e\u2066-\u2069]/u;
// A visible character: not Unicode whitespace (White_Space) and not a format character (Cf). Python: engine.visible.
const VISIBLE = /[^\p{White_Space}\p{Cf}]/u;
// What each editable fact may hold: [test, plain words]. Checked before any write (Python: engine.VALID).
const VALID = {
  mrp: [v => v > 0, 'a price above 0'],
  sale_pct: [v => v >= 0 && v < 100, 'a percent from 0 to under 100'],
  code_pct: [v => v >= 0 && v < 100, 'a percent from 0 to under 100'],
  ship_threshold: [v => v >= 0, 'an amount of 0 or more'],
  ship_fee: [v => v >= 0, 'an amount of 0 or more'],
  emi_months: [v => v >= 1 && Number.isInteger(v), 'a whole number of 1 or more'],
  return_days: [v => v >= 0 && Number.isInteger(v), 'a whole number of 0 or more'],
  review_avg: [v => v >= 0 && v <= 5, 'a rating from 0 to 5'],
  review_count: [v => v >= 0 && Number.isInteger(v), 'a whole number of 0 or more'],
  rival_price: [v => v > 0, 'a price above 0'],
};
export function checkFact(key, v) {
  if (!EDITABLE.includes(key)) throw new Error(`${repr(key)} is derived or unknown; edit one of [${EDITABLE.map(repr).join(', ')}]`);
  if (key === 'name') { // plain text on one line; every surface escapes it where it lands
    const n = typeof v === 'string' ? v.replace(/^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g, '') : ''; // ASCII whitespace only, as Python
    if (!(n && [...n].length <= NAME_MAX) || NAME_BAD.test(n) || !VISIBLE.test(n)) throw new Error(`The product name must be 1 to ${NAME_MAX} characters on one line. Nothing was changed.`);
    return n;
  }
  if (key === 'in_stock') {
    if (typeof v !== 'boolean') throw new Error('in_stock must be true or false. Nothing was changed.');
    return v;
  }
  const [ok, words] = VALID[key];
  if (!(typeof v === 'number' && Number.isFinite(v) && ok(v))) throw new Error(`${key} must be ${words}. Nothing was changed.`);
  return v;
}
const BATCH = 1000;
// Imported card text keeps its source's long dashes and [placeholders] (cited by line); the page shows it plainly.
export const plain = t => (t == null ? t : String(t).replace(/\s*[\u2013\u2014]\s*/g, ', ').replace(/[[\]]/g, ''));

const repr = s => `'${s}'`; // Python's repr() of a plain string, for matching error messages
const pretty = id => id.replace(/^en:/, '').replaceAll('-', ' ');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const DESIGN = `
MATCH (slot:PageSlot {id: $slot})<-[:FITS]-(p:Pattern)<-[:IS]-(s:Section)
OPTIONAL MATCH (s)-[:STYLED_WITH]->(:Technique)<-[:NAMES]-(:TastePole)<-[e:POLE]-(:TasteDim)<-[l:LEANS]-(:Client {id: $pid})
WITH p, s, sum(CASE WHEN l IS NULL THEN 0.0 ELSE (l.value - 0.5) * 2 * (CASE e.\`end\` WHEN 1 THEN 1 ELSE -1 END) END) AS sc
RETURN p.id AS pattern, count(s) AS sections, sum(sc) / count(s) AS score
ORDER BY score DESC, sections DESC, pattern
`;
export const NEAREST = `
MATCH (e:Embedding {model: $model}) WHERE point.distance(e.loc, point({x: $x, y: $y})) < $r
MATCH (e)-[:EMBEDS]->(s:Section)-[:IS]->(p:Pattern)-[:FITS]->(slot:PageSlot) WHERE slot.id IN $slots
WITH slot.id AS slot_id, p, s, point.distance(e.loc, point({x: $x, y: $y})) AS d
ORDER BY d
WITH slot_id, p, collect(d) AS ds, collect(s.id) AS ids
RETURN slot_id AS slot, p.id AS pattern, size(ds) AS sections,
       reduce(a = 0.0, v IN ds[0..3] | a + v) / size(ds[0..3]) AS dist, ids[0..3] AS nearest
ORDER BY slot, dist, sections DESC, pattern
`;
const RADII = [0.8, 1.6, 100.0]; // point index first, widen only for slots still empty
const DRIVERS = `
MATCH (:Pattern {id: $p})<-[:IS]-(s:Section)-[:STYLED_WITH]->(t:Technique)<-[:NAMES]-(:TastePole)<-[e:POLE]-(d:TasteDim)<-[l:LEANS]-(:Client {id: $pid})
RETURN d.id AS dim, t.id AS technique, sum((l.value - 0.5) * 2 * (CASE e.\`end\` WHEN 1 THEN 1 ELSE -1 END)) AS push
ORDER BY push DESC LIMIT 1
`;
// The same query with how many real sections carry the winning lean (the "Fits your taste" line).
export const DRIVER_FOR = DRIVERS.replace(' AS push', ' AS push, count(DISTINCT s) AS sections');
// Does the recipe reach something this reader avoids? {hops} is the IS_A bound: 1 finds nothing for whey, 8 finds milk.
export const WALK = 'MATCH (v:Viewer {id: $v})-[:AVOIDS]->(a:Allergen) MATCH (:Product {id: $p})-[:CONTAINS*1..4]->(i:Ingredient) '
  + 'MATCH up=(i)-[:IS_A*0..{hops}]->(x:Ingredient) MATCH (x)-[:CARRIES]->(a) '
  + 'RETURN a.id AS allergen, [n IN nodes(up) | n.id] AS path ORDER BY length(up), allergen LIMIT 20';
// One statement across every layer: recipe, taxonomy, allergen, fact, lines, source, approval.
// No relationship joins Allergen to Fact (the fact's value is computed in code from the walk), so the statement reaches
// the Fact through the Product and only checks that the stored value names the allergen. crossLayer says so.
export const CROSS_LAYER = `
MATCH (p:Product {id: $pid})-[:CONTAINS*1..4]->(i:Ingredient {id: $ing})
MATCH up=(i)-[:IS_A*0..8]->(x:Ingredient)-[:CARRIES]->(a:Allergen {id: $allergen})
MATCH (p)<-[:DERIVES_FROM]-(f:Fact {key: 'allergens'})<-[:USES]-(cl:Claim)
WHERE f.value CONTAINS '"' + a.id + '"'
MATCH (f)-[:FROM_SOURCE]->(s:Source)
OPTIONAL MATCH (s)<-[:OF]-(ap:Approval {decision: 'approve', kind: 'source'})<-[:DECIDED]-(r:Run)
RETURN [n IN nodes(up) | n.id] AS path, a.id AS allergen, f.id AS fact, cl.id AS claim, s.id AS source,
       ap.id AS approval, ap.by AS decided_by, ap.at AS decided_at, r.id AS run, r.scripted AS scripted, r.fixture AS fixture,
       [labels(p)[0], labels(i)[0], labels(a)[0], labels(f)[0], labels(cl)[0], labels(s)[0]] + CASE WHEN ap IS NULL THEN [] ELSE [labels(ap)[0], labels(r)[0]] END AS types
ORDER BY length(up), claim
`;
export const CROSS_LAYER_OUTSIDE = 'allergen to fact';
// The last step of a path, from one CROSS_LAYER row. Only an approve line by the owner in a real run (not scripted, no
// fixture) is an approval; the build's lines, and anything else, are what they are: pinned in the lock file.
export const approvalWords = row => (row.decided_by === 'owner' && row.scripted === false && !row.fixture
  ? `approved by the owner, ${String(row.decided_at).slice(0, 10)}` : 'pinned in the lock file');

// ---------- a person's own product file (the studio's "Use your own product"; Python: engine.read_product) ----------
export const OWN = 'my-product', OWN_MAX = 64 * 1024, LIST_MAX = 60, ID_MAX = 100;
const refuse = words => new Error(`${words} Nothing was loaded.`);
const own = (key, v) => { try { return checkFact(key, v); } catch (e) { throw refuse(e.message.replace(' Nothing was changed.', '')); } };
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const get = (o, k, d) => (Object.hasOwn(o, k) ? o[k] : d); // Python's dict.get: a null stays null

// ---------- before you change it: every product and line one node reaches, in one walk (Python: engine.impact) ----------
export const IMPACT = { Allergen: 'MATCH (:Allergen {id: $id})<-[:CARRIES]-(:Ingredient)', Ingredient: 'MATCH (:Ingredient {id: $id})' };
export const IMPACT_WALK = '<-[:IS_A*0..8]-(:Ingredient)<-[:CONTAINS*1..2]-(p:Product) WHERE p.rival IS NULL WITH DISTINCT p '
  + 'OPTIONAL MATCH (p)<-[:DERIVES_FROM]-(f:Fact)<-[:USES]-(cl:Claim) WHERE f.key IN $keys '
  + 'RETURN p.id AS id, p.catalogue AS catalogue, collect(DISTINCT cl.key) AS lines ORDER BY id';
export const impactKeys = kind => (kind === 'Allergen' ? ['allergens'] : [...FOOD]);

export class Whyform {
  constructor(db) {
    this.db = db;
  }

  static async load({ graphUrl, wasmUrl, graphJson, wasmBytes, onQuery, onStep, order } = {}) {
    await init({ module_or_path: wasmBytes ?? wasmUrl ?? new URL('../vendor/relate/relate_bg.wasm', import.meta.url) });
    let graph = graphJson ?? await (await fetch(graphUrl ?? new URL('../data/graph.json', import.meta.url))).json();
    if (typeof graph === 'string') graph = JSON.parse(graph);
    const wf = new Whyform(new RelateDb());
    wf.onQuery = onQuery; // set here to see the load's own statements too
    await wf.add(graph, { onStep, order });
    // the point index the drag query seeks on (points are rebuilt from x, y; JSON has no point type)
    wf.query('MATCH (e:Embedding) SET e.loc = point({x: e.x, y: e.y})');
    if (onStep) await onStep(wf.last);
    wf.query('CREATE POINT INDEX embedding_loc IF NOT EXISTS FOR (e:Embedding) ON (e.loc)');
    if (onStep) await onStep(wf.last);
    return wf;
  }

  // Rows in graph.json's shape ({ nodes, rels }), created in this store: the load's own statements, also run by a page
  // that adds one source at a time (app.html: a slice per approve). A relationship whose end is not in the store creates nothing.
  async add(graph, { onStep, order } = {}) {
    // onStep: awaited after every statement of the load, with the object the hook saw, so a page can draw between them
    // Consecutive runs of one label go in one UNWIND, keeping node creation order. Rels are grouped by type + end labels
    // across the whole file (graph.json interleaves them per section): 145 statements for its 33,892 rows, not one per row.
    const steps = []; // { at: the labels the statement touches, text, params }
    for (const [labels, rows] of runs(graph.nodes, false, ([l]) => l.join(':'), ([, p]) => p)) {
      for (let i = 0; i < rows.length; i += BATCH) steps.push({ at: [labels.split(':')[0]], text: `UNWIND $r AS r CREATE (n:${labels}) SET n = r`, params: { r: rows.slice(i, i + BATCH) } });
    }
    for (const [k, rows] of runs(graph.rels, true, ([t, a, b]) => [t, a.split('|')[0], b.split('|')[0]].join(' '),
      ([, a, b, p]) => ({ a: a.slice(a.indexOf('|') + 1), b: b.slice(b.indexOf('|') + 1), p: p ?? {} }))) {
      const [type, la, lb] = k.split(' ');
      for (let i = 0; i < rows.length; i += BATCH) steps.push({ at: [la, lb], text: `UNWIND $e AS e MATCH (a:${la} {id: e.a}), (b:${lb} {id: e.b}) CREATE (a)-[r:${type}]->(b) SET r = e.p`, params: { e: rows.slice(i, i + BATCH) } });
    }
    // order(labels) -> a rank: the same statements, run lowest rank first. The sort is stable, so one label's nodes keep
    // their order and, when a relationship ranks with the later of its two ends, both ends exist before it runs.
    if (order) steps.sort((a, b) => order(a.at) - order(b.at));
    for (const s of steps) {
      this.query(s.text, s.params);
      if (onStep) await onStep(this.last);
    }
  }

  // wf.onQuery = fn: called after every statement really sent to Relate, with its exact text and parameters,
  // the row count, the time and the action it ran under (see act). A statement Relate refused carries `error`.
  query(cypher, params = null) { return this._run(cypher, params).res.rows; }

  // The same statement, answered as the result graph Relate's own formatter extracts (renderResult): nodes and
  // relationships de-duplicated, plus the result in gram text. Empty lists when the result holds no graph entity.
  graphOf(cypher, params = null) {
    const { raw, seen } = this._run(cypher, params), out = JSON.parse(renderResult([raw]));
    return { nodes: out.graph?.nodes ?? [], rels: out.graph?.rels ?? [], text: out.text, rows: seen.rows, ms: seen.ms };
  }

  // One statement to Relate, reported to the hook once; throws Relate's message on an error.
  _run(cypher, params) {
    const t0 = performance.now();
    const raw = this.db.execute(cypher, params ? JSON.stringify(params) : null), res = JSON.parse(raw);
    // stats: Relate's own envelope stats (nodes_created, relationships_created, ...), null on an error
    const seen = this.last = { text: cypher, params, rows: res.error ? 0 : res.rows.length, ms: performance.now() - t0, action: this._action ?? null, stats: res.error ? null : res.stats };
    if (res.error) seen.error = res.error;
    if (this.onQuery) {
      try { this.onQuery(seen); } catch (e) { console.error(e); } // a broken listener must not stop an edit half way
    }
    if (res.error) throw new Error(res.error);
    return { res, raw, seen };
  }

  // Run fn with every statement inside it reported under one action name; returns what fn returns.
  // Synchronous only: the name lives on the instance, so an action still pending would label other code's statements.
  act(name, fn) {
    const outer = this._action;
    this._action = name;
    try {
      const out = fn();
      if (typeof out?.then === 'function') throw new Error('act takes a synchronous function');
      return out;
    } finally { this._action = outer; }
  }

  // The taste lean behind a pattern: {dim, technique, push, sections}, or null when nothing pushes toward it.
  driverFor(pattern, pid) {
    const r = this.query(DRIVER_FOR, { p: pattern, pid })[0];
    return r && r.push > 0 ? r : null;
  }

  // CROSS_LAYER, run once. row_count 0 means the ingredient is not in the recipe or does not reach the allergen.
  crossLayer(pid, ingredientId, allergenId) {
    const t0 = performance.now();
    const rows = this.query(CROSS_LAYER, { pid, ing: ingredientId, allergen: allergenId });
    return { statement: CROSS_LAYER, rows, row_count: rows.length, ms: performance.now() - t0,
      node_types: [...new Set(rows.flatMap(r => r.types))], claims: [...new Set(rows.map(r => r.claim))].sort(),
      computed_outside: CROSS_LAYER_OUTSIDE };
  }

  // ---------- derive ----------

  foodFacts(pid) {
    const rows = this.query('MATCH (p:Product {id: $p})-[:CONTAINS*1..4]->(i:Ingredient) '
      + 'MATCH path=(i)-[:IS_A*0..8]->(a:Ingredient) '
      + 'RETURN DISTINCT i.id AS i, a.allergens AS al, a.vegan AS ve, a.vegetarian AS vg, length(path) AS d '
      + 'ORDER BY i, d', { p: pid });
    const best = new Map(); // nearest level; at equal depth the alphabetically smallest value (the prereg tie rule)
    for (const r of rows) {
      for (const [col, key] of [['al', 'allergens'], ['ve', 'vegan'], ['vg', 'vegetarian']]) {
        const k = `${r.i}\u0000${key}`, old = best.get(k);
        if (r[col] && (!old || r.d < old[0] || (r.d === old[0] && r[col] < old[1]))) best.set(k, [r.d, r[col]]);
      }
    }
    const nearest = new Map([...best].map(([k, [, v]]) => [k, v]));
    const ings = new Set(rows.map(r => r.i));
    const all = new Set();
    for (const [k, v] of nearest) if (k.endsWith('\u0000allergens')) v.split(',').forEach(x => all.add(x.trim()));
    const out = { allergens: [...all].sort() };
    for (const key of ['vegan', 'vegetarian']) {
      const vals = new Set([...ings].map(i => nearest.get(`${i}\u0000${key}`) ?? null));
      out[key] = vals.has('no') ? 'no' : (vals.size === 1 && vals.has('yes') ? 'yes' : 'maybe');
    }
    return out;
  }

  facts(pid) {
    const out = {};
    for (const r of this.query('MATCH (f:Fact {product: $p}) RETURN f.key AS k, f.value AS v', { p: pid })) {
      out[r.k] = r.v == null ? null : JSON.parse(r.v);
    }
    return out;
  }

  _save(pid, values) {
    for (const [k, v] of Object.entries(values)) {
      this.query('MATCH (f:Fact {id: $id}) SET f.value = $v', { id: `${pid}:${k}`, v: JSON.stringify(v) });
    }
  }

  _name(pid) {
    return this.query('MATCH (p:Product {id: $p}) RETURN p.name AS n', { p: pid })[0].n;
  }

  // ---------- read ----------

  // ---------- design retrieval: one traversal per slot (same Cypher as engine.design in Python) ----------
  design(pid, viewerId, taste = null) {
    if (taste) this.saveTaste(pid, taste);
    const order = ['hero', ...this.pagePlan(pid, viewerId).map(s => s.concern)];
    const out = {}, used = new Set();
    for (const slot of order) {
      const ranked = this.query(DESIGN, { slot, pid });
      if (!ranked.length) continue;
      const fresh = ranked.filter(r => !used.has(r.pattern));
      const pick = (fresh.length ? fresh : ranked)[0];
      used.add(pick.pattern);
      let drv = this.query(DRIVERS, { p: pick.pattern, pid })[0];
      if (!drv || !(drv.push > 0)) drv = null;
      const sites = this.query('MATCH (x:Site)-[:HAS]->(:Section)-[:IS]->(:Pattern {id: $p}) RETURN DISTINCT x.id AS s ORDER BY s LIMIT 6', { p: pick.pattern }).map(r => r.s);
      out[slot] = { pattern: pick.pattern, score: pyRoundN(pick.score, 4), sections: pick.sections, example_sites: sites,
        driver: drv ? drv.dim : null, driver_technique: drv ? drv.technique : null,
        runner_up: (ranked.find(r => r.pattern !== pick.pattern) || {}).pattern ?? null };
    }
    return out;
  }

  // ---------- drag-to-design on the model's latent map (same Cypher as engine.design_at) ----------
  marketOf(pid) {
    const r = this.query('MATCH (f:Fact {id: $id}) RETURN f.value AS v', { id: `${pid}:market` });
    return r.length ? JSON.parse(r[0].v) : 'in';
  }

  // One query per drag frame: every slot ranks its patterns by its three nearest real sections in this market's model.
  designAt(pid, viewerId, x, y, plan = null) {
    const order = ['hero', ...(plan || this.pagePlan(pid, viewerId)).map(s => s.concern)];
    const model = `whyform-latent-${this.marketOf(pid)}`;
    const bySlot = {};
    for (const radius of RADII) {
      const todo = order.filter(sl => !bySlot[sl]);
      if (!todo.length) break;
      for (const r of this.query(NEAREST, { slots: todo, model, x: +x, y: +y, r: radius })) (bySlot[r.slot] ??= []).push(r);
    }
    const picks = new Map(), used = new Set();
    for (const slot of order) {
      const ranked = bySlot[slot];
      if (!ranked) continue;
      const fresh = ranked.filter(r => !used.has(r.pattern));
      const pick = (fresh.length ? fresh : ranked)[0];
      used.add(pick.pattern);
      picks.set(slot, [pick, ranked]);
    }
    const ids = [...picks.values()].flatMap(([pick]) => pick.nearest);
    const site = {};
    for (const r of this.query('MATCH (s:Section) WHERE s.id IN $ids MATCH (s)<-[:HAS]-(x:Site) RETURN s.id AS id, x.id AS site', { ids })) site[r.id] = r.site;
    const out = {};
    for (const [slot, [pick, ranked]] of picks) {
      const near = pick.nearest.map(i => ({ id: i, site: site[i] ?? null }));
      out[slot] = { pattern: pick.pattern, sections: pick.sections, distance: pyRoundN(pick.dist, 4), model, nearest: near,
        example_sites: near.map(n => n.site), runner_up: ranked.find(r => r.pattern !== pick.pattern)?.pattern ?? null };
    }
    return out;
  }

  // The model's decoder: how likely each canonical technique is at this point (mean + loadings . latent).
  decodeAt(x, y, market = 'us') {
    const out = {};
    for (const r of this.query('MATCH (l:Loading {model: $m})-[:FOR]->(t:Technique) RETURN t.id AS t, l.mean + l.lx * $x + l.ly * $y AS p '
      + 'ORDER BY p DESC', { m: `whyform-latent-${market}`, x: +x, y: +y })) {
      out[r.t] = pyRoundN(Math.max(0, Math.min(1, r.p)), 4);
    }
    return out;
  }

  models() {
    return this.query('MATCH (m:Model) RETURN m.id AS id, m.market AS market, m.kind AS kind, m.trained_on AS trained_on, '
      + 'm.explained AS explained, m.heldout_error_reduction AS heldout ORDER BY id');
  }

  sectionMap(market) {
    return this.query('MATCH (:Model {market: $m})<-[:OF_MODEL]-(e:Embedding)-[:EMBEDS]->(s:Section)-[:IS]->(p:Pattern) '
      + 'MATCH (x:Site)-[:HAS]->(s) RETURN s.id AS id, e.x AS x, e.y AS y, p.id AS pattern, x.id AS site, x.region AS region', { m: market });
  }

  conflicts(pid, viewerId, hops = 8) {
    const rows = this.query(WALK.replace('{hops}', Math.trunc(hops)), { v: viewerId, p: pid });
    const seen = new Set(), out = [];
    for (const r of rows) if (!seen.has(r.allergen)) { seen.add(r.allergen); out.push(r); }
    return out;
  }

  productName(pid) {
    return this.query('MATCH (p:Product {id: $p}) RETURN p.name AS n', { p: pid })[0]?.n ?? pid;
  }

  lines(pid) {
    const out = {};
    for (const r of this.query('MATCH (cl:Claim {product: $p}) RETURN cl.key AS k, cl.shown AS shown', { p: pid })) out[r.k] = r.shown;
    return out;
  }

  claims(pid) {
    return this.query('MATCH (cl:Claim {product: $p}) RETURN cl.key AS key, cl.surface AS surface, cl.text AS text, '
      + 'cl.shown AS shown, cl.approved AS approved', { p: pid });
  }

  recipe(pid) {
    const out = [];
    for (const r of this.query('MATCH (:Product {id: $p})-[r:CONTAINS]->(x) RETURN labels(x)[0] AS l, x.id AS id, x.name AS name ORDER BY coalesce(r.at, id(r))', { p: pid })) {
      if (r.l === 'Ingredient') {
        out.push({ kind: 'ingredient', id: r.id, name: pretty(r.id) });
      } else {
        const children = this.query('MATCH (:Part {id: $id})-[r:CONTAINS]->(i:Ingredient) RETURN i.id AS id ORDER BY coalesce(r.at, id(r))', { id: r.id })
          .map(c => ({ kind: 'ingredient', id: c.id, name: pretty(c.id) }));
        out.push({ kind: 'part', id: r.id, name: r.name, children });
      }
    }
    return out;
  }

  searchIngredients(text, limit = 12) {
    return this.query('MATCH (i:Ingredient) WHERE i.id CONTAINS $t RETURN i.id AS id ORDER BY size(i.id), i.id LIMIT $n',
      { t: String(text).trim().toLowerCase(), n: limit }).map(r => ({ id: r.id, name: pretty(r.id) }));
  }

  viewers() {
    return this.query('MATCH (v:Viewer) RETURN v.id AS id, v.name AS name');
  }

  tastePairs() {
    const dims = new Map();
    for (const r of this.query('MATCH (d:TasteDim)-[e:POLE]->(p:TastePole)-[:NAMES]->(t:Technique) '
      + 'RETURN d.id AS dim, d.question AS question, e.end AS end, p.id AS id, p.label AS label, t.id AS technique')) {
      if (!dims.has(r.dim)) dims.set(r.dim, { dim: r.dim, question: r.question, poles: [] });
      dims.get(r.dim).poles.push({ end: r.end, id: r.id, label: r.label, technique: r.technique });
    }
    for (const d of dims.values()) d.poles.sort((a, b) => a.end - b.end);
    return [...dims.values()];
  }

  // House palettes (visual-taxonomy, cited by file and line), each with its genre rule and the taste poles that
  // suggest it. palette.js picks one for a taste and derives its colour roles.
  palettes() {
    if (this._palettes) return this._palettes; // static data: read once
    const sug = this.query('MATCH (d:TasteDim)-[e:POLE]->(t:TastePole)-[s:SUGGESTS]->(p:Palette) '
      + 'RETURN p.id AS p, d.id AS dim, e.end AS end, t.id AS pole, s.why AS why, s.rank AS rank ORDER BY rank');
    return this._palettes = this.query('MATCH (p:Palette)-[:FOR_GENRE]->(g:Genre) RETURN properties(p) AS p, g.id AS genre, g.name AS genre_name, '
      + 'g.palette_rule AS rule ORDER BY p.line')
      .map(r => ({ ...r.p, genre: r.genre, genre_name: r.genre_name, rule: r.rule,
        suggests: sug.filter(s => s.p === r.p.id).map(({ p, ...s }) => s) }));
  }

  // Pattern cards: canonical or a provisional candidate, and the problem each canonical pattern solves (visual-taxonomy).
  patternCards() {
    return this._cards ??= Object.fromEntries(this.query('MATCH (p:Pattern) RETURN p.id AS id, p.canonical AS canonical, '
      + 'p.candidate AS candidate, p.problem AS problem, p.solution AS solution')
      .map(r => [r.id, { ...r, problem: plain(r.problem), solution: plain(r.solution) }]));
  }

  // Page-job role cards (visual-taxonomy roles.yaml): the job a section does and the buyer worries it answers.
  roleCards() {
    return this._roles ??= Object.fromEntries(this.query('MATCH (r:Role) RETURN r.id AS id, r.name AS name, '
      + 'r.description AS description, r.buyer_worries AS buyer_worries')
      .map(r => [r.id, { ...r, name: plain(r.name), description: plain(r.description), buyer_worries: (r.buyer_worries || []).map(plain) }]));
  }

  // ---------- edit ----------

  edit(pid, change) {
    const before = {};
    for (const r of this.query('MATCH (cl:Claim {product: $p}) RETURN cl.id AS id, cl.text AS text, '
      + 'cl.shown AS shown, cl.approved AS approved', { p: pid })) before[r.id] = r;
    const oldFacts = this.facts(pid);
    let reach, newVals;
    if ('fact' in change) {
      const start = `${pid}:${change.fact}`;
      const value = checkFact(change.fact, change.value);
      this.query('MATCH (f:Fact {id: $id}) SET f.value = $v', { id: start, v: JSON.stringify(value) });
      if (change.fact === 'name') this.query('MATCH (p:Product {id: $p}) SET p.name = $n', { p: pid, n: value }); // pages and downloads read the product node
      reach = new Set(this.query('MATCH (s:Fact {id: $s})<-[:DERIVES_FROM*1..10]-(d:Fact) RETURN DISTINCT d.key AS k', { s: start })
        .map(r => r.k));
      newVals = Object.fromEntries(Object.entries(derive(this.facts(pid), reach)).filter(([k]) => reach.has(k)));
    } else {
      this._rewire(pid, change);
      reach = new Set(FOOD);
      newVals = this.foodFacts(pid);
    }
    this._save(pid, newVals);
    const facts = this.facts(pid);
    const changed = Object.keys(facts).filter(k => !same(facts[k], oldFacts[k])).sort();
    const name = this._name(pid);
    const hits = this.query('MATCH (cl:Claim {product: $p})-[:USES]->(f:Fact) WHERE f.key IN $ks RETURN DISTINCT cl.id AS id, cl.key AS k',
      { p: pid, ks: changed });
    const order = Object.keys(CLAIMS);
    hits.sort((a, b) => order.indexOf(a.k) - order.indexOf(b.k)); // row order is up to the engine; keep it stable
    const out = [];
    for (const h of hits) {
      const text = render(h.k, facts, name);
      const was = before[h.id];
      if (text === was.text) continue; // its facts moved but the line reads the same: leave it, approved or not
      this.query('MATCH (cl:Claim {id: $id}) SET cl.text = $t, cl.shown = $t, cl.approved = false', { id: h.id, t: text });
      out.push({ claim: h.k, before: was.shown, after: text, was_approved: was.approved, path: this.path(pid, h.k, change, oldFacts, facts) });
    }
    const moved = new Set(out.map(o => o.claim));
    return {
      reachable_facts: [...reach].sort(), changed_facts: changed, lines: out,
      untouched_approved: Object.values(before).filter(v => v.approved).map(v => v.id.split(':').slice(1).join(':'))
        .filter(k => !moved.has(k)).sort(),
    };
  }

  _contains(parentId, label, ing) {
    const found = this.query(`MATCH (a:${label} {id: $a}), (i:Ingredient {id: $i}) CREATE (a)-[:CONTAINS]->(i) RETURN i.id AS id`,
      { a: parentId, i: ing });
    if (!found.length) throw new Error(`unknown ingredient ${repr(ing)}: not in the Open Food Facts taxonomy`);
  }

  _rewire(pid, change) {
    for (const k of ['swap', 'with', 'add', 'remove', 'part']) {
      if (k in change && !(typeof change[k] === 'string' && change[k].trim())) throw new Error(`${k} needs a name, not ${repr(change[k])}`);
    }
    const [holder, label] = change.part ? [`${pid}/${change.part}`, 'Part'] : [pid, 'Product'];
    if (label === 'Part' && !this.query('MATCH (:Product {id: $p})-[:CONTAINS]->(a:Part {id: $a}) RETURN a.id AS id', { p: pid, a: holder }).length) {
      throw new Error(`no part ${repr(change.part)} in ${pid}`);
    }
    const added = change.with ?? change.add;
    if (added !== undefined && this.query(`MATCH (:${label} {id: $a})-[:CONTAINS]->(i:Ingredient {id: $i}) RETURN i.id AS id`,
      { a: holder, i: added }).length) throw new Error(`${repr(added)} is already in ${holder}`); // a second edge could not be undone cleanly
    if (added !== undefined && !this.query('MATCH (i:Ingredient {id: $i}) RETURN i.id AS id', { i: added }).length) {
      throw new Error(`unknown ingredient ${repr(added)}: not in the Open Food Facts taxonomy`); // before any delete
    }
    let at;
    if ('swap' in change || 'remove' in change) {
      const old = change.swap ?? change.remove;
      const gone = this.query(`MATCH (a:${label} {id: $a})-[r:CONTAINS]->(i:Ingredient {id: $i}) WITH r, coalesce(r.at, id(r)) AS at DELETE r RETURN at`,
        { a: holder, i: old });
      if (!gone.length) throw new Error(`${repr(old)} is not in ${holder}`);
      at = gone[0].at;
    }
    if ('swap' in change) { // the new ingredient takes the old one's place: recipe order means something on a label
      this.query(`MATCH (a:${label} {id: $a}), (i:Ingredient {id: $i}) CREATE (a)-[:CONTAINS {at: $at}]->(i)`, { a: holder, i: added, at });
    } else if ('add' in change) this._contains(holder, label, added);
  }

  // The path from the change to the claim, as node ids (Python: why). Only through facts that changed; a recipe path
  // starts at the ingredient that left when the line lost an allergen or became more plant-based, else the one that came in.
  path(pid, claimKey, change, old = {}, now = null) {
    const moved = now ? Object.keys(now).filter(k => !same(now[k], old[k])) : null;
    if ('fact' in change) {
      const rows = this.query('MATCH (cl:Claim {id: $c})-[:USES]->(f:Fact) MATCH p=(f)-[:DERIVES_FROM*0..10]->(s:Fact {id: $s}) '
        + 'WHERE $moved IS NULL OR all(n IN nodes(p) WHERE n.key IN $moved) '
        + 'RETURN [n IN nodes(p) | n.key] AS path ORDER BY length(p) LIMIT 1',
        { c: `${pid}:${claimKey}`, s: `${pid}:${change.fact}`, moved });
      return rows.length ? [change.fact, ...[...rows[0].path].reverse().slice(1), claimKey] : [change.fact, claimKey];
    }
    const uses = CLAIMS[claimKey][1];
    const prop = ['allergens', 'vegan', 'vegetarian'].find(k => uses.includes(k) && (moved || []).includes(k))
      || (uses.includes('allergens') ? 'allergens' : 'vegan');
    const rank = { no: 0, maybe: 1, yes: 2 };
    const before = old[prop], after = (now || {})[prop];
    const lost = prop === 'allergens' ? (before || []).some(a => !(after || []).includes(a)) : (rank[after] ?? 0) > (rank[before] ?? 0);
    const ing = lost && 'swap' in change ? change.swap : (change.with || change.add || change.remove);
    const rows = this.query(`MATCH p=(i:Ingredient {id: $i})-[:IS_A*0..8]->(a:Ingredient) WHERE a.${prop} IS NOT NULL `
      + 'RETURN [n IN nodes(p) | n.id] AS path ORDER BY length(p) LIMIT 1', { i: ing });
    return [change.part || 'recipe', ...(rows.length ? rows[0].path : [ing]), claimKey];
  }

  approve(pid, claimKey, wording = null) {
    const rows = this.query('MATCH (cl:Claim {id: $id}) SET cl.approved = true, cl.shown = coalesce($w, cl.text) RETURN cl.shown AS s',
      { id: `${pid}:${claimKey}`, w: wording });
    if (!rows.length) throw new Error(`no line ${repr(claimKey)}`);
    return rows[0].s;
  }

  // ---------- viewer and client profiles ----------

  pagePlan(pid, viewerId) {
    const warn = this.conflicts(pid, viewerId);
    const rows = this.query('MATCH (v:Viewer {id: $v})-[w:WORRIES]->(k:Concern)-[:ANSWERED_BY]->(cl:Claim {product: $p}) '
      + 'MATCH (k)-[:SERVES_ROLE]->(r:Role) '
      + 'MATCH (vegan:Fact {id: $p + ":vegan"}), (rc:Fact {id: $p + ":review_count"}) '
      + 'WITH k, r, w, cl, CASE '
      + '  WHEN k.id = "allergy" AND $warn THEN w.weight + 1.0 '
      + '  WHEN k.id = "diet" AND vegan.value <> \'"yes"\' THEN w.weight * 0.3 '
      + '  WHEN k.id = "proof" AND toInteger(rc.value) < 20 THEN w.weight * 0.2 '
      + '  ELSE w.weight END AS weight '
      + 'RETURN k.id AS concern, k.question AS question, k.rule AS why, r.id AS role, weight, '
      + 'collect(cl.key) AS claims ORDER BY weight DESC, concern', { v: viewerId, p: pid, warn: warn.length > 0 });
    const shown = this.lines(pid);
    return rows.filter(r => r.claims.some(k => shown[k])).map(r => {
      const sec = { ...r, weight: pyRoundN(r.weight, 3), lines: Object.fromEntries(r.claims.filter(k => shown[k]).map(k => [k, shown[k]])) };
      if (r.concern === 'allergy' && warn.length) sec.warning = warn;
      return sec;
    });
  }

  saveTaste(pid, values) {
    this.query('MERGE (:Client {id: $p})', { p: pid });
    const out = {};
    for (const [dim, raw] of Object.entries(values)) {
      const v = Math.max(0, Math.min(1, Number(raw)));
      this.query('MATCH (cl:Client {id: $p})-[r:LEANS]->(:TasteDim {id: $d}) DELETE r', { p: pid, d: dim });
      this.query('MATCH (cl:Client {id: $p}), (d:TasteDim {id: $d}) CREATE (cl)-[:LEANS {value: $v}]->(d)', { p: pid, d: dim, v });
      const r = this.query('MATCH (:TasteDim {id: $d})-[e:POLE]->(p:TastePole)-[:NAMES]->(t:Technique) WHERE e.end = $end '
        + 'RETURN p.id AS pole, t.id AS technique', { d: dim, end: v >= 0.5 ? 1 : 0 });
      out[dim] = r.length ? { ...r[0], value: v } : { value: v };
    }
    return out;
  }

  // ---------- a person's own product ----------

  // Known taxonomy ids from a list, once each, in order; plain-text ids that are not in the taxonomy go to flagged.
  _ids(xs, flagged) {
    if (!(Array.isArray(xs) && xs.length > 0 && xs.length <= LIST_MAX)) throw refuse(`Each ingredient list must hold 1 to ${LIST_MAX} ids.`);
    for (const x of xs) {
      if (!(typeof x === 'string' && x.length > 0 && [...x].length <= ID_MAX && !NAME_BAD.test(x) && VISIBLE.test(x))) {
        throw refuse('Each ingredient must be a taxonomy id, such as en:oat-flakes.');
      }
    }
    const ids = [...new Set(xs)];
    const known = new Set(this.query('UNWIND $ids AS i MATCH (x:Ingredient {id: i}) RETURN x.id AS id', { ids }).map(r => r.id));
    flagged.push(...ids.filter(x => !known.has(x)));
    return ids.filter(x => known.has(x));
  }

  // [product for addProduct, ids not in the taxonomy]; the first problem is named in plain words and nothing is loaded.
  readProduct(text) {
    if (new TextEncoder().encode(text).length > OWN_MAX) throw refuse('The file is over 64 KB.');
    let p;
    try { p = JSON.parse(text); } catch { throw refuse('The file is not JSON.'); }
    if (!isObj(p)) throw refuse('The file must be one product: a JSON object.');
    const name = own('name', get(p, 'name', null));
    const market = get(p, 'market', 'us');
    if (market !== 'us' && market !== 'in') throw refuse('market must be "us" or "in".');
    const items = get(p, 'recipe', null), flagged = [], recipe = [], parts = new Set();
    if (!(Array.isArray(items) && items.length > 0 && items.length <= LIST_MAX)) throw refuse(`recipe must be a list of 1 to ${LIST_MAX} items.`);
    for (const item of items) {
      if (typeof item === 'string') {
        for (const i of this._ids([item], flagged)) if (!recipe.includes(i)) recipe.push(i);
        continue;
      }
      if (!(isObj(item) && typeof get(item, 'part', null) === 'string')) throw refuse('Each recipe item must be an ingredient id or a part: {"part": name, "contains": [ids]}.');
      const part = own('name', item.part);
      if (parts.has(part)) throw refuse('Two parts have the same name.');
      parts.add(part);
      const inside = this._ids(get(item, 'contains', null), flagged);
      if (inside.length) recipe.push({ part, contains: inside });
    }
    if (!recipe.length) throw refuse('None of the ingredients are in the taxonomy.');
    const pr = isObj(get(p, 'pricing', null)) ? p.pricing : {};
    const out = { id: OWN, name, market, recipe, pricing: Object.fromEntries(BASE.map(k => [k, own(k, get(pr, k, null))])),
      in_stock: own('in_stock', get(p, 'in_stock', true)) };
    const pf = isObj(get(p, 'proof', null)) ? p.proof : {};
    out.proof = { review_avg: own('review_avg', get(pf, 'review_avg', 0)), review_count: own('review_count', get(pf, 'review_count', 0)), demo: false };
    out.labels = { certified_gluten_free: isObj(get(p, 'labels', null)) && get(p.labels, 'certified_gluten_free', null) === true };
    if (get(p, 'listed', null) === true) out.listed = true;
    if (get(p, 'rival', null) !== null) {
      if (!isObj(p.rival)) throw refuse('rival must be an object with a name, a price and a recipe.');
      out.rival = { name: own('name', get(p.rival, 'name', null)), price: own('rival_price', get(p.rival, 'price', null)), recipe: this._ids(get(p.rival, 'recipe', null), flagged) };
    }
    return [out, [...new Set(flagged)].sort()];
  }

  // Python: engine.add_product, query for query.
  addProduct(product) {
    const pid = product.id;
    this.query('CREATE (:Product {id: $id, name: $name})', { id: pid, name: product.name });
    for (const item of product.recipe) {
      if (typeof item === 'string') { this._contains(pid, 'Product', item); continue; }
      const part = `${pid}/${item.part}`;
      this.query('MATCH (p:Product {id: $p}) CREATE (p)-[:CONTAINS]->(:Part {id: $id, name: $n})', { p: pid, id: part, n: item.part });
      for (const ing of item.contains) this._contains(part, 'Part', ing);
    }
    for (const k of BASE) {
      this.query('CREATE (:Fact {id: $id, product: $p, key: $k, value: $v, base: true})', { id: `${pid}:${k}`, p: pid, k, v: JSON.stringify(product.pricing[k]) });
    }
    for (const k of Object.keys(DERIVED)) this.query('CREATE (:Fact {id: $id, product: $p, key: $k, base: false})', { id: `${pid}:${k}`, p: pid, k });
    for (const [k, [ins]] of Object.entries(DERIVED)) {
      for (const i of ins) this.query('MATCH (a:Fact {id: $a}), (b:Fact {id: $b}) CREATE (a)-[:DERIVES_FROM]->(b)', { a: `${pid}:${k}`, b: `${pid}:${i}` });
    }
    for (const k of FOOD) {
      this.query('MATCH (p:Product {id: $p}) CREATE (:Fact {id: $id, product: $p, key: $k, base: false})-[:DERIVES_FROM]->(p)', { id: `${pid}:${k}`, p: pid, k });
    }
    const proof = product.proof || {}, rival = product.rival;
    const extra = { name: product.name, market: product.market ?? 'in', review_avg: proof.review_avg ?? 0, review_count: proof.review_count ?? 0,
      demo: Boolean(proof.demo), in_stock: Boolean(product.in_stock ?? true), certified_gluten_free: Boolean(product.labels?.certified_gluten_free),
      rival_price: rival ? rival.price : 0, rival_name: rival ? rival.name : '' };
    if (product.listed) extra.listed = true; // known only by a published ingredient list: a fact only such a product has (claims.js badgeList)
    if (rival) {
      const rid = `${pid}~rival`;
      this.query('MATCH (p:Product {id: $p}) CREATE (p)-[:COMPETES_WITH]->(:Product {id: $r, name: $n, rival: true})', { p: pid, r: rid, n: rival.name });
      for (const ing of rival.recipe) this._contains(rid, 'Product', ing);
      const rf = this.foodFacts(rid);
      Object.assign(extra, { rival_allergens: rf.allergens, rival_vegan: rf.vegan });
    } else Object.assign(extra, { rival_allergens: [], rival_vegan: '' });
    for (const [k, v] of Object.entries(extra)) {
      this.query('CREATE (:Fact {id: $id, product: $p, key: $k, value: $v, base: true})', { id: `${pid}:${k}`, p: pid, k, v: JSON.stringify(v) });
    }
    this._save(pid, { ...derive(this.facts(pid)), ...this.foodFacts(pid) }); // grow: every fact, then every line
    const facts = this.facts(pid), name = this._name(pid);
    for (const [cid, [surface, uses]] of Object.entries(CLAIMS)) {
      const text = render(cid, facts, name);
      this.query('CREATE (:Claim {id: $id, product: $p, key: $k, surface: $s, text: $t, shown: $t, approved: false})',
        { id: `${pid}:${cid}`, p: pid, k: cid, s: surface, t: text });
      for (const u of uses) this.query('MATCH (cl:Claim {id: $c}), (f:Fact {id: $f}) CREATE (cl)-[:USES]->(f)', { c: `${pid}:${cid}`, f: `${pid}:${u}` });
    }
    this.query('MATCH (k:Concern) UNWIND k.claims AS key MATCH (cl:Claim {product: $p, key: key}) MERGE (k)-[:ANSWERED_BY]->(cl)', { p: pid });
  }

  // The claim pack's template lines (and the sources fact they read), as the build gives every product (Python: add_pack).
  // shortcut: the template text is copied from a built product whose sources fact is the same, since the pack file is not
  // in the browser; every recipe ingredient is an Open Food Facts node, so the sources always match. Port claims.fill when not.
  packFrom(pid, ref) {
    const src = this.query('MATCH (:Product {id: $p})-[:CONTAINS*1..4]->(i:Ingredient) MATCH (s:Source {id: i.src}) '
      + 'RETURN DISTINCT s.id AS id, s.name AS name, s.licence AS licence, s.pinned AS pinned ORDER BY id', { p: pid });
    if (!src.length) return;
    const value = JSON.stringify(src.map(s => `${s.name} (${s.licence}, ${s.pinned.slice(0, 7)})`));
    if (this.query('MATCH (f:Fact {id: $id}) RETURN f.value AS v', { id: `${ref}:sources` })[0]?.v !== value) return;
    this.query('MATCH (p:Product {id: $p}) CREATE (:Fact {id: $id, product: $p, key: "sources", value: $v, base: false})-[:DERIVES_FROM]->(p)', { id: `${pid}:sources`, p: pid, v: value });
    this.query('MATCH (f:Fact {product: $p}) WHERE f.key IN $ks MATCH (s:Source) WHERE s.id IN $ids CREATE (f)-[:FROM_SOURCE]->(s)', { p: pid, ks: [...FOOD, 'sources'], ids: src.map(s => s.id) });
    for (const t of this.query('MATCH (cl:Claim {product: $r})-[:IN_PACK]->(k:Pack) WHERE NOT cl.key IN $code RETURN cl.key AS key, cl.surface AS s, cl.text AS t, k.id AS pack, '
      + '[(cl)-[:USES]->(f:Fact) | f.key] AS uses', { r: ref, code: Object.keys(CLAIMS) })) {
      this.query('CREATE (:Claim {id: $id, product: $p, key: $k, surface: $s, text: $t, shown: $t, approved: false})', { id: `${pid}:${t.key}`, p: pid, k: t.key, s: t.s, t: t.t });
      this.query('MATCH (cl:Claim {id: $c}) UNWIND $us AS u MATCH (f:Fact {id: $p + ":" + u}) CREATE (cl)-[:USES]->(f)', { c: `${pid}:${t.key}`, p: pid, us: t.uses });
      this.query('MATCH (cl:Claim {id: $c}), (k:Pack {id: $k}) CREATE (cl)-[:IN_PACK]->(k)', { c: `${pid}:${t.key}`, k: t.pack });
    }
    this.query('MATCH (k:Concern) UNWIND k.claims AS key MATCH (cl:Claim {product: $p, key: key}) MERGE (k)-[:ANSWERED_BY]->(cl)', { p: pid });
  }

  // Replace the person's product with a new one, whole or not at all: if building it fails, the previous one
  // (or none) is put back, so nothing is half built. ref: the demo product whose template lines it copies.
  replaceOwn(product, ref, previous = null) {
    this.dropProduct(OWN);
    try {
      this.addProduct(product); this.packFrom(OWN, ref);
    } catch (err) {
      this.dropProduct(OWN);
      if (previous) { this.addProduct(previous.product); this.packFrom(OWN, previous.ref); }
      throw err;
    }
  }

  // A loaded product leaves no trace: its lines, facts, parts, rival, taste and the product itself.
  dropProduct(pid) {
    this.query('MATCH (x) WHERE (x:Claim OR x:Fact) AND x.product = $p DETACH DELETE x', { p: pid });
    this.query('MATCH (x) WHERE (x:Product OR x:Client) AND (x.id = $p OR x.id = $r) DETACH DELETE x', { p: pid, r: `${pid}~rival` });
    this.query('MATCH (x:Part) WHERE x.id STARTS WITH $p DETACH DELETE x', { p: `${pid}/` });
  }

  // [{id, catalogue, lines}] by id: every product whose recipe walks up to the node, with the lines that read what it can move.
  impact(kind, id) {
    return this.query(IMPACT[kind] + IMPACT_WALK, { id, keys: impactKeys(kind) })
      .map(r => ({ id: r.id, catalogue: Boolean(r.catalogue), lines: [...r.lines].sort() }));
  }

  // ---------- canvas ----------

  // The product's corner of the graph: recipe, IS_A ancestors up to `hops`, facts, claims, concerns, rival.
  neighbourhood(pid, hops = 3) {
    const h = Math.max(0, Math.min(8, Math.floor(Number(hops) || 0)));
    const nodes = new Map(), edges = new Map();
    const node = n => {
      const label = n.labels[0], p = n.properties, key = `${label}|${p.id}`;
      if (!nodes.has(key)) {
        const name = label === 'Ingredient' ? pretty(p.id) : (p.name ?? p.key ?? p.question ?? p.label ?? p.id);
        nodes.set(key, { key, label, id: p.id, name });
      }
      return key;
    };
    const edge = (a, type, b) => {
      const from = node(a), to = node(b);
      edges.set(`${from} ${type} ${to}`, { from, to, type });
    };
    const pairs = [
      'MATCH (a:Product {id: $p})-[r:CONTAINS|COMPETES_WITH]->(b) RETURN a, type(r) AS t, b',
      'MATCH (:Product {id: $p})-[:CONTAINS|COMPETES_WITH]->(a)-[r:CONTAINS]->(b) RETURN a, type(r) AS t, b',
      'MATCH (a:Fact {product: $p})-[r:DERIVES_FROM|FROM_SOURCE]->(b) RETURN a, type(r) AS t, b',
      'MATCH (a:Claim {product: $p})-[r:USES]->(b) RETURN a, type(r) AS t, b',
      'MATCH (a:Concern)-[r:ANSWERED_BY]->(b:Claim {product: $p}) RETURN a, type(r) AS t, b',
    ];
    for (const cypher of pairs) for (const r of this.query(cypher, { p: pid })) edge(r.a, r.t, r.b);
    for (const r of this.query('MATCH (a:Fact {product: $p}) RETURN a', { p: pid })) node(r.a);
    if (h > 0) {
      const rows = this.query(`MATCH (:Product {id: $p})-[:CONTAINS*1..2]->(i:Ingredient) MATCH path=(i)-[:IS_A*1..${h}]->(:Ingredient) `
        + 'RETURN DISTINCT nodes(path) AS ns', { p: pid });
      for (const { ns } of rows) for (let i = 1; i < ns.length; i++) edge(ns[i - 1], 'IS_A', ns[i]);
    }
    return { nodes: [...nodes.values()], edges: [...edges.values()] };
  }
}

// Split `items` into consecutive runs sharing keyOf(item): [[key, [rowOf(item), ...]], ...]. all: one group per key,
// in first-seen order, however the items interleave.
export function runs(items, all, keyOf, rowOf) {
  const out = [], seen = new Map();
  for (const it of items) {
    const k = keyOf(it);
    let g = all ? seen.get(k) : out.length && out[out.length - 1][0] === k ? out[out.length - 1] : null;
    if (!g) { out.push(g = [k, []]); seen.set(k, g); }
    g[1].push(rowOf(it));
  }
  return out;
}

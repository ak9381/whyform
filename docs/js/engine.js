// Whyform in the browser: the same Relate graph and the same Cypher as whyform/engine.py,
// run on Relate compiled to WebAssembly. Load docs/data/graph.json (python -m whyform.export).
import init, { RelateDb } from '../vendor/relate/relate.js';
import { BASE, derive } from './pricing.js';
import { CLAIMS, render } from './claims.js';

const FOOD = ['allergens', 'vegan', 'vegetarian'];
const EXTRA = ['review_avg', 'review_count', 'rival_price'];
const EDITABLE = [...BASE, ...EXTRA];
const BATCH = 1000;

const repr = s => `'${s}'`; // Python's repr() of a plain string, for matching error messages
const pretty = id => id.replace(/^en:/, '').replaceAll('-', ' ');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export class Whyform {
  constructor(db) {
    this.db = db;
  }

  static async load({ graphUrl, wasmUrl, graphJson, wasmBytes } = {}) {
    await init({ module_or_path: wasmBytes ?? wasmUrl ?? new URL('../vendor/relate/relate_bg.wasm', import.meta.url) });
    let graph = graphJson ?? await (await fetch(graphUrl ?? new URL('../data/graph.json', import.meta.url))).json();
    if (typeof graph === 'string') graph = JSON.parse(graph);
    const wf = new Whyform(new RelateDb());
    // Consecutive runs of one label (or one rel type + end labels) go in one UNWIND, keeping creation order.
    for (const [labels, rows] of runs(graph.nodes, ([l]) => l.join(':'), ([, p]) => p)) {
      for (let i = 0; i < rows.length; i += BATCH) {
        wf.query(`UNWIND $r AS r CREATE (n:${labels}) SET n = r`, { r: rows.slice(i, i + BATCH) });
      }
    }
    for (const [k, rows] of runs(graph.rels, ([t, a, b]) => [t, a.split('|')[0], b.split('|')[0]].join(' '),
      ([, a, b, p]) => ({ a: a.slice(a.indexOf('|') + 1), b: b.slice(b.indexOf('|') + 1), p: p ?? {} }))) {
      const [type, la, lb] = k.split(' ');
      for (let i = 0; i < rows.length; i += BATCH) {
        wf.query(`UNWIND $e AS e MATCH (a:${la} {id: e.a}), (b:${lb} {id: e.b}) CREATE (a)-[r:${type}]->(b) SET r = e.p`,
          { e: rows.slice(i, i + BATCH) });
      }
    }
    return wf;
  }

  query(cypher, params = null) {
    const res = JSON.parse(this.db.execute(cypher, params ? JSON.stringify(params) : null));
    if (res.error) throw new Error(res.error);
    return res.rows;
  }

  // ---------- derive ----------

  foodFacts(pid) {
    const rows = this.query('MATCH (p:Product {id: $p})-[:CONTAINS*1..4]->(i:Ingredient) '
      + 'MATCH path=(i)-[:IS_A*0..8]->(a:Ingredient) '
      + 'RETURN DISTINCT i.id AS i, a.allergens AS al, a.vegan AS ve, a.vegetarian AS vg, length(path) AS d '
      + 'ORDER BY i, d', { p: pid });
    const nearest = new Map();
    for (const r of rows) {
      for (const [col, key] of [['al', 'allergens'], ['ve', 'vegan'], ['vg', 'vegetarian']]) {
        const k = `${r.i}\u0000${key}`;
        if (r[col] && !nearest.has(k)) nearest.set(k, r[col]);
      }
    }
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
    for (const r of this.query('MATCH (:Product {id: $p})-[r:CONTAINS]->(x) RETURN labels(x)[0] AS l, x.id AS id, x.name AS name ORDER BY id(r)', { p: pid })) {
      if (r.l === 'Ingredient') {
        out.push({ kind: 'ingredient', id: r.id, name: pretty(r.id) });
      } else {
        const children = this.query('MATCH (:Part {id: $id})-[r:CONTAINS]->(i:Ingredient) RETURN i.id AS id ORDER BY id(r)', { id: r.id })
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

  // ---------- edit ----------

  edit(pid, change) {
    const before = {};
    for (const r of this.query('MATCH (cl:Claim {product: $p}) RETURN cl.id AS id, cl.text AS text, '
      + 'cl.shown AS shown, cl.approved AS approved', { p: pid })) before[r.id] = r;
    const oldFacts = this.facts(pid);
    let reach, newVals;
    if ('fact' in change) {
      const start = `${pid}:${change.fact}`;
      if (!EDITABLE.includes(change.fact)) {
        throw new Error(`${repr(change.fact)} is derived or unknown; edit one of [${EDITABLE.map(repr).join(', ')}]`);
      }
      this.query('MATCH (f:Fact {id: $id}) SET f.value = $v', { id: start, v: JSON.stringify(change.value) });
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
      out.push({ claim: h.k, before: was.shown, after: text, was_approved: was.approved, path: this.path(pid, h.k, change) });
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
    const [holder, label] = change.part ? [`${pid}/${change.part}`, 'Part'] : [pid, 'Product'];
    const added = change.with ?? change.add;
    if (added !== undefined && !this.query('MATCH (i:Ingredient {id: $i}) RETURN i.id AS id', { i: added }).length) {
      throw new Error(`unknown ingredient ${repr(added)}: not in the Open Food Facts taxonomy`); // before any delete
    }
    if ('swap' in change || 'remove' in change) {
      const old = change.swap ?? change.remove;
      const gone = this.query(`MATCH (a:${label} {id: $a})-[r:CONTAINS]->(i:Ingredient {id: $i}) DELETE r RETURN count(*) AS n`,
        { a: holder, i: old });
      if (!gone.length || !gone[0].n) throw new Error(`${repr(old)} is not in ${holder}`);
    }
    if ('swap' in change || 'add' in change) this._contains(holder, label, added);
  }

  // The path from the change to the claim, as node ids (Python: why).
  path(pid, claimKey, change) {
    if ('fact' in change) {
      const rows = this.query('MATCH (cl:Claim {id: $c})-[:USES]->(f:Fact) MATCH p=(f)-[:DERIVES_FROM*0..10]->(s:Fact {id: $s}) '
        + 'RETURN [n IN nodes(p) | n.key] AS path ORDER BY length(p) LIMIT 1', { c: `${pid}:${claimKey}`, s: `${pid}:${change.fact}` });
      return rows.length ? [change.fact, ...[...rows[0].path].reverse().slice(1), claimKey] : [claimKey];
    }
    const ing = change.with ?? change.add ?? change.remove;
    const prop = CLAIMS[claimKey][1].includes('allergens') ? 'allergens' : 'vegan';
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
    const rows = this.query('MATCH (v:Viewer {id: $v})-[w:WORRIES]->(k:Concern)-[:ANSWERED_BY]->(cl:Claim {product: $p}) '
      + 'MATCH (k)-[:SERVES_ROLE]->(r:Role) '
      + 'RETURN k.id AS concern, k.question AS question, k.rule AS why, r.id AS role, w.weight AS weight, '
      + 'collect(cl.key) AS claims ORDER BY weight DESC', { v: viewerId, p: pid });
    const shown = this.lines(pid);
    return rows.filter(r => r.claims.some(k => shown[k]))
      .map(r => ({ ...r, lines: Object.fromEntries(r.claims.filter(k => shown[k]).map(k => [k, shown[k]])) }));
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
      'MATCH (a:Fact {product: $p})-[r:DERIVES_FROM]->(b) RETURN a, type(r) AS t, b',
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

// Split `items` into consecutive runs sharing keyOf(item): [[key, [rowOf(item), ...]], ...]
function runs(items, keyOf, rowOf) {
  const out = [];
  for (const it of items) {
    const k = keyOf(it);
    if (!out.length || out[out.length - 1][0] !== k) out.push([k, []]);
    out[out.length - 1][1].push(rowOf(it));
  }
  return out;
}

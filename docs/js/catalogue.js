// Port of whyform/catalogue.py: real Open Food Facts bars in the same graph, through wf.query on the WASM engine.
// Same Cypher and the same tie rule (nearest ancestor; at equal depth the alphabetically smallest value).
import { CLAIMS, render } from './claims.js';

const FOOD = ['allergens', 'vegan', 'vegetarian'];
// lines that read only food facts, plus the product's own gluten-free certificate (real bars never carry one)
export const FOOD_LINES = Object.keys(CLAIMS).filter(k => CLAIMS[k][1].every(u => FOOD.includes(u) || ['certified_gluten_free', 'name'].includes(u)));
const repr = s => `'${s}'`;

// data: docs/data/catalogue.json ({products: [[code, name, [ids], [declared allergens]]]}); parts: ingredient ids that get a shared supplier.
export function loadCatalogue(wf, data, parts = []) {
  const products = data.products;
  wf.query("UNWIND $r AS r CREATE (:Product {id: 'off:' + r.code, name: r.name, catalogue: true})",
    { r: products.map(([code, name]) => ({ code, name })) });
  wf.query('UNWIND $e AS e MATCH (p:Product {id: e.p}), (i:Ingredient {id: e.i}) CREATE (p)-[:CONTAINS]->(i)',
    { e: products.flatMap(([code, , recipe]) => [...new Set(recipe)].map(i => ({ p: 'off:' + code, i }))) });
  for (const i of parts) {
    wf.query("MATCH (i:Ingredient {id: $i}) CREATE (:Part {id: 'supplier/' + $i, name: $i, supplier: true})-[:CONTAINS]->(i)", { i });
    wf.query('MATCH (p:Product {catalogue: true})-[r:CONTAINS]->(:Ingredient {id: $i}) MATCH (s:Part {id: $s}) '
      + 'DELETE r CREATE (p)-[:CONTAINS]->(s) RETURN count(*) AS n', { i, s: 'supplier/' + i });
  }
  return products.length;
}

export function touched(wf, change) {
  const rows = 'part' in change
    ? wf.query('MATCH (s:Part {id: $s})<-[:CONTAINS]-(p:Product {catalogue: true}) RETURN DISTINCT p.id AS pid ORDER BY pid',
      { s: change.part })
    : wf.query('MATCH (x:Ingredient {id: $x})<-[:IS_A*0..8]-(:Ingredient)<-[:CONTAINS*1..2]-(p:Product {catalogue: true}) '
      + 'RETURN DISTINCT p.id AS pid ORDER BY pid', { x: change.node });
  return rows.map(r => r.pid);
}

// {pid: {allergens, vegan, vegetarian}}
export function facts(wf, pids) {
  const rows = wf.query('UNWIND $pids AS pid MATCH (p:Product {id: pid})-[:CONTAINS*1..2]->(i:Ingredient) '
    + 'MATCH path=(i)-[:IS_A*0..8]->(a:Ingredient) '
    + 'RETURN DISTINCT pid, i.id AS i, a.allergens AS al, a.vegan AS ve, a.vegetarian AS vg, length(path) AS d', { pids: [...pids] });
  const best = new Map(pids.map(p => [p, new Map()])), ings = new Map(pids.map(p => [p, new Set()]));
  for (const r of rows) {
    ings.get(r.pid).add(r.i);
    const b = best.get(r.pid);
    for (const [col, key] of [['al', 'allergens'], ['ve', 'vegan'], ['vg', 'vegetarian']]) {
      if (!r[col]) continue;
      const k = `${r.i}\u0000${key}`, old = b.get(k);
      if (!old || r.d < old[0] || (r.d === old[0] && r[col] < old[1])) b.set(k, [r.d, r[col]]);
    }
  }
  const out = {};
  for (const pid of pids) {
    const near = best.get(pid), all = new Set();
    for (const [k, [, v]] of near) if (k.endsWith('\u0000allergens')) v.split(',').forEach(x => all.add(x.trim()));
    const f = { allergens: [...all].sort() };
    for (const key of ['vegan', 'vegetarian']) {
      const vals = new Set([...ings.get(pid)].map(i => near.get(`${i}\u0000${key}`)?.[1] ?? null));
      f[key] = vals.has('no') ? 'no' : (vals.size === 1 && vals.has('yes') ? 'yes' : 'maybe');
    }
    out[pid] = f;
  }
  return out;
}

export function lines(f, name) {
  return Object.fromEntries(FOOD_LINES.map(k => [k, render(k, f, name)]));
}

// Apply one change and return the change that undoes it (see catalogue.apply in Python).
export function apply(wf, change) {
  if ('part' in change) {
    if (!wf.query('MATCH (i:Ingredient {id: $i}) RETURN i.id AS id', { i: change.with }).length) {
      throw new Error(`unknown ingredient ${repr(change.with)}`);
    }
    if (change.with === change.swap) return { ...change };
    if (wf.query('MATCH (:Part {id: $s})-[:CONTAINS]->(i:Ingredient {id: $i}) RETURN i.id AS id', { s: change.part, i: change.with }).length) {
      throw new Error(`${repr(change.with)} is already in ${change.part}`);
    }
    const gone = wf.query('MATCH (:Part {id: $s})-[r:CONTAINS]->(:Ingredient {id: $i}) DELETE r RETURN count(*) AS n',
      { s: change.part, i: change.swap });
    if (!gone.length || !gone[0].n) throw new Error(`${repr(change.swap)} is not in ${change.part}`);
    wf.query('MATCH (s:Part {id: $s}), (i:Ingredient {id: $i}) CREATE (s)-[:CONTAINS]->(i)', { s: change.part, i: change.with });
    return { part: change.part, swap: change.with, with: change.swap };
  }
  const [[key, value]] = Object.entries(change.set);
  if (key !== 'allergens' && key !== 'vegan') throw new Error(`cannot set ${repr(key)}`);
  const old = wf.query(`MATCH (i:Ingredient {id: $i}) RETURN i.${key} AS v`, { i: change.node });
  if (!old.length) throw new Error(`unknown ingredient ${repr(change.node)}`);
  wf.query(`MATCH (i:Ingredient {id: $i}) SET i.${key} = $v`, { i: change.node, v: value });
  if (key === 'allergens') {
    wf.query('MATCH (:Ingredient {id: $i})-[r:CARRIES]->(:Allergen) DELETE r', { i: change.node });
    wf.query('UNWIND $a AS a MATCH (i:Ingredient {id: $i}) MERGE (x:Allergen {id: a}) CREATE (i)-[:CARRIES]->(x)',
      { i: change.node, a: (value || '').split(',').map(a => a.trim()).filter(Boolean) });
  }
  return { node: change.node, set: { [key]: old[0].v } };
}

// The shortest path from the changed node (or the swapped-in ingredient) to the product, as node ids (catalogue.cause).
export function cause(wf, change, pid) {
  const x = change.node || change.with;
  // two MATCHes, as in Python: Relate 1.5 does not name a path over two variable-length segments
  const rows = wf.query('MATCH up=(x:Ingredient {id: $x})<-[:IS_A*0..8]-(i:Ingredient) '
    + 'MATCH down=(i)<-[:CONTAINS*1..2]-(p:Product {id: $pid}) '
    + 'RETURN [n IN nodes(up) | n.id] AS a, [n IN nodes(down) | n.id] AS b, length(up) + length(down) AS d '
    + 'ORDER BY d LIMIT 1', { x, pid });
  return rows.length ? [...rows[0].a, ...rows[0].b.slice(1)] : [];
}

// The IS_A path from an ingredient up to the nearest ancestor that carries allergens, with the same rule as facts():
// a truthy `allergens`, nearest first, then the alphabetically smallest value. {path: [ids], allergens} or null.
export function allergenPath(wf, id) {
  const rows = wf.query('MATCH path=(x:Ingredient {id: $x})-[:IS_A*0..8]->(a:Ingredient) WHERE a.allergens IS NOT NULL '
    + 'RETURN [n IN nodes(path) | n.id] AS path, a.allergens AS al, length(path) AS d', { x: id });
  let best = null;
  for (const r of rows) if (r.al && (!best || r.d < best.d || (r.d === best.d && r.al < best.al))) best = r;
  return best && { path: best.path, allergens: best.al };
}

// One bar's three allergen sets, as eval/run_catalogue.py miss_rate defines them: declared (the bar's own allergens_tags),
// oneHop (tags carried directly by its listed ingredient ids, no IS_A walk) and walk (facts(), the full taxonomy walk).
export function barSets(wf, [code, , recipe, declared]) {
  const rows = wf.query('UNWIND $ids AS id MATCH (i:Ingredient {id: id}) RETURN i.allergens AS al', { ids: [...new Set(recipe)] });
  const oneHop = [...new Set(rows.flatMap(r => r.al ? r.al.split(',').map(a => a.trim()) : []))].sort();
  return { declared: [...declared].sort(), oneHop, walk: facts(wf, ['off:' + code])['off:' + code].allergens };
}

// The first bar by code where the walk finds a declared allergen that one hop misses: [bar, sets] or null.
export function oneHopMiss(wf, products) {
  for (const bar of [...products].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const s = barSets(wf, bar);
    if (s.declared.some(a => s.walk.includes(a) && !s.oneHop.includes(a))) return [bar, s];
  }
  return null;
}

// ---------- try a real bar (Brief) ----------
// One bar from the slice as a product file for the own-product path (engine.readProduct): its published ingredient ids,
// named by its code and never by its catalogue name or brand, with our sample prices. null when the code is not in the slice.
export const REAL_BAR = '0001600431010'; // picked by scripts/pick_real_bar.mjs (results/real-bar/selection.json)
export const realLabel = (code, edited = false) => `Real Open Food Facts bar ${code}. ${edited ? 'Edited here from the published list' : 'Ingredient list as published'}. Sample prices. Not the maker's page.`;
export const NOT_IN_SLICE = 'That code is not in the 1,000-bar slice.';
const SAMPLE_PRICES = { mrp: 30, sale_pct: 10, code_pct: 0, ship_threshold: 35, ship_fee: 6, emi_months: 4, return_days: 30 }; // docs/data/sample-product.json
export const realName = code => `Real bar ${code}`; // until the person names it on Brief; never a brand
// listed: all we hold is the published ingredient list, so its "no ..." lines say they come from that list (claims.js)
export function realProduct(data, code) {
  const bar = data.products.find(p => p[0] === code);
  return bar ? { name: realName(code), market: 'us', recipe: bar[2], in_stock: true, pricing: SAMPLE_PRICES,
    proof: { review_avg: 0, review_count: 0 }, labels: { certified_gluten_free: false }, listed: true } : null;
}

// The Open Food Facts taxonomy gives en:soya no allergen (its children carry soybeans), so the walk up finds none from it.
// True when a recipe lists en:soya and the walk reached no soybeans; the product's label then says so (SOYA_NOTE).
export const soyaGap = (recipe, allergens) => recipe.includes('en:soya') && !allergens.includes('en:soybeans');
export const SOYA_NOTE = 'Soya is listed in the ingredients. The Open Food Facts taxonomy does not tag it as an allergen, so the allergen line leaves it out. Check your pack.';

// The ingredient ids in a recipe as wf.recipe returns it, parts opened.
export const recipeIds = recipe => recipe.flatMap(x => (x.kind === 'part' ? x.children.map(c => c.id) : [x.id]));
// The label for the product on screen, from its recipe and walk as they are now (so after every edit and undo):
// a real bar's line, which says so once its recipe differs from the published list, and the soya caveat for any product.
export function productNote({ code = null, published = [], ids, allergens }) {
  const edited = [...new Set(ids)].sort().join() !== [...new Set(published)].sort().join();
  return [...(code ? [realLabel(code, edited)] : []), ...(soyaGap(ids, allergens) ? [SOYA_NOTE] : [])].join(' ');
}

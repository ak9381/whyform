// Whyform MCP tools for the hosted endpoint: the same names, schemas and replies as whyform/mcp.py, on the browser
// engine (docs/js/engine.js). One handler per session; edits are what-ifs, undone before the reply.
import pack from '../../data/packs/food.claims.json' with { type: 'json' };
import { BASE } from '../../docs/js/pricing.js';

export const PROTOCOL = '2025-06-18';
export const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26']; // initialize-based revisions; echoed when asked for
export const MAX_ROWS = 200, MAX_REPLY = 256 * 1024, CYPHER_MS = 2000, MAX_QUERY = 2048, MAX_HOPS = 8;
// Python: whyform/mcp.py WRITES and TEXT. CALL is refused too: there is no rollback in the browser engine.
const WRITES = /\b(CREATE|INSERT|MERGE|SET|DELETE|REMOVE|DROP|LOAD|CALL|FOREACH)\b/i;
const TEXT = /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`[^`]*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g; // strings, names, comments
const EDITABLE = [...BASE, 'review_avg', 'review_count', 'rival_price', 'in_stock', 'name']; // engine.js EDITABLE (not exported)
const LINES = pack.claims.map(c => c.id).sort(); // Python: mcp.LINES
// Labels the tools never read (design and capture data): dropped so a session loads in about 0.4 s, not 2 s.
const DROP = new Set(['Site', 'Section', 'Pattern', 'Technique', 'Embedding', 'Model', 'Loading', 'Component', 'ImageRole', 'Tell', 'Palette', 'Genre']);

export function slice(graph) {
  const keep = ls => !ls.some(l => DROP.has(l));
  return { nodes: graph.nodes.filter(([ls]) => keep(ls)), rels: graph.rels.filter(([, a, b]) => !DROP.has(a.split('|')[0]) && !DROP.has(b.split('|')[0])) };
}

export function readOnly(query) {
  const bad = WRITES.exec(String(query).replace(TEXT, ' '));
  if (bad) throw new Error(`read-only: ${bad[1].toUpperCase()} is not allowed`);
}

// One wasm instance serves every session in an isolate and its memory never shrinks, so a query that builds a big list
// or walks without a bound would hurt every session there. Refuse those shapes, then cap the rows. Returns the query to run.
export function guard(query) {
  query = String(query);
  if (query.length > MAX_QUERY) throw new Error(`the query is over ${MAX_QUERY} characters`);
  readOnly(query);
  const code = query.replace(TEXT, ' ');
  const no = /\b(range|reduce)\s*\(/i.exec(code);
  if (no) throw new Error(`${no[1]}() is not allowed here`);
  if ((code.match(/\b(UNWIND|IN)\b/gi) || []).length > 1) throw new Error('at most one UNWIND or IN per query');
  const ways = new Set();
  let longs = 0;
  for (const [, into, rel = '', out] of code.matchAll(/(<?)-(?:\s*\[([^\]]*)\]\s*)?-(>?)/g)) {
    ways.add(into + out);
    const m = /\*\s*(\d+)?\s*(\.\.)?\s*(\d+)?/.exec(rel);
    if (!m) continue;
    const top = m[2] ? m[3] : m[1];
    if (top === undefined || Number(top) > MAX_HOPS) throw new Error(`a variable-length path needs an upper bound of ${MAX_HOPS} or less, like *1..${MAX_HOPS}`);
    if (++longs > 2) throw new Error('at most 2 variable-length paths per query');
  }
  if (ways.size > 1 || ways.has('') || ways.has('<>')) throw new Error('keep every relationship one way: all -> or all <-');
  if (scans(code) > 1) throw new Error('two patterns are not joined (a cartesian product): connect them, or match one by id');
  if (/\bUNION\b/i.test(code)) throw new Error('UNION is not allowed here');
  if (/\bLIMIT\s+\d+\s*[-+*/%^]/i.test(code)) throw new Error('LIMIT needs a plain number');
  // every LIMIT is clamped to one over the row cap (rows are built before the cap below can count them)
  query = query.replace(new RegExp(`(${TEXT.source})|\\bLIMIT\\b(\\s*)([^\\s;]*)`, 'gi'), (m, text, sp, n) => {
    if (text) return m;
    if (!/^\d+$/.test(n)) throw new Error('LIMIT needs a plain number');
    return `LIMIT${sp}${Math.min(Number(n), MAX_ROWS + 1)}`;
  });
  const last = code.search(/\bRETURN\b(?![\s\S]*\bRETURN\b)/i);
  return last >= 0 && /\bLIMIT\b/i.test(code.slice(last)) ? query : `${query.replace(/[\s;]+$/, '')}\nLIMIT ${MAX_ROWS + 1}`; // one over, so the cap can say so
}

const topSplit = text => { // split on commas outside brackets
  const parts = [];
  let depth = 0, part = '';
  for (const ch of text) {
    depth += '([{'.includes(ch) - ')]}'.includes(ch);
    if (ch === ',' && !depth) parts.push(part), part = ''; else part += ch;
  }
  return [...parts, part];
};
const CLAUSE = /\b(OPTIONAL\s+MATCH|MATCH|WITH|UNWIND|WHERE|RETURN|ORDER|SKIP|LIMIT)\b([\s\S]*?)(?=\b(?:OPTIONAL\s+MATCH|MATCH|WITH|UNWIND|WHERE|RETURN|ORDER|SKIP|LIMIT)\b|$)/gi;

// How many MATCH patterns scan a whole label: a start node that is labelled, or not in scope, and not matched by id.
// WITH resets the scope to what it projects, so a name reused after WITH is a new scan.
function scans(code) {
  let bound = new Set(), n = 0;
  for (const [, kw, body] of code.matchAll(CLAUSE)) {
    const k = kw.toUpperCase();
    if (k === 'WITH' && !/^\s*\*/.test(body)) {
      bound = new Set(topSplit(body).map(i => (/\bAS\s+(\w+)\s*$/i.exec(i) || /^\s*(\w+)\s*$/.exec(i) || [])[1]).filter(Boolean));
    } else if (k === 'UNWIND') {
      for (const [, v] of body.matchAll(/\bAS\s+(\w+)/gi)) bound.add(v);
    } else if (k.endsWith('MATCH')) {
      for (const p of topSplit(body)) {
        const start = /^\s*(?:\w+\s*=\s*)?\(\s*(\w+)?\s*(:[^{)]*)?(\{[^}]*\})?/.exec(p);
        if (!start) continue;
        if (!(start[1] && bound.has(start[1]) && !start[2]) && !/\bid\s*:/.test(start[3] || '')) n++;
        for (const [, v] of p.matchAll(/\(\s*(\w+)/g)) bound.add(v);
      }
    }
  }
  return n;
}

const obj = (props, required = Object.keys(props)) => ({ type: 'object', properties: props, required, additionalProperties: false });
const STR = { type: 'string' };
const PRODUCT = { type: 'string', description: 'product id, e.g. daybreak-bar' };
const HOSTED = ' Hosted: what-if, not kept.';

export const TOOLS = [
  { name: 'products', description: 'The products in the graph, with their names. Start here.', inputSchema: obj({}) },
  { name: 'grow', description: 'Every line Whyform has written for a product, grouped by surface '
      + '(page, ads, seo, schema, aeo, email). Shows approved wording where a person approved it.', inputSchema: obj({ product: PRODUCT }) },
  { name: 'edit_fact', description: `Change one base fact (${EDITABLE.join(', ')}). Re-derives only the facts that `
      + 'depend on it and returns every line that changed, with the path that explains why.' + HOSTED,
    inputSchema: obj({ product: PRODUCT, fact: { type: 'string', enum: EDITABLE },
      value: { type: ['number', 'string'], description: 'new value: a number, or text for name' } }) },
  { name: 'change_recipe', description: 'Swap, add or remove an ingredient (an Open Food Facts id like en:ghee), at the top '
      + 'of the recipe or inside a part. Re-walks the taxonomy and returns the lines that changed, each with its IS_A path.' + HOSTED,
    inputSchema: obj({ product: PRODUCT, action: { type: 'string', enum: ['swap', 'add', 'remove'] },
      ingredient: { type: 'string', description: 'the ingredient to add or remove, or the one swapped out' },
      with: { type: 'string', description: 'swap only: the ingredient that comes in' },
      part: { type: 'string', description: 'a part name, e.g. "chocolate chips"; omit for the top level' } }, ['product', 'action', 'ingredient']) },
  { name: 'why', description: 'Why a line reads the way it does: the path from the last change in this session that rewrote it, '
      + 'or else the facts it is built from.', inputSchema: obj({ product: PRODUCT, claim: { type: 'string', enum: LINES } }) },
  { name: 'cypher', description: 'Run a read-only Cypher query on the Relate graph (Ingredient IS_A, Product/Part CONTAINS, '
      + `Fact DERIVES_FROM, Claim USES, Viewer WORRIES Concern). Writes are refused. At most ${MAX_ROWS} rows.`,
    inputSchema: obj({ query: STR, params: { type: 'object' } }, ['query']) },
];

// Everything an edit can touch for one product, so a what-if can be put back exactly.
function snapshot(wf, p) {
  return {
    facts: wf.query('MATCH (f:Fact {product: $p}) RETURN f.id AS id, f.value AS v ORDER BY id', { p }),
    claims: wf.query('MATCH (cl:Claim {product: $p}) RETURN cl.id AS id, cl.text AS t, cl.shown AS s, cl.approved AS a ORDER BY id', { p }),
    name: wf.query('MATCH (p:Product {id: $p}) RETURN p.name AS n', { p }),
    recipe: wf.query('MATCH (:Product {id: $p})-[:CONTAINS*0..1]->(h)-[r:CONTAINS]->(i:Ingredient) '
      + 'RETURN labels(h)[0] AS l, h.id AS h, i.id AS i, coalesce(r.at, id(r)) AS at ORDER BY h, at', { p }),
  };
}

function restore(wf, p, s) {
  wf.query('UNWIND $r AS r MATCH (f:Fact {id: r.id}) SET f.value = r.v', { r: s.facts });
  wf.query('UNWIND $r AS r MATCH (cl:Claim {id: r.id}) SET cl.text = r.t, cl.shown = r.s, cl.approved = r.a', { r: s.claims });
  wf.query('MATCH (p:Product {id: $p}) SET p.name = $n', { p, n: s.name[0].n });
  if (JSON.stringify(snapshot(wf, p).recipe) === JSON.stringify(s.recipe)) return;
  // shortcut: rebuilt edges keep their order in an explicit `at`; recipe() and edit() read coalesce(r.at, id(r)), so nothing differs
  wf.query('MATCH (:Product {id: $p})-[:CONTAINS*0..1]->(h)-[r:CONTAINS]->(:Ingredient) DELETE r', { p });
  for (const l of ['Product', 'Part']) {
    wf.query(`UNWIND $r AS r MATCH (h:${l} {id: r.h}), (i:Ingredient {id: r.i}) CREATE (h)-[:CONTAINS {at: r.at}]->(i)`, { r: s.recipe.filter(r => r.l === l) });
  }
}

export class Tools {
  constructor(wf) {
    this.wf = wf;
    this.last = new Map(); // product \0 claim -> line from the last what-if in this session that rewrote it
  }

  _product(pid) {
    if (!this.wf.query('MATCH (p:Product {id: $p}) WHERE p.rival IS NULL RETURN p.id AS id', { p: pid }).length) throw new Error(`no product '${pid}'`);
    return pid;
  }

  _edit(pid, change) {
    this._product(pid);
    const before = snapshot(this.wf, pid);
    try {
      const res = this.wf.edit(pid, change);
      for (const l of res.lines) this.last.set(`${pid}\0${l.claim}`, { ...l, change });
      return res;
    } finally {
      restore(this.wf, pid, before); // the session's graph is never left changed
    }
  }

  products() {
    return this.wf.query('MATCH (p:Product) WHERE p.rival IS NULL RETURN p.id AS id, p.name AS name ORDER BY id');
  }

  grow({ product }) {
    const out = {};
    for (const r of this.wf.query('MATCH (cl:Claim {product: $p}) RETURN cl.surface AS s, cl.key AS k, cl.shown AS shown, '
      + 'cl.approved AS a ORDER BY s, k', { p: this._product(product) })) (out[r.s] ??= {})[r.k] = { line: r.shown, approved: r.a };
    return out;
  }

  edit_fact({ product, fact, value }) {
    return this._edit(product, { fact, value });
  }

  change_recipe({ product, action, ingredient, part, ...kw }) {
    const change = { [action]: ingredient };
    if (action === 'swap') {
      if (!kw.with) throw new Error('swap needs "with"');
      change.with = kw.with;
    }
    if (part) change.part = part;
    try {
      return this._edit(product, change);
    } catch (e) {
      if (action === 'add' || !e.message.includes(' is not in ')) throw e;
      const [holder, label] = part ? [`${product}/${part}`, 'Part'] : [product, 'Product'];
      const have = this.wf.query(`MATCH (:${label} {id: $h})-[r:CONTAINS]->(i:Ingredient) RETURN i.id AS id ORDER BY coalesce(r.at, id(r))`, { h: holder });
      throw new Error(`${e.message}. Its ingredients: ${have.map(r => r.id).join(', ')}`);
    }
  }

  why({ product, claim }) {
    const l = this.last.get(`${product}\0${claim}`);
    if (l) return { claim, path: l.path, change: l.change, before: l.before, after: l.after };
    const uses = this.wf.query('MATCH (cl:Claim {id: $c})-[:USES]->(f:Fact) OPTIONAL MATCH (f)-[:FROM_SOURCE]->(s:Source) '
      + 'RETURN f.key AS fact, f.value AS value, collect(s.id) AS src ORDER BY fact', { c: `${this._product(product)}:${claim}` });
    return { claim, no_change_yet: true,
      uses: uses.map(u => ({ fact: u.fact, value: JSON.parse(u.value), ...(u.src.length ? { from_sources: [...u.src].sort() } : {}) })) };
  }

  cypher({ query, params }) {
    const q = guard(query);
    const t = Date.now();
    const rows = this.wf.query(q, params ?? null);
    // shortcut: wasm runs to the end once started; the budget is checked after, and the object's own CPU limit is the hard stop
    if (Date.now() - t > CYPHER_MS) throw new Error(`the query took over ${CYPHER_MS / 1000} s; add a LIMIT or a narrower MATCH`);
    if (rows.length > MAX_ROWS) throw new Error(`${rows.length} rows; at most ${MAX_ROWS}. Add a LIMIT.`);
    return rows;
  }
}

export function badArgs(schema, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return 'arguments must be an object';
  const props = schema.properties;
  const missing = schema.required.filter(k => !(k in args)), extra = Object.keys(args).filter(k => !(k in props));
  if (missing.length || extra.length) return [missing.length && `missing ${missing.join(', ')}`, extra.length && `unknown ${extra.join(', ')}`].filter(Boolean).join('; ');
  for (const [k, v] of Object.entries(args)) {
    const p = props[k];
    if (p.enum && !p.enum.includes(v)) return `${k} must be one of ${p.enum.join(', ')}, not ${JSON.stringify(v)}`;
    if (p.type === 'string' && typeof v !== 'string') return `${k} must be a string`;
    if (p.type === 'object' && !(v && typeof v === 'object' && !Array.isArray(v))) return `${k} must be an object`;
  }
  return null;
}

// A fixed window per key: at most `max` hits per minute.
export function limiter(max = 30) {
  const hits = new Map();
  return (key, now = Date.now()) => {
    const w = Math.floor(now / 60000), h = hits.get(key);
    if (hits.size > 10000) hits.clear(); // bounded memory
    if (!h || h.w !== w) return hits.set(key, { w, n: 1 }), true;
    return ++h.n <= max;
  };
}

export const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

// One JSON-RPC request in, one response out. `tools()` loads the graph on first use, so initialize and ping stay cheap.
export function handle(msg, tools) {
  const { id, method } = msg, params = msg.params ?? {};
  if (typeof params !== 'object' || Array.isArray(params)) return rpcError(id, -32602, 'params must be an object');
  let result;
  if (method === 'initialize') {
    result = { protocolVersion: PROTOCOLS.includes(params.protocolVersion) ? params.protocolVersion : PROTOCOL,
      capabilities: { tools: {} }, serverInfo: { name: 'whyform', version: '0.1.0' } };
  } else if (method === 'ping') result = {};
  else if (method === 'tools/list') result = { tools: TOOLS };
  else if (method === 'tools/call') {
    const { name } = params, args = params.arguments ?? {};
    const tool = TOOLS.find(t => t.name === name);
    if (!tool) return rpcError(id, -32602, `unknown tool ${JSON.stringify(name)}`);
    const bad = badArgs(tool.inputSchema, args);
    if (bad) return rpcError(id, -32602, `${name}: ${bad}`);
    let text, failed = false;
    try {
      text = JSON.stringify(tools()[name](args));
      if (new TextEncoder().encode(text).length > MAX_REPLY) throw new Error(`the reply is over ${MAX_REPLY / 1024} KB; ask for less`);
    } catch (e) { // a tool failure is a result the agent can read, not a protocol error
      text = `Error: ${e.message}`;
      failed = true;
    }
    result = { content: [{ type: 'text', text }], isError: failed };
  } else return rpcError(id, -32601, `method not found: ${method}`);
  return { jsonrpc: '2.0', id, result };
}

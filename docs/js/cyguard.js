// The read-only guards of the hosted MCP worker (worker/src/mcp.js), copied for the in-tab Cypher console.
// A copy, not an import: the page must not load Worker code. tests/js/cyguard.test.mjs holds the two files to the same answers.
export const MAX_ROWS = 200, CYPHER_MS = 2000, MAX_QUERY = 2048, MAX_HOPS = 8;
const WRITES = /\b(CREATE|INSERT|MERGE|SET|DELETE|REMOVE|DROP|LOAD|CALL|FOREACH)\b/i;
const TEXT = /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`[^`]*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g; // strings, names, comments

export function readOnly(query) {
  const bad = WRITES.exec(String(query).replace(TEXT, ' '));
  if (bad) throw new Error(`read-only: ${bad[1].toUpperCase()} is not allowed`);
}

// The worker refuses shapes that build a big list or walk without a bound, then caps the rows. The tab keeps the same
// rules for anything typed (the engine's own presets are run as they are, see hood.js). Returns the query to run.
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

// After the run, as the worker's cypher tool: the time budget, then the row cap. Returns the rows.
export function settle(rows, ms) {
  // shortcut: wasm runs to the end once started, so the budget is checked after; a tab has no CPU limit behind it
  if (ms > CYPHER_MS) throw new Error(`the query took over ${CYPHER_MS / 1000} s; add a LIMIT or a narrower MATCH`);
  if (rows.length > MAX_ROWS) throw new Error(`${rows.length} rows; at most ${MAX_ROWS}. Add a LIMIT.`);
  return rows;
}

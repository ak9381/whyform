// Statements and pure readers for the domain agent's reference picks: which sections a run picked, and what one section is
// made of. Every statement goes through wf.graphOf / wf.query, so each one reaches the log. No DOM.
import { elements } from './wireframe.js';

export const REF_COLORS = { Run: '#be123c', Section: '#87489c', Component: '#1d5fd0', ImageRole: '#64748b', Pattern: '#0f766e', Technique: '#b45309' };
export const PICKS = 'MATCH r=(:Run)-[:PICKED]->(:Section) RETURN r';
export const PICK_ELEMENTS = 'MATCH (:Run)-[:PICKED]->(s:Section) MATCH r=(s)-[:HAS_ELEMENT]->(:Component) RETURN r';
export const PICK_IMAGES = 'MATCH (:Run)-[:PICKED]->(s:Section) MATCH r=(s)-[:SHOWS]->(:ImageRole) RETURN r';
export const PICK_PATTERNS = 'MATCH (:Run)-[:PICKED]->(s:Section) MATCH r=(s)-[:IS]->(:Pattern) RETURN r';
export const BROKEN_DOWN = 'MATCH (s:Section) WHERE s.bbox IS NOT NULL RETURN count(s) AS n';
export const FIELD = 'MATCH (s:Section) WHERE s.bbox IS NOT NULL RETURN s'; // every broken-down section, for the faint field
export const OPEN = [ // $s = section id; one result graph each, in this order
  'MATCH r=(:Section {id: $s})-[:HAS_ELEMENT]->(:Component) RETURN r',
  'MATCH r=(:Section {id: $s})-[:SHOWS]->(:ImageRole) RETURN r',
  'MATCH r=(:Section {id: $s})-[:IS]->(:Pattern) RETURN r',
  'MATCH r=(:Section {id: $s})-[:STYLED_WITH]->(:Technique) RETURN r',
  'MATCH (:Section {id: $s})-[:IS]->(p:Pattern) MATCH r=(p)-[:USES_COMPONENT]->(:Component) RETURN r',
];

// ids at the far end of every `type` relationship that leaves node `from`, in result order, with the relationship
const ends = (graphs, from, type) => graphs.flatMap(g => {
  const at = new Map(g.nodes.map(n => [n.id, n]));
  return g.rels.filter(r => r.type === type && r.start_node === from && at.has(r.end_node)).map(r => ({ id: at.get(r.end_node).properties.id, p: r.properties || {} }));
});

// wireframe.js input for one Section node, from result graphs holding its HAS_ELEMENT and SHOWS relationships
export function sectionOf(node, graphs) {
  const { id, bbox, layout } = node.properties;
  return {
    id, bbox, layout,
    components: ends(graphs, node.id, 'HAS_ELEMENT').map(e => ({ type: e.id, count: e.p.count ?? 1, ...(e.p.variant ? { variant: e.p.variant } : {}) })),
    images: ends(graphs, node.id, 'SHOWS').map(e => ({ role: e.id, count: e.p.count ?? 1 })),
  };
}

// Runs, in this order: PICKS, PICK_ELEMENTS, PICK_IMAGES, PICK_PATTERNS, then BROKEN_DOWN (a count, no graph).
// -> { run, picks: [{ id, key, relKey, why, pos, pattern, section }] sorted by pos, n, graphs: [4 result graphs] }
export function readPicks(wf) {
  const graphs = [PICKS, PICK_ELEMENTS, PICK_IMAGES, PICK_PATTERNS].map(q => wf.graphOf(q));
  const n = Number(wf.query(BROKEN_DOWN)[0]?.n ?? 0), at = new Map(graphs[0].nodes.map(x => [x.id, x]));
  const picked = graphs[0].rels.filter(r => r.type === 'PICKED' && at.has(r.start_node) && at.has(r.end_node));
  const picks = picked.map(r => {
    const node = at.get(r.end_node);
    return { id: node.properties.id, key: `n${node.id}`, relKey: `r${r.id}`, why: r.properties?.why ?? '', pos: r.properties?.pos ?? 0,
      pattern: ends([graphs[3]], node.id, 'IS')[0]?.id ?? null, section: sectionOf(node, graphs) };
  }).sort((a, b) => a.pos - b.pos);
  return { run: picked.length ? at.get(picked[0].start_node) : null, picks, n, graphs };
}

// Runs OPEN[0..4]. -> { section, parts: [5 result graphs], pattern, techniques, uses, elements }
export function readSection(wf, id) {
  const parts = OPEN.map(q => wf.graphOf(q, { s: id }));
  // shortcut: the node comes from its own relationships, so a section with none reads as unknown; add a plain MATCH if one ever exists
  const node = parts.flatMap(g => g.nodes).find(x => x.labels.includes('Section') && x.properties.id === id);
  if (!node) return { section: null, parts, pattern: null, techniques: [], uses: [], elements: [] };
  const section = sectionOf(node, parts);
  return { section, parts, pattern: ends([parts[2]], node.id, 'IS')[0]?.id ?? null, techniques: ends([parts[3]], node.id, 'STYLED_WITH').map(e => e.id),
    uses: [...new Set(parts[4].nodes.filter(x => x.labels.includes('Component')).map(x => x.properties.id))], elements: elements(section) };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const real = run => { const p = run?.properties ?? run; return p && p.proposed_by === 'claude' && !p.scripted && !p.fixture ? p : null; };
// 'Picked by the domain agent, 10 Dec 2026' (UTC date of started_at); '' for a scripted run, a fixture, or anything not proposed by the domain agent
export function pickedChip(run) {
  const p = real(run), d = p && new Date(p.started_at);
  if (!p) return '';
  return 'Picked by the domain agent' + (Number.isNaN(d.getTime()) ? '' : `, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`);
}
// 'food-refs-001 · sonnet-5-5' for the chip's title attribute (the model id without its maker's prefix), '' when pickedChip is ''
export function pickedTitle(run) {
  const p = real(run);
  return p ? [p.id, p.planned_model?.replace(/^claude-/, '')].filter(Boolean).join(' · ') : '';
}

export const want = { section: null }; // Build sets it before it goes to #hood; the Relate screen reads and clears it

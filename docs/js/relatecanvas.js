// The Relate screen's Graph lens: the whole graph of this tab, read from Relate, on one canvas. Dots by label, lines by
// relationship type, the sections the domain agent picked as pictures (a screenshot of the reference, or our own render of its pattern). Drawn by force-graph (MIT, docs/vendor/force-graph), a global set by show.html.
// The statements and the pure helpers come first and import in Node; only mountCanvas touches the page.
import { COLORS, OTHER } from './resultgraph.js';
import { REF_COLORS } from './refgraph.js';
import { wireframeNode } from './wireframe.js';

export const ALL_NODES = 'MATCH (n) RETURN id(n) AS i, labels(n)[0] AS l, n.id AS id, n.name AS name';
export const ALL_RELS = 'MATCH (a)-[r]->(b) RETURN id(a) AS a, id(b) AS b, type(r) AS t';
export const ONE = 'MATCH (n) WHERE id(n) = $i RETURN n'; // the card of a picked node
export const EMB_OF = 'MATCH (e:Embedding)-[:EMBEDS]->(s) WHERE id(s) = $i RETURN e.x AS x, e.y AS y, e.model AS model'; // a section's point
export const EMB_ALL = 'MATCH (e:Embedding) WHERE e.model = $m RETURN e.x AS x, e.y AS y'; // every point of that model, for the small map
// one colour per label, the same as the Recipe lens where it has one
export const LABEL_COLORS = { ...COLORS, ...REF_COLORS, Ingredient: '#f59e0b', Embedding: '#38bdf8', Site: '#16a34a', Loading: '#db2777', Tell: '#ea580c', Recall: '#475569' };
export const colorOf = label => LABEL_COLORS[label] ?? OTHER;
export const CHIPS = 9, PIC = REF_COLORS.Section;
// one colour per relationship type; a type without one is grey
export const REL_COLORS = { IS_A: '#d97706', HAS_ELEMENT: '#2563eb', STYLED_WITH: '#c026d3', OF_MODEL: '#64748b', HAS: '#16a34a', IS: '#0f766e', EMBEDS: '#0ea5e9', LISTS: '#dc2626', SHOWS: '#7c3aed', PICKED: '#be123c' };
export const relColor = type => REL_COLORS[type] ?? OTHER;
export const REL_CHIPS = 7, LABEL_ZOOM = 3, LABEL_MAX = 120; // lines carry their type past this zoom, or around one node; never more than this many
const tints = new Map();
export const tint = (hex, a) => { const k = hex + a; return tints.get(k) ?? tints.set(k, `rgba(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(',')},${a})`).get(k); };
// '2026-12-10' -> '10 Dec 2026'
export const dayText = iso => new Date(`${iso}T00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
// The pictures' chip and a picture's card line. shots: Map(section id -> { url, captured, shot, ours }) from the screenshot manifest.
export const shotChip = (shots, ours) => { const s = [...shots.values()].find(x => (ours ? x.ours : x.shot)); return !s ? 'Structure only' : ours ? 'Our own render, fictional brand' : `Screenshots captured ${dayText(s.captured)}`; };
export const shotLine = (shot, ours) => (ours ? (shot?.ours ? 'Our own render of this pattern · fictional brand' : '') : shot?.shot ? `Captured ${dayText(shot.captured)} · ${new URL(shot.url).host}` : '');

const num = v => Number(v).toLocaleString('en-US');
export const nice = v => String(v).replace(/^[a-z]{2}:/, '').replace(/^prov-/, '').replace(/-/g, ' ');
export const chipText = (shown, total, label) => `${num(shown)} / ${num(total)} ${label}`;

// Two statements. -> { nodes: [{ id, label, name, val }], links: [{ source, target, type }], labels: [[label, total]], rels: [[type, total]] } largest first
export function readWhole(wf) {
  const rows = wf.query(ALL_NODES), rels = wf.query(ALL_RELS), deg = new Map(), count = new Map(), types = new Map();
  const sorted = m => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  for (const r of rels) { types.set(r.t, (types.get(r.t) ?? 0) + 1); for (const k of [r.a, r.b]) deg.set(k, (deg.get(k) ?? 0) + 1); }
  for (const r of rows) count.set(r.l, (count.get(r.l) ?? 0) + 1);
  return {
    nodes: rows.map(r => ({ id: r.i, label: r.l, name: nice(r.name ?? r.id ?? r.l), val: 1 + Math.min(deg.get(r.i) ?? 0, 120) / 4 })), // val: the dot's area, by degree
    links: rels.map(r => ({ source: r.a, target: r.b, type: r.t })),
    labels: sorted(count), rels: sorted(types),
  };
}

// The legend: the largest labels get a chip each, the small ones share one. -> [{ label, total, labels: [..] }]
export function legend(labels, max = CHIPS) {
  const own = labels.slice(0, max).map(([label, total]) => ({ label, total, labels: [label] })), rest = labels.slice(max);
  return rest.length ? [...own, { label: 'Other', total: rest.reduce((s, [, n]) => s + n, 0), labels: rest.map(([l]) => l) }] : own;
}

// Search: nodes whose name or label holds the text, any case. Under two letters finds nothing.
export function find(nodes, text) {
  const q = String(text ?? '').trim().toLowerCase();
  return q.length < 2 ? [] : nodes.filter(n => n.name.toLowerCase().includes(q) || n.label.toLowerCase().includes(q));
}

// A node's card: up to `max` plain values, words before numbers, no id (the title has it), no lists.
export const cardProps = (properties = {}, max = 4) => Object.entries(properties)
  .filter(([k, v]) => !['id', 'name'].includes(k) && ['string', 'number', 'boolean'].includes(typeof v))
  .sort((a, b) => (typeof a[1] !== 'string') - (typeof b[1] !== 'string')).slice(0, max)
  .map(([k, v]) => [k, typeof v === 'number' ? String(Math.round(v * 100) / 100) : nice(v).slice(0, 40)]);

// What a picked section opens into, from readSection's answer: its pattern, components and image roles.
export const partsOf = detail => [
  ...(detail.pattern ? [{ label: 'Pattern', name: nice(detail.pattern), count: 1 }] : []),
  ...detail.elements.map(e => ({ label: e.kind === 'component' ? 'Component' : 'ImageRole', name: nice(e.type), count: e.count })),
];

// box: #relCanvas. openPick(pick) asks Relate for one section and returns readSection's answer.
// -> { load(data, picks), shots(map), show(), hide(), light(keys), clear(), pick(id) }
// anon: no reference site is named. Each goes by a number, and so do its sections and their points.
export const anonNames = nodes => {
  const alias = new Map(nodes.filter(n => n.label === 'Site').map((n, i) => [n.name, `site ${i + 1}`]));
  for (const n of nodes) if (['Site', 'Section', 'Embedding'].includes(n.label)) n.name = n.name.replace(/[^/:]+(?=:\d+$|$)/, s => alias.get(s) ?? s);
};
export function mountCanvas(box, { wf, openPick, ours = false, anon = false }) {
  const $ = s => box.querySelector(s), el = $('#rcGraph'), keyEl = $('#rcKey'), findEl = $('#rcFind'), hits = $('#rcHits'), cardEl = $('#rcCard'), relEl = $('#rcRels'), shotEl = $('#rcShot'), modeEl = $('#rcShots');
  const ink = '#1f1c19', sans = getComputedStyle(box).fontFamily, fg = new globalThis.ForceGraph(el);
  let data = { nodes: [], links: [], labels: [], rels: [] }, by = new Map(), adj = new Map(), inc = new Map(), pics = new Map(), shots = new Map();
  const hidden = new Set(), hiddenRel = new Set();
  let hov = null, sel = null, near = null, found = null, lit = null, open = null, moved = false, ticks = 0;
  const focus = () => lit ?? found ?? near; // the ids that stay bright; null: everything
  const dim = n => { const f = focus(); return !!f && !f.has(n.id); };
  const end = e => (typeof e === 'object' ? e : by.get(e)); // a link's end is an id until the layout starts
  const seen = n => !hidden.has(n.label);
  const shown = l => !hiddenRel.has(l.type) && seen(end(l.source)) && seen(end(l.target));
  const redraw = () => fg.nodeColor(fg.nodeColor()); // setting a painter again is how force-graph is told to repaint

  // A picked section: its screenshot (or our render), the wireframe until that loads or when there is none; the same size
  // on screen at any zoom, five times that when open, all of it inside the box.
  const picW = (n, scale) => Math.max(12, 46 / scale) * (open?.node === n ? 5 : 1);
  const paint = (n, ctx, scale) => {
    const p = pics.get(n.id), real = ours ? p.ours : p.ref, img = real?.complete && real.naturalWidth ? real : p.img, w = picW(n, scale), h = w * 0.75, x = n.x - w / 2, y = n.y - h / 2;
    ctx.save();
    ctx.globalAlpha = dim(n) ? 0.25 : 1;
    ctx.fillStyle = '#fff'; ctx.fillRect(x, y, w, h);
    ctx.imageSmoothingQuality = 'high';
    if (img === p.img) { if (img.complete && img.naturalWidth) ctx.drawImage(img, x, y, w, h); } else {
      const iw = img.naturalWidth, ih = img.naturalHeight, sw = open?.node === n ? iw : Math.min(iw, ih * 2.4), fit = Math.min(w / sw, h / ih); // small, a wide strip shows its middle
      ctx.drawImage(img, (iw - sw) / 2, 0, sw, ih, n.x - sw * fit / 2, n.y - ih * fit / 2, sw * fit, ih * fit);
    }
    ctx.strokeStyle = PIC; ctx.lineWidth = (n === sel ? 4 : 2) / scale; ctx.strokeRect(x, y, w, h);
    ctx.restore();
  };
  // The open section's parts, as a ring of dots around its picture, over a white disc so the names read.
  // A few bright nodes (a search, a pick's neighbours) carry their names; a crowd stays dots.
  const names = (ctx, scale) => {
    const f = found ?? near;
    if (!f || f.size > 40) return;
    ctx.save();
    ctx.font = `500 ${12 / scale}px ${sans}`; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.lineWidth = 3 / scale; ctx.strokeStyle = '#fff'; ctx.fillStyle = ink;
    for (const id of f) {
      const n = by.get(id);
      if (!n || !seen(n) || pics.has(id)) continue;
      const x = n.x + Math.sqrt(n.val) * 3.5 + 3 / scale;
      ctx.strokeText(n.name, x, n.y); ctx.fillText(n.name, x, n.y);
    }
    ctx.restore();
  };
  // Relationship types, written along their lines: around the node under the pointer or the picked one, and for every
  // line in view once zoomed in. The whole view stays bare.
  const edgeNames = (ctx, scale) => {
    const hub = hov ?? sel;
    let list = hub ? inc.get(hub.id) ?? [] : null;
    if (!list && scale >= LABEL_ZOOM) {
      const a = fg.screen2GraphCoords(0, 0), b = fg.screen2GraphCoords(el.clientWidth, el.clientHeight);
      list = data.links.filter(l => { const mx = (l.source.x + l.target.x) / 2, my = (l.source.y + l.target.y) / 2; return mx > a.x && mx < b.x && my > a.y && my < b.y; });
    }
    if (!list) return;
    ctx.save();
    ctx.font = `500 ${10 / scale}px ${sans}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.lineWidth = 3 / scale; ctx.strokeStyle = '#fff';
    const taken = new Set(); // one word per patch of screen, so words never pile up
    for (const l of list) {
      const s = l.source === hub ? l.source : l.target === hub ? l.target : null, t = s === l.source ? l.target : s ? l.source : null;
      const far = s ? 0.35 : 0.5, from = s ?? l.source, to = t ?? l.target, x = from.x + (to.x - from.x) * far, y = from.y + (to.y - from.y) * far; // around a node, the word sits near it
      const spot = `${Math.round(x * scale / 84)},${Math.round(y * scale / 16)}`;
      if (!shown(l) || Math.hypot(to.x - from.x, to.y - from.y) * scale < l.type.length * 14 || taken.has(spot)) continue; // a short line stays bare
      if (taken.add(spot).size > LABEL_MAX) break;
      let turn = Math.atan2(l.target.y - l.source.y, l.target.x - l.source.x);
      if (Math.abs(turn) > Math.PI / 2) turn += Math.PI; // never upside down
      ctx.save(); ctx.translate(x, y); ctx.rotate(turn);
      ctx.fillStyle = relColor(l.type); ctx.strokeText(l.type, 0, 0); ctx.fillText(l.type, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  };
  const ring = (ctx, scale) => {
    edgeNames(ctx, scale);
    if (!open) return names(ctx, scale);
    const { node: n, items } = open, w = picW(n, scale), R = w * 0.92, at = i => { const a = -Math.PI / 2 + (i + 0.5) / items.length * 2 * Math.PI; return [n.x + Math.cos(a) * R, n.y + Math.sin(a) * R * 0.8, Math.cos(a)]; };
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,.93)'; ctx.beginPath(); ctx.ellipse(n.x, n.y, R * 1.75, R * 1.05, 0, 0, 2 * Math.PI); ctx.fill();
    ctx.strokeStyle = '#b9b4c4'; ctx.lineWidth = 1.2 / scale; ctx.beginPath();
    items.forEach((_, i) => { const [x, y] = at(i); ctx.moveTo(n.x, n.y); ctx.lineTo(x, y); });
    ctx.stroke();
    paint(n, ctx, scale);
    ctx.font = `500 ${w * 0.06}px ${sans}`; ctx.textBaseline = 'middle';
    items.forEach((it, i) => {
      const [x, y, side] = at(i), r = w * 0.032;
      ctx.fillStyle = colorOf(it.label); ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = ink; ctx.textAlign = side < 0 ? 'right' : 'left';
      ctx.fillText(it.name + (it.count > 1 ? ` ×${it.count}` : ''), x + (side < 0 ? -1 : 1) * r * 1.6, y);
    });
    ctx.restore();
  };

  const row = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };
  // A section's embedding, asked of Relate: its point among every point of the same model, on a small map.
  const embedding = (n, got) => {
    if (!['Section', 'Embedding'].includes(n.label)) return [];
    const read = wf.act('embedding', () => {
      const me = n.label === 'Embedding' ? got?.properties : wf.query(EMB_OF, { i: n.id })[0];
      return me?.model ? { me, all: wf.query(EMB_ALL, { m: me.model }) } : null;
    });
    if (!read) return [];
    const { me, all } = read, c = document.createElement('canvas'), W = 232, H = 88, pad = 8, ctx = c.getContext('2d'), k = globalThis.devicePixelRatio || 1;
    const xs = all.map(p => p.x), ys = all.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const at = p => [pad + (p.x - x0) / (x1 - x0 || 1) * (W - 2 * pad), H - pad - (p.y - y0) / (y1 - y0 || 1) * (H - 2 * pad)];
    c.width = W * k; c.height = H * k; c.className = 'rc-map'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Embedding map: this section among ${num(all.length)} points`);
    ctx.scale(k, k); ctx.fillStyle = tint(LABEL_COLORS.Embedding, 0.4);
    for (const p of all) { const [x, y] = at(p); ctx.beginPath(); ctx.arc(x, y, 1.2, 0, 2 * Math.PI); ctx.fill(); }
    const [x, y] = at(me);
    ctx.fillStyle = PIC; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 5, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    return [c, row('p', `Embedding · ${nice(me.model)} · 1 of ${num(all.length)} points`, 'rc-cap')];
  };
  // The card: label, name, a few values Relate returns for this one node, for a pick the reason it was picked and where its picture comes from.
  const card = n => {
    cardEl.hidden = !n;
    if (!n) return;
    const got = wf.act('node', () => wf.graphOf(ONE, { i: n.id })).nodes[0], pic = pics.get(n.id), head = row('p', n.label, 'rc-l'), dl = document.createElement('dl');
    head.style.setProperty('--c', colorOf(n.label));
    for (const [k, v] of cardProps(got?.properties)) dl.append(row('dt', k), row('dd', v));
    const from = pic ? shotLine(shots.get(pic.pick.id), ours) : '';
    cardEl.replaceChildren(head, row('strong', n.name), dl, ...embedding(n, got), ...(pic?.pick.why ? [row('p', pic.pick.why, 'rc-why')] : []), ...(from ? [row('p', from, 'rc-cap')] : []));
  };
  // Pick a node: it and its neighbours stay, the rest steps back. A picture also opens into its parts; again closes it.
  const select = n => {
    if (n && n === sel) n = null;
    sel = n; open = null;
    near = n ? new Set([n.id, ...(adj.get(n.id) ?? [])]) : null;
    card(n);
    const pic = n && pics.get(n.id);
    if (pic) {
      const detail = openPick(pic.pick);
      if (detail.section) open = { node: n, items: partsOf(detail) };
      moved = true; fg.centerAt(n.x / 2, n.y / 2, 500); // half way: the open picture and the graph it belongs to, both in view
    }
    redraw();
  };

  const chips = () => keyEl.replaceChildren(...legend(data.labels).map(g => {
    const li = document.createElement('li'), b = row('button', ''), off = g.labels.every(l => hidden.has(l));
    b.type = 'button'; b.setAttribute('aria-pressed', !off); b.style.setProperty('--c', g.labels.length > 1 ? OTHER : colorOf(g.label));
    b.textContent = chipText(off ? 0 : g.total, g.total, g.label);
    b.addEventListener('click', () => { for (const l of g.labels) off ? hidden.delete(l) : hidden.add(l); chips(); redraw(); });
    li.append(b);
    return li;
  }));

  const relChips = () => relEl.replaceChildren(...legend(data.rels, REL_CHIPS).map(g => {
    const li = document.createElement('li'), b = row('button', g.label), off = g.labels.every(t => hiddenRel.has(t));
    b.type = 'button'; b.setAttribute('aria-pressed', !off); b.title = `${num(g.total)} relationships`; b.style.setProperty('--c', g.labels.length > 1 ? OTHER : relColor(g.label));
    b.addEventListener('click', () => { for (const t of g.labels) off ? hiddenRel.delete(t) : hiddenRel.add(t); relChips(); fg.linkVisibility(fg.linkVisibility()); });
    li.append(b);
    return li;
  }));
  // Reference or Ours: which picture each picked section wears. The chip says what the pictures are.
  const [refBtn, oursBtn] = modeEl.querySelectorAll('button');
  const load1 = src => (src ? Object.assign(new Image(), { onload: redraw, src }) : null);
  const dress = () => {
    for (const p of pics.values()) { const s = shots.get(p.pick.id); p.ref = load1(s?.shot); p.ours = load1(s?.ours); }
    refBtn.setAttribute('aria-pressed', !ours); oursBtn.setAttribute('aria-pressed', ours);
    modeEl.hidden = ![...shots.values()].some(s => s.shot); // no screenshot to switch to: no switch
    shotEl.textContent = shotChip(shots, ours);
  };
  const setMode = to => { if (to === ours) return; ours = to; dress(); if (sel && pics.has(sel.id)) card(sel); redraw(); };
  refBtn.addEventListener('click', () => setMode(false)); oursBtn.addEventListener('click', () => setMode(true));

  fg.backgroundColor('#ffffff').nodeRelSize(3.5).nodeLabel(n => (pics.has(n.id) ? '' : n.name)).enableNodeDrag(false).minZoom(0.03).maxZoom(8)
    .nodeColor(n => (dim(n) ? '#e9e7ee' : colorOf(n.label))).nodeVisibility(seen)
    .linkVisibility(shown)
    .linkColor(l => { const f = focus(), a = end(l.source).id, b = end(l.target).id, c = relColor(l.type); return !f ? tint(c, pics.has(a) || pics.has(b) ? 0.45 : 0.2) : f.has(a) && f.has(b) ? tint(c, 0.9) : 'rgba(70,70,95,.04)'; })
    .linkWidth(1)
    .nodeCanvasObjectMode(n => (pics.has(n.id) ? 'replace' : undefined)).nodeCanvasObject(paint)
    .nodePointerAreaPaint((n, color, ctx, scale) => { const w = picW(n, scale); ctx.fillStyle = color; ctx.fillRect(n.x - w / 2, n.y - w * 0.375, w, w * 0.75); })
    .onRenderFramePost(ring)
    .onNodeClick(select).onBackgroundClick(() => select(null))
    .onNodeHover(n => { el.style.cursor = n ? 'pointer' : ''; hov = n; redraw(); })
    // the layout runs in animation frames, the camera following it, then stops; after that nothing repaints until something changes
    .cooldownTime(120000).d3AlphaDecay(0.045).d3VelocityDecay(0.3) // it stops by its own cooling, about 150 steps, not by the clock: a tab in the background must not freeze a half-made layout
    .onEngineTick(() => { if (!moved && (ticks++ === 0 || ticks % 30 === 0)) fg.zoomToFit(ticks === 1 ? 0 : 400, 58, seen); })
    .onEngineStop(() => { if (!moved) fg.zoomToFit(500, 58, seen); });
  // Our own force: every dot leans to the middle, so loose nodes stay in one disc; the pictures are held on a ring
  // around that disc, each tied to its neighbours by its own relationships, so none covers the graph or another picture.
  fg.d3Force('charge').strength(-9);
  let ringR = 0;
  fg.d3Force('frame', alpha => {
    const dots = data.nodes.length - pics.size;
    if (!ringR || ticks % 10 === 0) ringR = data.nodes.reduce((s, n) => s + (pics.has(n.id) ? 0 : Math.hypot(n.x, n.y)), 0) / (dots || 1) * 2.3;
    let i = 0;
    for (const n of data.nodes) {
      if (!pics.has(n.id)) { n.vx -= n.x * 0.07 * alpha; n.vy -= n.y * 0.07 * alpha; continue; }
      const a = (i++ + 0.5) / pics.size * 2 * Math.PI - Math.PI / 2;
      n.fx = Math.cos(a) * ringR * 1.12; n.fy = Math.sin(a) * ringR * 0.8;
    }
  });
  for (const type of ['pointerdown', 'wheel']) el.addEventListener(type, () => { moved = true; }, { passive: true });

  let wait = 0;
  findEl.addEventListener('input', () => {
    clearTimeout(wait);
    wait = setTimeout(() => {
      const hit = find(data.nodes, findEl.value);
      found = hit.length ? new Set(hit.map(n => n.id)) : null;
      hits.textContent = findEl.value.trim().length > 1 ? num(hit.length) : '';
      if (found) { moved = true; fg.zoomToFit(600, 90, n => found.has(n.id)); }
      redraw();
    }, 160);
  });
  const [zin, zout, fit] = box.querySelectorAll('#rcZoom button');
  zin.addEventListener('click', () => { moved = true; fg.zoom(fg.zoom() * 1.6, 250); });
  zout.addEventListener('click', () => { moved = true; fg.zoom(fg.zoom() / 1.6, 250); });
  fit.addEventListener('click', () => fg.zoomToFit(400, 58, seen));
  const size = () => { if (!el.clientWidth) return; fg.width(el.clientWidth).height(el.clientHeight); if (!moved && ticks) fg.zoomToFit(0, 58, seen); }; // a new window size fits again, unless the viewer has moved the camera

  return {
    // New data keeps the places of the nodes it shares with the old, so a re-read after a write only settles.
    load(d, picks) {
      if (anon) anonNames(d.nodes);
      pics = new Map(picks.map(p => [Number(p.key.slice(1)), { pick: p, img: Object.assign(new Image(), { onload: redraw, src: wireframeNode(p.section, 240).url }) }]));
      for (const n of d.nodes) { const o = by.get(n.id); if (o) { n.x = o.x; n.y = o.y; } }
      d.nodes.sort((a, b) => pics.has(a.id) - pics.has(b.id)); // pictures are painted last, over the dots
      data = d; by = new Map(d.nodes.map(n => [n.id, n])); adj = new Map(); inc = new Map();
      for (const l of d.links) for (const [a, b] of [[l.source, l.target], [l.target, l.source]]) { (adj.get(a) ?? adj.set(a, new Set()).get(a)).add(b); (inc.get(a) ?? inc.set(a, []).get(a)).push(l); }
      hov = sel = near = found = lit = open = null; ticks = 0; card(null); findEl.value = ''; hits.textContent = '';
      chips(); relChips(); dress(); size();
      fg.graphData({ nodes: d.nodes, links: d.links });
    },
    shots(map) { shots = map; dress(); redraw(); }, // the screenshot manifest, when it arrives
    show() { size(); fg.resumeAnimation(); },
    hide() { fg.pauseAnimation(); },
    size,
    // A log line's result keys ('n12', 'r7'): the nodes among them stay bright. -> how many this canvas has
    light(keys) {
      const ids = keys ? [...keys].filter(k => k[0] === 'n').map(k => Number(k.slice(1))).filter(i => by.has(i)) : [];
      lit = ids.length ? new Set(ids) : null;
      redraw();
      return ids.length;
    },
    clear() { if (sel) select(null); },
    pick(id) { const n = [...pics].find(([, p]) => p.pick.id === id); if (n && by.get(n[0]) !== sel) select(by.get(n[0])); },
  };
}

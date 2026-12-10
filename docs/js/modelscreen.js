// The Model screen: the small linear model, run by hand, and Relate grounding what it says.
// Encode: 25 switches go in, 2 numbers come out, the point moves. Decode: drag the point, 25 guesses come back. All of it is
// computed in this tab from the loaded weights. For every point Relate answers one statement: the real sections nearest it, and their parts.
import { onShow, P, OURS, SHOTS } from './show.js';
import { loadModel, decode, encode, modelView, modelPhrase } from './model.js';
import { DesignMap } from './map.js';
import { fmtMs } from './hood.js';
import { nice, plainName, patternName } from './labels.js';
import { wireframeNode } from './wireframe.js';

export const SECTION_BITS = 'MATCH (:Section {id: $s})-[:STYLED_WITH]->(t:Technique) RETURN t.id AS t ORDER BY t';
// One statement per point: the nearest Embedding nodes, the Section each one EMBEDS, and what that section is made of.
export const NEAR = 'MATCH (e:Embedding {model: $model})\nWITH e, point.distance(e.loc, point({x: $x, y: $y})) AS d ORDER BY d LIMIT $n\n'
  + 'MATCH (e)-[:EMBEDS]->(s:Section)\nRETURN s.id AS id, d, [(s)-[h:HAS_ELEMENT]->(c:Component) | {type: c.id, count: h.count, variant: h.variant}] AS parts,\n'
  + '[(s)-[w:SHOWS]->(i:ImageRole) | {role: i.id, count: w.count}] AS images, s.bbox AS bbox, s.layout AS layout ORDER BY d';

// What the model guesses at a point, beside what the switches say. model: one market's entry of latent.json.
const stateAt = (model, xy, on) => {
  const p = decode(model, ...xy);
  return { xy, guesses: model.techniques.map(id => ({ id, name: plainName(id), p: p[id], on: on.has(id) })) };
};
export const modelState = (model, on) => stateAt(model, encode(model, on), on);

// The n real sections nearest a point, each with its breakdown (wireframe.js input, as refgraph's sectionOf gives it),
// asked of Relate in one statement; ms is that statement's own time.
export function nearest(wf, model, xy, n = 3) {
  const rows = wf.act('model', () => wf.query(NEAR, { model: model.model, x: xy[0], y: xy[1], n }));
  return { ids: rows.map(r => r.id), ms: wf.last.ms, sections: rows.map(r => ({ id: r.id, bbox: r.bbox, layout: r.layout,
    components: r.parts.map(p => ({ type: p.type, count: p.count ?? 1, ...(p.variant ? { variant: p.variant } : {}) })),
    images: r.images.map(i => ({ role: i.role, count: i.count ?? 1 })) })) };
}

if (typeof document !== 'undefined') onShow('model', async wf => {
  const $ = id => document.getElementById(id), make = (tag, props) => Object.assign(document.createElement(tag), props);
  const svgEl = (tag, cls, parent) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); if (cls) n.setAttribute('class', cls); return parent.appendChild(n); };
  const rows = $('mdRows'), outs = [$('mdX'), $('mdY')], funnel = $('mdFunnel'), dir = $('mdDir'), market = wf.marketOf(P);
  // a line's separators are drawn (css), not printed
  const parts = (el, text) => el.replaceChildren(...text.split(' · ').map(t => make('span', { textContent: `${t} ` })));
  let m;
  try {
    const loaded = await loadModel({ market });
    m = loaded.models[market];
    parts($('mdReceipt'), loaded.receipt);
  } catch (e) { $('mdReceipt').textContent = e.message; return; }
  $('mdSay').lastChild.textContent = modelView(m).say.slice(modelPhrase(m.components.length).length + 1); // the bold words already name the model

  const on = new Set();
  const ui = m.techniques.map((id, i) => {
    const li = make('li'), b = make('button', { type: 'button', textContent: plainName(id), title: id }), bar = make('span', { className: 'md-bar' });
    li.style.setProperty('--i', i); // the bars answer one after another, top to bottom
    bar.setAttribute('role', 'img');
    b.addEventListener('click', () => { on.has(id) ? on.delete(id) : on.add(id); fromSwitches(); });
    li.append(b, bar); rows.append(li);
    // the weights, drawn: one link from this switch to each number, as thick as the weight is large; red pulls the number down
    const links = m.components.map(c => {
      const p = svgEl('path', c[i] < 0 ? 'neg' : '', funnel);
      p.style.strokeWidth = (0.6 + Math.abs(c[i]) * 7).toFixed(1);
      return p;
    });
    return { id, li, b, bar, links };
  });
  const drawLinks = () => {
    const f = funnel.getBoundingClientRect(), mid = r => r.top + r.height / 2 - f.top;
    if (!f.width) return;
    const ends = outs.map(o => mid(o.getBoundingClientRect()));
    for (const u of ui) {
      const y = mid(u.li.getBoundingClientRect());
      u.links.forEach((p, k) => p.setAttribute('d', `M0,${y.toFixed(1)} C${f.width / 2},${y.toFixed(1)} ${f.width / 2},${ends[k].toFixed(1)} ${f.width},${ends[k].toFixed(1)}`));
    }
  };
  new ResizeObserver(drawLinks).observe(funnel);

  // Relate's side: the statement with this point's numbers in it, its time, the three sections as pictures, their parts
  const nearEl = $('mdNear'), chip = $('mdChip'), ms = $('mdMs'), path = $('mdPath'), root = path.parentNode;
  const cyXY = [], [a, b, c] = NEAR.split(/\$x|\$y/); // the statement as it runs, with the point's two numbers live in it
  const marked = s => s.split(/(Embedding|EMBEDS|Section|HAS_ELEMENT|Component)/).map((w, k) => (k % 2 ? make('i', { textContent: w }) : w)); // the path's labels stand out
  $('mdCy').append(...marked(a.replace('$model', `'${m.model}'`)), cyXY[0] = make('b'), b, cyXY[1] = make('b'), ...marked(c.replace('$n', '3')));
  $('mdCy').title = NEAR;
  const thread = svgEl('path', 'md-thread', path), gLinks = svgEl('g', '', path);
  let geo = null, shots = new Map(), shown = '';
  // the path, drawn over the screen: ring -> Relate -> each section -> each of its parts
  const box = el => { const o = path.getBoundingClientRect(), r = el.getBoundingClientRect(); return { l: r.left - o.left, r: r.right - o.left, t: r.top - o.top, b: r.bottom - o.top, m: r.top - o.top + r.height / 2, w: r.width, h: r.height }; };
  const curve = (x0, y0, x1, y1) => { const mx = (x0 + x1) / 2; return `M${x0.toFixed(1)},${y0.toFixed(1)} C${mx.toFixed(1)},${y0.toFixed(1)} ${mx.toFixed(1)},${y1.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`; };
  const drawThread = () => {
    if (!geo || !map.pos) return;
    const [sx, sy] = map.toScreen(...map.pos);
    thread.setAttribute('d', curve(geo.map.l + sx / 1000 * geo.map.w, geo.map.t + sy / map.H * geo.map.h, geo.chip.l, geo.chip.t + 16));
  };
  const drawPath = () => {
    if (!path.getBoundingClientRect().width) return;
    geo = { map: box(map.svg), chip: box(chip) };
    gLinks.replaceChildren();
    for (const li of nearEl.children) {
      const pic = box(li.firstChild), x = geo.chip.l + 9;
      svgEl('path', 'md-link', gLinks).setAttribute('d', `M${x},${geo.chip.b} V${(pic.m - 8).toFixed(1)} Q${x},${pic.m.toFixed(1)} ${pic.l.toFixed(1)},${pic.m.toFixed(1)}`);
      for (const part of li.lastChild.children) { const p = box(part); svgEl('path', 'md-link part', gLinks).setAttribute('d', curve(pic.r, pic.m, p.l, p.m)); }
    }
    drawThread();
  };
  new ResizeObserver(drawPath).observe(path);
  fetch(SHOTS).then(r => (r.ok ? r.json() : null)).then(j => { // real pages' screenshots (with ?ours=1 our own renders), for the sections we hold one of
    shots = new Map((j?.shots ?? []).map(s => [s.id, { ...s, shot: s.shot ?? s.ours }]));
    // a section with a screenshot is pinned on the map when Relate returns it at its own point (several sections can share one point)
    map.setPins(pts.filter(p => shots.has(p.id) && nearest(wf, m, [p.x, p.y]).ids.includes(p.id)).map(p => ({ id: p.id, x: p.x, y: p.y, title: patternName(p.pattern),
      svg: `<image href="${shots.get(p.id).shot}" width="40" height="30" preserveAspectRatio="xMidYMin slice"/>` })));
    shown = ''; built.clear(); if (map.pins.length) load(map.pins[0].id); else paint(last);
  }).catch(() => {});

  const MAX_PARTS = 4, built = new Map(); // section id -> its row (picture and parts)
  parts($('mdRelate'), 'Relate · 3 nearest real sections');
  let last, raf = 0, asked = 0, cost = 0;
  // The bars and the numbers follow every frame. live: the point is being dragged; Relate is then asked again only once three
  // times its last statement's time has passed (so it takes at most a third of a drag), and once more when the point rests.
  const paint = (st, live = false) => {
    last = st;
    st.xy.forEach((v, k) => { outs[k].textContent = v.toFixed(2); cyXY[k].textContent = v.toFixed(2).padStart(5); }); // padded: the statement does not re-wrap as the digits change
    st.guesses.forEach((g, i) => {
      const u = ui[i];
      u.b.setAttribute('aria-pressed', g.on);
      u.bar.style.setProperty('--p', g.p); u.bar.setAttribute('aria-label', `guess ${Math.round(g.p * 100)}%`);
      u.bar.classList.toggle('on', g.on); // green when the switch is on: a short green bar or a long grey one is a miss
      for (const p of u.links) p.classList.toggle('on', g.on);
    });
    if (live && performance.now() - asked < 3 * cost) { drawThread(); raf ||= requestAnimationFrame(() => { raf = 0; paint(last, true); }); return; }
    const near = nearest(wf, m, st.xy);
    asked = performance.now(); cost = near.ms;
    ms.textContent = `${fmtMs(near.ms)} ms`;
    map.strings({ near: { nearest: near.ids.map(id => ({ id })) } }); // lights the dots and runs a thread from the ring to each
    if (near.ids.join() !== shown) { // the pictures and the fan are rebuilt only when the answer changes
      shown = near.ids.join();
      nearEl.replaceChildren(...near.ids.map((id, k) => {
        if (built.has(id)) return built.get(id); // a section met before keeps its picture: nothing is drawn or fetched twice
        const pt = byId.get(id), shot = shots.get(id), li = make('li'), b = make('button', { type: 'button', className: 'md-pic', title: OURS ? (pt ? patternName(pt.pattern) : '') : shot ? `${id} · ${shot.url} · captured ${shot.captured}` : id });
        if (shot) b.append(make('img', { src: shot.shot, alt: '', className: 'shot' }));
        else b.append(make('img', { src: wireframeNode(near.sections[k], 160).url, alt: '' })); // the section as its picture, drawn from its breakdown in the graph
        b.setAttribute('aria-label', `Load ${pt ? `${patternName(pt.pattern)}${OURS ? '' : `, ${nice(pt.site)}`}` : OURS ? 'this section' : id}`);
        b.addEventListener('click', () => load(id));
        const all = [...new Set(near.sections[k].components.map(c => c.type))], ul = make('ul', { className: 'md-parts' });
        ul.append(...all.slice(0, MAX_PARTS).map(t => make('li', { textContent: nice(t) })));
        if (all.length > MAX_PARTS) ul.append(make('li', { className: 'more', textContent: `+${all.length - MAX_PARTS}`, title: all.slice(MAX_PARTS).map(nice).join(', ') }));
        li.append(b, ul); built.set(id, li);
        return li;
      }));
      drawPath();
    } else drawThread();
  };
  const mode = d => { // which way the model is running: encode (switches -> point) or decode (point -> guesses)
    dir.dataset.dir = d;
    for (const el of [rows, funnel]) el.classList.toggle('stale', d === 'decode');
  };
  // the ring stops at the map's edge; the numbers, the guesses and Relate's answer use the true point
  const fromSwitches = () => { cancelAnimationFrame(raf); raf = 0; cancelAnimationFrame(map.settleRaf); // a tap's load wins over a drag frame or a settle still pending
    const st = modelState(m, on); mode('encode'); map.place(...st.xy, { emit: false }); map.tick(); paint(st); };
  const load = sid => {
    on.clear();
    for (const r of wf.act('model', () => wf.query(SECTION_BITS, { s: sid }))) on.add(r.t);
    fromSwitches();
  };

  const host = $('mdMap'), pts = wf.act('model', () => wf.sectionMap(market)), byId = new Map(pts.map(p => [p.id, p]));
  let at; // the newest point of a drag; a frame paints the newest only, so Relate is asked at most once a frame
  const map = new DesignMap(host, { glide: false, label: 'The two numbers, as a point among the real sections. Drag, or use the arrow keys.',
    onStart: () => root.classList.add('live'), onEnd: () => root.classList.remove('live'),
    onMove: (x, y) => { at = [x, y]; mode('decode'); raf ||= requestAnimationFrame(() => { raf = 0; paint(stateAt(m, at, on), true); }); } });
  map.setData(pts);
  // a tap (under 4 px of travel) within 16 px of a real section's dot loads that section's switches
  let down = null;
  host.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; }, true);
  host.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) >= 4) return;
    const r = map.svg.getBoundingClientRect(), tap = [(e.clientX - r.left) / r.width * 1000, (e.clientY - r.top) / r.height * map.H];
    let best = null, bd = 16 * 1000 / r.width;
    for (const p of pts) { const s = map.toScreen(p.x, p.y), d = Math.hypot(s[0] - tap[0], s[1] - tap[1]); if (d < bd) { bd = d; best = p.id; } }
    if (best) load(best);
  });
  // start on the real section nearest the map's centre (the first such, in the file's order); a screenshot's section takes over when the manifest arrives
  const { x0, x1, y0, y1 } = map.ext;
  let first, fd = Infinity;
  for (const [id, [x, y]] of Object.entries(m.coords)) { const d = Math.hypot(x - (x0 + x1) / 2, y - (y0 + y1) / 2); if (d < fd) { fd = d; first = id; } }
  load(first);
  drawLinks();
});

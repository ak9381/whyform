// The Model screen: the small linear model, run by hand. 25 switches go in, 2 numbers come out, 25 guesses come back,
// all computed in this tab from the loaded weights. Relate supplies a real section's switches and the real sections nearest the two numbers.
import { onShow, P } from './show.js';
import { loadModel, decode, encode, modelView, modelPhrase } from './model.js';
import { DesignMap } from './map.js';
import { fmtMs } from './hood.js';
import { nice, plainName } from './labels.js';
import { readSection } from './refgraph.js';
import { wireframeNode } from './wireframe.js';

export const SECTION_BITS = 'MATCH (:Section {id: $s})-[:STYLED_WITH]->(t:Technique) RETURN t.id AS t ORDER BY t';
const NEAR = 'MATCH (e:Embedding {model: $model}) WITH e, point.distance(e.loc, point({x: $x, y: $y})) AS d ORDER BY d LIMIT $n '
  + 'MATCH (e)-[:EMBEDS]->(s:Section) RETURN s.id AS id, d ORDER BY d';

// What the model guesses at a point, beside what the switches say. model: one market's entry of latent.json.
const stateAt = (model, xy, on) => {
  const p = decode(model, ...xy);
  return { xy, guesses: model.techniques.map(id => ({ id, name: plainName(id), p: p[id], on: on.has(id) })) };
};
export const modelState = (model, on) => stateAt(model, encode(model, on), on);

// The n real sections nearest a point, asked of Relate in one statement; ms is that statement's own time.
export function nearestIds(wf, model, xy, n = 3) {
  const rows = wf.act('model', () => wf.query(NEAR, { model: model.model, x: xy[0], y: xy[1], n }));
  return { ids: rows.map(r => r.id), ms: wf.last.ms };
}

if (typeof document !== 'undefined') onShow('model', async wf => {
  const $ = id => document.getElementById(id), make = (tag, props) => Object.assign(document.createElement(tag), props);
  const rows = $('mdRows'), outs = [$('mdX'), $('mdY')], funnel = $('mdFunnel'), market = wf.marketOf(P);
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
    bar.setAttribute('role', 'img');
    b.addEventListener('click', () => { on.has(id) ? on.delete(id) : on.add(id); fromSwitches(); });
    li.append(b, bar); rows.append(li);
    // the weights, drawn: one link from this switch to each number, as thick as the weight is large; red pulls the number down
    const links = m.components.map(c => {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.style.strokeWidth = (0.6 + Math.abs(c[i]) * 7).toFixed(1);
      if (c[i] < 0) p.classList.add('neg');
      return funnel.appendChild(p);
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

  const paint = st => {
    st.xy.forEach((v, k) => { outs[k].textContent = v.toFixed(2); });
    st.guesses.forEach((g, i) => {
      const u = ui[i];
      u.b.setAttribute('aria-pressed', g.on);
      u.bar.style.setProperty('--p', `${g.p * 100}%`); u.bar.setAttribute('aria-label', `guess ${Math.round(g.p * 100)}%`);
      u.bar.classList.toggle('on', g.on); // green when the switch is on: a short green bar or a long grey one is a miss
      for (const p of u.links) p.classList.toggle('on', g.on);
    });
    const near = nearestIds(wf, m, st.xy);
    map.strings({ near: { nearest: near.ids.map(id => ({ id })) } }); // lights the dots and runs a thread from the ring to each
    nearEl.replaceChildren(...near.ids.map(id => { // each nearest section as its picture, drawn from its breakdown in the graph
      if (!pics.has(id)) pics.set(id, wf.act('model', () => readSection(wf, id)).section);
      const sec = pics.get(id), li = make('li'), b = make('button', { type: 'button', title: id });
      if (sec) b.append(make('img', { src: wireframeNode(sec, 160).url, alt: '' })); else b.textContent = nice(id.split('/').pop());
      b.setAttribute('aria-label', `Load ${id}`);
      b.addEventListener('click', () => load(id));
      li.append(b);
      return li;
    }));
    parts($('mdRelate'), `Relate: ${near.ids.length} nearest real sections · ${fmtMs(near.ms)} ms`);
  };
  const nearEl = $('mdNear'), pics = new Map(); // section id -> its breakdown, read once
  const stale = v => { rows.classList.toggle('stale', v); funnel.classList.toggle('stale', v); };
  // the ring stops at the map's edge; the numbers, the guesses and Relate's answer use the true point
  const fromSwitches = () => { const st = modelState(m, on); stale(false); map.place(...st.xy, { emit: false }); map.tick(); paint(st); };
  const load = sid => {
    on.clear();
    for (const r of wf.act('model', () => wf.query(SECTION_BITS, { s: sid }))) on.add(r.t);
    fromSwitches();
  };

  const host = $('mdMap'), pts = wf.act('model', () => wf.sectionMap(market));
  const map = new DesignMap(host, { dark: true, glide: false, label: 'The two numbers, as a point among the real sections. Drag, or use the arrow keys.',
    onMove: (x, y) => { stale(true); paint(stateAt(m, [x, y], on)); } });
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
  // start on the real section nearest the map's centre (the first such, in the file's order)
  const { x0, x1, y0, y1 } = map.ext;
  let first, fd = Infinity;
  for (const [id, [x, y]] of Object.entries(m.coords)) { const d = Math.hypot(x - (x0 + x1) / 2, y - (y0 + y1) / 2); if (d < fd) { fd = d; first = id; } }
  load(first);
  drawLinks();
});

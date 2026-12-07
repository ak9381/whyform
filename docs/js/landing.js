import { Whyform } from './engine.js';
import { DesignMap } from './map.js';

const $ = s => document.querySelector(s);
const NS = 'http://www.w3.org/2000/svg';

const wf = await Whyform.load({ graphUrl: 'data/graph.json', wasmUrl: 'vendor/relate/relate_bg.wasm' }).catch(err => {
  $('#heroNote').textContent = `The graph did not load: ${err.message}`;
  return null;
});

if (wf) {
  // numbers, counted from the graph in this browser
  const one = q => wf.query(q)[0].n;
  const count = (el, to) => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t0 = performance.now();
    const tick = t => { const k = reduced ? 1 : Math.min(1, (t - t0) / 900); el.textContent = Math.round(to * (1 - (1 - k) ** 3)).toLocaleString(); if (k < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  };
  count($('#sIng'), one('MATCH (i:Ingredient) RETURN count(i) AS n'));
  count($('#sSec'), one('MATCH (s:Section) RETURN count(s) AS n'));
  count($('#sLines'), one("MATCH (c:Claim {product: 'daybreak-bar-us'}) RETURN count(c) AS n"));
  count($('#sRel'), one('MATCH ()-[r]->() RETURN count(r) AS n'));

  // the hero map: the US model, one glide of the cursor, then it is yours to drag
  const model = wf.models().find(m => m.market === 'us');
  const points = wf.sectionMap('us');
  const plan = wf.pagePlan('daybreak-bar-us', 'gym-regular');
  const map = new DesignMap($('#heroMap'), {
    label: 'Live design map. Drag to retrieve real sections for each slot of the page.',
    onMove: (x, y) => {
      const t0 = performance.now();
      const d = wf.designAt('daybreak-bar-us', 'gym-regular', x, y, plan);
      map.strings(d);
      $('#heroNote').textContent = `Hero: ${d.hero?.pattern}. Proof: ${d.proof?.pattern}. Retrieved by Relate in ${(performance.now() - t0).toFixed(0)} ms. Drag the ring.`;
    },
  });
  const load = wf.query('MATCH (l:Loading {model: $m})-[:FOR]->(t:Technique) RETURN t.id AS t, l.lx AS lx, l.ly AS ly', { m: model.id });
  const ends = key => { const s = [...load].sort((a, b) => a[key] - b[key]); return { low: s.slice(0, 3).map(x => x.t), high: s.slice(-3).reverse().map(x => x.t) }; };
  map.setData(points, { x: ends('lx'), y: ends('ly') });
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const from = [x0 + (x1 - x0) * 0.15, y0 + (y1 - y0) * 0.2], to = [x0 + (x1 - x0) * 0.7, y0 + (y1 - y0) * 0.72];
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) map.place(...to);
  else {
    const t0 = performance.now();
    const glide = t => {
      const k = Math.min(1, (t - t0) / 2200), e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      map.place(from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e);
      if (k < 1) requestAnimationFrame(glide);
    };
    requestAnimationFrame(glide);
  }
  $('#modelLine').textContent = `The design model is ours: ${model.id}, a ${model.kind}, trained on ${model.trained_on}. On held-out sections it rebuilds a section's techniques with ${Math.round(model.heldout * 100)}% less error than guessing the average section.`;

  // one more hop: real Cypher on the taxonomy, one level at a time
  const chain = wf.query("MATCH p=(:Ingredient {id: 'en:whey-protein-isolate'})-[:IS_A*0..8]->(a:Ingredient) WHERE a.allergens IS NOT NULL RETURN [n IN nodes(p) | n.id] AS ids, a.allergens AS al ORDER BY length(p) LIMIT 1")[0];
  const ids = chain.ids, allergen = chain.al;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 420 440');
  $('#hopPath').appendChild(svg);
  const y = i => 40 + i * 88, x = i => (i % 2 ? 250 : 140);
  const nodes = [...ids, allergen];
  let html = '';
  for (let i = 1; i < nodes.length; i++) html += `<path class="hp-edge" data-i="${i}" d="M${x(i - 1)},${y(i - 1) + 12} C${x(i - 1)},${y(i) - 40} ${x(i)},${y(i - 1) + 40} ${x(i)},${y(i) - 12}"/>`;
  nodes.forEach((id, i) => {
    const last = i === nodes.length - 1;
    html += `<g class="hp-node" data-i="${i}" transform="translate(${x(i)},${y(i)})"><circle r="11"/>
      <text x="20" y="4">${id}</text><text class="rel" x="20" y="22">${i === 0 ? 'the new ingredient' : last ? 'the allergen it carries' : 'is a kind of'}</text></g>`;
  });
  svg.innerHTML = html;
  const setHop = h => {
    $('#hopN').textContent = h;
    const rows = wf.query(`MATCH up=(:Ingredient {id: 'en:whey-protein-isolate'})-[:IS_A*0..${h}]->(x:Ingredient) MATCH (x)-[:CARRIES]->(a:Allergen) RETURN a.id AS a, [n IN nodes(up) | n.id] AS path LIMIT 1`);
    $('#hopCypher').textContent = `MATCH up=(:Ingredient {id: 'en:whey-protein-isolate'})-[:IS_A*0..${h}]->(x)\nMATCH (x)-[:CARRIES]->(a:Allergen)\nRETURN a.id, [n IN nodes(up) | n.id]\n-- ${rows.length ? `${rows[0].a} via ${rows[0].path.join(' -> ')}` : 'no rows'}`;
    $('#hopOut').innerHTML = rows.length
      ? `<span class="bad">Milk found ${h} level${h > 1 ? 's' : ''} up.</span> "Dairy-free" comes off every line that said it, and the allergy parent's page now opens with a warning.`
      : `Looking ${h} hop${h === 1 ? '' : 's'} up: no allergen yet. A page built on this would still say "Dairy-free".`;
    svg.querySelectorAll('.hp-node').forEach(n => { const i = +n.dataset.i; n.classList.toggle('off', i > h && i < nodes.length - 1 || (i === nodes.length - 1 && !rows.length)); n.classList.toggle('hit', !!rows.length && (i === h || i === nodes.length - 1)); });
    svg.querySelectorAll('.hp-edge').forEach(e => e.classList.toggle('off', +e.dataset.i > h && !(rows.length && +e.dataset.i === nodes.length - 1)));
  };
  $('#hopRange').max = ids.length - 1;
  $('#hopRange').addEventListener('input', ev => setHop(+ev.target.value));
  setHop(0);
}

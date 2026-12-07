// The landing: one radial claim graph of the bar, read live from Relate in this tab. Pea protein becomes whey (a real
// edit through the engine, undone after the first run), the path to milk lights red and the leaf claims flip.
import { Whyform } from './engine.js';
import { lineName, nice, factSteps } from './labels.js';

const $ = s => document.querySelector(s);
const NS = 'http://www.w3.org/2000/svg';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const P = 'daybreak-bar-us';
const SWAP = { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const wf = await Whyform.load({ graphUrl: 'data/graph.json', wasmUrl: 'vendor/relate/relate_bg.wasm' }).catch(err => {
  $('#cgOut').textContent = `The graph did not load: ${err.message}`;
  return null;
});

// ---------- reads ----------
const ingredients = () => [...new Set(wf.recipe(P).flatMap(r => r.kind === 'part' ? r.children.map(c => c.id) : [r.id]))];
const isA = ids => wf.query('UNWIND $ids AS i MATCH p=(:Ingredient {id: i})-[:IS_A*1..2]->(:Ingredient) RETURN DISTINCT [n IN nodes(p) | n.id] AS ids', { ids });
const carries = () => wf.query('MATCH (:Product {id: $p})-[:CONTAINS*1..2]->(:Ingredient)-[:IS_A*0..2]->(x:Ingredient)-[:CARRIES]->(a:Allergen) '
  + 'RETURN DISTINCT x.id AS x, a.id AS a', { p: P });
const badgeList = s => (s || '').split(/\s*[.·]\s*/).filter(b => b && !/seriously/i.test(b));

// Run one change for real, read what it rewrote, then put the graph back.
function trial(change, undo, claim) {
  const res = wf.edit(P, change);
  const line = res.lines.find(l => l.claim === claim);
  const last = line.path.at(-2);
  const al = wf.query('MATCH (:Ingredient {id: $i})-[:CARRIES]->(a:Allergen) RETURN a.id AS a', { i: last })[0]?.a;
  wf.edit(P, undo);
  return { line, allergen: al, n: res.lines.length };
}

// ---------- the vertical paths under the pill tabs ----------
function pathHtml({ steps, line, badges }) {
  const card = badges
    ? `<div class="pc"><ul class="pc-badges">${badgeList(line.after).map(b => `<li>${esc(b)}</li>`).join('')}${
      badgeList(line.before).filter(b => !badgeList(line.after).includes(b)).map(b => `<li class="gone"><del>${esc(b)}</del></li>`).join('')}</ul></div>`
    : `<div class="pc"><del>${esc(line.before)}</del><ins>${esc(line.after)}</ins></div>`;
  return steps.map(([shape, colour, id, rel, label = nice(id)]) => `<li class="vp ${shape} ${colour}"><span class="mark" aria-hidden="true"></span><span class="mono" title="${esc(id)}">${esc(label)}</span> <span class="rel">${esc(rel)}</span></li>`).join('')
    + `<li class="vp vp-end"><span class="mark" aria-hidden="true"></span>${card}</li>`;
}

function setupTabs() {
  const mrp = wf.facts(P).mrp;
  const whey = trial(SWAP, { swap: SWAP.with, with: SWAP.swap }, 'hero.badges');
  const milk = trial({ add: 'en:milk-solids', part: 'chocolate chips' }, { remove: 'en:milk-solids', part: 'chocolate chips' }, 'hero.badges');
  const price = trial({ fact: 'mrp', value: Math.round(mrp * 0.75) }, { fact: 'mrp', value: mrp }, 'pricing.emi');
  const food = (t, first) => [...t.line.path.slice(1, -1).map((id, i) => [i ? 'rect' : 'circle', i ? 'plum' : 'red', id, i ? 'is a kind of' : first]),
    ['circle', 'ochre', t.allergen, 'is carried']];
  const PATHS = {
    tWhey: { line: whey.line, badges: true, steps: food(whey, 'swapped in for pea protein') },
    tMilk: { line: milk.line, badges: true, steps: [['rect', 'teal', 'chocolate chips', 'part'], ...food(milk, 'added')] },
    tPrice: { line: price.line, steps: factSteps(price.line.path.slice(0, -1)).map((f, i) => [i ? 'rect' : 'circle', i ? 'blue' : 'red', f.id, i ? f.rel : `$${mrp} to $${Math.round(mrp * 0.75)}`, f.label]) },
  };
  const tabs = [...document.querySelectorAll('.paths [role=tab]')];
  const show = tab => {
    tabs.forEach(t => { t.setAttribute('aria-selected', String(t === tab)); t.tabIndex = t === tab ? 0 : -1; });
    $('#pathPanel').setAttribute('aria-labelledby', tab.id);
    $('#pathPanel').innerHTML = pathHtml(PATHS[tab.id]);
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => show(t));
    t.addEventListener('keydown', ev => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[ev.key];
      if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; n.focus(); show(n); }
    });
  });
  show(tabs[0]);
}

// ---------- the radial claim graph ----------
const R = { part: 80, 1: 150, 2: 235, 3: 305, al: 372 };
const at = (deg, r) => { const a = deg * Math.PI / 180; return [Math.cos(a) * r * 1.5, Math.sin(a) * r * 0.9]; };
const LEAVES = [ // [claim, corner]
  ['hero.badges', [-470, -275]], ['ad.diet', [470, -275]], ['seo.title', [-470, 275]], ['email.subject', [470, 275]],
];

function setupGraph() {
  const before = { ings: ingredients(), lines: wf.lines(P), al: carries() };
  const res = wf.edit(P, SWAP); // real edit; undone once the first run has played
  const after = { ings: ingredients(), lines: wf.lines(P), al: carries() };
  const undo = () => wf.edit(P, { swap: SWAP.with, with: SWAP.swap });
  const chain = res.lines.find(l => l.claim === 'hero.badges').path.slice(1, -1); // whey-protein-isolate ... milk-proteins

  // slots: every recipe ingredient, pea protein (and whey in its place) at the top
  const slots = before.ings.slice();
  const top = slots.indexOf(SWAP.swap);
  const angle = new Map(slots.map((id, i) => [id, -90 + (i - top) * 360 / slots.length]));
  angle.set(SWAP.with, angle.get(SWAP.swap));
  const nodes = new Map(); // id -> {x, y, kind, phase}
  const edges = [];
  const node = (id, deg, r, kind, phase) => {
    if (!nodes.has(id)) { const [x, y] = at(deg, r); nodes.set(id, { id, x, y, kind, phase, deg }); }
    return nodes.get(id);
  };
  node(P, 0, 0, 'hub', 'both');
  const parts = wf.recipe(P).filter(r => r.kind === 'part');
  const partOf = new Map(parts.flatMap(p => p.children.map(c => [c.id, p])));
  for (const p of parts) {
    const degs = p.children.map(c => angle.get(c.id));
    node(p.id, degs.reduce((a, b) => a + b) / degs.length, R.part, 'part', 'both').name = p.name;
    edges.push([P, p.id, 'teal', 'both']);
  }
  const phase = id => before.ings.includes(id) && after.ings.includes(id) ? 'both' : before.ings.includes(id) ? 'before' : 'after';
  for (const id of new Set([...before.ings, ...after.ings])) {
    node(id, angle.get(id), R[1], 'ing', phase(id));
    edges.push([partOf.get(id)?.id ?? P, id, 'teal', phase(id)]);
    if (wf.recipe(P).some(r => r.id === id) && partOf.has(id)) edges.push([P, id, 'teal', 'both']); // in the bar and in the chips
  }
  // IS_A up to two hops. An edge seen only before the swap fades out, one seen only after fades in.
  const rel = new Map();
  for (const [ings, ph] of [[before.ings, 'before'], [after.ings, 'after']]) for (const { ids } of isA(ings)) {
    for (let i = 1; i < ids.length; i++) {
      const k = `${ids[i - 1]}>${ids[i]}`, old = rel.get(k);
      rel.set(k, { a: ids[i - 1], b: ids[i], hop: Math.min(i, old?.hop ?? i), ph: old && old.ph !== ph ? 'both' : ph });
    }
  }
  const step = id => chain.includes(id) ? chain.indexOf(id) + 1 : 0; // the hot path: isolate 1, whey-protein 2, milk-proteins 3
  for (const hop of [1, 2]) for (const e of rel.values()) {
    if (e.hop !== hop || nodes.has(e.b)) continue;
    const ds = [...rel.values()].filter(x => x.b === e.b && nodes.has(x.a)).map(x => nodes.get(x.a).deg); // a shared ancestor sits between its children
    const phs = new Set([...rel.values()].filter(x => x.b === e.b).map(x => x.ph));
    node(e.b, ds.reduce((x, y) => x + y, 0) / ds.length, R[hop + 1], 'up', phs.size > 1 || phs.has('both') ? 'both' : [...phs][0]);
  }
  for (const { a, b, ph } of rel.values()) edges.push([a, b, 'plum', ph, step(a) && step(b) ? step(b) : 0]);
  for (const [list, ph0] of [[before.al, 'before'], [after.al, 'after']]) for (const { x, a } of list) {
    const ph = before.al.some(r => r.x === x && r.a === a) && after.al.some(r => r.x === x && r.a === a) ? 'both' : ph0;
    if (!nodes.has(x) || nodes.has(a)) continue;
    node(a, nodes.get(x).deg, R.al, 'al', ph).step = step(x);
    edges.push([x, a, 'ochre', ph, step(x)]);
  }
  for (const e of edges) if (e[1] === SWAP.with) e[4] = 1; // hub -> isolate is the first hop of the hot path

  // ---------- draw ----------
  const svg = $('#cgSvg');
  const curve = ([ax, ay], [bx, by]) => {
    const out = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
    const [ux, uy] = out(ax, ay), [vx, vy] = out(bx, by), k = Math.hypot(bx - ax, by - ay) * 0.38;
    return `M${ax},${ay} C${ax + ux * k},${ay + uy * k} ${bx - vx * k},${by - vy * k} ${bx},${by}`;
  };
  let html = '<g class="cg-leafedges">';
  for (const [claim, [x, y]] of LEAVES) {
    html += `<path class="e blue" d="M0,0 C${x * 0.2},${y * 0.5} ${x * 0.5},${y * 0.85} ${x},${y}"/>`;
  }
  html += '</g><g class="cg-edges">';
  for (const [a, b, colour, ph, step = 0] of edges) {
    const A = nodes.get(a), B = nodes.get(b);
    if (!A || !B) continue;
    html += `<path class="e ${colour} p-${ph}${step ? ' hot' : ''}" data-step="${step}" style="--d:${step}" pathLength="1" d="${curve([A.x, A.y], [B.x, B.y])}"/>`;
  }
  html += '</g><g class="cg-nodes">';
  for (const n of nodes.values()) {
    const st = n.step ?? step(n.id);
    const anchor = n.x < -4 ? 'end' : n.x > 4 ? 'start' : 'middle';
    const dx = anchor === 'end' ? -12 : anchor === 'start' ? 12 : 0, dy = anchor === 'middle' ? (n.y < 0 ? -14 : 22) : 4;
    const cls = `n ${n.kind} p-${n.phase}${st ? ' hot' : ''}${n.id === SWAP.swap || n.id === SWAP.with ? ' swap' : ''}`;
    if (n.kind === 'hub') {
      html += `<g class="${cls}"><circle r="34"/><text class="serif" y="64" text-anchor="middle">${esc(wf.productName(P))}</text></g>`;
    } else if (n.kind === 'part') {
      const w = n.name.length * 7.2 + 16;
      html += `<g class="${cls}" transform="translate(${n.x},${n.y})"><rect x="${-w / 2}" y="-11" width="${w}" height="22" rx="2"/><text y="4" text-anchor="middle">${esc(n.name)}</text></g>`;
    } else {
      html += `<g class="${cls}" data-step="${st}" style="--d:${st}" transform="translate(${n.x},${n.y})"><circle r="${n.kind === 'al' ? 9 : 6}"/>`
        + `<title>${esc(n.id)}</title><text x="${dx}" y="${dy}" text-anchor="${anchor}">${esc(nice(n.id))}</text></g>`;
    }
  }
  svg.innerHTML = html + '</g>';

  // ---------- the leaves: rendered claims, as Iris hangs images ----------
  const leaf = (claim, l) => {
    const was = before.lines[claim], now = after.lines[claim];
    const body = {
      'hero.badges': () => `<ul class="pc-badges">${badgeList(was).map(b => `<li${badgeList(now).includes(b) ? '' : ' class="gone"'}><span>${esc(b)}</span></li>`).join('')}</ul>`,
      'ad.diet': () => `<p class="lf-ad"><span class="old">${esc(was)}</span><span class="new">${esc(now)}</span></p><p class="lf-meta">Sponsored</p>`,
      'seo.title': () => `<p class="lf-serp"><span class="old">${esc(was)}</span><span class="new">${esc(now)}</span></p><p class="lf-url">daybreak.example/bar</p>`,
      'email.subject': () => `<p class="lf-meta">Subject</p><p><span class="old">${esc(was)}</span><span class="new">${esc(now)}</span></p>`,
    }[claim]();
    return `<div class="leaf" style="left:${(l[0] + 640) / 12.8}%;top:${(l[1] + 390) / 7.8}%"><span class="lf-id" title="${claim}">${lineName(claim)}</span>${body}</div>`;
  };
  $('#cgLeaves').innerHTML = LEAVES.map(([c, l]) => leaf(c, l)).join('');

  // ---------- states ----------
  const cg = $('#cg');
  let hops = 2, playing = !reduced, timer = 0, undone = false;
  const out = () => {
    const s = cg.dataset.state;
    $('#cgOut').textContent = s === 'before' ? 'Pea protein carries no allergen.'
      : hops >= chain.length - 1 ? `Milk found ${chain.length - 1} hops up. ${res.lines.length} lines rewritten.`
        : hops ? `Milk not reached in ${hops} hop${hops === 1 ? '' : 's'}. The page keeps “Dairy-free”.` : 'Whey protein isolate alone: no milk.';
  };
  const set = s => {
    cg.dataset.state = s;
    cg.dataset.reached = String(hops >= chain.length - 1);
    for (const el of svg.querySelectorAll('[data-step]')) el.classList.toggle('cut', +el.dataset.step > hops + 1);
    out();
  };
  const loop = () => {
    clearTimeout(timer);
    if (!playing) return;
    set('before');
    timer = setTimeout(() => {
      set('after');
      timer = setTimeout(() => { if (!undone) { undo(); undone = true; } loop(); }, 5200);
    }, 1600);
  };
  const stop = () => { playing = false; clearTimeout(timer); $('#cgPause').setAttribute('aria-pressed', 'true'); $('#cgOut').setAttribute('aria-live', 'polite'); };
  $('#cgPause').addEventListener('click', () => {
    if (playing) { stop(); return; }
    playing = true; $('#cgPause').setAttribute('aria-pressed', 'false'); $('#cgOut').setAttribute('aria-live', 'off'); loop();
  });
  $('#cgHops').max = chain.length - 1;
  $('#cgHops').addEventListener('input', ev => {
    hops = +ev.target.value; $('#cgHopsN').textContent = hops;
    stop(); set('after');
  });
  if (reduced) { undo(); undone = true; $('#cgPause').hidden = true; set('after'); }
  else { $('#cgOut').setAttribute('aria-live', 'off'); loop(); }
}

if (wf) {
  setupTabs();   // each trial edits and undoes before the hero's own edit
  setupGraph();
}

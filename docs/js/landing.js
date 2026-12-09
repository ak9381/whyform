// The landing. The hero is the product, live: the smart canvas (drag the ring, the layout follows), the pea to whey swap
// beside it (a real edit through the engine) and Under the hood, which shows every statement Relate was sent. Lower down,
// the radial claim graph of the same swap, drawn from two real reads of the graph.
import { Whyform, approvalWords } from './engine.js';
import { SmartCanvas, TEXT } from './smart.js';
import { mountHood } from './hood.js';
import { receipt } from './receipt.js';
import { lineName, nice } from './labels.js';
import { esc, badgeList, vpathHtml, landingPaths, sourceRef, TRACE, traceLine } from './views.js';
import { icon } from './icons.js';

document.querySelectorAll('[data-icon]').forEach(s => { s.outerHTML = icon(s.dataset.icon); });
// The site goes live at deploy: <html data-live="true">. Until then the doors offer the sample run.
const LIVE = document.documentElement.dataset.live === 'true';
if (LIVE) document.querySelectorAll('[data-live-href]').forEach(a => { a.href = a.dataset.liveHref; });

const $ = s => document.querySelector(s);
const NS = 'http://www.w3.org/2000/svg';
const P = 'daybreak-bar-us', V = 'allergy-parent';
const SWAP = { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' }, BACK = { swap: SWAP.with, with: SWAP.swap };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// The receipt of the recorded plan: the same lines the replay prints, from the same file.
fetch('data/sample-run.json').then(r => r.json()).then(d => { $('#receipt').innerHTML = receipt(d).map(l => `<li>${esc(l)}</li>`).join(''); })
  .catch(() => { $('#receipt').innerHTML = '<li>The receipt did not load. The replay shows it.</li>'; });

const wf = await Whyform.load({ graphUrl: 'data/graph.json', wasmUrl: 'vendor/relate/relate_bg.wasm' }).catch(err => {
  console.error(err);
  $('#canvas').innerHTML = `<p class="sc-status" role="status">${TEXT.failed} <a href="studio.html">Open the studio</a></p>`;
  $('#cgOut').textContent = TEXT.failed;
  $('#hoodWait span').textContent = TEXT.failed; // the tabs and the header toggle stay disabled: there is no hood to show
  return null;
});

// step 2 of the story prints the count this graph gives, not "every"
if (wf) try { const tr = wf.act('load', () => wf.query(TRACE, { p: P }))[0]; $('#traceCount').textContent = traceLine(tr.sourced, tr.lines, "the demo bar's copy"); } catch (e) { console.error(e); } // the static count stays

// ---------- the hero: canvas, swap, hood ----------
let lowerDone = false, story = null; // story: the swap as it stands, or null
function setupHero() {
  // tabs at 980 or less: the hood is the second tab; at wider widths it is the column beside the product
  const tabs = [$('#tabProduct'), $('#tabHood')];
  const tab = open => tabs.forEach((t, i) => { t.setAttribute('aria-selected', String(Boolean(i) === open)); t.tabIndex = Boolean(i) === open ? 0 : -1; });
  const hood = mountHood($('#hoodHost'), { wf, pid: P, viewer: V, live: LIVE, onReset: () => undo(), onToggle: tab }); // mounted before the page's first write
  $('#hoodWait').remove();
  $('#hoodSlot').replaceChildren(hood.toggle);
  // the console opens to its text area on first use; until then it is its preset chips and one result line
  hood.el.querySelector('[data-h="presets"]').addEventListener('click', () => hood.el.classList.add('lp-con'), { once: true });
  $('#lastSlot').append(hood.status);
  tab(!hood.el.hidden);
  tabs.forEach((t, i) => {
    t.disabled = false;
    t.addEventListener('click', () => hood.open(Boolean(i)));
    t.addEventListener('keydown', ev => { if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') { hood.open(!i); tabs[1 - i].focus(); } });
  });
  $('#lastGo').addEventListener('click', () => { hood.open(true); if (matchMedia('(max-width: 980px)').matches) tabs[1].focus(); });

  // The ring starts up and left of centre, so its dials have room on the right. Its place is read from the map's own points.
  const pts = wf.act('open canvas', () => wf.sectionMap(wf.marketOf(P)));
  const span = (k, f) => { const v = pts.map(p => p[k]), lo = Math.min(...v); return lo + (Math.max(...v) - lo) * f; };
  const sc = new SmartCanvas($('#canvas'), { wf, pid: P, viewer: V, mini: true, pos: [span('x', matchMedia('(max-width: 600px)').matches ? 0.14 : 0.25), span('y', 0.8)] });
  $('#canvas').append($('#swapRow'), $('#swapOut'), $('#measured')); // one panel: the swap sits under the ring, beside the page
  $('#howN').textContent = `${pts.length.toLocaleString('en-US')} real`;
  performance.mark('whyform-first-drag'); // the ring can be dragged from here (read back in the Chrome check)

  const btn = $('#swapBtn'), out = $('#swapOut');
  const low = s => s[0].toLowerCase() + s.slice(1);
  // One picture: the count, the red path on one line, where it comes from. The impact walk and the cross-layer statement are in the hood beside it.
  const paint = () => {
    const s = story;
    btn.textContent = s ? 'Undo' : 'Swap pea for whey';
    $('#product').dataset.swapped = String(Boolean(s));
    out.hidden = !s;
    if (!s) return;
    const n = s.res.lines.length, k = s.res.untouched_approved.length;
    const src = s.src ? (s.src.url ? `<a href="${esc(s.src.url)}" target="_blank" rel="noopener noreferrer">${esc(low(s.src.text))}</a>` : esc(low(s.src.text))) : '';
    const hop = ' <i aria-hidden="true">→</i> ';
    out.innerHTML = `<p class="so-n"><b>${n}</b> <span>line${n === 1 ? '' : 's'} rewritten. ${k} kept.${s.moved ? ' The diet answer moved to the bottom.' : ''}</span></p>
      <p class="so-path">${[...s.chain.map(id => `<span title="${esc(id)}">${esc(nice(id))}</span>`), ...(s.found ? [`<b>carries ${esc(nice(s.found))}</b>`] : [])].join(hop)}</p>
      <p class="so-src">${src}<span id="soBy"></span> <a href="studio.html?demo=whey">See each rewritten line in the studio</a></p>`;
  };
  // The last step of the path, once the cross-layer statement has answered: who let the source in.
  const proof = () => { const row = hood.core.cross?.rows[0], by = $('#soBy'); if (row && by) by.innerHTML = ` <i aria-hidden="true">→</i> ${esc(approvalWords(row))}.`; };
  // Also the hood's Reset: synchronous, and it puts the button back.
  function undo() {
    if (!story) return;
    wf.act('undo', () => wf.edit(P, BACK));
    story = null;
    sc.refresh({ changed: new Set(), old: {} });
    paint();
  }
  function swap() {
    const order = () => wf.pagePlan(P, V).map(s => s.concern);
    story = wf.act('swap pea for whey', () => {
      const old = wf.lines(P), before = order(), res = wf.edit(P, SWAP);
      const chain = res.lines.find(l => l.claim === 'hero.badges')?.path.slice(1, -1) ?? []; // whey protein isolate ... milk proteins
      const found = chain.length ? wf.query('MATCH (:Ingredient {id: $i})-[:CARRIES]->(a:Allergen) RETURN a.id AS a', { i: chain.at(-1) })[0]?.a : null;
      return { old, res, chain, found, src: chain.length ? sourceRef(wf, chain.at(-1)) : null, moved: before.at(-1) !== 'diet' && order().at(-1) === 'diet' };
    });
    if (story.found) $('#hop2').textContent = `${story.chain.length - 1} hops: ${nice(story.found)}.`;
    sc.refresh({ changed: new Set(story.res.lines.map(l => l.claim)), old: story.old }); // a drag after the swap keeps the swapped facts
    sc.el.page.scrollTop = 0; // the badges and the first rewritten line are at the top of the page card
    paint();
  }
  btn.addEventListener('click', () => {
    if (story) undo(); else swap();
    const mine = story;
    hood.swapped().then(() => { if (mine && story === mine) proof(); }).catch(console.error); // the cross-layer statement, then the impact walk
  });
  btn.disabled = false;
}

// ---------- reads ----------
const ingredients = () => [...new Set(wf.recipe(P).flatMap(r => r.kind === 'part' ? r.children.map(c => c.id) : [r.id]))];
const isA = ids => wf.query('UNWIND $ids AS i MATCH p=(:Ingredient {id: i})-[:IS_A*1..2]->(:Ingredient) RETURN DISTINCT [n IN nodes(p) | n.id] AS ids', { ids });
const carries = () => wf.query('MATCH (:Product {id: $p})-[:CONTAINS*1..2]->(:Ingredient)-[:IS_A*0..2]->(x:Ingredient)-[:CARRIES]->(a:Allergen) '
  + 'RETURN DISTINCT x.id AS x, a.id AS a', { p: P });

function setupTabs() {
  const PATHS = landingPaths(wf, P, SWAP); // each change runs for real in Relate and is undone
  const tabs = [...document.querySelectorAll('.paths [role=tab]')];
  const show = tab => {
    tabs.forEach(t => { t.setAttribute('aria-selected', String(t === tab)); t.tabIndex = t === tab ? 0 : -1; });
    $('#pathPanel').setAttribute('aria-labelledby', tab.id);
    $('#pathPanel').innerHTML = vpathHtml(PATHS[tab.id]);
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
  ['hero.badges', [-500, -320]], ['ad.diet', [470, -275]], ['seo.title', [-470, 275]], ['email.subject', [470, 275]],
];

function setupGraph() {
  const before = { ings: ingredients(), lines: wf.lines(P), al: carries() };
  const res = wf.edit(P, SWAP); // real edit; undone once both states are read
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
    const anchor = n.x < -4 ? 'end' : 'start'; // a node on the vertical path is labelled to its right, never on the path itself
    const dx = anchor === 'end' ? -12 : 12, dy = 4;
    const cls = `n ${n.kind} p-${n.phase}${st ? ' hot' : ''}${n.id === SWAP.swap || n.id === SWAP.with ? ' swap' : ''}`;
    if (n.kind === 'hub') {
      html += `<g class="${cls}"><circle r="34"/><rect class="hub-plate" rx="6"/><text class="serif" x="-46" y="9" text-anchor="end">${esc(wf.productName(P))}</text></g>`;
    } else if (n.kind === 'part') {
      const w = n.name.length * 7.2 + 16;
      html += `<g class="${cls}" transform="translate(${n.x},${n.y})"><rect x="${-w / 2}" y="-11" width="${w}" height="22" rx="2"/><text y="4" text-anchor="middle">${esc(n.name)}</text></g>`;
    } else {
      html += `<g class="${cls}" data-step="${st}" style="--d:${st}" transform="translate(${n.x},${n.y})"><circle r="${n.kind === 'al' ? 9 : 6}"/>`
        + `<title>${esc(n.id)}</title><text x="${dx}" y="${dy}" text-anchor="${anchor}">${esc(nice(n.id))}</text></g>`;
    }
  }
  svg.innerHTML = html + '</g>';
  // The product name sits left of the hub, off the red path that runs straight up, on a white plate so the
  // ingredient edges that pass behind it never cut through the letters. Refit once the serif face has loaded.
  const fitPlate = () => {
    const t = svg.querySelector('.n.hub text'), b = t.getBBox(), r = svg.querySelector('.hub-plate');
    Object.entries({ x: b.x - 8, y: b.y - 3, width: b.width + 16, height: b.height + 6 }).forEach(([k, v]) => r.setAttribute(k, v));
  };
  fitPlate(); document.fonts?.ready.then(fitPlate); addEventListener('resize', fitPlate);
  // On a phone the graph is a square around the bar and the red path to the allergen, so it can be read.
  const hot = [...nodes.values()].filter(n => n.kind === 'hub' || (n.step ?? step(n.id)) > 0);
  const xs = hot.map(n => n.x ?? 0), ys = hot.map(n => n.y ?? 0), pad = 120;
  const side = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 2 * pad;
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const phone = matchMedia('(max-width: 600px)');
  const fitBox = () => svg.setAttribute('viewBox', phone.matches ? `${cx - side / 2} ${cy - side / 2} ${side} ${side}` : '-640 -390 1280 780');
  fitBox(); phone.addEventListener('change', fitBox);

  // ---------- the leaves: rendered claims, as Iris hangs images ----------
  const head = t => String(t ?? '').split(/\r\n|[\n\r\u2028\u2029]/)[0]; // an ad line's headlines, without its description or any later line
  const leaf = (claim, l) => {
    const was = before.lines[claim], now = after.lines[claim];
    const body = {
      'hero.badges': () => `<ul class="pc-badges">${badgeList(was).map(b => `<li${badgeList(now).includes(b) ? '' : ' class="gone"'}><span>${esc(b)}</span></li>`).join('')}</ul>`,
      'ad.diet': () => `<p class="lf-ad"><span class="old">${esc(head(was))}</span><span class="new">${esc(head(now))}</span></p><p class="lf-meta">Sponsored</p>`,
      'seo.title': () => `<p class="lf-serp"><span class="old">${esc(was)}</span><span class="new">${esc(now)}</span></p><p class="lf-url">daybreak.example/bar</p>`,
      'email.subject': () => `<p class="lf-meta">Subject</p><p><span class="old">${esc(was)}</span><span class="new">${esc(now)}</span></p>`,
    }[claim]();
    return `<div class="leaf${l[1] > 0 ? ' low' : ''}" style="left:${(l[0] + 640) / 12.8}%;top:${(l[1] + 390) / 7.8}%"><span class="lf-id" title="${claim}">${lineName(claim)}</span>${body}</div>`;
  };
  $('#cgLeaves').innerHTML = LEAVES.map(([c, l]) => leaf(c, l)).join('');

  // ---------- states ----------
  undo(); // every read is done: the graph goes back, and the drawing holds both states
  const cg = $('#cg');
  let hops = chain.length - 1, timer = 0;
  const found = nice(wf.query('MATCH (:Ingredient {id: $i})-[:CARRIES]->(a:Allergen) RETURN a.id AS a', { i: chain.at(-1) })[0]?.a ?? 'milk');
  const out = () => {
    const s = cg.dataset.state;
    $('#cgOut').textContent = s === 'before' ? 'Pea protein carries no allergen.'
      : hops >= chain.length - 1 ? `One hop finds nothing. The graph finds ${found} ${chain.length - 1} hops up.`
        : hops ? `Milk not reached in ${hops} hop${hops === 1 ? '' : 's'}. The page keeps “No dairy ingredients”.` : 'One hop finds nothing.';

    // the two hop chips: the slider lights one or both, after the swap
    const n = chain.length - 1;
    $('#cgHop1').classList.toggle('on', s === 'after' && hops >= 1);
    $('#cgHop2').classList.toggle('on', s === 'after' && hops >= n);
    $('#cgHop2').textContent = `${n} hops: ${found}`;
  };
  const set = s => {
    cg.dataset.state = s;
    cg.dataset.reached = String(hops >= chain.length - 1);
    for (const el of svg.querySelectorAll('[data-step]')) el.classList.toggle('cut', +el.dataset.step > hops + 1);
    out();
  };
  // Plays once, when the graph is seen, then rests on the answer. "Play again" runs it once more.
  const play = () => { clearTimeout(timer); set('before'); timer = setTimeout(() => set('after'), 900); };
  $('#cgPause').addEventListener('click', play);
  $('#cgHops').max = chain.length - 1; $('#cgHops').value = hops; $('#cgHopsN').textContent = hops;
  $('#cgHops').addEventListener('input', ev => {
    hops = +ev.target.value; $('#cgHopsN').textContent = hops;
    clearTimeout(timer); set('after');
  });
  if (reduced || !('IntersectionObserver' in window)) { $('#cgPause').hidden = reduced; set('after'); return; }
  set('before');
  const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { seen.disconnect(); play(); } }, { threshold: 0.45 });
  seen.observe(cg);
}

// The lower bands read the graph before and after the same swap (real edits, each undone). They are drawn when the page
// is scrolled towards them, under their own name in the hood. If the hero's swap is in, it is taken out for the reads and put back.
function setupLower() {
  if (lowerDone) return;
  lowerDone = true;
  wf.act('draw the claim graph', () => {
    if (story) wf.edit(P, BACK);
    setupTabs();
    setupGraph();
    if (story) wf.edit(P, SWAP);
  });
}

if (wf) {
  setupHero();
  const near = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { near.disconnect(); setupLower(); } }, { rootMargin: '900px' });
  near.observe($('#cg'));
  near.observe($('.paths'));
}

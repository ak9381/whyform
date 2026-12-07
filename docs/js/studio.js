import { Whyform } from './engine.js';
import { DIMS, NEUTRAL, decode, renderPage, renderSurfaces } from './page.js';
import { GraphCanvas, LAYERS } from './canvas.js';

const PID = 'daybreak-bar';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nice = id => String(id).replace(/^en:/, '').replace(/-/g, ' ');
const store = {
  get taste() { try { return JSON.parse(localStorage.getItem('wf.taste')); } catch { return null; } },
  set taste(v) { localStorage.setItem('wf.taste', JSON.stringify(v)); },
  get viewer() { return localStorage.getItem('wf.viewer'); },
  set viewer(v) { localStorage.setItem('wf.viewer', v); },
};

let wf, pairs, viewers, canvas;
let taste = { ...NEUTRAL };
let viewer = 'allergy-parent';
let lastEdit = null;             // result of the last edit, for marks and the why path
let changedSet = new Set();
let oldLines = {};

async function boot() {
  const status = $('#bootStatus');
  try {
    wf = await Whyform.load({ graphUrl: 'data/graph.json', wasmUrl: 'vendor/relate/relate_bg.wasm' });
  } catch (err) {
    $('#boot').innerHTML = `<p class="boot-t">The graph did not load.</p><p class="boot-s">${esc(err.message)}. Reload the page, or run it locally with <span class="mono">python -m http.server -d docs</span>.</p>`;
    return;
  }
  const [{ n }] = wf.query('MATCH (x) RETURN count(x) AS n');
  const [{ r }] = wf.query('MATCH ()-[x]->() RETURN count(x) AS r');
  status.textContent = `${n.toLocaleString()} nodes, ${r.toLocaleString()} relationships`;
  pairs = wf.tastePairs();
  viewers = wf.viewers();
  $('#readerSelect').innerHTML = viewers.map(v => `<option value="${v.id}">${esc(v.name)}</option>`).join('');
  $('#boot').hidden = true;
  const saved = store.taste;
  if (saved) taste = { ...NEUTRAL, ...saved };
  if (store.viewer) viewer = store.viewer;
  if (!saved) startTaste();
  else if (!store.viewer) startReader();
  else openStudio();
}

// ---------- step 1: the taste test ----------
function startTaste() {
  $('#stepTaste').hidden = false; $('#stepReader').hidden = true; $('#studio').hidden = true;
  const answers = {};
  let i = 0;
  const progress = $('#tasteProgress');
  progress.innerHTML = pairs.map(() => '<li></li>').join('');
  const show = () => {
    [...progress.children].forEach((li, j) => { li.className = j < i ? 'done' : j === i ? 'now' : ''; });
    const p = pairs[i];
    $('#pairQuestion').textContent = p.question;
    const plan = wf.pagePlan(PID, viewer);
    const lines = wf.lines(PID);
    $('#pairOptions').innerHTML = p.poles.map(pole => {
      const t = { ...taste, ...answers, [p.dim]: pole.end ? 0.88 : 0.12 };
      return `<button type="button" data-end="${pole.end}" aria-label="${esc(pole.label)}">
        <div class="thumb" aria-hidden="true">${renderPage({ name: wf.productName(PID), plan, lines, k: decode(t) })}</div>
        <div class="cap"><b>${esc(pole.label)}</b><span class="mono">${esc(pole.technique)}</span></div></button>`;
    }).join('');
    $('#pairOptions').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      answers[p.dim] = +b.dataset.end ? 0.85 : 0.15;
      i += 1;
      if (i < pairs.length) show();
      else { taste = { ...NEUTRAL, ...answers }; store.taste = taste; wf.saveTaste(PID, taste); startReader(); }
    }));
    $('#pairOptions button')?.focus();
  };
  $('#tasteSkip').onclick = () => { taste = { ...NEUTRAL }; store.taste = taste; startReader(); };
  show();
}

// ---------- step 2: the reader ----------
function startReader() {
  $('#stepTaste').hidden = true; $('#stepReader').hidden = false; $('#studio').hidden = true;
  $('#readerOptions').innerHTML = viewers.map(v => {
    const top = wf.pagePlan(PID, v.id).slice(0, 3).map(s => `<li>${esc(s.question)}</li>`).join('');
    return `<button type="button" data-v="${v.id}"><b>${esc(v.name)}</b><ol>${top}</ol></button>`;
  }).join('');
  $('#readerOptions').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    viewer = b.dataset.v; store.viewer = viewer; openStudio();
  }));
  const rules = wf.query('MATCH (k:Concern) RETURN DISTINCT k.principle AS p, k.rule AS r ORDER BY p');
  $('#principleList').innerHTML = rules.map(x => `<li>${esc(x.r)}</li>`).join('') +
    '<li>No countdowns or "only 3 left" unless a real fact says so.</li>';
}

// ---------- the studio ----------
function openStudio() {
  $('#stepTaste').hidden = true; $('#stepReader').hidden = true; $('#studio').hidden = false;
  $('#readerSelect').value = viewer;
  wf.saveTaste(PID, taste);
  buildTastePanel();
  renderFacts();
  renderAll();
}

function renderAll() {
  const lines = wf.lines(PID);
  const plan = wf.pagePlan(PID, viewer);
  $('#viewPage').innerHTML = renderPage({ name: wf.productName(PID), plan, lines, k: decode(taste), changed: changedSet, old: oldLines });
  $('#surfaces').innerHTML = renderSurfaces({ name: wf.productName(PID), lines, changed: changedSet, old: oldLines });
  const n = wf.claims(PID).length;
  $('#statusLine').textContent = `${n} lines · reading order for ${viewers.find(v => v.id === viewer)?.name.toLowerCase()}`;
  if (!$('#viewGraph').hidden) drawGraph();
}

function recipeTag(id) {
  const rows = wf.query('MATCH p=(i:Ingredient {id: $i})-[:IS_A*0..8]->(a:Ingredient) WHERE a.allergens IS NOT NULL ' +
    'RETURN a.allergens AS al, length(p) AS d ORDER BY d LIMIT 1', { i: id });
  if (!rows.length) return '';
  const hop = rows[0].d ? ` (${rows[0].d} hop${rows[0].d > 1 ? 's' : ''} up)` : '';
  return `<span class="tag warn" title="Allergen found on the ingredient or an ancestor in the taxonomy">${esc(nice(rows[0].al))}${hop}</span>`;
}

function renderFacts() {
  const recipe = wf.recipe(PID);
  const changedIng = lastEdit?.change?.with || lastEdit?.change?.add;
  const row = (ing, part) => `<li class="${part ? 'in-part' : ''}${ing.id === changedIng ? ' changed' : ''}" data-id="${ing.id}" data-part="${esc(part || '')}">
    <span>${esc(ing.name)}</span>${recipeTag(ing.id)}
    <span><button type="button" data-act="swap" aria-label="Swap ${esc(ing.name)}">Swap</button><button type="button" data-act="remove" aria-label="Remove ${esc(ing.name)}">Remove</button></span></li>`;
  $('#recipe').innerHTML = recipe.map(x => x.kind === 'part'
    ? `<li class="part">${esc(x.name)}</li>${x.children.map(c => row(c, x.name)).join('')}` : row(x)).join('');
  $('#addPart').innerHTML = '<option value="">to the bar</option>' +
    recipe.filter(x => x.kind === 'part').map(x => `<option value="${esc(x.name)}">to ${esc(x.name)}</option>`).join('');
  const f = wf.facts(PID);
  const nums = [['mrp', 'MRP (₹)'], ['sale_pct', 'Sale (% off)'], ['code_pct', 'Code (% off)'], ['ship_threshold', 'Free shipping over (₹)'],
    ['ship_fee', 'Shipping fee (₹)'], ['emi_months', 'EMI months'], ['return_days', 'Return days'], ['review_count', 'Reviews'], ['rival_price', 'Rival price (₹)']];
  $('#nums').innerHTML = nums.map(([k, lab]) => `<label for="n-${k}">${lab}</label><input id="n-${k}" data-fact="${k}" type="number" min="0" value="${f[k]}">`).join('');
  $('#rivalNote').innerHTML = `${esc(f.rival_name)} at ₹${f.rival_price}. Its recipe is walked through the same taxonomy: contains ${esc((f.rival_allergens || []).map(nice).join(', ') || 'no listed allergens')}.`;
}

function doEdit(change) {
  oldLines = wf.lines(PID);
  let res;
  try { res = wf.edit(PID, change); } catch (err) { flash(err.message); return; }
  lastEdit = { ...res, change };
  changedSet = new Set(res.lines.map(l => l.claim));
  renderFacts();
  renderAll();
  renderWhy(res, change);
  if (!$('#viewGraph').hidden && res.lines[0]) rippleFor(res.lines[0], change);
}

function flash(msg) {
  const why = $('#why');
  why.innerHTML = `<h2>Why it changed</h2><p class="why-empty">${esc(msg)}</p>`;
}

// ---------- why: an Iris-like string from the change to the line ----------
const REL = { food: 'is a kind of', fact: 'feeds', claim: 'is written into' };

function stepsFor(line, change) {
  const p = line.path;
  const steps = [];
  if ('fact' in change) {
    p.forEach((k, i) => steps.push(i === p.length - 1 ? { kind: 'claim', label: k, rel: 'is written into this line' }
      : { kind: 'price', label: k, rel: i === 0 ? 'you changed it' : 'is derived from the one above' }));
  } else {
    p.forEach((k, i) => {
      if (i === 0) steps.push({ kind: 'hub', label: k === 'recipe' ? 'The recipe' : k, rel: 'you changed it' });
      else if (i === p.length - 1) steps.push({ kind: 'claim', label: k, rel: 'is rewritten' });
      else {
        const al = wf.query('MATCH (a:Ingredient {id: $i}) RETURN a.allergens AS al, a.vegan AS ve', { i: k })[0] || {};
        const rel = i === 1 ? 'now contains' : 'is a kind of';
        const carry = al.al ? `, carries ${nice(al.al)}` : al.ve === 'no' ? ', not vegan' : '';
        steps.push({ kind: 'food', label: k, rel: rel + carry });
      }
    });
  }
  return steps;
}

function renderWhy(res, change) {
  const why = $('#why');
  if (!res.lines.length) {
    why.innerHTML = `<h2>Why it changed</h2><p class="why-empty">Nothing on the page reads differently, so nothing was rewritten.
      ${res.changed_facts.length ? `Facts that moved: <span class="mono">${res.changed_facts.join(', ')}</span>.` : ''}</p>`;
    return;
  }
  const pick = res.lines.find(l => l.claim === 'faq.allergens') || res.lines[0];
  const list = res.lines.map(l => `<button class="pill small${l === pick ? ' dark' : ''}" type="button" data-claim="${l.claim}">${l.claim}</button>`).join('');
  why.innerHTML = `<h2>Why it changed</h2><div class="why-list" role="group" aria-label="Lines that changed">${list}</div>
    <div class="why-path" id="whyPath"></div>
    <div class="why-sum">${res.lines.length} line${res.lines.length > 1 ? 's' : ''} rewritten${res.untouched_approved.length ? `, approved wording kept on ${res.untouched_approved.join(', ')}` : ''}.
    ${res.lines.some(l => l.was_approved) ? ' An approved line became untrue, so it was replaced and needs a fresh approval.' : ''}
    <code>${esc(cypherFor(change))}</code></div>`;
  why.querySelectorAll('.why-list button').forEach(b => b.addEventListener('click', () => {
    why.querySelectorAll('.why-list button').forEach(x => x.classList.toggle('dark', x === b));
    const l = res.lines.find(x => x.claim === b.dataset.claim);
    drawPath(l, change);
    if (!$('#viewGraph').hidden) rippleFor(l, change);
  }));
  drawPath(pick, change);
}

function cypherFor(change) {
  if ('fact' in change) return `MATCH (s:Fact {key: '${change.fact}'})<-[:DERIVES_FROM*1..10]-(d:Fact)\nRETURN d.key`;
  const ing = change.with || change.add || change.remove;
  return `MATCH p=(:Ingredient {id: '${ing}'})-[:IS_A*0..8]->(a)\nWHERE a.allergens IS NOT NULL\nRETURN [n IN nodes(p) | n.id]`;
}

function drawPath(line, change) {
  const host = $('#whyPath');
  const steps = stepsFor(line, change);
  host.innerHTML = steps.map(s => `<div class="why-step ${s.kind}${s.kind === 'price' || s.kind === 'claim' ? ' box' : ''}">
    <span class="node" aria-hidden="true"></span><span class="lab"><span class="${s.kind === 'hub' ? '' : 'mono'}">${esc(s.label)}</span><span class="rel">${esc(s.rel)}</span></span></div>`).join('') +
    `<p class="why-line"><del>${esc(line.before ?? 'hidden')}</del><br><mark>${esc(line.after ?? 'Line removed')}</mark></p>`;
  // the string: an S-curve between successive nodes
  const nodes = [...host.querySelectorAll('.node')];
  const hb = host.getBoundingClientRect();
  const pts = nodes.map(n => { const r = n.getBoundingClientRect(); return [r.left - hb.left + r.width / 2, r.top - hb.top + r.height / 2]; });
  let d = '';
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const bend = (i % 2 ? 18 : -18);
    d += `M${x0},${y0 + 15} C${x0 + bend},${(y0 + y1) / 2} ${x1 + bend},${(y0 + y1) / 2} ${x1},${y1 - 15} `;
  }
  host.insertAdjacentHTML('afterbegin', `<svg width="100%" height="${hb.height}" aria-hidden="true"><path d="${d}"/></svg>`);
}

// ---------- graph tab ----------
function drawGraph() {
  if (!canvas) {
    canvas = new GraphCanvas($('#graphHost'), { onSelect: showNode });
    $('#legend').innerHTML = Object.entries(LAYERS).filter(([k]) => k !== 'hub' && k !== 'taste')
      .map(([k, v]) => `<span class="l-${k}">${v.name}</span>`).join('');
  }
  canvas.setData(wf.neighbourhood(PID, +$('#hops').value));
  if (lastEdit?.lines[0]) rippleFor(lastEdit.lines[0], lastEdit.change);
}

function keysFor(line, change) {
  const p = line.path;
  const keys = [];
  if ('fact' in change) {
    p.slice(0, -1).forEach(k => keys.push(`Fact|${PID}:${k}`));
  } else {
    keys.push(p[0] === 'recipe' ? `Product|${PID}` : `Part|${PID}/${p[0]}`);
    p.slice(1, -1).forEach(k => keys.push(`Ingredient|${k}`));
    keys.push(`Fact|${PID}:${line.claim.includes('allergen') || line.claim.startsWith('seo') ? 'allergens' : 'vegan'}`);
  }
  keys.push(`Claim|${PID}:${line.claim}`);
  return keys;
}
function rippleFor(line, change) { canvas?.ripple(keysFor(line, change)); }

function showNode(n, near) {
  if (!n) return;
  const props = Object.entries(n).filter(([k, v]) => !['key', 'label', 'x', 'y', 'a', 'dist', 'parent', 'layer'].includes(k) && v != null && v !== '');
  $('#nodeInfo').innerHTML = `<b>${esc(n.label)}</b> ${props.map(([k, v]) => `<span class="mono">${esc(k)}</span> ${esc(typeof v === 'object' ? JSON.stringify(v) : v)}`).join(' · ')}
    · ${near.length} neighbour${near.length === 1 ? '' : 's'}`;
}

// ---------- taste panel: a pad you drag and six sliders ----------
function buildTastePanel() {
  $('#tasteSliders').innerHTML = pairs.map(p => `<label class="slider"><span>${esc(p.poles[0].label)}</span>
    <input type="range" min="0" max="100" value="${Math.round(taste[p.dim] * 100)}" data-dim="${p.dim}" aria-label="${esc(p.question)}">
    <span>${esc(p.poles[1].label)}</span></label>`).join('');
  $('#tasteSliders').querySelectorAll('input').forEach(inp => inp.addEventListener('input', () => setTaste({ [inp.dataset.dim]: inp.value / 100 })));
  const pad = $('#pad');
  const fromEvent = ev => {
    const r = pad.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, 1 - (ev.clientY - r.top) / r.height));
    setTaste({ density: x, signal: y });
  };
  pad.addEventListener('pointerdown', ev => { pad.setPointerCapture(ev.pointerId); fromEvent(ev); });
  pad.addEventListener('pointermove', ev => { if (ev.buttons) fromEvent(ev); });
  pad.addEventListener('keydown', ev => {
    const step = 0.05, m = { ArrowLeft: ['density', -step], ArrowRight: ['density', step], ArrowUp: ['signal', step], ArrowDown: ['signal', -step] }[ev.key];
    if (m) { ev.preventDefault(); setTaste({ [m[0]]: Math.min(1, Math.max(0, taste[m[0]] + m[1])) }); }
  });
  syncTaste();
}

let tasteFrame = 0;
function setTaste(part) {
  Object.assign(taste, part);
  store.taste = taste;
  cancelAnimationFrame(tasteFrame);
  tasteFrame = requestAnimationFrame(() => { syncTaste(); renderAll(); });
}

function syncTaste() {
  $('#padDot').style.left = `${taste.density * 100}%`;
  $('#padDot').style.top = `${(1 - taste.signal) * 100}%`;
  $('#pad').setAttribute('aria-valuetext', `density ${Math.round(taste.density * 100)}, loudness ${Math.round(taste.signal * 100)}`);
  $('#tasteSliders').querySelectorAll('input').forEach(i => { i.value = Math.round(taste[i.dataset.dim] * 100); });
  const leans = wf.saveTaste(PID, taste);
  $('#techs').innerHTML = 'Leans toward ' + DIMS.map(d => `<span class="mono" title="${d}">${esc(leans[d]?.technique || '')}</span>`).join('');
}

// ---------- events ----------
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-try]');
  if (t) { doEdit(JSON.parse(t.dataset.try)); return; }
  const act = ev.target.closest('[data-act]');
  if (act) {
    const li = act.closest('li');
    const part = li.dataset.part || undefined;
    if (act.dataset.act === 'remove') doEdit({ remove: li.dataset.id, ...(part ? { part } : {}) });
    else swapInline(li, part);
  }
});

function swapInline(li, part) {
  const old = li.dataset.id;
  li.innerHTML = `<input list="ingList" aria-label="Swap ${esc(nice(old))} for" placeholder="Swap ${esc(nice(old))} for">`;
  const inp = li.querySelector('input');
  inp.focus();
  inp.addEventListener('input', () => fillList(inp.value));
  inp.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') renderFacts();
    if (ev.key === 'Enter') { ev.preventDefault(); const id = toId(inp.value); if (id) doEdit({ swap: old, with: id, ...(part ? { part } : {}) }); }
  });
  inp.addEventListener('change', () => { const id = toId(inp.value); if (id) doEdit({ swap: old, with: id, ...(part ? { part } : {}) }); });
}

function toId(v) {
  v = v.trim().toLowerCase();
  if (!v) return null;
  return v.startsWith('en:') ? v : 'en:' + v.replace(/\s+/g, '-');
}
function fillList(text) {
  $('#ingList').innerHTML = wf.searchIngredients(text || '', 12).map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
}

$('#addInput').addEventListener('input', ev => fillList(ev.target.value));
$('#addForm').addEventListener('submit', ev => {
  ev.preventDefault();
  const id = toId($('#addInput').value);
  if (!id) return;
  const part = $('#addPart').value;
  doEdit({ add: id, ...(part ? { part } : {}) });
  $('#addInput').value = '';
});
document.addEventListener('change', ev => {
  const inp = ev.target.closest('[data-fact]');
  if (inp && inp.value !== '') doEdit({ fact: inp.dataset.fact, value: +inp.value });
});
$('#readerSelect').addEventListener('change', ev => { viewer = ev.target.value; store.viewer = viewer; renderAll(); });
$('#tasteBtn').addEventListener('click', () => {
  const p = $('#tastePanel'); p.hidden = !p.hidden; $('#tasteBtn').setAttribute('aria-expanded', String(!p.hidden));
});
$('#resetBtn').addEventListener('click', () => { localStorage.removeItem('wf.taste'); localStorage.removeItem('wf.viewer'); location.reload(); });
for (const [tab, view, other, otherView] of [['#tabPage', '#viewPage', '#tabGraph', '#viewGraph'], ['#tabGraph', '#viewGraph', '#tabPage', '#viewPage']]) {
  $(tab).addEventListener('click', () => {
    $(tab).setAttribute('aria-selected', 'true'); $(other).setAttribute('aria-selected', 'false');
    $(view).hidden = false; $(otherView).hidden = true;
    if (view === '#viewGraph') drawGraph();
  });
}
document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('[data-mode]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  canvas?.setMode(b.dataset.mode);
}));
$('#hops').addEventListener('input', ev => { $('#hopsVal').textContent = ev.target.value; drawGraph(); });
$('#spacing').addEventListener('input', ev => { $('#spacingVal').textContent = `${ev.target.value}%`; canvas?.setSpacing(ev.target.value / 100); });
$('#fitBtn').addEventListener('click', () => canvas?.fit());
$('#restoreBtn').addEventListener('click', () => { $('#spacing').value = 100; $('#spacingVal').textContent = '100%'; canvas?.resetPlacements(); });

boot();

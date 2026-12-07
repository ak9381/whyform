import { Whyform } from './engine.js';
import { NEUTRAL, decode, renderPage, renderSurfaces, cleanPage as cleanHtml } from './page.js';
import { GraphCanvas, LAYERS } from './canvas.js';
import { DesignMap } from './map.js';
import { loadCatalogue, touched, facts, lines, apply, cause, allergenPath, barSets, oneHopMiss } from './catalogue.js';
import { drawRipple } from './ripple.js';
import { money } from './claims.js';
import { metaTags, sitemapXml, robotsTxt, llmsTxt, brandKit, keywords, keywordsTxt, jsonld as shipJsonld } from './shippack.js';
import { STEPS, NEXT, BECAUSE, clearStale, applied } from './journey.js';
import { lineName, nice, factName, factSteps, plainError } from './labels.js';

const PRODUCT = { us: 'daybreak-bar-us', in: 'daybreak-bar' };
const STYLE_DIMS = ['voice', 'colour', 'copy', 'texture'];         // set by sliders; density and signal come from the map
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// ?demo=whey (or the older ?demo=ghee) lands on the US whey change; it ignores and never writes saved state.
const DEMO = ['whey', 'ghee'].includes(new URLSearchParams(location.search).get('demo'));
const saved = k => { if (DEMO) return null; try { return JSON.parse(localStorage.getItem(`wf.${k}`)); } catch { return null; } };
const save = (k, v) => { if (!DEMO) try { localStorage.setItem(`wf.${k}`, JSON.stringify(v)); } catch { /* storage blocked: the journey still works */ } };

const state = {
  market: saved('market') || 'us',
  viewer: saved('viewer') || 'allergy-parent',
  style: { ...NEUTRAL, ...(saved('style') || {}) },
  pos: saved('pos'),                     // {us: [x, y], in: [x, y]}
  plan: null, design: {}, changed: new Set(), old: {}, lastEdit: null, showWhy: false,
  stories: {},                           // `${market}|${change}` -> the why panel of a chip change, shown again on a repeat press
};
let wf, pairs, viewers, map, canvas;
const pid = () => PRODUCT[state.market];

async function boot() {
  try {
    wf = await Whyform.load({ graphUrl: 'data/graph.json', wasmUrl: 'vendor/relate/relate_bg.wasm' });
  } catch (err) {
    $('#boot').innerHTML = `<p class="boot-t">The graph did not load.</p><p class="boot-s">${esc(err.message)}. Reload, or run <span class="mono">python -m http.server -d docs</span> and open localhost.</p>`;
    return;
  }
  const [{ n }] = wf.query('MATCH (x) RETURN count(x) AS n');
  const [{ r }] = wf.query('MATCH ()-[x]->() RETURN count(x) AS r');
  $('#bootStatus').textContent = `${n.toLocaleString()} nodes, ${r.toLocaleString()} relationships`;
  pairs = wf.tastePairs();
  viewers = wf.viewers();
  $('#readerSelect').innerHTML = viewers.map(v => `<option value="${v.id}">${esc(v.name)}</option>`).join('');
  $('#boot').hidden = true;
  if (DEMO) {
    state.market = 'us'; state.viewer = 'allergy-parent';
    finishTaste({}, mapInfo());
    openStudio();
    $('#tabFacts').click();
    $('#tryFirst').classList.add('pulse');
    $('#tryFirst').focus();
    return;
  }
  const step = saved('step') || 'brief';
  ({ brief: startBrief, taste: startTaste, profile: startProfile, audience: startReader }[step] || openStudio)();
}

// ---------- the journey rail ----------
let stepAt = 0;
function setStep(name) {
  const at = stepAt = STEPS.indexOf(name);
  document.querySelectorAll('.journey li').forEach((li, i) => {
    li.className = i < at ? 'done' : i === at ? 'now' : i === at + 1 && NEXT[name] ? 'next' : ''; // the next step pulses instead of a "Next:" line
    li.setAttribute('aria-current', i === at ? 'step' : 'false');
    li.title = [i === at + 1 ? NEXT[name] : '', BECAUSE[li.dataset.step] || ''].filter(Boolean).join('. '); // the graph path each step walks
  });
  const ol = $('.journey ol'), now = ol.children[at]; // on a phone the rail scrolls: keep the current step in view
  if (now) ol.scrollLeft += now.getBoundingClientRect().left - ol.getBoundingClientRect().left - 12;
  document.documentElement.style.setProperty('--rail', `${$('.journey').offsetHeight}px`); // the sticky panel starts below the rail
}
document.querySelector('.journey').addEventListener('click', ev => {
  const li = ev.target.closest('li[data-step]');
  if (!li || !['done', 'now'].includes(li.className)) return; // only steps already reached
  const go = li.dataset.step;
  if (go === 'brief') startBrief();
  else if (go === 'taste') startProfile();
  else if (go === 'audience') startReader();
  else { openStudio(); $({ design: '#tabMap', true: '#tabFacts', ship: '#tabShip' }[go]).click(); }
});

// ---------- step 1: the brief ----------
let restart = null; // the early step on screen, re-run when the market changes there
function syncPills() { document.querySelectorAll('[data-market]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.market === state.market))); }

function startBrief() {
  show('stepBrief'); setStep('brief'); save('step', 'brief'); restart = startBrief;
  const paint = () => {
    document.querySelectorAll('[data-brief-market]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.briefMarket === state.market)));
    const f = wf.facts(pid()), lines = wf.lines(pid());
    const items = wf.recipe(pid()).flatMap(r => r.kind === 'part' ? [`${r.name} (${r.children.map(c => c.name).join(', ')})`] : [r.name]);
    $('#briefCard').innerHTML = `<h2>${esc(wf.productName(pid()))}</h2>
      <p class="brief-price">${esc(lines['hero.price'])}. ${esc(lines['offer.shipping'])}.</p>
      <p><b>Recipe.</b> ${esc(items.join(', '))}.</p>
      <p><b>What the graph already knows.</b> ${esc(lines['faq.allergens'])} ${esc(lines['faq.vegan'])} Rival: ${esc(f.rival_name)}.</p>
`;
  };
  document.querySelectorAll('[data-brief-market]').forEach(b => { b.onclick = () => { state.market = b.dataset.briefMarket; save('market', state.market); syncPills(); paint(); }; });
  $('#briefNext').onclick = startTaste;
  paint();
}

// ---------- the map's geometry for the current market ----------
function mapInfo(market = state.market) {
  const model = wf.models().find(m => m.market === market);
  const points = wf.sectionMap(market);
  const load = wf.query('MATCH (l:Loading {model: $m})-[:FOR]->(t:Technique) RETURN t.id AS t, l.lx AS lx, l.ly AS ly', { m: model.id });
  const ends = key => { const s = [...load].sort((a, b) => a[key] - b[key]); return { low: s.slice(0, 3).map(x => x.t), high: s.slice(-3).reverse().map(x => x.t) }; };
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  return { model, points, axes: { x: ends('lx'), y: ends('ly') }, ext: [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] };
}

// The model's x axis runs from packed (left) to open space (right); y from quiet (bottom) to strong hierarchy (top).
function styleAt(x, y, info) {
  const [x0, x1, y0, y1] = info.ext;
  return { ...state.style, density: 1 - (x - x0) / (x1 - x0), signal: (y - y0) / (y1 - y0) };
}
function tasteWords(info) {
  const p = state.pos?.[state.market] || posFor({}, info);
  const t = styleAt(p[0], p[1], info), word = (v, a, b) => v >= 0.5 ? b : a;
  if ([...STYLE_DIMS, 'density', 'signal'].every(d => Math.abs((t[d] ?? 0.5) - 0.5) <= 0.1)) return null; // the centre reads as balanced
  return [word(t.signal, 'quiet', 'bold'), word(t.density, 'airy', 'packed'), word(t.voice, 'editorial', 'plain-spoken')];
}
function posFor(answers, info) {
  const [x0, x1, y0, y1] = info.ext;
  const d = answers.density ?? 0.5, s = answers.signal ?? 0.5;
  return [x1 - d * (x1 - x0) * 0.8 - (x1 - x0) * 0.1, y0 + s * (y1 - y0) * 0.8 + (y1 - y0) * 0.1];
}

// ---------- step 1: taste test ----------
function startTaste() {
  show('stepTaste'); setStep('taste'); save('step', 'taste'); restart = startTaste;
  const info = mapInfo();
  const answers = {};
  let i = 0;
  $('#tasteProgress').innerHTML = pairs.map(() => '<li></li>').join('');
  const plan = wf.pagePlan(pid(), state.viewer);
  const lines = wf.lines(pid()), facts = wf.facts(pid()), recipe = recipeFor();
  const next = () => {
    [...$('#tasteProgress').children].forEach((li, j) => { li.className = j < i ? 'done' : j === i ? 'now' : ''; });
    const p = pairs[i];
    $('#pairQuestion').textContent = p.question;
    $('#pairOptions').innerHTML = p.poles.map(pole => {
      const a = { ...answers, [p.dim]: pole.end ? 0.85 : 0.15 };
      const [x, y] = posFor(a, info);
      const design = wf.designAt(pid(), state.viewer, x, y, plan);
      const k = decode({ ...NEUTRAL, ...a, ...styleAt(x, y, info), ...Object.fromEntries(STYLE_DIMS.map(d => [d, a[d] ?? 0.5])) });
      return `<div class="opt" role="button" tabindex="0" data-end="${pole.end}" aria-label="${esc(pole.label)}">
        <div class="thumb" aria-hidden="true">${renderPage({ name: wf.productName(pid()), plan, lines, facts, recipe, design, k, interactive: false, showWhy: false })}</div>
        <div class="cap"><b>${esc(pole.label)}</b><span title="${esc(pole.technique)}">${esc(nice(pole.technique))}</span></div></div>`;
    }).join('');
    $('#pairOptions').querySelectorAll('.opt').forEach(o => {
      const pick = () => {
        answers[p.dim] = +o.dataset.end ? 0.85 : 0.15;
        i += 1;
        if (i < pairs.length) next(); else finishTaste(answers, info);
      };
      o.addEventListener('click', pick);
      o.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick(); } });
    });
    $('#pairOptions .opt')?.focus();
  };
  $('#tasteSkip').onclick = () => finishTaste({}, info);
  next();
}
function finishTaste(answers, info) {
  state.style = { ...NEUTRAL, ...Object.fromEntries(STYLE_DIMS.map(d => [d, answers[d] ?? 0.5])) };
  state.pos = { ...(state.pos || {}), [state.market]: posFor(answers, info) };
  save('style', state.style); save('pos', state.pos);
  wf.saveTaste(pid(), { ...state.style, density: answers.density ?? 0.5, signal: answers.signal ?? 0.5 });
  startProfile();
}

// ---------- step 2 result: the taste profile ----------
let profileMap;
function startProfile() {
  show('stepProfile'); setStep('taste'); save('step', 'profile'); restart = startProfile;
  const info = mapInfo();
  const p = state.pos?.[state.market] || posFor({}, info);
  const t = styleAt(p[0], p[1], info);
  const words = tasteWords(info);
  $('#profileTitle').textContent = words ? `You lean ${words[0]}, ${words[1]} and ${words[2]}.` : 'Your taste is balanced, right in the middle.';
  const leans = wf.saveTaste(pid(), t);
  $('#profileDims').innerHTML = pairs.map(pr => {
    const v = t[pr.dim] ?? 0.5;
    return `<li><span class="pd-q">${esc(pr.question)}</span>
      <span class="pd-bar" aria-hidden="true"><i style="left:${Math.round(v * 100)}%"></i></span>
      <span class="pd-ends"><span>${esc(pr.poles[0].label)}</span><span>${esc(pr.poles[1].label)}</span></span>
      <span class="pd-tech">${['density', 'signal'].includes(pr.dim) ? 'Set by your place on the map. ' : ''}Leans to <span title="${esc(leans[pr.dim]?.technique || '')}">${esc(nice(leans[pr.dim]?.technique || ''))}</span></span></li>`;
  }).join('');
  if (!profileMap) profileMap = new DesignMap($('#profileMap'), { onMove: (x, y) => {
    state.pos = { ...(state.pos || {}), [state.market]: [x, y] }; save('pos', state.pos);
    profileMap.strings(wf.designAt(pid(), state.viewer, x, y));
  } });
  profileMap.setData(info.points, info.axes);
  profileMap.place(p[0], p[1]);
  $('#profileRedo').onclick = startTaste;
  $('#profileNext').onclick = startReader;
}

// ---------- step 2: reader ----------
function startReader() {
  show('stepReader'); setStep('audience'); save('step', 'audience'); restart = startReader;
  $('#audienceAnalysis').hidden = true;
  $('#readerOptions').hidden = false;
  $('#readerOptions').innerHTML = viewers.map(v => {
    const top = wf.pagePlan(pid(), v.id).slice(0, 3).map(s => `<li>${esc(s.question)}${s.warning ? ' <b class="warn-dot">warning</b>' : ''}</li>`).join('');
    return `<button type="button" data-v="${v.id}"><b>${esc(v.name)}</b><ol>${top}</ol></button>`;
  }).join('');
  $('#readerOptions').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    state.viewer = b.dataset.v; save('viewer', state.viewer); analyse();
  }));
  const rules = wf.query('MATCH (k:Concern) RETURN DISTINCT k.principle AS p, k.rule AS r ORDER BY p');
  $('#principleList').innerHTML = rules.map(x => `<li>${esc(x.r)}</li>`).join('');
}

// ---------- step 3 result: what we learned about the reader ----------
function analyse() {
  const v = viewers.find(x => x.id === state.viewer);
  $('#readerSelect').value = state.viewer;
  const plan = wf.pagePlan(pid(), state.viewer);
  const avoids = wf.query('MATCH (:Viewer {id: $v})-[:AVOIDS]->(a:Allergen) RETURN a.id AS a', { v: state.viewer }).map(r => r.a);
  const warn = wf.conflicts(pid(), state.viewer);
  const max = Math.max(...plan.map(s => s.weight), 1);
  $('#readerOptions').hidden = true;
  const box = $('#audienceAnalysis'); box.hidden = false;
  box.innerHTML = `<h2>${esc(v.name)}</h2>
    <p class="an-lead">${avoids.length ? `Avoids <b>${esc(avoids.map(nice).join(', '))}</b>. ` : 'Avoids nothing in particular. '}
    ${warn.length ? `<span class="warn-dot">Today's recipe reaches ${esc(nice(warn[0].allergen))}</span> through <span title="${esc(warn[0].path.join(' → '))}">${esc(warn[0].path.map(nice).join(' → '))}</span>, so the page will open with a warning.`
      : 'Nothing in today\'s recipe conflicts with that.'}</p>
    <ol class="an-worries">${plan.map(s => `<li><div class="an-row"><b>${esc(s.question)}</b><span class="an-w" style="--w:${Math.round(s.weight / max * 100)}%"><i></i></span></div>
      <p>${esc(s.why)} <span title="${esc(s.role)}">${esc(nice(s.role))}</span></p></li>`).join('')}</ol>
    <p class="an-next">The page will lead with: <b>${esc(plan[0]?.question || '')}</b></p>
    <p class="step-actions"><button class="pill ghost" type="button" id="anBack">Pick another reader</button> <button class="pill red" type="button" id="anNext">Next: design the page</button></p>`;
  $('#anBack').onclick = startReader;
  $('#anNext').onclick = () => { save('step', 'studio'); openStudio(); };
}

function show(id) { for (const s of ['stepBrief', 'stepTaste', 'stepProfile', 'stepReader', 'studio']) $(`#${s}`).hidden = s !== id; }

// ---------- the studio ----------
function openStudio() {
  show('studio'); restart = null;
  setStep(TABS.find(([t]) => $(t).getAttribute('aria-selected') === 'true')[2]); // the rail follows the open tab
  scrollTo(0, 0);
  $('#readerSelect').value = state.viewer;
  syncPills();
  catLabel();
  const [tryEdit, tryText] = state.market === 'us' ? [{ swap: 'en:pea-protein', with: 'en:whey-protein-isolate' }, 'Pea protein to whey']
    : [{ swap: 'en:coconut-oil', with: 'en:ghee' }, 'Coconut oil to ghee'];
  $('#tryFirst').dataset.try = JSON.stringify(tryEdit); $('#tryFirst').textContent = tryText;
  buildSliders();
  setupMap();
  refreshPlan();
  renderFacts();
}

function setupMap() {
  const info = mapInfo();
  state.info = info;
  if (!map) map = new DesignMap($('#mapHost'), { onMove: (x, y) => schedule(x, y) });
  map.setData(info.points, info.axes);
  const m = info.model;
  $('#modelCard').innerHTML = `<b class="mono">${esc(m.id)}</b>, our own model: a ${esc(m.kind)}, trained on ${esc(m.trained_on)}.
    On held-out sections it rebuilds a section's techniques with ${Math.round(m.heldout * 100)}% less error than guessing the average section.
    Sites are sources of page structure only: no copy or images are used, and there is no affiliation.`;
  const p = state.pos?.[state.market] || posFor({}, info);
  map.place(p[0], p[1], { emit: false });
  schedule(p[0], p[1]);
}

let frame = 0, pending = null;
function schedule(x, y) {
  pending = [x, y];
  if (frame) return;
  frame = requestAnimationFrame(() => { frame = 0; const [a, b] = pending; draw(a, b); });
}

// Each map cell is computed by Relate once per plan; revisits are instant.
const cache = new Map();
let planVersion = 0;
const CELL = 0.03;
function designFor(x, y) {
  const key = `${pid()}|${state.viewer}|${planVersion}|${Math.round(x / CELL)}|${Math.round(y / CELL)}`;
  if (cache.has(key)) return [cache.get(key), true];
  const d = wf.designAt(pid(), state.viewer, Math.round(x / CELL) * CELL, Math.round(y / CELL) * CELL, state.plan);
  if (cache.size > 4000) cache.clear();
  cache.set(key, d);
  return [d, false];
}

function draw(x, y) {
  const t0 = performance.now();
  const [design, cached] = designFor(x, y);
  state.design = design;
  const t1 = performance.now();
  const k = decode(styleAt(x, y, state.info));
  const lines = wf.lines(pid());
  $('#viewPage').innerHTML = renderPage({ name: wf.productName(pid()), plan: state.plan, lines, facts: wf.facts(pid()), recipe: recipeFor(),
    design: state.design, k, changed: state.changed, old: state.old, showWhy: state.showWhy });
  $('#surfaces').innerHTML = renderSurfaces({ lines, changed: state.changed, old: state.old });
  map.strings(state.design);
  const t2 = performance.now();
  $('#latency').textContent = cached
    ? `${Object.keys(state.design).length} slots, cached`
    : `${Object.keys(state.design).length} slots, ${(t1 - t0).toFixed(0)} ms in Relate`;
  state.pos = { ...(state.pos || {}), [state.market]: [x, y] };
  save('pos', state.pos);
}

function refreshPlan() {
  state.plan = wf.pagePlan(pid(), state.viewer);
  planVersion += 1;
  const p = state.pos?.[state.market] || posFor({}, state.info);
  draw(p[0], p[1]);
}

function recipeFor() {
  return wf.recipe(pid()).map(r => {
    if (r.kind === 'part') return r;
    const a = allergenOf(r.id);
    if (a) return { ...r, note: `Contains ${a.label}` };
    const up = wf.query('MATCH (:Ingredient {id: $i})-[:IS_A]->(p:Ingredient) RETURN p.id AS p LIMIT 1', { i: r.id })[0];
    return { ...r, note: up ? `A kind of ${nice(up.p)}` : 'No allergen in the taxonomy' };
  });
}

function allergenOf(id) {
  const rows = wf.query('MATCH p=(i:Ingredient {id: $i})-[:IS_A*0..8]->(a:Ingredient) WHERE a.allergens IS NOT NULL ' +
    'RETURN a.allergens AS al, length(p) AS d ORDER BY d LIMIT 1', { i: id });
  if (!rows.length) return null;
  return { label: `${nice(rows[0].al)}${rows[0].d ? `, ${rows[0].d} hop${rows[0].d > 1 ? 's' : ''} up the taxonomy` : ''}`, hops: rows[0].d };
}

// ---------- style sliders (voice, colour, copy, finish); the map sets density and loudness ----------
function buildSliders() {
  $('#tasteSliders').innerHTML = pairs.filter(p => STYLE_DIMS.includes(p.dim)).map(p => `<label class="slider"><span>${esc(p.poles[0].label)}</span>
    <input type="range" min="0" max="100" value="${Math.round(state.style[p.dim] * 100)}" data-dim="${p.dim}" aria-label="${esc(p.question)}">
    <span>${esc(p.poles[1].label)}</span></label>`).join('');
  $('#tasteSliders').querySelectorAll('input').forEach(inp => inp.addEventListener('input', () => {
    state.style[inp.dataset.dim] = inp.value / 100;
    save('style', state.style);
    const [x, y] = state.pos[state.market];
    schedule(x, y);
  }));
}

// ---------- facts ----------
function renderFacts() {
  const recipe = wf.recipe(pid());
  const changedIng = state.lastEdit?.change?.with || state.lastEdit?.change?.add;
  const row = (ing, part) => {
    const a = allergenOf(ing.id);
    return `<li class="${part ? 'in-part' : ''}${ing.id === changedIng ? ' changed' : ''}" data-id="${ing.id}" data-part="${esc(part || '')}">
    <span>${esc(ing.name)}</span>${a ? `<span class="tag warn" title="Found on the ingredient or an ancestor in the taxonomy">${esc(a.label)}</span>` : '<span></span>'}
    <span><button type="button" data-act="swap" aria-label="Swap ${esc(ing.name)}">Swap</button><button type="button" data-act="remove" aria-label="Remove ${esc(ing.name)}">Remove</button></span></li>`;
  };
  $('#recipe').innerHTML = recipe.map(x => x.kind === 'part'
    ? `<li class="part">${esc(x.name)}</li>${x.children.map(c => row(c, x.name)).join('')}` : row(x)).join('');
  $('#addPart').innerHTML = '<option value="">to the bar</option>' +
    recipe.filter(x => x.kind === 'part').map(x => `<option value="${esc(x.name)}">to ${esc(x.name)}</option>`).join('');
  const f = wf.facts(pid());
  const cur = state.market === 'us' ? '$' : '₹';
  const nums = [['mrp', state.market === 'us' ? 'List price ($)' : 'MRP (₹)'], ['sale_pct', 'Sale (% off)'], ['code_pct', 'Code (% off)'],
    ['ship_threshold', `Free shipping over (${cur})`], ['ship_fee', `Shipping fee (${cur})`], ['emi_months', state.market === 'us' ? 'Payments' : 'EMI months'],
    ['return_days', 'Return days'], ['review_count', 'Reviews'], ['rival_price', `Rival price (${cur})`]];
  $('#nums').innerHTML = nums.map(([k, lab]) => `<label for="n-${k}">${lab}</label><input id="n-${k}" data-fact="${k}" type="number" min="0" step="${['emi_months', 'return_days', 'review_count'].includes(k) ? 1 : 'any'}" value="${f[k]}">`).join('');
  $('#rivalNote').innerHTML = `${esc(f.rival_name)} at ${esc(money(f, f.rival_price))}. Its recipe is walked through the same taxonomy: contains ${esc((f.rival_allergens || []).map(nice).join(', ') || 'no listed allergens')}.`;
}

function doEdit(change) {
  if (change.value === 'low') change = { ...change, value: Math.round(wf.facts(pid()).mrp * 0.75) };
  state.old = wf.lines(pid());
  const before = wf.conflicts(pid(), state.viewer, 0);
  let res;
  try { res = wf.edit(pid(), change); } catch (err) { whyShell('Not changed', `<p class="why-empty">${esc(plainError(err.message))}</p>`); renderFacts(); return; } // inputs show the stored values again
  state.lastEdit = { ...res, change };
  state.changed = new Set(res.lines.map(l => l.claim));
  const planBefore = state.plan.map(s => s.concern);
  refreshPlan();
  renderFacts();
  const ctx = { planBefore, oneHop: before, deep: wf.conflicts(pid(), state.viewer), oneHopAfter: wf.conflicts(pid(), state.viewer, 0) };
  state.stories[`${state.market}|${JSON.stringify(change)}`] = [res, change, ctx];
  renderWhy(res, change, ctx);
  if (!$('#viewGraph').hidden && res.lines[0]) rippleFor(res.lines[0], change);
}

// Every why panel: a one-line summary, Close, then the body.
function whyShell(sum, body, more = '') {
  const why = $('#why'); why.hidden = false;
  why.innerHTML = `<div class="why-head"><p class="why-sum">${sum}</p><span>${more}<button class="pill small ghost" type="button" id="whyClose">Close</button></span></div>${body}`;
  $('#whyClose').onclick = () => {
    why.hidden = true; state.changed = new Set(); const [x, y] = state.pos[state.market]; draw(x, y);
    $('#tryFirst').focus();
  };
}

// ---------- why: an Iris-like string, plus the depth flip ----------
function stepsFor(line, change) {
  const p = line.path, steps = [];
  if ('fact' in change) {
    p.forEach((k, i) => steps.push(i === p.length - 1 ? { kind: 'claim', label: lineName(k), id: k, rel: 'rewritten' }
      : { kind: 'price', ...factSteps(p.slice(0, -1))[i] }));
  } else {
    p.forEach((k, i) => {
      if (i === 0) steps.push({ kind: 'hub', label: k === 'recipe' ? 'The recipe' : k, rel: 'changed' });
      else if (i === p.length - 1) steps.push({ kind: 'claim', label: lineName(k), id: k, rel: 'rewritten' });
      else {
        const a = wf.query('MATCH (a:Ingredient {id: $i}) RETURN a.allergens AS al, a.vegan AS ve', { i: k })[0] || {};
        steps.push({ kind: 'food', label: nice(k), id: k, rel: (i === 1 ? 'now contains' : 'a kind of') + (a.al ? `, carries ${nice(a.al)}` : a.ve === 'no' ? ', not vegan' : '') });
      }
    });
  }
  return steps;
}

function renderWhy(res, change, ctx) {
  const why = $('#why');
  const up = ctx.deep[0]?.path.length - 1;
  const flip = !('fact' in change) && ctx.deep.length && !ctx.oneHopAfter.length
    ? `<p class="flip"><span>One hop finds nothing.</span><span>The graph finds ${esc(nice(ctx.deep[0].allergen))} ${up} hop${up === 1 ? '' : 's'} up.</span></p>` : '';
  const moved = ctx.planBefore.join() !== state.plan.map(s => s.concern).join()
    ? `<p class="moved">Now leads with the ${esc(state.plan[0]?.concern)} answer</p>` : '';
  if (!res.lines.length) {
    whyShell('No line reads differently', `${flip}${moved}${res.changed_facts.length ? `<p class="why-empty">Moved: ${esc(res.changed_facts.map(factName).join(', '))}.</p>` : ''}`);
    return;
  }
  const pick = res.lines.find(l => l.claim === 'faq.allergens') || res.lines[0];
  const kept = res.untouched_approved.length, n = res.lines.length;
  const untrue = res.lines.filter(l => l.was_approved).map(l => lineName(l.claim));
  whyShell(`${n} line${n > 1 ? 's' : ''} rewritten.${kept ? ` ${kept} approved line${kept > 1 ? 's' : ''} kept.` : ''}`, `${flip}${moved}
    <div class="why-list" id="whyList" role="group" aria-label="Lines that changed" hidden>${res.lines.map(l => `<button class="pill small${l === pick ? ' dark' : ''}" type="button" data-claim="${l.claim}" title="${l.claim}">${esc(lineName(l.claim))}</button>`).join('')}</div>
    <div class="why-path" id="whyPath"></div>
    ${untrue.length ? `<p class="why-note">Approved, now untrue: ${esc(untrue.join(', '))}.</p>` : ''}`,
    '<button class="pill small ghost" type="button" id="whyMore" aria-expanded="false" aria-controls="whyList">Show lines</button> ');
  why.querySelectorAll('.why-list button').forEach(b => b.addEventListener('click', () => {
    why.querySelectorAll('.why-list button').forEach(x => x.classList.toggle('dark', x === b));
    const l = res.lines.find(x => x.claim === b.dataset.claim);
    drawPath(l, change);
    if (!$('#viewGraph').hidden) rippleFor(l, change);
  }));
  $('#whyMore').onclick = ev => {
    const open = $('#whyList').hidden; $('#whyList').hidden = !open;
    ev.currentTarget.setAttribute('aria-expanded', String(open)); ev.currentTarget.textContent = open ? 'Hide lines' : 'Show lines';
  };
  drawPath(pick, change);
}

function drawPath(line, change) {
  const host = $('#whyPath');
  host.innerHTML = stepsFor(line, change).map(s => `<div class="why-step ${s.kind}${s.kind === 'price' || s.kind === 'claim' ? ' box' : ''}">
    <span class="node" aria-hidden="true"></span><span class="lab"><span class="${s.kind === 'food' ? 'mono' : ''}"${s.id ? ` title="${esc(s.id)}"` : ''}>${esc(s.label)}</span><span class="rel">${esc(s.rel)}</span></span></div>`).join('') +
    `<p class="why-line"><del>${esc(line.before ?? 'hidden')}</del><br><mark>${esc(line.after ?? 'Line removed')}</mark></p>`;
  const nodes = [...host.querySelectorAll('.node')];
  const hb = host.getBoundingClientRect();
  const pts = nodes.map(n => { const r = n.getBoundingClientRect(); return [r.left - hb.left + r.width / 2, r.top - hb.top + r.height / 2]; });
  let d = '';
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const bend = i % 2 ? 18 : -18;
    d += `M${x0},${y0 + 15} C${x0 + bend},${(y0 + y1) / 2} ${x1 + bend},${(y0 + y1) / 2} ${x1},${y1 - 15} `;
  }
  host.insertAdjacentHTML('afterbegin', `<svg width="100%" height="${hb.height}" aria-hidden="true"><path d="${d}"/></svg>`);
}

// ---------- graph tab ----------
function drawGraph() {
  if (!canvas) {
    canvas = new GraphCanvas($('#graphHost'), { onSelect: showNode });
    $('#legendPath').textContent = BECAUSE.true;
    $('#legend').innerHTML = Object.entries(LAYERS).filter(([k]) => k !== 'hub' && k !== 'taste').map(([k, v]) => `<span class="l-${k}">${v.name}</span>`).join('');
  }
  canvas.setData(wf.neighbourhood(pid(), +$('#hops').value));
  if (state.lastEdit?.lines[0]) rippleFor(state.lastEdit.lines[0], state.lastEdit.change);
}
function keysFor(line, change) {
  const p = line.path, keys = [], P = pid();
  if ('fact' in change) p.slice(0, -1).forEach(k => keys.push(`Fact|${P}:${k}`));
  else {
    keys.push(p[0] === 'recipe' ? `Product|${P}` : `Part|${P}/${p[0]}`);
    p.slice(1, -1).forEach(k => keys.push(`Ingredient|${k}`));
    keys.push(`Fact|${P}:${/allergen|seo|badges|diet/.test(line.claim) ? 'allergens' : 'vegan'}`);
  }
  keys.push(`Claim|${P}:${line.claim}`);
  return keys;
}
function rippleFor(line, change) { canvas?.ripple(keysFor(line, change)); }
function showNode(n, near) {
  if (!n) return;
  const props = Object.entries(n).filter(([k, v]) => !['key', 'label', 'x', 'y', 'a', 'dist', 'parent', 'layer'].includes(k) && v != null && v !== '');
  $('#nodeInfo').innerHTML = `<b>${esc(n.label)}</b> ${props.map(([k, v]) => `<span class="mono">${esc(k)}</span> ${esc(typeof v === 'object' ? JSON.stringify(v) : v)}`).join(' · ')} · ${near.length} neighbour${near.length === 1 ? '' : 's'}`;
}

// ---------- one supplier change across the real catalogue ----------
let cat, catLoad, catBusy = false; // loaded on the first press, never at boot; one load even if presses overlap
let runId = 0; // bumped when the market or reader changes; a slower result from before is dropped
// The catalogue story is the US one (pea protein to whey), so India labels it as the US example.
function catLabel() {
  const part = cat ? cat.data.demo.part.replace(/^en:/, '') : 'pea-protein', n = cat ? cat.data.n.toLocaleString('en-US') : '1,000';
  $('#catBtn').textContent = `${state.market === 'us' ? 'Same switch' : 'US example'} across ${n} real bars`;
  $('#catBtn').title = `A shared ${part} supplier switches to ${cat ? bare(cat.data.demo.with) : 'whey-protein-isolate'}`;
}
function clearOutputs() { runId += 1; clearStale($); } // a slower result from before is dropped too
function loadCat() {
  catLoad ??= (async () => {
    const data = await (await fetch('data/catalogue.json')).json();
    loadCatalogue(wf, data, [data.demo.part]);
    const index = new Map(data.products.map(([code, name], i) => ['off:' + code, [i, name]]));
    cat = { data, index, change: { part: `supplier/${data.demo.part}`, swap: data.demo.part, with: data.demo.with } };
    catLabel();
  })(); // a failed load keeps its rejection: products may be half in the graph, so it is not loaded twice
  return catLoad;
}
const bare = id => id.replace(/^[a-z]+:/, ''); // en:, fr:, off:
// The cause, drawn: the bar (by its Open Food Facts code, never its brand) <- the supplier <- the new ingredient -> ... -> the allergen.
function causeHtml(path, why) {
  const [, part, bar] = path, up = why ? why.path.slice(1) : [];
  const nodes = [['rect teal', bar, `bar ${bare(bar)}`], ['rect teal', part, `${nice(part.replace(/^supplier\//, ''))} supplier`],
    ...[['circle teal', path[0]], ...up.map(id => ['circle plum', id]), ...(why ? why.allergens.split(',').map(a => ['circle ochre', a.trim()]) : [])]
      .map(([cls, id]) => [cls, id, nice(id)])];
  return nodes.map(([cls, id, text]) => `<li class="${cls}"><i aria-hidden="true"></i><span class="mono" title="${esc(id)}">${esc(text)}</span></li>`).join('');
}
async function runCatalogue() {
  const btn = $('#catBtn');
  if (catBusy) return;
  catBusy = true; btn.setAttribute('aria-busy', 'true'); // not disabled, so keyboard focus stays on the button
  try {
    const my = runId;
    if (!cat) $('#catCount').textContent = 'Loading real bars...';
    try { await loadCat(); } catch (err) { $('#catCount').textContent = `The catalogue did not load: ${err.message}. Reload to try again.`; return; }
    if (my !== runId) return; // the market or reader changed while the bars loaded
    const { data, index, change } = cat;
    const text = (f, p) => lines(f[p], index.get(p)[1]);
    let hit, old, after, ms, path = [], why = null;
    try {
      old = facts(wf, touched(wf, change));
      const t0 = performance.now();
      const undo = apply(wf, change);
      try {
        hit = touched(wf, change);
        const now = facts(wf, hit);
        after = Object.fromEntries(hit.map(p => [p, text(now, p)]));
        ms = performance.now() - t0;
        if (hit.length) { path = cause(wf, change, hit[0]); why = allergenPath(wf, change.with); } // read while the switch is applied
      } finally {
        apply(wf, undo); // the switch is a preview: the graph always goes back
      }
    } catch (err) { $('#catCount').textContent = `The switch did not run: ${err.message}`; return; }
    let rewritten = 0;
    for (const p of hit) { const was = text(old, p); for (const k in after[p]) if (after[p][k] !== was[k]) rewritten++; }
    $('#catCount').textContent = `${hit.length} of ${data.n.toLocaleString('en-US')} bars touched · ${rewritten} lines rewritten · ${Math.round(ms)} ms`;
    $('#catPath').innerHTML = path.length ? causeHtml(path, why) : '';
    drawRipple($('#catRipple'), data.n, hit.map(p => index.get(p)[0]));
  } finally {
    catBusy = false; btn.removeAttribute('aria-busy');
  }
}
$('#catBtn').addEventListener('click', runCatalogue);

// ---------- open a real bar: its label, one hop and the graph walk, side by side (by code, never by name) ----------
const tagList = xs => xs.length ? `<ul>${xs.map(a => `<li title="${esc(a)}">${esc(nice(a))}</li>`).join('')}</ul>` : '<p>None</p>';
function showBar(bar, sets = barSets(wf, bar)) {
  const [code, , recipe] = bar, { declared, oneHop, walk } = sets;
  const paths = walk.filter(a => !oneHop.includes(a)).map(a => {
    const p = recipe.map(i => allergenPath(wf, i)).find(p => p && p.allergens.split(',').map(x => x.trim()).includes(a));
    return [`${p.path.join(' -> ')} -> ${a}`, `${nice(a)}: ${p.path.map(nice).join(' -> ')}`];
  });
  const all = Object.entries(lines(facts(wf, ['off:' + code])['off:' + code], `Bar ${code}`));
  const drafts = all.filter(([, v]) => v && !v.endsWith('[]')); // no text, or a JSON-LD list with nothing in it
  $('#barOut').innerHTML = `<h4>Bar <span class="mono">${esc(code)}</span></h4>`
    + `<div class="bar-cols">${[['Label', declared], ['One hop', oneHop], ['Graph walk', walk]]
      .map(([h, xs]) => `<div><h4>${h}</h4>${tagList(xs)}</div>`).join('')}</div>`
    + (paths.length ? `<ul class="bar-paths">${paths.map(([id, p]) => `<li class="mono" title="${esc(id)}">${esc(p)}</li>`).join('')}</ul>` : '')
    + `<details><summary>${drafts.length} draft lines for this bar</summary><ol>${drafts
      .map(([k, v]) => `<li><b title="${esc(k)}">${esc(lineName(k))}</b> ${esc(v)}</li>`).join('')}</ol></details>`;
}
async function barData() {
  try { await loadCat(); return cat.data; } catch (err) { $('#barOut').textContent = `The bars did not load: ${err.message}. Reload to try again.`; return null; }
}
$('#barSearch').addEventListener('input', async ev => {
  const raw = ev.target.value, q = raw.trim().toLowerCase().replace(/\s+/g, '-');
  if (!q) { $('#barList').innerHTML = raw ? '<li>Type a code or an ingredient.</li>' : ''; return; }
  const data = await barData();
  if (!data || ev.target.value !== raw) return; // a newer keystroke owns the list
  const hits = data.products.filter(([code, , recipe]) => code.includes(q) || recipe.some(i => bare(i).includes(q)))
    .sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(0, 8);
  $('#barList').innerHTML = hits.length ? hits.map(([code, , recipe]) =>
    `<li><button type="button" data-bar="${esc(code)}"><span class="mono">${esc(code)}</span> ${esc([...recipe].sort((a, b) => bare(b).includes(q) - bare(a).includes(q)).slice(0, 3).map(nice).join(', '))}</button></li>`).join('')
    : '<li>No bar matches.</li>';
});
$('#barList').addEventListener('click', ev => {
  const b = ev.target.closest('[data-bar]');
  if (b) showBar(cat.data.products.find(p => p[0] === b.dataset.bar));
});
$('#barMiss').addEventListener('click', async () => {
  const my = runId;
  if (!await barData() || my !== runId) return;
  const hit = oneHopMiss(wf, cat.data.products);
  if (hit) showBar(...hit); else $('#barOut').textContent = 'No bar here has that gap.';
});

// ---------- events ----------
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-try]');
  if (t) {
    const change = JSON.parse(t.dataset.try);
    if (applied(wf.recipe(pid()), change)) { // already in, even after a market round trip or another change: show its story again
      const story = state.stories[`${state.market}|${t.dataset.try}`];
      if (story) renderWhy(...story); else whyShell('Already switched', '<p class="why-empty">Start over to undo.</p>');
      return;
    }
    doEdit(change); return;
  }
  const act = ev.target.closest('[data-act]');
  if (act) {
    const li = act.closest('li'), part = li.dataset.part || undefined;
    if (act.dataset.act === 'remove') doEdit({ remove: li.dataset.id, ...(part ? { part } : {}) });
    else swapInline(li, part);
  }
  const mk = ev.target.closest('[data-market]');
  if (mk && wf && mk.dataset.market !== state.market) {
    state.market = mk.dataset.market; save('market', state.market);
    state.changed = new Set(); state.old = {}; state.lastEdit = null; $('#why').hidden = true;
    clearOutputs();
    if (restart) { syncPills(); restart(); return; } // an early step stays on its step
    openStudio();
    if (!$('#viewGraph').hidden) drawGraph();
    if (!$('#viewShip').hidden) renderShip();
  }
});
function swapInline(li, part) {
  const old = li.dataset.id;
  li.innerHTML = `<input list="ingList" aria-label="Swap ${esc(nice(old))} for" placeholder="Swap ${esc(nice(old))} for">`;
  const inp = li.querySelector('input');
  inp.focus();
  const go = () => { const id = toId(inp.value); if (id) doEdit({ swap: old, with: id, ...(part ? { part } : {}) }); };
  inp.addEventListener('input', () => fillList(inp.value));
  inp.addEventListener('keydown', ev => { if (ev.key === 'Escape') renderFacts(); if (ev.key === 'Enter') { ev.preventDefault(); go(); } });
  inp.addEventListener('change', go);
}
const toId = v => { v = v.trim().toLowerCase(); return v ? (v.startsWith('en:') ? v : 'en:' + v.replace(/\s+/g, '-')) : null; };
const fillList = text => { $('#ingList').innerHTML = wf.searchIngredients(text || '', 12).map(x => `<option value="${esc(x.id.startsWith('en:') ? nice(x.id) : x.id)}">${esc(x.name)}</option>`).join(''); };
$('#addInput').addEventListener('input', ev => fillList(ev.target.value));
$('#addForm').addEventListener('submit', ev => {
  ev.preventDefault();
  const id = toId($('#addInput').value); if (!id) return;
  const part = $('#addPart').value;
  doEdit({ add: id, ...(part ? { part } : {}) });
  $('#addInput').value = '';
});
document.addEventListener('change', ev => {
  const inp = ev.target.closest('[data-fact]');
  if (inp && inp.value !== '') doEdit({ fact: inp.dataset.fact, value: +inp.value });
});
$('#readerSelect').addEventListener('change', ev => {
  state.viewer = ev.target.value; save('viewer', state.viewer); clearOutputs(); $('#why').hidden = true;
  if ($('#studio').hidden) { if (!$('#audienceAnalysis').hidden) analyse(); return; } // no page yet to replan
  refreshPlan();
  if (!$('#viewShip').hidden) renderShip();
});
$('#resetBtn').addEventListener('click', () => {
  if (!DEMO) try { for (const k of ['style', 'viewer', 'pos', 'market', 'step']) localStorage.removeItem(`wf.${k}`); } catch { /* storage blocked */ } // demo never touches a saved journey
  location.replace(location.pathname);
});
const TABS = [['#tabMap', '#viewMap', 'design'], ['#tabFacts', '#viewFacts', 'true'], ['#tabGraph', '#viewGraph', 'true'], ['#tabShip', '#viewShip', 'ship']];
for (const [tab, view, step] of TABS) {
  $(tab).addEventListener('click', () => {
    for (const [t, v] of TABS) { $(t).setAttribute('aria-selected', String(t === tab)); $(v).hidden = v !== view; }
    setStep(step);
    if (view === '#viewGraph') drawGraph();
    if (view === '#viewShip') renderShip();
  });
}

// ---------- step 6: ship ----------
function download(name, type, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const SHIP_URL = 'https://example.com/daybreak-bar';
const jsonld = () => shipJsonld(wf.facts(pid()), wf.productName(pid()), state.market);
function shipUrl() {
  const v = $('#shipUrl')?.value.trim();
  try { return /^https?:$/.test(new URL(v).protocol) ? v : SHIP_URL; } catch { return SHIP_URL; }
}
function shipKit() {
  const p = state.pos?.[state.market] || posFor({}, state.info);
  return brandKit(decode(styleAt(p[0], p[1], state.info)), wf.productName(pid()));
}
function cleanPage() {
  const p = state.pos?.[state.market] || posFor({}, state.info);
  return cleanHtml({ name: wf.productName(pid()), plan: state.plan, lines: wf.lines(pid()), facts: wf.facts(pid()), recipe: recipeFor(),
    design: state.design, k: decode(styleAt(p[0], p[1], state.info)) });
}
async function pageHtml() {
  const css = await fetch('css/whyform.css').then(r => { if (!r.ok) throw new Error(`css/whyform.css: HTTP ${r.status}`); return r.text(); });
  const l = wf.lines(pid());
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${metaTags(l, wf.facts(pid()), state.market, wf.productName(pid()), shipUrl())}
<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif&family=Public+Sans:wght@400..800&display=swap" rel="stylesheet">
<script type="application/ld+json">${jsonld()}<\/script><style>${css}body{padding:24px}</style></head>
<body>${cleanPage()}</body></html>`;
}
function renderShip() {
  const l = wf.lines(pid()), f = wf.facts(pid()), name = wf.productName(pid());
  const copy = `Ad: ${l['ad.diet'] || ''}\nAd: ${l['ad.price'] || ''}\nGoogle title: ${l['seo.title']}\nGoogle description: ${l['seo.description']}\nAnswer engines: ${l['aeo.answer']}\nEmail subject: ${l['email.subject']}\n`;
  const mcp = JSON.stringify({ mcpServers: { whyform: { command: 'python', args: ['-m', 'whyform.mcp'], cwd: '/path/to/whyform' } } }, null, 2);
  const kit = shipKit(), url = shipUrl();
  const { wordmarkSvg, ...brand } = kit;
  const kw = keywordsTxt(keywords(wf, pid()));
  const swatches = Object.entries(kit.palette).map(([n, c]) => `<span class="ship-sw" style="background:${c}" title="${n} ${c}"></span>`).join('');
  const row = (file, what, preview = '') => `<li class="ship-row"><div><b>${file}</b><p>${what}</p>${preview}</div>
    <button class="pill small" type="button" data-dl="${file}">Download</button></li>`;
  const files = {
    'page.html': ['text/html', pageHtml],
    'schema.json': ['application/ld+json', jsonld],
    'copy.txt': ['text/plain', () => copy],
    'sitemap.xml': ['application/xml', () => sitemapXml(url)],
    'robots.txt': ['text/plain', () => robotsTxt(url)],
    'llms.txt': ['text/plain', () => llmsTxt(l, f, name)],
    'brand.json': ['application/json', () => JSON.stringify(brand, null, 2)],
    'wordmark.svg': ['image/svg+xml', () => wordmarkSvg],
    'keywords.txt': ['text/plain', () => kw],
  };
  $('#ship').innerHTML = `
    <label class="ship-url">Page address <input id="shipUrl" type="url" value="${esc(url)}" spellcheck="false"></label>
    <ul class="ship-list">
    ${row('page.html', 'One HTML file in your current design and wording, with search and social tags and the product schema inside.')}
    ${row('schema.json', 'Product schema for search engines.', `<pre class="sf-code">${esc(jsonld())}</pre>`)}
    ${row('copy.txt', 'Ads, search and email copy.', `<pre class="sf-code">${esc(copy)}</pre>`)}
    ${row('sitemap.xml', 'One entry for the page address, dated today.')}
    ${row('robots.txt', 'Lets every crawler in and points to the sitemap.')}
    ${row('llms.txt', 'A plain summary for answer engines: allergens, price and returns.', `<pre class="sf-code">${esc(llmsTxt(l, f, name))}</pre>`)}
    ${row('brand.json', `Palette, type and voice from your taste. Display face: ${esc(kit.type.display)}.`, `<div class="ship-sws">${swatches}</div>`)}
    ${row('wordmark.svg', 'The product name in your display face and brand colour.', `<div class="ship-wm">${wordmarkSvg}</div>`)}
    ${row('keywords.txt', 'Search phrases taken from the facts and the reader worries. Search volumes not measured.', `<pre class="sf-code">${esc(kw)}</pre>`)}
    </ul>
    <div class="ship-item"><b>Hand it to an agent</b><p>Run Whyform as an MCP server so a coding agent can grow the page through the same graph.</p><pre class="sf-code">${esc(mcp)}</pre></div>`;
  $('#shipUrl').onchange = () => { renderShip(); $('#shipUrl').focus(); }; // the rerender replaces the input
  $('#ship').querySelectorAll('[data-dl]').forEach(b => b.onclick = async () => {
    const [type, make] = files[b.dataset.dl];
    try { download(b.dataset.dl, type, await make()); } catch (err) { b.textContent = 'Failed, try again'; b.title = err.message; }
  });
}
document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('[data-mode]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  canvas?.setMode(b.dataset.mode);
}));
$('#hops').addEventListener('input', ev => { $('#hopsVal').textContent = ev.target.value; drawGraph(); });
$('#spacing').addEventListener('input', ev => { $('#spacingVal').textContent = `${ev.target.value}%`; canvas?.setSpacing(ev.target.value / 100); });
$('#srcBtn').addEventListener('click', ev => {
  state.showWhy = !state.showWhy;
  ev.currentTarget.setAttribute('aria-pressed', String(state.showWhy));
  const [x, y] = state.pos[state.market]; draw(x, y);
});
const pop = $('.pop'); // the ? under the map: Escape or a click outside closes it
pop.addEventListener('keydown', ev => { if (ev.key === 'Escape' && pop.open) { pop.open = false; pop.querySelector('summary').focus(); } });
document.addEventListener('click', ev => { if (pop.open && !pop.contains(ev.target)) pop.open = false; });
$('#fitBtn').addEventListener('click', () => canvas?.fit());
$('#restoreBtn').addEventListener('click', () => { $('#spacing').value = 100; $('#spacingVal').textContent = '100%'; canvas?.resetPlacements(); });

boot();

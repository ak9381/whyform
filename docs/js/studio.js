import { Whyform, checkFact, NAME_MAX, OWN, OWN_MAX } from './engine.js';
import { putGraph, takeGraph } from './handoff.js';
import { adParts, chars, HEADLINE, DESCRIPTION } from './claims.js';
import { NEUTRAL, decode, renderPage, renderSurfaces, barSvg, cleanPage as cleanHtml } from './page.js';
import { icon } from './icons.js';
import { GraphCanvas, LAYERS } from './canvas.js';
import { DesignMap } from './map.js';
import { SmartCanvas } from './smart.js';
import { hoodCore } from './hood.js';
import { loadModel, modelView, modelPhrase } from './model.js';
import { tasteGraph, tasteChips, tasteSvg, tasteRows, noPicks } from './taste.js';
import { readOnly } from './cyguard.js';
import { loadCatalogue, touched, facts, lines, apply, cause, allergenPath, barSets, oneHopMiss, realName, realProduct, NOT_IN_SLICE, recipeIds, productNote } from './catalogue.js';
import { drawRipple } from './ripple.js';
import { metaTags, sitemapXml, robotsTxt, llmsTxt, brandKit, keywords, keywordsTxt, jsonld as shipJsonld, adsCsv, pageDoc, OFF_CREDIT } from './shippack.js';
import { STEPS, NEXT, BECAUSE, clearStale, applied } from './journey.js';
import { hostedChip, planItems, checkDecision, approvalsJsonl, proposedChip, mappingWords, runChip, decisionLine, runEvidence, SAVED_NOTE, openedLabel, sourceChip, gateChip, notFetched, saveText, planSha, keptDecisions, NOT_FETCHED,
  FALLBACK, BUILT_TITLE, PICK_LABEL, NOT_PLAN, isPlan, link, builtFrom, builtFromHtml, designParts, setAside } from './sources.js';
import { popup, tray, pathHtml as pathChips, diffHtml } from './decide.js';
import { nice, lineName, plainName, plainError, readerName, READER_SHORT } from './labels.js';
import { esc, recipeNotes, recipeRows, rivalNote, whyParts, pathHtml, highlights, causeHtml, barHtml, nodeCard, surfaceOf, askFirst, undoOf,
  sectionRoles, topWorry, keepSlots, recallHtml, ttSumHtml, ownNote, impactHtml, impactDefault, TRACE, traceLine } from './views.js';

const DEMO_PRODUCT = { us: 'daybreak-bar-us', in: 'daybreak-bar' };
const LIVE = document.documentElement.dataset.live === 'true'; // flipped at deploy, with the landing's doors
const PRODUCT = { ...DEMO_PRODUCT }; // a market's product becomes OWN once a person loads their own file
const STYLE_DIMS = ['voice', 'colour', 'copy', 'texture'];         // set by sliders; density and signal come from the map
const $ = s => document.querySelector(s);
// ?demo=whey lands on the US whey change, ?demo=ghee on the India ghee one, ?demo=design on Design for the US demo bar;
// a demo ignores and never writes saved state.
const DEMO_AT = new URLSearchParams(location.search).get('demo'), DEMO = ['whey', 'ghee', 'design'].includes(DEMO_AT);
const saved = k => { if (DEMO) return null; try { return JSON.parse(localStorage.getItem(`wf.${k}`)); } catch { return null; } };
const save = (k, v) => { if (!DEMO) try { localStorage.setItem(`wf.${k}`, JSON.stringify(v)); } catch { /* storage blocked: the journey still works */ } };

const state = {
  market: saved('market') || 'us',
  viewer: saved('viewer') || 'allergy-parent',
  style: { ...NEUTRAL, ...(saved('style') || {}) },
  pos: saved('pos'),                     // {us: [x, y], in: [x, y]}
  plan: null, design: {}, changed: new Set(), old: {}, lastEdit: null, showWhy: false,
  surf: 'page', moved: false,            // the preview surface; moved: a drag or a change happened, so the top worry's section was kept
  stories: {},                           // `${market}|${chip change}` -> {res, change, ctx, old, factsBefore}, shown again on a repeat press
};
let wf, pairs, viewers, canvas;
const pid = () => PRODUCT[state.market];
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
// A number that counts up to its value; with reduced motion it shows the end value at once.
function countUp(el, n, ms = 1200) {
  const fmt = v => v.toLocaleString('en-US');
  if (REDUCED.matches) { el.textContent = fmt(n); return; }
  const t0 = performance.now();
  const tick = t => { const p = Math.min(1, (t - t0) / ms); el.textContent = fmt(Math.round(n * (1 - (1 - p) ** 3))); if (p < 1) requestAnimationFrame(tick); };
  el.textContent = '0'; requestAnimationFrame(tick);
}
document.querySelectorAll('[data-icon]').forEach(s => { s.innerHTML = icon(s.dataset.icon); });

// ---------- the one Why: a pill on every step; it shows every .why-only block, and in steps 5 to 7 the page's source lines ----------
function setWhy(on) {
  state.showWhy = on;
  document.body.classList.toggle('why-on', on);
  document.querySelectorAll('.why-btn').forEach(b => b.setAttribute('aria-pressed', String(on)));
}
document.addEventListener('click', ev => {
  if (!ev.target.closest('.why-btn')) return;
  setWhy(!state.showWhy);
  if (!$('#studio').hidden && state.pos?.[state.market]) { const [x, y] = state.pos[state.market]; draw(x, y); }
  if (state.showWhy && state.lastPath && $('#whyPath')) drawPath(...state.lastPath);
});

// ---------- the More sheet in Keep it true: over the left panel, a bottom sheet on a phone. Escape or Close shuts it ----------
function openSheet() {
  $('#moreSheet').hidden = false; $('#moreBtn').setAttribute('aria-expanded', 'true');
  const start = impactDefault(wf, state.lastEdit, pid()); // never an example that reaches nothing on the bar on screen
  for (const b of document.querySelectorAll('#moreSheet [data-try]')) { // a change that names a part shows only on a recipe that has that part
    const part = JSON.parse(b.dataset.try).part;
    b.hidden = Boolean(part) && !wf.recipe(pid()).some(x => x.kind === 'part' && x.name === part);
  }
  if ($('#impInput').value !== start) { $('#impInput').value = start; $('#impOut').replaceChildren(); }
  $('#moreTitle').focus();
}
function closeSheet(focus = true) {
  if ($('#moreSheet').hidden) return;
  $('#moreSheet').hidden = true; $('#moreBtn').setAttribute('aria-expanded', 'false');
  if (focus) $('#moreBtn').focus();
}
$('#moreBtn').addEventListener('click', () => ($('#moreSheet').hidden ? openSheet() : closeSheet()));
$('#moreClose').addEventListener('click', () => closeSheet());
$('#ownEdit').addEventListener('click', openSheet);
$('#moreSheet').addEventListener('keydown', ev => { if (ev.key === 'Escape' && !ev.target.closest('.recipe')) { ev.preventDefault(); closeSheet(); } });

// app.html's "Open in the studio": a hosted run's graph, handed over in IndexedDB (handoff.js), opened at #hosted.
// Kept in memory so Start over can hand it back; a reload after that falls back to the sample graph, without #hosted.
let hostedText = null;
const HOSTED_LABEL = 'Loaded from your hosted run.';

async function boot() {
  try {
    const given = hostedText = location.hash === '#hosted' ? await takeGraph() : null;
    if (location.hash === '#hosted' && !given) history.replaceState(null, '', location.pathname + location.search); // nothing handed over: the sample graph, said plainly
    wf = await Whyform.load(given ? { graphJson: given, wasmUrl: 'vendor/relate/relate_bg.wasm' }
      : { graphUrl: 'data/graph.json', wasmUrl: 'vendor/relate/relate_bg.wasm' });
  } catch (err) {
    const download = /fetch|network|HTTP|JSON|graph/i.test(err.message);
    $('#boot').innerHTML = download
      ? '<p class="boot-t">The graph did not load. Check your connection and try again.</p><p><button class="pill red" type="button" id="bootRetry">Try again</button></p>'
      : '<p class="boot-t">This browser could not start Relate. Try a current Chrome, Edge, Firefox or Safari.</p>';
    $('#bootRetry')?.addEventListener('click', () => location.reload());
    return;
  }
  wf.onQuery = q => { if (!q.error) try { readOnly(q.text); } catch { ran.push({ text: q.text, params: q.params }); } }; // this page's writes, for a hood started again
  syncHood(); // before the page's first write
  wf.act('load', () => {
    const [{ n }] = wf.query('MATCH (x) RETURN count(x) AS n');
    const [{ r }] = wf.query('MATCH ()-[x]->() RETURN count(x) AS r');
    $('#bootStatus').textContent = `${n.toLocaleString()} nodes, ${r.toLocaleString()} relationships`;
    pairs = wf.tastePairs();
    viewers = wf.viewers();
  });
  $('#readerSelect').innerHTML = viewers.map(v => `<option value="${v.id}">${esc(readerName(v))}</option>`).join('');
  readerIcon();
  $('#boot').hidden = true;
  try { if (saved('name')) wf.act('load', () => rename(saved('name'))); } catch { /* a stored name that no longer passes stays out */ }
  if (DEMO) {
    state.market = DEMO_AT === 'ghee' ? 'in' : 'us'; state.viewer = 'allergy-parent';
    wf.act('load', () => finishTaste({}, mapInfo(), false));
    if (DEMO_AT === 'design') return void go('design');
    go('true');
    $('#tryFirst').classList.add('pulse');
    $('#tryFirst').focus();
    return;
  }
  const step = { audience: 'reader', studio: 'design', ship: 'grow' }[saved('step')] || saved('step') || 'brief'; // older saved names
  reached = Math.max(0, STEPS.indexOf(step === 'profile' ? 'taste' : step), saved('reached') ?? 0);
  if (step === 'profile') startProfile(); else if (step === 'taste') startTaste(); else go(step); // 'taste' is saved mid-pairs
}

// ---------- Under the hood: headless here (hoodCore in js/hood.js); its screen is show.html#hood. It follows the product on screen. ----------
let hood = null, hoodFor = null;
const ran = [];
const railHeight = () => document.documentElement.style.setProperty('--rail', `${$('.journey').offsetHeight}px`); // the sticky panels start below the rail
function syncHood() {
  if (hoodFor === pid()) return;
  hood?.destroy(); // shortcut: another product starts a new hood and a new log; follow the product inside hood.js if that log must be kept
  hoodFor = pid();
  hood = hoodCore({ wf, pid: hoodFor, viewer: state.viewer, live: LIVE, bars: loadCat, ran: [...ran],
    ingredient: state.market === 'in' ? 'en:ghee' : 'en:whey-protein-isolate',
    onReset: () => { if (state.undoKey) undo(state.undoKey, false); } }); // synchronous: it runs inside the hood's own act
}
// The action a change is logged under, in plain words.
const SHORT = { 'en:pea-protein': 'pea', 'en:whey-protein-isolate': 'whey' };
const short = id => SHORT[id] ?? nice(id);
const editName = c => (c.swap ? `swap ${short(c.swap)} for ${short(c.with)}` : c.add ? `add ${short(c.add)}` : c.remove ? `remove ${short(c.remove)}` : 'change a number');
const recipeChange = c => Boolean(c.swap || c.add || c.remove);

// ---------- the journey rail: the only navigation ----------
let stepAt = 0, reached = 0, seen = '';
function setStep(name) {
  const at = stepAt = STEPS.indexOf(name);
  syncHood();
  if (at > reached) { reached = at; save('reached', reached); }
  document.querySelectorAll('.journey li').forEach((li, i) => {
    const b = li.querySelector('button');
    li.className = i < at ? 'done' : i === at ? 'now' : i === at + 1 && NEXT[name] ? 'next' : '';
    b.disabled = i > reached; // a step opens once it is reached
    if (i === at) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    b.title = i === at + 1 ? NEXT[name] || '' : ''; // words only: the graph path is the aria-hidden legend under the rail
  });
  const ol = $('.journey ol'), now = ol.children[at]; // on a phone the rail scrolls: keep the current step in view
  if (now) ol.scrollLeft += now.getBoundingClientRect().left - ol.getBoundingClientRect().left - 12;
  $('#stepPath').textContent = BECAUSE[name] || '';
  document.querySelectorAll('[data-schema]').forEach(p => { p.textContent = BECAUSE[name] || ''; }); // the graph path, inside each Why only
  ownLabels(); // the labels, and the rail measured with its label
  save('step', name);
  // a new step or screen: focus its heading, so a keyboard or screen-reader user hears where they are (not on first load)
  const sec = document.querySelector('.step:not([hidden]), #studio:not([hidden])'), key = `${sec.id}|${name}`;
  if (sec.id === 'studio') $('#studioTitle').textContent = $(`.journey button[data-step="${name}"]`).textContent;
  document.body.dataset.step = name;
  if (seen !== key) { setWhy(false); closeSheet(false); }
  if (seen && seen !== key) sec.querySelector('h1').focus();
  seen = key;
}
function go(step) {
  if (step === 'brief') startBrief();
  else if (step === 'graph') startGraph();
  else if (step === 'taste') startProfile();
  else if (step === 'reader') startReader();
  else openStudio(['design', 'true', 'grow'].includes(step) ? step : 'design');
}
document.querySelector('.journey').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-step]');
  if (b && !b.disabled) go(b.dataset.step);
});

function show(id) { for (const s of ['stepBrief', 'stepGraph', 'stepTaste', 'stepProfile', 'stepReader', 'studio']) $(`#${s}`).hidden = s !== id; scrollTo(0, 0); }

// ---------- your own product: a file in the shape of data/demo/*.json, read in this tab only ----------
// Labels follow the product on screen: our sample labels for the demo bar, plain ones for a person's own file.
function ownLabels() {
  const mine = pid() === OWN, real = isReal(), note = noteNow();
  $('#briefChip').textContent = real ? 'Real bar, sample prices' : mine ? 'Your product, your file' : 'Fictional bar, real ingredients';
  $('#previewLabel').textContent = real ? `${note.includes('Edited here') ? 'Edited recipe' : 'Real ingredient list'}, sample prices` : mine ? 'Your numbers, your file' : 'Sample numbers, fictional brand';
  $('#realLabel').hidden = !note; $('#realLabel').textContent = note ? `${note} ${OFF_CREDIT}` : ''; // on every step, for a real bar and for any recipe with the soya gap
  railHeight(); // label included
  for (const el of [$('#tryFirst').parentElement, $('#story')]) el.hidden = mine; // the demo switch is pea protein to whey: More has the changes for your recipe
  $('#ownSwitch').hidden = !mine;
  if (mine) for (const el of [$('#swapChips'), $('#chainEmpty')]) el.hidden = true; // no pea protein in your recipe: never show a switch you cannot make
}
let own = null; // the person's product as last loaded whole, put back if a later one fails to build
let realCode = null; // the Open Food Facts code when the product on the own path is a real bar from the slice, else null
const isReal = () => Boolean(realCode) && pid() === OWN;
// The label every screen and export carries, read from the graph as it is now: a real bar's line ("as published", or "edited here"
// once its recipe differs), and the soya caveat for any product whose recipe lists soya with no soybeans in the walk.
const noteNow = () => productNote({ code: isReal() ? realCode : null, published: isReal() ? own.product.recipe : [], ids: recipeIds(wf.recipe(pid())), allergens: wf.facts(pid()).allergens });
let catJson; // docs/data/catalogue.json, fetched once, on the first press that needs it
const catData = () => (catJson ??= fetch('data/catalogue.json').then(r => r.json()).catch(err => { catJson = null; throw err; }));
async function loadOwn(file) {
  const msg = $('#ownMsg');
  msg.classList.remove('ok');
  if (!file) return;
  if (file.size > OWN_MAX) { msg.textContent = 'The file is over 64 KB. Nothing was loaded.'; return; } // before reading it
  useOwn(await file.text(), null);
}
// Try a real bar: one bar from the committed slice, by code, through the same path as a person's own file.
async function loadReal(code) {
  const msg = $('#ownMsg');
  msg.classList.remove('ok');
  let data;
  try { data = await catData(); } catch { msg.textContent = 'The real bars did not load. Check your connection and try again.'; return; }
  const product = realProduct(data, code.trim());
  if (!product) { msg.textContent = NOT_IN_SLICE; return; }
  useOwn(JSON.stringify(product), code.trim());
}
function useOwn(text, code) {
  const msg = $('#ownMsg');
  let product, flagged;
  try { [product, flagged] = wf.readProduct(text); } catch (err) { msg.textContent = err.message; return; } // nothing changed
  try { wf.replaceOwn(product, DEMO_PRODUCT[product.market], own); } catch (err) { msg.textContent = `${plainError(err.message)} Nothing was loaded.`; return; } // a second file replaces the first
  own = { product, ref: DEMO_PRODUCT[product.market] };
  realCode = code;
  Object.assign(PRODUCT, DEMO_PRODUCT, { [product.market]: OWN });
  state.market = product.market; save('market', state.market); syncPills();
  Object.assign(state, { stories: {}, lastEdit: null, changed: new Set(), old: {}, moved: false });
  $('#why').hidden = true; showStory(true); // the last product's switch, its count and its path do not belong to this one
  clearOutputs(); $('#impOut').replaceChildren();
  startBrief();
  msg.classList.add('ok'); msg.innerHTML = ownNote(product.name, flagged);
}
$('#ownBtn').addEventListener('click', () => $('#ownFile').click());
$('#ownFile').addEventListener('change', ev => { loadOwn(ev.target.files[0]); ev.target.value = ''; }); // the same file again reloads it
$('#realForm').addEventListener('submit', ev => { ev.preventDefault(); loadReal($('#realCode').value); });

// ---------- step 1: the brief ----------
let restart = null; // the early step on screen, re-run when the market changes there
function syncPills() { document.querySelectorAll('[data-market]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.market === state.market))); }

// The name is a fact in the graph: an edit through the engine, so every line and download that uses it is rewritten.
function rename(value) {
  if (isReal()) { // a real bar takes the name you type (never a brand we chose), or "Real bar {code}" when the field is empty; neither lands on a demo bar or in the saved name
    const name = checkFact('name', value.trim() || realName(realCode));
    if (wf.productName(OWN) !== name) wf.edit(OWN, { fact: 'name', value: name });
    return;
  }
  const name = checkFact('name', value);
  for (const p of Object.values(PRODUCT)) if (wf.productName(p) !== name && !(realCode && p === OWN)) wf.edit(p, { fact: 'name', value: name }); // nor is a real bar renamed from the other market
  save('name', name);
}

// The latest completed run in the graph, or null. Only a real domain agent run (proposed_by 'claude') lets the page say the domain agent planned anything.
const lastRun = () => runEvidence(wf).filter(r => r.status === 'complete').sort((a, b) => a.planned_at.localeCompare(b.planned_at)).at(-1) || null;

function startBrief() {
  show('stepBrief'); setStep('brief'); restart = startBrief;
  const run = lastRun();
  $('#briefClaude').hidden = !(run && run.proposed_by === 'claude' && !run.fixture && !run.scripted);
  if (run?.note) $('#briefNote').textContent = `"${run.note}"`;
  if (hostedText && run) $('#briefNote').nextElementSibling.textContent = 'Your brief, from your hosted run'; // not the demo brief
  const bar = () => { // the drawn wrapper carries the typed name, and a price tag in the market's currency
    const n = $('#briefName').value.trim() || wf.productName(pid());
    $('#briefBar').innerHTML = `${barSvg(decode(NEUTRAL, wf.palettes()), n, 'big', pid() !== OWN)}<span class="tag-price">${state.market === 'us' ? '$' : '₹'}</span>`;
  };
  const paint = () => { document.querySelectorAll('[data-brief-market]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.briefMarket === state.market))); bar(); };
  document.querySelectorAll('[data-brief-market]').forEach(b => { b.onclick = () => { state.market = b.dataset.briefMarket; save('market', state.market); syncPills(); if (own) startBrief(); else paint(); }; }); // an own or real product is one market's: the other market's name, chip and label are redrawn
  const nameIn = $('#briefName');
  const real = isReal(), dflt = real ? realName(realCode) : '';
  nameIn.value = wf.productName(pid()) === dflt ? '' : wf.productName(pid()); // a real bar opens with the field empty: the name is yours to give
  nameIn.placeholder = real ? `Name this bar, or leave it as ${dflt}` : '';
  const check = () => { // blank: the button waits; a name the engine refuses: say what fits
    const v = nameIn.value;
    let err = '';
    if (!v.trim()) err = real ? '' : 'Give the product a name.';
    else try { checkFact('name', v); } catch { err = `Up to ${NAME_MAX} characters on one line.`; }
    $('#briefNameErr').textContent = err;
    $('#briefNext').disabled = Boolean(err);
    return !err;
  };
  nameIn.oninput = () => { if (check()) bar(); };
  nameIn.onchange = () => { if (check()) { rename(nameIn.value); ownLabels(); } };
  $('#briefNext').onclick = () => { if (check()) { rename(nameIn.value); startGraph(); } };
  check(); paint();
}

// ---------- step 2: the plan, the owner's approval, the saved run, then the graph itself ----------
// Decisions come only from this person's clicks: nothing is decided in advance and nothing is uploaded.
const gate = { plan: null, sha: null, brief: null, run: null, decisions: new Map(), saved: false, pending: null };
// Every decision made in this browser also lands in the decision tray (decide.js). The demo mode keeps nothing.
const trail = tray({ key: 'studio', mount: $('#trayAt'), keep: !DEMO });
// The open plan and its decisions live in this tab (sessionStorage, decisions keyed by the plan's sha), so a reload keeps them.
const GATE_KEY = 'whyform.gate';
function persist() {
  try {
    sessionStorage.setItem(GATE_KEY, JSON.stringify({ sha: gate.sha, plan: gate.plan, run: gate.run, brief: gate.brief, saved: gate.saved }));
    sessionStorage.setItem(`${GATE_KEY}.${gate.sha}`, JSON.stringify([...gate.decisions.values()]));
  } catch { /* no storage: the decisions still live in the page */ }
}
function loadDecisions() {
  let list = [];
  try { list = JSON.parse(sessionStorage.getItem(`${GATE_KEY}.${gate.sha}`)); } catch { /* none kept */ }
  gate.decisions = new Map(keptDecisions(gate.plan, list).map(d => [d.item, d]));
}
try {
  const o = JSON.parse(sessionStorage.getItem(GATE_KEY));
  if (o && isPlan(o.plan)) { Object.assign(gate, { sha: o.sha, plan: o.plan, run: o.run || null, brief: o.brief || null, saved: Boolean(o.saved) }); loadDecisions(); }
} catch { /* nothing kept */ }
// run.json counts only when it is the opened plan's own run
const gateRun = () => (gate.run && gate.plan && gate.run.id === gate.plan.run ? gate.run : null);
const undecided = () => planItems(gate.plan).filter(x => !gate.decisions.has(x.item));
const OPEN = `<p class="gate-open"><label>${esc(PICK_LABEL)} Add its run.json and brief.json too.
  <input type="file" id="planFile" accept=".json,application/json" multiple></label></p>`;

const startGraph = () => wf.act('open graph', startGraph1);
function startGraph1() {
  show('stepGraph'); setStep('graph'); restart = null;
  $('#graphNext').onclick = startTaste;
  const run = lastRun();
  if (run) paintRun(run); else if (gate.plan) paintGate(); else paintBuilt();
  $('#graphWhy').classList.toggle('keep', Boolean(gate.plan) && !run); // an opened plan is the action on screen, not a detail
  // only a real, complete domain agent run may say the domain agent planned it
  $('#graphChip').textContent = (hostedText && hostedChip(run)) || (run && run.proposed_by === 'claude' && !run.fixture && !run.scripted ? 'Planned by the domain agent' : 'Built by our import script'); // #hosted: who planned it; else as pinned
  if (!run && gate.plan) $('#graphChip').textContent = gateChip(gateRun(), gate.plan); // an opened domain agent plan with its run.json says so
  const tr = wf.query(TRACE, { p: pid() })[0]; // a true count, never "every fact"
  $('#graphTrace').textContent = traceLine(tr.sourced, tr.lines);
  paintTiles();
  drawGraph();
}

// The three sources as one legend line over the graph: a dot in the layer's colour, the node count the import recorded
// (read live) and a word. The count runs up once.
const TILE = { off: ['leaf', 'Ingredients', 'teal'], fda: ['shield', 'Recalls', 'plum'], vt: ['grid', 'Design parts', 'ochre'] };
function paintTiles() {
  const rows = builtFrom(wf).sort((a, b) => Object.keys(TILE).indexOf(a.id) - Object.keys(TILE).indexOf(b.id));
  $('#srcTiles').innerHTML = rows.map((r, i) => {
    const [, word, colour] = TILE[r.id] || ['files', r.name, 'grey'];
    const parts = r.id === 'vt' ? designParts(wf) : null; // the 71: genres, palettes, components and tells, counted in the graph
    const what = parts && parts.reduce((a, [, n]) => a + n, 0) === Number(r.nodes) ? ` They are ${parts.map(([w, n]) => `${n} ${w}`).join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : '';
    // the import's count is the store's; the tab's copy keeps fewer recalls, so the tile says both, each counted where it lives
    const here = r.id === 'fda' ? wf.query('MATCH (r:Recall) RETURN count(r) AS n')[0].n : Number(r.nodes);
    const both = here === Number(r.nodes) ? '' : ` in the store, ${here.toLocaleString('en-US')} in this tab`;
    const line = `Imported ${Number(r.nodes).toLocaleString('en-US')} nodes and ${Number(r.rels).toLocaleString('en-US')} relationships from ${r.name}.${what}`;
    return `<li class="tile ${colour}" style="--i:${i}" title="${esc(line)}"><i class="tile-dot" aria-hidden="true"></i><b class="tile-n" data-n="${Number(r.nodes)}">${Number(r.nodes).toLocaleString('en-US')}</b>
      <span>${esc(word.toLowerCase() + both)}</span><span class="sr-only">${esc(line)}</span></li>`;
  }).join('');
  $('#srcTiles').querySelectorAll('.tile-n').forEach(b => countUp(b, +b.dataset.n));
  $('#tileWhy').innerHTML = [...$('#srcTiles').querySelectorAll('.tile')].map(t => `<li>${esc(t.title)}</li>`).join(''); // each number's source, behind Why
}

// The saved run, read-only, from the Run, Need, Source and Approval nodes in the graph.
function paintRun(run) {
  $('#graphHow').hidden = false;
  $('#graphHead').textContent = run.scripted || run.fixture ? 'Here is the plan, from a test run.' : 'Here is the plan the owner approved.';
  // a hosted run: runChip's "Planned by the domain agent" would be false for a plan from the owner's own AI client
  $('#graphLabel').textContent = hostedText ? `${HOSTED_LABEL} ${hostedChip(run) ?? 'Planner not recorded'} on ${String(run.planned_at).slice(0, 10)}. Imported from committed snapshots. No model runs on this page.` : runChip(run);
  $('#graphBody').innerHTML = `<blockquote class="gate-note">${esc(run.note)}</blockquote>` + run.needs.map(n => `
    <section class="gate-need"><h2>${esc(n.what)}</h2><p>${esc(n.why)}</p>${n.sources.map(s => `
      <div class="gate-src">
        <p><b>${esc(s.name)}</b> · ${esc(s.licence)} · ${link(s.url)} <span class="gate-chip">${esc(proposedChip(s.proposed_by, run.fixture))}</span></p>
        <ul>${s.decisions.map(d => `<li>${esc(decisionLine(d))}</li>`).join('') || '<li>No decision recorded.</li>'}</ul>
        <p class="mono">${s.nodes == null ? 'Not imported.' : `Imported ${s.nodes.toLocaleString()} nodes and ${s.rels.toLocaleString()} relationships.`}</p>
      </div>`).join('')}</section>`).join('');
}

const ASK = { reject: 'Why set it aside?', use: 'The https URL of the source to use instead', ask: 'Your question for the planner' };

// No builder run in the graph: what the committed build loaded, each source pinned by the lock file. The graph below is
// already loaded, so nothing here asks for an approval; opening a plan is the secondary action.
function paintBuilt() {
  $('#graphHead').textContent = BUILT_TITLE;
  $('#graphLabel').textContent = FALLBACK;
  $('#graphHow').hidden = true;
  $('#tileWhyHead').hidden = true;
  $('#graphBody').before($('#tileWhyHead'), $('#tileWhy'));
  $('#graphBody').innerHTML = `${builtFromHtml(builtFrom(wf))}${OPEN}<p class="gate-err" id="gateErr" aria-live="polite"></p>`;
  $('#planFile').onchange = openPlan;
}

// The gate: a plan.json the owner opens from disk, decided item by item, saved as approvals.jsonl.
function paintGate() {
  $('#graphHead').textContent = 'Decide on the plan you opened.';
  $('#graphWhy').classList.add('keep');
  $('#graphLabel').textContent = openedLabel(gateRun(), gate.plan);
  $('#graphChip').textContent = gateChip(gateRun(), gate.plan);
  $('#graphHow').hidden = false;
  $('#tileWhyHead').hidden = false; // the bullets under it describe the loaded graph, not this plan
  $('#graphBody').after($('#tileWhyHead'), $('#tileWhy')); // so they sit below the plan
  const p = gate.plan, rows = planItems(p), left = undecided().length;
  const row = x => {
    const now = gate.decisions.get(x.item)?.decision;
    const dead = x.kind === 'source' && notFetched(x.source);
    const eff = x.kind === 'source' && now === 'reject' ? asideOf(x) : null; // what the loaded graph says this set-aside touches
    return `<div class="gate-dec" data-item="${esc(x.item)}">
      <span class="gate-state" aria-live="polite">${esc(stateText(x.item))}</span>
      <button class="pill small${now ? '' : ' dark'}" type="button" data-open aria-haspopup="dialog" aria-label="${now ? 'Change' : 'Decide'}: ${esc(x.item)}">${now ? 'Change' : 'Decide'}</button>
      ${dead ? `<span class="gate-dead">${esc(NOT_FETCHED)}</span>` : ''}
      ${eff ? `<p class="gate-effect">${eff.lines.map(l => `<span>${esc(l)}</span>`).join(' ')}</p>` : ''}</div>`;
  };
  $('#graphBody').innerHTML = (gate.brief ? `<blockquote class="gate-note">${esc(gate.brief.note)}</blockquote>` : '')
    + p.needs.map(n => `<section class="gate-need"><h2>${esc(n.what)}</h2><p>${esc(n.why)}</p>${n.sources.map(s => `
      <div class="gate-src">
        <p><b>${esc(s.source_id)}</b> · ${esc(s.licence)} · ${link(s.url)} <span class="gate-chip">${esc(sourceChip(gateRun(), p, s.proposed_by))}</span></p>
        <p>${esc(s.why_this)}${s.counted ? '' : ` Not counted: the URL gave ${esc(s.fetch?.status)}, not 200.`}</p>
        ${row(rows.find(x => x.item === s.source_id))}
        ${s.mapping ? `<details class="gate-fields"${(s.mapping.tool && s.mapping.tool !== 'none') || gate.decisions.has(`${s.source_id}.mapping`) ? ' open' : ''}><summary>Fields</summary>
          <p class="gate-map">${esc(mappingWords(s.mapping))}</p>${row(rows.find(x => x.item === `${s.source_id}.mapping`))}</details>` : ''}
      </div>`).join('')}</section>`).join('')
    + `<p class="gate-line">Nothing from this plan loads until you approve.</p>
      <p class="step-actions"><button class="pill red" type="button" id="gateSave"${gate.decisions.size ? '' : ' disabled'}>${esc(saveText(left, gate.saved))}</button></p>
      <p class="gate-saved">The file holds only the items you decided. Undecided items are not written.</p>
      <p class="gate-saved">${esc(SAVED_NOTE)}</p>${gate.pending ? `<div class="gate-confirm" role="group" aria-label="Open another plan">
        <p>You have decided ${gate.decisions.size} item${gate.decisions.size === 1 ? '' : 's'} on this plan. Open the other plan in its place?</p>
        <button class="pill small" type="button" id="gateSwap">Open the other plan</button> <button class="pill small dark" type="button" id="gateStay">Stay on this plan</button></div>` : OPEN}
      <p class="gate-err" id="gateErr" aria-live="polite">${gate.saved ? esc(SAVED_HINT()) : ''}</p>`;
  if (gate.pending) { // asked in the page, never in a browser dialog
    $('#gateSwap').onclick = () => { usePlan(gate.pending); persist(); paintGate(); };
    $('#gateStay').onclick = () => { gate.pending = null; paintGate(); };
    $('#gateStay').focus();
  } else $('#planFile').onchange = openPlan; // open another plan, or add its run.json or brief.json
  document.querySelectorAll('.gate-dec > button[data-open]').forEach(b => { b.onclick = () => openGate(b.closest('.gate-dec').dataset.item); });
  $('#gateSave').onclick = saveApprovals; // writes only what was decided; it never approves
}

// One count per source and product, run when the source is set aside (or its kept decision is drawn again after a reload).
const asides = new Map();
function asideOf(x) {
  const key = `${pid()}|${gate.sha}|${x.item}`;
  if (!asides.has(key)) asides.set(key, setAside(wf, pid(), x.source));
  return asides.get(key);
}
const focusDecision = item => document.querySelector(`.gate-dec[data-item="${CSS.escape(item)}"] button[data-open]`)?.focus();
const gatePath = x => [...(x.need.id ? [x.need.id] : []), x.source.source_id, ...(x.kind === 'mapping' ? [x.source.mapping.feeds_facts.join(', ') || 'no fact'] : [])];
const hostLink = url => link(url).replace(/>[^<]*<\/a>$/, m => { try { return `>${esc(new URL(url).host)}</a>`; } catch { return m; } }); // the same checked link, its host as the words
// The popup for one item of the opened plan. Approve records at once; set aside, point and ask take their note in the popup.
function openGate(item) {
  const x = planItems(gate.plan).find(i => i.item === item), now = gate.decisions.get(item)?.decision, src = x.source;
  const dead = x.kind === 'source' && notFetched(src);
  popup({
    kicker: item, title: x.kind === 'mapping' ? `Fields of ${src.source_id}` : src.source_id,
    html: `<div class="dc-src">${icon(x.kind === 'mapping' ? 'grid' : 'files')}<span class="dc-host">${hostLink(src.url)}</span><span class="gate-chip">${esc(sourceChip(gateRun(), gate.plan, src.proposed_by))}</span></div>
      ${pathChips(gatePath(x))}
      <details class="dc-more"><summary>Why this</summary><p>${esc(x.kind === 'mapping' ? mappingWords(src.mapping) : src.why_this)}</p><p>Licence: ${esc(src.licence)}.</p></details>
      ${dead ? `<p class="dc-meta">${esc(NOT_FETCHED)}</p>` : ''}`,
    actions: [['approve', 'Approve'], ['reject', 'Set aside'], ['use', 'Point to another source'], ['ask', 'Ask']] // "Set aside" records "reject"
      .filter(([d]) => d !== 'use' || x.kind === 'source') // a mapping has no other source to point to
      .map(([d, t]) => ({ id: d, label: t, cls: d === 'approve' && !now ? 'dark' : '', pressed: now === d, disabled: d === 'approve' && dead, ask: ASK[d], url: d === 'use' })),
    onPick(d, note, from) {
      record(item, d, note); // throws the gate's own words (a reason, a question, an https URL): the popup shows them and stays
      const kept = gate.decisions.get(item);
      trail.add({ what: x.kind === 'mapping' ? `Fields of ${src.source_id}` : src.source_id, kicker: item, decision: d, note: kept.note, at: kept.at, path: gatePath(x),
        where: 'Kept in this tab. It counts once you save approvals.jsonl and run the approve command.' }, from);
      paintGate();
      setTimeout(() => focusDecision(item)); // after the popup has closed
    },
  });
}

function stateText(item) {
  const d = gate.decisions.get(item);
  if (!d) return 'Not decided';
  return { approve: 'Approved', reject: `Set aside: ${d.note}`, use: `Points to ${d.note}`, ask: `Asked: ${d.note}` }[d.decision];
}

function record(item, decision, note) {
  const x = planItems(gate.plan).find(i => i.item === item);
  if (decision === 'approve' && x.kind === 'source' && notFetched(x.source)) throw new Error(NOT_FETCHED); // not only the disabled button
  gate.decisions.set(item, { item, kind: x.kind, decision, note: checkDecision(decision, note), at: new Date().toISOString().replace(/\.\d+Z$/, 'Z') });
  gate.saved = false; persist();
}

const PY = 'python -m whyform.builder';
const SAVED_HINT = () => `Saved approvals.jsonl. Next, once, in your terminal: ${PY} approve ${gate.plan.run} --from ~/Downloads/approvals.jsonl, then ${PY} import ${gate.plan.run}.`;
function saveApprovals() {
  download('approvals.jsonl', 'application/jsonl', approvalsJsonl([...gate.decisions.values()]));
  gate.saved = true; persist(); paintGate(); $('#gateSave').focus();
}

// A plan takes the place of the open one, with the decisions this tab kept for it (none for a plan not seen before).
function usePlan(next) {
  if (next.plan && next.sha !== gate.sha) { Object.assign(gate, { plan: next.plan, sha: next.sha, saved: false }); loadDecisions(); }
  if (next.run) gate.run = next.run;
  if (next.brief) gate.brief = next.brief;
  gate.pending = null;
}

// Files replace only their own kind: a run.json or brief.json joins the open plan. A different plan asks first when
// items are decided; the same plan again changes nothing.
async function openPlan(ev) {
  try {
    const next = {};
    for (const f of ev.target.files) {
      const text = await f.text(), j = JSON.parse(text);
      if ('needs' in j) { if (!isPlan(j)) throw new Error(NOT_PLAN); next.plan = j; next.sha = await planSha(text); }
      else if ('model_calls' in j && typeof j.id === 'string') next.run = j;
      else if (typeof j.note === 'string') next.brief = j;
    }
    if (!next.plan && !gate.plan) throw new Error('No plan.json among the files you opened.');
    if (next.plan && gate.plan && next.sha !== gate.sha && gate.decisions.size) gate.pending = next;
    else { usePlan(next); persist(); }
    paintGate();
  } catch (err) { $('#gateErr').textContent = err.message === NOT_PLAN || err.message.startsWith('No plan') ? err.message : NOT_PLAN; } // no raw parser text
}

// The graph canvas: click any dot to read its source.
function drawGraph() {
  if (!canvas) {
    canvas = new GraphCanvas($('#graphHost'), { onSelect: n => { if (n) { $('#nodeInfo').innerHTML = nodeCard(wf, n); $('#graphHost .gc-pulse')?.classList.remove('gc-pulse'); } } });
    $('#legend').innerHTML = Object.entries(LAYERS).filter(([k]) => k !== 'hub' && k !== 'taste').map(([k, v]) => `<span class="l-${k}">${v.name}</span>`).join('');
  }
  canvas.setData(wf.neighbourhood(pid(), +$('#hops').value));
  // one dot pulses until a dot is tapped: the ingredient the Keep it true step will switch
  $(`#graphHost [data-key="Ingredient|${state.market === 'us' ? 'en:pea-protein' : 'en:coconut-oil'}"]`)?.classList.add('gc-pulse');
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
function posFor(answers, info) {
  const [x0, x1, y0, y1] = info.ext;
  const d = answers.density ?? 0.5, s = answers.signal ?? 0.5;
  return [x1 - d * (x1 - x0) * 0.8 - (x1 - x0) * 0.1, y0 + s * (y1 - y0) * 0.8 + (y1 - y0) * 0.1];
}

// ---------- step 3: taste ----------
const startTaste = () => wf.act('open taste', startTaste1);
function startTaste1() {
  show('stepTaste'); setStep('taste'); restart = startTaste;
  const info = mapInfo();
  const answers = {};
  const queue = []; // taps that land while a pick is still animating: each one picks the same side of the next pair, none is dropped
  let i = 0;
  $('#tasteProgress').innerHTML = pairs.map(() => '<li></li>').join('');
  const plan = wf.pagePlan(pid(), state.viewer);
  const lines = wf.lines(pid()), facts = wf.facts(pid()), recipe = recipeNotes(wf, pid());
  const next = () => {
    [...$('#tasteProgress').children].forEach((li, j) => { li.className = j < i ? 'done' : j === i ? 'now' : ''; });
    $('#tasteProgress').setAttribute('aria-label', `Pair ${i + 1} of ${pairs.length}`);
    const p = pairs[i];
    $('#pairOptions').setAttribute('aria-label', `Pair ${i + 1} of ${pairs.length}: ${p.question}`);
    $('#pairOptions').innerHTML = p.poles.map(pole => {
      const a = { ...answers, [p.dim]: pole.end ? 1 : 0 }; // the thumbnails sit at the two ends of the axis, so they differ at a glance
      const [x, y] = posFor(a, info);
      const design = wf.designAt(pid(), state.viewer, x, y, plan);
      const k = decode({ ...NEUTRAL, ...a, ...styleAt(x, y, info), ...Object.fromEntries(STYLE_DIMS.map(d => [d, a[d] ?? 0.5])) }, wf.palettes());
      return `<div class="opt" role="button" tabindex="0" data-end="${pole.end}" aria-label="${esc(pole.label)}">
        <div class="thumb" aria-hidden="true">${renderPage({ pid: pid(), name: wf.productName(pid()), plan, lines, facts, recipe, design, k, interactive: false, showWhy: false })}</div>
        <div class="cap"><b title="${esc(nice(pole.technique))}">${esc(pole.label)}</b></div></div>`;
    }).join('');
    let busy = false;
    const opts = [...$('#pairOptions').querySelectorAll('.opt')];
    // each thumbnail page is scaled to its frame's width, so neither card is cut on the right (measured once per pair, not on resize)
    for (const t of $('#pairOptions').querySelectorAll('.thumb')) { const pg = t.firstElementChild; if (pg?.offsetWidth) pg.style.transform = `scale(${t.clientWidth / pg.offsetWidth})`; }
    const pick = o => { // the pick rings red and grows, the other fades, then the next pair comes in
      if (busy) { queue.push(opts.indexOf(o)); return; }
      busy = true;
      answers[p.dim] = +o.dataset.end ? 0.85 : 0.15;
      o.classList.add('picked'); opts.forEach(x => { if (x !== o) x.classList.add('faded'); });
      setTimeout(() => { i += 1; if (i < pairs.length) next(); else finishTaste(answers, info); }, REDUCED.matches ? 0 : 250);
    };
    opts.forEach(o => {
      o.addEventListener('click', () => pick(o));
      o.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick(o); } });
    });
    $('#pairOptions').onkeydown = ev => { // left and right arrows pick too
      const o = { ArrowLeft: opts[0], ArrowRight: opts[1] }[ev.key];
      if (o) { ev.preventDefault(); pick(o); }
    };
    $('#pairOptions .opt')?.focus();
    if (queue.length) pick(opts[queue.shift()]);
  };
  $('#tasteSkip').onclick = () => finishTaste({}, info);
  next();
}
function finishTaste(answers, info, profile = true) {
  state.style = { ...NEUTRAL, ...Object.fromEntries(STYLE_DIMS.map(d => [d, answers[d] ?? 0.5])) };
  state.pos = { ...(state.pos || {}), [state.market]: posFor(answers, info) };
  save('style', state.style); save('pos', state.pos);
  wf.saveTaste(pid(), { ...state.style, density: answers.density ?? 0.5, signal: answers.signal ?? 0.5 });
  if (profile) startProfile();
}

// ---------- step 3, after the pairs: the taste graph beside the map ----------
// The chips and the drawing are read from the same six leanings, which one statement returns (it shows in the hood).
function drawTaste() {
  const leanings = tasteGraph(wf, pid()), chips = tasteChips(leanings);
  $('#tasteChips').innerHTML = chips.map((w, j) => `<li style="--i:${j}">${esc(w)}</li>`).join('');
  $('#tasteChips').setAttribute('aria-label', `Your taste: ${chips.join(', ')}`);
  $('#tasteNone').hidden = !noPicks(leanings);
  $('#tasteGraph').innerHTML = tasteSvg(leanings) + tasteRows(leanings);
}
let profileMap;
const startProfile = () => wf.act('open taste', startProfile1);
function startProfile1() {
  show('stepProfile'); setStep('taste'); save('step', 'profile'); restart = startProfile;
  const info = mapInfo();
  const p = state.pos?.[state.market] || posFor({}, info);
  const t = styleAt(p[0], p[1], info);
  wf.saveTaste(pid(), t);
  if (!profileMap) profileMap = new DesignMap($('#profileMap'), { edges: EDGES, onMove: (x, y) => {
    state.pos = { ...(state.pos || {}), [state.market]: [x, y] }; save('pos', state.pos);
    profileMap.strings(wf.designAt(pid(), state.viewer, x, y));
  }, onEnd: () => { // the ring moved: the two map leanings follow it
    const q = state.pos[state.market];
    wf.act('change taste', () => wf.saveTaste(pid(), styleAt(q[0], q[1], mapInfo())));
    drawTaste();
  } });
  profileMap.setData(info.points, info.axes);
  profileMap.place(p[0], p[1]);
  drawTaste(); // last, so the hood shows the statement behind the drawing
  $('#profileRedo').onclick = startTaste;
  $('#profileNext').onclick = startReader;
}

// ---------- step 4: reader ----------
const startReader = () => wf.act('open reader', startReader1);
function startReader1() {
  show('stepReader'); setStep('reader'); restart = startReader;
  // The chip is the worry the page answers first for this reader on this product (the same read as "Asks first"); the
  // reader's usual word only when it is that worry.
  const short = v => {
    const s = READER_SHORT[v.id] || { name: readerName(v), icon: 'page', word: '', worryIcon: 'page' }, c = wf.pagePlan(pid(), v.id)[0]?.concern;
    if (!c || s.worry === c) return s;
    const w = WORRY_WORD[c] || c;
    return { ...s, word: `${w[0].toUpperCase()}${w.slice(1)}?`, worryIcon: WORRY_ICON[c] || 'page' };
  };
  const paint = (prev = null) => {
    $('#readerOptions').innerHTML = viewers.map(v => `<button type="button" data-v="${v.id}" aria-pressed="${v.id === state.viewer}">
      <span class="r-ic">${icon(short(v).icon)}</span><b>${esc(short(v).name)}</b><span class="r-worry">${icon(short(v).worryIcon)}${esc(short(v).word)}</span>
      <span class="sr-only">${esc(readerName(v))}. ${esc(askFirst(wf, pid(), v.id))}</span></button>`).join('');
    $('#readerFull').innerHTML = viewers.map(v => `<li><b>${esc(readerName(v))}</b> ${esc(askFirst(wf, pid(), v.id))}</li>`).join('');
    outline(prev);
    $('#readerOptions').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      const was = state.viewer;
      state.viewer = b.dataset.v; save('viewer', state.viewer); $('#readerSelect').value = state.viewer; readerIcon(); paint(was);
      $(`#readerOptions [data-v="${b.dataset.v}"]`).focus();
    }));
  };
  paint();
  $('#readerNext').onclick = () => openStudio('design');
}

// The tiny page outline under the reader cards: one bar per section in this reader's order, the first answer in red.
// After a tap the red bar starts where that answer sat for the reader before, and slides to the top.
const WORRY_ICON = { allergy: 'shield', diet: 'leaf', price: 'coin', delivery: 'gift', proof: 'tick', compare: 'swap' };
const WORRY_WORD = { allergy: 'allergy', diet: 'diet', price: 'price', delivery: 'delivery', proof: 'reviews', compare: 'compare' };
function outline(prev) {
  const plan = wf.pagePlan(pid(), state.viewer).map(s => s.concern);
  const host = $('#readerOutline');
  const was = new Map([...host.querySelectorAll('li[data-c]')].map(li => [li.dataset.c, li.getBoundingClientRect().top]));
  const top = READER_SHORT[state.viewer], first = top?.worry === plan[0] ? top.word.replace('?', '').toLowerCase() : WORRY_WORD[plan[0]] || plan[0];
  host.innerHTML = '<li class="o-hero"><span>hero</span></li>' + plan.map((c, i) => `<li data-c="${esc(c)}" class="${i ? '' : 'o-first'}"><span>${esc(i ? WORRY_WORD[c] || c : first)}</span></li>`).join('');
  if (!prev || REDUCED.matches) return;
  for (const li of host.querySelectorAll('li[data-c]')) { // each row starts where it sat for the last reader, then slides
    const dy = (was.get(li.dataset.c) ?? li.getBoundingClientRect().top) - li.getBoundingClientRect().top;
    if (!dy) continue;
    li.style.transition = 'none'; li.style.transform = `translateY(${dy}px)`;
    requestAnimationFrame(() => requestAnimationFrame(() => { li.style.transition = ''; li.style.transform = ''; }));
  }
}
function readerIcon() {
  $('#readerIcon').innerHTML = icon(READER_SHORT[state.viewer]?.icon || 'page');
  $('#readerWord').textContent = READER_SHORT[state.viewer]?.name || 'Reader';
  $('#readerSelect').title = readerName(viewers.find(v => v.id === state.viewer) || { id: state.viewer });
}

// ---------- steps 5 to 7: controls on the left, the preview on the right ----------
const VIEWS = { design: '#viewMap', true: '#viewFacts', grow: '#viewShip' };
let view = 'design';
const openStudio = to => wf.act(`open ${{ true: 'keep it true' }[to ?? view] ?? to ?? view}`, () => openStudio1(to));
function openStudio1(to = view) {
  view = to;
  closeSheet(false); // the sheet belongs to Keep it true
  show('studio'); restart = null;
  for (const [k, sel] of Object.entries(VIEWS)) $(sel).hidden = k !== view;
  setStep(view);
  $('#readerSelect').value = state.viewer;
  syncPills();
  catLabel();
  const [tryEdit, from, into] = state.market === 'us' ? [{ swap: 'en:pea-protein', with: 'en:whey-protein-isolate' }, 'pea protein', 'whey']
    : [{ swap: 'en:coconut-oil', with: 'en:ghee' }, 'coconut oil', 'ghee'];
  $('#tryFirst').dataset.try = JSON.stringify(tryEdit);
  $('#story').textContent = `Your supplier switches ${from} to ${into}.`;
  $('#swapFrom').textContent = from; $('#swapTo').textContent = into; $('#chainFrom').textContent = from.split(' ')[0];
  if (!state.undoKey) showStory(true);
  $('#studio').dataset.view = view;
  $('#studio').classList.remove('open');
  if (!state.undoKey) $('#tryFirst').textContent = 'Make the switch';
  buildSliders();
  state.info = mapInfo();
  setSurf(state.surf);
  for (const pane of [$('.left'), $('#preview')]) pane.classList.toggle('sc-dark', view === 'design'); // Design is one dark canvas
  if (view === 'design' && !modelSeen()) openModel(false); else showModel(false); // the model view, once per session
  refreshPlan();
  renderFacts();
  if (view === 'grow') renderShip();
}
$('#designNext').onclick = () => openStudio('true');
$('#trueNext').onclick = () => openStudio('grow');

// ---------- step 5: the smart canvas (js/smart.js). The map and its dials on the left, the page with its gutters in the preview. ----------
let sc = null, scKey = '', model = null, modelLoad = null, modelShown = false;
// The map's edges in the taste words: x runs packed (left) to airy (right), y quiet (bottom) to bold (top).
const EDGES = { left: 'packed', right: 'airy', top: 'bold', bottom: 'quiet' };
// as: the action the redraw is logged under. Only the pointer and the arrow keys log a drag.
function syncCanvas(as = 'open canvas') {
  if ($('#mapHost').hidden) return; // the model view is up: the canvas is built when the map has its box
  const info = state.info, p = state.pos?.[state.market] || posFor({}, info), key = `${pid()}|${state.market}`;
  if (!sc || scKey !== key) {
    scKey = key;
    $('#designActions').append($('#designNext')); // out of the old canvas before it is replaced
    sc = null; // so the first frame of the new canvas does not read the old one's moved flag
    sc = new SmartCanvas($('#mapHost'), { wf, pid: pid(), viewer: state.viewer, market: state.market, taste: state.style, pos: p, fill: true, onModel: () => openModel(true),
      onDesign: ({ design, pos }) => { // the ring moved: the other steps and the downloads read the same design
        state.design = design; state.pos = { ...(state.pos || {}), [state.market]: pos }; save('pos', state.pos);
        if (sc?.moved) state.moved = true;
      } });
    $('#scPane').replaceChildren(sc.el.page);
    $('#mapHost .sc-status').append($('#designNext')); // Next sits in the status row, so the map takes the column
    scShape = mapShape();
  }
  sc.pos = p;
  if (model) sc.model = model;
  sc.refresh({ changed: state.changed, old: state.old, taste: state.style, viewer: state.viewer, as });
  const pct = model?.models[state.market]?.explained_variance?.map(v => `${Math.round(v * 100)}%`);
  $('#modelCard').textContent = `A small linear model, PCA, our autoencoder, places ${info.points.length.toLocaleString('en-US')} real page sections on this map by the techniques they use. `
    + `It runs in this tab. Not tested with people.${pct ? ` The two axes explain ${pct[0]} and ${pct[1]} of the variation.` : ''} `
    + `Left: ${info.axes.x.low.map(plainName).join(', ')}. Right: ${info.axes.x.high.map(plainName).join(', ')}. Top: ${info.axes.y.high.map(plainName).join(', ')}. Bottom: ${info.axes.y.low.map(plainName).join(', ')}.`;
}

// The map is drawn to its box when the canvas is built. A window resize that changes the box's shape builds it again (debounced).
let scShape = 0, resizeT = 0;
const mapShape = () => { const b = $('#mapHost .sc-host')?.getBoundingClientRect(); return b?.width ? b.height / b.width : 0; };
addEventListener('resize', () => {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => {
    const now = mapShape();
    if (view !== 'design' || !sc || !now || Math.abs(now - scShape) / scShape < 0.02) return; // hidden, or the same shape
    scKey = ''; syncCanvas();
  }, 200);
});

// The model view: what the model is, in its own numbers, with the receipt of the file this tab loaded.
const MODEL_SEEN = 'wf.model.seen';
const modelSeen = () => { try { return modelShown || sessionStorage.getItem(MODEL_SEEN) === '1'; } catch { return modelShown; } };
function showModel(on) {
  $('#modelView').hidden = !on; $('#mapHost').hidden = on; $('#designActions').hidden = on;
  $('#studio').classList.toggle('model-on', on);
  setSurf(state.surf);
  $('#designHead').innerHTML = on ? 'The design model.<span class="l2">Real sections, mapped.</span>' : 'Drag the ring.<span class="l2">The layout follows.</span>';
}
async function openModel(focus) {
  modelShown = true;
  try { sessionStorage.setItem(MODEL_SEEN, '1'); } catch { /* no storage: shown once per page load */ }
  showModel(true);
  $('#mvReceipt').textContent = 'Loading the model file';
  if (focus) $('#mvStart').focus();
  const first = !model, market = state.market;
  try { model = await (modelLoad ??= loadModel({ market }).then(m => Object.assign(m, { market }))); } catch {
    modelLoad = null;
    $('#mvFlow').replaceChildren(); $('#mvSay').textContent = modelPhrase();
    $('#mvReceipt').textContent = 'The model file did not load. The dial reads the graph instead.';
    return;
  }
  const mv = modelView(model.models[market]);
  $('#mvFlow').innerHTML = mv.boxes.map(([big, words, under]) => `<li><b>${esc(big)}</b> ${esc(words)}${under ? `<span>${esc(under)}</span>` : ''}</li>`).join('');
  const all = wf.query('MATCH (s:Section) RETURN count(s) AS n')[0].n, mine = Object.keys(model.models[market].coords).length;
  $('#mvSay').textContent = `${mv.say} Fit to ${mine.toLocaleString('en-US')} of ${all.toLocaleString('en-US')} sections.`;
  $('#mvReceipt').textContent = [model.note, model.receipt.replace(`whyform-latent-${model.market}`, `whyform-latent-${market}`)].filter(Boolean).join(' '); // one file holds both markets' models
  if (first) hood?.note(model.log);
}
// Back to the map: the canvas is built (or redrawn) now, so the dial decodes from the loaded file.
$('#mvStart').addEventListener('click', () => { showModel(false); if (view === 'design') syncCanvas(); $('#mapHost .dm')?.focus(); });

// The preview scrolls itself on a wide screen (it is its own scroller there), so the header and rail never move.
function showInPreview(el) {
  const r = $('#preview');
  if (innerWidth <= 980 || r.scrollHeight <= r.clientHeight) return;
  const top = el.getBoundingClientRect().top - r.getBoundingClientRect().top + r.scrollTop;
  r.scrollTo({ top: Math.max(0, top - r.clientHeight / 3), behavior: REDUCED.matches ? 'auto' : 'smooth' });
}

// Each map cell is computed by Relate once per plan; revisits are instant and report the time the first visit took.
const cache = new Map();
let planVersion = 0;
const CELL = 0.03;
function designFor(x, y) {
  const key = `${pid()}|${state.viewer}|${planVersion}|${Math.round(x / CELL)}|${Math.round(y / CELL)}`;
  if (cache.has(key)) return cache.get(key);
  const t0 = performance.now();
  const d = wf.designAt(pid(), state.viewer, Math.round(x / CELL) * CELL, Math.round(y / CELL) * CELL, state.plan);
  if (cache.size > 4000) cache.clear();
  const hit = [d, performance.now() - t0];
  cache.set(key, hit);
  return hit;
}

const pageArgs = () => ({ pid: pid(), name: wf.productName(pid()), plan: state.plan, lines: wf.lines(pid()), facts: wf.facts(pid()), recipe: recipeNotes(wf, pid()) });
function draw(x, y) {
  let found;
  try { found = view === 'design' && sc?.design ? sc.design : designFor(x, y)[0]; } catch { return; } // Relate refused: the page stays as it was (on Design the canvas says so)
  const slots = ['hero', ...state.plan.map(s => s.concern)];
  const { design } = keepSlots(found, state.design, slots); // a slot with nothing near the ring keeps its section
  state.design = design;
  const k = decode(styleAt(x, y, state.info), wf.palettes());
  const args = pageArgs();
  $('#viewPage').innerHTML = renderPage({ ...args, design, k, changed: state.changed, old: state.old, showWhy: state.showWhy,
    cards: wf.patternCards(), roles: sectionRoles(wf, state.plan), kept: state.moved ? topWorry(wf, state.viewer) : null });
  $('#surfaces').innerHTML = renderSurfaces({ lines: args.lines, changed: state.changed, old: state.old, uses: state.showWhy ? usesOf() : null, url: surfUrl() });
  state.pos = { ...(state.pos || {}), [state.market]: [x, y] };
  save('pos', state.pos);
  markSurfaces();
}
// Which facts each line uses, for the Why on the other surfaces.
const usesOf = () => Object.fromEntries(wf.query('MATCH (cl:Claim {product: $p})-[:USES]->(f:Fact) RETURN cl.key AS k, collect(f.key) AS f ORDER BY k', { p: pid() }).map(r => [r.k, r.f]));

// The preview switch: one surface at a time; a dot on a surface whose lines changed.
function setSurf(s) {
  state.surf = s;
  document.querySelectorAll('[data-surf]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.surf === s)));
  const canvasUp = view === 'design' && !$('#mapHost').hidden; // while the model view is up there is no canvas: the plain page shows
  $('#viewPage').hidden = s !== 'page' || canvasUp; // on Design the page is the canvas's own pane, with its gutters and paths
  $('#scPane').hidden = s !== 'page' || !canvasUp;
  $('#surfaces').hidden = s === 'page';
  $('#surfaces').dataset.show = s;
}
function markSurfaces() {
  const hit = new Set([...state.changed].map(surfaceOf));
  document.querySelectorAll('[data-surf]').forEach(b => {
    const on = hit.has(b.dataset.surf);
    b.classList.toggle('has-dot', on);
    b.querySelector('.sr-only')?.remove();
    if (on) b.insertAdjacentHTML('beforeend', '<span class="sr-only"> (lines changed)</span>');
  });
}
document.querySelectorAll('[data-surf]').forEach(b => b.addEventListener('click', () => setSurf(b.dataset.surf)));
setSurf('page');

function refreshPlan(as) {
  state.plan = wf.pagePlan(pid(), state.viewer);
  planVersion += 1;
  if (view === 'design') syncCanvas(as);
  const p = state.pos?.[state.market] || posFor({}, state.info);
  draw(p[0], p[1]);
}

// ---------- style sliders (voice, colour, copy, finish); the map sets density and loudness ----------
function buildSliders() {
  $('#tasteSliders').innerHTML = pairs.filter(p => STYLE_DIMS.includes(p.dim)).map(p => `<label class="slider"><span>${esc(p.poles[0].label)}</span>
    <input type="range" min="0" max="100" value="${Math.round(state.style[p.dim] * 100)}" data-dim="${p.dim}" aria-label="${esc(p.question)}">
    <span>${esc(p.poles[1].label)}</span></label>`).join('');
  $('#tasteSliders').querySelectorAll('input').forEach(inp => inp.addEventListener('input', () => {
    state.style[inp.dataset.dim] = inp.value / 100;
    save('style', state.style);
    sc?.refresh({ taste: state.style, as: 'change style' });
  }));
}

// ---------- step 6: keep it true ----------
function renderFacts() {
  ownLabels(); // after every edit and undo: a real bar's label says when its recipe was edited, and the soya caveat is read again
  const recipe = wf.recipe(pid());
  $('#recipe').innerHTML = recipeRows(wf, pid(), state.lastEdit?.change?.with || state.lastEdit?.change?.add);
  $('#addPart').innerHTML = '<option value="">to the bar</option>' +
    recipe.filter(x => x.kind === 'part').map(x => `<option value="${esc(x.name)}">to ${esc(x.name)}</option>`).join('');
  const f = wf.facts(pid());
  const cur = state.market === 'us' ? '$' : '₹';
  const nums = [['mrp', state.market === 'us' ? 'List price ($)' : 'MRP (₹)'], ['sale_pct', 'Sale (% off)'], ['code_pct', 'Code (% off)'],
    ['ship_threshold', `Free shipping over (${cur})`], ['ship_fee', `Shipping fee (${cur})`], ['emi_months', state.market === 'us' ? 'Payments' : 'EMI months'],
    ['return_days', 'Return days'], ['review_count', 'Reviews'], ...(f.rival_name ? [['rival_price', `Rival price (${cur})`]] : [])]; // no rival in the file: no rival price to set
  $('#nums').innerHTML = nums.map(([k, lab]) => `<label for="n-${k}">${lab}</label><input id="n-${k}" data-fact="${k}" type="number" min="0" step="${['emi_months', 'return_days', 'review_count'].includes(k) ? 1 : 'any'}" value="${f[k]}">`).join('');
  $('#rivalNote').innerHTML = f.rival_name ? rivalNote(f) : ''; // no rival in the file: no sentence about one
  $('#rivalNote').hidden = !f.rival_name;
}

// An engine refusal in the copy deck's words where it has them.
function editError(change, msg) {
  const id = change.with || change.add;
  if (id && /unknown ingredient/.test(msg)) {
    const guess = wf.searchIngredients(id.replace(/^[a-z]{2}:/, '').split('-')[0], 1)[0];
    return guess ? `We do not know that ingredient. Did you mean ${nice(guess.id)}?` : 'The change did not apply. Nothing was rewritten.';
  }
  if (['mrp', 'rival_price'].includes(change.fact)) return 'Enter a price above 0.';
  return plainError(msg);
}

function doEdit(chip) {
  if (wf.act(editName(chip), () => doEdit1(chip)) && recipeChange(chip)) hood.swapped().catch(() => {}); // no panel to report a failed walk in: the change itself already printed
}
function doEdit1(chip) {
  const change = chip.value === 'low' ? { ...chip, value: Math.round(wf.facts(pid()).mrp * 0.75) } : chip;
  state.old = wf.lines(pid());
  const factsBefore = wf.facts(pid());
  const before = wf.conflicts(pid(), state.viewer, 0), deepBefore = wf.conflicts(pid(), state.viewer);
  let res;
  try { res = wf.edit(pid(), change); } catch (err) { whyShell(editError(change, err.message), ''); renderFacts(); return; } // inputs show the stored values again
  state.lastEdit = { ...res, change };
  state.changed = new Set(res.lines.map(l => l.claim));
  state.moved = true;
  asides.clear(); // a changed recipe can change what a set-aside touches
  const planBefore = state.plan.map(s => s.concern);
  refreshPlan();
  renderFacts();
  const ctx = { planBefore, oneHop: before, deepBefore, deep: wf.conflicts(pid(), state.viewer), oneHopAfter: wf.conflicts(pid(), state.viewer, 0) };
  const key = `${state.market}|${JSON.stringify(chip)}`;
  state.stories[key] = { res, change, ctx, old: state.old, factsBefore };
  renderWhy(res, change, ctx, key);
  return true;
}

// Undo: the change put back, and the lines it rewrote approved again in the wording they had.
function undo(key, mine = true) { // mine: false when the hood's Reset asks; it reports for itself and keeps the focus
  const story = state.stories[key];
  if (!story) return;
  if (wf.act('undo', () => undo1(key, story, mine)) && mine && recipeChange(story.change)) hood.swapped().catch(() => {});
}
function undo1(key, story, mine) {
  try {
    wf.edit(pid(), undoOf(story.change, story.factsBefore));
    for (const l of story.res.lines.filter(x => x.was_approved)) wf.approve(pid(), l.claim, l.before);
  } catch (err) { whyShell(plainError(err.message), ''); return; }
  delete state.stories[key];
  asides.clear();
  state.changed = new Set(); state.old = {}; state.lastEdit = null;
  $('#why').hidden = true; showStory(true);
  refreshPlan(); renderFacts();
  if (mine && $('#moreSheet').hidden) $('#tryFirst').focus();
  return true;
}

// Before a change: the two chips and "Make the switch". After: the count, the chain and "Undo" on the same button.
const showStory = on => {
  $('#swapChips').hidden = !on; $('#chainEmpty').hidden = !on; $('#ttSum').hidden = on;
  if (on) { state.undoKey = null; $('#tryFirst').textContent = 'Make the switch'; }
  // one red button at a time: the switch before it is made, Next after
  $('#tryFirst').classList.toggle('red', on); $('#tryFirst').classList.toggle('ghost', !on);
  $('#trueNext').classList.toggle('red', !on); $('#trueNext').classList.toggle('ghost', on);
};
// Every why panel: a one-line result, then the body behind Why. A message with no body (an error) stays on screen.
function whyShell(sum, body, more = '', open = false) { // open: the body shows without Why (the rewritten lines and the path of one)
  const why = $('#why'); why.hidden = false;
  why.innerHTML = `<p class="why-sum${body ? ' why-only' : ''}">${esc(sum)}</p>${body ? `<div${open ? '' : ' class="why-only"'}>${body}${more ? `<p class="why-btns">${more}</p>` : ''}</div>` : ''}`;
}

// ---------- why: an Iris-like string, plus the depth flip ----------
function renderWhy(res, change, ctx, key) {
  const why = $('#why');
  const { sum, body, more, pick } = whyParts(res, change, ctx, state.plan);
  whyShell(sum, body || ' ', more, Boolean(pick));
  $('#ttSum').innerHTML = ttSumHtml(res, change, ctx);
  showStory(false);
  $('#swapChips').hidden = $('#tryFirst').parentElement.hidden || JSON.stringify(change) !== $('#tryFirst').dataset.try; // the switch stays named over its result
  state.undoKey = key; $('#tryFirst').textContent = 'Undo'; // the same button takes the change back
  $('#tryFirst').classList.remove('pulse');
  $('#ttSum').querySelectorAll('.tt-n').forEach(b => countUp(b, +b.dataset.n, 700));
  $('#ttSum').classList.toggle('play', !REDUCED.matches);
  if (!$('#moreSheet').hidden) closeSheet(); // a change from the sheet: show its result on the panel
  firstChange();
  if (!pick) return;
  $('#whyList').insertAdjacentHTML('beforeend', '<button class="pill small red" type="button" id="whyReview" aria-haspopup="dialog"></button>');
  $('#whyReview').onclick = () => reviewLines(res);
  paintReview(res);
  why.querySelectorAll('.why-list button[data-claim]').forEach(b => b.addEventListener('click', () => {
    why.querySelectorAll('.why-list button[data-claim]').forEach(x => x.classList.toggle('dark', x === b));
    drawPath(res.lines.find(x => x.claim === b.dataset.claim), change);
  }));
  drawPath(pick, change);
}
// The rewritten lines are drafts (Claim.approved is false after a rewrite). Approve sets it true in the graph in this tab,
// in the wording on screen; set aside leaves the draft. Either way the decision goes to the tray with the line's path.
const approvedNow = () => new Set(wf.claims(pid()).filter(c => c.approved).map(c => c.key));
function paintReview(res) {
  const b = $('#whyReview'), ok = approvedNow(), aside = res.aside?.size ?? 0, left = res.lines.filter(l => !ok.has(l.claim)).length - aside;
  if (!b) return;
  b.textContent = left ? `Review ${left} line${left === 1 ? '' : 's'}` : aside ? `${res.lines.length - aside} approved, ${aside} set aside` : 'All approved';
  b.classList.toggle('red', left > 0);
  const stale = $('#whyList .why-note'); // "Approved, now untrue" stops being so once each of those lines is approved in its new wording
  if (stale) stale.hidden = !res.lines.some(l => l.was_approved && !ok.has(l.claim));
  document.querySelectorAll('#whyList button[data-claim]').forEach(x => x.classList.toggle('ok', ok.has(x.dataset.claim)));
}
function reviewLines(res, at = null) {
  const ok = approvedNow(), aside = res.aside ??= new Set(); // set aside here stays out of "Approve all" until it is opened again
  const left = res.lines.filter(l => !ok.has(l.claim) && !aside.has(l.claim)), l = at ?? left[0] ?? res.lines.find(x => aside.has(x.claim)) ?? res.lines[0];
  const pathOf = x => x.path.map((id, i) => (i === x.path.length - 1 ? lineName(id) : nice(id))), done = ok.has(l.claim); // the path ends on the line itself
  const log = (x, decision, from) => trail.add({ what: lineName(x.claim), kicker: x.claim, decision, before: x.before, after: x.after, path: pathOf(x),
    where: decision === 'approve' ? 'Written to the graph in this tab: this line is approved in this wording.' : 'Left as a draft. Nothing was written.' }, from);
  const end = () => { paintReview(res); setTimeout(() => $('#whyReview')?.focus()); };
  popup({
    kicker: l.claim, title: lineName(l.claim),
    html: `${diffHtml(l.before, l.after)}${pathChips(pathOf(l))}
      <p class="dc-pips" aria-hidden="true">${res.lines.map(x => `<i class="${ok.has(x.claim) ? 'approve' : aside.has(x.claim) ? 'reject' : ''}${x === l ? ' at' : ''}"></i>`).join('')}<span>${res.lines.indexOf(l) + 1} of ${res.lines.length}</span></p>`,
    actions: done ? [{ id: 'close', label: 'Approved', cls: 'ghost' }]
      : [{ id: 'approve', label: 'Approve', key: 'a', cls: 'dark' }, { id: 'reject', label: 'Set aside', key: 'sr' },
        ...(left.length > 1 && left.includes(l) ? [{ id: 'all', label: `Approve all ${left.length}`, cls: 'ghost' }] : [])],
    onPick(d, _, from) {
      if (d === 'close') return end();
      for (const x of d === 'all' ? left : d === 'approve' ? [l] : []) { wf.approve(pid(), x.claim); aside.delete(x.claim); log(x, 'approve', from); }
      if (d === 'reject') { aside.add(l.claim); log(l, 'reject', from); }
      const next = d === 'all' ? null : left.find(x => x !== l);
      if (next) reviewLines(res, next); else end();
    },
    onClose: () => paintReview(res),
  });
}
// On a wide screen the preview scrolls itself to the first rewritten line; the page around it stays put.
function firstChange() {
  const el = document.querySelector(`#${state.surf === 'page' ? 'viewPage' : 'surfaces'} .pg-new`);
  if (el) showInPreview(el);
}

function drawPath(line, change) {
  state.lastPath = [line, change]; // drawn again when Why opens: a hidden panel has no size to draw in
  const host = $('#whyPath');
  host.innerHTML = pathHtml(wf, line, change);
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

// ---------- one supplier change across the real catalogue ----------
let cat, catLoad, catBusy = false; // loaded on the first press, never at boot; one load even if presses overlap
let runId = 0; // bumped when the market or reader changes; a slower result from before is dropped
// The catalogue story is the US one (pea protein to whey), so India labels it as the US example.
function catLabel() {
  const part = cat ? cat.data.demo.part.replace(/^en:/, '') : 'pea-protein', n = cat ? cat.data.n.toLocaleString('en-US') : '1,000';
  $('#catBtn').textContent = `${state.market === 'us' ? 'Same switch' : 'US example'} on ${n} real bars`;
  $('#catBtn').title = `A shared ${part} supplier switches to ${cat ? bare(cat.data.demo.with) : 'whey-protein-isolate'}`;
}
function clearOutputs() { runId += 1; clearStale($); } // a slower result from before is dropped too
function loadCat() {
  catLoad ??= (async () => {
    let data;
    try { data = await catData(); } catch (err) { catLoad = null; throw err; } // nothing loaded yet: the next press retries
    wf.act('load real bars', () => loadCatalogue(wf, data, [data.demo.part]));
    const index = new Map(data.products.map(([code, name], i) => ['off:' + code, [i, name]]));
    cat = { data, index, change: { part: `supplier/${data.demo.part}`, swap: data.demo.part, with: data.demo.with } };
    catLabel();
  })(); // a failed load keeps its rejection: products may be half in the graph, so it is not loaded twice
  return catLoad;
}
const bare = id => id.replace(/^[a-z]+:/, ''); // en:, fr:, off:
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
    let hit, old, after, path = [], why = null;
    try {
      old = facts(wf, touched(wf, change));
      const undoCat = apply(wf, change);
      try {
        hit = touched(wf, change);
        const now = facts(wf, hit);
        after = Object.fromEntries(hit.map(p => [p, text(now, p)]));
        if (hit.length) { path = cause(wf, change, hit[0]); why = allergenPath(wf, change.with); } // read while the switch is applied
      } finally {
        apply(wf, undoCat); // the switch is a preview: the graph always goes back
      }
    } catch (err) { $('#catCount').textContent = `The switch did not run: ${err.message}`; return; }
    const rewrite = hit.filter(p => { const was = text(old, p); return Object.keys(after[p]).some(k => after[p][k] !== was[k]); });
    $('#catCount').innerHTML = `${rewrite.length} of ${data.n.toLocaleString('en-US')} bars would need lines rewritten if a shared supplier made this switch.
      <span class="cat-note">The supplier link is a test setup.</span>`;
    $('#catPath').innerHTML = path.length ? causeHtml(path, why) : '';
    drawRipple($('#catRipple'), data.n, rewrite.map(p => index.get(p)[0]));
    reveal($('#catRipple')); reveal($('#catCount'));
  } finally {
    catBusy = false; btn.removeAttribute('aria-busy');
  }
}
$('#catBtn').addEventListener('click', runCatalogue);

// ---------- before you change it: one walk from an ingredient or allergen to every product and line it reaches ----------
let allergens;
function nodeOf(text) {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  const id = t.includes(':') ? t : `en:${t.replace(/\s+/g, '-')}`;
  allergens ??= wf.query('MATCH (a:Allergen) RETURN a.id AS id ORDER BY id').map(r => r.id);
  const al = allergens.find(a => a === id || nice(a) === t); // milk is the allergen; dairy the ingredient that carries it
  if (al) return { kind: 'Allergen', id: al, label: nice(al) };
  return wf.query('MATCH (i:Ingredient {id: $i}) RETURN i.id AS id', { i: id }).length ? { kind: 'Ingredient', id, label: nice(id) } : null;
}
$('#impInput').addEventListener('input', ev => {
  allergens ??= wf.query('MATCH (a:Allergen) RETURN a.id AS id ORDER BY id').map(r => r.id);
  const t = ev.target.value.trim().toLowerCase();
  const opts = [...allergens.map(nice).filter(a => a.includes(t)), ...wf.searchIngredients(t, 8).map(x => nice(x.id))];
  $('#impList').innerHTML = [...new Set(opts)].slice(0, 12).map(o => `<option value="${esc(o)}">`).join('');
});
$('#impForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const out = $('#impOut'), node = nodeOf($('#impInput').value), my = runId;
  if (!node) { out.textContent = 'That is not in the graph. Try milk or almond.'; return; }
  const data = await barData(); // the 1,000 real bars join the graph on first use
  if (!data || my !== runId) return;
  const t0 = performance.now();
  const rows = wf.act('impact walk', () => wf.impact(node.kind, node.id));
  const ms = performance.now() - t0;
  out.innerHTML = impactHtml({ ...node, rows, pid: pid(), ms, total: data.n });
});

// ---------- open a real bar: its label, one hop and the graph walk, side by side (by code, never by name) ----------
// A result that opens under the buttons is brought into view: on a short window it would open below the fold.
const reveal = el => el.scrollIntoView({ block: 'nearest', behavior: REDUCED.matches ? 'auto' : 'smooth' });
function showBar(bar, sets = barSets(wf, bar)) { $('#barOut').innerHTML = barHtml(wf, bar, sets); reveal($('#barOut')); }
async function barData() {
  try { await loadCat(); return cat.data; } catch (err) { $('#barOut').textContent = `The bars did not load: ${err.message}. Reload to try again.`; return null; }
}
$('#barSearch').addEventListener('input', async ev => {
  const raw = ev.target.value, q = raw.trim().toLowerCase().replace(/\s+/g, '-').replace(/^[a-z]{2}:/, '');
  if (!q) { $('#barList').innerHTML = raw ? '<li>Type a code or an ingredient.</li>' : ''; return; }
  const data = await barData();
  if (!data || ev.target.value !== raw) return; // a newer keystroke owns the list
  const hits = data.products.filter(([code, , recipe]) => code.includes(q) || recipe.some(i => bare(i).includes(q)))
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
  $('#barList').innerHTML = hits.length ? hits.slice(0, 8).map(([code, , recipe]) =>
    `<li><button type="button" data-bar="${esc(code)}"><span class="mono">${esc(code)}</span> ${esc([...recipe].sort((a, b) => bare(b).includes(q) - bare(a).includes(q)).slice(0, 3).map(nice).join(', '))}</button></li>`).join('')
    + (hits.length > 8 ? `<li>8 of ${hits.length} shown</li>` : '') : '<li>No bar matches. Try a code or an ingredient, such as oats.</li>';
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

// ---------- replay an FDA recall: one record by number, from the preregistered replay ----------
$('#recallBtn').addEventListener('click', async () => {
  try { $('#recallOut').innerHTML = recallHtml(await (await fetch('data/recall.json')).json()); }
  catch (err) { $('#recallOut').textContent = `The recall did not load: ${err.message}. Reload to try again.`; }
  reveal($('#recallOut'));
});

// ---------- events ----------
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-try]');
  if (t && t.id === 'tryFirst' && state.undoKey) { undo(state.undoKey); return; }
  if (t) {
    const change = JSON.parse(t.dataset.try), key = `${state.market}|${t.dataset.try}`, story = state.stories[key];
    if (applied(wf.recipe(pid()), change, wf.facts(pid()), story?.change)) { // already in, even after a market round trip or another change
      if (!story) { whyShell('Already switched. Start over to undo.', ''); return; }
      ({ changed: state.changed, old: state.old } = highlights(story)); // its page highlights and its why panel, again
      const [x, y] = state.pos[state.market]; draw(x, y);
      renderWhy(story.res, story.change, story.ctx, key);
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
    state.changed = new Set(); state.old = {}; state.lastEdit = null; $('#why').hidden = true; showStory(true);
    clearOutputs();
    if (restart) { syncPills(); restart(); return; } // an early step stays on its step
    if (!$('#stepGraph').hidden) { syncPills(); startGraph(); return; } // the gate's counts are for the bar on screen
    openStudio();
  }
});
function swapInline(li, part) {
  const old = li.dataset.id;
  li.innerHTML = `<input list="ingList" aria-label="Swap ${esc(nice(old))} for" placeholder="Swap ${esc(nice(old))} for">`;
  const inp = li.querySelector('input');
  inp.focus();
  const go1 = () => { const id = toId(inp.value); if (id) doEdit({ swap: old, with: id, ...(part ? { part } : {}) }); };
  inp.addEventListener('input', () => fillList(inp.value));
  inp.addEventListener('keydown', ev => { if (ev.key === 'Escape') { renderFacts(); swapButton(old, part)?.focus(); } if (ev.key === 'Enter') { ev.preventDefault(); go1(); } });
  inp.addEventListener('change', go1);
}
const swapButton = (id, part) => [...document.querySelectorAll('#viewFacts li[data-id]')].find(li => li.dataset.id === id && (li.dataset.part || undefined) === part)?.querySelector('[data-act="swap"]');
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
$('#readerSelect').addEventListener('change', ev => wf.act('change reader', () => {
  state.viewer = ev.target.value; save('viewer', state.viewer); readerIcon(); clearOutputs(); $('#why').hidden = true; showStory(true);
  if (!$('#stepReader').hidden) { startReader(); return; }
  if ($('#studio').hidden) return; // no page yet to replan
  refreshPlan('change reader');
  if (view === 'grow') renderShip();
}));

// Start over asks first; Escape or Keep going closes the question.
const resetAsk = (open, focus = true) => {
  $('#resetAsk').hidden = !open; $('#resetBtn').setAttribute('aria-expanded', String(open));
  if (focus) (open ? $('#resetNo') : $('#resetBtn')).focus();
};
$('#resetBtn').addEventListener('click', () => resetAsk($('#resetAsk').hidden));
$('#resetNo').addEventListener('click', () => resetAsk(false));
$('#resetAsk').addEventListener('keydown', ev => { if (ev.key === 'Escape') resetAsk(false); });
$('#resetYes').addEventListener('click', async () => {
  if (!DEMO) try { for (const k of ['style', 'viewer', 'pos', 'market', 'step', 'name', 'reached']) localStorage.removeItem(`wf.${k}`); } catch { /* storage blocked */ } // demo never touches a saved journey
  const keep = hostedText && await putGraph(hostedText).then(() => true, () => false); // a hosted graph starts over as itself
  if (keep) return void (history.replaceState(null, '', `${location.pathname}#hosted`), location.reload()); // a hash-only replace would not reload
  location.replace(location.pathname + (DEMO ? location.search : '')); // the demo resets to the demo
});

// ---------- step 7: grow ----------
function download(name, type, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const SHIP_URL = 'https://example.com/daybreak-bar';
const jsonld = () => shipJsonld(wf.facts(pid()), wf.productName(pid()), state.market, pid());
// The address in the field, or the default for the product on screen: a real bar gets its own, never the demo brand's.
function shipUrl() {
  const base = isReal() ? `https://example.com/bar-${realCode}` : pid() === OWN ? 'https://example.com/your-product' : SHIP_URL;
  const v = $('#shipUrl')?.value.trim();
  if (/^https:\/\/example\.com\/(daybreak-bar|your-product|bar-\d+)$/.test(v)) return base; // a default, not a typed address
  try { return /^https?:$/.test(new URL(v).protocol) ? v : base; } catch { return base; }
}
const surfUrl = () => (pid() === OWN ? shipUrl().replace(/^https?:\/\//, '') : undefined); // under the Google title: never the demo brand's address on another product
function shipKit() {
  const p = state.pos?.[state.market] || posFor({}, state.info);
  return brandKit(decode(styleAt(p[0], p[1], state.info), wf.palettes()), wf.productName(pid()), state.market);
}
function cleanPage() {
  const p = state.pos?.[state.market] || posFor({}, state.info);
  return cleanHtml({ ...pageArgs(), design: state.design, k: decode(styleAt(p[0], p[1], state.info), wf.palettes()) });
}
async function pageHtml() {
  const css = await fetch('css/whyform.css').then(r => { if (!r.ok) throw new Error(`css/whyform.css: HTTP ${r.status}`); return r.text(); });
  return pageDoc({ tags: metaTags(wf.lines(pid()), wf.facts(pid()), state.market, wf.productName(pid()), shipUrl()), schema: jsonld(), css, body: cleanPage(),
    note: noteNow() && `${noteNow()} ${OFF_CREDIT}` });
}
let files = {};
const CARDS = [['Page', 'page', 'page.html', 'page'], ['Ads', 'ads', 'ads.txt', 'megaphone'], ['Google', 'google', 'google.txt', 'magnifier'],
  ['AI answer', 'ai', 'ai-answer.txt', 'bubble'], ['Email', 'email', 'email.txt', 'envelope']];
function renderShip() {
  const l = wf.lines(pid()), f = wf.facts(pid()), name = wf.productName(pid());
  const ad = adParts(l); // too few true lines: the export leaves the ad out
  const adTxt = ad ? [...ad.headlines.map((h, i) => `Headline ${i + 1}: ${h} (${chars(h)}/${HEADLINE})`),
    ...ad.descriptions.map((d, i) => `Description ${i + 1}: ${d} (${chars(d)}/${DESCRIPTION})`)].join('\n') + '\n' : '';
  const google = `Google title: ${l['seo.title']}\nGoogle description: ${l['seo.description']}\n`;
  const answer = `Answer engines: ${l['aeo.answer']}\n`, email = `Email subject: ${l['email.subject']}\n`;
  const copy = adTxt + google + answer + email;
  const mcp = JSON.stringify({ mcpServers: { whyform: { url: 'https://whyform-mcp.told-you-so.workers.dev/mcp' } } }, null, 2);
  const mcpLocal = JSON.stringify({ mcpServers: { whyform: { command: 'python', args: ['-m', 'whyform.mcp'], cwd: '/path/to/whyform' } } }, null, 2);
  const kit = shipKit(), url = shipUrl();
  const { wordmarkSvg, tokens, css: brandCss, md: brandMd, ...brand } = kit;
  const kw = keywordsTxt(keywords(wf, pid()));
  const swatches = kit.palette.colours.map(c => `<span class="ship-sw" style="background:${c.hex}" title="${c.role} ${c.hex}, ${c.ratio}:1 against ${c.on}"></span>`).join('');
  const row = (file, what, preview = '') => `<li class="ship-row"><div><b>${file}</b><p>${what}</p>${preview}</div>
    <button class="pill small" type="button" data-dl="${file}" aria-label="Download ${file}">Download</button></li>`;
  files = {
    'page.html': ['text/html', pageHtml],
    'ads.txt': ['text/plain', () => adTxt],
    'ads.csv': ['text/csv', () => adsCsv(l, usesOf(), noteNow())],
    'google.txt': ['text/plain', () => google],
    'ai-answer.txt': ['text/plain', () => answer],
    'email.txt': ['text/plain', () => email],
    'schema.json': ['application/ld+json', jsonld],
    'copy.txt': ['text/plain', () => copy],
    'sitemap.xml': ['application/xml', () => sitemapXml(url)],
    'robots.txt': ['text/plain', () => robotsTxt(url)],
    'llms.txt': ['text/plain', () => llmsTxt(l, f, name)],
    'brand.json': ['application/json', () => JSON.stringify(brand, null, 2)],
    'tokens.json': ['application/json', () => tokens],
    'brand.css': ['text/css', () => brandCss],
    'brand.md': ['text/markdown', () => brandMd],
    'wordmark.svg': ['image/svg+xml', () => wordmarkSvg],
    'product.png': ['image/png', () => fetch('img/product.png').then(r => { if (!r.ok) throw new Error(`img/product.png: HTTP ${r.status}`); return r.arrayBuffer(); })],
    'keywords.txt': ['text/plain', () => kw],
  };
  // the gallery: each surface as a live card drawn from the graph as it is now; a red dot where lines were rewritten
  const hit = new Set([...state.changed].map(surfaceOf)), p = state.pos?.[state.market] || posFor({}, state.info);
  const page = renderPage({ ...pageArgs(), design: state.design, k: decode(styleAt(p[0], p[1], state.info), wf.palettes()), changed: state.changed, old: state.old, interactive: false, showWhy: false });
  const surfs = renderSurfaces({ lines: l, changed: state.changed, old: state.old, url: surfUrl() });
  $('#growCards').innerHTML = CARDS.map(([label, surf, , ic], i) => `<li class="g-${surf}" style="--i:${i}"><button type="button" class="g-card${hit.has(surf) ? ' has-dot' : ''}" data-why="${surf}">
    <span class="g-label">${icon(ic)}${label}${hit.has(surf) ? '<span class="sr-only"> (lines changed)</span>' : ''}</span>
    <span class="g-thumb" aria-hidden="true">${surf === 'page' ? page : `<span class="surfaces" data-show="${surf}">${surfs}</span>`}</span></button></li>`).join('')
    // the way on: plan a graph for a person's own product (the sample run until the site goes live)
    + `<li class="g-own" style="--i:${CARDS.length}"><a class="g-card g-next" href="${LIVE ? 'app.html' : 'app.html?mock=1'}"><span class="g-label">${icon('page')}${LIVE ? 'Your product' : 'Watch a sample run'}</span><span class="g-own-ic" aria-hidden="true">${icon('note')}</span><span class="g-own-say">${LIVE ? 'Plan a graph for your own product.' : 'A replay of a recorded plan.'} Leaves the studio.</span></a></li>`; // 15 words on this step
  { const t = $('#growCards .g-page .g-thumb'), pg = t?.firstElementChild; if (pg?.offsetWidth) pg.style.transform = `scale(${t.clientWidth / pg.offsetWidth})`; } // the whole page width in its card, not cut on the right
  $('#ship').innerHTML = `
    <label class="ship-url">Page address <input id="shipUrl" type="url" value="${esc(url)}" spellcheck="false"></label>
    <ul class="ship-list">
    ${row('schema.json', 'Product schema for search engines.', `<pre class="sf-code">${esc(jsonld())}</pre>`)}
    ${row('copy.txt', 'Ads, search and email copy, and the AI answer as plain text for the visible page.')}
    ${row('ads.csv', 'The same lines as a table for a spreadsheet or an ads tool, with the facts each line reads.')}
    ${row('sitemap.xml', 'One entry for the page address, dated today.')}
    ${row('robots.txt', 'Lets every crawler in and points to the sitemap.')}
    ${row('llms.txt', 'A plain summary for AI assistants: allergens, price and returns. Google says Search does not use it.', `<pre class="sf-code">${esc(llmsTxt(l, f, name))}</pre>`)}
    ${row('keywords.txt', 'Search phrases taken from the facts and the reader worries. Search volumes not measured.', `<pre class="sf-code">${esc(kw)}</pre>`)}
    ${row('brand.json', `Palette, type and voice from your taste. Colours: ${esc(kit.palette.name)}. Display face: ${esc(kit.type.display)}.`, `<div class="ship-sws">${swatches}</div>`)}
    ${row('tokens.json', 'The colours as W3C design tokens, each with its role, use and contrast. Figma token plugins such as Tokens Studio read this format.')}
    ${row('brand.css', 'The colours as CSS variables.')}
    ${row('brand.md', 'Each colour with its role, use and contrast ratio, and why your taste picked this palette.', `<pre class="sf-code">${esc(kit.md)}</pre>`)}
    ${row('wordmark.svg', 'The product name in your display face and brand colour.', `<div class="ship-wm">${wordmarkSvg}</div>`)}
    ${row('product.png', 'The drawn wrapper as a 1200 by 1200 image. The product schema points to it.')}
    </ul>
    <div class="ship-item"><b>Hand it to an agent</b><p>Run Whyform as an MCP server so a coding agent can grow the page through the same graph.</p><pre class="sf-code">${esc(mcp)}</pre><p>Hosted, no install: what-if only, nothing is kept. Or run it from a clone:</p><pre class="sf-code">${esc(mcpLocal)}</pre></div>`;
  $('#shipUrl').onchange = () => { renderShip(); $('#shipUrl').focus(); }; // the rerender replaces the input
  const more = Object.keys(files).length - CARDS.length; // files that have no card of their own
  $('#moreFilesSum').innerHTML = `${icon('files')}+${more}`;
  $('#moreFilesSum').setAttribute('aria-label', `More files: ${more}`);
}
async function dl(file) {
  const [type, make] = files[file];
  let body;
  try { body = await make(); } catch { $('#kitNote').textContent = `Could not fetch ${file}. Check your connection.`; return; }
  try { download(file, type, body); } catch { $('#kitNote').textContent = 'Your browser blocked the download. Allow downloads for this site and try again.'; }
}
$('#viewShip').addEventListener('click', ev => {
  const d = ev.target.closest('[data-dl]'), w = ev.target.closest('[data-why]');
  if (d) { $('#kitNote').textContent = ''; dl(d.dataset.dl); } // a new click clears an old failure
  if (w) openCard(w.dataset.why);
});
// A card opens large, as the preview of that surface with its Why lines and its own Download. Escape or Close shuts it.
let cardFrom = null;
function openCard(surf) {
  cardFrom = document.activeElement;
  setSurf(surf);
  $('#studio').classList.add('open');
  $('#surfDl').dataset.dl = CARDS.find(c => c[1] === surf)[2];
  $('#surfDl').setAttribute('aria-label', `Download ${CARDS.find(c => c[1] === surf)[0]}`);
  $('#previewClose').focus();
}
function closeCard() {
  if (!$('#studio').classList.contains('open')) return;
  $('#studio').classList.remove('open');
  cardFrom?.focus();
}
$('#previewClose').addEventListener('click', closeCard);
$('#surfDl').addEventListener('click', () => { $('#kitNote').textContent = ''; dl($('#surfDl').dataset.dl); });
$('#preview').addEventListener('keydown', ev => { if (ev.key === 'Escape') closeCard(); });
$('#kitBtn').addEventListener('click', async () => { // one file at a time: the browser may ask once to allow several downloads
  $('#kitNote').textContent = '';
  const btn = $('#kitBtn');
  for (const file of ['page.html', 'ads.csv', 'copy.txt', 'schema.json', 'llms.txt', 'sitemap.xml', 'robots.txt', 'keywords.txt', 'brand.json', 'tokens.json', 'brand.css', 'brand.md', 'wordmark.svg', 'product.png']) {
    await dl(file); await new Promise(r => setTimeout(r, 250));
  }
  btn.classList.add('done'); setTimeout(() => btn.classList.remove('done'), 2000); // a tick on the button for two seconds
});

// ---------- graph canvas controls ----------
document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('[data-mode]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  canvas?.setMode(b.dataset.mode);
}));
$('#hops').addEventListener('input', ev => { $('#hopsVal').textContent = ev.target.value; drawGraph(); });
$('#spacing').addEventListener('input', ev => { $('#spacingVal').textContent = `${ev.target.value}%`; canvas?.setSpacing(ev.target.value / 100); });
$('#fitBtn').addEventListener('click', () => canvas?.fit());
$('#restoreBtn').addEventListener('click', () => { $('#spacing').value = 100; $('#spacingVal').textContent = '100%'; canvas?.resetPlacements(); });
// The gear and the More files chip: Escape or a click outside closes them.
document.addEventListener('keydown', ev => {
  const pop = ev.target.closest?.('details.gear, details.more-files');
  if (ev.key === 'Escape' && pop?.open) { pop.open = false; pop.querySelector('summary').focus(); }
});
document.addEventListener('click', ev => {
  for (const pop of document.querySelectorAll('details.gear[open]')) if (!pop.contains(ev.target)) pop.open = false;
  if (!$('#resetAsk').hidden && !ev.target.closest('.reset')) resetAsk(false, false);
});

boot();

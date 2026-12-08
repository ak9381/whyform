import { Whyform, checkFact, NAME_MAX } from './engine.js';
import { adParts, chars, HEADLINE, DESCRIPTION } from './claims.js';
import { NEUTRAL, decode, renderPage, renderSurfaces, cleanPage as cleanHtml } from './page.js';
import { GraphCanvas, LAYERS } from './canvas.js';
import { DesignMap } from './map.js';
import { loadCatalogue, touched, facts, lines, apply, cause, allergenPath, barSets, oneHopMiss } from './catalogue.js';
import { drawRipple } from './ripple.js';
import { metaTags, sitemapXml, robotsTxt, llmsTxt, brandKit, keywords, keywordsTxt, jsonld as shipJsonld } from './shippack.js';
import { STEPS, NEXT, BECAUSE, clearStale, applied } from './journey.js';
import { planItems, checkDecision, approvalsJsonl, proposedChip, mappingWords, runChip, decisionLine, runEvidence, SAVED_NOTE, openedLabel, sourceChip,
  FALLBACK, BUILT_TITLE, PICK_LABEL, NOT_PLAN, isPlan, link, builtFrom, builtFromHtml } from './sources.js';
import { nice, plainError, readerName } from './labels.js';
import { esc, recipeNotes, recipeRows, rivalNote, whyParts, pathHtml, highlights, causeHtml, barHtml, nodeCard, surfaceOf, askFirst, undoOf,
  sectionRoles, topWorry, keepSlots, recallHtml } from './views.js';

const PRODUCT = { us: 'daybreak-bar-us', in: 'daybreak-bar' };
const STYLE_DIMS = ['voice', 'colour', 'copy', 'texture'];         // set by sliders; density and signal come from the map
const $ = s => document.querySelector(s);
// ?demo=whey lands on the US whey change, ?demo=ghee on the India ghee one; a demo ignores and never writes saved state.
const DEMO_AT = new URLSearchParams(location.search).get('demo'), DEMO = ['whey', 'ghee'].includes(DEMO_AT);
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
let wf, pairs, viewers, map, canvas;
const pid = () => PRODUCT[state.market];

async function boot() {
  try {
    wf = await Whyform.load({ graphUrl: 'data/graph.json', wasmUrl: 'vendor/relate/relate_bg.wasm' });
  } catch (err) {
    const download = /fetch|network|HTTP|JSON|graph/i.test(err.message);
    $('#boot').innerHTML = download
      ? '<p class="boot-t">The graph did not load. Check your connection and try again.</p><p><button class="pill red" type="button" id="bootRetry">Try again</button></p>'
      : '<p class="boot-t">This browser could not start Relate. Try a current Chrome, Edge, Firefox or Safari.</p>';
    $('#bootRetry')?.addEventListener('click', () => location.reload());
    return;
  }
  const [{ n }] = wf.query('MATCH (x) RETURN count(x) AS n');
  const [{ r }] = wf.query('MATCH ()-[x]->() RETURN count(x) AS r');
  $('#bootStatus').textContent = `${n.toLocaleString()} nodes, ${r.toLocaleString()} relationships`;
  pairs = wf.tastePairs();
  viewers = wf.viewers();
  $('#readerSelect').innerHTML = viewers.map(v => `<option value="${v.id}">${esc(readerName(v))}</option>`).join('');
  $('#boot').hidden = true;
  try { if (saved('name')) rename(saved('name')); } catch { /* a stored name that no longer passes stays out */ }
  if (DEMO) {
    state.market = DEMO_AT === 'ghee' ? 'in' : 'us'; state.viewer = 'allergy-parent';
    finishTaste({}, mapInfo(), false);
    go('true');
    $('#tryFirst').classList.add('pulse');
    $('#tryFirst').focus();
    return;
  }
  const step = { audience: 'reader', studio: 'design', ship: 'grow' }[saved('step')] || saved('step') || 'brief'; // older saved names
  reached = Math.max(0, STEPS.indexOf(step === 'profile' ? 'taste' : step), saved('reached') ?? 0);
  if (step === 'profile') startProfile(); else if (step === 'taste') startTaste(); else go(step); // 'taste' is saved mid-pairs
}

// ---------- the journey rail: the only navigation ----------
let stepAt = 0, reached = 0, seen = '';
function setStep(name) {
  const at = stepAt = STEPS.indexOf(name);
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
  document.documentElement.style.setProperty('--rail', `${$('.journey').offsetHeight}px`); // the sticky panel starts below the rail
  save('step', name);
  // a new step or screen: focus its heading, so a keyboard or screen-reader user hears where they are (not on first load)
  const sec = document.querySelector('.step:not([hidden]), #studio:not([hidden])'), key = `${sec.id}|${name}`;
  if (sec.id === 'studio') $('#studioTitle').textContent = $(`.journey button[data-step="${name}"]`).textContent;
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

// ---------- step 1: the brief ----------
let restart = null; // the early step on screen, re-run when the market changes there
function syncPills() { document.querySelectorAll('[data-market]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.market === state.market))); }

// The name is a fact in the graph: an edit through the engine, so every line and download that uses it is rewritten.
function rename(value) {
  const name = checkFact('name', value);
  for (const p of Object.values(PRODUCT)) if (wf.productName(p) !== name) wf.edit(p, { fact: 'name', value: name });
  save('name', name);
}

// The latest completed run in the graph, or null. Only a real Claude run lets the page say Claude planned anything.
const lastRun = () => runEvidence(wf).filter(r => r.status === 'complete').sort((a, b) => a.planned_at.localeCompare(b.planned_at)).at(-1) || null;

function startBrief() {
  show('stepBrief'); setStep('brief'); restart = startBrief;
  const run = lastRun();
  $('#briefClaude').hidden = !(run && run.proposed_by === 'claude' && !run.fixture && !run.scripted);
  if (run?.note) $('#briefNote').textContent = `"${run.note}"`;
  const paint = () => document.querySelectorAll('[data-brief-market]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.briefMarket === state.market)));
  document.querySelectorAll('[data-brief-market]').forEach(b => { b.onclick = () => { state.market = b.dataset.briefMarket; save('market', state.market); syncPills(); paint(); }; });
  const nameIn = $('#briefName');
  nameIn.value = wf.productName(pid());
  const check = () => { // blank: the button waits; a name the engine refuses: say what fits
    const v = nameIn.value;
    let err = '';
    if (!v.trim()) err = 'Give the product a name.';
    else try { checkFact('name', v); } catch { err = `Up to ${NAME_MAX} characters on one line.`; }
    $('#briefNameErr').textContent = err;
    $('#briefNext').disabled = Boolean(err);
    return !err;
  };
  nameIn.oninput = check;
  nameIn.onchange = () => { if (check()) rename(nameIn.value); };
  $('#briefNext').onclick = () => { if (check()) { rename(nameIn.value); startGraph(); } };
  check(); paint();
}

// ---------- step 2: the plan, the owner's approval, the saved run, then the graph itself ----------
// Decisions come only from this person's clicks: nothing is decided in advance and nothing is uploaded.
const gate = { plan: null, brief: null, run: null, decisions: new Map(), editing: null };
// run.json counts only when it is the opened plan's own run
const gateRun = () => (gate.run && gate.plan && gate.run.id === gate.plan.run ? gate.run : null);
const undecided = () => planItems(gate.plan).filter(x => x.source.counted && !gate.decisions.has(x.item));
const OPEN = `<p class="gate-open"><label>${esc(PICK_LABEL)} Add its run.json and brief.json too.
  <input type="file" id="planFile" accept=".json,application/json" multiple></label></p>`;

function startGraph() {
  show('stepGraph'); setStep('graph'); restart = null;
  $('#graphBack').onclick = startBrief;
  $('#graphNext').onclick = startTaste;
  const run = lastRun();
  if (run) paintRun(run); else if (gate.plan) paintGate(); else paintBuilt();
  drawGraph();
}

// The saved run, read-only, from the Run, Need, Source and Approval nodes in the graph.
function paintRun(run) {
  $('#graphHow').hidden = false;
  $('#graphTitle').textContent = run.scripted || run.fixture ? 'Here is the plan, from a test run.' : 'Here is the plan the owner approved.';
  $('#graphLabel').textContent = runChip(run);
  $('#graphBody').innerHTML = `<blockquote class="gate-note">${esc(run.note)}</blockquote>` + run.needs.map(n => `
    <section class="gate-need"><h2>${esc(n.what)}</h2><p>${esc(n.why)}</p>${n.sources.map(s => `
      <div class="gate-src">
        <p><b>${esc(s.name)}</b> · ${esc(s.licence)} · ${link(s.url)} <span class="gate-chip">${esc(proposedChip(s.proposed_by, run.fixture))}</span></p>
        <ul>${s.decisions.map(d => `<li>${esc(decisionLine(d))}</li>`).join('') || '<li>No decision recorded.</li>'}</ul>
        <p class="mono">${s.nodes == null ? 'Not imported.' : `Imported ${s.nodes.toLocaleString()} nodes and ${s.rels.toLocaleString()} relationships.`}</p>
      </div>`).join('')}</section>`).join('');
}

const ASK = { reject: 'Why reject it?', use: 'The https URL of the source to use instead', ask: 'Your question for the planner' };

// No builder run in the graph: what the committed build loaded, each source pinned by the lock file. The graph below is
// already loaded, so nothing here asks for an approval; opening a plan is the secondary action.
function paintBuilt() {
  $('#graphTitle').textContent = BUILT_TITLE;
  $('#graphLabel').textContent = FALLBACK;
  $('#graphHow').hidden = true;
  $('#graphBody').innerHTML = `${builtFromHtml(builtFrom(wf))}${OPEN}<p class="gate-err" id="gateErr" aria-live="polite"></p>`;
  $('#planFile').onchange = openPlan;
}

// The gate: a plan.json the owner opens from disk, decided item by item, saved as approvals.jsonl.
function paintGate() {
  $('#graphTitle').textContent = 'Decide on the plan you opened.';
  $('#graphLabel').textContent = openedLabel(gateRun(), gate.plan);
  $('#graphHow').hidden = false;
  const p = gate.plan, rows = planItems(p);
  const row = x => {
    const ed = gate.editing?.item === x.item ? gate.editing.decision : null;
    const form = ed ? `<form class="gate-ask" data-d="${ed}"><label>${esc(ASK[ed])} <input name="note" ${ed === 'use' ? 'type="url" placeholder="https://"' : ''} autocomplete="off" required></label>
      <button class="pill small dark" type="submit">Save</button> <button class="pill small ghost" type="button" data-cancel>Cancel</button></form>` : '';
    return `<div class="gate-dec" data-item="${esc(x.item)}">
      <span class="gate-state" aria-live="polite">${esc(stateText(x.item))}</span>
      ${[['approve', 'Approve'], ['reject', 'Reject'], ['use', 'Point to another source'], ['ask', 'Ask']]
        .map(([d, t]) => `<button class="pill small${d === 'approve' ? ' dark' : ''}" type="button" data-d="${d}" aria-label="${t}: ${esc(x.item)}"${ed === d ? ' aria-expanded="true"' : ''}>${t}</button>`).join(' ')}${form}</div>`;
  };
  $('#graphBody').innerHTML = (gate.brief ? `<blockquote class="gate-note">${esc(gate.brief.note)}</blockquote>` : '')
    + p.needs.map(n => `<section class="gate-need"><h2>${esc(n.what)}</h2><p>${esc(n.why)}</p>${n.sources.map(s => `
      <div class="gate-src">
        <p><b>${esc(s.source_id)}</b> · ${esc(s.licence)} · ${link(s.url)} <span class="gate-chip">${esc(sourceChip(gateRun(), p, s.proposed_by))}</span></p>
        <p>${esc(s.why_this)}${s.counted ? '' : ` Not counted: the URL gave ${esc(s.fetch?.status)}, not 200.`}</p>
        ${row(rows.find(x => x.item === s.source_id))}
        ${s.mapping ? `<details class="gate-fields"${gate.editing?.item === `${s.source_id}.mapping` || gate.decisions.has(`${s.source_id}.mapping`) ? ' open' : ''}><summary>Fields</summary>
          <p class="gate-map">${esc(mappingWords(s.mapping))}</p>${row(rows.find(x => x.item === `${s.source_id}.mapping`))}</details>` : ''}
      </div>`).join('')}</section>`).join('')
    + `<p class="gate-line">Nothing from this plan loads until you approve.</p>
      <p class="step-actions"><button class="pill red" type="button" id="gateApprove">${esc(approveText(undecided().length))}</button>
        <button class="pill ghost" type="button" id="gateDownload"${gate.decisions.size ? '' : ' disabled'}>Download approvals</button></p>
      <p class="gate-saved">Items you rejected, pointed or asked about stay as you set them.</p>
      <p class="gate-saved">${esc(SAVED_NOTE)}</p>${OPEN}<p class="gate-err" id="gateErr" aria-live="polite"></p>`;
  $('#planFile').onchange = openPlan; // open another plan, or add its run.json or brief.json
  document.querySelectorAll('.gate-dec > button').forEach(b => { b.onclick = () => decide(b.closest('.gate-dec').dataset.item, b.dataset.d); });
  const f = $('.gate-ask');
  if (f) {
    const item = f.closest('.gate-dec').dataset.item, cancel = () => { gate.editing = null; paintGate(); focusDecision(item, f.dataset.d); };
    f.querySelector('input').focus();
    f.onsubmit = ev => { ev.preventDefault(); save1(item, f.dataset.d, f.note.value); };
    f.querySelector('[data-cancel]').onclick = cancel;
    f.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); cancel(); } });
  }
  $('#gateDownload').onclick = saveApprovals;
  $('#gateApprove').onclick = () => { // the person's click approves every counted item they have not decided
    for (const x of undecided()) record(x.item, 'approve', '');
    gate.editing = null; paintGate(); saveApprovals();
  };
}

const approveText = n => (n ? `Approve the ${n} undecided item${n === 1 ? '' : 's'} and save` : 'Save approvals');
const focusDecision = (item, d) => document.querySelector(`.gate-dec[data-item="${CSS.escape(item)}"] button[data-d="${d}"]`)?.focus();

function stateText(item) {
  const d = gate.decisions.get(item);
  if (!d) return 'Not decided';
  return { approve: 'Approved', reject: `Rejected: ${d.note}`, use: `Points to ${d.note}`, ask: `Asked: ${d.note}` }[d.decision];
}

function record(item, decision, note) {
  const x = planItems(gate.plan).find(i => i.item === item);
  gate.decisions.set(item, { item, kind: x.kind, decision, note: checkDecision(decision, note), at: new Date().toISOString().replace(/\.\d+Z$/, 'Z') });
}

// Approve records at once; reject, point and ask open an inline field in the row (no browser dialog).
function decide(item, decision) {
  if (ASK[decision]) { gate.editing = { item, decision }; paintGate(); return; }
  save1(item, decision, '');
}
function save1(item, decision, note) {
  try { record(item, decision, note); gate.editing = null; paintGate(); focusDecision(item, decision); }
  catch (err) { $('#gateErr').textContent = err.message; }
}

function saveApprovals() {
  download('approvals.jsonl', 'application/jsonl', approvalsJsonl([...gate.decisions.values()]));
  $('#gateErr').textContent = `Saved approvals.jsonl. Next, in your terminal: python -m whyform.builder approve ${gate.plan.run} --from approvals.jsonl, then python -m whyform.builder import ${gate.plan.run}.`;
}

// Files replace only their own kind: a new plan clears the decisions; a run.json or brief.json joins the open plan.
async function openPlan(ev) {
  try {
    for (const f of ev.target.files) {
      const j = JSON.parse(await f.text());
      if ('needs' in j) { if (!isPlan(j)) throw new Error(NOT_PLAN); gate.plan = j; gate.decisions.clear(); gate.editing = null; }
      else if ('model_calls' in j && typeof j.id === 'string') gate.run = j;
      else if (typeof j.note === 'string') gate.brief = j;
    }
    if (!gate.plan) throw new Error('No plan.json among the files you opened.');
    paintGate();
  } catch (err) { $('#gateErr').textContent = err.message === NOT_PLAN || err.message.startsWith('No plan') ? err.message : NOT_PLAN; } // no raw parser text
}

// The graph canvas (the old Graph tab): click any dot to read its source.
function drawGraph() {
  if (!canvas) {
    canvas = new GraphCanvas($('#graphHost'), { onSelect: n => { if (n) $('#nodeInfo').innerHTML = nodeCard(wf, n); } });
    $('#legend').innerHTML = Object.entries(LAYERS).filter(([k]) => k !== 'hub' && k !== 'taste').map(([k, v]) => `<span class="l-${k}">${v.name}</span>`).join('');
  }
  canvas.setData(wf.neighbourhood(pid(), +$('#hops').value));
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

// ---------- step 3: taste ----------
function startTaste() {
  show('stepTaste'); setStep('taste'); restart = startTaste;
  const info = mapInfo();
  const answers = {};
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
      const a = { ...answers, [p.dim]: pole.end ? 0.85 : 0.15 };
      const [x, y] = posFor(a, info);
      const design = wf.designAt(pid(), state.viewer, x, y, plan);
      const k = decode({ ...NEUTRAL, ...a, ...styleAt(x, y, info), ...Object.fromEntries(STYLE_DIMS.map(d => [d, a[d] ?? 0.5])) }, wf.palettes());
      return `<div class="opt" role="button" tabindex="0" data-end="${pole.end}" aria-label="${esc(pole.label)}">
        <div class="thumb" aria-hidden="true">${renderPage({ name: wf.productName(pid()), plan, lines, facts, recipe, design, k, interactive: false, showWhy: false })}</div>
        <div class="cap"><b title="${esc(nice(pole.technique))}">${esc(pole.label)}</b></div></div>`;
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
function finishTaste(answers, info, profile = true) {
  state.style = { ...NEUTRAL, ...Object.fromEntries(STYLE_DIMS.map(d => [d, answers[d] ?? 0.5])) };
  state.pos = { ...(state.pos || {}), [state.market]: posFor(answers, info) };
  save('style', state.style); save('pos', state.pos);
  wf.saveTaste(pid(), { ...state.style, density: answers.density ?? 0.5, signal: answers.signal ?? 0.5 });
  if (profile) startProfile();
}

// ---------- step 3, after the pairs: the taste on the map ----------
let profileMap;
function startProfile() {
  show('stepProfile'); setStep('taste'); save('step', 'profile'); restart = startProfile;
  const info = mapInfo();
  const p = state.pos?.[state.market] || posFor({}, info);
  const t = styleAt(p[0], p[1], info);
  const words = tasteWords(info);
  $('#profileTitle').textContent = `Your taste: ${words ? words.join(', ') : 'in the middle'}`;
  const leans = wf.saveTaste(pid(), t);
  $('#profileDims').innerHTML = pairs.map(pr => {
    const v = t[pr.dim] ?? 0.5;
    return `<li title="${esc(pr.question)} Leans to ${esc(nice(leans[pr.dim]?.technique || ''))}"><span class="pd-ends"><span>${esc(pr.poles[0].label)}</span>
      <span class="pd-bar" role="img" aria-label="${esc(`${pr.poles[0].label} ${Math.round((1 - v) * 100)}%, ${pr.poles[1].label} ${Math.round(v * 100)}%`)}"><i style="left:${Math.round(v * 100)}%"></i></span>
      <span>${esc(pr.poles[1].label)}</span></span></li>`;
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

// ---------- step 4: reader ----------
function startReader() {
  show('stepReader'); setStep('reader'); restart = startReader;
  const paint = () => {
    $('#readerOptions').innerHTML = viewers.map(v => `<button type="button" data-v="${v.id}" aria-pressed="${v.id === state.viewer}">
      <b>${esc(readerName(v))}</b><span>${esc(askFirst(wf, pid(), v.id))}</span></button>`).join('');
    $('#readerOptions').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      state.viewer = b.dataset.v; save('viewer', state.viewer); $('#readerSelect').value = state.viewer; paint();
      $(`#readerOptions [data-v="${b.dataset.v}"]`).focus();
    }));
  };
  paint();
  $('#readerNext').onclick = () => openStudio('design');
}

// ---------- steps 5 to 7: controls on the left, the preview on the right ----------
const VIEWS = { design: '#viewMap', true: '#viewFacts', grow: '#viewShip' };
let view = 'design';
function openStudio(to = view) {
  view = to;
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
  buildSliders();
  setupMap();
  refreshPlan();
  renderFacts();
  if (view === 'grow') renderShip();
}
$('#designNext').onclick = () => openStudio('true');
$('#trueNext').onclick = () => openStudio('grow');

function setupMap() {
  const info = mapInfo();
  state.info = info;
  if (!map) map = new DesignMap($('#mapHost'), { onMove: (x, y) => { state.moved = true; $('#mapHost').classList.remove('fresh'); schedule(x, y); } });
  map.setData(info.points, info.axes);
  $('#mapHost').classList.toggle('fresh', !state.moved); // the ring pulses until it is first moved
  $('#modelCard').textContent = `Our own small model places ${info.points.length.toLocaleString('en-US')} real page sections on this map by the techniques they use. `
    + 'It trains in seconds and runs in this tab. It has not been tested with people.';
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

// Each map cell is computed by Relate once per plan; revisits are instant and report the time the first visit took.
const cache = new Map();
let planVersion = 0, lastGood = null;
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

const pageArgs = () => ({ name: wf.productName(pid()), plan: state.plan, lines: wf.lines(pid()), facts: wf.facts(pid()), recipe: recipeNotes(wf, pid()) });
function draw(x, y) {
  let found, ms;
  try { [found, ms] = designFor(x, y); } catch {
    $('#latency').textContent = 'Relate could not answer that drag. The page is unchanged.';
    if (lastGood) map.place(lastGood[0], lastGood[1], { emit: false });
    return;
  }
  const slots = ['hero', ...state.plan.map(s => s.concern)];
  const { design, kept } = keepSlots(found, state.design, slots); // a slot with nothing near the ring keeps its section
  state.design = design;
  lastGood = [x, y];
  const k = decode(styleAt(x, y, state.info), wf.palettes());
  const args = pageArgs();
  $('#viewPage').innerHTML = renderPage({ ...args, design, k, changed: state.changed, old: state.old, showWhy: state.showWhy,
    cards: wf.patternCards(), roles: sectionRoles(wf, state.plan), kept: state.moved ? topWorry(wf, state.viewer) : null });
  $('#surfaces').innerHTML = renderSurfaces({ lines: args.lines, changed: state.changed, old: state.old, uses: state.showWhy ? usesOf() : null });
  map.strings(design);
  $('#latency').textContent = kept.length ? 'Nothing new here. Keeping the last layout.' : `Relate answered in ${ms.toFixed(0)} ms`;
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
  $('#viewPage').hidden = s !== 'page';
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

function refreshPlan() {
  state.plan = wf.pagePlan(pid(), state.viewer);
  planVersion += 1;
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
    const [x, y] = state.pos[state.market];
    schedule(x, y);
  }));
}

// ---------- step 6: keep it true ----------
function renderFacts() {
  const recipe = wf.recipe(pid());
  $('#recipe').innerHTML = recipeRows(wf, pid(), state.lastEdit?.change?.with || state.lastEdit?.change?.add);
  $('#addPart').innerHTML = '<option value="">to the bar</option>' +
    recipe.filter(x => x.kind === 'part').map(x => `<option value="${esc(x.name)}">to ${esc(x.name)}</option>`).join('');
  const f = wf.facts(pid());
  const cur = state.market === 'us' ? '$' : '₹';
  const nums = [['mrp', state.market === 'us' ? 'List price ($)' : 'MRP (₹)'], ['sale_pct', 'Sale (% off)'], ['code_pct', 'Code (% off)'],
    ['ship_threshold', `Free shipping over (${cur})`], ['ship_fee', `Shipping fee (${cur})`], ['emi_months', state.market === 'us' ? 'Payments' : 'EMI months'],
    ['return_days', 'Return days'], ['review_count', 'Reviews'], ['rival_price', `Rival price (${cur})`]];
  $('#nums').innerHTML = nums.map(([k, lab]) => `<label for="n-${k}">${lab}</label><input id="n-${k}" data-fact="${k}" type="number" min="0" step="${['emi_months', 'return_days', 'review_count'].includes(k) ? 1 : 'any'}" value="${f[k]}">`).join('');
  $('#rivalNote').innerHTML = rivalNote(f);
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
  const change = chip.value === 'low' ? { ...chip, value: Math.round(wf.facts(pid()).mrp * 0.75) } : chip;
  state.old = wf.lines(pid());
  const factsBefore = wf.facts(pid());
  const before = wf.conflicts(pid(), state.viewer, 0), deepBefore = wf.conflicts(pid(), state.viewer);
  let res;
  try { res = wf.edit(pid(), change); } catch (err) { whyShell(editError(change, err.message), ''); renderFacts(); return; } // inputs show the stored values again
  state.lastEdit = { ...res, change };
  state.changed = new Set(res.lines.map(l => l.claim));
  state.moved = true;
  const planBefore = state.plan.map(s => s.concern);
  refreshPlan();
  renderFacts();
  const ctx = { planBefore, oneHop: before, deepBefore, deep: wf.conflicts(pid(), state.viewer), oneHopAfter: wf.conflicts(pid(), state.viewer, 0) };
  const key = `${state.market}|${JSON.stringify(chip)}`;
  state.stories[key] = { res, change, ctx, old: state.old, factsBefore };
  renderWhy(res, change, ctx, key);
}

// Undo: the change put back, and the lines it rewrote approved again in the wording they had.
function undo(key) {
  const story = state.stories[key];
  if (!story) return;
  try {
    wf.edit(pid(), undoOf(story.change, story.factsBefore));
    for (const l of story.res.lines.filter(x => x.was_approved)) wf.approve(pid(), l.claim, l.before);
  } catch (err) { whyShell(plainError(err.message), ''); return; }
  delete state.stories[key];
  state.changed = new Set(); state.old = {}; state.lastEdit = null;
  $('#why').hidden = true; showStory(true);
  refreshPlan(); renderFacts();
  $('#tryFirst').focus();
}

// The story line and its button; after the switch its result takes their place (copy deck 3.9).
const showStory = on => { $('#story').hidden = $('#tryFirst').parentElement.hidden = !on; };
// Every why panel: a one-line result, then the body, then its buttons.
function whyShell(sum, body, more = '') {
  const why = $('#why'); why.hidden = false;
  showStory(true);
  why.innerHTML = `<p class="why-sum">${esc(sum)}</p>${body}${more ? `<p class="why-btns">${more}</p>` : ''}`;
}

// ---------- why: an Iris-like string, plus the depth flip ----------
function renderWhy(res, change, ctx, key) {
  const why = $('#why');
  const { sum, body, more, pick } = whyParts(res, change, ctx, state.plan);
  whyShell(sum, body, more);
  showStory(key !== `${state.market}|${$('#tryFirst').dataset.try}`);
  if ($('#tryFirst').parentElement.hidden) why.focus(); // the pressed button is gone: focus its result
  if (!pick) return;
  why.querySelectorAll('.why-list button').forEach(b => b.addEventListener('click', () => {
    why.querySelectorAll('.why-list button').forEach(x => x.classList.toggle('dark', x === b));
    drawPath(res.lines.find(x => x.claim === b.dataset.claim), change);
  }));
  $('#whyMore').onclick = ev => {
    const open = $('#whyList').hidden; $('#whyList').hidden = !open;
    ev.currentTarget.setAttribute('aria-expanded', String(open)); ev.currentTarget.textContent = open ? 'Hide the lines' : 'Show the lines';
  };
  $('#whyUndo').onclick = () => undo(key);
  drawPath(pick, change);
}

function drawPath(line, change) {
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
    try { data = await (await fetch('data/catalogue.json')).json(); } catch (err) { catLoad = null; throw err; } // nothing loaded yet: the next press retries
    loadCatalogue(wf, data, [data.demo.part]);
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
  } finally {
    catBusy = false; btn.removeAttribute('aria-busy');
  }
}
$('#catBtn').addEventListener('click', runCatalogue);

// ---------- open a real bar: its label, one hop and the graph walk, side by side (by code, never by name) ----------
function showBar(bar, sets = barSets(wf, bar)) { $('#barOut').innerHTML = barHtml(wf, bar, sets); }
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
});

// ---------- events ----------
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-try]');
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
    if (!$('#stepGraph').hidden) { syncPills(); drawGraph(); return; }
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
$('#readerSelect').addEventListener('change', ev => {
  state.viewer = ev.target.value; save('viewer', state.viewer); clearOutputs(); $('#why').hidden = true; showStory(true);
  if (!$('#stepReader').hidden) { startReader(); return; }
  if ($('#studio').hidden) return; // no page yet to replan
  refreshPlan();
  if (view === 'grow') renderShip();
});

// Start over asks first; Escape or Keep going closes the question.
const resetAsk = (open, focus = true) => {
  $('#resetAsk').hidden = !open; $('#resetBtn').setAttribute('aria-expanded', String(open));
  if (focus) (open ? $('#resetNo') : $('#resetBtn')).focus();
};
$('#resetBtn').addEventListener('click', () => resetAsk($('#resetAsk').hidden));
$('#resetNo').addEventListener('click', () => resetAsk(false));
$('#resetAsk').addEventListener('keydown', ev => { if (ev.key === 'Escape') resetAsk(false); });
$('#resetYes').addEventListener('click', () => {
  if (!DEMO) try { for (const k of ['style', 'viewer', 'pos', 'market', 'step', 'name', 'reached']) localStorage.removeItem(`wf.${k}`); } catch { /* storage blocked */ } // demo never touches a saved journey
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
const jsonld = () => shipJsonld(wf.facts(pid()), wf.productName(pid()), state.market);
function shipUrl() {
  const v = $('#shipUrl')?.value.trim();
  try { return /^https?:$/.test(new URL(v).protocol) ? v : SHIP_URL; } catch { return SHIP_URL; }
}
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
  const l = wf.lines(pid());
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${metaTags(l, wf.facts(pid()), state.market, wf.productName(pid()), shipUrl())}
<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif&family=Public+Sans:wght@400..800&display=swap" rel="stylesheet">
<script type="application/ld+json">${jsonld()}<\/script><style>${css}body{padding:24px}</style></head>
<body>${cleanPage()}</body></html>`;
}
let files = {};
const CARDS = [['Page', 'page', 'page.html'], ['Ads', 'ads', 'ads.txt'], ['Google result', 'google', 'google.txt'], ['AI answer', 'ai', 'ai-answer.txt'], ['Email', 'email', 'email.txt']];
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
  $('#growCards').innerHTML = CARDS.map(([label, surf, file]) => `<li><b>${label}</b>
    <button class="pill small ghost" type="button" data-why="${surf}" aria-label="Show: ${label}">Show</button>
    <button class="pill small" type="button" data-dl="${file}" aria-label="Download: ${label}">Download</button></li>`).join('');
  $('#ship').innerHTML = `
    <label class="ship-url">Page address <input id="shipUrl" type="url" value="${esc(url)}" spellcheck="false"></label>
    <ul class="ship-list">
    ${row('schema.json', 'Product schema for search engines.', `<pre class="sf-code">${esc(jsonld())}</pre>`)}
    ${row('copy.txt', 'Ads, search and email copy, and the AI answer as plain text for the visible page.')}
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
}
const KIT_NOTE = 'Drafts for a person to approve. No traffic or ranking is promised.';
async function dl(file) {
  const [type, make] = files[file];
  let body;
  try { body = await make(); } catch { $('#kitNote').textContent = `Could not fetch ${file}. Check your connection.`; return; }
  try { download(file, type, body); } catch { $('#kitNote').textContent = 'Your browser blocked the download. Allow downloads for this site and try again.'; }
}
$('#viewShip').addEventListener('click', ev => {
  const d = ev.target.closest('[data-dl]'), w = ev.target.closest('[data-why]');
  if (d) { $('#kitNote').textContent = KIT_NOTE; dl(d.dataset.dl); } // a new click clears an old failure
  if (w) { // that surface in the preview; the header's Why stays the one Why control
    setSurf(w.dataset.why);
    $('.right2').scrollIntoView({ block: 'start' });
  }
});
$('#kitBtn').addEventListener('click', async () => { // one file at a time: the browser may ask once to allow several downloads
  $('#kitNote').textContent = KIT_NOTE;
  for (const file of ['page.html', 'copy.txt', 'schema.json', 'llms.txt', 'sitemap.xml', 'robots.txt', 'keywords.txt', 'brand.json', 'tokens.json', 'brand.css', 'brand.md', 'wordmark.svg', 'product.png']) {
    await dl(file); await new Promise(r => setTimeout(r, 250));
  }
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
$('#srcBtn').addEventListener('click', ev => {
  state.showWhy = !state.showWhy;
  ev.currentTarget.setAttribute('aria-pressed', String(state.showWhy));
  const [x, y] = state.pos[state.market]; draw(x, y);
});
// Every "?" popover: Escape or a click outside closes it.
document.addEventListener('keydown', ev => {
  const pop = ev.target.closest?.('details.pop');
  if (ev.key === 'Escape' && pop?.open) { pop.open = false; pop.querySelector('summary').focus(); }
});
document.addEventListener('click', ev => {
  for (const pop of document.querySelectorAll('details.pop[open]')) if (!pop.contains(ev.target)) pop.open = false;
  if (!$('#resetAsk').hidden && !ev.target.closest('.reset')) resetAsk(false, false);
});

boot();

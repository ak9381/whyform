// app.html: a hosted run. Invite code and the human check, a food brief, the plan filling a graph live (GET every 3 s),
// then the owner's verdicts posted to the API with the plan_sha they saw. The same page is the approval page for a plan
// made by the owner's own AI client over MCP: app.html#run=<id>&a=<approval secret>. The secret lives only in the
// fragment, is moved to memory, and is wiped from the address bar at once.
import { planLabel, setAside } from './sources.js';
import { putGraph } from './handoff.js';
import { TAG, kindOf, ownerApprovals, ownerEntry, ownerStamp, receipt, replayLoad, replayText } from './receipt.js';
import { popup, tray, pathHtml } from './decide.js';
import { icon } from './icons.js';
import { mountPane } from './approvepane.js';

export const APP_ORIGIN = 'https://whyform-app.told-you-so.workers.dev';
// The one place the Turnstile site key lives: the owner's widget for whyform.pages.dev (a site key is public).
// Its secret is TURNSTILE_SECRET on the server.
export const TURNSTILE_SITE_KEY = '0x4AAAAAAGpnByrPqE7l-xSO';
// Localhost (?api=, below) keeps Cloudflare's always-pass TEST key: the real widget only answers on whyform.pages.dev.
const LOCAL_SITE_KEY = '1x00000000000000000000AA';
// Cloudflare's test keys draw a box that says "For testing only". No widget is drawn while the key is one of them.
const TEST_KEY = /^[123]x0{20}[A-F]{2}$/.test(TURNSTILE_SITE_KEY);
// <html data-live="true"> at deploy, with index.html and studio.html. Until then the code form and the MCP line are off
// in the markup and the page says so; the replay (?mock=1) needs neither.
// Localhost only: app.html?api=http://localhost:8102 points this page at `npm run dev:fixture` in app-worker/ (recorded
// calls, no key, no spend) and turns the live markup on. The switch is dead on any other host.
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname)
  ? /^http:\/\/localhost:\d+$/.exec(new URLSearchParams(location.search).get('api') ?? '')?.[0] ?? null : null;
const API = LOCAL ?? APP_ORIGIN;
if (LOCAL) document.documentElement.dataset.live = 'true';
const LIVE = document.documentElement.dataset.live === 'true';
const BOT_FAILED = 'The bot check failed. Reload the page and try again.';
const CAP_USD = 2.5, POLL_MS = 3000, FLY_MS = 600, GAP_MS = 250;
const HUES = ['--wf-teal', '--wf-ochre', '--wf-plum', '--wf-blue', '--wf-ink-soft']; // red is for actions, grey for set aside
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, HEX64 = /^[0-9a-f]{64}$/, HEX32 = /^[0-9a-f]{32}$/;
const BAD_CODE = 'That code does not work. Check it and retry.';
const CHANGED = 'The plan changed. Review it again.';
// what each step is doing, in the owner's words; the raw event text stays in the API
const SAY = { new: 'Run started.', plan: 'Reading your brief.', 'plan.needs': 'Choosing what your page must prove.',
  'plan.mapping': 'Matching each source to the facts it gives.', planned: 'The plan is ready.' };

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = () => matchMedia('(max-width: 980px)').matches;
const MOCK = new URLSearchParams(location.search).get('mock') === '1'; // the replay: docs/data/sample-run.json, labelled on screen; no model, no API
const UPPER = { fda: 'FDA', off: 'OFF', api: 'API', us: 'US', usda: 'USDA', openfda: 'openFDA', gfco: 'GFCO' };
const nice = id => String(id).split(/[-_.]+/).map(w => UPPER[w] ?? w).join(' ').replace(/^[a-z]/, c => c.toUpperCase());
const host = url => { try { return new URL(url).host.replace(/^www\./, ''); } catch { return ''; } };
export const modelName = id => String(id ?? '').replace(/^claude-([a-z]+)-(\d+)-(\d+)$/, (_, m, a, b) => `${m[0].toUpperCase()}${m.slice(1)} ${a}.${b}`);
const say = ev => (ev.step === 'plan' && /Revising/.test(ev.text) ? 'Reading your notes.' : SAY[ev.step] ?? ev.text);
const headline = (el, a, b = '') => { el.innerHTML = `${esc(a)}${b ? `<span class="l2">${esc(b)}</span>` : ''}`; };

const st = { code: null, key: null, mcp: false, id: null, run: null, sha: null, verdicts: new Map(), events: 0, watched: false, timer: null };

// ---------- the fragment: #run=<id> and, for an MCP run, &a=<secret> ----------
{
  const h = new URLSearchParams(MOCK ? '' : location.hash.slice(1)), // the replay takes no run link
    id = h.get('run'), a = h.get('a') ?? h.get('key');
  if (id && UUID.test(id)) st.id = id;
  if (st.id && a && HEX64.test(a)) st.key = a, st.mcp = true;
  if (h.has('a') || h.has('key')) history.replaceState(null, '', `${location.pathname}${location.search}#run=${st.id ?? ''}`);
}
addEventListener('hashchange', () => { if (/[#&](a|key)=/.test(location.hash)) location.reload(); }); // an approval link opened in this tab

// ---------- API ----------
async function api(method, path, body) {
  if (MOCK) return mock(method, path, body);
  try {
    const r = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${st.key || st.code}` },
      body: body ? JSON.stringify(body) : undefined });
    let j = null;
    try { j = await r.json(); } catch { /* 204 or not json */ }
    return { status: r.status, body: j ?? {} };
  } catch {
    return { status: 0, body: { error: 'Whyform cannot be reached. Check your connection and retry.' } };
  }
}

// ---------- Turnstile: one widget per place it is needed; a token is spent by one post ----------
const human = { token: null, ids: {}, ready: null };
function turnstileReady() {
  human.ready ??= new Promise(res => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.onload = () => res(window.turnstile ?? null), s.onerror = () => res(null);
    document.head.append(s);
  });
  return human.ready;
}
const humanSet = t => { human.token = t; if (st.run?.plan && st.sha && $('#next').hidden) foot(); }; // not once approved: the foot stays down
async function renderHuman(el) {
  if ((TEST_KEY && !LOCAL) || !(await turnstileReady()) || !window.turnstile || human.ids[el.id] !== undefined) return;
  human.ids[el.id] = window.turnstile.render(el, { sitekey: LOCAL ? LOCAL_SITE_KEY : TURNSTILE_SITE_KEY, size: 'flexible', theme: 'light',
    callback: t => humanSet(t), 'expired-callback': () => humanSet(null), 'error-callback': () => humanSet(null) });
}
function resetHuman() {
  human.token = null;
  for (const id of Object.values(human.ids)) window.turnstile?.reset(id);
}
const token = () => human.token ?? (MOCK ? 'sample' : null);

// ---------- stages and the step rail ----------
const STAGES = { gate: '#sGate', brief: '#sBrief', plan: '#sPlan' };
// rail: the current step; 'load-wait' marks Check done and Load as next, never current while nothing loads
function show(stage, rail = stage, said = '') {
  for (const [k, sel] of Object.entries(STAGES)) $(sel).hidden = k !== stage;
  const wait = rail === 'load-wait', lis = [...document.querySelectorAll('#rail li')], at = lis.findIndex(li => li.dataset.s === (wait ? 'load' : rail));
  lis.forEach((li, i) => {
    li.className = i < at ? 'done' : i === at ? (wait ? 'wait' : 'now') : '';
    if (i === at && !wait) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  });
  if (said) $('#live').textContent = said;
  $(`${STAGES[stage]} h1`)?.focus({ preventScroll: true });
}

// ---------- gate ----------
$('#ticks').innerHTML = [0, 1, 2, 3].map(g => `<span>${Array.from({ length: 8 }, (_, i) => `<i style="--i:${g * 8 + i}"></i>`).join('')}</span>`).join('');
const cleanCode = v => v.toLowerCase().replace(/[\s-]/g, '');
$('#code').addEventListener('input', e => {
  const v = cleanCode(e.target.value), ticks = $('#ticks');
  e.target.value = (v.match(/.{1,8}/g) ?? []).join(' '); // four groups of eight, easier to check by eye
  ticks.querySelectorAll('i').forEach((t, i) => t.classList.toggle('on', i < v.length));
  ticks.classList.toggle('ok', HEX32.test(v));
  ticks.classList.toggle('bad', v.length > 0 && /[^0-9a-f]/.test(v));
  $('#gateErr').textContent = '';
});
$('#gateForm').addEventListener('submit', e => {
  e.preventDefault();
  const v = cleanCode($('#code').value);
  if (!HEX32.test(v)) { $('#gateErr').textContent = BAD_CODE; $('#ticks').classList.add('bad'); return; }
  if (!token()) { $('#gateErr').textContent = 'Finish the human check first.'; return; }
  st.code = v;
  $('#codePill').textContent = `code ${v.slice(0, 4)}...${v.slice(-4)}`;
  if (st.id) startPolling(); else show('brief', 'brief', 'Code accepted. Write your brief.');
});
function backToGate(msg) {
  resetHuman();
  st.code = null;
  show('gate', 'gate', msg);
  $('#gateErr').textContent = msg;
}

// ---------- brief ----------
let market = 'US';
document.querySelectorAll('[data-mk]').forEach(b => b.addEventListener('click', () => {
  market = b.dataset.mk;
  document.querySelectorAll('[data-mk]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
}));
$('#briefForm').addEventListener('submit', async e => {
  e.preventDefault();
  const sells = $('#bSells').value.trim(), note = $('#bNote').value.trim(), err = $('#briefErr');
  if (!sells) { err.textContent = 'Say what you sell.'; $('#bSells').focus(); return; }
  if (!note) { err.textContent = 'Write the domain agent one line about your brand.'; $('#bNote').focus(); return; }
  if (!token()) return backToGate('The human check expired. Do it again.');
  $('#briefGo').disabled = true, err.textContent = '';
  const r = await api('POST', '/api/runs', { brief: { domain: 'food', market, sells, note }, turnstile: token() });
  $('#briefGo').disabled = false;
  if (r.status === 201 && UUID.test(r.body.id ?? '')) {
    st.id = r.body.id, st.watched = true;
    trail.rekey(trailKey());
    history.replaceState(null, '', `${location.pathname}${location.search}#run=${st.id}`);
    return startPolling();
  }
  resetHuman(); // a post can spend the token even when it fails
  if (r.status === 401) return backToGate(BAD_CODE);
  if (r.status === 403 && /human check/i.test(r.body.error ?? '')) return backToGate(BOT_FAILED);
  err.textContent = r.body.error ?? 'The run did not start. Try again.';
});

// ---------- the cost meter: spent rolls up as an odometer; a call's worst case shows apart, as held ----------
function meter(cost, heldUsd) {
  const spent = Math.max(0, cost - heldUsd), text = `$${spent.toFixed(2)}`, odo = $('#odo');
  $('#meter').hidden = false;
  $('#meter').classList.toggle('hot', cost > CAP_USD * 0.8);
  $('#held').textContent = heldUsd > 0 ? `+$${heldUsd.toFixed(2)} held for this call` : '';
  $('#odoText').textContent = MOCK ? `${text} spent.` : `${text} spent${heldUsd > 0 ? `, $${heldUsd.toFixed(2)} held` : ''}, cap $${CAP_USD.toFixed(2)}.`;
  if (odo.dataset.len !== String(text.length)) {
    odo.dataset.len = String(text.length);
    odo.innerHTML = [...text].map(c => /\d/.test(c)
      ? `<span class="d"><span class="col">${[...'0123456789'].map(n => `<span>${n}</span>`).join('')}</span></span>` : `<span class="fix">${c}</span>`).join('');
  }
  const digits = [...text].filter(c => /\d/.test(c));
  odo.querySelectorAll('.col').forEach((col, i) => { col.style.transform = `translateY(${-Number(digits[i])}em)`; });
}

// ---------- polling ----------
function startPolling() {
  show('plan', 'plan', st.mcp ? 'Opening the plan from your AI client.' : 'The domain agent is planning.');
  if (st.mcp) headline($('#planTitle'), 'Opening the plan.');
  else headline($('#planTitle'), 'The domain agent is planning.', 'Watch your graph fill in.');
  if (st.mcp) $('#humanBox').hidden = false, renderHuman($('#humanApprove'));
  clearTimeout(st.timer);
  poll();
}
async function poll() {
  const r = await api('GET', `/api/runs/${st.id}`);
  if (r.status === 401) return st.mcp ? fail('This approval link is not valid. Ask your AI client for a new one.') : backToGate(BAD_CODE);
  if (r.status === 404) return fail('Run not found. It may have been deleted.');
  if (r.status === 403) return fail(r.body.error ?? 'This run cannot be read here.');
  if (r.status !== 200) { $('#planNow').textContent = r.body.error ?? 'Could not read the run. Retrying.'; st.timer = setTimeout(poll, POLL_MS * 2); return; }
  await paint(r.body);
  if (['new', 'planning'].includes(r.body.state)) st.timer = setTimeout(poll, POLL_MS);
}
function fail(msg) {
  show('plan', 'plan', msg);
  headline($('#planTitle'), 'This run stopped.');
  $('#planNow').textContent = msg;
}

async function paint(run) {
  st.run = run;
  if (!st.mcp) meter(run.cost_usd ?? 0, run.held_usd ?? 0);
  const fresh = run.events.slice(st.events);
  st.events = run.events.length;
  if (run.brief?.sells && gHub?.dataset.t !== run.brief.sells) hubLabel(run.brief.sells);
  trace(fresh, run.started_at);
  const loading = ['import', 'check'].includes(run.events.at(-1)?.step); // a load that failed keeps the ledger on screen
  if (run.state === 'failed' && !loading) return fail(run.error ?? 'Planning failed. Start a new run.');
  if (['approved', 'complete', 'failed'].includes(run.state)) return showLoad();
  if (['new', 'planning'].includes(run.state)) {
    if (st.sha) resetPlan(); // a revise pass is running: the old plan leaves the page
    const last = run.events.at(-1);
    $('#planNow').textContent = last ? say(last) : 'Starting.';
    if (fresh.length) ring();
    if (!hung.size) fit(false); // the product alone fills the frame until the first source arrives
    if (last?.step === 'plan.needs' && !hung.size) typeNote(run.brief?.note);
    for (const ev of fresh) if (ev.step === 'fetch') await hang(ev);
    return;
  }
  if (run.state === 'planned' && run.plan && run.plan_sha !== st.sha) await drawPlan(run);
}

// ---------- the live steps: newest last, the last four while planning, folded to one line once the plan is in ----------
function trace(fresh, t0) {
  const list = $('#traceList'), start = Date.parse(t0 ?? '') || null;
  for (const ev of fresh) {
    const s = start && ev.at ? Math.max(0, Math.round((Date.parse(ev.at) - start) / 1000)) : null;
    const li = document.createElement('li');
    li.dataset.step = ev.step, li.classList.toggle('off', ev.step === 'fetch' && ev.status !== undefined && ev.status !== 200);
    li.innerHTML = `<span>${esc(say(ev))}</span><span class="t">${ev.model ? `<span class="model">${esc(modelName(ev.model))}</span>` : ''}${s === null ? '' : `<span class="mono">${s}s</span>`}</span>`;
    list.append(li);
  }
  const n = list.children.length, hidden = Math.max(0, n - 4);
  $('#earlier').hidden = !hidden || !$('#trace').classList.contains('live');
  $('#earlier').textContent = `+${hidden} earlier`;
  $('#traceSum').textContent = `Live steps, ${n}`;
}
$('#earlier').addEventListener('click', () => { $('#trace').classList.remove('live'); $('#earlier').hidden = true; });

// ---------- the graph ----------
const CX = 550, CY = 320, NS = 'http://www.w3.org/2000/svg';
const svg = $('#graph');
const el = (tag, attrs, parent = svg) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent.append(n);
  return n;
};
const polar = (deg, rx, ry = rx) => [CX + rx * Math.cos(deg * Math.PI / 180), CY + ry * Math.sin(deg * Math.PI / 180)];
const curve = ([x1, y1], [x2, y2]) => `M${x1.toFixed(1)},${y1.toFixed(1)} Q${((x1 + x2) / 2 + (CY - (y1 + y2) / 2) * 0.12).toFixed(1)},${((y1 + y2) / 2 + ((x1 + x2) / 2 - CX) * 0.12).toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
let gAll, gEdges, gNodes, gHub, gNote;
const hung = new Map(); // host -> [{g, edge}] fetched before the plan existed
const layout = new Map(); // source_id -> {edge, node}

function hubLabel(t) {
  gHub?.remove();
  gHub = el('g', { class: 'g-hub', 'data-t': t }, gAll);
  const w = Math.min(340, Math.max(140, t.length * 15 + 56));
  el('circle', { class: 'ring', cx: CX, cy: CY, r: 46 }, gHub);
  el('rect', { x: CX - w / 2, y: CY - 34, width: w, height: 68, rx: 34, class: 'pillr' }, gHub);
  el('text', { x: CX, y: CY + 11 }, gHub).textContent = t.length > 22 ? `${t.slice(0, 21)}...` : t;
  if (svg.getBoundingClientRect().width) sizeText();
}
function resetGraph() {
  svg.innerHTML = '', hung.clear(), layout.clear();
  svg.setAttribute('viewBox', narrow() ? '150 40 800 560' : '0 0 1100 640');
  gAll = el('g', {});
  gEdges = el('g', {}, gAll), gNodes = el('g', {}, gAll), gNote = el('text', { class: 'g-note', x: CX, y: CY + 74 }, gAll);
  hubLabel(st.run?.brief?.sells || 'your product');
}
// one pulse of the hub ring per new event, never a loop
function ring() {
  if (still() || !gHub) return;
  gHub.classList.remove('think'); void gHub.getBBox(); gHub.classList.add('think');
}
// while the domain agent chooses the needs and nothing is fetched yet, the brief's own note types out under the product
async function typeNote(note) {
  if (!note || gNote.dataset.done) return;
  gNote.dataset.done = '1';
  const t = note.length > 80 ? `${note.slice(0, 79)}...` : note;
  if (still()) { gNote.textContent = `"${t}"`; return; }
  for (let i = 1; i <= t.length; i++) { gNote.textContent = `"${t.slice(0, i)}`; await sleep(24); }
  gNote.textContent = `"${t}"`;
}

// the frame always holds the whole drawing, and labels stay 13px (sources) and 17px (needs) on screen
const vbOf = () => svg.getAttribute('viewBox').split(' ').map(Number);
function scale(vb = vbOf()) {
  const r = svg.getBoundingClientRect();
  return r.width ? Math.min(r.width / vb[2], r.height / vb[3]) : 1;
}
function sizeText() {
  const k = scale(), tight = svg.getBoundingClientRect().width < 720; // a narrow box (the Relate pane beside it): smaller labels, so the needs do not touch
  svg.querySelectorAll('.g-src text, .g-hang text').forEach(t => t.setAttribute('font-size', ((tight ? 11 : 13) / k).toFixed(1)));
  svg.querySelectorAll('.g-need text').forEach(t => t.setAttribute('font-size', ((tight ? 14 : 17) / k).toFixed(1)));
  svg.querySelectorAll('.g-hub').forEach(g => { // the pill hugs its label at whatever size the label is
    const t = g.querySelector('text'), fs = (narrow() ? 20 : 30) / k;
    t.setAttribute('font-size', fs), t.setAttribute('y', CY + fs * 0.34);
    const w = t.getBBox().width + fs * 1.6, h = fs * 2.1, r = g.querySelector('.pillr');
    Object.entries({ x: CX - w / 2, y: CY - h / 2, width: w, height: h, rx: h / 2 }).forEach(([a, v]) => r.setAttribute(a, v));
  });
  gNote?.setAttribute('font-size', (19 / k).toFixed(1));
}
let tween = 0;
function fit(animate) {
  if (!gAll || !svg.getBoundingClientRect().width) return;
  const from = vbOf();
  let vb = from;
  for (let pass = 0; pass < 6; pass++) { // font size depends on the box, the box on the font size: settle (a small box takes more passes)
    const b = gAll.getBBox(), w = Math.max(b.width + 96, 640), h = Math.max(b.height + 96, 380);
    vb = [b.x + b.width / 2 - w / 2, b.y + b.height / 2 - h / 2, w, h];
    svg.setAttribute('viewBox', vb.join(' '));
    sizeText();
  }
  if (!animate || still()) return;
  const id = ++tween, t0 = performance.now();
  const step = now => {
    if (id !== tween) return;
    const p = Math.min(1, (now - t0) / 500), e = 1 - (1 - p) ** 3;
    svg.setAttribute('viewBox', from.map((f, i) => f + (vb[i] - f) * e).join(' '));
    if (p < 1) requestAnimationFrame(step);
  };
  svg.setAttribute('viewBox', from.join(' '));
  requestAnimationFrame(step);
}
addEventListener('resize', () => fit(false));

const at = (g, [x, y]) => { g.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; };
function srcNode(parent, cls, label, p, c) {
  const g = el('g', { class: cls, style: `--c:${c}` }, parent);
  at(g, p);
  el('rect', { x: -6, y: -6, width: 12, height: 12, rx: 2 }, g);
  el('text', { x: 14, y: 4 }, g).textContent = label;
  side(g, p);
  return g;
}
const side = (g, [x]) => { const t = g.querySelector('text'), r = x >= CX; t.setAttribute('x', r ? 14 : -14); t.setAttribute('text-anchor', r ? 'start' : 'end'); };

// before the plan exists: each fetched host hangs on the outer ring as a tag, on a dotted edge from the product
async function hang(ev) {
  const n = [...hung.values()].flat().length, a = -90 + 18 + n * 33, p = polar(a, 390, 272), okay = ev.status === undefined || ev.status === 200;
  const edge = el('path', { class: `g-e${okay ? '' : ' no'}`, d: curve([CX, CY], p), style: '--c: var(--wf-ink-soft)' }, gEdges);
  const g = srcNode(gNodes, `g-hang g-in${okay ? '' : ' off'}`, okay ? ev.host : `${ev.host}, ${ev.status}`, p, 'var(--wf-ink-soft)');
  hung.set(ev.host, [...(hung.get(ev.host) ?? []), { g, edge }]);
  fit(true);
  if (!still()) await sleep(GAP_MS);
}

// the plan: needs on an inner ring, their sources on the outer one. Tags fetched while planning slide into their slots.
const needColor = i => `var(${HUES[i % HUES.length]})`;
async function drawPlan(run) {
  const first = st.sha === null;
  st.sha = run.plan_sha;
  st.verdicts = sentVerdicts(run);
  if (MOCK) for (const [item, v] of st.verdicts) if (v.by === 'owner' && v.at) trail.add({ ...ownerEntry({ item, ...v }), what: nice(item), kicker: item });
  if (!gAll || !hung.size) resetGraph(); // keep the tags the owner watched arrive; otherwise start clean
  const p = run.plan, list = $('#items'), n = p.needs.length;
  list.innerHTML = '';
  const rp = MOCK ? replayText(M.data) : null;
  headline($('#planTitle'), rp?.h1 ?? 'Check each source.', rp?.l2 ?? 'Nothing loads without you.');
  $('#planBy').textContent = rp ? rp.by : run.planner === 'mcp' ? planLabel({}, p) : st.watched && first ? 'Planned by the domain agent just now' : 'Planned by the domain agent';
  if (rp) {
    $('#sample').innerHTML = `${esc(rp.banner)}${rp.decide ? ` <button class="pill small ghost" type="button" id="decideBtn">${esc(rp.decide)}</button>` : ''}`;
    $('#sample').hidden = false, $('#revise .soft').textContent = rp.revise;
    $('#receipt').innerHTML = receipt(M.data).map(l => `<li>${esc(l)}</li>`).join(''), $('#receipt').hidden = false;
  }
  st.watched = false; // "just now" only for the first plan this tab watched being made
  $('#planNow').textContent = '', $('#planNow').classList.remove('warn');
  gNote.textContent = '';
  $('#trace').open = false, $('#trace').classList.remove('live'), $('#earlier').hidden = true;
  const steps = $('#traceList').children.length;
  $('#traceSum').textContent = `${st.mcp ? 'Run log' : 'How the domain agent planned it'}, ${steps} step${steps === 1 ? '' : 's'}`;
  $('#growPane').hidden = false, $('#sPlan').classList.add('grow-on'), document.documentElement.dataset.grow = ''; // Check: the Relate pane beside the cards
  show('plan', 'check', `The plan is ready. ${countable(p).length} sources to check.`);
  place();
  const motion = !still(), fly = motion && !narrow();
  for (const [i, need] of p.needs.entries()) {
    const c = needColor(i), a = -90 + (i + 0.5) * 360 / n, np = polar(a, 190, 140);
    const li = document.createElement('li');
    li.className = 'need', li.style.setProperty('--c', c), li.dataset.need = need.id, li.title = need.id;
    li.innerHTML = `<h2>${esc(nice(need.id))}</h2><div class="need-srcs">${need.sources.length ? need.sources.map(s => tagHtml(s)).join('') : '<p class="soft small">No source found for this need.</p>'}</div>`;
    list.append(li);
    requestAnimationFrame(() => li.classList.add('in'));
    if (fly) await flyTo(li.querySelector('h2'), np, c);
    el('path', { class: 'g-e ok', d: curve([CX, CY], np), style: `--c:${c}; --len:300` }, gEdges);
    const g = el('g', { class: `g-need g-in${need.sources.length ? '' : ' empty'}`, style: `--c:${c}` }, gNodes);
    el('circle', { cx: np[0], cy: np[1], r: 9 }, g);
    const words = (need.sources.length ? nice(need.id) : 'No source found').split(' '), half = Math.ceil(words.length / 2);
    const lines = words.length > 2 ? [words.slice(0, half).join(' '), words.slice(half).join(' ')] : [words.join(' ')];
    const below = np[1] > CY, t = el('text', { x: np[0], y: np[1] + (below ? 30 : -16 - (lines.length - 1) * 19) }, g);
    lines.forEach((l, k) => { el('tspan', { x: np[0], dy: k ? '1.15em' : 0 }, t).textContent = l; });
    const k = need.sources.length, spread = Math.min(30, 300 / Math.max(1, n * k));
    for (const [j, s] of need.sources.entries()) {
      const sp = polar(a + (j - (k - 1) / 2) * spread, 390, 272);
      const edge = el('path', { class: 'g-e', d: curve(np, sp), style: `--c:${c}` }, gEdges);
      edge.style.setProperty('--len', (edge.getTotalLength?.() ?? 200).toFixed(0));
      const prior = hung.get(host(s.url))?.shift();
      let node;
      if (prior) { // the tag the owner watched arrive slides into its place
        node = prior.g;
        node.classList.remove('g-hang', 'g-in', 'off');
        node.classList.add('g-src', 'slide');
        node.style.setProperty('--c', c);
        node.querySelector('text').textContent = s.source_id;
        side(node, sp);
        at(node, sp);
        prior.edge.classList.add('gone');
        setTimeout(() => prior.edge.remove(), 600);
      } else node = srcNode(gNodes, 'g-src g-in', s.source_id, sp, c);
      node.classList.toggle('off', !s.counted);
      node.dataset.item = s.source_id;
      layout.set(s.source_id, { edge, node });
      if (fly) await sleep(60);
    }
  }
  for (const rest of hung.values()) for (const { g, edge } of rest) { g.classList.add('gone'); edge.classList.add('gone'); setTimeout(() => { g.remove(); edge.remove(); }, 320); }
  hung.clear();
  fit(motion);
  for (const [item, v] of st.verdicts) mark(item, v, false);
  foot();
  grow.warm(p), syncGrow();
}

// the need's dot leaves its card in the list and lands in its slot on the graph
async function flyTo(from, [x, y], c) {
  const a = from.getBoundingClientRect(), m = svg.getScreenCTM();
  if (!m) return;
  const pt = svg.createSVGPoint();
  pt.x = x, pt.y = y;
  const b = pt.matrixTransform(m), dot = document.createElement('div');
  dot.className = 'fly', dot.style.setProperty('--c', c);
  dot.style.left = `${a.left - 10}px`, dot.style.top = `${a.top + a.height / 2}px`;
  document.body.append(dot);
  await new Promise(requestAnimationFrame);
  dot.style.transform = `translate(${b.x - a.left + 10}px, ${b.y - a.top - a.height / 2}px)`;
  dot.style.opacity = '0';
  await sleep(FLY_MS);
  dot.remove();
}

function resetPlan() {
  st.sha = null, st.verdicts.clear();
  $('#growPane').hidden = true, $('#sPlan').classList.remove('grow-on'), delete document.documentElement.dataset.grow;
  $('#items').innerHTML = '', $('#items').classList.remove('ledger'), $('#next').hidden = true, $('#graphBox').classList.remove('done');
  $('#traceList').innerHTML = '', $('#trace').open = true, $('#trace').classList.add('live');
  $('#planFoot').hidden = true, $('#revise').hidden = true, $('#planBy').textContent = '';
  headline($('#planTitle'), 'The domain agent is revising.', 'Watch your graph fill in.');
  resetGraph();
  show('plan', 'plan', 'The domain agent is revising the plan.');
}

// ---------- verdicts ----------
const countable = p => p.needs.flatMap(n => n.sources).filter(s => s.counted);
const srcOf = id => st.run.plan.needs.flatMap(n => n.sources).find(s => s.source_id === id);
// the lines already posted for this plan (a reloaded page shows them as stamped)
function sentVerdicts(run) {
  const out = new Map();
  for (const l of run.approvals ?? []) if (l.plan_sha === run.plan_sha && l.kind === 'source') out.set(l.item, { decision: l.decision, note: l.note, sent: true, by: l.by, at: l.at });
  return out;
}
const STAMP = { approve: ['Approved', ''], reject: ['Set aside', 'aside'], ask: ['Asked', 'asked'] };
const kindTag = s => `<span class="kind ${kindOf(s)}">${TAG[kindOf(s)]}</span>`;
// A card no longer decides in place: its one button opens the popup (decide.js), where the verdict is given.
const buttons = id => `<button class="pill small dark" type="button" data-d="open" aria-haspopup="dialog" aria-label="Decide on ${esc(id)}">Decide <kbd>A</kbd></button>`;
function tagHtml(s) {
  if (!s.counted) return `<p class="tag off" data-item="${esc(s.source_id)}">${kindTag(s)} <span class="mono">${esc(s.source_id)}</span> <span class="mono">${esc(host(s.url))}, ${s.fetch ? esc(s.fetch.status) : 'not fetched'}, not used</span></p>`;
  const loads = s.mapping ? `Loads ${s.mapping.feeds_facts.join(', ') || 'no fact'} with ${s.mapping.tool}. Approve covers the source and its fields.` : 'Nothing from it is imported.';
  return `<div class="tag" tabindex="0" data-item="${esc(s.source_id)}" aria-label="${esc(s.source_id)}">
    <p class="id">${esc(s.source_id)}</p>
    <p class="nm">${esc(nice(s.source_id))}</p>
    <p class="host">${esc(host(s.url))}</p>
    <p class="kind-row">${kindTag(s)}</p>
    <details><summary>Why this</summary><p>${esc(s.why_this)}</p><p>${esc(loads)}</p>
      <p class="soft small">Licence: ${esc(s.licence)}. ${/^https:\/\//.test(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">Open the source</a>` : ''}</p></details>
    <div class="verdict">${buttons(s.source_id)}</div></div>`;
}

// One set of listeners on the list for every card, whatever is redrawn inside it.
const items = $('#items');
const cardOf = e => e.target.closest?.('.tag:not(.off)');
items.addEventListener('click', e => {
  const b = e.target.closest('button[data-d]'), t = cardOf(e);
  if (b && t) openFor(t.dataset.item);
});
items.addEventListener('keydown', e => {
  const t = cardOf(e);
  if (!t || e.target.matches('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey || !/^[ars]$/i.test(e.key)) return;
  if (st.verdicts.has(t.dataset.item)) return; // focus is still on the card just decided: the page-wide listener takes the key for the next one
  if (!openFor(t.dataset.item)) return;
  e.preventDefault(); e.stopPropagation(); // this card took the key: the page-wide listener below leaves it
});
// A and S with no card in focus (the page just opened, or a click landed outside the list): the popup for the first card not
// yet decided. The key only opens it; the verdict is the next press, in the popup, with the source in view.
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || !/^[ars]$/i.test(e.key) || e.target.closest?.('input, textarea, select, [contenteditable], dialog')) return;
  if ($('#items').closest('[hidden]')) return;
  const t = [...items.querySelectorAll('.tag:not(.off)')].find(x => !st.verdicts.has(x.dataset.item));
  if (t && openFor(t.dataset.item)) e.preventDefault();
});
// a card and its node are one thing: hover or focus either side lights both
const light = (t, on) => { if (t) layout.get(t.dataset.item)?.node.classList.toggle('hot', on); };
items.addEventListener('pointerover', e => light(cardOf(e), true));
items.addEventListener('pointerout', e => light(cardOf(e), false));
items.addEventListener('focusin', e => light(cardOf(e), true));
items.addEventListener('focusout', e => light(cardOf(e), false));
svg.addEventListener('click', e => {
  const id = e.target.closest('.g-src')?.dataset.item, t = id && document.querySelector(`.tag[data-item="${CSS.escape(id)}"]`);
  if (t && !t.classList.contains('off')) { t.focus({ preventScroll: true }); t.scrollIntoView({ block: 'center', behavior: still() ? 'auto' : 'smooth' }); }
});

// ---------- the Relate pane (approvepane.js): each approve loads that source's committed slice into Relate in this tab ----------
const grow = mountPane($('#growPane'), { still });
const syncGrow = last => grow.sync(st.run.plan, id => st.verdicts.get(id)?.decision, last);
// On a desktop the Check step fills the window under the bar, so the cards, both graphs and the foot are in view with no page scroll.
const place = () => $('#sPlan').style.setProperty('--top', `${Math.round($('#sPlan').getBoundingClientRect().top + scrollY)}px`);
addEventListener('resize', place);

// ---------- the decision popup and the tray (decide.js) ----------
// One trail per run, so a new run's tray starts empty; the replay keeps its own. Earlier runs sit below it in the drawer.
const trailKey = () => `app.${st.id ?? 'new'}`;
const trail = tray({ key: MOCK ? 'app-replay' : trailKey(), mount: $('#trayAt') });
const needOf = id => st.run.plan.needs.findIndex(n => n.sources.some(s => s.source_id === id));
const whyPath = s => [nice(st.run.plan.needs[needOf(s.source_id)].id), nice(s.source_id), ...(s.mapping?.feeds_facts.length ? [s.mapping.feeds_facts.join(', ')] : [])];
// The source as a card: its glyph and host, what it feeds, why the domain agent picked it, and where this one sits in the plan.
function sourceHtml(s, all) {
  const loads = s.mapping ? `Loads ${s.mapping.feeds_facts.join(', ') || 'no fact'} with ${s.mapping.tool}. Approve covers the source and its fields.` : 'Nothing from it is imported.';
  return `<div class="dc-src" style="--c:${needColor(needOf(s.source_id))}">${icon(kindOf(s) === 'imports' ? 'files' : 'page')}
      <span class="dc-host">${/^https:\/\//.test(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(host(s.url))}</a>` : esc(host(s.url))}</span>${kindTag(s)}</div>
    ${pathHtml(whyPath(s))}
    <details class="dc-more"><summary>Why this</summary><p>${esc(s.why_this)}</p><p>${esc(loads)}</p><p>Licence: ${esc(s.licence)}.</p></details>
    <p class="dc-pips" aria-hidden="true">${all.map(x => `<i class="${st.verdicts.get(x.source_id)?.decision ?? ''}${x === s ? ' at' : ''}"></i>`).join('')}<span>${all.indexOf(s) + 1} of ${all.length}</span></p>`;
}
// One source at a time. After a verdict the popup moves to the next undecided source; after the last it closes.
function openFor(item) {
  const s = srcOf(item), now = st.verdicts.get(item);
  if (!s?.counted || now?.sent || items.classList.contains('ledger')) return false;
  const all = countable(st.run.plan), left = all.filter(x => !st.verdicts.has(x.source_id));
  document.querySelector(`.tag[data-item="${CSS.escape(item)}"]`)?.scrollIntoView({ block: 'nearest' }); // the card the popup acts on is on screen behind it
  popup({
    kicker: item, title: nice(item), html: sourceHtml(s, all),
    actions: [{ id: 'approve', label: 'Approve', key: 'a', cls: now ? '' : 'dark', pressed: now?.decision === 'approve' },
      // The replay sends nothing, so a set-aside needs no reason there.
      { id: 'reject', label: 'Set aside', key: 'sr', pressed: now?.decision === 'reject', ask: MOCK ? null : 'Why not?' },
      ...(asksLeft() > 0 ? [{ id: 'ask', label: 'Ask', cls: 'ghost', ask: 'Your question' }] : []),
      ...(!now && left.length > 1 ? [{ id: 'all', label: `Approve all ${left.length}`, cls: 'ghost' }] : [])],
    onPick(d, note, from) {
      if (d === 'all') { for (const x of left) verdict(x.source_id, { decision: 'approve', note: '' }, from); return after(); }
      verdict(item, { decision: d, note }, from);
      const next = now ? null : all.find(x => !st.verdicts.has(x.source_id)); // a changed verdict does not start the queue again
      if (next) openFor(next.source_id); else after();
    },
  });
  return true;
}
// the popup has closed: on to the next card, or to "Load approved" once every source has a verdict
function after() {
  const go = [...document.querySelectorAll('.tag:not(.off)')].find(t => !st.verdicts.has(t.dataset.item)) ?? $('#loadBtn');
  setTimeout(() => { go.focus({ preventScroll: true }); go.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' }); }, still() ? 0 : 420);
}
function verdict(item, v, from) {
  st.verdicts.set(item, v);
  mark(item, v, true);
  foot();
  syncGrow({ id: item, name: nice(item) });
  // who is "You": this click, in this browser. In the replay it is kept in the tab and never sent.
  trail.add({ what: nice(item), kicker: item, decision: v.decision, note: v.note, path: whyPath(srcOf(item)), ...(MOCK ? { tag: 'replay' } : {}),
    where: MOCK ? 'Replay. Kept in this tab, not sent.' : 'Kept in this tab until you press Load approved.' }, from);
}
function mark(item, v, now) {
  const tag = document.querySelector(`.tag[data-item="${CSS.escape(item)}"]`), g = layout.get(item);
  if (!tag) return;
  const [word, cls] = STAMP[v.decision];
  tag.querySelector('.stamp')?.remove();
  tag.insertAdjacentHTML('beforeend', `<span class="stamp ${cls}" aria-hidden="true">${word}</span>`);
  // a set-aside prints its reason; in the replay an owner's recorded decision prints who and when
  tag.querySelector('.verdict').innerHTML = `${v.note ? `<p class="said">${v.decision === 'reject' ? `Set aside: ${esc(v.note)}` : `"${esc(v.note)}"`}</p>` : `<span class="what">${MOCK && v.decision === 'reject' ? 'A live run asks why.' : ''}</span>`}
    ${v.sent ? `<span class="what">${!MOCK ? 'Sent' : v.by === 'owner' && v.at ? esc(ownerStamp(v)) : 'Kept in this tab'}</span>` : '<button class="pill small ghost" type="button" data-d="change">Change</button>'}`;
  tag.setAttribute('aria-label', `${item}: ${word}`);
  tag.dataset.v = v.decision;
  if (!(MOCK && v.decision === 'reject') || now) tag.querySelector('.effect')?.remove(); // a redraw of the same set-aside keeps its line
  if (MOCK && now && v.decision === 'reject') effect(tag, srcOf(item));
  if (now && !still()) { tag.classList.remove('thud'); void tag.offsetWidth; tag.classList.add('thud'); }
  if (g) {
    g.edge.classList.toggle('ok', v.decision === 'approve'), g.edge.classList.toggle('no', v.decision === 'reject');
    g.node.classList.toggle('ok', v.decision === 'approve'), g.node.classList.toggle('no', v.decision === 'reject');
  }
}
// The replay's set-aside prints what it would touch, counted on the demo bar in the graph this tab loads.
// The engine and graph.json load on the first set-aside of a source that imports data, never before; a page that
// loads nothing prints its line with no load and no query.
const DEMO_BAR = 'daybreak-bar-us';
let engine = null;
const loadEngine = () => (engine ??= import('./engine.js').then(m => m.Whyform.load()).catch(err => { engine = null; throw err; }));
async function effect(tag, s) {
  const p = document.createElement('p');
  p.className = 'effect'; p.setAttribute('role', 'status');
  tag.append(p);
  const print = r => { p.innerHTML = r.lines.map(l => `<span>${esc(l)}</span>`).join(' ') + (r.statement ? ' <span>Counted in this tab, on the demo bar.</span>' : ''); };
  if (kindOf(s) !== 'imports') return print(setAside(null, DEMO_BAR, s));
  p.textContent = 'Loading the graph · relate-wasm 1.5.0';
  try { const wf = await loadEngine(); print(setAside(wf, DEMO_BAR, s)); } catch { p.textContent = 'The graph did not load. Nothing was counted.'; }
}
const asksLeft = () => (st.run.left?.asks ?? 0) - [...st.verdicts.values()].filter(v => v.decision === 'ask' && !v.sent).length;

function foot() {
  const all = countable(st.run.plan), judged = all.filter(s => st.verdicts.has(s.source_id)).length;
  const approved = all.filter(s => st.verdicts.get(s.source_id)?.decision === 'approve' && s.mapping).length;
  const done = judged === all.length && all.length > 0, was = $('#loadBtn').classList.contains('red');
  $('#planFoot').hidden = false;
  $('#pips').innerHTML = all.map(s => `<i class="${{ approve: 'ok', reject: 'aside', ask: 'asked' }[st.verdicts.get(s.source_id)?.decision] ?? ''}"></i>`).join('');
  $('#judged').textContent = `${judged} of ${all.length}`;
  const needCheck = st.mcp && !token();
  $('#hint').textContent = needCheck && approved ? 'Finish the check above.' : '';
  $('#loadBtn').disabled = approved === 0;
  $('#loadBtn').classList.toggle('red', done && approved > 0);
  const notes = [...st.verdicts.values()].some(v => v.decision !== 'approve');
  $('#revise').hidden = !notes || (!MOCK && ((st.mcp ? st.run.left?.submits : st.run.left?.revises) ?? 0) < 1); // MCP: the client resubmits; the replay says revise is live only
  if (done && !was && approved > 0 && !still()) pulse();
}
// the last verdict: every approved edge pulses once, from the centre outward
function pulse() {
  [...layout.values()].filter(l => l.edge.classList.contains('ok'))
    .forEach((l, i) => { l.edge.style.setProperty('--d', `${0.5 + i * 0.08}s`); l.edge.classList.remove('pulse'); void l.edge.getBBox(); l.edge.classList.add('pulse'); });
}

$('#loadBtn').addEventListener('click', () => {
  const all = countable(st.run.plan), dec = s => st.verdicts.get(s.source_id)?.decision, ok = all.filter(s => dec(s) === 'approve');
  // only a source that imports data loads; an approved reference page loads nothing, and the result counts the same way
  const loads = ok.filter(s => kindOf(s) === 'imports'), refs = ok.length - loads.length;
  popup({
    title: `Load ${loads.length} source${loads.length === 1 ? '' : 's'}?`,
    html: `<p class="dc-pips">${all.map(s => `<i class="${dec(s) ?? ''}"></i>`).join('')}<span>${ok.length} approved, ${all.length - ok.length} not</span></p>
      <p class="dc-path flat">${loads.map(s => `<span>${esc(nice(s.source_id))}</span>`).join('')}</p>
      <p class="dc-why">${!MOCK ? 'Only these load into Relate.' : grow.loaded().length ? 'Replay. These are loaded in this tab.' : 'Replay. Nothing loads.'}${refs ? ` ${refs} approved for reference: nothing loads from ${refs === 1 ? 'it' : 'them'}.` : ''}</p>`,
    actions: [{ id: 'load', label: 'Load approved', cls: 'red' }, { id: 'back', label: 'Back', cls: 'ghost' }],
    onPick(d, _, from) { if (d === 'load') send('approve', from); },
  });
});
$('#reviseBtn').addEventListener('click', () => send('revise'));
async function send(next, from) {
  const err = $('#planErr');
  err.textContent = '';
  if (st.mcp && !token()) { err.textContent = 'Finish the human check first.'; $('#humanBox').scrollIntoView({ block: 'center' }); return; }
  const decisions = [];
  for (const [item, v] of st.verdicts) {
    if (v.sent) continue;
    const s = srcOf(item);
    decisions.push({ item, kind: 'source', decision: v.decision, note: v.note });
    if (s?.mapping && v.decision !== 'ask') decisions.push({ item: `${item}.mapping`, kind: 'mapping', decision: v.decision, note: v.note });
  }
  $('#loadBtn').disabled = $('#reviseBtn').disabled = true;
  const r = await api('POST', `/api/runs/${st.id}/approvals`, { plan_sha: st.sha, decisions, next, ...(st.mcp ? { turnstile: token() } : {}) });
  $('#reviseBtn').disabled = false;
  if (st.mcp) resetHuman();
  if (r.status === 200) {
    for (const v of st.verdicts.values()) v.sent = true;
    if (next === 'approve') { // the plan itself, once the answer is back
      const n = [...st.verdicts.values()].filter(v => v.decision === 'approve').length;
      trail.add({ what: 'The plan', decision: 'approve', note: `${n} of ${st.verdicts.size} sources approved.`, ...(MOCK ? { tag: 'replay' } : {}),
        where: MOCK ? 'Replay. Nothing was sent and nothing loads.' : 'Sent to Whyform. Only approved sources load.' }, from);
    }
    if (r.body.state === 'approved') return showLoad();
    return startPolling(); // a revise pass: the page watches it like the first
  }
  foot();
  if (r.status === 409 && r.body.error === CHANGED) {
    st.sha = null;
    const g = await api('GET', `/api/runs/${st.id}`);
    if (g.status === 200) await paint(g.body);
    $('#planNow').textContent = CHANGED, $('#planNow').classList.add('warn');
    return;
  }
  if (r.status === 401 && !st.mcp) return backToGate(BAD_CODE);
  if (r.status === 403 && /human check/i.test(r.body.error ?? '')) { err.textContent = BOT_FAILED; return; }
  err.textContent = r.body.error ?? 'Your verdicts were not sent. Try again.';
}

// ---------- after approval: the same graph and the record of every verdict stay on screen ----------
async function showLoad() {
  clearTimeout(st.timer);
  const run = st.run;
  if (!run?.plan) return fail('This run is past approval.');
  if (st.sha !== run.plan_sha) await drawPlan(run); // opened after approval: draw the plan with its stamps
  const all = countable(run.plan), said = s => st.verdicts.get(s.source_id)?.decision ?? latest(run, s.source_id);
  const ok = all.filter(s => said(s) === 'approve').length, aside = all.length - ok;
  for (const s of all) if (!st.verdicts.has(s.source_id) && said(s)) mark(s.source_id, { decision: said(s), note: '', sent: true }, false);
  headline($('#planTitle'), 'Approved.', aside ? `${ok} in, ${aside} set aside.` : `All ${ok} in.`);
  $('#planNow').classList.remove('warn');
  $('#planNow').textContent = st.mcp ? 'Your AI client can continue.' : 'Only approved sources load.';
  $('#planFoot').hidden = true, $('#revise').hidden = true, $('#humanBox').hidden = true;
  $('#items').classList.add('ledger');
  $('#graphBox').classList.add('done');
  $('#next').hidden = false;
  show('plan', 'load-wait', `${ok} sources approved.`);
  $('#sPlan .left').scrollTop = 0; // a desktop: the result is at the top of the cards' own column
  if (narrow()) $('#sPlan').scrollIntoView({ block: 'start' }); // the foot is gone and the page is shorter: go to the result, not to whatever slid up under the pointer
  if (MOCK) return grow.done().then(replayPanel);
  await loadGraph();
}
// The replay stops here: it says what a live run would load from these decisions. No load, no check, no receipt.
function replayPanel() {
  const r = replayLoad(M.data, id => st.verdicts.get(id)?.decision, grow.loaded());
  headline($('#planTitle'), r.h1, r.l2);
  $('#planNow').textContent = r.line;
  $('#nextLine').innerHTML = `<ul class="loaded">${r.rows.map(x => `<li${x.loads ? '' : ' class="soft"'}><b>${esc(nice(x.id))}</b> <span class="small">${esc(x.text)}</span></li>`).join('')}</ul>`;
  $('#live').textContent = r.line;
  $('#nextLine').insertAdjacentHTML('beforeend', '<p><a class="pill red" href="studio.html">Open the studio</a></p>'); // the replay ends on a way on, not a dead end
}
const latest = (run, item) => (run.approvals ?? []).filter(l => l.item === item && l.kind === 'source').at(-1)?.decision;

// The Run object loads the approved sources into Relate on an alarm after approval, then runs the hosted check (4
// checks). The page polls until the run is complete or stopped, then shows the receipt the API returns.
const LOADED_FROM = 'Loaded from the committed, parsed snapshot of this source';
const nf = n => Number(n).toLocaleString('en-US');
const sumOf = o => Object.values(o ?? {}).reduce((a, b) => a + b, 0);
async function loadGraph() {
  $('#nextLine').textContent = 'Loading into Relate. Checks run next.';
  let run = st.run;
  for (let tries = 0; !['complete', 'failed'].includes(run.state); tries++) { // st.run may still be the plan view just approved
    await sleep(tries ? POLL_MS : 300);
    const r = await api('GET', `/api/runs/${st.id}`);
    if (tries > 150) { $('#nextLine').textContent = 'Loading is taking too long. Your approvals are saved. Reload this page to check again.'; return; }
    if (r.status !== 200) { // a passing 429 or 5xx: wait and ask again, as poll() does; a closed run says why
      if (r.status === 401 || r.status === 404) { $('#nextLine').textContent = r.body.error ?? 'Could not read the run. Your approvals are saved.'; return; }
      await sleep(POLL_MS * 2);
      continue;
    }
    run = st.run = r.body;
    trace(run.events.slice(st.events), run.started_at), st.events = run.events.length;
  }
  const steps = [...document.querySelectorAll('#next .steps li')], d = run.loaded;
  if (!d) { $('#nextLine').textContent = run.error ?? 'Nothing was loaded. Your approvals are saved.'; headline($('#planTitle'), 'Not loaded.'); return; }
  const rows = Object.entries(d.sources), n = rows.length, c = run.check;
  steps[1].classList.add('done'), steps[2].classList.toggle('done', Boolean(c?.passed));
  headline($('#planTitle'), run.state === 'complete' ? 'Loaded.' : 'Loaded, then stopped.', run.state === 'complete' ? `Hosted check: ${c.score} of 4.` : run.error ?? '');
  $('#planNow').textContent = `Loaded ${n} approved source${n === 1 ? '' : 's'} into Relate.`;
  $('#nextLine').innerHTML = `<ul class="loaded">${rows.map(([sid, x]) => `<li><b>${esc(nice(sid))}</b> <span class="mono">${nf(sumOf(x.nodes))} nodes, ${nf(sumOf(x.rels))} relationships</span>`
      + `<span class="soft small">${esc(LOADED_FROM)} (sha256 <span class="mono" title="${esc(x.sha256)}">${esc(x.sha256.slice(0, 12))}</span>).</span></li>`).join('')}</ul>`
    + (d.refused ?? []).map(x => `<p class="soft small">Not loaded: ${esc(nice(x.source_id))}. ${esc(x.why)}.</p>`).join('')
    + (rows.some(([, x]) => x.slice === 'fda') ? '' : '<p class="soft small">Recalls not loaded. Keep it true will skip the recall replay.</p>')
    + `<p class="checked"><b>Hosted check: ${c.score} of 4.</b> Full check: run the CLI on your machine.</p>`
    + `<ul class="checks">${c.checks.map(x => `<li class="${x.ok ? 'ok' : 'no'}">${x.ok ? 'Pass' : 'Fail'}: ${esc(x.text)}</li>`).join('')}</ul>`
    + (run.state === 'complete' ? '<p><button class="pill red" type="button" id="toStudio">Open in the studio</button></p><p class="err" id="studioErr" aria-live="polite"></p>' : '')
    + `<p class="soft small credit">${esc(run.credit ?? '')}</p>`;
  $('#toStudio')?.addEventListener('click', openStudio);
  show('plan', 'load', run.state === 'complete' ? `Loaded. Hosted check: ${c.score} of 4.` : run.error ?? 'Loaded, then stopped.');
}

// The studio takes the graph from this page: GET /graph, handed over in IndexedDB (handoff.js, deleted once read), then
// studio.html#hosted passes it to Whyform.load({ graphJson }). The run key never leaves this page.
async function openStudio() {
  const b = $('#toStudio'), err = $('#studioErr');
  b.disabled = true, err.textContent = '';
  let text = null;
  try {
    const r = await fetch(`${API}/api/runs/${st.id}/graph`, { headers: { Authorization: `Bearer ${st.key || st.code}` } });
    if (r.ok) text = await r.text();
    else err.textContent = (await r.json().catch(() => ({}))).error ?? 'The graph did not load. Try again.';
  } catch {
    err.textContent = 'Whyform cannot be reached. Check your connection and retry.';
  }
  if (text) {
    try {
      await putGraph(text);
      return void location.assign('studio.html#hosted');
    } catch {
      err.textContent = 'This browser could not keep the graph for the studio. Close other Whyform tabs and try again.';
    }
  }
  b.disabled = false;
}

// ---------- use your own AI client ----------
// The connect code: random per page load and only in this page's snippet, so the server can say "a call carrying it
// arrived" (GET /api/mcp/seen) and nothing about anyone else's runs.
const CONNECT = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
const MCP_URL = `${API}/mcp?c=${CONNECT}`;
if (LIVE) document.querySelectorAll('#code, #gateGo, [data-copy]').forEach(x => { x.disabled = false; });
$('#connect').classList.toggle('off', !LIVE);
$('#snipCode').textContent = `claude mcp add --transport http whyform-agent ${MCP_URL}`;
$('#snipDesk').textContent = JSON.stringify({ mcpServers: { 'whyform-agent': { command: 'npx', args: ['-y', 'mcp-remote', MCP_URL] } } }, null, 2);
const tabs = [...document.querySelectorAll('[role=tab]')];
const pick = t => tabs.forEach(x => {
  const on = x === t;
  x.setAttribute('aria-selected', String(on)), x.tabIndex = on ? 0 : -1;
  $(`#${x.getAttribute('aria-controls')}`).hidden = !on;
});
tabs.forEach((t, i) => {
  t.addEventListener('click', () => pick(t));
  t.addEventListener('keydown', e => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; pick(n); n.focus(); }
  });
});
// Copying draws the edge halfway. When a call carrying this page's connect code reaches /mcp, the edge completes.
let watching = false;
async function watchConnect(until = Date.now() + 10 * 60 * 1000) {
  if (!HEX32.test(CONNECT) || Date.now() > until) return void (watching = false);
  try {
    const r = await fetch(`${API}/api/mcp/seen?c=${CONNECT}`);
    if (r.ok && (await r.json()).seen) {
      $('#shake').classList.add('done');
      $('#shakeLine').textContent = 'Your AI client reached Whyform. Ask it to plan a food page.';
      return void (watching = false);
    }
  } catch { /* offline: try again */ }
  setTimeout(() => watchConnect(until), 3000);
}
document.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($(`#${b.dataset.copy}`).textContent);
    b.textContent = 'Copied';
    $('#shake').classList.add('on');
    $('#shakeLine').textContent = 'Copied. Waiting for your first call.';
    if (!watching && !MOCK) watching = true, watchConnect();
  } catch {
    b.textContent = 'Select and copy';
  }
  setTimeout(() => { b.textContent = 'Copy'; }, 2400);
}));

// ---------- the replay (?mock=1): docs/data/sample-run.json, the real food-001 plan with its calls, fetches and cost ----------
// Nothing is played back as if it were happening: the plan is there at once, with its receipt. The viewer's own verdicts
// are kept in this tab only. No revise pass: that needs a live run.
const SAMPLE_ID = '0a5a0a5a-0000-4000-8000-000000000001';
const M = { data: null, approvals: [], state: 'planned', sha: 'sample-plan-1' };
async function mock(method, path, body) {
  await sleep(200);
  if (!M.data) {
    try { M.data = await (await fetch(new URL('../data/sample-run.json', import.meta.url))).json(); }
    catch { return { status: 0, body: { error: 'The replay could not load.' } }; }
    M.approvals = ownerApprovals(M.data).map(l => ({ ...l, plan_sha: M.sha })); // the owner's recorded decisions, when the run has them
  }
  if (path.endsWith('/approvals')) {
    if (body.plan_sha !== M.sha) return { status: 409, body: { error: CHANGED } };
    M.approvals.push(...body.decisions.map(d => ({ ...d, by: 'viewer', plan_sha: M.sha })));
    if (body.next === 'approve') M.state = 'approved';
    return { status: 200, body: { ok: true, state: M.state, added: body.decisions.length } };
  }
  // the state stops at approved and nothing more comes back: a replay has no later step (showLoad, replayPanel)
  return { status: 200, body: { id: SAMPLE_ID, planner: 'hosted', state: M.state, events: [],
    started_at: M.data.recorded_at, cost_usd: M.data.ledger.total, held_usd: 0, brief: M.data.brief, plan: M.data.plan, plan_sha: M.sha,
    approvals: M.approvals, left: { revises: 0, asks: 0 } } };
}
// "Decide yourself": the owner's recorded decisions leave the page and the viewer judges the same plan
$('#sample').addEventListener('click', e => {
  if (e.target.id !== 'decideBtn') return;
  M.data.approvals = [], M.approvals = [], st.sha = null;
  poll();
});

// ---------- start ----------
if (st.mcp) document.querySelectorAll('#rail [data-s=gate], #rail [data-s=brief]').forEach(li => li.remove()); // the client wrote the brief
if (st.mcp) $('#revise .soft').textContent = 'Set something aside? Your AI client can send a new plan.', $('#reviseBtn').textContent = 'Ask your AI client to revise';
resetGraph();
if (MOCK) { // straight to the recorded plan: no code, no brief, no bot check, no call
  document.querySelectorAll('#rail [data-s=gate], #rail [data-s=brief]').forEach(li => li.remove());
  $('.meter-cap').textContent = 'spent';
  $('#trace').hidden = true, $('#reviseBtn').hidden = true;
  st.id = SAMPLE_ID;
  show('plan', 'plan');
  headline($('#planTitle'), 'Opening the replay.');
  poll();
} else if (st.mcp) startPolling();
else {
  renderHuman($('#humanGate'));
  show('gate', 'gate');
  if (st.id) headline($('#gateTitle'), 'Have a code?', 'Your run is waiting.');
}

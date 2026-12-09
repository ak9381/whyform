// app.html: a hosted run. Invite code and the human check, a food brief, the plan filling a graph live (GET every 2 s),
// then the owner's verdicts posted to the API with the plan_sha they saw. The same page is the approval page for a plan
// made by the owner's own AI client over MCP: app.html#run=<id>&a=<approval secret>. The secret lives only in the
// fragment, is moved to memory, and is wiped from the address bar at once.
import { planLabel } from './sources.js';

export const APP_ORIGIN = 'https://whyform-app.told-you-so.workers.dev';
// shortcut: Cloudflare's published always-pass test site key; swap in the real site key before launch
export const TURNSTILE_SITE_KEY = '1x00000000000000000000AA';
const CAP_USD = 2.5, POLL_MS = 2000, FLY_MS = 600, GAP_MS = 250;
const HUES = ['--wf-teal', '--wf-ochre', '--wf-plum', '--wf-blue', '--wf-red', '--wf-ink']; // grey means set aside
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, HEX64 = /^[0-9a-f]{64}$/, HEX32 = /^[0-9a-f]{32}$/;
const BAD_CODE = 'That code does not work. Check it and retry.';
const CHANGED = 'The plan changed. Review it again.';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const MOCK = new URLSearchParams(location.search).get('mock') === '1'; // dev only: a sample run from tests/fixtures, labelled on screen
const UPPER = { fda: 'FDA', off: 'OFF', api: 'API', us: 'US', usda: 'USDA', openfda: 'openFDA', gfco: 'GFCO' };
const nice = id => String(id).split(/[-_.]+/).map(w => UPPER[w] ?? w).join(' ').replace(/^[a-z]/, c => c.toUpperCase());
const host = url => { try { return new URL(url).host; } catch { return ''; } };

const st = { code: null, key: null, mcp: false, id: null, run: null, sha: null, verdicts: new Map(), events: 0, watched: false, timer: null };

// ---------- the fragment: #run=<id> and, for an MCP run, &a=<secret> ----------
{
  const h = new URLSearchParams(location.hash.slice(1)), id = h.get('run'), a = h.get('a') ?? h.get('key');
  if (id && UUID.test(id)) st.id = id;
  if (st.id && a && HEX64.test(a)) st.key = a, st.mcp = true;
  if (h.has('a') || h.has('key')) history.replaceState(null, '', `${location.pathname}${location.search}#run=${st.id ?? ''}`);
}

addEventListener('hashchange', () => { if (/[#&](a|key)=/.test(location.hash)) location.reload(); }); // an approval link opened in this tab

// ---------- API ----------
async function api(method, path, body) {
  if (MOCK) return mock(method, path, body);
  try {
    const r = await fetch(APP_ORIGIN + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${st.key || st.code}` },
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
async function renderHuman(el) {
  if (!(await turnstileReady()) || !window.turnstile || human.ids[el.id] !== undefined) return;
  human.ids[el.id] = window.turnstile.render(el, { sitekey: TURNSTILE_SITE_KEY, size: 'flexible', theme: 'light',
    callback: t => { human.token = t; }, 'expired-callback': () => { human.token = null; }, 'error-callback': () => { human.token = null; } });
}
function resetHuman() {
  human.token = null;
  for (const id of Object.values(human.ids)) window.turnstile?.reset(id);
}
const token = () => human.token ?? (MOCK ? 'sample' : null);

// ---------- stages ----------
const STAGES = { gate: '#sGate', brief: '#sBrief', plan: '#sPlan' };

function show(stage, rail = stage, say = '') {
  for (const [k, sel] of Object.entries(STAGES)) $(sel).hidden = k !== stage;
  const lis = [...document.querySelectorAll('#rail li')], at = lis.findIndex(li => li.dataset.s === rail);
  lis.forEach((li, i) => {
    li.className = i < at ? 'done' : i === at ? 'now' : '';
    if (i === at) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  });
  const h = $(`${STAGES[stage]} h1`);
  if (say) $('#live').textContent = say;
  h?.focus({ preventScroll: true });
}

// ---------- gate ----------
$('#ticks').innerHTML = '<i></i>'.repeat(32);
const cleanCode = v => v.toLowerCase().replace(/[\s-]/g, '');
$('#code').addEventListener('input', e => {
  const v = cleanCode(e.target.value), ticks = $('#ticks');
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
  if (!note) { err.textContent = 'Write Claude one line about your brand.'; $('#bNote').focus(); return; }
  if (!token()) return backToGate('The human check expired. Do it again.');
  $('#briefGo').disabled = true, err.textContent = '';
  const r = await api('POST', '/api/runs', { brief: { domain: 'food', market, sells, note }, turnstile: token() });
  $('#briefGo').disabled = false;
  if (r.status === 201 && UUID.test(r.body.id ?? '')) {
    st.id = r.body.id, st.watched = true;
    history.replaceState(null, '', `${location.pathname}${location.search}#run=${st.id}`);
    return startPolling();
  }
  resetHuman(); // a post can spend the token even when it fails
  if (r.status === 401) return backToGate(BAD_CODE);
  if (r.status === 403 && /human/i.test(r.body.error ?? '')) return backToGate(r.body.error);
  err.textContent = r.body.error ?? 'The run did not start. Try again.';
});

// ---------- the cost meter: odometer digits ----------
function meter(usd) {
  const m = $('#meter'), text = `$${usd.toFixed(2)}`, odo = $('#odo');
  m.hidden = false;
  m.classList.toggle('hot', usd > CAP_USD * 0.8);
  $('#odoText').textContent = `${text} so far, at most, of $${CAP_USD.toFixed(2)}`;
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
  show('plan', 'plan', st.mcp ? 'Opening the plan from your AI client.' : 'Claude is planning.');
  $('#planTitle').textContent = st.mcp ? 'Loading the plan.' : 'Claude is planning.';
  if (st.mcp) renderHuman($('#humanApprove'));
  clearTimeout(st.timer);
  poll();
}
async function poll() {
  const r = await api('GET', `/api/runs/${st.id}`);
  if (r.status === 401) return st.mcp ? fail('This approval link is not valid. Ask your Claude for a new one.') : backToGate(BAD_CODE);
  if (r.status === 404) return fail('Run not found. It may have been deleted.');
  if (r.status !== 200) { $('#planNow').textContent = r.body.error ?? 'Could not read the run. Retrying.'; st.timer = setTimeout(poll, POLL_MS * 2); return; }
  await paint(r.body);
  if (['new', 'planning'].includes(r.body.state)) st.timer = setTimeout(poll, POLL_MS);
}
function fail(msg) {
  show('plan', 'plan', msg);
  $('#planTitle').textContent = 'This run stopped.';
  $('#planNow').textContent = msg;
  $('#planNow').classList.remove('going');
  hub(false);
}

async function paint(run) {
  st.run = run;
  if (!st.mcp) meter(run.cost_usd ?? 0);
  const fresh = run.events.slice(st.events);
  st.events = run.events.length;
  if (run.brief?.sells && gHub?.dataset.t !== run.brief.sells) hubLabel(run.brief.sells);
  trace(fresh, run.started_at);
  if (run.state === 'failed') return fail(run.error ?? 'Planning failed. Start a new run.');
  if (run.state === 'approved') return showLoad();
  if (['new', 'planning'].includes(run.state)) {
    if (st.sha) resetPlan(); // a revise pass is running: the old plan leaves the page
    const now = run.events.at(-1)?.text ?? 'Starting.';
    $('#planNow').textContent = now.replace(/\.$/, '...'), $('#planNow').classList.add('going');
    hub(/^Asking /.test(now));
    for (const ev of fresh) if (ev.step === 'fetch') await fetchDot(ev.text);
    return;
  }
  if (run.state === 'planned' && run.plan && run.plan_sha !== st.sha) await drawPlan(run);
}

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
let gEdges, gNodes, gDots, gHub, dotN = 0;
function hubLabel(t) {
  gHub?.remove();
  gHub = el('g', { class: 'g-hub', 'data-t': t });
  const w = Math.min(320, Math.max(130, t.length * 14 + 52));
  el('circle', { class: 'ring', cx: CX, cy: CY, r: 46 }, gHub);
  el('rect', { x: CX - w / 2, y: CY - 32, width: w, height: 64, rx: 32, fill: '#fff', stroke: 'var(--wf-red)', 'stroke-width': 1.8 }, gHub);
  el('text', { x: CX, y: CY + 10 }, gHub).textContent = t.length > 22 ? `${t.slice(0, 21)}...` : t;
}
function resetGraph() {
  svg.innerHTML = '', dotN = 0;
  svg.setAttribute('viewBox', matchMedia('(max-width: 980px)').matches ? '150 40 800 560' : '0 0 1100 640'); // a phone shows the rings, not the labels
  gEdges = el('g', {}), gDots = el('g', {}), gNodes = el('g', {});
  hubLabel(st.run?.brief?.sells || 'your product');
}
const hub = on => gHub?.classList.toggle('think', on && !still());

// the live steps, newest last; once the plan is in, they fold into one line that still opens
function trace(fresh, t0) {
  const list = $('#traceList'), start = Date.parse(t0 ?? '') || null;
  for (const ev of fresh) {
    const s = start && ev.at ? Math.max(0, Math.round((Date.parse(ev.at) - start) / 1000)) : null;
    list.insertAdjacentHTML('beforeend', `<li class="${esc(ev.step)}"><span>${esc(ev.text)}</span>${s === null ? '' : `<span class="mono">${s}s</span>`}</li>`);
  }
  $('#traceSum').textContent = `Live steps, ${list.children.length}`;
}

// before the plan exists: each fetched source hangs on the ring as a dot with its HTTP status
async function fetchDot(text) {
  const code = /(\d{3})/.exec(text)?.[1] ?? '', a = -90 + 22.5 + dotN++ * 31, p = polar(a, 360, 250);
  el('path', { class: 'g-e', d: curve([CX, CY], p), style: '--c: var(--wf-ink-soft)' }, gDots);
  const g = el('g', { class: 'g-in' }, gDots);
  el('circle', { class: 'g-dot', cx: p[0], cy: p[1], r: 6 }, g);
  el('text', { class: 'g-dot-t', x: p[0], y: p[1] - 12 }, g).textContent = code;
  if (!still()) await sleep(GAP_MS);
}

// the plan: needs on an inner ring, their sources on the outer one, labels set outward
const layout = new Map(); // item -> {edge, node}
function needColor(i) { return `var(${HUES[i % HUES.length]})`; }
async function drawPlan(run) {
  const first = st.sha === null;
  st.sha = run.plan_sha;
  st.verdicts = sentVerdicts(run);
  hub(false);
  resetGraph(); layout.clear();
  const p = run.plan, list = $('#items'), n = p.needs.length;
  list.innerHTML = '';
  $('#planTitle').textContent = 'Check each source.';
  $('#planBy').textContent = run.planner === 'mcp' ? planLabel({}, p) : st.watched && first ? 'Planned by Claude just now' : 'Planned by Claude';
  $('#planNow').classList.remove('going');
  $('#planNow').textContent = 'Nothing loads until you approve it.';
  $('#trace').open = false;
  const steps = $('#traceList').children.length;
  $('#traceSum').textContent = `${st.mcp ? 'Run log' : 'How Claude planned it'}, ${steps} step${steps === 1 ? '' : 's'}`;
  show('plan', 'check', `The plan is ready. ${countable(p).length} sources to check.`);
  const fly = !still() && innerWidth > 980;
  for (const [i, need] of p.needs.entries()) {
    const c = needColor(i), a = -90 + (i + 0.5) * 360 / n, np = polar(a, 190, 140);
    const li = document.createElement('li');
    li.className = 'need', li.style.setProperty('--c', c);
    li.innerHTML = `<h2><small>${esc(need.id)}</small>${esc(nice(need.id))}</h2><div class="need-srcs">${need.sources.length ? need.sources.map(s => tagHtml(s)).join('') : '<p class="soft small">No source found for this need.</p>'}</div>`;
    list.append(li);
    requestAnimationFrame(() => li.classList.add('in'));
    if (fly) await flyTo(li.querySelector('h2'), np, c);
    el('path', { class: 'g-e ok', d: curve([CX, CY], np), style: `--c:${c}; --len:300` }, gEdges);
    const g = el('g', { class: 'g-need g-in', style: `--c:${c}` }, gNodes);
    el('circle', { cx: np[0], cy: np[1], r: 9 }, g);
    el('text', { x: np[0], y: np[1] + (np[1] > CY ? 26 : -16) }, g).textContent = nice(need.id).slice(0, 24);
    const k = need.sources.length, spread = Math.min(30, 300 / Math.max(1, n * k));
    for (const [j, s] of need.sources.entries()) {
      const sp = polar(a + (j - (k - 1) / 2) * spread, 390, 272), right = sp[0] >= CX;
      const edge = el('path', { class: 'g-e', d: curve(np, sp), style: `--c:${c}` }, gEdges);
      const sg = el('g', { class: `g-src g-in${s.counted ? '' : ' off'}`, style: `--c:${c}` }, gNodes);
      el('rect', { x: sp[0] - 6, y: sp[1] - 6, width: 12, height: 12, rx: 2 }, sg);
      const t = el('text', { x: sp[0] + (right ? 12 : -12), y: sp[1] + 4, 'text-anchor': right ? 'start' : 'end' }, sg);
      t.textContent = s.source_id.length > 26 ? `${s.source_id.slice(0, 25)}...` : s.source_id;
      layout.set(s.source_id, { edge, node: sg, len: edge.getTotalLength?.() ?? 200 });
      edge.style.setProperty('--len', layout.get(s.source_id).len.toFixed(0));
      if (fly) await sleep(GAP_MS / 2);
    }
  }
  for (const [item, v] of st.verdicts) mark(item, v, false);
  wireTags();
  foot();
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
  $('#items').innerHTML = '', $('#items').hidden = false, $('#next').hidden = true, $('#graphBox').classList.remove('done');
  $('#trace').open = true, $('#planFoot').hidden = true, $('#planBy').textContent = '';
  $('#planTitle').textContent = 'Claude is revising.';
  resetGraph();
  show('plan', 'plan', 'Claude is revising the plan.');
}

// ---------- verdicts ----------
const countable = p => p.needs.flatMap(n => n.sources).filter(s => s.counted);
const srcOf = id => st.run.plan.needs.flatMap(n => n.sources).find(s => s.source_id === id);
// the lines already posted for this plan (a reloaded page shows them as stamped)
function sentVerdicts(run) {
  const out = new Map();
  for (const l of run.approvals ?? []) if (l.plan_sha === run.plan_sha && l.kind === 'source') out.set(l.item, { decision: l.decision, note: l.note, sent: true });
  return out;
}
const STAMP = { approve: ['Approved', ''], reject: ['Set aside', 'aside'], ask: ['Asked', 'asked'] };
function tagHtml(s) {
  const verdict = s.counted ? `<div class="verdict">
      <button class="pill small dark" type="button" data-d="approve" aria-label="Approve ${esc(s.source_id)}">Approve <kbd>A</kbd></button>
      <button class="pill small" type="button" data-d="reject" aria-label="Reject ${esc(s.source_id)}">Reject <kbd>R</kbd></button>
      ${st.mcp ? '' : `<button class="pill small ghost" type="button" data-d="ask" aria-label="Ask about ${esc(s.source_id)}">Ask</button>`}</div>`
    : `<div class="verdict"><span class="stamp inline aside">Not fetched</span></div>`;
  const loads = s.mapping ? `Loads ${s.mapping.feeds_facts.join(', ') || 'no fact'} with ${s.mapping.tool}. Approve covers the source and its fields.` : 'Nothing from it is imported.';
  return `<div class="tag${s.counted ? '' : ' off'}" tabindex="0" data-item="${esc(s.source_id)}" aria-label="${esc(s.source_id)}">
    <p class="id">${esc(s.source_id)}</p>
    <p class="nm">${esc(nice(s.source_id))}</p>
    <p class="host">${esc(host(s.url))}, ${s.fetch ? `HTTP ${esc(s.fetch.status)}` : 'not fetched'}</p>
    <details><summary>Why this</summary><p>${esc(s.why_this)}</p><p>${esc(loads)}</p>
      <p class="soft small">Licence: ${esc(s.licence)}. ${/^https:\/\//.test(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">Open the source</a>` : ''}</p></details>
    ${verdict}</div>`;
}
function wireTags() {
  document.querySelectorAll('.tag:not(.off)').forEach(t => {
    t.addEventListener('click', e => { const b = e.target.closest('button[data-d]'); if (b) decide(t, b.dataset.d); });
    t.addEventListener('keydown', e => {
      if (e.target !== t || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'a' || e.key === 'A') e.preventDefault(), decide(t, 'approve');
      if (e.key === 'r' || e.key === 'R') e.preventDefault(), decide(t, 'reject');
    });
  });
}
function decide(tag, d) {
  const item = tag.dataset.item;
  if (d === 'change') { st.verdicts.delete(item); return unmark(tag); }
  if (d === 'approve') return verdict(item, { decision: 'approve', note: '' });
  if (d === 'ask' && asksLeft() < 1) return void ($('#planErr').textContent = 'No questions left on this run.');
  const row = tag.querySelector('.verdict'), was = row.innerHTML;
  row.innerHTML = `<form class="note-form"><label class="sr-only" for="n-${esc(item)}">${d === 'reject' ? 'Why not?' : 'Your question'}</label>
    <input id="n-${esc(item)}" maxlength="200" placeholder="${d === 'reject' ? 'Why not?' : 'Your question'}" autocomplete="off" required>
    <button class="pill small dark" type="submit">${d === 'reject' ? 'Reject' : 'Ask'}</button></form>`;
  const f = row.querySelector('form'), input = f.querySelector('input');
  input.focus();
  input.addEventListener('keydown', e => { if (e.key === 'Escape') { row.innerHTML = was; tag.focus(); } });
  f.addEventListener('submit', e => {
    e.preventDefault();
    const note = input.value.trim();
    if (!note) return input.focus();
    verdict(item, { decision: d, note });
  });
}
function verdict(item, v) {
  st.verdicts.set(item, v);
  mark(item, v, true);
  foot();
  const next = [...document.querySelectorAll('.tag:not(.off)')].find(t => !st.verdicts.has(t.dataset.item));
  const go = next ?? $('#loadBtn');
  setTimeout(() => { go.focus({ preventScroll: true }); go.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' }); }, still() ? 0 : 420);
}
function mark(item, v, now) {
  const tag = document.querySelector(`.tag[data-item="${CSS.escape(item)}"]`), at = layout.get(item);
  if (!tag) return;
  const [word, cls] = STAMP[v.decision];
  tag.querySelector('.stamp:not(.inline)')?.remove();
  tag.insertAdjacentHTML('beforeend', `<span class="stamp ${cls}" aria-hidden="true">${word}</span>`);
  tag.querySelector('.verdict').innerHTML = `${v.note ? `<p class="said">"${esc(v.note)}"</p>` : '<span class="what"></span>'}
    ${v.sent ? '<span class="what">Sent</span>' : '<button class="pill small ghost" type="button" data-d="change">Change</button>'}`;
  tag.setAttribute('aria-label', `${item}: ${word}`);
  if (now && !still()) { tag.classList.remove('thud'); void tag.offsetWidth; tag.classList.add('thud'); }
  if (at) {
    at.edge.classList.toggle('ok', v.decision === 'approve'), at.edge.classList.toggle('no', v.decision === 'reject');
    at.node.classList.toggle('no', v.decision === 'reject');
    at.node.querySelector('rect').style.fill = v.decision === 'approve' ? 'var(--c)' : '';
  }
}
function unmark(tag) {
  const item = tag.dataset.item, at = layout.get(item);
  tag.outerHTML = tagHtml(srcOf(item));
  if (at) at.edge.classList.remove('ok', 'no', 'pulse'), at.node.classList.remove('no'), at.node.querySelector('rect').style.fill = '';
  wireTags(); foot();
  document.querySelector(`.tag[data-item="${CSS.escape(item)}"]`)?.focus();
}
const asksLeft = () => (st.run.left?.asks ?? 0) - [...st.verdicts.values()].filter(v => v.decision === 'ask' && !v.sent).length;

function foot() {
  const all = countable(st.run.plan), judged = all.filter(s => st.verdicts.has(s.source_id)).length;
  const approved = all.filter(s => st.verdicts.get(s.source_id)?.decision === 'approve' && s.mapping).length;
  const done = judged === all.length && all.length > 0, was = $('#loadBtn').classList.contains('red');
  $('#planFoot').hidden = false;
  $('#judged').textContent = `${judged} of ${all.length} judged`;
  $('#loadBtn').disabled = approved === 0;
  $('#loadBtn').classList.toggle('red', done && approved > 0);
  $('#humanApprove').hidden = !st.mcp;
  const notes = [...st.verdicts.values()].some(v => v.decision !== 'approve');
  $('#reviseBtn').hidden = st.mcp || !notes || (st.run.left?.revises ?? 0) < 1;
  if (done && !was && approved > 0 && !still()) pulse();
}
// the last verdict: every approved edge pulses once, from the centre outward
function pulse() {
  [...layout.values()].filter(l => l.edge.classList.contains('ok'))
    .forEach((l, i) => { l.edge.style.setProperty('--d', `${0.5 + i * 0.08}s`); l.edge.classList.remove('pulse'); void l.edge.getBBox(); l.edge.classList.add('pulse'); });
}

$('#loadBtn').addEventListener('click', () => send('approve'));
$('#reviseBtn').addEventListener('click', () => send('revise'));
async function send(next) {
  const err = $('#planErr');
  err.textContent = '';
  if (st.mcp && !token()) { err.textContent = 'Finish the human check first.'; return; }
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
    if (r.body.state === 'approved') return showLoad();
    st.events = 0; // a revise pass: watch it from the top
    return startPolling();
  }
  foot();
  if (r.status === 409 && r.body.error === CHANGED) {
    err.textContent = CHANGED;
    st.sha = null;
    const g = await api('GET', `/api/runs/${st.id}`);
    if (g.status === 200) { await paint(g.body); $('#planErr').textContent = CHANGED; }
    return;
  }
  if (r.status === 401 && !st.mcp) return backToGate(BAD_CODE);
  err.textContent = r.body.error ?? 'Your verdicts were not sent. Try again.';
}

// ---------- after approval ----------
async function showLoad() {
  clearTimeout(st.timer);
  const run = st.run;
  if (!run?.plan) return fail('This run is past approval.');
  if (st.sha !== run.plan_sha) await drawPlan(run); // opened after approval: draw the plan with its stamps
  const ok = countable(run.plan).filter(s => (st.verdicts.get(s.source_id)?.decision ?? latest(run, s.source_id)) === 'approve').length;
  $('#planTitle').textContent = st.mcp ? 'Approved. Your AI client can continue.' : 'Approved.';
  $('#planNow').textContent = `${ok} source${ok === 1 ? '' : 's'} approved. Only these load.`;
  $('#planFoot').hidden = true, $('#items').hidden = true;
  $('#graphBox').classList.add('done');
  $('#next').hidden = false;
  show('plan', 'load', `${ok} sources approved.`);
  $('#nextLine').textContent = await loadGraph();
}
const latest = (run, item) => (run.approvals ?? []).filter(l => l.item === item && l.kind === 'source').at(-1)?.decision;

// Task 58 hook: the graph route will load the approved sources into Relate and run the checks. Until it answers, the page
// says what is true (approvals saved, loading not open) and claims nothing else.
async function loadGraph() {
  const r = await api('GET', `/api/runs/${st.id}/graph`);
  if (r.status === 200) return 'Loading into Relate. Checks run next.';
  if (r.status === 501) return 'Your approvals are saved. Loading into Relate opens soon.';
  return r.body.error ?? 'Your approvals are saved.';
}

// ---------- use your own Claude ----------
const MCP_URL = `${APP_ORIGIN}/mcp`;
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
document.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($(`#${b.dataset.copy}`).textContent);
    b.textContent = 'Copied';
    $('#shake').classList.add('on');
    $('#shakeLine').textContent = 'Copied. Paste it, then ask your Claude to plan a food page.';
  } catch {
    b.textContent = 'Select and copy';
  }
  setTimeout(() => { b.textContent = 'Copy'; }, 2400);
}));

// ---------- sample run (?mock=1): the food-001 plan from tests/fixtures, replayed with its real ledger numbers ----------
const STALE = new URLSearchParams(location.search).get('stale') === '1';
const M = { t0: 0, plan: null, approvals: [], state: 'new', sha: 'sample-plan-1', revised: false };
async function mock(method, path, body) {
  await sleep(200);
  if (!M.plan) {
    try { M.plan = await (await fetch(new URL('../../tests/fixtures/food-001/plan.json', import.meta.url))).json(); }
    catch { return { status: 0, body: { error: 'The sample run needs the server started from the repo root.' } }; }
  }
  const mcp = Boolean(st.key), plan = mcp ? relabel(M.plan) : M.plan;
  if (method === 'POST' && path === '/api/runs') { M.t0 = Date.now(), M.brief = body.brief; return { status: 201, body: { id: '0a5a0a5a-0000-4000-8000-000000000001' } }; }
  if (path.endsWith('/graph')) return { status: 501, body: { error: 'The hosted graph is not ready yet.' } };
  if (path.endsWith('/approvals')) {
    if (STALE && M.sha === 'sample-plan-1') M.sha = 'sample-plan-2'; // &stale=1: the plan changes under the first post
    if (body.plan_sha !== M.sha) return { status: 409, body: { error: CHANGED } };
    M.approvals.push(...body.decisions.map(d => ({ ...d, by: 'owner', plan_sha: M.sha })));
    if (body.next === 'approve') M.state = 'approved';
    if (body.next === 'revise') M.t0 = Date.now(), M.revised = true, M.sha = 'sample-plan-2';
    return { status: 200, body: { ok: true, state: M.state === 'approved' ? 'approved' : body.next === 'revise' ? 'planning' : 'planned', added: body.decisions.length } };
  }
  const t = (Date.now() - (M.t0 || Date.now())) / 1000, fetches = plan.needs.flatMap(n => n.sources).filter(s => s.fetch);
  const evs = [[0, 'new', 'Run created.', 0], [0.5, 'plan', M.revised ? 'Revising the plan with your notes.' : 'Planning started.', 0],
    [1.5, 'plan.needs', 'Asking claude-opus-5-5 (plan.needs).', 0.758576], [6, null, null, 0.094276],
    ...fetches.map((s, i) => [6.5 + i * 0.9, 'fetch', `Fetched a source: ${s.fetch.status}.`, 0.094276]),
    [7 + fetches.length * 0.9, 'plan.mapping', 'Asking claude-sonnet-5-5 (plan.mapping).', 0.094276 + 0.37879],
    [12 + fetches.length * 0.9, null, null, 0.145072]].map(e => [...e, new Date((M.t0 || Date.now()) + e[0] * 1000).toISOString()]);
  const done = mcp || t > 13 + fetches.length * 0.9, seen = evs.filter(e => e[0] <= t);
  const events = mcp ? [{ step: 'planned', text: 'The plan is ready.' }] : [...seen.filter(e => e[1]).map(([, step, text, , at]) => ({ step, text, at })),
    ...(done ? [{ step: 'planned', text: 'The plan is ready.' }] : [])];
  const state = M.state === 'approved' ? 'approved' : done ? 'planned' : t < 0.5 ? 'new' : 'planning';
  return { status: 200, body: { id: '0a5a0a5a-0000-4000-8000-000000000001', planner: mcp ? 'mcp' : 'hosted', state, events,
    started_at: new Date(M.t0 || Date.now()).toISOString(), cost_usd: mcp ? 0 : seen.at(-1)?.[3] ?? 0, brief: M.brief ?? { domain: 'food', market: 'US', sells: 'snack bars', note: '' },
    plan: done ? plan : null, plan_sha: done ? M.sha : null, approvals: M.approvals,
    left: mcp ? { asks: 3, fetches: 18, submits: 3 } : { revises: M.revised ? 0 : 1, asks: 3 } } };
}
const relabel = p => JSON.parse(JSON.stringify(p).replaceAll('"proposed_by":"claude"', '"proposed_by":"client"'));

// ---------- start ----------
if (MOCK) $('#sample').hidden = false;
if (st.mcp) document.querySelectorAll('#rail [data-s=gate], #rail [data-s=brief]').forEach(li => li.remove()); // the client wrote the brief
resetGraph();
if (st.mcp) startPolling();
else {
  renderHuman($('#humanGate'));
  show('gate', 'gate');
  if (st.id) $('#gateTitle').textContent = 'Have a code? Your run is waiting.';
}

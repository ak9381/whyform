// decide.js: the one popup every approve moment opens, and the decision tray that keeps the trail of what was decided.
// Used by app.html and studio.html. The trail is kept in this browser only (localStorage, one list per page, and per run
// on app.html). Nothing
// here sends, uploads or approves anything by itself: a page calls popup() to ask, and tray.add() once a person answered.
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const WORD = { approve: 'Approved', reject: 'Set aside', ask: 'Asked', use: 'Pointed elsewhere' };
export const MAX = 200;
const X = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const TRAY = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13l2.5-8h11L20 13v6H4z"/><path d="M4 13h5a3 3 0 0 0 6 0h5"/></svg>';

// ---------- the trail: pure ----------
const valid = e => Boolean(e && typeof e.id === 'string' && typeof e.what === 'string' && WORD[e.decision] && !Number.isNaN(Date.parse(e.at)));
// Newest first. An entry with an id already in the trail (a recorded decision read again on reload) is not added twice.
export const trailAdd = (list, e) => (!valid(e) || list.some(x => x.id === e.id) ? list : [e, ...list].slice(0, MAX));
export function trailLoad(store, key) {
  try { const l = JSON.parse(store.getItem(key)); return Array.isArray(l) ? l.filter(valid).slice(0, MAX) : []; } catch { return []; }
}
// The trails this page kept under its other keys: earlier runs ("app.<run id>") and the list from before trails were
// per run ("app"). Read-only, newest first. Nothing is moved or deleted.
export function trailEarlier(store, key) {
  const base = `wf.decisions.${key.split('.')[0]}`, K = `wf.decisions.${key}`;
  let keys = [];
  try { keys = Object.keys(store).filter(k => k !== K && (k === base || k.startsWith(`${base}.`))); } catch { /* storage blocked */ }
  return keys.flatMap(k => trailLoad(store, k)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, MAX);
}
export const when = (iso, locale) => new Date(iso).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); // the reader's own time zone
export const whoLine = (e, locale) => [e.who, e.tag, when(e.at, locale)].filter(Boolean).join(' · ');
export const pathHtml = p => (p?.length ? `<span class="dc-path" role="img" aria-label="Path: ${esc(p.join(', then '))}">${p.map(x => `<span>${esc(x)}</span>`).join('<i aria-hidden="true">→</i>')}</span>` : '');
export const diffHtml = (before, after) => `<span class="dc-diff"><del>${esc(before)}</del><ins>${esc(after)}</ins></span>`;
export const rowHtml = e => `<li><button type="button" class="dt-row" data-id="${esc(e.id)}"><i class="dt-dot ${e.decision}" aria-hidden="true"></i><span class="dt-what">${esc(e.what)}</span><span class="dt-dec ${e.decision}">${WORD[e.decision]}</span><span class="dt-meta">${esc(whoLine(e))}</span>${pathHtml(e.path)}</button></li>`;
// What an entry opens again, read-only: the decision, what changed, the note, the reason path, who and when, and where it went.
export const detailHtml = e => `<p class="dc-stamp ${e.decision}">${WORD[e.decision]}</p>${e.before ? diffHtml(e.before, e.after) : ''}${e.note ? `<p class="dc-said">${esc(e.note)}</p>` : ''}${pathHtml(e.path)}
  <p class="dc-meta">${esc(whoLine(e))}</p>${e.where ? `<p class="dc-meta">${esc(e.where)}</p>` : ''}`;
// What a screen reader hears once a decision is in the tray: the decision and the tray's count (added: how many went in at once).
export const sayLine = (e, added, n) => `${added > 1 ? `${added} decisions added` : `${WORD[e.decision]}: ${e.what}`}. ${n} decision${n === 1 ? '' : 's'} in the tray.`;

// ---------- the popup: one native modal <dialog>, so focus stays inside it and Esc closes it ----------
let dlg = null, cur = null;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function box() {
  if (dlg) return dlg;
  dlg = document.createElement('dialog');
  dlg.className = 'dc'; dlg.setAttribute('aria-labelledby', 'dcTitle'); dlg.setAttribute('aria-describedby', 'dcBody');
  dlg.innerHTML = '<p class="sr-only dc-live" role="status"></p>'; // kept across popups: the page behind a modal is inert, so a decision is announced from in here
  document.body.append(dlg);
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); }); // the dimmed page around the box
  dlg.addEventListener('close', () => { if (dlg.open) return; dlg.firstChild.textContent = ''; const c = cur; cur = null; c?.onClose?.(); }); // the event comes a task late: a popup opened since is not this one
  dlg.addEventListener('keydown', e => { // a letter on its button, as the cards had: A approves, S sets aside
    if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1 || e.target.matches('input, textarea')) return;
    const b = [...dlg.querySelectorAll('.dc-acts button[data-key]')].find(x => x.dataset.key.includes(e.key.toLowerCase()) && !x.disabled);
    if (b) { e.preventDefault(); e.stopPropagation(); b.click(); } // stopped here: the click can replace the button, and a page's own key listener would then see a key from outside any popup
  });
  return dlg;
}
// spec: { kicker, title, html, actions: [{ id, label, cls, key, pressed, disabled, ask, url }], onPick(id, note, fromRect), onClose }
// An action with `ask` takes a note first, typed in the popup. onPick may throw: its message shows and the popup stays.
// onPick may call popup() again (the next item in a queue): the same box shows it without closing.
export function popup(spec) {
  const d = box(), acts = spec.actions;
  cur = spec;
  d.querySelector('.dc-box')?.remove();
  d.insertAdjacentHTML('beforeend', `<div class="dc-box"><button type="button" class="dc-x" aria-label="Close">${X}</button>
    ${spec.kicker ? `<p class="dc-kicker">${esc(spec.kicker)}</p>` : ''}<h2 class="dc-title" id="dcTitle" tabindex="-1">${esc(spec.title)}</h2>
    <div class="dc-body" id="dcBody">${spec.html ?? ''}</div>
    <p class="dc-err" role="alert"></p>
    <div class="dc-acts">${acts.map((a, i) => `<button type="button" class="pill ${a.cls ?? ''}" data-i="${i}"${a.key ? ` data-key="${a.key}"` : ''}${a.pressed === undefined ? '' : ` aria-pressed="${a.pressed}"`}${a.disabled ? ' disabled' : ''}>${esc(a.label)}${a.key ? ` <kbd aria-hidden="true">${a.key[0].toUpperCase()}</kbd>` : ''}</button>`).join('')}</div></div>`);
  d.querySelector('.dc-x').onclick = () => d.close();
  d.querySelectorAll('.dc-acts button').forEach(b => { b.onclick = () => { const a = acts[b.dataset.i]; if (a.ask) note(spec, a); else pick(spec, a, '', b); }; });
  if (!d.open) d.showModal();
  (d.querySelector('.dc-acts button:not([disabled])') ?? d.querySelector('.dc-title')).focus();
}
function note(spec, a) {
  const acts = dlg.querySelector('.dc-acts');
  acts.innerHTML = `<form class="dc-note" novalidate><label class="sr-only" for="dcNote">${esc(a.ask)}</label>
    <textarea id="dcNote" rows="1" ${a.url ? 'inputmode="url" placeholder="https://"' : `placeholder="${esc(a.ask)}"`} maxlength="200" autocomplete="off" required></textarea>
    <button class="pill dark" type="submit">${esc(a.label)}</button> <button class="pill ghost" type="button">Back</button></form>`;
  const f = acts.firstChild, input = f.querySelector('textarea'); // a textarea, so a long reason wraps and stays in view on a narrow screen
  input.focus();
  input.oninput = () => { input.style.height = 'auto'; input.style.height = `${input.scrollHeight + 2}px`; }; // grows with its text (+2: the border)
  f.onsubmit = e => { e.preventDefault(); const v = input.value.replace(/\s+/g, ' ').trim(); if (v) pick(spec, a, v, f.querySelector('[type=submit]')); else input.focus(); };
  f.querySelector('[type=button]').onclick = () => popup(spec);
  input.onkeydown = e => {
    if (e.key === 'Escape') { e.preventDefault(); popup(spec); } // Esc leaves the note first, then the popup
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); f.requestSubmit(); } // one line of text: Enter sends, as the input did
  };
}
function pick(spec, a, text, btn) {
  const from = btn.getBoundingClientRect();
  cur = null;
  try { spec.onPick(a.id, text, from); } catch (err) { cur = spec; dlg.querySelector('.dc-err').textContent = err.message; return; }
  if (!cur) dlg.close();
}

// The small fly-to: a dot from the pressed button to the tray, in the top layer so it passes over an open popup.
function fly(from, to, cls) {
  const bump = () => { to.classList.remove('bump'); void to.offsetWidth; to.classList.add('bump'); };
  if (!from || still() || !to.animate) return bump();
  const b = to.getBoundingClientRect(), dot = document.createElement('i');
  dot.className = `dc-fly ${cls}`; dot.setAttribute('popover', 'manual'); dot.setAttribute('aria-hidden', 'true');
  document.body.append(dot);
  try { dot.showPopover(); } catch { /* no popover: the dot flies under an open popup */ }
  const at = (x, y, s) => ({ transform: `translate(${x}px, ${y}px) scale(${s})` });
  const [x0, y0, x1, y1] = [from.left + from.width / 2, from.top + from.height / 2, b.left + b.width / 2, b.top + b.height / 2];
  dot.animate([at(x0, y0, 1), at((x0 + x1) / 2, Math.min(y0, y1) - 40, 1.5), at(x1, y1, 0.5)], { duration: 520, easing: 'cubic-bezier(.4, 0, .2, 1)' })
    .onfinish = () => { dot.remove(); bump(); };
}

// ---------- the tray: a button with a count in the page chrome, and a drawer with the trail ----------
// key: one list per page. keep: false leaves storage alone (the studio's demo mode). Returns { add(entry, fromRect), list(),
// rekey(key) }: rekey moves the tray to another list (app.html: one per run), and the drawer lists the others below it.
export function tray({ key, mount, keep = true, store = globalThis.localStorage }) {
  let K = `wf.decisions.${key}`;
  let list = keep ? trailLoad(store, K) : [], old = [], armed = false, added = 0, timer = 0;
  const btn = document.createElement('button'), drawer = document.createElement('dialog'), live = document.createElement('p');
  live.className = 'sr-only'; live.setAttribute('role', 'status');
  btn.type = 'button'; btn.className = 'pill small ghost dt-btn'; btn.setAttribute('aria-haspopup', 'dialog');
  drawer.className = 'dt'; drawer.setAttribute('aria-labelledby', 'dtTitle');
  mount.append(btn); document.body.append(drawer, live);
  const save = () => { if (keep) try { store.setItem(K, JSON.stringify(list)); } catch { /* storage blocked: the trail lasts until the page closes */ } };
  const paint = () => {
    const n = list.length;
    old = keep ? trailEarlier(store, key) : [];
    btn.innerHTML = `${TRAY}<span class="dt-w">Decisions</span><b class="dt-n">${n}</b>`;
    btn.setAttribute('aria-label', `Decision tray, ${n} decision${n === 1 ? '' : 's'}`);
    drawer.innerHTML = `<div class="dt-head"><h2 id="dtTitle" tabindex="-1">Decision trail</h2><button type="button" class="dc-x" aria-label="Close">${X}</button></div>
      <p class="dt-kept">${keep ? 'Kept in this browser. Nothing is sent.' : 'Kept until this page closes. Nothing is sent.'}</p>
      ${n ? `<ol class="dt-list">${list.map(rowHtml).join('')}</ol><p class="dt-foot"><button type="button" class="pill small ghost" data-clear>${armed ? `Clear ${n}?` : 'Clear'}</button></p>` : '<p class="dt-empty">No decisions yet.</p>'}
      ${old.length ? `<details class="dt-old"><summary>Earlier runs in this browser (${old.length})</summary><ol class="dt-list">${old.map(rowHtml).join('')}</ol></details>` : ''}`;
  };
  btn.onclick = () => { armed = false; paint(); drawer.showModal(); drawer.querySelector('h2').focus(); };
  drawer.addEventListener('click', e => {
    if (e.target === drawer || e.target.closest('.dc-x')) return drawer.close();
    if (e.target.closest('[data-clear]')) { // two presses: the first asks, in the button itself
      if (armed) list = [], save();
      armed = !armed; paint();
      (drawer.querySelector('[data-clear]') ?? drawer.querySelector('h2')).focus();
      return;
    }
    const row = e.target.closest('.dt-row'), entry = row && [...list, ...old].find(x => x.id === row.dataset.id);
    if (entry) popup({ kicker: entry.kicker, title: entry.what, html: detailHtml(entry), actions: [{ id: 'close', label: 'Close' }], onPick() {} }); // over the drawer; closing it lands back on the row
  });
  paint();
  return {
    list: () => list,
    rekey(k) { key = k; K = `wf.decisions.${k}`; list = keep ? trailLoad(store, K) : []; armed = false; paint(); },
    add(e, from) {
      const next = trailAdd(list, { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, who: 'You', at: new Date().toISOString(), ...e });
      if (next === list) return;
      list = next; save(); paint();
      fly(from, btn, e.decision);
      added++; clearTimeout(timer); // said once the popup has moved on or closed: in the popup while it is open, else on the page
      timer = setTimeout(() => { (dlg?.open ? dlg.firstChild : live).textContent = sayLine(e, added, list.length); added = 0; }, 60);
    },
  };
}

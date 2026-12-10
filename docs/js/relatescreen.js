// The Relate screen: one log of every statement of this tab, beside one of two drawings (lenses). Page: the sections
// Claude picked, as pictures that open into their components. Recipe: what Relate returned for the demo product.
import { onShow, P, V, SWAP, BACK, pulse, design } from './show.js';
import { COUNT, RELATE, fmtMs } from './hood.js';
import { barHeight } from './pulse.js';
import { readScene, merge, ROUTE, REACH, COLORS, OTHER, keysOf, touched, drawResult, mark } from './resultgraph.js';
import { readPicks, readSection, pickedChip, pickedTitle, REF_COLORS, FIELD, want } from './refgraph.js';
import { W, H, drawPicks, drawField, openSection, closeSection, keysFor as partKeys, keyShape, markAll } from './refview.js';

const num = v => Number(v).toLocaleString('en-US');
export const strip = (counts, pulse) => [num(counts.nodes), num(counts.rels), num(pulse.total), fmtMs(pulse.last)];
export const logText = t => String(t).replace(/\s+/g, ' ').trim();
const MILK = 'en:milk', LINES = 80, APART = 140; // APART: the wait between two log lines in the Page lens

if (typeof document !== 'undefined') {
  const $ = s => document.querySelector(s), outs = [...document.querySelectorAll('#relStrip output')];
  const btn = $('#relSwap'), sec = $('[data-screen="hood"]'), svg = $('#relGraph'), log = $('#relLog'), key = $('#relKey');
  const ref = $('#refGraph'), refKey = $('#refKey'), why = $('#relWhy'), [pageBtn, recipeBtn] = document.querySelectorAll('#relLens button');
  const pageOnly = [ref, refKey, why, ...document.querySelectorAll('.sh-rel .rv-only')], still = matchMedia('(prefers-reduced-motion: reduce)');
  const barOf = new WeakMap(); // log line -> its statement
  let show = null;
  const first = wf => {
    let counts, scene = { nodes: [], rels: [] }, swapped = false, wrote = 0, timer = 0, raf = 0;
    let lens = null, page = null, open = null, field = false; // page: what readPicks returned; open: the pick that is open
    const vis = () => (lens === 'page' ? ref : svg); // the drawing on screen
    const marks = { route: new Set(), hit: new Set() }, queue = []; // queue: statements (and drawings) waiting to be shown, in the order they ran
    // A line lights what its statement returned when this screen ran it, and otherwise the drawn nodes its parameters name.
    const keysFor = bar => bar.touch ?? touched(scene, bar.params);
    const line = bar => {
      const li = document.createElement('li'), code = document.createElement('code'), ms = document.createElement('span');
      li.tabIndex = 0; li.title = bar.text.trim(); li.style.setProperty('--w', `${barHeight(bar.ms, 100)}%`);
      if (bar.mark) li.dataset.mark = bar.mark;
      code.textContent = logText(bar.text); ms.textContent = `${fmtMs(bar.ms)} ms`;
      li.append(code, ms); barOf.set(li, bar);
      return li;
    };
    // The big ms is the last statement that was not a count: counts are bookkeeping.
    const paint = () => { if (counts) strip(counts, { total: pulse.total, last: pulse.bars.findLast(b => b.text !== COUNT)?.ms ?? pulse.last }).forEach((t, i) => { outs[i].textContent = t; }); };
    const draw = () => { // the key first: on a phone it sits under the drawing, so its rows set the drawing's height
      key.replaceChildren(...[...new Set(scene.nodes.map(n => n.labels[0]))].sort().map(l => {
        const li = document.createElement('li'); li.textContent = l; li.style.setProperty('--c', COLORS[l] ?? OTHER); return li;
      }));
      drawResult(svg, scene, { marks, names: [P] });
    };
    // One statement at a time, so the eye can follow: its line joins the log and its nodes ping. A burst is shown in about a second.
    // A route line that arrives after an undo marks nothing.
    const step = () => {
      timer = 0;
      const it = queue.shift();
      if (typeof it === 'function') it(); else if (it) {
        log.prepend(line(it));
        while (log.children.length > LINES) log.lastChild.remove();
        const keys = keysFor(it);
        if (it.mark && swapped) { for (const k of keys) marks[it.mark].add(k); mark(svg, keys, it.mark); }
        const on = vis();
        mark(on, keys, 'ping');
        setTimeout(() => mark(on, keys, 'ping', false), 800);
        paint();
      }
      if (queue.length) timer = setTimeout(step, lens === 'page' && !still.matches ? APART : Math.max(8, Math.min(40, 700 / queue.length)));
    };
    const go = () => { if (!timer && queue.length) timer = setTimeout(step, 0); };
    pulse.onAdd = q => {
      if (sec.hidden) return; // a show reads the log again
      queue.push(pulse.bars.at(-1)); go();
      // a write (the swap, its undo) changes the counts: read them again once the writes pause
      if (q.stats && Object.values(q.stats).some(Boolean)) { clearTimeout(wrote); wrote = setTimeout(count, 250); }
    };
    const count = () => { counts = wf.act('count', () => wf.query(COUNT)[0]); };
    // The graph is read again: the scene's statements, and after a swap the route and what it reaches. Each statement's
    // line keeps its own result graph (touch); the new drawing is queued ahead of those lines, so they light dots that exist.
    const scan = () => {
      const at = queue.length;
      const parts = wf.act('graph view', () => readScene(wf, { p: P, v: V }));
      pulse.bars.slice(-parts.length).forEach((b, i) => { b.touch = keysOf(parts[i]); });
      if (swapped) wf.act('impact walk', () => [[ROUTE, 'route'], [REACH, 'hit']].forEach(([q, m]) => {
        const g = wf.graphOf(q, { p: P, ing: SWAP.with, a: MILK });
        Object.assign(pulse.bars.at(-1), { touch: keysOf(g), mark: m });
        parts.push(g);
      }));
      scene = merge(parts);
      queue.splice(at, 0, draw); go();
    };
    // ---------- the Page lens ----------
    // The svg scales a fixed box; --u scales its text back up, so names stay 14px on a projector.
    const fit = () => { const s = Math.min(ref.clientWidth / W, ref.clientHeight / H); if (s > 0) ref.style.setProperty('--u', Math.min(1.5, 1 / s).toFixed(3)); };
    const shut = () => { open = null; closeSection(ref); };
    // Opening always asks Relate again: five statements, each with its own result graph to light.
    const openPick = p => {
      if (open === p) return shut();
      const detail = wf.act('open section', () => readSection(wf, p.id)), sets = partKeys(detail);
      pulse.bars.slice(-sets.length).forEach((b, i) => { b.touch = sets[i]; });
      open = detail.section ? p : null;
      openSection(ref, p, detail);
    };
    // The picks are read on every show; the tiles are drawn again only when the picks changed.
    const readPage = () => {
      const got = wf.act('picks', () => readPicks(wf));
      pulse.bars.slice(-5).forEach((b, i) => { if (got.graphs[i]) b.touch = keysOf(got.graphs[i]); }); // the fifth is the count: it returns no graph
      if (page && got.picks.map(p => p.key).join() === page.picks.map(p => p.key).join()) return;
      page = got; open = null;
      pageBtn.disabled = !page.picks.length;
      if (!page.picks.length) return;
      $('#relN').textContent = `${page.picks.length} of ${page.n.toLocaleString('en-US')} sections`;
      $('#relBy').textContent = pickedChip(page.run); $('#relBy').title = pickedTitle(page.run);
      refKey.replaceChildren(...Object.keys(REF_COLORS).map(l => { const li = document.createElement('li'); li.append(keyShape(l), l); return li; }));
      drawPicks(ref, page.picks, { run: page.run, onOpen: i => openPick(page.picks[i]), onWhy: p => { why.textContent = p ? p.why : ''; } });
      if (!field) { // once per page load: every broken-down section, as one faint path
        field = true;
        const all = wf.act('field', () => wf.graphOf(FIELD));
        pulse.bars.at(-1).touch = new Set(['field']);
        drawField(ref, all.nodes.length);
      }
    };
    // The lens hides one drawing and shows the other; neither is drawn again, and the log stays. Recipe is read again on each switch to it.
    const setLens = to => {
      if (to === lens || (to === 'page' && !page?.picks.length)) return;
      unlight();
      lens = to;
      // by attribute: an svg element has no hidden property. No "picked by" chip unless a real run picked.
      for (const e of pageOnly) e.toggleAttribute('hidden', to !== 'page' || (e.id === 'relBy' && !e.textContent));
      for (const e of [svg, key, btn]) e.toggleAttribute('hidden', to === 'page');
      pageBtn.setAttribute('aria-pressed', to === 'page'); recipeBtn.setAttribute('aria-pressed', to === 'recipe');
      if (to === 'recipe') scan(); else fit();
    };
    pageBtn.addEventListener('click', () => setLens('page')); recipeBtn.addEventListener('click', () => setLens('recipe'));
    addEventListener('keydown', e => {
      if (sec.hidden || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select')) return;
      if (e.key === 'Escape') { if (lens === 'page' && open) shut(); } else if (/^p$/i.test(e.key)) setLens('page'); else if (/^r$/i.test(e.key)) setLens('recipe');
    });

    btn.addEventListener('click', () => {
      if (swapped) {
        wf.act('undo', () => wf.edit(P, BACK));
        marks.route.clear(); marks.hit.clear();
        design?.refresh({ changed: new Set(), old: {} });
      } else {
        const { old, res } = wf.act('swap pea for whey', () => ({ old: wf.lines(P), res: wf.edit(P, SWAP) }));
        design?.refresh({ changed: new Set(res.lines.map(l => l.claim)), old }); // the Design page shows the swapped facts, and keeps them through a drag
      }
      swapped = !swapped;
      btn.textContent = swapped ? 'Undo' : 'Swap pea for whey';
      scan();
    });
    // Hover or focus a line: what it touched stays, the rest of the graph steps back.
    const unlight = () => { for (const g of [svg, ref]) { g.classList.remove('dim'); for (const e of g.querySelectorAll('.lit')) e.classList.remove('lit'); } };
    const light = e => {
      const bar = barOf.get(e.target.closest('li'));
      if (!bar) return;
      unlight();
      const on = vis();
      on.classList.toggle('dim', markAll(on, keysFor(bar), 'lit') > 0); // the rest steps back only when this lens drew something of it
    };
    log.addEventListener('pointerover', light); log.addEventListener('focusin', light);
    log.addEventListener('pointerleave', unlight); log.addEventListener('focusout', unlight);
    log.addEventListener('keydown', e => {
      const to = { ArrowDown: 'nextElementSibling', ArrowUp: 'previousElementSibling' }[e.key];
      if (to && e.target[to]) { e.preventDefault(); e.target[to].focus(); }
    });
    addEventListener('resize', () => { if (!sec.hidden) { cancelAnimationFrame(raf); raf = requestAnimationFrame(lens === 'page' ? fit : draw); } });
    $('#relVer').textContent = RELATE;
    btn.disabled = false;
    // Every show: the log as the tab has it (other screens ran statements meanwhile), then the counts and the graph, read again.
    show = () => {
      clearTimeout(timer); timer = 0; queue.length = 0;
      log.replaceChildren(...pulse.bars.slice(-LINES).reverse().map(line));
      count(); readPage();
      if (!lens) setLens(page.picks.length ? 'page' : 'recipe'); else if (lens === 'recipe') scan();
      const p = want.section && page.picks.find(x => x.id === want.section); // Build asked for one section to be open
      want.section = null;
      if (p) { setLens('page'); if (open !== p) openPick(p); }
      paint();
    };
    show();
  };
  onShow('hood', Object.assign(first, { again: () => show?.() }));
}

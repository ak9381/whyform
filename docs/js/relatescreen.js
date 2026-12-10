// The Relate screen: one of two drawings (lenses) over a folded log of every statement of this tab. Graph: the whole
// graph on a canvas, the sections Claude picked as pictures that open into their parts. Recipe: what Relate returned for the demo product.
import { onShow, P, V, SWAP, BACK, pulse, design } from './show.js';
import { COUNT, RELATE, fmtMs } from './hood.js';
import { barHeight } from './pulse.js';
import { readScene, merge, ROUTE, REACH, COLORS, OTHER, keysOf, touched, drawResult, mark } from './resultgraph.js';
import { readPicks, readSection, pickedChip, pickedTitle, want } from './refgraph.js';
import { readWhole, mountCanvas } from './relatecanvas.js';

const num = v => Number(v).toLocaleString('en-US');
export const strip = (counts, pulse) => [num(counts.nodes), num(counts.rels), num(pulse.total), fmtMs(pulse.last)];
export const logText = t => String(t).replace(/\s+/g, ' ').trim();
const MILK = 'en:milk', LINES = 80;

if (typeof document !== 'undefined') {
  const $ = s => document.querySelector(s), outs = [...document.querySelectorAll('#relStrip output')];
  const btn = $('#relSwap'), sec = $('[data-screen="hood"]'), svg = $('#relGraph'), log = $('#relLog'), key = $('#relKey');
  const box = $('#relCanvas'), [graphBtn, recipeBtn] = document.querySelectorAll('#relLens button'), [lastText, lastMs] = $('#relLast').children;
  const barOf = new WeakMap(); // log line -> its statement
  let show = null;
  const first = wf => {
    let counts, scene = { nodes: [], rels: [] }, swapped = false, wrote = 0, timer = 0, raf = 0;
    let lens = null, page = null, canvas = null, stale = true, shots = null; // page: what readPicks returned; stale: the canvas has not read the graph since a write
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
    const latest = bar => { lastText.textContent = bar ? logText(bar.text) : ''; lastMs.textContent = bar ? `${fmtMs(bar.ms)} ms` : ''; }; // the folded log shows its newest line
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
        mark(svg, keys, 'ping');
        setTimeout(() => mark(svg, keys, 'ping', false), 800);
        latest(it); paint();
      }
      if (queue.length) timer = setTimeout(step, Math.max(8, Math.min(40, 700 / queue.length)));
    };
    const go = () => { if (!timer && queue.length) timer = setTimeout(step, 0); };
    pulse.onAdd = q => {
      if (sec.hidden) return; // a show reads the log again
      queue.push(pulse.bars.at(-1)); go();
      // a write (the swap, its undo) changes the counts: read them again once the writes pause
      if (q.stats && Object.values(q.stats).some(Boolean)) { stale = true; clearTimeout(wrote); wrote = setTimeout(count, 250); }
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
    // ---------- the Graph lens ----------
    // Opening a picture always asks Relate again: five statements, each with its own result graph to light.
    const openPick = p => {
      const detail = wf.act('open section', () => readSection(wf, p.id));
      pulse.bars.slice(-detail.parts.length).forEach((b, i) => { b.touch = keysOf(detail.parts[i]); });
      return detail;
    };
    // The picks are read on every show.
    const readPage = () => {
      const got = wf.act('picks', () => readPicks(wf));
      pulse.bars.slice(-5).forEach((b, i) => { if (got.graphs[i]) b.touch = keysOf(got.graphs[i]); }); // the fifth is the count: it returns no graph
      if (page && got.picks.map(p => p.key).join() !== page.picks.map(p => p.key).join()) stale = true;
      page = got;
      $('#relN').textContent = page.picks.length ? `${page.picks.length} of ${page.n.toLocaleString('en-US')} sections` : '';
      $('#relBy').textContent = pickedChip(page.run); $('#relBy').title = pickedTitle(page.run);
      tags();
    };
    const tags = () => { for (const e of box.querySelectorAll('#rcTags .sh-chip')) e.hidden = !page?.picks.length || !e.textContent; }; // no "picked by" chip unless a real run picked
    // The whole graph, read from Relate: on the first show of this lens, and again after any write (the screen's own swap, another screen's edit).
    const whole = () => {
      if (!canvas) { canvas = mountCanvas(box, { wf, openPick, ours: new URLSearchParams(location.search).get('ours') === '1' }); if (shots) canvas.shots(shots); }
      canvas.show(); tags();
      if (!stale) return;
      stale = false;
      canvas.load(wf.act('whole graph', () => readWhole(wf)), page.picks);
    };
    // The pictures are files, not graph: which sections have a screenshot, from where and when. Without it the wireframes stay.
    fetch('data/refshots/manifest.json').then(r => (r.ok ? r.json() : null)).then(m => { shots = new Map((m?.shots ?? []).map(s => [s.id, s])); canvas?.shots(shots); tags(); }).catch(() => {});
    // The lens hides one drawing and shows the other; the log stays. Each is read again when it is switched to.
    const setLens = to => {
      if (to === lens) return;
      unlight();
      lens = to;
      box.hidden = to !== 'graph';
      for (const e of [svg, key, btn]) e.toggleAttribute('hidden', to === 'graph'); // by attribute: an svg element has no hidden property
      graphBtn.setAttribute('aria-pressed', to === 'graph'); recipeBtn.setAttribute('aria-pressed', to === 'recipe');
      if (to === 'recipe') { canvas?.hide(); scan(); } else whole();
    };
    graphBtn.addEventListener('click', () => setLens('graph')); recipeBtn.addEventListener('click', () => setLens('recipe'));
    addEventListener('keydown', e => {
      if (sec.hidden || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select')) return;
      if (e.key === 'Escape') { if (lens === 'graph') canvas?.clear(); } else if (/^g$/i.test(e.key)) setLens('graph'); else if (/^r$/i.test(e.key)) setLens('recipe');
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
    const unlight = () => { svg.classList.remove('dim'); for (const e of svg.querySelectorAll('.lit')) e.classList.remove('lit'); canvas?.light(null); };
    const light = e => {
      const bar = barOf.get(e.target.closest('li'));
      if (!bar) return;
      unlight();
      if (lens === 'graph') return void canvas.light(keysFor(bar));
      mark(svg, keysFor(bar), 'lit');
      svg.classList.toggle('dim', !!svg.querySelector('.lit')); // the rest steps back only when this lens drew something of it
    };
    log.addEventListener('pointerover', light); log.addEventListener('focusin', light);
    log.addEventListener('pointerleave', unlight); log.addEventListener('focusout', unlight);
    log.addEventListener('keydown', e => {
      const to = { ArrowDown: 'nextElementSibling', ArrowUp: 'previousElementSibling' }[e.key];
      if (to && e.target[to]) { e.preventDefault(); e.target[to].focus(); }
    });
    addEventListener('resize', () => { if (!sec.hidden) { cancelAnimationFrame(raf); raf = requestAnimationFrame(lens === 'graph' ? canvas.size : draw); } });
    $('#relVer').textContent = RELATE;
    btn.disabled = false;
    // Every show: the log as the tab has it (other screens ran statements meanwhile), then the counts and the graph, read again.
    show = () => {
      clearTimeout(timer); timer = 0; queue.length = 0;
      log.replaceChildren(...pulse.bars.slice(-LINES).reverse().map(line));
      count(); readPage();
      const p = want.section && page.picks.find(x => x.id === want.section); // Build asked for one section to be open
      want.section = null;
      if (!lens || p) setLens('graph');
      if (lens === 'recipe') scan(); else whole();
      if (p) canvas.pick(p.id);
      latest(pulse.bars.at(-1)); paint();
    };
    show();
  };
  onShow('hood', Object.assign(first, { again: () => show?.() }));
}

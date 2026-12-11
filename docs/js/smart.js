// The smart canvas: a light map with one big handle and coloured zones of real sections, beside a page whose
// sections change layout as the handle moves. A drag changes the layout, never the words. Shared by the landing, the studio and the demo page.

import { DesignMap } from './map.js';
import { NEUTRAL, decode, renderPage } from './page.js';
import { nice, plainName, patternName, slotName } from './labels.js';
import { recipeNotes, keepSlots, esc } from './views.js';
import { OPEN, readPicks, sectionOf } from './refgraph.js';
import { wireframeNode } from './wireframe.js';

// What a caller prints around the canvas, and what the canvas prints itself (spec 5.5), in one place.
export const TEXT = {
  loading: 'Loading the graph · relate-wasm 1.5.0',
  ready: 'Drag the ring',
  readyStill: 'Drag the ring, or use the arrow keys',
  nothing: 'Nothing new here. Keeping the last layout.',
  error: 'Relate could not answer that drag. The page is unchanged.',
  failed: 'The graph did not load.',
  foot: 'No language model runs in this page. The design model is ours and runs in this tab.',
};

// ---------- pure parts (tests/js/smart.test.mjs) ----------

// decoded: Whyform.decodeAt(), technique id to likelihood. The readout under the map is the top one.
export function techDial(decoded) {
  const top = Object.entries(decoded || {}).sort((a, b) => b[1] - a[1])[0];
  return top ? { text: `${plainName(top[0])} ${Math.round(top[1] * 100)}%`, value: top[1], id: top[0] } : null;
}

// How far a section moved since the drag began: how many of its 3 nearest real sections are new, hot when the pattern changed.
export function gauge(pick, base) {
  if (!pick || !base) return { cells: 0, hot: false };
  const was = new Set((base.nearest || []).map(n => n.id));
  return { cells: (pick.nearest || []).slice(0, 3).filter(n => !was.has(n.id)).length, hot: pick.pattern !== base.pattern };
}

// A 24 by 16 wireframe glyph per section family. Shapes only.
const FRAME = '<rect x=".5" y=".5" width="23" height="15" rx="1.5"/>';
const WIRES = {
  hero: '<path d="M4 6h10M4 10h6"/><rect x="16" y="4" width="5" height="8"/>',
  proof: '<rect x="3" y="5" width="5" height="6"/><rect x="9.5" y="5" width="5" height="6"/><rect x="16" y="5" width="5" height="6"/>',
  answer: '<path d="M4 4.5h16M4 8h16M4 11.5h16"/>',
  offer: '<rect x="3" y="3" width="8" height="4.5"/><rect x="13" y="3" width="8" height="4.5"/><rect x="3" y="9" width="8" height="4.5"/><rect x="13" y="9" width="8" height="4.5"/>',
  other: '<path d="M4 8h16"/>',
};
export const wire = family => FRAME + (WIRES[family] ?? WIRES.other);

// The graph path behind a changed section (spec 5.4). The taste line is a fit, never the cause, and only when it pushes.
export function pathLines(slot, pick, driver) {
  const near = pick?.nearest?.[0];
  if (!near) return [];
  const [site, ord] = near.id.split(':');
  const out = [`Picked by: ring → ${near.site ?? site} section ${+ord + 1} → ${patternName(pick.pattern)} → ${slot}`];
  if (driver && driver.push > 0) out.push(`Fits your taste: ${nice(driver.dim)} → ${plainName(driver.technique)} → ${driver.sections} sections like this`);
  return out;
}

// The path, drawn as steps: "Picked by" then each hop; the taste line rides on its title (fewer words on screen, same words).
const pathHtml = ([by, fit] = []) => by ? `<p class="sc-path"${fit ? ` title="${esc(fit)}"` : ''}><span class="sc-by">Picked by</span> ${by.replace(/^Picked by: /, '').split(' → ').map(s => `<span class="sc-hop">${esc(s)}</span>`).join(' <i>→</i> ')}</p>` : '';

// One polite line for a screen reader: how many sections changed layout, and the first of them.
export function liveLine(moved, design) {
  if (!moved.length) return '';
  return `${moved.length} section${moved.length === 1 ? '' : 's'} changed layout. ${slotName(moved[0])} is now ${patternName(design[moved[0]].pattern)}.`;
}

// The slots in both designs whose pattern differs, in slots order: [{ slot, was, now }]. No earlier design, nothing changed.
export function diffSlots(prev, next, slots) {
  return prev ? slots.filter(s => prev[s] && next[s] && prev[s].pattern !== next[s].pattern).map(s => ({ slot: s, was: prev[s].pattern, now: next[s].pattern })) : [];
}

// The count under the map: sections that differ from where the drag began.
export const changedLine = n => n ? `${n} changed` : '';

// Run fn and count the Relate statements it really sent: { out, queries, relateMs }. Any hook already set (the hood's) still sees each one.
export function counted(wf, fn) {
  const outer = wf.onQuery, seen = { queries: 0, relateMs: 0 };
  wf.onQuery = q => { seen.queries += 1; seen.relateMs += q.ms; outer?.(q); };
  try { seen.out = fn(); } finally { wf.onQuery = outer; }
  return seen;
}

// The status line after a frame. "no query" only when no statement ran.
// action: the name the hood logs this frame under, so the two never disagree ("open canvas" for a redraw, "drag" for a drag).
export function statusLine({ queries, relateMs, ms, action = 'drag' }) {
  return queries ? `${action} · ${queries} ${queries === 1 ? 'query' : 'queries'} · Relate ${relateMs.toFixed(0)} ms · frame ${ms.toFixed(0)} ms`
    : `${action} · cell kept, no query · frame ${ms.toFixed(1)} ms`;
}

// The reference picks (only where the host passes refs: true).
// The page blocks a picked section stands behind: [{ slot, id }] for every slot whose nearest real sections hold a picked id.
export function marks(design, pickedIds) {
  const ids = new Set(pickedIds);
  return Object.entries(design || {}).flatMap(([slot, d]) => { const hit = (d.nearest || []).find(n => ids.has(n.id)); return hit ? [{ slot, id: hit.id }] : []; });
}

// The picks, and the ones on this map as pins for DesignMap.setPins. refs off: nothing is asked and nothing is drawn.
// points: wf.sectionMap(market). A pick that is not on the map gets no pin.
export function readPins(wf, refs, points) {
  if (!refs) return { picks: [], pins: [] };
  const { picks } = wf.act('picks', () => readPicks(wf)), at = new Map(points.map(p => [p.id, p]));
  const on = picks.filter(p => at.has(p.id));
  return { picks, pins: on.map(p => ({ id: p.id, x: at.get(p.id).x, y: at.get(p.id).y, svg: wireframeNode(p.section, 40).svg, title: `${on.length} of ${picks.length} on this map` })) };
}

// One section's structure for its hover card, from its own HAS_ELEMENT and SHOWS statements; null without a breakdown.
// shortcut: the node comes from its relationships, so a broken-down section with no element and no image shows no card; add a plain MATCH if that matters
export function readTile(wf, id) {
  const graphs = [OPEN[0], OPEN[1]].map(q => wf.graphOf(q, { s: id }));
  const node = graphs.flatMap(g => g.nodes).find(n => n.labels.includes('Section') && n.properties.id === id);
  return node?.properties.bbox ? sectionOf(node, graphs) : null;
}

// ---------- the canvas ----------

export const CELL = 0.03; // one Relate answer per map cell, as the studio
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = () => matchMedia('(max-width: 600px)').matches;

export class SmartCanvas {
  // wf: a loaded Whyform. mini: the landing's compact form (no foot line). taste: the six taste values, when known.
  // onDesign({ design, decoded, k, pos, moved, ms, queries, relateMs, cached, action, args, changed, old }) after every frame: queries and relateMs count every
  // statement the frame sent to Relate, cached is true only when it sent none; action is 'drag' or the redraw's name; args, changed, old are what
  // the page was drawn from. onStart() when a drag (or a run of arrow keys) begins. onModel adds a Model button.
  // refs: also show the sections Claude picked: pins on the map, a picture on hover, a thumb on the page blocks they stand behind.
  constructor(host, { wf, pid, viewer, market, mini = false, fill = false, onDesign, onStart, onModel, taste, pos, refs = false } = {}) {
    Object.assign(this, { host, wf, pid, viewer, market, onDesign, onStart, taste, pos, refs });
    this.tiles = new Map(); // section id to its hover card's svg ('' when it has no breakdown), kept for the session
    this.thumbs = new Map(); // picked section id to its 64 px thumb
    host.classList.add('sc');
    host.classList.toggle('sc-mini', mini);
    host.innerHTML = `<div class="sc-map"><div class="sc-host fresh"></div>
      <p class="sc-status"><span class="sc-state"></span><span class="sc-read" aria-hidden="true"></span>${onModel ? '<button class="sc-model" type="button">Model</button>' : ''}</p></div>
      <div class="sc-page" tabindex="0" role="region" aria-label="The page as designed"></div>
      <p class="sr-only" aria-live="polite"></p>${mini ? '' : `<p class="sc-foot">${TEXT.foot}</p>`}`;
    const $ = s => host.querySelector(s);
    this.el = { host: $('.sc-host'), state: $('.sc-state'), read: $('.sc-read'), page: $('.sc-page'), live: $('[aria-live]') };
    if (onModel) $('.sc-model').onclick = onModel;
    // fill: the map is drawn to the box the host's CSS gives it (measured once, here), not to 10 by 7
    const box = fill ? this.el.host.getBoundingClientRect() : null;
    this.map = new DesignMap(this.el.host, { smart: true, glyph: wire, ...(box?.width && box.height ? { height: Math.round(Math.min(1500, Math.max(450, 1000 * box.height / box.width))) } : {}), edges: { left: 'packed', right: 'airy', top: 'bold', bottom: 'quiet' },
      label: 'Design map. Drag the ring, or use the arrow keys, to change the layout of the page.',
      ...(refs ? { onHover: id => this.#tile(id) } : {}),
      onStart: () => { this.base = this.design; this.el.host.classList.remove('fresh'); this.moved = true; clearTimeout(this.wasT); this.wasOff = false; this.onStart?.(); },
      onMove: (x, y) => this.#schedule(x, y),
      onEnd: () => { requestAnimationFrame(() => this.#reveal()); clearTimeout(this.wasT); this.wasT = setTimeout(() => { this.wasOff = true; this.el.page.querySelectorAll('.sc-was').forEach(n => n.remove()); }, 2000); } }); // "was" leaves 2 s after release
    this.top = 0; // the page pane's scroll, kept from its scroll events so a frame never has to read it
    this.el.page.addEventListener('scroll', () => { this.top = this.el.page.scrollTop; }, { passive: true });
    this.rows = new Map(); // slot to { row, key }: a row's node is kept while its key holds
    this.refresh();
  }

  // Read the product again (after a swap, a new reader or a new taste) and redraw where the ring is. The swapped facts stay.
  // changed, old: as renderPage, so rewritten lines show struck through.
  refresh({ changed = this.changed, old = this.old, taste = this.taste, viewer = this.viewer, as = 'open canvas' } = {}) { // as: the action this redraw is logged under
    Object.assign(this, { changed, old, taste, viewer });
    const { wf, pid } = this;
    wf.act(as, () => {
      const market = this.market ?? wf.marketOf(pid);
      this.plan = wf.pagePlan(pid, this.viewer);
      this.args = { pid, name: wf.productName(pid), plan: this.plan, lines: wf.lines(pid), facts: wf.facts(pid), recipe: recipeNotes(wf, pid) };
      this.palettes = wf.palettes();
      if (market !== this.drawn) {
        const points = wf.sectionMap(market), xs = points.map(p => p.x), ys = points.map(p => p.y);
        this.ext = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
        this.map.setData(points);
        this.points = points;
        this.drawn = this.market = market;
      }
    });
    if (this.pinned !== this.drawn) { // once per map
      const { picks, pins } = readPins(wf, this.refs, this.points);
      this.picks = new Map(picks.map(p => [p.id, p]));
      if (this.refs) this.map.setPins(pins);
      this.pinned = this.drawn;
    }
    this.cells = new Map();
    this.drivers = new Map();
    const [x0, x1, y0, y1] = this.ext, p = this.pos ?? [(x0 + x1) / 2, (y0 + y1) / 2];
    this.map.place(p[0], p[1], { emit: false });
    this.base = null;
    this.fresh = true; // the product was read again: the next frame rebuilds every row
    this.acting = as; // this frame is the canvas drawing itself (or the host's named change), not a drag
    this.#frame(p[0], p[1]);
    this.acting = 'drag';
  }

  #schedule(x, y) {
    this.next = [x, y];
    this.raf ||= requestAnimationFrame(() => { this.raf = 0; this.#frame(...this.next); });
  }

  // One cell of the map: the design Relate retrieves there and what the model decodes there. Asked once, then kept.
  #cell(x, y) {
    const key = `${Math.round(x / CELL)}|${Math.round(y / CELL)}`, hit = this.cells.get(key);
    if (hit) return hit;
    const cx = Math.round(x / CELL) * CELL, cy = Math.round(y / CELL) * CELL;
    const made = this.wf.act(this.acting, () => ({ design: this.wf.designAt(this.pid, this.viewer, cx, cy, this.plan), decoded: this.model?.decode(cx, cy, this.market) ?? this.wf.decodeAt(cx, cy, this.market) })); // this.model: loadModel() of model.js, set by the host when the model view opens
    if (this.cells.size > 4000) this.cells.clear();
    this.cells.set(key, made);
    return made;
  }

  // The hover card for one dot: asked once per section, under the action "hover", then kept.
  #tile(id) {
    if (!this.tiles.has(id)) {
      let section = null;
      try { section = this.wf.act('hover', () => readTile(this.wf, id)); } catch (e) { console.error(e); }
      this.tiles.set(id, section ? wireframeNode(section, 160).svg : '');
    }
    return this.tiles.get(id);
  }

  // A picked section's picture for the corner of a page block. Our own markup: numbers and a fixed set of type ids.
  #thumb(id) {
    if (!this.thumbs.has(id)) this.thumbs.set(id, wireframeNode(this.picks.get(id).section, 64).svg);
    return this.thumbs.get(id);
  }

  #driver(pattern) {
    if (!this.drivers.has(pattern)) this.drivers.set(pattern, this.wf.act(this.acting, () => this.wf.driverFor(pattern, this.pid)));
    return this.drivers.get(pattern);
  }

  #frame(x, y) {
    const t0 = performance.now();
    const slots = ['hero', ...this.plan.map(s => s.concern)];
    let ran;
    try { // everything that asks Relate, before any state changes
      ran = counted(this.wf, () => {
        const cell = this.#cell(x, y), { design, kept } = keepSlots(cell.design, this.design, slots); // a slot with nothing near the ring keeps its section
        const base = this.base ?? design, moved = diffSlots(this.base, design, slots).map(m => m.slot);
        return { cell, design, kept, base, moved, paths: Object.fromEntries(moved.map(s => [s, pathLines(s, design[s], this.#driver(design[s].pattern))])) };
      });
    } catch (e) {
      console.error(e);
      this.el.state.textContent = TEXT.error;
      if (this.pos) this.map.place(this.pos[0], this.pos[1], { emit: false });
      return;
    }
    const { cell, design, kept, base, moved, paths } = ran.out, prev = this.design;
    this.design = design;
    this.pos = [x, y];
    const [x0, x1, y0, y1] = this.ext, space = (x - x0) / (x1 - x0), voice = (y - y0) / (y1 - y0);
    const k = decode({ ...NEUTRAL, ...this.taste, density: 1 - space, signal: voice }, this.palettes);

    const tpl = document.createElement('template');
    tpl.innerHTML = renderPage({ ...this.args, design, k, changed: this.changed, old: this.old, interactive: false, showWhy: false });
    const art = tpl.content.firstElementChild, pane = this.el.page, top = this.top, rows = [];
    const fresh = this.fresh, swapped = new Set(fresh ? [] : diffSlots(prev, design, slots).map(m => m.slot));
    this.fresh = false;
    const ref = new Map(marks(design, this.picks.keys()).map(m => [m.slot, m.id])); // empty unless refs
    [...art.children].forEach((sec, i) => {
      const slot = sec.dataset.concern ?? 'hero', d = design[slot], g = gauge(d, base[slot]);
      if (!d) return; // nothing near the ring for this slot and no earlier layout to keep
      // the section's own html is in the key: the palette can change under an unchanged pattern
      const key = [i, d.pattern, g.cells, g.hot, paths[slot], ref.get(slot), sec.outerHTML].join('|'), had = this.rows.get(slot);
      if (had && had.key === key && !fresh) { // nothing to redraw: the node stays, only the page's tokens follow the ring
        const card = had.row.querySelector('.pg');
        if (card.className !== art.className) card.className = art.className;
        if (card.getAttribute('style') !== art.getAttribute('style')) card.setAttribute('style', art.getAttribute('style'));
        return rows.push(had.row);
      }
      const row = document.createElement('section');
      row.className = `sc-sec${g.hot ? ' sc-hot' : ''}${swapped.has(slot) ? ' sc-swap' : ''}${ref.has(slot) ? ' sc-has-ref' : ''}`;
      row.dataset.slot = slot;
      row.addEventListener('animationend', e => { if (e.target === row) row.classList.remove('sc-swap'); });
      const was = g.hot && !this.wasOff ? `<s class="sc-was">${esc(patternName(base[slot].pattern))}</s><i class="sc-was"> → </i>` : '';
      row.innerHTML = `<div class="sc-gut"><span class="sc-n">${String(i + 1).padStart(2, '0')}</span>
        <span class="sc-gauge" role="img" aria-label="${g.cells} of 3 nearest sections are new">${[0, 1, 2].map(c => `<i${c < g.cells ? ' class="on"' : ''}></i>`).join('')}</span></div>
        <div class="sc-body"><p class="sc-head">${esc(slotName(slot))} <span class="sc-pat" title="${esc(d.pattern)}">${was}${esc(patternName(d.pattern))}</span></p>
        ${pathHtml(paths[slot])}</div>${ref.has(slot) ? `<span class="sc-ref">${this.#thumb(ref.get(slot))}</span>` : ''}`;
      const card = art.cloneNode(false);
      card.append(sec);
      row.querySelector('.sc-body').append(card);
      this.rows.set(slot, { row, key });
      rows.push(row);
    });
    const keep = new Set(rows); // a rebuilt row takes its stale node's place, so kept rows never leave the DOM (a re-insert would restart sc-swap)
    let rebuilt = pane.children.length > rows.length;
    rows.forEach((row, i) => { const at = pane.children[i]; if (at === row) return; rebuilt = true; at && !keep.has(at) ? at.replaceWith(row) : pane.insertBefore(row, at ?? null); });
    while (pane.children.length > rows.length) pane.lastChild.remove();
    for (const s of this.rows.keys()) if (!design[s]) this.rows.delete(s);
    if (rebuilt && top) pane.scrollTop = top; // only a rebuilt row can move the pane; a read here on every frame would lay the page out twice
    if (swapped.size && this.acting === 'drag') this.map.tick();
    this.el.page.tabIndex = matchMedia('(max-width: 900px)').matches ? -1 : 0; // a tab stop only where the pane scrolls itself

    this.map.strings(design);
    // readouts sit under the map, never on the ring: what the model reads here, and how many sections differ from where the drag began
    const tech = narrow() ? null : techDial(cell.decoded);
    const read = `${tech ? `<span title="Model reads: ${esc(tech.id)}">${esc(tech.text)}</span>` : ''}${moved.length ? `<b>${changedLine(moved.length)}</b>` : ''}`;
    if (read !== this.read) this.el.read.innerHTML = this.read = read; // written only when it differs: a write lays the status row out again

    const ms = performance.now() - t0;
    this.el.state.textContent = !this.moved ? (still() ? TEXT.readyStill : TEXT.ready)
      : kept.length ? TEXT.nothing
      : statusLine({ ...ran, ms, action: this.acting });
    this.#say(liveLine(moved, design));
    this.onDesign?.({ design, decoded: cell.decoded, k, pos: this.pos, moved, ms, queries: ran.queries, relateMs: ran.relateMs, cached: ran.queries === 0,
      action: this.acting, args: this.args, changed: this.changed, old: this.old });
  }

  // At most one polite line every 800 ms.
  #say(text) {
    if (!text || text === this.said) return;
    clearTimeout(this.sayT);
    const wait = 800 - (performance.now() - (this.saidAt ?? -800));
    this.sayT = setTimeout(() => { this.el.live.textContent = this.said = text; this.saidAt = performance.now(); }, Math.max(0, wait));
  }

  // After a drag: bring the first changed section into view, inside the page pane only (the window never moves).
  #reveal() {
    const pane = this.el.page, hot = pane.querySelector('.sc-hot');
    if (!hot || pane.scrollHeight <= pane.clientHeight) return;
    const top = hot.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop;
    pane.scrollTo({ top: Math.max(0, top - 12), behavior: still() ? 'auto' : 'smooth' });
  }
}

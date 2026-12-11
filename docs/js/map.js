// The design map: every real section the market's model was trained on, placed at its latent point.
// Drag the ring: the cursor is a point in model space; strings run to the real sections behind each pick.

import { nice, plainName, patternName, slotName } from './labels.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};

export const FAMILY = p => /hero/.test(p) ? 'hero'
  : /review|testimonial|rail|logo-wall|proof/.test(p) ? 'proof'
  : /faq|compare|risk/.test(p) ? 'answer'
  : /grid|bento|zigzag|pricing|cta|stats|steps|trust|feature/.test(p) ? 'offer' : 'other';

export const SLOT_COLOUR = {
  hero: 'var(--wf-red)', allergy: 'var(--wf-teal)', diet: 'var(--wf-teal)', compare: 'var(--wf-grey)',
  proof: 'var(--wf-plum)', delivery: 'var(--wf-ochre)', price: 'var(--wf-blue)',
};

// The real sections sit in a few clumps on the map: places to aim the ring at. k-means on the unit square, seeded
// farthest-first from the first point, so the same points always give the same zones.
// Returns { own: zone index per point, zones: [{ x, y, rx, ry, n }] } in model units; a zone's ellipse holds most of its sections.
export function zonesOf(points, k = 5) {
  const xs = points.map(p => p.x), ys = points.map(p => p.y), x0 = Math.min(...xs), y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0 || 1, h = Math.max(...ys) - y0 || 1;
  const P = points.map(p => [(p.x - x0) / w, (p.y - y0) / h]), d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
  let C = P.slice(0, 1);
  const gap = p => Math.min(...C.map(c => d2(p, c))), near = p => C.reduce((b, c, i) => (d2(p, c) < d2(p, C[b]) ? i : b), 0);
  while (C.length < Math.min(k, P.length)) C.push(P.reduce((b, p) => (gap(p) > gap(b) ? p : b)));
  let own = P.map(near);
  for (let i = 0; i < 12; i++) {
    C = C.map((c, j) => { const m = P.filter((_, q) => own[q] === j); return m.length ? [0, 1].map(a => m.reduce((t, p) => t + p[a], 0) / m.length) : c; });
    own = P.map(near);
  }
  return { own, zones: C.map((c, j) => {
    const m = P.filter((_, q) => own[q] === j), r = Math.min(0.2, Math.max(0.08, 1.5 * Math.sqrt(m.reduce((t, p) => t + d2(p, c), 0) / (m.length || 1))));
    return { x: x0 + c[0] * w, y: y0 + c[1] * h, rx: r * w, ry: r * h, n: m.length };
  }) };
}

// The pin nearest the ring and no further than r from it, or null. ring: [x, y]; pins: [{ x, y }]; one unit all round.
export function snap(ring, pins, r) {
  let best = null, at = r;
  for (const p of pins || []) { const d = Math.hypot(p.x - ring[0], p.y - ring[1]); if (d <= at) { at = d; best = p; } }
  return best;
}

export class DesignMap {
  // smart: the smart canvas look (smart.css): coloured zones, plain threads that end in a family glyph (glyph(family) gives its SVG), no label column.
  // onHover(id): after 120 ms on a dot, the SVG to show in a card beside the tip ('' or null: no card). Pins: setPins.
  constructor(host, { onMove, onEnd, onStart, onHover, label, edges, smart, glyph, height = 700 } = {}) {
    const H = this.H = height; // the drawing is 1000 wide and this tall; a host that is not 10 by 7 passes its own height so the map fills it
    this.host = host;
    this.onMove = onMove;
    this.onEnd = onEnd;
    this.onStart = onStart;
    this.onHover = onHover;
    this.smart = !!smart;
    this.glyph = glyph;
    this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.svg = el('svg', { class: smart ? 'dm dm-smart' : 'dm', viewBox: `0 0 1000 ${H}`, role: 'application', tabindex: 0,
      'aria-label': label || 'Design map. Drag, or use the arrow keys, to move through the model.' }, host);
    this.gZones = el('g', { class: 'dm-zones', 'aria-hidden': 'true' }, this.svg);
    this.gDots = el('g', { class: 'dm-dots' }, this.svg);
    this.gStrings = el('g', { class: 'dm-strings' }, this.svg);
    this.gPins = el('g', { class: 'dm-pins' }, this.svg);
    this.gAxes = el('g', { class: 'dm-axes' }, this.svg);
    this.trail = el('polyline', { class: 'dm-trail', 'aria-hidden': 'true' }, this.svg);
    this.cursor = el('g', { class: 'dm-cursor' }, this.svg);
    el('circle', { r: 28, class: 'dm-grip', fill: 'transparent' }, this.cursor); // the handle's hit area: 56 px on screen in the smart look (smart.css)
    this.halo = el('circle', { r: 26, class: 'dm-halo' }, this.cursor);
    el('circle', { r: 9, class: 'dm-core' }, this.cursor);
    this.tip = el('text', { class: 'dm-tip', x: 0, y: 0 }, this.svg);
    this.card = el('g', { class: 'dm-card', 'aria-hidden': 'true' }, this.svg);
    if (edges) { // four faint words on the map's edges: what moving that way does to the page
      const g = el('g', { class: 'dm-edges', 'aria-hidden': 'true' }, this.svg);
      for (const [x, y, t, a] of [[14, H / 2 + 6, edges.left, 'start'], [986, H / 2 + 6, edges.right, 'end'], [500, 30, edges.top, 'middle'], [500, H - 12, edges.bottom, 'middle']]) {
        el('text', { x, y, 'text-anchor': a, class: 'dm-edge' }, g).textContent = t;
      }
    }
    // labels keep about 12 px on screen whatever the frame's width
    new ResizeObserver(() => { const { width: w, height: h } = this.svg.getBoundingClientRect(); if (w && h) this.svg.style.setProperty('--dm-k', Math.max(1000 / w, H / h).toFixed(3)); if (this.lastDesign) this.strings(this.lastDesign); this.setPins(); }).observe(this.svg);
    this.#wire();
  }

  setData(points, axes) {
    this.points = points;
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const pad = 0.12;
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    this.ext = { x0: x0 - (x1 - x0) * pad, x1: x1 + (x1 - x0) * pad, y0: y0 - (y1 - y0) * pad, y1: y1 + (y1 - y0) * pad };
    this.gDots.replaceChildren();
    this.dotById = new Map();
    // Sections with identical technique sets share a latent point; spread them a few pixels so each is visible.
    // Display only: retrieval uses the exact positions.
    const jitter = id => { let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0; return [((h & 255) / 255 - .5) * 14, (((h >> 8) & 255) / 255 - .5) * 14]; };
    this.gZones.replaceChildren();
    const { own, zones } = this.smart ? zonesOf(points) : { zones: [] };
    this.zones = zones.map((z, i) => { // a soft ellipse per clump of real sections; it lights while the ring is inside (place)
      const [cx, cy] = this.toScreen(z.x, z.y), [ex, ey] = this.toScreen(z.x + z.rx, z.y + z.ry);
      return { ...z, el: z.n ? el('ellipse', { cx, cy, rx: ex - cx, ry: cy - ey, class: `dm-zone z-${i}` }, this.gZones) : null };
    });
    for (const [i, p] of points.entries()) {
      const [bx, by] = this.toScreen(p.x, p.y);
      const [jx, jy] = jitter(p.id);
      const [sx, sy] = [bx + jx, by + jy];
      const c = el('circle', { cx: sx, cy: sy, r: 3.2, class: `dm-dot f-${FAMILY(p.pattern)}${own ? ` z-${own[i]}` : ''}` }, this.gDots);
      c.dataset.id = p.id;
      this.dotById.set(p.id, c);
    }
    this.gAxes.replaceChildren();
    if (axes) {
      const t = (x, y, txt, anchor = 'middle') => { const n = el('text', { x, y, 'text-anchor': anchor, class: 'dm-axis' }, this.gAxes); n.textContent = txt; };
      t(16, 692, `\u2190 ${axes.x.low.map(plainName).join(', ')}`, 'start'); t(984, 692, `${axes.x.high.map(plainName).join(', ')} \u2192`, 'end');
      t(984, 22, `\u2191 ${axes.y.high.map(plainName).join(', ')}`, 'end'); t(984, 672, `\u2193 ${axes.y.low.map(plainName).join(', ')}`, 'end');
      el('path', { d: 'M500 30 V670 M30 350 H970', class: 'dm-cross' }, this.gAxes);
      // the corner labels are off the map's face; their words stay in its title (hover) and behind Why
      el('title', {}, this.gAxes).textContent = [...this.gAxes.querySelectorAll('.dm-axis')].map(n => n.textContent).join('; ');
    }
  }

  // Pins: a few sections drawn as 40 by 30 px tiles over the dots. pins: [{ id, x, y, svg, title }], x and y in model units;
  // svg is our own wireframe markup (numbers and a fixed set of type ids), the title is set as text.
  setPins(pins = this.pins) {
    this.pins = pins;
    this.gPins.replaceChildren();
    const k = this.#k();
    for (const p of pins || []) {
      const [sx, sy] = this.toScreen(p.x, p.y);
      const g = el('g', { class: 'dm-pin', transform: `translate(${sx - 20 * k},${sy - 15 * k}) scale(${k})` }, this.gPins);
      g.dataset.id = p.id;
      g.innerHTML = p.svg;
      el('rect', { class: 'dm-pin-frame', x: 0, y: 0, width: 40, height: 30, rx: 4 }, g);
      el('title', {}, g).textContent = p.title;
    }
  }

  // On release: the ring settles on a pin whose centre is within 24 px on screen (150 ms; at once under reduced motion). Then done().
  #settle(done) {
    const k = this.#k(), at = p => { const [x, y] = this.toScreen(p.x, p.y); return { x, y, p }; };
    const pin = snap(this.toScreen(...this.pos), (this.pins || []).map(at), 24 * k)?.p;
    if (!pin) return done();
    if (this.still) { this.place(pin.x, pin.y); return done(); }
    const from = this.pos, t0 = performance.now();
    const step = now => {
      const t = Math.min(1, Math.max(0, (now - t0) / 150)), e = 1 - (1 - t) ** 3;
      this.place(from[0] + (pin.x - from[0]) * e, from[1] + (pin.y - from[1]) * e);
      if (t < 1) this.settleRaf = requestAnimationFrame(step); else { this.settleRaf = 0; done(); }
    };
    this.settleRaf = requestAnimationFrame(step);
  }

  // The hover card: the section under the pointer as a picture, below its tip (above when there is no room). No words.
  #hover(id, dot) {
    if (id === this.hoverId) return;
    this.hoverId = id;
    clearTimeout(this.hoverT);
    this.card.replaceChildren();
    if (!id || !this.onHover) return;
    this.hoverT = setTimeout(() => {
      const svg = this.hoverId === id && this.onHover(id);
      if (!svg) return;
      const k = this.#k(), w = 160 * k, h = 120 * k, cx = +dot.getAttribute('cx'), cy = +dot.getAttribute('cy');
      const y = cy + 8 * k + h > this.H - 4 ? cy - 26 * k - h : cy + 8 * k;
      const g = el('g', { transform: `translate(${Math.max(4, Math.min(cx + 8, 996 - w))},${Math.max(4, y)}) scale(${k})` }, this.card);
      g.innerHTML = svg;
      this.svg.append(this.card); // on top of the axis words, which are drawn after it
      el('rect', { class: 'dm-card-frame', x: 0, y: 0, width: 160, height: 120, rx: 4 }, g);
    }, 120);
  }

  toScreen(x, y) {
    const { x0, x1, y0, y1 } = this.ext;
    return [30 + (x - x0) / (x1 - x0) * 940, this.H - 30 - (y - y0) / (y1 - y0) * (this.H - 60)];
  }
  toModel(sx, sy) {
    const { x0, x1, y0, y1 } = this.ext;
    return [x0 + (sx - 30) / 940 * (x1 - x0), y0 + (this.H - 30 - sy) / (this.H - 60) * (y1 - y0)];
  }

  place(x, y, { emit = true } = {}) {
    const { x0, x1, y0, y1 } = this.ext;
    this.pos = [Math.min(x1, Math.max(x0, x)), Math.min(y1, Math.max(y0, y))];
    const [sx, sy] = this.toScreen(...this.pos);
    this.cursor.setAttribute('transform', `translate(${sx},${sy})`);
    const inside = z => ((this.pos[0] - z.x) / z.rx) ** 2 + ((this.pos[1] - z.y) / z.ry) ** 2;
    const at = (this.zones || []).reduce((b, z) => (z.el && inside(z) <= 1 && (!b || inside(z) < inside(b)) ? z : b), null);
    for (const z of this.zones || []) z.el?.classList.toggle('in', z === at);
    if (emit) this.onMove?.(...this.pos);
  }

  // the halo pulses once: a section's layout just changed
  tick() {
    if (this.still) return;
    this.halo.classList.add('dm-tick');
    clearTimeout(this.tickT);
    this.tickT = setTimeout(() => this.halo.classList.remove('dm-tick'), 120);
    navigator.vibrate?.(8);
  }

  // strings from the cursor to the real sections behind each slot's pick
  strings(design) {
    this.lastDesign = design;
    if (!this.pos) { this.gStrings.replaceChildren(); this.drawn = ''; for (const d of this.dotById.values()) d.classList.remove('on'); return; }
    const [cx, cy] = this.toScreen(...this.pos);
    const labels = [], threads = [], lit = new Set(), k = this.#k();
    for (const [slot, pick] of Object.entries(design)) {
      for (const [i, n] of (pick.nearest || []).entries()) {
        const dot = this.dotById.get(n.id);
        if (!dot) continue;
        lit.add(dot);
        const tx = +dot.getAttribute('cx'), ty = +dot.getAttribute('cy');
        threads.push({ slot, d: `M${cx},${cy} Q${(cx + tx) / 2},${(cy + ty) / 2 - 30} ${tx},${ty}` });
        if (i === 0 && pick.pattern) labels.push({ slot, pick, tx, ty }); // the Model screen's threads name no pattern: no label
      }
    }
    // Only what differs is written: a drag calls this on every frame, and a dot or a thread written again is styled and laid out again.
    for (const d of this.dotById.values()) if (lit.has(d) !== d.classList.contains('on')) d.classList.toggle('on');
    const drawn = this.smart ? `${k}|${threads.length}|${labels.map(l => [l.tx, l.ty, l.pick.pattern])}` : null;
    if (drawn && drawn === this.drawn) { // the same threads to the same glyphs: they only follow the ring
      threads.forEach((t, i) => this.gStrings.children[i].setAttribute('d', t.d));
      return;
    }
    this.drawn = drawn;
    this.gStrings.replaceChildren();
    for (const t of threads) el('path', { d: t.d, class: 'dm-string', ...(this.smart ? {} : { style: `stroke:${SLOT_COLOUR[t.slot] || 'var(--wf-ink)'}` }) }, this.gStrings);
    if (this.smart) { // the thread to each slot's nearest section ends in its family glyph; the names are beside the page
      for (const l of labels) el('g', { class: 'dm-glyph', transform: `translate(${Math.min(l.tx + 5, 1000 - 20 * k)},${Math.max(l.ty - 16 * k, 2)}) scale(${0.75 * k})` }, this.gStrings).innerHTML = this.glyph?.(FAMILY(l.pick.pattern)) ?? '';
      return;
    }
    // One label per slot, in a column beside the ring cluster on the side with room. Each label takes the first height
    // where it clears the ring, every lit dot and the labels before it, and a thin leader runs back to its section.
    const gap = 17 * k;
    const { left, lx } = this.#side([cx, ...labels.map(l => l.tx)], 36 + 12 * k);
    const boxes = [{ x: cx - 30, y: cy - 30, w: 60, h: 60 }, ...[...this.gDots.querySelectorAll('.dm-dot.on')].map(d => ({ x: +d.getAttribute('cx') - 7, y: +d.getAttribute('cy') - 7, w: 14, h: 14 })),
      ...[...this.svg.querySelectorAll('.dm-edge')].map(t => { const b = t.getBBox(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })];
    const hits = r => boxes.some(o => r.x < o.x + o.w && o.x < r.x + r.width && r.y < o.y + o.h && o.y < r.y + r.height); // r: an SVG bbox
    let y = Math.max(30, Math.min(Math.min(...labels.map(l => l.ty)) - gap, this.H - 32 - labels.length * gap)); // the column stays on the map
    for (const l of labels.sort((a, b) => a.ty - b.ty)) {
      const lab = el('text', { x: lx, y, 'text-anchor': left ? 'end' : 'start', class: 'dm-label', style: `fill:${SLOT_COLOUR[l.slot] || 'var(--wf-ink)'}` }, this.gStrings);
      lab.textContent = `${slotName(l.slot)}: ${patternName(l.pick.pattern)}`;
      el('title', {}, lab).textContent = `${l.slot}: ${l.pick.pattern}`;
      let r = lab.getBBox();
      if (r.x + r.width > 992) { lab.setAttribute('x', lx - (r.x + r.width - 992)); r = lab.getBBox(); } // never past the map's edge
      if (r.x < 8) { lab.setAttribute('x', +lab.getAttribute('x') + 8 - r.x); r = lab.getBBox(); }
      for (let i = 0; i < 40 && hits(r); i++) { y += gap / 2; lab.setAttribute('y', y); r = lab.getBBox(); }
      boxes.push({ x: r.x - 3, y: r.y - 2, w: r.width + 6, h: r.height + 4 });
      this.gStrings.insertBefore(el('path', { d: `M${l.tx},${l.ty} L${left ? r.x + r.width + 4 : r.x - 4},${y - 4 * k}`, class: 'dm-lead' }), lab);
      y += gap;
    }
  }

  #k() { return parseFloat(this.svg.style.getPropertyValue('--dm-k')) || 1.5; }
  // A column beside these x positions, on the side with more room.
  #side(xs, out) {
    const left = Math.min(...xs) - out > 1000 - (Math.max(...xs) + out);
    return { left, lx: left ? Math.min(...xs) - out : Math.max(...xs) + out };
  }

  #wire() {
    // the pointer in the drawing's own units, exact whatever the box's shape (the drawing is letterboxed when the box is not 1000 by H)
    // Read once per drag (pointerdown): the box does not move under a captured pointer, and a read on every move would lay the page out again each time.
    const at = ev => { const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(this.ctm ??= this.svg.getScreenCTM().inverse()); return this.toModel(p.x, p.y); };
    // the ring is where the pointer is: no easing, no lag
    const move = ev => {
      this.place(...at(ev));
      if (this.still) return;
      this.pts = [...(this.pts || []), this.toScreen(...this.pos).map(v => v.toFixed(1)).join(',')].slice(-24);
      this.trail.setAttribute('points', this.pts.join(' '));
    };
    const end = () => {
      if (!this.dragging) return;
      this.dragging = false; this.svg.classList.remove('dragging');
      this.#settle(() => this.onEnd?.());
      this.trailT = setTimeout(() => { this.pts = []; this.trail.setAttribute('points', ''); }, 600);
    };
    this.svg.addEventListener('pointerdown', ev => {
      if (ev.button) return; // press anywhere with the main button or a finger: the ring jumps there and follows
      clearTimeout(this.trailT);
      this.ctm = null; this.svg.setPointerCapture(ev.pointerId); this.dragging = true; this.svg.classList.add('dragging'); this.onStart?.(); move(ev);
      cancelAnimationFrame(this.settleRaf); // a settle still running gives way to the new press
      this.#hover(null);
    });
    this.svg.addEventListener('pointermove', ev => {
      if (this.dragging) { move(ev); return; }
      const hit = ev.target.closest?.('.dm-dot, .dm-pin'), dot = hit && this.dotById.get(hit.dataset.id); // a pin stands for its dot
      const p = dot && this.points.find(q => q.id === dot.dataset.id);
      this.#hover(p ? p.id : null, dot);
      if (p) {
        // a pin is one of the new surfaces: it names the pattern and no site
        this.tip.textContent = hit.matches('.dm-pin') || document.documentElement.hasAttribute('data-ours') ? nice(p.pattern) : `${nice(p.site).replace(/^./, c => c.toUpperCase())}: ${nice(p.pattern)}`;
        const right = +dot.getAttribute('cx') > 640; // past here the words would run off the map, so they sit left of the dot
        this.tip.setAttribute('text-anchor', right ? 'end' : 'start');
        this.tip.setAttribute('x', +dot.getAttribute('cx') + (right ? -8 : 8)); this.tip.setAttribute('y', +dot.getAttribute('cy') - 8);
      } else this.tip.textContent = '';
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) this.svg.addEventListener(type, end);
    this.svg.addEventListener('pointerleave', () => this.#hover(null));
    this.svg.addEventListener('keydown', ev => {
      const { x0, x1, y0, y1 } = this.ext;
      const step = { ArrowLeft: [-(x1 - x0) / 40, 0], ArrowRight: [(x1 - x0) / 40, 0], ArrowUp: [0, (y1 - y0) / 40], ArrowDown: [0, -(y1 - y0) / 40] }[ev.key];
      // a run of key presses less than a second apart is one drag
      if (step && this.pos) { ev.preventDefault(); if (performance.now() - (this.keyAt ?? -1e4) > 1000) this.onStart?.(); this.keyAt = performance.now(); this.place(this.pos[0] + step[0], this.pos[1] + step[1]); this.onEnd?.(); }
    });
  }
}

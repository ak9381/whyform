// The design map: every real section the market's model was trained on, placed at its latent point.
// Drag the ring: the cursor is a point in model space; strings run to the real sections behind each pick.

import { nice, patternName, slotName } from './labels.js';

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

// one step of exponential smoothing: the ring closes the same share of its gap every tauMs, whatever the frame rate
export const ease = (cur, target, dtMs, tauMs = 90) => target + (cur - target) * Math.exp(-dtMs / tauMs);

export class DesignMap {
  // dark: the smart canvas look (smart.css): plain threads that end in a family glyph (glyph(family) gives its SVG), no label column.
  constructor(host, { onMove, onEnd, onStart, label, edges, dark, glyph, glide = true, height = 700 } = {}) {
    const H = this.H = height; // the drawing is 1000 wide and this tall; a host that is not 10 by 7 passes its own height so the map fills it
    this.host = host;
    this.onMove = onMove;
    this.onEnd = onEnd;
    this.onStart = onStart;
    this.dark = !!dark;
    this.glyph = glyph;
    this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.glide = glide && !this.still;
    this.svg = el('svg', { class: dark ? 'dm dm-dark' : 'dm', viewBox: `0 0 1000 ${H}`, role: 'application', tabindex: 0,
      'aria-label': label || 'Design map. Drag, or use the arrow keys, to move through the model.' }, host);
    this.gDots = el('g', { class: 'dm-dots' }, this.svg);
    this.gStrings = el('g', { class: 'dm-strings' }, this.svg);
    this.gAxes = el('g', { class: 'dm-axes' }, this.svg);
    this.gDials = el('g', { class: 'dm-dials', 'aria-hidden': 'true' }, this.svg);
    this.trail = el('polyline', { class: 'dm-trail', 'aria-hidden': 'true' }, this.svg);
    this.cursor = el('g', { class: 'dm-cursor' }, this.svg);
    this.halo = el('circle', { r: 26, class: 'dm-halo' }, this.cursor);
    el('circle', { r: 9, class: 'dm-core' }, this.cursor);
    this.tip = el('text', { class: 'dm-tip', x: 0, y: 0 }, this.svg);
    if (edges) { // four faint words on the map's edges: what moving that way does to the page
      const g = el('g', { class: 'dm-edges', 'aria-hidden': 'true' }, this.svg);
      for (const [x, y, t, a] of [[14, H / 2 + 6, edges.left, 'start'], [986, H / 2 + 6, edges.right, 'end'], [500, 30, edges.top, 'middle'], [500, H - 12, edges.bottom, 'middle']]) {
        el('text', { x, y, 'text-anchor': a, class: 'dm-edge' }, g).textContent = t;
      }
    }
    // labels keep about 12 px on screen whatever the frame's width
    new ResizeObserver(() => { const { width: w, height: h } = this.svg.getBoundingClientRect(); if (w && h) this.svg.style.setProperty('--dm-k', Math.max(1000 / w, H / h).toFixed(3)); if (this.lastDesign) this.strings(this.lastDesign); if (this.lastDials) this.dials(this.lastDials); }).observe(this.svg);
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
    for (const p of points) {
      const [bx, by] = this.toScreen(p.x, p.y);
      const [jx, jy] = jitter(p.id);
      const [sx, sy] = [bx + jx, by + jy];
      const c = el('circle', { cx: sx, cy: sy, r: 3.2, class: `dm-dot f-${FAMILY(p.pattern)}` }, this.gDots);
      c.dataset.id = p.id;
      this.dotById.set(p.id, c);
    }
    this.gAxes.replaceChildren();
    if (axes) {
      const t = (x, y, txt, anchor = 'middle') => { const n = el('text', { x, y, 'text-anchor': anchor, class: 'dm-axis' }, this.gAxes); n.textContent = txt; };
      t(16, 692, `\u2190 ${axes.x.low.map(nice).join(', ')}`, 'start'); t(984, 692, `${axes.x.high.map(nice).join(', ')} \u2192`, 'end');
      t(984, 22, `\u2191 ${axes.y.high.map(nice).join(', ')}`, 'end'); t(984, 672, `\u2193 ${axes.y.low.map(nice).join(', ')}`, 'end');
      el('path', { d: 'M500 30 V670 M30 350 H970', class: 'dm-cross' }, this.gAxes);
      // the corner labels are off the map's face; their words stay in its title (hover) and behind Why
      el('title', {}, this.gAxes).textContent = [...this.gAxes.querySelectorAll('.dm-axis')].map(n => n.textContent).join('; ');
    }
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
    this.gStrings.replaceChildren();
    for (const d of this.dotById.values()) d.classList.remove('on');
    if (!this.pos) return;
    const [cx, cy] = this.toScreen(...this.pos);
    const labels = [];
    for (const [slot, pick] of Object.entries(design)) {
      for (const [i, n] of (pick.nearest || []).entries()) {
        const dot = this.dotById.get(n.id);
        if (!dot) continue;
        dot.classList.add('on');
        const tx = +dot.getAttribute('cx'), ty = +dot.getAttribute('cy');
        const mx = (cx + tx) / 2, my = (cy + ty) / 2 - 30;
        el('path', { d: `M${cx},${cy} Q${mx},${my} ${tx},${ty}`, class: 'dm-string', ...(this.dark ? {} : { style: `stroke:${SLOT_COLOUR[slot] || 'var(--wf-ink)'}` }) }, this.gStrings);
        if (i === 0) labels.push({ slot, pick, tx, ty });
      }
    }
    if (this.dark) { // the thread to each slot's nearest section ends in its family glyph; the names are beside the page
      const k = this.#k();
      for (const l of labels) el('g', { class: 'dm-glyph', transform: `translate(${Math.min(l.tx + 5, 1000 - 20 * k)},${Math.max(l.ty - 16 * k, 2)}) scale(${0.75 * k})` }, this.gStrings).innerHTML = this.glyph?.(FAMILY(l.pick.pattern)) ?? '';
      return;
    }
    // One label per slot, in a column beside the ring cluster on the side with room. Each label takes the first height
    // where it clears the ring, every lit dot and the labels before it, and a thin leader runs back to its section.
    const k = this.#k(), gap = 17 * k;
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

  // Dials tethered to the ring by dotted lines, in one column on the roomier side.
  // groups: [{ heading, dials: [{ text, value }] }]; value (0 to 1) fills the dial's pie.
  dials(groups) {
    this.lastDials = groups;
    this.gDials.replaceChildren();
    if (!this.pos) return;
    const [cx, cy] = this.toScreen(...this.pos);
    const k = this.#k(), row = 21 * k, r = 5.5 * k;
    const { left, lx } = this.#side([cx], 30 + 26 * k), dir = left ? -1 : 1;
    const rows = groups.flatMap(g => [...(g.heading ? [{ heading: g.heading }] : []), ...g.dials]);
    const col = el('g', {}, this.gDials), pies = [];
    let y = Math.max(row, Math.min(cy - (rows.length - 1) * row / 2, this.H - 10 - rows.length * row));
    for (const d of rows) {
      const t = el('text', { x: lx + dir * (d.heading ? -r : r + 5 * k), y: y + 4 * k, 'text-anchor': left ? 'end' : 'start', class: d.heading ? 'dm-dial-h' : 'dm-dial' }, col);
      t.textContent = d.heading ?? d.text;
      if (!d.heading) {
        const v = Math.min(1, Math.max(0, d.value)), a = v * 2 * Math.PI;
        el('circle', { cx: lx, cy: y, r, class: 'dm-pie-ring' }, col);
        if (v > 0.999) el('circle', { cx: lx, cy: y, r, class: 'dm-pie' }, col);
        else if (v > 0) el('path', { d: `M${lx},${y} v${-r} A${r},${r} 0 ${v > 0.5 ? 1 : 0} 1 ${lx + r * Math.sin(a)},${y - r * Math.cos(a)} Z`, class: 'dm-pie' }, col);
        pies.push(y);
      }
      y += row;
    }
    const b = col.getBBox(), dx = b.x < 8 ? 8 - b.x : Math.min(0, 992 - (b.x + b.width)); // the column never leaves the map
    if (dx) col.setAttribute('transform', `translate(${dx},0)`);
    col.prepend(el('rect', { x: b.x - 4 * k, y: b.y - 3 * k, width: b.width + 8 * k, height: b.height + 6 * k, rx: 3 * k, class: 'dm-dial-bg' })); // dials stay readable over dots and glyphs
    for (const py of pies) {
      const ex = lx + dx - dir * (r + 2 * k), len = Math.hypot(ex - cx, py - cy) || 1;
      this.gDials.insertBefore(el('path', { d: `M${cx + (ex - cx) / len * 28},${cy + (py - cy) / len * 28} L${ex},${py}`, class: 'dm-tether' }), col);
    }
  }

  #wire() {
    const at = ev => {
      const r = this.svg.getBoundingClientRect();
      const sx = (ev.clientX - r.left) / r.width * 1000, sy = (ev.clientY - r.top) / r.height * this.H;
      return this.toModel(sx, sy);
    };
    const finish = () => { this.ending = false; this.onEnd?.(); this.trailT = setTimeout(() => { this.pts = []; this.trail.setAttribute('points', ''); }, 600); };
    // glide: the pointer sets a target and the ring eases to it frame by frame; onMove fires where the ring really is
    const step = () => {
      const now = performance.now(), dt = now - this.glideAt, [sx, sy] = this.toScreen(...this.pos), [tx, ty] = this.target;
      this.glideAt = now;
      let nx = ease(sx, tx, dt), ny = ease(sy, ty, dt);
      const done = Math.hypot(tx - nx, ty - ny) < 0.5;
      if (done) [nx, ny] = [tx, ty];
      this.place(...this.toModel(nx, ny));
      this.pts = [...(this.pts || []), `${nx.toFixed(1)},${ny.toFixed(1)}`].slice(-24);
      this.trail.setAttribute('points', this.pts.join(' '));
      this.raf = done ? 0 : requestAnimationFrame(step);
      if (done && this.ending) finish();
    };
    const move = ev => {
      const [x, y] = at(ev);
      if (!this.glide || !this.pos) return this.place(x, y);
      const { x0, x1, y0, y1 } = this.ext; // the target stays on the map, or the ring would never arrive
      this.target = this.toScreen(Math.min(x1, Math.max(x0, x)), Math.min(y1, Math.max(y0, y)));
      if (!this.raf) { this.glideAt = performance.now(); this.raf = requestAnimationFrame(step); }
    };
    const end = () => {
      if (!this.dragging) return;
      this.dragging = false; this.svg.classList.remove('dragging');
      if (this.raf) this.ending = true; else finish(); // the ring finishes its glide, then onEnd fires once
    };
    this.svg.addEventListener('pointerdown', ev => {
      if (this.ending) finish(); // a new drag began while the last one was still settling
      clearTimeout(this.trailT);
      this.svg.setPointerCapture(ev.pointerId); this.dragging = true; this.svg.classList.add('dragging'); this.onStart?.(); move(ev);
    });
    this.svg.addEventListener('pointermove', ev => {
      if (this.dragging) { move(ev); return; }
      const dot = ev.target.closest?.('.dm-dot');
      const p = dot && this.points.find(q => q.id === dot.dataset.id);
      if (p) {
        this.tip.textContent = `${nice(p.site).replace(/^./, c => c.toUpperCase())}: ${nice(p.pattern)}`;
        this.tip.setAttribute('x', +dot.getAttribute('cx') + 8); this.tip.setAttribute('y', +dot.getAttribute('cy') - 8);
      } else this.tip.textContent = '';
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) this.svg.addEventListener(type, end);
    this.svg.addEventListener('keydown', ev => {
      const { x0, x1, y0, y1 } = this.ext;
      const step = { ArrowLeft: [-(x1 - x0) / 40, 0], ArrowRight: [(x1 - x0) / 40, 0], ArrowUp: [0, (y1 - y0) / 40], ArrowDown: [0, -(y1 - y0) / 40] }[ev.key];
      // a run of key presses less than a second apart is one drag
      if (step && this.pos) { ev.preventDefault(); if (performance.now() - (this.keyAt ?? -1e4) > 1000) this.onStart?.(); this.keyAt = performance.now(); this.place(this.pos[0] + step[0], this.pos[1] + step[1]); this.onEnd?.(); }
    });
  }
}

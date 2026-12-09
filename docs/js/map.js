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

export class DesignMap {
  constructor(host, { onMove, onEnd, label, edges } = {}) {
    this.host = host;
    this.onMove = onMove;
    this.onEnd = onEnd;
    this.svg = el('svg', { class: 'dm', viewBox: '0 0 1000 700', role: 'application', tabindex: 0,
      'aria-label': label || 'Design map. Drag, or use the arrow keys, to move through the model.' }, host);
    this.gDots = el('g', { class: 'dm-dots' }, this.svg);
    this.gStrings = el('g', { class: 'dm-strings' }, this.svg);
    this.gAxes = el('g', { class: 'dm-axes' }, this.svg);
    this.cursor = el('g', { class: 'dm-cursor' }, this.svg);
    el('circle', { r: 26, class: 'dm-halo' }, this.cursor);
    el('circle', { r: 9, class: 'dm-core' }, this.cursor);
    this.tip = el('text', { class: 'dm-tip', x: 0, y: 0 }, this.svg);
    if (edges) { // four faint words on the map's edges: what moving that way does to the page
      const g = el('g', { class: 'dm-edges', 'aria-hidden': 'true' }, this.svg);
      for (const [x, y, t, a] of [[14, 356, edges.left, 'start'], [986, 356, edges.right, 'end'], [500, 30, edges.top, 'middle'], [500, 688, edges.bottom, 'middle']]) {
        el('text', { x, y, 'text-anchor': a, class: 'dm-edge' }, g).textContent = t;
      }
    }
    // labels keep about 12 px on screen whatever the frame's width
    new ResizeObserver(() => { const { width: w, height: h } = this.svg.getBoundingClientRect(); if (w && h) this.svg.style.setProperty('--dm-k', Math.max(1000 / w, 700 / h).toFixed(3)); if (this.lastDesign) this.strings(this.lastDesign); }).observe(this.svg);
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
    return [30 + (x - x0) / (x1 - x0) * 940, 670 - (y - y0) / (y1 - y0) * 640];
  }
  toModel(sx, sy) {
    const { x0, x1, y0, y1 } = this.ext;
    return [x0 + (sx - 30) / 940 * (x1 - x0), y0 + (670 - sy) / 640 * (y1 - y0)];
  }

  place(x, y, { emit = true } = {}) {
    const { x0, x1, y0, y1 } = this.ext;
    this.pos = [Math.min(x1, Math.max(x0, x)), Math.min(y1, Math.max(y0, y))];
    const [sx, sy] = this.toScreen(...this.pos);
    this.cursor.setAttribute('transform', `translate(${sx},${sy})`);
    if (emit) this.onMove?.(...this.pos);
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
        el('path', { d: `M${cx},${cy} Q${mx},${my} ${tx},${ty}`, class: 'dm-string', style: `stroke:${SLOT_COLOUR[slot] || 'var(--wf-ink)'}` }, this.gStrings);
        if (i === 0) labels.push({ slot, pick, tx, ty });
      }
    }
    // One label per slot, in a column beside the ring cluster on the side with room. Each label takes the first height
    // where it clears the ring, every lit dot and the labels before it, and a thin leader runs back to its section.
    const k = parseFloat(this.svg.style.getPropertyValue('--dm-k')) || 1.5, gap = 17 * k;
    const xs = [cx, ...labels.map(l => l.tx)], out = 36 + 12 * k;
    const left = Math.min(...xs) - out > 1000 - (Math.max(...xs) + out); // the side with more room
    const lx = left ? Math.min(...xs) - out : Math.max(...xs) + out;
    const boxes = [{ x: cx - 30, y: cy - 30, w: 60, h: 60 }, ...[...this.gDots.querySelectorAll('.dm-dot.on')].map(d => ({ x: +d.getAttribute('cx') - 7, y: +d.getAttribute('cy') - 7, w: 14, h: 14 })),
      ...[...this.svg.querySelectorAll('.dm-edge')].map(t => { const b = t.getBBox(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })];
    const hits = r => boxes.some(o => r.x < o.x + o.w && o.x < r.x + r.width && r.y < o.y + o.h && o.y < r.y + r.height); // r: an SVG bbox
    let y = Math.max(30, Math.min(Math.min(...labels.map(l => l.ty)) - gap, 668 - labels.length * gap)); // the column stays on the map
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

  #wire() {
    const at = ev => {
      const r = this.svg.getBoundingClientRect();
      const sx = (ev.clientX - r.left) / r.width * 1000, sy = (ev.clientY - r.top) / r.height * 700;
      return this.toModel(sx, sy);
    };
    this.svg.addEventListener('pointerdown', ev => { this.svg.setPointerCapture(ev.pointerId); this.dragging = true; this.place(...at(ev)); });
    this.svg.addEventListener('pointermove', ev => {
      if (this.dragging) { this.place(...at(ev)); return; }
      const dot = ev.target.closest?.('.dm-dot');
      const p = dot && this.points.find(q => q.id === dot.dataset.id);
      if (p) {
        this.tip.textContent = `${nice(p.site).replace(/^./, c => c.toUpperCase())}: ${nice(p.pattern)}`;
        this.tip.setAttribute('x', +dot.getAttribute('cx') + 8); this.tip.setAttribute('y', +dot.getAttribute('cy') - 8);
      } else this.tip.textContent = '';
    });
    this.svg.addEventListener('pointerup', () => { if (this.dragging) { this.dragging = false; this.onEnd?.(); } });
    this.svg.addEventListener('keydown', ev => {
      const { x0, x1, y0, y1 } = this.ext;
      const step = { ArrowLeft: [-(x1 - x0) / 40, 0], ArrowRight: [(x1 - x0) / 40, 0], ArrowUp: [0, (y1 - y0) / 40], ArrowDown: [0, -(y1 - y0) / 40] }[ev.key];
      if (step && this.pos) { ev.preventDefault(); this.place(this.pos[0] + step[0], this.pos[1] + step[1]); this.onEnd?.(); }
    });
  }
}

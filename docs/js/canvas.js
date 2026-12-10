// An Iris-style graph canvas: curved, colour-coded strings on a dot grid. Eye (radial) or tree layout,
// a spacing control, pan, zoom, drag, fit to view, and a ripple that runs along a path.

import { lineName, nice, factName } from './labels.js';
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};

export const LAYERS = {
  hub: { name: 'Product', colour: 'var(--wf-red)' },
  food: { name: 'Recipe and ingredient taxonomy', colour: 'var(--wf-teal)' },
  price: { name: 'Price and proof facts', colour: 'var(--wf-blue)' },
  claims: { name: 'Lines on every surface', colour: 'var(--wf-ink-soft)' },
  reader: { name: 'Reader worries', colour: 'var(--wf-plum)' },
  rival: { name: 'Rival product', colour: 'var(--wf-grey)' },
  taste: { name: 'Client taste', colour: 'var(--wf-ochre)' },
};

// Angular sector for each layer in the eye view, in degrees clockwise from the top.
const SECTOR = { food: [-78, 78], price: [96, 150], claims: [150, 238], reader: [238, 282], rival: [78, 96], taste: [282, 300] };
const FOOD_FACTS = new Set(['allergens', 'vegan', 'vegetarian']);

export function layerOf(n, foodSet) {
  if (n.label === 'Product') return n.id.includes('~rival') ? 'rival' : 'hub';
  if (n.label === 'Part' || n.label === 'Ingredient') return foodSet.has(n.key) ? 'food' : 'rival';
  if (n.label === 'Fact') {
    const key = n.id.split(':').pop();
    if (FOOD_FACTS.has(key)) return 'food';
    if (key.startsWith('rival')) return 'rival';
    return 'price';
  }
  if (n.label === 'Claim') return 'claims';
  if (n.label === 'Concern' || n.label === 'Viewer' || n.label === 'Role') return 'reader';
  return 'taste';
}

export function shortLabel(n) {
  if (n.label === 'Ingredient' || n.label === 'Allergen') return nice(n.id); // the canonical id is in the node's title
  if (n.label === 'Fact') return factName(n.id.split(':').pop());
  if (n.label === 'Claim') return lineName(n.id.split(':').pop());
  if (n.label === 'Part') return n.name || n.id.split('/').pop();
  if (n.label === 'Concern') return n.question || n.id;
  return n.name || n.id;
}

export class GraphCanvas {
  constructor(host, { onSelect } = {}) {
    this.host = host;
    this.onSelect = onSelect;
    this.mode = 'eye';
    this.spacing = 1;
    this.view = { x: 0, y: 0, k: 1 };
    this.svg = el('svg', { class: 'gc', role: 'group', 'aria-label': 'Graph of the product, its facts and every line it writes' }, host);
    this.root = el('g', {}, this.svg);
    this.gEdges = el('g', { class: 'gc-edges' }, this.root);
    this.gNodes = el('g', { class: 'gc-nodes' }, this.root);
    this.pinned = new Map();
    this.#wire();
  }

  setData({ nodes, edges }) {
    this.nodes = nodes.map(n => ({ ...n }));
    this.edges = edges.filter(e => e.from !== e.to);
    this.byKey = new Map(this.nodes.map(n => [n.key, n]));
    const hub = this.nodes.find(n => n.label === 'Product' && !n.id.includes('~rival'));
    this.hub = hub;
    // BFS distance from the product over undirected edges; food set = recipe side of the hub
    const adj = new Map(this.nodes.map(n => [n.key, []]));
    for (const e of this.edges) { adj.get(e.from)?.push(e.to); adj.get(e.to)?.push(e.from); }
    this.adj = adj;
    const dist = new Map([[hub.key, 0]]);
    const parent = new Map();
    const queue = [hub.key];
    const rivalKeys = new Set(this.nodes.filter(n => n.label === 'Product' && n.id.includes('~rival')).map(n => n.key));
    while (queue.length) {
      const k = queue.shift();
      for (const m of adj.get(k) || []) if (!dist.has(m)) { dist.set(m, dist.get(k) + 1); parent.set(m, k); queue.push(m); }
    }
    const food = new Set();
    const viaRival = new Set(rivalKeys);
    const containsDown = (start, into) => {
      const st = [start];
      while (st.length) {
        const k = st.pop();
        for (const e of this.edges) if (e.from === k && (e.type === 'CONTAINS' || e.type === 'IS_A') && !into.has(e.to)) { into.add(e.to); st.push(e.to); }
      }
    };
    containsDown(hub.key, food);
    for (const r of rivalKeys) containsDown(r, viaRival);
    for (const n of this.nodes) {
      n.dist = dist.get(n.key) ?? 6;
      n.parent = parent.get(n.key);
      n.layer = layerOf(n, food);
      if (n.layer === 'food' && viaRival.has(n.key) && !food.has(n.key)) n.layer = 'rival';
    }
    const box = this.host.getBoundingClientRect(); // the eye view stretches to a wide frame, so the graph fills it
    this.aspect = box.height ? Math.min(1.9, Math.max(1, box.width / box.height)) : 1;
    this.layout();
    this.draw();
    this.fit();
  }

  setMode(mode) { this.mode = mode; this.layout(); this.draw(); this.fit(); }
  setSpacing(s) { this.spacing = s; this.layout(); this.placedAt = 0; this.draw(); }

  layout() {
    const groups = new Map();
    for (const n of this.nodes) {
      if (n === this.hub) continue;
      const g = `${n.layer}|${n.dist}`;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(n);
    }
    this.hub.x = 0; this.hub.y = 0; this.hub.a = 0;
    const order = [...groups.keys()].sort((a, b) => +a.split('|')[1] - +b.split('|')[1]);
    for (const g of order) {
      const [layer, d] = g.split('|');
      const list = groups.get(g);
      // keep children near their parent: sort by the parent's angle (eye) or y (tree)
      list.sort((p, q) => ((this.byKey.get(p.parent)?.a ?? 0) - (this.byKey.get(q.parent)?.a ?? 0)) || p.key.localeCompare(q.key));
      const [a0, a1] = SECTOR[layer] || [0, 360];
      list.forEach((n, i) => {
        const t = list.length === 1 ? 0.5 : i / (list.length - 1);
        n.a = a0 + (a1 - a0) * t;
        if (this.mode === 'eye') {
          const r = (layer === 'claims' ? 430 : 92 + 92 * (+d)) * this.spacing;
          const rad = (n.a - 90) * Math.PI / 180;
          n.x = Math.cos(rad) * r * (this.aspect || 1); n.y = Math.sin(rad) * r;
        } else {
          const lanes = Object.keys(SECTOR);
          const lane = lanes.indexOf(layer);
          n.x = (layer === 'claims' ? 6 : +d) * 190 * this.spacing;
          n.y = (lane * 260 + (i - list.length / 2) * 26) * this.spacing;
        }
      });
    }
    for (const [key, p] of this.pinned) { const n = this.byKey.get(key); if (n) { n.x = p.x; n.y = p.y; } }
  }

  curve(a, b) {
    if (this.mode === 'tree') {
      const mx = (a.x + b.x) / 2;
      return `M${a.x},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x},${b.y}`;
    }
    // radial S-curve: leave each node along its own spoke
    const out = p => { const len = Math.hypot(p.x, p.y) || 1; return [p.x / len, p.y / len]; };
    const [ax, ay] = out(a), [bx, by] = out(b);
    const k = Math.hypot(b.x - a.x, b.y - a.y) * 0.38;
    return `M${a.x},${a.y} C${a.x + ax * k},${a.y + ay * k} ${b.x - bx * k},${b.y - by * k} ${b.x},${b.y}`;
  }

  draw() {
    this.gEdges.replaceChildren(); this.gNodes.replaceChildren();
    this.edgeEls = new Map();
    for (const e of this.edges) {
      const a = this.byKey.get(e.from), b = this.byKey.get(e.to);
      if (!a || !b) continue;
      const layer = b.layer === 'claims' ? a.layer : b.layer;
      const p = el('path', { d: this.curve(a, b), class: `gc-e gc-${layer}${a.layer === 'claims' || b.layer === 'claims' ? ' gc-out' : ''}`, 'data-type': e.type }, this.gEdges);
      this.edgeEls.set(`${e.from}>${e.to}`, p);
    }
    this.nodeEls = new Map();
    this.placedAt = 0;
    const many = this.nodes.length > 140;
    for (const n of this.nodes) {
      // the bar's own recipe keeps its labels on screen; its diet facts stand in one column under the bar
      const col = n.layer === 'food' && n.label === 'Fact' && n.dist === 1;
      const near = col || (n.layer === 'food' && ['Ingredient', 'Part'].includes(n.label) && n.dist <= 2);
      const g = el('g', { class: `gc-n gc-${n.layer} gc-${n.label.toLowerCase()}${near ? ' gc-near' : ''}${col ? ' gc-fcol' : ''}`, transform: `translate(${n.x},${n.y})`, tabindex: 0,
        role: 'button', 'aria-label': `${n.label} ${shortLabel(n)}` }, this.gNodes);
      g.dataset.key = n.key;
      el('title', {}, g).textContent = n.id;
      const label = shortLabel(n);
      if (n === this.hub) {
        el('circle', { r: 30, class: 'gc-hub' }, g);
        const t = el('text', { y: 54, 'text-anchor': 'middle', class: 'gc-t gc-serif' }, g); t.textContent = n.name || n.id;
      } else if (n.label === 'Fact' || n.label === 'Part' || n.label === 'Concern') {
        const w = Math.min(220, 14 + label.length * (n.label === 'Concern' ? 6.3 : 6.8));
        el('rect', { x: -w / 2, y: -11, width: w, height: 22, rx: n.label === 'Concern' ? 11 : 2, class: 'gc-box', style: `--bx:${-w / 2}px;--bw:${w}px` }, g);
        const t = el('text', { y: 4, 'text-anchor': 'middle', class: `gc-t ${n.label === 'Concern' ? '' : 'gc-mono'}` }, g); t.textContent = label;
      } else if (n.label === 'Claim') {
        el('circle', { r: 6, class: 'gc-dot' }, g);
        const t = el('text', { x: 10, y: 4, class: 'gc-t gc-mono' }, g); t.textContent = label;
      } else {
        el('circle', { r: n.label === 'Product' ? 16 : 5.5, class: 'gc-dot' }, g);
        if (!many || n.dist <= 2 || n.label === 'Product') {
          const left = n.x < 0; // a label on the left half reads away from the centre, so neighbours do not overlap
          const t = el('text', { x: left ? -9 : 9, y: 4, 'text-anchor': left ? 'end' : 'start', class: 'gc-t gc-mono' }, g); t.textContent = label;
        }
      }
      this.nodeEls.set(n.key, g);
    }
    this.#apply();
  }

  fit() {
    const box = this.host.getBoundingClientRect();
    if (!box.width || !this.nodes?.length) return;
    const xs = this.nodes.map(n => n.x), ys = this.nodes.map(n => n.y);
    const [x0, x1, y0, y1] = [Math.min(...xs) - 120, Math.max(...xs) + 200, Math.min(...ys) - 70, Math.max(...ys) + 80];
    const k = Math.min(box.width / (x1 - x0), box.height / (y1 - y0), 1.6);
    this.view = { k, x: box.width / 2 - k * (x0 + x1) / 2, y: box.height / 2 - k * (y0 + y1) / 2 };
    this.#apply();
  }

  // Highlight a chain of node keys and run the ripple along it, hop by hop.
  ripple(keys) {
    this.svg.classList.add('gc-dim');
    for (const g of this.nodeEls.values()) g.classList.remove('on');
    for (const p of this.edgeEls.values()) p.classList.remove('on', 'run');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    keys.forEach((k, i) => {
      const g = this.nodeEls.get(k);
      setTimeout(() => g?.classList.add('on'), reduced ? 0 : i * 260);
      if (i) {
        const p = this.edgeEls.get(`${keys[i - 1]}>${k}`) || this.edgeEls.get(`${k}>${keys[i - 1]}`);
        if (p) {
          const len = p.getTotalLength();
          p.style.strokeDasharray = `${len}`; p.style.strokeDashoffset = reduced ? 0 : `${len}`;
          setTimeout(() => { p.classList.add('on', 'run'); p.style.strokeDashoffset = '0'; }, reduced ? 0 : (i - 1) * 260);
        }
      }
    });
  }

  clearRipple() {
    this.svg.classList.remove('gc-dim');
    for (const g of this.nodeEls.values()) g.classList.remove('on');
    for (const p of this.edgeEls.values()) { p.classList.remove('on', 'run'); p.style.strokeDasharray = ''; p.style.strokeDashoffset = ''; }
  }

  #apply() {
    this.root.setAttribute('transform', `translate(${this.view.x},${this.view.y}) scale(${this.view.k})`);
    const inv = Math.min(3, 1 / Math.min(1, this.view.k));
    this.svg.style.setProperty('--gc-inv', inv.toFixed(3)); // labels that stay on keep their screen size
    if (this.placedAt !== inv) { this.placedAt = inv; this.placeLabels(inv); } // a pan keeps the scale: nothing to redo
  }

  // The always-on labels, placed so none overlaps another. The diet facts stack in one column under the bar; each recipe
  // label tries eight spots round its dot and takes the first clear one. A label with no clear spot waits for hover or focus.
  placeLabels(inv) {
    if (!this.nodeEls?.size || !this.svg.isConnected || !this.host.getBoundingClientRect().width) return;
    const boxes = [];
    const rectOf = (n, t) => { const b = t.getBBox(); return { x: n.x + b.x * inv - 3 * inv, y: n.y + b.y * inv - 2 * inv, w: b.width * inv + 6 * inv, h: b.height * inv + 4 * inv }; };
    const hits = r => boxes.some(o => r.x < o.x + o.w && o.x < r.x + r.w && r.y < o.y + o.h && o.y < r.y + r.h);
    const hub = this.hub, hubT = this.nodeEls.get(hub.key)?.querySelector('.gc-t');
    boxes.push({ x: hub.x - 34, y: hub.y - 34, w: 68, h: 68 });
    if (hubT) { const b = hubT.getBBox(), s = inv * .8; boxes.push({ x: hub.x + b.x * s, y: hub.y + b.y * s, w: b.width * s, h: b.height * s }); }
    // the column: under the bar's name, one box under another
    const col = this.nodes.filter(n => this.nodeEls.get(n.key)?.classList.contains('gc-fcol') && !this.pinned.has(n.key));
    let y = (boxes.at(-1) ? boxes.at(-1).y + boxes.at(-1).h : hub.y + 60) + 22 * inv;
    for (const n of col) {
      n.x = hub.x; n.y = y; y += 30 * inv;
      this.nodeEls.get(n.key).setAttribute('transform', `translate(${n.x},${n.y})`);
      for (const e of this.edges) if (e.from === n.key || e.to === n.key) this.edgeEls.get(`${e.from}>${e.to}`)?.setAttribute('d', this.curve(this.byKey.get(e.from), this.byKey.get(e.to)));
    }
    for (const n of this.nodes) {
      const g = this.nodeEls.get(n.key);
      if (g?.classList.contains('gc-near') && n.label !== 'Ingredient') boxes.push(rectOf(n, g.querySelector('.gc-box') || g.querySelector('.gc-t')));
      else if (g?.classList.contains('gc-near')) boxes.push({ x: n.x - 6, y: n.y - 6, w: 12, h: 12 });
    }
    const spots = [[9, 4, 'start'], [-9, 4, 'end'], [9, -6, 'start'], [-9, -6, 'end'], [9, 14, 'start'], [-9, 14, 'end'], [0, -10, 'middle'], [0, 18, 'middle']];
    for (const n of this.nodes.filter(m => m.label === 'Ingredient' && this.nodeEls.get(m.key)?.classList.contains('gc-near')).sort((a, b) => a.y - b.y)) {
      const g = this.nodeEls.get(n.key), t = g.querySelector('.gc-t');
      if (!t) continue;
      const order = n.x < 0 ? [1, 3, 5, 0, 2, 4, 6, 7].map(i => spots[i]) : spots;
      let ok = null;
      for (const [x, yy, anchor] of order) {
        t.setAttribute('x', x); t.setAttribute('y', yy); t.setAttribute('text-anchor', anchor);
        const r = rectOf(n, t);
        if (!hits(r)) { ok = r; break; }
      }
      g.classList.toggle('gc-lh', !ok);
      if (ok) boxes.push(ok); else { t.setAttribute('x', order[0][0]); t.setAttribute('y', order[0][1]); t.setAttribute('text-anchor', order[0][2]); }
    }
  }

  #wire() {
    let drag = null;
    const pt = ev => ({ x: (ev.offsetX - this.view.x) / this.view.k, y: (ev.offsetY - this.view.y) / this.view.k });
    this.svg.addEventListener('pointerdown', ev => {
      const g = ev.target.closest('.gc-n');
      drag = g ? { node: this.byKey.get(g.dataset.key), start: pt(ev), moved: false }
        : { pan: true, sx: ev.clientX - this.view.x, sy: ev.clientY - this.view.y };
      this.svg.setPointerCapture(ev.pointerId);
    });
    this.svg.addEventListener('pointermove', ev => {
      if (!drag) return;
      if (drag.pan) { this.view.x = ev.clientX - drag.sx; this.view.y = ev.clientY - drag.sy; this.#apply(); return; }
      const p = pt(ev);
      if (Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > 3) drag.moved = true;
      if (drag.moved) {
        drag.node.x = p.x; drag.node.y = p.y; this.pinned.set(drag.node.key, { x: p.x, y: p.y });
        this.nodeEls.get(drag.node.key).setAttribute('transform', `translate(${p.x},${p.y})`);
        for (const e of this.edges) if (e.from === drag.node.key || e.to === drag.node.key) {
          this.edgeEls.get(`${e.from}>${e.to}`)?.setAttribute('d', this.curve(this.byKey.get(e.from), this.byKey.get(e.to)));
        }
      }
    });
    this.svg.addEventListener('pointerup', () => {
      if (drag?.node && !drag.moved) this.select(drag.node.key);
      drag = null;
    });
    // The wheel zooms only once the graph was clicked (until the pointer leaves) or with Ctrl or Cmd held; otherwise the page scrolls.
    let armed = false;
    this.svg.addEventListener('pointerdown', () => { armed = true; });
    this.svg.addEventListener('pointerleave', () => { armed = false; });
    this.svg.addEventListener('wheel', ev => {
      if (!armed && !ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      const k = Math.max(0.25, Math.min(3, this.view.k * (ev.deltaY < 0 ? 1.12 : 1 / 1.12)));
      this.view.x = ev.offsetX - (ev.offsetX - this.view.x) * (k / this.view.k);
      this.view.y = ev.offsetY - (ev.offsetY - this.view.y) * (k / this.view.k);
      this.view.k = k; this.#apply();
    }, { passive: false });
    this.svg.addEventListener('keydown', ev => {
      const g = ev.target.closest?.('.gc-n');
      if (g && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); this.select(g.dataset.key); }
    });
  }

  resetPlacements() { this.pinned.clear(); this.spacing = 1; this.layout(); this.draw(); this.fit(); }

  select(key) {
    for (const g of this.nodeEls.values()) g.classList.remove('sel');
    this.nodeEls.get(key)?.classList.add('sel');
    this.onSelect?.(this.byKey.get(key), (this.adj.get(key) || []).map(k => this.byKey.get(k)).filter(Boolean));
  }
}

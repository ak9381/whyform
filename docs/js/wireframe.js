// A section drawn as a wireframe, from its breakdown in the graph: box aspect, component types and counts, image
// count. Pure and deterministic: same section, same SVG string. No word from the captured site is ever drawn.
//   section: { bbox: [x, y, w, h], layout, components: [{ type, count, variant }], images: [{ role, count }] }
//   (bbox, layout are Section properties; components are its HAS_ELEMENT edges; images its SHOWS edges)
const INK = '#1c1c1f', SOFT = '#c9c9d1', FAINT = '#eeeef2', PAPER = '#ffffff';
const r1 = v => Math.round(v * 10) / 10;
const rect = (x, y, w, h, o = {}) => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(Math.max(w, 0))}" height="${r1(Math.max(h, 0))}" rx="${r1(o.rx ?? 2)}" fill="${o.fill || 'none'}"${o.stroke === null ? '' : ` stroke="${o.stroke || INK}"`}${o.dash ? ' stroke-dasharray="3 2"' : ''}${o.cls ? ` class="${o.cls}"` : ''}/>`;
const line = (x1, y1, x2, y2, c = INK) => `<path d="M${r1(x1)} ${r1(y1)}L${r1(x2)} ${r1(y2)}" stroke="${c}"/>`;
const bar = (x, y, w, t, c = SOFT) => rect(x, y, w, t, { rx: t / 2, fill: c, stroke: null });

// n cells in a grid that fills the box; cols picked so cells stay near the wanted aspect (w / h)
function grid(n, x, y, w, h, gap, aspect, draw) {
  let cols = 1, best = Infinity;
  for (let c = 1; c <= n; c++) {
    const rows = Math.ceil(n / c), a = ((w - gap * (c - 1)) / c) / ((h - gap * (rows - 1)) / rows);
    const d = Math.abs(Math.log(a / aspect));
    if (d < best) { best = d; cols = c; }
  }
  const rows = Math.ceil(n / cols), cw = (w - gap * (cols - 1)) / cols, ch = (h - gap * (rows - 1)) / rows;
  let out = '';
  for (let i = 0; i < n; i++) out += draw(x + (i % cols) * (cw + gap), y + Math.floor(i / cols) * (ch + gap), cw, ch, i);
  return out;
}

const crossed = (x, y, w, h) => rect(x, y, w, h, { fill: FAINT, cls: 'wf-media' }) + line(x, y, x + w, y + h, SOFT) + line(x + w, y, x, y + h, SOFT);
const lines = (x, y, w, h, u, centre) => { // one thick heading line, then thin body lines; no words
  const n = Math.max(1, Math.min(3, Math.floor((h - u) / (u * 0.9)))), widths = [0.62, 0.9, 0.74, 0.5];
  let out = '';
  for (let i = 0; i < n; i++) {
    const lw = w * widths[i], t = i ? u * 0.28 : u * 0.6;
    out += bar(centre ? x + (w - lw) / 2 : x, y + i * u * 0.95 + (i ? u * 0.3 : 0), lw, t, i ? SOFT : INK);
  }
  return out;
};

// each drawer fills the box it is given; u is the base unit (page width / 40)
const DRAW = {
  'top-bar': (x, y, w, h, u, n, c) => rect(x, y + h / 2 - u * 0.5, u * 2.2, u, { fill: INK, stroke: null })
    + [0, 1, 2, 3].map(i => bar(x + w * 0.36 + i * u * 3.2, y + h / 2 - u * 0.14, u * 2.2, u * 0.28)).join('')
    + rect(x + w - u * 4, y + h / 2 - u * 0.6, u * 4, u * 1.2, { rx: u * 0.6, fill: c.accent, stroke: null, cls: 'wf-pill' }),
  text: (x, y, w, h, u, n, c) => lines(c.split ? x : x + w * 0.15, y, c.split ? w : w * 0.7, h, u, !c.split),
  button: (x, y, w, h, u, n, c) => { // pills; the first is the accent
    const pw = Math.min(u * 6, (w - u * (n - 1)) / n), ph = Math.min(h, u * 1.7), x0 = c.split ? x : x + (w - n * pw - (n - 1) * u) / 2;
    return Array.from({ length: n }, (_, i) => rect(x0 + i * (pw + u), y + (h - ph) / 2, pw, ph, { rx: ph / 2, fill: i ? PAPER : c.accent, stroke: i ? INK : c.accent, cls: 'wf-pill' })).join('');
  },
  'text-input': (x, y, w, h, u, n, c) => { // inputs: a box, a short placeholder line
    const iw = Math.min(u * 11, (w - u * (n - 1)) / n), ih = Math.min(h, u * 1.8), x0 = c.split ? x : x + (w - n * iw - (n - 1) * u) / 2;
    return Array.from({ length: n }, (_, i) => rect(x0 + i * (iw + u), y + (h - ih) / 2, iw, ih, { cls: 'wf-input' }) + bar(x0 + i * (iw + u) + u * 0.6, y + h / 2 - u * 0.14, iw * 0.4, u * 0.28)).join('');
  },
  tabs: (x, y, w, h, u, n) => line(x, y + h * 0.8, x + w, y + h * 0.8, SOFT)
    + Array.from({ length: n }, (_, i) => bar(x + i * u * 5, y + h * 0.4, u * 3.4, u * 0.32, i ? SOFT : INK)).join('') + bar(x, y + h * 0.8 - u * 0.1, u * 3.4, u * 0.2, INK),
  'image-media': (x, y, w, h, u, n) => grid(n, x, y, w, h, u * 0.6, 1.4, crossed),
  'video-player': (x, y, w, h, u, n) => grid(n, x, y, w, h, u * 0.6, 1.6, (a, b, cw, ch) => {
    const s = Math.min(cw, ch) * 0.16, cx = a + cw / 2, cy = b + ch / 2;
    return rect(a, b, cw, ch, { fill: FAINT, cls: 'wf-media' }) + `<path d="M${r1(cx - s * 0.7)} ${r1(cy - s)}L${r1(cx + s)} ${r1(cy)}L${r1(cx - s * 0.7)} ${r1(cy + s)}Z" fill="${INK}"/>`;
  }),
  card: (x, y, w, h, u, n) => grid(n, x, y, w, h, u * 0.6, 1.1, (a, b, cw, ch) => rect(a, b, cw, ch, { rx: 3, cls: 'wf-card' })
    + (ch < u * 3.6 ? bar(a + u * 0.4, b + ch / 2 - u * 0.15, cw * 0.5, u * 0.3, INK) // a short card keeps one line
      : rect(a + u * 0.4, b + u * 0.4, cw - u * 0.8, ch * 0.45, { fill: FAINT, stroke: null })
        + bar(a + u * 0.4, b + ch * 0.62, cw * 0.6, u * 0.3, INK) + bar(a + u * 0.4, b + ch * 0.62 + u * 0.7, cw * 0.8, u * 0.22))),
  'stat-tile': (x, y, w, h, u, n) => grid(n, x, y, w, h, u * 0.6, 2.2, (a, b, cw, ch) => rect(a, b, cw, ch, { rx: 3, cls: 'wf-stat' })
    + (ch < u * 2 ? bar(a + cw * 0.2, b + ch / 2 - u * 0.15, cw * 0.4, u * 0.3, INK)
      : bar(a + cw * 0.2, b + ch * 0.3, cw * 0.36, Math.min(u * 0.7, ch * 0.22), INK) + bar(a + cw * 0.2, b + ch * 0.66, cw * 0.6, u * 0.22))),
  'logo-strip': (x, y, w, h, u, n) => grid(n, x, y, w, h, u * 1.2, 3, (a, b, cw, ch) => rect(a, b + ch * 0.2, cw, ch * 0.6, { rx: ch * 0.3, fill: SOFT, stroke: null, cls: 'wf-logo' })),
  table: (x, y, w, h, u) => rect(x, y, w, h, { cls: 'wf-table' }) + rect(x, y, w, h / 4, { fill: FAINT })
    + [1, 2, 3].map(i => line(x, y + h * i / 4, x + w, y + h * i / 4, SOFT) + line(x + w * i / 4, y, x + w * i / 4, y + h, SOFT)).join(''),
  accordion: (x, y, w, h, u, n) => grid(n, x + w * 0.12, y, w * 0.76, h, u * 0.4, 99, (a, b, cw, ch) => rect(a, b, cw, ch, { cls: 'wf-row' })
    + bar(a + u * 0.6, b + ch / 2 - u * 0.14, cw * 0.4, u * 0.28) + `<path d="M${r1(a + cw - u * 1.4)} ${r1(b + ch / 2 - u * 0.2)}l${r1(u * 0.4)} ${r1(u * 0.4)}l${r1(u * 0.4)} ${r1(-u * 0.4)}" fill="none" stroke="${INK}"/>`),
  other: (x, y, w, h, u, n) => grid(n, x, y, w, h, u * 0.6, 3, (a, b, cw, ch) => rect(a, b, cw, ch, { dash: true, stroke: SOFT, cls: 'wf-other' })),
};
// component type -> [drawer, row weight, most items drawn, side in a split layout]
const KIND = {
  'top-bar': ['top-bar', 1.2, 1, 'top'], button: ['button', 1.3, 3, 'text'], link: ['button', 1.3, 3, 'text'],
  'text-input': ['text-input', 1.4, 3, 'text'], 'search-field': ['text-input', 1.4, 1, 'text'], select: ['text-input', 1.4, 3, 'text'],
  tabs: ['tabs', 1, 5, 'text'], 'image-media': ['image-media', 5, 6, 'media'], 'video-player': ['video-player', 5, 2, 'media'],
  card: ['card', 5, 6, 'media'], testimonial: ['card', 4, 3, 'media'], 'price-tag': ['card', 4, 4, 'media'],
  'stat-tile': ['stat-tile', 2, 4, 'media'], 'logo-strip': ['logo-strip', 1.2, 6, 'media'], table: ['table', 4, 1, 'media'],
  'data-grid': ['table', 4, 1, 'media'], accordion: ['accordion', 4, 4, 'media'],
};
const ORDER = ['top-bar', 'tabs', 'button', 'text-input', 'image-media', 'video-player', 'card', 'stat-tile', 'table', 'accordion', 'logo-strip', 'other'];

export function wireframe(section = {}, { w = 320, h, accent = '#2f6bff' } = {}) {
  const [, , bw, bh] = section.bbox || [0, 0, 1440, 600];
  h = h || Math.round(w * Math.max(0.2, Math.min(1.25, bh / bw)));
  const u = w / 40, pad = u * 1.5;
  const rows = {}; // drawer -> { n, wt, side }: types that draw alike share one row
  let carousel = false;
  for (const c of section.components || []) {
    if (c.type === 'carousel') { carousel = true; continue; }
    const [d, wt, cap, side] = KIND[c.type] || ['other', 1.2, 4, 'text'];
    const row = rows[d] || (rows[d] = { d, n: 0, wt, cap, side });
    row.n = Math.min(row.cap, row.n + (c.count || 1));
    if (c.variant === 'strip') row.strip = true;
  }
  const shown = (section.images || []).reduce((a, i) => a + (i.count || 1), 0);
  if (shown && !rows['image-media'] && !rows['video-player']) rows['image-media'] = { d: 'image-media', n: Math.min(6, shown), wt: 5, side: 'media' };
  if (carousel && !rows.card && !rows['image-media']) rows.card = { d: 'card', n: 3, wt: 5, side: 'media' };
  if (rows['stat-tile']?.strip) rows['stat-tile'].wt = 1.4; // a strip is one thin row
  const list = ORDER.filter(d => rows[d]).map(d => rows[d]);
  const top = list.filter(r => r.side === 'top'), media = list.filter(r => r.side === 'media');
  const text = [{ d: 'text', n: 1, wt: 2.6, side: 'text' }, ...list.filter(r => r.side === 'text')];
  const split = /split/.test(section.layout || '') && media.length > 0, ctx = { accent, split };
  const stack = (rs, x, y, cw, ch) => { // rows share the height by weight
    const gap = u * 0.9, total = rs.reduce((a, r) => a + r.wt, 0), free = ch - gap * (rs.length - 1);
    let out = '', at = y;
    for (const r of rs) {
      const rh = free * r.wt / total;
      out += `<g data-el="${r.d}" data-n="${r.n}">${DRAW[r.d](x, at, cw, rh, u, r.n, ctx)}</g>`;
      if (carousel && r === media[0]) { // chevrons either side and a row of dots under the first media row
        const cy = at + rh / 2;
        out += `<g data-el="carousel" fill="${PAPER}" stroke="${INK}"><circle cx="${r1(x)}" cy="${r1(cy)}" r="${r1(u * 0.8)}"/><circle cx="${r1(x + cw)}" cy="${r1(cy)}" r="${r1(u * 0.8)}"/>`
          + [0, 1, 2].map(i => `<circle cx="${r1(x + cw / 2 + (i - 1) * u * 0.9)}" cy="${r1(at + rh + gap / 2)}" r="${r1(u * 0.2)}" fill="${i ? SOFT : INK}" stroke="none"/>`).join('') + '</g>';
      }
      at += rh + gap;
    }
    return out;
  };
  const fit = (rs, ch, keep) => { while (rs.length > keep && ch < rs.length * u * 2.4) rs.pop(); return rs; }; // a short box draws fewer rows
  const topH = top.length ? u * 2.4 : 0, y0 = pad + topH, bodyH = h - pad - y0, bodyW = w - pad * 2;
  let body = top.length ? stack(top, pad, pad * 0.6, bodyW, u * 1.6) + line(0, topH + pad * 0.4, w, topH + pad * 0.4, FAINT) : '';
  if (split) {
    fit(text, bodyH, 1);
    const tw = bodyW * 0.42, th = Math.min(bodyH, u * 3.4 * text.length);
    body += stack(text, pad, y0 + (bodyH - th) / 2, tw, th) + stack(fit(media, bodyH, 1), pad + tw + u * 2, y0, bodyW - tw - u * 2, bodyH);
  } else {
    const rs = fit([...text, ...media], bodyH, 1), th = Math.min(bodyH, u * 1.5 * rs.reduce((a, r) => a + r.wt, 0));
    body += stack(rs, pad, y0 + (bodyH - th) / 2, bodyW, th);
  }
  const label = list.map(r => `${r.n} ${r.d}`).join(', ') || 'text only';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Section wireframe: ${label}" stroke-width="1" stroke-linecap="round">`
    + rect(0.5, 0.5, w - 1, h - 1, { rx: 4, fill: PAPER, stroke: SOFT }) + body + '</svg>';
}

// What a section is made of, for expanding its node into child nodes: components first, then image roles.
export const elements = (section = {}) => [
  ...(section.components || []).map(c => ({ kind: 'component', type: c.type, count: c.count || 1, ...(c.variant ? { variant: c.variant } : {}) })),
  ...(section.images || []).map(i => ({ kind: 'image', type: i.role, count: i.count || 1 })),
];

// The section as a graph node's picture: a small wireframe in a fixed 4:3 tile, as a data URL for <image href>.
export function wireframeNode(section, size = 96) {
  const svg = wireframe(section, { w: size, h: Math.round(size * 0.75) });
  return { svg, url: 'data:image/svg+xml,' + encodeURIComponent(svg), w: size, h: Math.round(size * 0.75) };
}

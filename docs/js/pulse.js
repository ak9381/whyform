// The statement tally behind the Relate screen: every statement Relate ran in this tab. No DOM.
export const groupOf = (action, isLoad) => (isLoad ? 'grow'
  : action === 'drag' || action === 'open canvas' ? 'drag'
    : action === 'undo' || action?.startsWith('swap') ? 'swap' : 'query');

export class Pulse {
  bars = []; // the last 400 statements after the load, oldest first
  grow = { statements: 0, ms: 0 }; // the load's statements, folded into one block
  total = 0; last = 0; onAdd = null; // onAdd(q): called after every statement
  add(q, isLoad = false) {
    this.total += 1; this.last = q.ms;
    if (isLoad) { this.grow.statements += 1; this.grow.ms += q.ms; } else {
      this.bars.push({ group: groupOf(q.action ?? null, false), action: q.action ?? null, ms: q.ms, rows: q.rows, text: q.text });
      if (this.bars.length > 400) this.bars.shift();
    }
    this.onAdd?.(q);
  }
}

// Log scale: 1 s or more is the full height.
export const barHeight = (ms, max = 64) => Math.max(2, Math.min(max, Math.log10(1 + Math.max(0, ms)) / 3 * max));

// Which bars are drawn: the load's block at the left (when there was a load), then as many of the newest bars as fit.
export function barSlots(pulse, width, barW = 4, gap = 1) {
  const growW = pulse.grow.statements ? Math.min(120, width / 4) : 0;
  const n = Math.max(0, Math.min(pulse.bars.length, Math.floor((width - growW) / (barW + gap))));
  return { growW, first: pulse.bars.length - n, n };
}
const STEP = 5; // barW 4 + gap 1, the barSlots defaults
// The grow block with its count and seconds, then one bar per statement, newest at the right. Colours are the canvas's own --p-* properties.
export function paintPulse(canvas, pulse, selected = -1) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return; // not shown
  const dpr = globalThis.devicePixelRatio || 1, css = getComputedStyle(canvas), ctx = canvas.getContext('2d');
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const { growW, first } = barSlots(pulse, w), len = pulse.bars.length, col = g => css.getPropertyValue(`--p-${g}`).trim();
  if (growW) {
    ctx.fillStyle = col('grow'); ctx.fillRect(0, 0, growW - 6, h);
    ctx.fillStyle = css.getPropertyValue('--sc-bg').trim() || '#14110f'; ctx.font = `12px ${css.fontFamily}`; ctx.textBaseline = 'middle';
    ctx.fillText(pulse.grow.statements.toLocaleString('en-US'), 8, h / 2 - 8, growW - 20);
    ctx.fillText(`${(pulse.grow.ms / 1000).toFixed(1)} s`, 8, h / 2 + 8, growW - 20);
  }
  for (let i = first; i < len; i++) {
    const b = pulse.bars[i], x = w - (len - i) * STEP, bh = barHeight(b.ms, h);
    if (i === selected) { ctx.fillStyle = 'rgba(236, 231, 225, .2)'; ctx.fillRect(x - 1, 0, STEP + 1, h); }
    ctx.fillStyle = col(b.group); ctx.fillRect(x, h - bh, STEP - 1, bh);
  }
}
// The index in pulse.bars of the bar under clientX, or -1.
export function barAt(canvas, pulse, clientX) {
  const r = canvas.getBoundingClientRect(), k = Math.floor((r.right - clientX) / STEP), i = pulse.bars.length - 1 - k;
  return clientX >= r.left && k >= 0 && i >= barSlots(pulse, r.width).first ? i : -1;
}

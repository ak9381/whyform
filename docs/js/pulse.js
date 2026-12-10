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
      this.bars.push({ group: groupOf(q.action ?? null, false), action: q.action ?? null, ms: q.ms, rows: q.rows, text: q.text, params: q.params ?? null });
      if (this.bars.length > 400) this.bars.shift();
    }
    this.onAdd?.(q);
  }
}

// Log scale: 1 s or more is the full height (the log line's ms bar, as a share of 100).
export const barHeight = (ms, max = 64) => Math.max(2, Math.min(max, Math.log10(1 + Math.max(0, ms)) / 3 * max));

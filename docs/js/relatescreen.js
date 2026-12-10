// The Relate screen: Relate's own numbers for this tab, the swap (a real edit), and the hood filling the screen.
import { SCREENS, onShow, P, V, SWAP, BACK, pulse, design } from './show.js';
import { mountHood, COUNT, RELATE, fmtMs } from './hood.js';
import { paintPulse, barAt, barSlots } from './pulse.js';

const num = v => Number(v).toLocaleString('en-US');
export const strip = (counts, pulse) => [num(counts.nodes), num(counts.rels), num(pulse.total), fmtMs(pulse.last)];

if (typeof document !== 'undefined') {
  const $ = s => document.querySelector(s), outs = [...document.querySelectorAll('#relStrip output')], btn = $('#relSwap'), sec = $('[data-screen="hood"]');
  let made = false, recount = null;
  // The pulse: the picked bar is kept as the bar itself, since its index moves as the oldest of 400 drop off.
  const cv = $('#pulse'), say = $('#pulseSay'), cy = $('#relPulse .sh-cy');
  let pick = null;
  const drawPulse = () => paintPulse(cv, pulse, pulse.bars.indexOf(pick));
  const choose = (i, show = false) => {
    const bar = pulse.bars[i];
    if (!bar) return;
    pick = bar;
    say.textContent = `${bar.action ?? 'query'} · ${bar.rows} rows · ${fmtMs(bar.ms)} ms`;
    if (show) { cy.querySelector('pre').textContent = bar.text; cy.open = true; }
    drawPulse();
  };
  cv.addEventListener('pointermove', e => { const i = barAt(cv, pulse, e.clientX); if (i >= 0 && pulse.bars[i] !== pick) choose(i); });
  cv.addEventListener('click', e => choose(barAt(cv, pulse, e.clientX), true));
  cv.addEventListener('keydown', e => {
    const last = pulse.bars.length - 1, at = pulse.bars.indexOf(pick), step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { e.preventDefault(); choose(at < 0 ? last : Math.max(barSlots(pulse, cv.clientWidth).first, Math.min(last, at + step))); }
    else if (e.key === 'Enter') choose(at < 0 ? last : at, true);
  });
  const first = wf => {
    if (made) return;
    made = true;
    let counts, swapped = false, queued = false, hood = null, wrote = 0;
    // The big ms is the last statement that was not a count (this strip's, or the hood's own after the bars load): counts are bookkeeping.
    const paint = () => {
      queued = false;
      strip(counts, { total: pulse.total, last: pulse.bars.findLast(b => b.text !== COUNT)?.ms ?? pulse.last }).forEach((t, i) => { outs[i].textContent = t; });
      drawPulse();
    };
    // The strip's own count goes to the tally only, not to the hood's log: its Now block keeps the last thing the visitor did.
    const count = () => {
      const seen = wf.onQuery;
      wf.onQuery = q => pulse.add(q);
      try { counts = wf.act('count', () => wf.query(COUNT)[0]); } finally { wf.onQuery = seen; }
      paint();
    };
    const set = on => { swapped = on; btn.textContent = on ? 'Undo' : 'Swap pea for whey'; };
    // Also the hood's Reset: synchronous, and it puts the button back.
    const undoSwap = () => {
      if (!swapped) return;
      wf.act('undo', () => wf.edit(P, BACK));
      set(false);
      design?.refresh({ changed: new Set(), old: {} });
    };
    $('#relVer').textContent = RELATE;
    // The hood keeps its open state in sessionStorage for the landing page; this screen's forced open (and an Escape close) must not change it.
    let saved = null;
    try { saved = sessionStorage.getItem('wf-hood'); } catch { /* storage is blocked */ }
    const putBack = () => { try { if (saved === null) sessionStorage.removeItem('wf-hood'); else sessionStorage.setItem('wf-hood', saved); } catch { /* storage is blocked */ } };
    // this screen has no toggle, so a close (Escape on a narrow window) opens it again
    hood = mountHood($('#relHood'), { wf, pid: P, viewer: V, live: false, onReset: undoSwap, onToggle: v => { if (!v) hood?.open(true); putBack(); } });
    hood.open(true);
    putBack();
    btn.addEventListener('click', () => {
      if (swapped) undoSwap(); else {
        const { old, res } = wf.act('swap pea for whey', () => ({ old: wf.lines(P), res: wf.edit(P, SWAP) }));
        set(true);
        design?.refresh({ changed: new Set(res.lines.map(l => l.claim)), old }); // the Design page shows the swapped facts, and keeps them through a drag
      }
      hood.swapped().catch(console.error); // the cross-layer statement, then the impact walk
    });
    btn.disabled = false;
    pulse.onAdd = q => {
      if (sec.hidden || !counts) return; // a show counts again
      // a write (the swap, its undo, the hood's real bars, its Reset) changes the counts: read them again once the writes pause
      if (q.stats && Object.values(q.stats).some(Boolean)) { clearTimeout(wrote); wrote = setTimeout(count, 250); }
      if (!queued) { queued = true; requestAnimationFrame(paint); }
    };
    addEventListener('resize', () => { if (!sec.hidden && !queued) { queued = true; requestAnimationFrame(paint); } });
    recount = count;
    count();
  };
  const hoodShow = Object.assign(wf => (made ? recount() : first(wf)), { again: () => recount() }); // the numbers are read again on every show
  onShow('hood', hoodShow);
  // The hood is mounted with the first screen shown, so its log holds what the other screens ran before this one was opened.
  for (const s of SCREENS) if (s !== 'hood') onShow(s, first);
}

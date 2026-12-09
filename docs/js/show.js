// The demo page: four screens switched by the hash, on one relate-wasm engine. Importable in Node (the tests): every DOM touch is guarded.
import { Whyform } from './engine.js';
import { Growth } from './grow.js';

export const SCREENS = ['build', 'drag', 'hood', 'model'];
export const P = 'daybreak-bar-us', V = 'allergy-parent';
export const SWAP = { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' }, BACK = { swap: SWAP.with, with: SWAP.swap };

export const screenOf = hash => (SCREENS.includes(String(hash).slice(1)) ? String(hash).slice(1) : 'build');
export function keyTarget(key, current) {
  if (/^[1-4]$/.test(key)) return SCREENS[key - 1];
  const step = { '[': -1, ']': 1 }[key];
  return (step && SCREENS[SCREENS.indexOf(current) + step]) || null;
}

// One load for the page. Whoever asks first decides the pacing; everyone after gets the same promise.
let loading, wf = null, current = null;
const shows = []; // { name, fn, ran }
export function engine() { return engine.grow(); }
// Every load is tallied, whoever started it, so Build has its picture even when another screen was opened first.
export const growth = new Growth(), clock = { t0: 0, t1: 0 }; // clock: when the load began and ended (performance.now)
engine.grow = onStep => (loading ??= (clock.t0 = performance.now(), Whyform.load({ onStep: q => { growth.add(q); return onStep?.(q); } }))
  .then(w => { clock.t1 = performance.now(); wf = w; fire(); return w; }));

export function onShow(name, fn) { shows.push({ name, fn, ran: false }); fire(); }
// Runs what the current screen registered: fn(wf) the first time it is shown with the engine ready, fn.again() on later shows.
function fire(again = false) {
  if (!wf) return;
  for (const s of shows) if (s.name === current) {
    if (!s.ran) { s.ran = true; s.fn(wf); } else if (again) s.fn.again?.();
  }
}

if (typeof document !== 'undefined') {
  const links = [...document.querySelectorAll('.sh-bar nav a')], say = document.getElementById('shSay'), bar = document.querySelector('.sh-load');
  const route = () => {
    const name = screenOf(location.hash);
    if (name === current) return;
    current = name;
    for (const s of document.querySelectorAll('[data-screen]')) s.hidden = s.dataset.screen !== name;
    for (const a of links) a.getAttribute('href') === `#${name}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
    const h1 = document.querySelector(`[data-screen="${name}"] h1`);
    h1.focus({ preventScroll: true });
    say.textContent = h1.textContent;
    // Build grows the graph itself, with the picture; any other screen shown before the engine is ready gets the thin line
    bar.hidden = name === 'build' || !!wf;
    if (!bar.hidden) engine().then(() => { bar.hidden = true; }, err => { bar.textContent = `The graph did not load: ${err.message}`; });
    fire(true);
  };
  addEventListener('hashchange', route);
  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable], .dm')) return;
    const to = keyTarget(e.key, current);
    if (to) location.hash = to;
  });
  bar.textContent = 'Loading the graph · relate-wasm 1.5.0';
  route();
}

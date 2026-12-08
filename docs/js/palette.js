// Palettes with a reason. Ported from visual-taxonomy site/palette.js at d5b077c (prior work by the same author,
// Apache-2.0, see NOTICE): the "two bases + one accent" method. derive() turns a house palette into eight colour roles
// and pushes text to 7:1 and secondary text to 4.5:1, so every pair the page uses passes by construction.
// The palettes and their genre rules live in the graph (Palette, Genre); the taste picks one (pick).

// ---------- colour maths (WCAG 2.2) ----------
export const norm = h => { const s = String(h || '').trim().replace(/^#/, ''); const x = s.length === 3 ? s.split('').map(c => c + c).join('') : s; return /^[0-9a-f]{6}$/i.test(x) ? `#${x.toUpperCase()}` : null; };
export const rgb = h => { const x = norm(h); return x ? [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16)) : null; };
export const hex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
export const luminance = h => { const [r, g, b] = rgb(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export const ratio = (a, b) => Math.floor(contrast(a, b) * 100) / 100; // never round a failing pair up
export const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };

// ---------- roles ----------
export const RULES = { body: 4.5, button: 4.5, large: 3, ui: 3 };
// move fg away from bg (towards black or white) until it reaches `min` against every background in `against`
function pushUntil(fg, against, min) {
  const walk = target => { let c = fg; for (let i = 0; i < 60 && against.some(b => contrast(c, b) < min + 0.05); i++) c = mix(c, target, 0.08); return c; };
  const worst = c => Math.min(...against.map(b => contrast(c, b)));
  const first = luminance(against[0]) < 0.18 ? '#FFFFFF' : '#000000', other = first === '#FFFFFF' ? '#000000' : '#FFFFFF';
  const a = walk(first); if (worst(a) >= min) return a;
  const b = walk(other); return worst(b) > worst(a) ? b : a;
}
// p: a Palette node {scheme, base_dark, base_support, accent} (hex strings)
export function derive(p) {
  const dark = norm(p.base_dark), sup = norm(p.base_support), acc = norm(p.accent);
  let bg, text, surface, border;
  if (p.scheme === 'light') { bg = sup; text = dark; surface = mix(bg, '#FFFFFF', 0.55); border = mix(text, bg, 0.82); }
  else {
    bg = dark; const supLight = luminance(sup) > 0.4;
    text = supLight ? sup : mix('#F6F4EF', sup, 0.06);
    surface = supLight ? mix(bg, sup, 0.07) : mix(bg, sup, 0.22); border = mix(text, bg, 0.8);
  }
  text = pushUntil(text, [bg, surface], 7);
  const muted = pushUntil(mix(text, bg, 0.34), [bg, surface], RULES.body);
  const onAccent = [bg, text, '#FFFFFF', '#0A0A0A'].find(c => contrast(c, acc) >= RULES.button) || ['#FFFFFF', '#0A0A0A'].sort((x, y) => contrast(y, acc) - contrast(x, acc))[0];
  return { scheme: p.scheme, bg, surface, text, muted, border, support: sup, accent: acc, on_accent: onAccent };
}
export const USAGE = {
  bg: 'Page background (about 60% of the screen).', surface: 'Cards, inputs and the nav strip.', text: 'Headlines and body text.',
  muted: 'Captions, labels and helper text (still 4.5:1).', border: 'Hairlines and dividers only (decorative).',
  support: 'The second base: large areas, image tints, a section band.', accent: 'Only the main action and one or two key highlights (price, badge, the hero image detail). Never body text.',
  on_accent: 'Text and icons on the accent.' };
// Each role and the colours it is read against: [other roles, minimum ratio or null when it never carries text, what].
const PAIR = {
  bg: [['text'], RULES.body, 'body text on it'], surface: [['text'], RULES.body, 'body text on it'],
  text: [['bg', 'surface'], RULES.body, 'body text'], muted: [['bg', 'surface'], RULES.body, 'small text'],
  border: [['bg'], null, 'decorative, no text'], support: [['text'], null, 'large areas, no text set on it'],
  accent: [['bg', 'surface'], RULES.large, 'large text, icons and button edges'], on_accent: [['accent'], RULES.button, 'button labels and badges'] };
// One row per role: its colour, the weakest pair it is read in, the measured ratio, the minimum and the use rule.
export function swatches(roles) {
  return Object.keys(USAGE).map(role => {
    const [others, min, what] = PAIR[role];
    const on = others.reduce((a, b) => (ratio(roles[role], roles[b]) < ratio(roles[role], roles[a]) ? b : a));
    return { role, hex: roles[role], on, ratio: ratio(roles[role], roles[on]), min, what, use: USAGE[role] };
  });
}

// ---------- the taste picks a palette ----------
// palettes: Whyform.palettes(); each carries suggests [{dim, end, why, rank}] from TastePole -SUGGESTS-> Palette.
// The strongest lean toward a suggesting pole wins (ties: lower rank); no lean at all gives the neutral palette.
export function pick(v, palettes) {
  let best = null;
  for (const p of palettes) for (const s of p.suggests) {
    const lean = s.end ? (v[s.dim] ?? 0.5) - 0.5 : 0.5 - (v[s.dim] ?? 0.5);
    if (lean > 0 && (!best || lean > best.lean || (lean === best.lean && s.rank < best.s.rank))) best = { p, s, lean };
  }
  if (best) return { palette: best.p, why: best.s.why, pole: best.s.pole, dim: best.s.dim };
  const p = palettes.find(x => x.neutral);
  if (!p) throw new Error('no palettes: pass Whyform.palettes()');
  return { palette: p, why: 'No strong lean: the neutral palette.', pole: null, dim: null };
}

// ---------- exports for the brand kit ----------
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export function toCss(name, roles, { prefix = 'brand' } = {}) {
  return `/* ${name}: two bases + one accent */\n:root{\n${Object.keys(USAGE).map(k => `  --${prefix}-${k.replace('_', '-')}:${roles[k]};`).join('\n')}\n}\n`
    + `body{background:var(--${prefix}-bg);color:var(--${prefix}-text)}\n.btn-primary{background:var(--${prefix}-accent);color:var(--${prefix}-on-accent)}\n`;
}
// W3C design tokens (DTCG) JSON, the format Figma token plugins such as Tokens Studio read.
export function toTokens(name, roles) {
  const set = Object.fromEntries(swatches(roles).map(s => [s.role, { $type: 'color', $value: s.hex,
    $description: `${s.use} ${s.min ? `${s.ratio}:1 against ${s.on} (needs ${s.min}:1).` : `${s.ratio}:1 against ${s.on}, ${s.what}.`}` }]));
  return JSON.stringify({ [slug(name)]: { color: set }, $metadata: { tokenSetOrder: [slug(name)] } }, null, 2) + '\n';
}

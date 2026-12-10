import { money, adItems, adParts, chars, HEADLINE, DESCRIPTION, NOT_ENOUGH } from './claims.js';
import { nice, lineName, factName } from './labels.js';
import { OWN } from './engine.js';
import { derive, pick, swatches } from './palette.js';

// Decode a taste profile (six values, 0..1) into the look and voice of the generated page, then build the page
// from the section patterns the graph retrieved for that taste, in the order the reader's worries ask for.

export const DIMS = ['voice', 'density', 'colour', 'copy', 'texture', 'signal'];
export const NEUTRAL = Object.fromEntries(DIMS.map(d => [d, 0.5]));

const mix = (a, b, t) => a + (b - a) * t;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// palettes: Whyform.palettes(). The colours come from the house palette the taste picks, with derived roles that
// pass contrast by construction (palette.js); the rest of the look comes from the taste values directly.
export function decode(t, palettes) {
  const v = { ...NEUTRAL, ...t };
  const choice = pick(v, palettes), roles = derive(choice.palette);
  return {
    v,
    display: v.voice < 0.5 ? "'Instrument Serif', Georgia, serif" : "'Public Sans', system-ui, sans-serif",
    displayWeight: v.voice < 0.5 ? 400 : Math.round(mix(650, 850, v.signal)),
    displaySize: Math.round(mix(66, 46, v.density) * mix(0.9, 1.12, v.signal)),
    gap: Math.round(mix(40, 14, v.density)),
    pad: Math.round(mix(48, 20, v.density)),
    ink: roles.text, paper: roles.bg, brand: roles.accent, soft: roles.surface, onBrand: roles.on_accent, muted: roles.muted,
    palette: { ...choice, roles },
    grain: v.texture >= 0.5,
    radius: Math.round(mix(2, 22, v.texture)),
    badgeSize: Math.round(mix(12, 17, v.signal)),
    badgeWeight: Math.round(mix(500, 800, v.signal)),
    badgeFill: v.signal >= 0.5,
    warm: v.copy < 0.5,
  };
}

export function pageCss(k) {
  return `--pg-display:${k.display};--pg-dw:${k.displayWeight};--pg-ds:${k.displaySize}px;--pg-gap:${k.gap}px;
--pg-pad:${k.pad}px;--pg-ink:${k.ink};--pg-paper:${k.paper};--pg-brand:${k.brand};--pg-soft:${k.soft};--pg-on-brand:${k.onBrand};--pg-muted:${k.muted};
--pg-radius:${k.radius}px;--pg-bs:${k.badgeSize}px;--pg-bw:${k.badgeWeight}`;
}

// A drawn bar, so the page never borrows anyone's photo. The wrapper takes the decoded brand colour.
// brand: false on a person's own product, so our fictional brand mark never lands on it.
export function barSvg(k, name, cls = '', brand = true) {
  const short = name.replace(/ Bar$/, ''), words = esc(short);
  const size = Math.min(27, Math.floor(250 / (short.length * 0.56))); // fit the name inside the 250 px face of the wrapper
  return `<svg class="pg-bar ${cls}" viewBox="0 0 320 150" role="img" aria-label="${esc(name)} wrapper">
  <path d="M14 34 L34 22 L286 22 L306 34 L306 116 L286 128 L34 128 L14 116 Z" fill="${k.brand}"/>
  <path d="M14 34 L34 22 L286 22 L306 34 L306 70 L14 70 Z" fill="#fff" opacity=".09"/>
  <path d="M14 34 L34 22 L34 128 L14 116 Z M306 34 L286 22 L286 128 L306 116 Z" fill="${k.ink}" opacity=".28"/>
  ${[42, 52, 62, 72, 82, 92, 102, 112].map(y => `<path d="M14 ${y} l-7 4 l7 4 M306 ${y} l7 4 l-7 4" fill="none" stroke="${k.ink}" opacity=".3"/>`).join('')}
  <text x="160" y="76" text-anchor="middle" fill="${k.onBrand}" font-family="${k.display.replace(/"/g, "'")}" font-size="${size}" font-weight="${k.displayWeight}">${words}</text>
  <text x="160" y="102" text-anchor="middle" fill="${k.onBrand}" font-family="'Public Sans',sans-serif" font-size="11" letter-spacing="3">${brand ? 'DAYBREAK' : ''}</text>
</svg>`;
}

const WARM_TAGLINE = 'Your four o’clock craving, sorted.'; // no fact in it; the precise tagline is the hero.tagline claim
const STARS = n => '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n));

// ---------- section templates, one per canonical pattern id ----------
// ctx: { k, name, lines, facts, recipe, sec (plan entry for this worry), mark(key, text), interactive }

const T = {};

T['split-hero'] = c => `<div class="t-split">${heroCopy(c)}<div class="t-art">${barSvg(c.k, c.name, '', c.brand)}</div></div>`;
T['statement-hero'] = c => `<div class="t-statement">${badges(c)}<h2>${esc(c.name)}</h2><p class="pg-tag">${tag(c)}</p>
  <div class="t-statement-row">${priceBits(c)}${cta(c)}</div>${barSvg(c.k, c.name, 'small', c.brand)}</div>`;
T['campaign-hero'] = c => `<div class="t-campaign"><div class="t-campaign-band">${barSvg(c.k, c.name, 'big', c.brand)}</div>
  <div class="t-campaign-copy">${badges(c, 'stickers')}<h2>${esc(c.name)}</h2><p class="pg-tag">${tag(c)}</p>${priceBits(c)}${cta(c)}</div></div>`;

T['faq-accordion'] = c => {
  const qa = [['The allergens', 'faq.allergens'], ['Is it vegan?', 'faq.vegan'], ['What exactly is in it?', null],
    ['Can I return it?', 'faq.returns']].filter(([, key]) => key === null || c.lines[key]);
  const first = Object.keys(c.sec.lines).find(k => qa.some(([, key]) => key === k));
  qa.sort((a, b) => (b[1] === first) - (a[1] === first));
  return `<div class="t-faq">${head(c)}${qa.map(([q, key], i) => `<details ${i === 0 ? 'open' : ''}><summary>${esc(q)}</summary>
    <p>${key ? c.mark(key) : esc(c.recipe.map(r => r.part ? `${r.name} (${r.note})` : r.name).join(', '))}</p></details>`).join('')}</div>`;
};

T['feature-grid'] = c => `<div class="t-grid">${head(c)}<div class="t-grid-in">${c.recipe.slice(0, 6).map(r =>
  `<div class="t-tile"><b>${esc(r.name)}</b><span>${esc(r.note)}</span></div>`).join('')}</div>${rest(c)}</div>`;

T['bento-grid'] = c => {
  const [first, ...more] = Object.keys(c.sec.lines);
  return `<div class="t-bento">${head(c)}<div class="t-bento-in"><div class="t-b big"><p>${c.mark(first)}</p></div>
  ${more.map(k => `<div class="t-b"><p>${c.mark(k)}</p></div>`).join('')}
  <div class="t-b brand"><p>${esc(c.recipe.length)} ingredients</p></div><div class="t-b"><p>${c.mark('offer.savings')}</p></div></div></div>`;
};

T['zigzag-features'] = c => {
  const keys = Object.keys(c.sec.lines).filter(k => k !== 'hero.badges').length ? Object.keys(c.sec.lines).filter(k => k !== 'hero.badges') : Object.keys(c.sec.lines);
  // one row has nothing to zigzag against: the line alone, no decorative art
  return `<div class="t-zig">${head(c)}${keys.map((key, i) => keys.length === 1 ? `<div class="t-zig-row single"><p>${c.mark(key)}</p></div>`
    : `<div class="t-zig-row${i % 2 ? ' flip' : ''}"><div class="t-zig-art" aria-hidden="true">${glyph(i)}</div><p>${c.mark(key)}</p></div>`).join('')}</div>`;
};

T['compare-slider'] = c => `<div class="t-compare">${head(c)}<div class="t-compare-in" style="--cut:55%">
  <div class="t-side us"><b>${esc(c.name)}</b><p>${esc(listAllergens(c.facts.allergens))}</p><p>${esc(money(c.facts, c.facts.code_price))}</p></div>
  <div class="t-side them"><b>${esc(c.facts.rival_name)}</b><p>${esc(listAllergens(c.facts.rival_allergens))}</p><p>${esc(money(c.facts, c.facts.rival_price))}</p></div>
  ${c.interactive ? '<input class="t-cut" type="range" min="10" max="90" value="55" aria-label="Compare the two bars">' : ''}</div>
  <p>${c.mark('compare.rival')}</p></div>`;

T['review-summary'] = c => `<div class="t-reviews">${head(c)}<div class="t-reviews-in"><p class="t-big">${esc(c.facts.review_avg)}</p>
  <p><span class="t-stars" aria-hidden="true">${STARS(c.facts.review_avg || 0)}</span><br>${c.mark('proof.reviews')}</p></div>
  <p class="t-honest">Sample numbers. Whyform never writes a testimonial.</p></div>`;

T['horizontal-rail'] = c => `<div class="t-rail">${head(c)}<div class="t-rail-in" tabindex="0" aria-label="Scrolling row">
  <div class="t-card brand"><p class="t-big">${esc(c.facts.review_avg)}</p><p>${c.mark('proof.reviews')}</p></div>
  ${[1, 2, 3, 4].map(i => `<div class="t-card slot"><p>Review slot ${i}</p><span>Shown once a real buyer writes it</span></div>`).join('')}</div></div>`;

T['testimonial-wall'] = c => `<div class="t-wall">${head(c)}<div class="t-wall-in"><div class="t-card brand"><p>${c.mark('proof.reviews')}</p></div>
  ${[1, 2, 3, 4, 5].map(i => `<div class="t-card slot" style="--h:${70 + (i * 37) % 60}px"><p>Real review slot</p></div>`).join('')}</div></div>`;

T['stats-band'] = c => `<div class="t-stats">${head(c)}<div class="t-stats-in">${[
  [`${c.facts.savings_pct}%`, 'off today'], [money(c.facts, c.facts.savings), 'saved'], [`${c.facts.return_days} days`, 'to return it'],
  [c.facts.ships_free ? 'Free' : money(c.facts, c.facts.ship_fee), 'shipping'],
].map(([n, l]) => `<div><p class="t-big">${esc(n)}</p><p>${esc(l)}</p></div>`).join('')}</div>${rest(c)}</div>`;

T['steps-band'] = c => `<div class="t-steps">${head(c)}<ol>
  <li><b>Order</b><span>${c.mark('hero.price')}</span></li><li><b>It ships</b><span>${c.mark('offer.shipping')}</span></li>
  <li><b>Not for you?</b><span>${c.mark('faq.returns')}</span></li></ol></div>`;

T['trust-badges'] = c => `<div class="t-trust">${head(c)}<ul>${['offer.shipping', 'faq.returns', 'faq.allergens'].map(k =>
  `<li><span class="t-seal" aria-hidden="true"></span>${c.mark(k)}</li>`).join('')}</ul></div>`;

T['pricing-table'] = c => `<div class="t-pricing">${head(c)}<div class="t-pricing-in">
  <div class="t-plan"><p>Pay once</p><p class="t-big">${esc(money(c.facts, c.facts.code_price))}</p><p>${c.mark('offer.savings')}</p></div>
  <div class="t-plan"><p>Spread it out</p><p class="t-big">${esc(money(c.facts, c.facts.emi))}</p><p>${c.mark('pricing.emi')}</p></div></div></div>`;

T['cta-band'] = c => `<div class="t-cta">${head(c, true)}<p class="t-big">${c.mark('hero.price')}</p><p>${c.mark('offer.savings')}</p>${cta(c)}</div>`;

export const PATTERNS = Object.keys(T);

function head(c, light) { return `<h3 class="${light ? 'light' : ''}">${esc(c.sec.question)}</h3>`; }
function rest(c) { return Object.keys(c.sec.lines).filter(k => k !== 'hero.badges').map(k => `<p>${c.mark(k)}</p>`).join(''); }
function tag(c) { return c.k.warm ? esc(WARM_TAGLINE) : c.mark('hero.tagline'); }
function cta(c) { return c.interactive ? '<button class="pg-cta" type="button">Add to cart</button>' : '<span class="pg-cta">Add to cart</span>'; }
function priceBits(c) { return `<p class="pg-price">${c.mark('hero.price')}</p><p class="pg-ship">${c.mark('offer.shipping')}</p>`; }
function heroCopy(c) { return `<div class="t-copy">${badges(c)}<h2>${esc(c.name)}</h2><p class="pg-tag">${tag(c)}</p>${priceBits(c)}${cta(c)}</div>`; }
export function badges(c, cls = '') {
  const list = (c.lines['hero.badges'] || '').split(/\s*[.·]\s*/).filter(b => b && !/seriously/i.test(b));
  const changed = c.changed.has('hero.badges');
  const gone = changed ? (c.old['hero.badges'] || '').split(/\s*[.·]\s*/).filter(b => b && !/seriously/i.test(b) && !list.includes(b)) : [];
  return `<ul class="pg-badges ${c.k.badgeFill ? 'fill' : ''} ${cls}" aria-label="Diet and allergen badges" data-claim="hero.badges">${list.map(b => `<li>${esc(b)}</li>`).join('')}
    ${gone.map(b => `<li class="gone"><del>${esc(b)}</del></li>`).join('')}${list.length || gone.length ? '' : '<li class="none">No diet badges</li>'}</ul>`;
}
function listAllergens(a) { return a && a.length ? 'Contains ' + a.map(nice).join(', ') : 'No major allergens'; }
function glyph(i) {
  const shapes = ['<circle cx="40" cy="40" r="26"/>', '<rect x="16" y="16" width="48" height="48" rx="10"/>', '<path d="M40 12 L68 64 L12 64 Z"/>'];
  return `<svg viewBox="0 0 80 80">${shapes[i % 3]}</svg>`;
}

// The colours and why, in the same Why style as a section: the palette the taste picked, its genre rule, and each role
// with its ratio and use. The ratios are computed; the pick is a design hypothesis.
const HYPOTHESIS = 'A design hypothesis, not a measured result.';
function paletteWhy(k) {
  const { palette: p, why, roles } = k.palette, role = r => r.replace('_', ' ');
  return `<details class="pg-why pg-pal"><summary class="mono">colours ← ${esc(p.name)}</summary><p>${esc(why)} ${HYPOTHESIS}</p>
  <p>Rule for ${esc(p.genre_name.toLowerCase())}: ${esc(p.rule)}</p><ul>${swatches(roles).map(x => `<li><span class="pg-sw" style="background:${x.hex}" aria-hidden="true"></span>
  <b>${role(x.role)}</b> ${x.hex}, ${x.ratio}:1 against ${role(x.on)}${x.min ? ` (needs ${x.min}:1)` : ', no text on it'}. ${esc(x.use)}</li>`).join('')}</ul></details>`;
}

// ---------- the page ----------
// design: {slot: {pattern, sections, example_sites, driver_technique}}; plan: engine.pagePlan(pid, viewer)
// cards: Whyform.patternCards(), so a provisional pattern id is labelled a candidate, never shown as canonical
// roles: views.sectionRoles(), the page-job role card per section; kept: the concern whose section is kept for the reader's top worry
export function renderPage({ name, plan, lines, facts, recipe, design, k, changed = new Set(), old = {}, interactive = true, showWhy = true, cards = {}, roles = {}, kept = null, pid = null }) {
  const mark = key => {
    const v = lines[key];
    if (changed.has(key)) return `<span class="pg-new" data-claim="${key}">${old[key] ? `<del>${esc(old[key])}</del> ` : ''}${esc(v ?? 'Line removed')}</span>`;
    return v == null ? '' : `<span data-claim="${key}">${esc(v)}</span>`;
  };
  const flatRecipe = recipe.flatMap(r => r.kind === 'part' ? [{ name: r.name, note: r.children.map(x => x.name).join(', '), part: true }] : [{ name: r.name, note: r.note || '' }]);
  const site = s => s[0].toUpperCase() + s.slice(1);
  const label = id => { const c = cards[id];
    return c?.canonical === false ? `<span title="${esc(c.candidate)}: not yet a canonical taxonomy id">${esc(nice(id))} (candidate id)</span>`
      : `<span title="${esc(c?.problem ? `${id}: ${c.problem} ${c.solution}` : id)}">${esc(nice(id))}</span>`; };
  // One Why per section: the retrieval line, then the role card, the pattern's problem, the kept line and the honesty label.
  const chip = (d, slot) => {
    if (!showWhy || !d) return '';
    const r = roles[slot], problem = cards[d.pattern]?.problem, sites = [...new Set(d.example_sites || [])].filter(Boolean).slice(0, 3).map(site);
    return `<details class="pg-why"><summary class="mono">${esc(slot)} ← ${label(d.pattern)} ← ${d.nearest ? `${d.nearest.length} real sections near the ring`
      : `retrieved from ${d.sections} real sections`}</summary>${sites.length ? `<p>Real sections from ${esc(sites.join(', '))}.</p>` : ''}
      ${r ? `<p><b>${esc(r.name)}.</b> ${esc(r.description)}${r.buyer_worries[0] ? ` Buyer worry: ${esc(r.buyer_worries[0])}` : ''}</p>` : ''}
      ${problem ? `<p>Pattern: ${esc(problem)}</p>` : ''}${slot === kept ? `<p>Kept: the ${esc(slot)} answer, the top worry for this reader.</p>` : ''}
      <p>${HYPOTHESIS}</p></details>`;
  };
  const warn = sec => sec.warning?.length ? `<div class="pg-warn"><b>Contains ${esc(sec.warning.map(w => nice(w.allergen)).join(' and '))}. Not for a ${esc(nice(sec.warning[0].allergen).replace(/s$/, ''))} allergy.</b>
    <span class="path">${esc(sec.warning[0].path.map(nice).join(' \u2192 '))} \u2192 ${esc(nice(sec.warning[0].allergen))}</span></div>` : '';
  const base = { k, name, lines, facts, recipe: flatRecipe, mark, interactive, changed, old, brand: pid !== OWN };
  const heroD = design.hero || { pattern: 'split-hero' };
  const heroSec = { question: '', lines: {} };
  const hero = `<header class="pg-sec pg-hero p-${heroD.pattern}">${chip(design.hero, 'hero')}${(T[heroD.pattern] || T['split-hero'])({ ...base, sec: heroSec })}</header>`;
  const body = plan.map(sec => {
    const d = design[sec.concern];
    if (!d) return '';
    const tpl = T[d.pattern] || T['faq-accordion'];
    const foot = sec.concern === 'allergy' && lines['trust.sources'] ? `<p class="pg-src">${mark('trust.sources')}</p>` : ''; // where the allergy facts come from
    return `<section class="pg-sec p-${d.pattern}" data-concern="${sec.concern}">${chip(d, sec.concern)}${warn(sec)}${tpl({ ...base, sec })}${foot}</section>`;
  }).join('');
  return `<article class="pg${k.grain ? ' pg-grain' : ''}${k.v.density >= 0.6 ? ' pg-dense' : ''}" style="${pageCss(k)}">${showWhy ? paletteWhy(k) : ''}${hero}${body}</article>`;
}

// The page as shipped: current wording only. No struck-out old lines, highlights or source captions, whatever is passed in.
export function cleanPage(args) {
  return renderPage({ ...args, changed: new Set(), old: {}, interactive: false, showWhy: false });
}

// The other surfaces: ad, Google result, schema, answer engines, email.
// uses: {claim: [fact keys]} turns on the Why under each surface: the facts each line is built from.
// url: the address under the Google title; the demo brand's unless the product is a person's own or a real bar.
export function renderSurfaces({ lines, changed = new Set(), old = {}, uses = null, url = 'daybreak.example/bar' }) {
  const m = key => {
    const v = lines[key];
    const was = old[key];
    if (v == null && !was) return '<em class="sf-none">Line hidden</em>';
    return changed.has(key)
      ? `<span class="pg-new" data-claim="${key}">${was ? `<del>${esc(was)}</del> ` : ''}${esc(v ?? 'Line removed')}</span>`
      : `<span data-claim="${key}">${esc(v)}</span>`;
  };
  // A responsive search ad: each headline and description with its length against Google's limit (claims.js).
  const part = (t, n, cls) => `<p class="${cls}">${esc(t)} <span class="sf-n">${chars(t)}/${n}</span></p>`;
  const adClaim = key => {
    const { headlines, descriptions } = adItems(lines[key]), was = old[key];
    const body = headlines.map(h => part(h, HEADLINE, 'sf-ad')).join('') + descriptions.map(d => part(d, DESCRIPTION, 'sf-ad2')).join('');
    return changed.has(key) ? `<div class="pg-new" data-claim="${key}">${was ? String(was).split('\n').flatMap((l, i) => (i ? [l] : l.split(' | '))).map(t => `<del class="sf-was">${esc(t)}</del>`).join('') : ''}${body}</div>`
      : `<div data-claim="${key}">${body}</div>`;
  };
  const adHtml = adParts(lines) ? adClaim('ad.diet') + adClaim('ad.price') : `<em class="sf-none">${NOT_ENOUGH}</em>`;
  const why = keys => (uses ? `<p class="pg-why"><b>Why this line</b>${keys.filter(k => uses[k]).map(k =>
    `<span class="mono">${esc(lineName(k))} ← ${esc(uses[k].map(factName).join(', ').toLowerCase())}</span>`).join('')}</p>` : '');
  return [
    ['Search ad', 'ad', adHtml, ['ad.diet', 'ad.price']],
    ['Google result', 'seo', `<p class="sf-serp-t">${m('seo.title')}</p><p class="sf-serp-u">${esc(url)}</p><p>${m('seo.description')}</p>`, ['seo.title', 'seo.description']],
    ['Product schema', 'schema', `<pre class="sf-code">{\n  "@type": "Product",\n  ${m('jsonld.offer')},\n  ${m('jsonld.diet')}\n}</pre>`, ['jsonld.offer', 'jsonld.diet']],
    ['Answer engines', 'aeo', `<p>${m('aeo.answer')}</p>`, ['aeo.answer']],
    ['Launch email', 'email', `<p class="sf-mail">Subject: ${m('email.subject')}</p>`, ['email.subject']],
  ].map(([title, cls, html, keys]) => `<section class="sf sf-${cls}"><h4>${title}</h4>${html}${why(keys)}</section>`).join('');
}

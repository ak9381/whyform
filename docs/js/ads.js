// The Design screen's ads: three formats for the same product, in the page's own style tokens, and the drag meter beside them.
// Every line on an ad is one of the product's claim lines from the graph (the page prints the same ones), or the product's name.
import { adItems } from './claims.js';
import { barSvg, pageCss, badges } from './page.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const FORMATS = [['story', 'Story 9:16'], ['post', 'Post 1:1'], ['banner', 'Banner 300 × 250']];
export const CTA = 'Shop now'; // the only words on an ad that are not a claim line or the name; it states nothing

// The ad's lines by claim id: the page's badges and price, and the ads surface's own offer headline. null: not shown.
export function adCopy(lines) {
  return { 'hero.badges': lines['hero.badges'] ?? null, 'ad.price': adItems(lines['ad.price']).headlines[0] ?? null, 'hero.price': lines['hero.price'] ?? null };
}

// The tokens the ads read: the page's, and plain numbers so sizes can follow each ad's own box. An ad has a fixed box, so the
// page's type scale is narrowed for it: headline 0.78 to 1 (page: 41 to 74 px), badges 1 to 1.2 (page: 12 to 17 px).
export function adStyle(k) {
  const s = 0.78 + 0.22 * (k.displaySize - 41) / 33, b = 1 + 0.2 * (k.badgeSize - 12) / 5;
  return `${pageCss(k)};--ad-s:${s.toFixed(3)};--ad-b:${b.toFixed(3)};--ad-pad:${k.pad};--ad-gap:${k.gap}`;
}

// The wrapper is drawn in the tokens themselves, not their values, so an ad's markup holds while the ring moves and only its style follows.
const TOKENS = { brand: 'var(--pg-brand)', ink: 'var(--pg-ink)', onBrand: 'var(--pg-on-brand)', display: 'var(--pg-display)', displayWeight: 'var(--pg-dw)' };

// k: page.js decode(); hero: the hero pattern the ring picked, so the ads take the page's layout; changed, old: as renderPage.
export function renderAds({ name, lines, k, hero = 'split-hero', changed = new Set(), old = {}, brand = true }) {
  const copy = adCopy(lines);
  const line = (key, cls) => (copy[key] ? `<p class="${cls}${changed.has(key) ? ' ad-new' : ''}" data-claim="${key}">${esc(copy[key])}</p>` : '');
  const face = `${badges({ lines, changed, old, k }, hero === 'campaign-hero' ? 'stickers' : '')}<h3>${esc(name)}</h3>
    <div class="ad-art">${barSvg(TOKENS, name, '', brand)}</div>
    <div class="ad-foot"><div>${line('hero.price', 'ad-price')}${line('ad.price', 'ad-offer')}</div><span class="ad-cta">${CTA}</span></div>`;
  return FORMATS.map(([f, label]) => `<figure class="ad ad-${f}"><div class="ad-face"><div class="ad-in p-${esc(hero)}${k.grain ? ' pg-grain' : ''}">${face}</div></div>
    <figcaption>${label}</figcaption></figure>`).join('');
}

// Relate statements and network requests of one drag. queries: what the frames report from the engine's query hook (smart.js counted).
// network: the browser's resource entries that began between the drag's start and a second after its last frame.
export class DragMeter {
  queries = 0; network = 0; t0 = Infinity; t1 = 0;
  start(now) { this.queries = this.network = 0; this.t0 = this.t1 = now; }
  add(queries, now) { this.queries += queries; this.t1 = now; }
  net(entries) { this.network += entries.filter(e => e.startTime >= this.t0 && e.startTime <= this.t1 + 1000).length; }
}

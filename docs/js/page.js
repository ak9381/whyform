// Decode a taste profile (six values, 0..1) into the look and voice of the generated product page,
// then render that page from the graph's lines in the order the reader's worries ask for.

export const DIMS = ['voice', 'density', 'colour', 'copy', 'texture', 'signal'];
export const NEUTRAL = Object.fromEntries(DIMS.map(d => [d, 0.5]));

const mix = (a, b, t) => a + (b - a) * t;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// The decoder: every token on the page is a function of the six values.
export function decode(t) {
  const v = { ...NEUTRAL, ...t };
  const hue = 18;                                   // the bar's own hue: roasted cocoa orange
  const sat = Math.round(mix(28, 88, v.colour));
  return {
    display: v.voice < 0.5 ? "'Instrument Serif', Georgia, serif" : "'Public Sans', system-ui, sans-serif",
    displayWeight: v.voice < 0.5 ? 400 : Math.round(mix(650, 850, v.signal)),
    displaySize: Math.round(mix(64, 44, v.density)),
    gap: Math.round(mix(40, 14, v.density)),
    pad: Math.round(mix(44, 20, v.density)),
    ink: `hsl(${hue} 30% 12%)`,
    paper: v.texture < 0.5 ? `hsl(${hue} 30% 99%)` : `hsl(${hue + 18} 38% 95%)`,
    brand: `hsl(${hue} ${sat}% ${Math.round(mix(46, 52, v.colour))}%)`,
    soft: `hsl(${hue} ${Math.round(sat * 0.6)}% 93%)`,
    grain: v.texture >= 0.5,
    radius: Math.round(mix(2, 22, v.texture)),
    badgeSize: Math.round(mix(12, 17, v.signal)),
    badgeWeight: Math.round(mix(500, 800, v.signal)),
    badgeFill: v.signal >= 0.5,
    warm: v.copy < 0.5,
    cols: v.density >= 0.6 ? 2 : 1,
  };
}

const TAGLINE = {
  warm: 'Your four o’clock craving, sorted.',
  precise: 'Oats, almonds, dates and dark chocolate. Nothing else to hide.',
};

export function pageCss(k) {
  return `--pg-display:${k.display};--pg-dw:${k.displayWeight};--pg-ds:${k.displaySize}px;--pg-gap:${k.gap}px;
--pg-pad:${k.pad}px;--pg-ink:${k.ink};--pg-paper:${k.paper};--pg-brand:${k.brand};--pg-soft:${k.soft};
--pg-radius:${k.radius}px;--pg-bs:${k.badgeSize}px;--pg-bw:${k.badgeWeight};--pg-cols:${k.cols}`;
}

// A drawn bar, so the page never borrows anyone's photo. The wrapper takes the decoded brand colour.
export function barSvg(k, name) {
  const words = esc(name.replace(/ Bar$/, ''));
  return `<svg class="pg-bar" viewBox="0 0 320 150" role="img" aria-label="${esc(name)} wrapper">
  <defs><linearGradient id="wrap" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${k.brand}"/>
  <stop offset="1" stop-color="${k.ink}" stop-opacity=".85"/></linearGradient></defs>
  <path d="M14 34 L34 22 L286 22 L306 34 L306 116 L286 128 L34 128 L14 116 Z" fill="url(#wrap)"/>
  <path d="M14 34 L34 22 L34 128 L14 116 Z M306 34 L286 22 L286 128 L306 116 Z" fill="${k.ink}" opacity=".25"/>
  ${[44, 54, 64, 74, 84, 94, 104].map(y => `<path d="M14 ${y} l-8 4 l8 4" fill="none" stroke="${k.ink}" opacity=".3"/>`).join('')}
  <text x="160" y="72" text-anchor="middle" fill="${k.paper}" font-family="${k.display.replace(/"/g, "'")}" font-size="26" font-weight="${k.displayWeight}">${words}</text>
  <text x="160" y="100" text-anchor="middle" fill="${k.paper}" opacity=".8" font-family="'Public Sans',sans-serif" font-size="12">DAYBREAK</text>
</svg>`;
}

// Render the page. `plan` comes from engine.pagePlan(pid, viewer); `lines` from engine.lines(pid).
// `changed` is a set of claim keys that just re-derived, so they can be marked.
export function renderPage({ name, plan, lines, k, changed = new Set(), old = {} }) {
  const mark = (key, html) => changed.has(key)
    ? `<span class="pg-new" data-claim="${key}">${old[key] ? `<del>${esc(old[key])}</del> ` : ''}${html}</span>`
    : `<span data-claim="${key}">${html}</span>`;
  const badges = (lines['hero.badges'] || '').split(/\s*[.·]\s*/).filter(b => b && !/seriously/i.test(b));
  const sections = plan.filter(s => s.concern !== 'diet' || !s.lines['hero.badges'] || Object.keys(s.lines).length > 1);
  const body = sections.map(s => {
    const rows = Object.entries(s.lines).filter(([key]) => key !== 'hero.badges' && key !== 'hero.price');
    if (!rows.length) return '';
    return `<section class="pg-sec" data-concern="${s.concern}">
      <h3>${esc(s.question)}</h3>${rows.map(([key, v]) => `<p>${mark(key, esc(v))}</p>`).join('')}</section>`;
  }).join('');
  return `<article class="pg${k.grain ? ' pg-grain' : ''}" style="${pageCss(k)}">
  <header class="pg-hero">
    <div class="pg-copy">
      <ul class="pg-badges${k.badgeFill ? ' fill' : ''}" aria-label="Diet and allergen badges">
        ${badges.map(b => `<li>${esc(b)}</li>`).join('')}${badges.length ? '' : '<li class="none">No diet badges</li>'}
      </ul>
      <h2>${esc(name)}</h2>
      <p class="pg-tag">${esc(k.warm ? TAGLINE.warm : TAGLINE.precise)}</p>
      <p class="pg-price">${mark('hero.price', esc(lines['hero.price'] || ''))}</p>
      <p class="pg-ship">${mark('offer.shipping', esc(lines['offer.shipping'] || ''))}</p>
      <button class="pg-cta" type="button">Add to cart</button>
    </div>
    ${barSvg(k, name)}
  </header>
  <div class="pg-body">${body}</div>
</article>`;
}

// The other surfaces: ad, Google result, schema, answer engines, email.
export function renderSurfaces({ name, lines, changed = new Set(), old = {} }) {
  const m = key => {
    const v = lines[key];
    const was = old[key];
    if (v == null && !was) return '<em class="sf-none">Line hidden</em>';
    return changed.has(key)
      ? `<span class="pg-new" data-claim="${key}">${was ? `<del>${esc(was)}</del> ` : ''}${esc(v ?? 'Line removed')}</span>`
      : `<span data-claim="${key}">${esc(v)}</span>`;
  };
  return [
    ['Instagram ad', 'ad', `<p class="sf-ad">${m('ad.diet')}</p><p class="sf-ad2">${m('ad.price')}</p>`],
    ['Google result', 'seo', `<p class="sf-serp-t">${m('seo.title')}</p><p class="sf-serp-u">daybreak.example/bar</p><p>${m('seo.description')}</p>`],
    ['Product schema', 'schema', `<pre class="sf-code">{\n  "@type": "Product",\n  ${m('jsonld.offer')},\n  ${m('jsonld.diet')}\n}</pre>`],
    ['Answer engines', 'aeo', `<p>${m('aeo.answer')}</p>`],
    ['Launch email', 'email', `<p class="sf-mail">Subject: ${m('email.subject')}</p>`],
  ].map(([title, cls, html]) => `<section class="sf sf-${cls}"><h4>${title}</h4>${html}</section>`).join('');
}

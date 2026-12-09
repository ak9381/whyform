// The ship pack: search tags, sitemap, robots, llms.txt, brand kit and keywords, all derived from the graph
// and the decoded taste. Pure functions, no network, so they re-derive the moment a fact changes.

import { OWN } from './engine.js';
import { dietValues, render, adItems, adParts, NOT_ENOUGH } from './claims.js';
import { swatches, toCss, toTokens } from './palette.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const meta = (attr, key, val) => `<meta ${attr}="${key}" content="${esc(val)}">`;

export function metaTags(lines, facts, market, name, url) {
  const t = lines['seo.title'] || name, d = lines['seo.description'] || '';
  return [`<title>${esc(t)}</title>`, meta('name', 'description', d),
    meta('property', 'og:title', t), meta('property', 'og:description', d), meta('property', 'og:type', 'product'),
    meta('property', 'og:url', url),
    meta('property', 'product:price:amount', String(facts.code_price)),
    meta('property', 'product:price:currency', market === 'us' ? 'USD' : 'INR'),
    meta('name', 'twitter:card', 'summary'), meta('name', 'twitter:title', t), meta('name', 'twitter:description', d),
    `<link rel="canonical" href="${esc(url)}">`].join('\n');
}

export function sitemapXml(url, today = new Date().toISOString().slice(0, 10)) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${esc(url)}</loc><lastmod>${today}</lastmod></url>
</urlset>
`;
}

// Assumes the sitemap sits at the site root, next to robots.txt.
export function robotsTxt(url) {
  return `User-agent: *\nAllow: /\n\nSitemap: ${new URL('/sitemap.xml', url).href}\n`;
}

// Markdown punctuation in a user-typed name stays text (CommonMark backslash escapes), never a tag, link or heading.
const md = s => String(s).replace(/[\\`*_[\]<>#&!|]/g, '\\$&');

// llmstxt.org shape: a title, a quoted summary, then sections of plain lines.
export function llmsTxt(lines, facts, name) {
  const sec = (h, keys) => {
    const items = keys.filter(k => lines[k]).map(k => `- ${md(lines[k])}`);
    return items.length ? `## ${h}\n\n${items.join('\n')}\n` : '';
  };
  return [`# ${md(name)}\n`, `> ${md(lines['aeo.answer'] || name)}\n`,
    sec('Ingredients and allergens', ['faq.allergens', 'faq.vegan']),
    sec('Price', ['hero.price', 'offer.shipping', 'pricing.emi']),
    sec('Returns', ['faq.returns'])].filter(Boolean).join('\n');
}

const family = css => css.split(',')[0].replace(/['"]/g, '').trim();

export function brandKit(k, name, market = 'in') {
  const v = k.v || {};
  const size = 40, width = Math.ceil(name.length * size * 0.56) + 24;
  const wordmarkSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 60" width="${width}" height="60" role="img" aria-label="${esc(name)}">
  <title>${esc(name)}</title>
  <text x="12" y="44" fill="${k.brand}" font-family="${esc(k.display.replace(/"/g, "'"))}" font-size="${size}" font-weight="${k.displayWeight}">${esc(name)}</text>
</svg>
`;
  const { palette: p, why, roles } = k.palette, colours = swatches(roles);
  const voice = [
      v.voice < 0.5 ? 'Headlines in a calm serif. Let them breathe.' : 'Headlines in a heavy sans. Say it straight.',
      k.warm ? 'Write like a friend. Short and warm.' : 'State the facts. Exact numbers, few adjectives.',
      v.signal >= 0.5 ? 'Put the badges up front, filled and bold.' : 'Keep the badges quiet. Let the facts carry the page.',
  ];
  const type = { display: family(k.display), displayWeight: k.displayWeight, body: 'Public Sans' };
  const role = r => r.replace('_', ' ');
  const md = `# Brand kit: ${name}\n\nPalette: ${p.name}, a house palette from visual-taxonomy (${p.file}, line ${p.line}). ${p.mood}\n`
    + `Picked by your taste: ${why}\nRule for ${p.genre_name.toLowerCase()}: ${p.rule}\n\n`
    + `| Role | Hex | Contrast | Use |\n|---|---|---|---|\n`
    + colours.map(x => `| ${role(x.role)} | ${x.hex} | ${x.ratio}:1 against ${role(x.on)}${x.min ? ` (needs ${x.min}:1)` : ', no text on it'} | ${x.use} |`).join('\n')
    + `\n\nContrast is WCAG 2.2. Every text pair passes by construction: body text and button labels 4.5:1 or more, large text 3:1.\n`
    + (market === 'in' && p.india_notes?.length ? `\nIndia notes:\n${p.india_notes.map(x => `- ${x}`).join('\n')}\n` : '')
    + `\nType: ${type.display} for display, ${type.body} for body.\n\nVoice:\n${voice.map(x => `- ${x}`).join('\n')}\n`;
  return {
    name,
    palette: { id: p.id, name: p.name, picked_by: why, rule: p.rule, colours },
    type,
    voice,
    wordmarkSvg,
    tokens: toTokens(name, roles),
    css: toCss(name, roles),
    md,
  };
}

// Search phrases for each reader worry, keyed by concern id; unknown worries fall back to the question itself.
const WORRY = {
  allergy: (n) => `${n} allergens`,
  diet: (n) => `${n} ingredients`,
  compare: (n, f) => `${n} vs ${String(f.rival_name || 'other bars').toLowerCase()}`,
  proof: (n) => `${n} reviews`,
  delivery: (n) => `${n} shipping and returns`,
  price: (n) => `${n} price`,
};

export function keywords(wf, pid) {
  const f = wf.facts(pid), name = wf.productName(pid), n = name.toLowerCase();
  const al = f.allergens || [];
  const diets = [[x => `vegan ${x}`, f.vegan === 'yes', 'vegan'], [x => `${x} with no dairy ingredients`, !al.includes('en:milk'), 'allergens'],
    [x => `gluten-free ${x}`, !al.includes('en:gluten') && Boolean(f.certified_gluten_free), 'allergens'],
    [x => `${x} with no nut ingredients`, !al.includes('en:nuts') && !al.includes('en:peanuts'), 'allergens']].filter(d => d[1]);
  const nouns = [/choco/i.test(name) && /almond/i.test(name) && 'chocolate almond bar',
    /bar\b/i.test(name) && 'snack bar', /protein/i.test(name) && 'protein bar'].filter(Boolean);
  const out = [{ term: n, from: 'name' }];
  for (const [d, , from] of diets) for (const noun of nouns) out.push({ term: d(noun), from });
  const seen = new Set();
  for (const viewer of wf.viewers()) for (const s of wf.pagePlan(pid, viewer.id)) {
    if (seen.has(s.concern)) continue;
    seen.add(s.concern);
    const term = WORRY[s.concern] ? WORRY[s.concern](n, f) : s.question.toLowerCase().replace(/\?$/, '').replace(/\bit\b/, () => n);
    out.push({ term, from: s.concern });
  }
  return out;
}

export function keywordsTxt(list) {
  return `Keywords derived from the product graph. Search volumes not measured.\nDiet words come from the facts in the graph; they are not a certification.\n\n${list.map(k => `${k.term}\t(${k.from})`).join('\n')}\n`;
}

// Product schema. Diet facts are additionalProperty entries: schema.org suitableForDiet is not a Product property.
export function jsonld(f, name, market, pid = null) {
  const g = { allergens: [], ...f };
  return JSON.stringify({ '@context': 'https://schema.org', '@type': 'Product', name, ...(pid !== OWN && name.startsWith('Daybreak ') ? { brand: 'Daybreak' } : {}), // never on a person's own product; a renamed demo has no known brand
    description: `${render('hero.tagline', g, name)} ${render('faq.allergens', g, name)}`,
    image: 'product.png', // the Ship step's product image, next to page.html; Google does not take SVG for a product image
    offers: { '@type': 'Offer', price: String(f.code_price), priceCurrency: market === 'us' ? 'USD' : 'INR',
      availability: `https://schema.org/${f.in_stock ?? true ? 'InStock' : 'OutOfStock'}` },
    additionalProperty: dietValues(g).map(value => ({ '@type': 'PropertyValue', name: 'Diet', value })),
    // demo review numbers are sample data, never structured data a search engine would show as a real rating
    ...(f.review_count >= 20 && !f.demo ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: f.review_avg, reviewCount: f.review_count } } : {}) }, null, 2)
    .replace(/<\//g, '<\\/'); // page.html embeds this in a <script>; a "</script>" in a name would end it early
}

// page.html, whole: search tags, schema, the stylesheet inline and the page as shipped. note: a plain line under the page
// (the real-bar label and its data credit); the studio and the real-bar test build the file with this one function.
export function pageDoc({ tags, schema, css, body, note = '' }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${tags}
<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif&family=Public+Sans:wght@400..800&display=swap" rel="stylesheet">
<script type="application/ld+json">${schema}<\/script><style>${css}body{padding:24px}</style></head>
<body>${body}${note ? `<p style="max-width:720px;margin:24px auto 0;font-size:13px;color:#555">${esc(note)}</p>` : ''}</body></html>`;
}

// ads.csv (RFC 4180: CRLF rows; a field with a comma, a quote or a line break is quoted, a quote is doubled).
// One row per ad headline and description (or one row saying there are too few true lines), then the Google result, the AI answer and the email subject, each with
// the facts it reads; the last rows credit the data. A cell that a spreadsheet would run as a formula gets a leading '.
export const OFF_CREDIT = 'Ingredient data: Open Food Facts, Open Database License (ODbL).';
const cell = v => { const s = String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&"); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function adsCsv(lines, uses = {}, note = '') {
  const rows = [['surface', 'line', 'text', 'uses_facts']];
  const add = (surface, line, text, key) => { if (text) rows.push([surface, line, text, [...(uses[key] || [])].sort().join(' ')]); };
  if (!adParts(lines)) rows.push(['ad', 'none', NOT_ENOUGH, '']); // too few true lines: the file says so, as the Ads preview does
  else {
    const parts = ['ad.diet', 'ad.price'].map(key => [key, adItems(lines[key])]);
    let h = 0, d = 0;
    for (const [key, a] of parts) for (const t of a.headlines) add('ad', `headline ${++h}`, t, key);
    for (const [key, a] of parts) for (const t of a.descriptions) add('ad', `description ${++d}`, t, key);
  }
  add('google', 'title', lines['seo.title'], 'seo.title');
  add('google', 'description', lines['seo.description'], 'seo.description');
  add('ai answer', 'answer', lines['aeo.answer'], 'aeo.answer');
  add('email', 'subject', lines['email.subject'], 'email.subject');
  if (note) rows.push(['credit', 'label', note, '']);
  rows.push(['credit', 'source', OFF_CREDIT, '']);
  return rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

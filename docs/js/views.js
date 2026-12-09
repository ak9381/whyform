// What the studio and the landing show a person, as HTML strings built from the graph. No DOM here, so a Node test
// can render every panel and scan the text a person reads.
import { money } from './claims.js';
import { lineName, nice, factName, factSteps } from './labels.js';
import { lines, facts, allergenPath, realName, FOOD_LINES } from './catalogue.js';
import { CLAIMS } from './claims.js';
import { impactKeys, IMPACT, IMPACT_WALK } from './engine.js';
import { icon } from './icons.js';

export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- recipe ----------
export function allergenOf(wf, id) {
  const rows = wf.query('MATCH p=(i:Ingredient {id: $i})-[:IS_A*0..8]->(a:Ingredient) WHERE a.allergens IS NOT NULL ' +
    'RETURN a.allergens AS al, a.id AS a, length(p) AS d ORDER BY d LIMIT 1', { i: id });
  if (!rows.length) return null;
  return { name: nice(rows[0].al), label: `${nice(rows[0].al)}${rows[0].d ? ` (from ${nice(rows[0].a)})` : ''}`, hops: rows[0].d };
}

// The recipe with a short note per ingredient, for the page templates.
export function recipeNotes(wf, pid) {
  return wf.recipe(pid).map(r => {
    if (r.kind === 'part') return r;
    const a = allergenOf(wf, r.id);
    if (a) return { ...r, note: `Contains ${a.name}` }; // no taxonomy hops on a shopper's page
    const up = wf.query('MATCH (:Ingredient {id: $i})-[:IS_A]->(p:Ingredient) RETURN p.id AS p LIMIT 1', { i: r.id })[0];
    return { ...r, note: up ? `A kind of ${nice(up.p)}` : 'No allergen in the taxonomy' };
  });
}

// The Facts tab recipe list: one row per ingredient, the last added or swapped-in one marked.
export function recipeRows(wf, pid, changedIng) {
  const row = (ing, part) => {
    const a = allergenOf(wf, ing.id);
    return `<li class="${part ? 'in-part' : ''}${ing.id === changedIng ? ' changed' : ''}" data-id="${ing.id}" data-part="${esc(part || '')}">
    <span>${esc(ing.name)}</span>${a ? `<span class="tag warn" title="Found on the ingredient or an ancestor in the taxonomy">${esc(a.label)}</span>` : '<span></span>'}
    <span><button type="button" data-act="swap" aria-label="Swap ${esc(ing.name)}${part ? ` in ${esc(part)}` : ''}">Swap</button><button type="button" data-act="remove" aria-label="Remove ${esc(ing.name)}${part ? ` in ${esc(part)}` : ''}">Remove</button></span></li>`;
  };
  return wf.recipe(pid).map(x => x.kind === 'part'
    ? `<li class="part">${esc(x.name)}</li>${x.children.map(c => row(c, x.name)).join('')}` : row(x)).join('');
}

export const rivalNote = f => `${esc(f.rival_name)} at ${esc(money(f, f.rival_price))}. Contains ${esc((f.rival_allergens || []).map(nice).join(', ') || 'no listed allergens')}.`;

// ---------- audience ----------
export function audienceHtml(wf, pid, v) {
  const plan = wf.pagePlan(pid, v.id);
  const avoids = wf.query('MATCH (:Viewer {id: $v})-[:AVOIDS]->(a:Allergen) RETURN a.id AS a', { v: v.id }).map(r => r.a);
  const warn = wf.conflicts(pid, v.id);
  const max = Math.max(...plan.map(s => s.weight), 1);
  return `<h2>${esc(v.name)}</h2>
    <p class="an-lead">${avoids.length ? `Avoids <b>${esc(avoids.map(nice).join(', '))}</b>. ` : 'Avoids nothing in particular. '}
    ${warn.length ? `<span class="warn-dot">Today's recipe reaches ${esc(nice(warn[0].allergen))}</span> through <span title="${esc(warn[0].path.join(' → '))}">${esc(warn[0].path.map(nice).join(' → '))}</span>, so the page will open with a warning.`
      : 'Nothing in today\'s recipe conflicts with that.'}</p>
    <ol class="an-worries">${plan.map(s => `<li><div class="an-row"><b>${esc(s.question)}</b><span class="an-w" style="--w:${Math.round(s.weight / max * 100)}%"><i></i></span></div>
      <p>${esc(s.why)} <span title="${esc(s.role)}">${esc(nice(s.role))}</span></p></li>`).join('')}</ol>
    <p class="an-next">The page will lead with: <b>${esc(plan[0]?.question || '')}</b></p>`;
}

// ---------- why: the summary, the depth flip and the path of one line ----------
export function stepsFor(wf, line, change) {
  const p = line.path, steps = [];
  if ('fact' in change) {
    p.forEach((k, i) => steps.push(i === p.length - 1 ? { kind: 'claim', label: lineName(k), id: k, rel: 'rewritten' }
      : { kind: 'price', ...factSteps(p.slice(0, -1))[i] }));
  } else {
    p.forEach((k, i) => {
      if (i === 0) steps.push({ kind: 'hub', label: k === 'recipe' ? 'The recipe' : k, rel: 'changed' });
      else if (i === p.length - 1) steps.push({ kind: 'claim', label: lineName(k), id: k, rel: 'rewritten' });
      else {
        const a = wf.query('MATCH (a:Ingredient {id: $i}) RETURN a.allergens AS al, a.vegan AS ve', { i: k })[0] || {};
        const has = a.al ? `carries ${nice(a.al)}` : a.ve === 'no' ? 'not vegan' : '';
        steps.push({ kind: 'food', label: nice(k), id: k, rel: i === 1 ? ('remove' in change ? 'removed' : 'now contains') + (has && !a.al ? `, ${has}` : '') : has || 'a kind of' });
      }
    });
  }
  return steps;
}

export const pathHtml = (wf, line, change) => stepsFor(wf, line, change).map(s => `<div class="why-step ${s.kind}${s.kind === 'price' || s.kind === 'claim' ? ' box' : ''}">
    <span class="node" aria-hidden="true"></span><span class="lab"><span class="${s.kind === 'food' ? 'mono' : ''}"${s.id ? ` title="${esc(s.id)}"` : ''}>${esc(s.label)}</span><span class="rel">${esc(s.rel)}</span></span></div>`).join('') +
  ('fact' in change ? '' : sourceHtml(wf, line.path.at(-2))); // the old and new wording are struck and marked on the page itself

// Where a food fact comes from: the taxonomy line that says so, linked to the pinned file at that line.
export function sourceRef(wf, ingredient) {
  const r = wf.query('MATCH (i:Ingredient {id: $i}) MATCH (s:Source {id: i.src}) RETURN i.line AS line, s.name AS name, s.pinned AS pin, s.id AS src', { i: ingredient })[0];
  if (!r || r.line == null) return null;
  const url = r.src === 'off' ? `https://github.com/openfoodfacts/openfoodfacts-server/blob/${r.pin}/taxonomies/food/ingredients.txt#L${r.line}` : null;
  return { text: `Source: ${r.name}, line ${r.line}`, url };
}
export function sourceHtml(wf, ingredient) {
  const s = sourceRef(wf, ingredient);
  if (!s) return '';
  return `<p class="why-src">${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.text)}</a>` : esc(s.text)}</p>`;
}

// The card under the graph canvas for the dot a person clicks (copy deck 5.4).
export function nodeCard(wf, n) {
  if (n.label === 'Ingredient') {
    const up = wf.query('MATCH (:Ingredient {id: $i})-[:IS_A]->(p:Ingredient) RETURN p.id AS p LIMIT 1', { i: n.id })[0];
    return `<b title="${esc(n.id)}">${esc(nice(n.id))}</b> ${up ? `<span>A kind of ${esc(nice(up.p))}.</span> ` : ''}${sourceHtml(wf, n.id)}`;
  }
  if (n.label === 'Recall') return `<b>FDA recall ${esc(n.id)}</b> <span>Source: openFDA, record ${esc(n.id)}</span>`;
  return `<b>${esc(n.name || n.question || nice(n.id || n.key))}</b>`;
}

// The preview surface a line is shown on: Page, Ads, Google result, AI answer or Email.
export const surfaceOf = claim => ({ ad: 'ads', seo: 'google', jsonld: 'google', aeo: 'ai', email: 'email' }[claim.split('.')[0]] || 'page');

// The reader card's line: the worry the page answers first for this reader.
export function askFirst(wf, pid, viewer) {
  const q = wf.pagePlan(pid, viewer)[0]?.question || '';
  return `Asks first: ${q[0]?.toLowerCase() ?? ''}${q.slice(1)}`;
}

// The change that puts a change back. Lines approved before it are approved again by the caller, in their old wording.
export function undoOf(change, factsBefore = {}) {
  const part = change.part ? { part: change.part } : {};
  if ('fact' in change) return { fact: change.fact, value: factsBefore[change.fact] };
  if (change.swap) return { swap: change.with, with: change.swap, ...part };
  if (change.add) return { remove: change.add, ...part };
  return { add: change.remove, ...part };
}

// ---------- the section why: page-job role cards, and the section kept for the reader's top worry ----------
// Each section's role card, from Concern -SERVES_ROLE-> Role (the hero from its Slot).
export function sectionRoles(wf, plan) {
  const cards = wf.roleCards(), out = {};
  const hero = wf.query('MATCH (:Slot {id: "hero"})-[:SERVES_ROLE]->(r:Role) RETURN r.id AS r')[0];
  if (hero) out.hero = cards[hero.r];
  for (const s of plan) if (cards[s.role]) out[s.concern] = cards[s.role];
  return out;
}

// The reader's top worry that a page job answers: Viewer -WORRIES-> Concern -SERVES_ROLE-> Role, the heaviest weight.
export function topWorry(wf, viewer) {
  return wf.query('MATCH (:Viewer {id: $v})-[w:WORRIES]->(k:Concern)-[:SERVES_ROLE]->(:Role) RETURN k.id AS k ORDER BY w.weight DESC, k LIMIT 1', { v: viewer })[0]?.k ?? null;
}

// A slot the drag found no section for keeps the one it had; returns the design and the slots kept that way.
export function keepSlots(design, last, slots) {
  const out = { ...design }, kept = [];
  for (const s of slots) if (!out[s] && last?.[s]) { out[s] = last[s]; kept.push(s); }
  return { design: out, kept };
}

// ctx: {planBefore, deep, oneHopAfter}; plan: the reader's plan after the change. Returns the panel's parts (copy deck 5.8).
export function whyParts(res, change, ctx, plan) {
  const had = new Set((ctx.deepBefore || []).map(c => c.allergen)), fresh = ctx.deep.filter(c => !had.has(c.allergen)); // only what this change brought in
  const up = fresh[0]?.path.length - 1;
  const flip = !('fact' in change) && fresh.length && !ctx.oneHopAfter.some(c => c.allergen === fresh[0].allergen)
    ? `<p class="flip why-only"><span>One hop finds nothing.</span><span>The graph finds ${esc(nice(fresh[0].allergen))} ${up} hop${up === 1 ? '' : 's'} up.</span></p>` : '';
  const lead = plan[0]?.concern, moved = ctx.planBefore[0] !== lead ? ` The ${lead} answer moved to the top.` : '';
  if (!res.lines.length) return { sum: 'Nothing depended on that. No lines changed.', more: '', pick: null, body: flip };
  const pick = res.lines.find(l => l.claim === 'faq.allergens') || res.lines[0];
  const kept = res.untouched_approved.map(lineName), n = res.lines.length;
  const low = s => /^(Google|AI)\b/.test(s) ? s : s[0].toLowerCase() + s.slice(1);
  const untrue = res.lines.filter(l => l.was_approved).map(l => lineName(l.claim));
  return {
    pick,
    sum: `${n} line${n > 1 ? 's' : ''} rewritten.${moved}`,
    body: `${flip}
    <div class="why-path" id="whyPath"></div>
    <div class="why-list" id="whyList" role="group" aria-label="Lines that changed">${res.lines.map(l => `<button class="pill small${l === pick ? ' dark' : ''}" type="button" data-claim="${l.claim}" title="${l.claim}">${esc(lineName(l.claim))}</button>`).join('')}
      ${untrue.length ? `<p class="why-note">Approved, now untrue: ${esc(untrue.join(', '))}. Rewritten.</p>` : ''}</div>
    ${kept.length ? `<p class="why-note">Kept: the ${esc(kept.map(low).join(' and the '))}. Approved and still true.</p>` : ''}`,
    more: '', // the list is open behind Why; the switch button itself turns into Undo
  };
}

// Keep it true, first layer: the count, the hop chain (a cross on the hop that finds nothing, red on to the allergen) and
// the kept count. Every number comes from the change's result. The sentence for screen readers carries the same facts.
export function ttSumHtml(res, change, ctx) {
  const n = res.lines.length, kept = res.untouched_approved.length;
  const had = new Set((ctx.deepBefore || []).map(c => c.allergen)), fresh = ctx.deep.find(c => !had.has(c.allergen));
  const said = [`${n} line${n === 1 ? '' : 's'} rewritten.`];
  let chain = '';
  if (fresh && !('fact' in change)) {
    const ids = [...fresh.path, fresh.allergen], up = fresh.path.length - 1;
    const missed = !ctx.oneHopAfter.some(c => c.allergen === fresh.allergen);
    chain = `<div class="chain" aria-hidden="true"><span class="ch-end">${esc(nice(ids[0]).split(' ')[0])}</span><ol>${ids.map((id, i) =>
      `<li class="${i === 1 && missed ? 'x' : ''}" title="${esc(nice(id))}" style="--i:${i}"><i${i && i < ids.length - 1 ? ` data-n="${esc(nice(id))}"` : ''}></i></li>`).join('')}</ol><span class="ch-end red">${esc(nice(fresh.allergen))}</span></div>
      <p class="ch-hops" aria-hidden="true">${up} hop${up === 1 ? '' : 's'}</p>`;
    said.push(`${missed ? 'One hop finds nothing. ' : ''}The graph finds ${nice(fresh.allergen)} ${up} hop${up === 1 ? '' : 's'} up: ${ids.map(nice).join(', ')}.`);
  }
  if (kept) said.push(`${kept} approved line${kept === 1 ? '' : 's'} kept.`);
  return `<p class="tt-big" aria-hidden="true"><b class="tt-n" data-n="${n}">${n}</b><span>line${n === 1 ? '' : 's'} rewritten</span></p>${chain}`
    + (kept ? `<p class="tt-kept" aria-hidden="true">${icon('lock')}${kept} kept</p>` : '') + `<p class="sr-only">${esc(said.join(' '))}</p>`;
}

// A chip change's story, {res, old}, as the page highlights: the lines it rewrote and what they said before.
export const highlights = story => ({ changed: new Set(story.res.lines.map(l => l.claim)), old: story.old });

// ---------- real bars ----------
const bare = id => id.replace(/^[a-z]+:/, ''); // en:, fr:, off:
// The cause, drawn: the bar (by its Open Food Facts code, never its brand) <- the supplier <- the new ingredient -> ... -> the allergen.
export function causeHtml(path, why) {
  const [, part, bar] = path, up = why ? why.path.slice(1) : [];
  const nodes = [['rect teal', bar, `bar ${bare(bar)}`], ['rect teal', part, `${nice(part.replace(/^supplier\//, ''))} supplier`],
    ...[['circle teal', path[0]], ...up.map(id => ['circle plum', id]), ...(why ? why.allergens.split(',').map(a => ['circle ochre', a.trim()]) : [])]
      .map(([cls, id]) => [cls, id, nice(id)])];
  return nodes.map(([cls, id, text]) => `<li class="${cls}"><i aria-hidden="true"></i><span class="mono" title="${esc(id)}">${esc(text)}</span></li>`).join('');
}

const tagList = (xs, none) => xs.length ? `<ul>${xs.map(a => `<li title="${esc(a)}">${esc(nice(a))}</li>`).join('')}</ul>` : `<p>${none}</p>`;
// One real bar: its label, one hop and the graph walk side by side, the paths one hop misses, and its draft lines.
export function barHtml(wf, bar, sets) {
  const [code, , recipe] = bar, { declared, oneHop, walk } = sets;
  const extra = walk.filter(a => !declared.includes(a)); // shown as a line for a person, never as a finding against the label
  const paths = walk.filter(a => !oneHop.includes(a) && declared.includes(a)).map(a => {
    const p = recipe.map(i => allergenPath(wf, i)).find(p => p && p.allergens.split(',').map(x => x.trim()).includes(a));
    return [`${p.path.join(' -> ')} -> ${a}`, `${nice(a)}: ${p.path.map(nice).join(' -> ')}`];
  });
  const f = facts(wf, ['off:' + code])['off:' + code];
  const drafts = Object.entries(lines({ ...f, listed: true, allergens: f.allergens.filter(a => declared.includes(a)) }, realName(code)))
    .filter(([, v]) => v && !v.endsWith('[]')); // no text, or a JSON-LD list with nothing in it
  return `<h4>Bar <span class="mono">${esc(code)}</span></h4>`
    + `<div class="bar-cols">${[['Label', declared, 'No allergens declared'], ['One hop', oneHop, 'None found'], ['Graph walk', walk, 'None found']]
      .map(([h, xs, none]) => `<div><h4>${h}</h4>${tagList(xs, none)}</div>`).join('')}</div>`
    + (extra.length ? `<p class="bar-note">Found by the walk, not on the label: ${esc(extra.map(nice).join(', '))}. A person checks this.</p>` : '')
    + (paths.length ? `<ul class="bar-paths">${paths.map(([id, p]) => `<li class="mono" title="${esc(id)}">${esc(p)}</li>`).join('')}</ul>` : '')
    + `<details><summary>${drafts.length} draft lines for this bar</summary><ol>${drafts
      .map(([k, v]) => `<li><b title="${esc(k)}">${esc(lineName(k))}</b> ${esc(v)}</li>`).join('')}</ol></details>`;
}

// ---------- a real FDA recall by number (docs/data/recall.json, written by eval/run_recalls.py) ----------
// Only the recall number, class, date and taxonomy tokens and ids: never firm, brand, product or FDA's reason text.
export const RECALL_LABEL = 'A real FDA recall record, shown by recall number, to show the walk. Not a label check.';
export function recallHtml(r) {
  const date = `${r.report_date.slice(0, 4)}-${r.report_date.slice(4, 6)}-${r.report_date.slice(6, 8)}`;
  const hop = r.one_hop_found.length ? `${r.one_hop_found.map(nice).join(', ')}, not milk` : 'nothing';
  return `<h4>FDA enforcement record <span class="mono">${esc(r.recall_number)}</span></h4>`
    + `<p>${esc(r.classification)} · reported ${esc(date)}</p>`
    + `<p>Printed ingredients we matched: ${esc(r.mapped_tokens.join(', '))}</p>`
    + `<p>One hop: ${esc(hop)}</p>`
    + `<p>The walk: <span class="mono" title="${esc(r.path.join(' -> '))} -> en:milk">${esc([...r.path.map(nice), 'carries milk'].join(' -> '))}</span></p>`
    + `<p class="cat-note">${RECALL_LABEL}</p>`;
}

// ---------- landing: the vertical paths under the pill tabs ----------
export const badgeList = s => (s || '').split(/\s*[.·]\s*/).filter(b => b && !/seriously/i.test(b));

export function vpathHtml({ steps, line, badges }) {
  const card = badges
    ? `<div class="pc"><ul class="pc-badges">${badgeList(line.after).map(b => `<li>${esc(b)}</li>`).join('')}${
      badgeList(line.before).filter(b => !badgeList(line.after).includes(b)).map(b => `<li class="gone"><del>${esc(b)}</del></li>`).join('')}</ul></div>`
    : `<div class="pc"><del>${esc(line.before)}</del><ins>${esc(line.after)}</ins></div>`;
  return steps.map(([shape, colour, id, rel, label = nice(id)]) => `<li class="vp ${shape} ${colour}" title="${esc(rel)}"><span class="mark" aria-hidden="true"></span><span class="mono" title="${esc(id)}">${esc(label)}</span> <span class="rel">${esc(rel)}</span></li>`).join('')
    + `<li class="vp vp-end"><span class="mark" aria-hidden="true"></span>${card}</li>`;
}

// Run each landing change for real, read what it rewrote, then put the graph back. Returns the three tab panels' data.
export function landingPaths(wf, P, swap) {
  const trial = (change, undo, claim) => {
    const res = wf.edit(P, change);
    const line = res.lines.find(l => l.claim === claim);
    const al = wf.query('MATCH (:Ingredient {id: $i})-[:CARRIES]->(a:Allergen) RETURN a.id AS a', { i: line.path.at(-2) })[0]?.a;
    wf.edit(P, undo);
    return { line, allergen: al };
  };
  const mrp = wf.facts(P).mrp, low = Math.round(mrp * 0.75), f = wf.facts(P);
  const whey = trial(swap, { swap: swap.with, with: swap.swap }, 'hero.badges');
  const milk = trial({ add: 'en:milk-solids', part: 'chocolate chips' }, { remove: 'en:milk-solids', part: 'chocolate chips' }, 'hero.badges');
  const price = trial({ fact: 'mrp', value: low }, { fact: 'mrp', value: mrp }, 'pricing.emi');
  const food = (t, first) => [...t.line.path.slice(1, -1).map((id, i) => [i ? 'rect' : 'circle', i ? 'plum' : 'red', id, i ? 'is a kind of' : first]),
    ['circle', 'ochre', t.allergen, 'the allergen it carries']];
  return {
    tWhey: { line: whey.line, badges: true, steps: food(whey, `swapped in for ${nice(swap.swap)}`) },
    tMilk: { line: milk.line, badges: true, steps: [['rect', 'teal', 'chocolate chips', 'part'], ...food(milk, 'added')] },
    tPrice: { line: price.line, steps: factSteps(price.line.path.slice(0, -1)).map((s, i) => [i ? 'rect' : 'circle', i ? 'blue' : 'red', s.id, i ? s.rel : `${money(f, mrp)} to ${money(f, low)}`, s.label]) },
  };
}

// ---------- your own product (Brief) ----------
// After a file loads: what came in, and every listed id the taxonomy does not hold (left out of the recipe).
export function ownNote(name, flagged) {
  const left = flagged.length ? ` ${flagged.length} not in the taxonomy: ${flagged.map(nice).join(', ')}. Left out.` : '';
  return `<span class="own-ok">Loaded ${esc(name)}.</span>${esc(left)}`;
}

// ---------- before you change it (Keep it true, More) ----------
// What the walk opens on: after a recipe change, the allergen the new ingredient carries (milk after the whey switch),
// or the ingredient itself; with no change yet, almond, which the demo bars hold (see below for another product).
export function impactDefault(wf, lastEdit, pid = null) {
  const id = lastEdit?.change?.with || lastEdit?.change?.add;
  if (!id) { // an example the bar on screen holds: almond on the demo bars, else the recipe's first ingredient
    const ids = pid ? wf.recipe(pid).flatMap(r => (r.kind === 'part' ? r.children.map(c => c.id) : [r.id])) : [];
    return !ids.length || ids.includes('en:almond') ? 'almond' : nice(ids[0]);
  }
  const up = allergenPath(wf, id);
  return nice(up ? up.allergens.split(',')[0].trim() : id);
}
// rows: wf.impact(kind, id). The lines on the product on screen, the real bars and their lines, a few codes, the time.
export function impactHtml({ label, kind, rows, pid, ms, total }) {
  const mine = rows.find(r => r.id === pid), bars = rows.filter(r => r.catalogue);
  const perBar = FOOD_LINES.filter(c => CLAIMS[c][1].some(u => impactKeys(kind).includes(u))).length;
  const n = v => v.toLocaleString('en-US');
  const codes = bars.slice(0, 3).map(r => r.id.replace(/^off:/, ''));
  return `<p class="imp-line"><b>${mine ? `${n(mine.lines.length)} lines` : 'No line'}</b> on your bar ${mine ? 'read' : 'reads'} it.</p>
<p class="imp-line"><b>${n(bars.length)} of ${n(total)} real bars</b> reach it: ${n(bars.length * perBar)} lines would read it (${n(perBar)} per bar).</p>
${codes.length ? `<p class="imp-codes mono">${codes.map(esc).join(', ')}${bars.length > 3 ? ` and ${n(bars.length - 3)} more` : ''}</p>` : ''}
<p class="imp-time mono">Relate ${Math.round(ms)} ms, one walk</p>
<div class="why-only"><p class="sub">A line here reads a fact that ${esc(label)} can move. Only lines whose words change get rewritten.</p>
<pre class="sf-code">${esc(IMPACT[kind] + IMPACT_WALK)}</pre></div>`;
}

// How many of a product's lines use a fact that names a source. The Graph step and the landing print this count, never "every".
export const TRACE = 'MATCH (c:Claim {product: $p}) OPTIONAL MATCH (c)-[:USES]->(:Fact)-[:FROM_SOURCE]->(s:Source) '
  + 'WITH c, count(s) AS n RETURN count(c) AS lines, sum(CASE WHEN n > 0 THEN 1 ELSE 0 END) AS sourced';
export const traceLine = (sourced, lines, of = 'your copy') => `${sourced} of ${lines} lines of ${of} trace to a source`;

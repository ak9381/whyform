// What the studio and the landing show a person, as HTML strings built from the graph. No DOM here, so a Node test
// can render every panel and scan the text a person reads.
import { money } from './claims.js';
import { lineName, nice, factName, factSteps } from './labels.js';
import { lines, facts, allergenPath } from './catalogue.js';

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
        steps.push({ kind: 'food', label: nice(k), id: k, rel: (i === 1 ? ('remove' in change ? 'removed' : 'now contains') : 'a kind of') + (a.al ? `, carries ${nice(a.al)}` : a.ve === 'no' ? ', not vegan' : '') });
      }
    });
  }
  return steps;
}

export const pathHtml = (wf, line, change) => stepsFor(wf, line, change).map(s => `<div class="why-step ${s.kind}${s.kind === 'price' || s.kind === 'claim' ? ' box' : ''}">
    <span class="node" aria-hidden="true"></span><span class="lab"><span class="${s.kind === 'food' ? 'mono' : ''}"${s.id ? ` title="${esc(s.id)}"` : ''}>${esc(s.label)}</span><span class="rel">${esc(s.rel)}</span></span></div>`).join('') +
  `<p class="why-line"><del>${esc(line.before ?? 'hidden')}</del><br><mark>${esc(line.after ?? 'Line removed')}</mark></p>`;

// ctx: {planBefore, deep, oneHopAfter}; plan: the reader's plan after the change. Returns the panel's parts.
export function whyParts(res, change, ctx, plan) {
  const had = new Set((ctx.deepBefore || []).map(c => c.allergen)), fresh = ctx.deep.filter(c => !had.has(c.allergen)); // only what this change brought in
  const up = fresh[0]?.path.length - 1;
  const flip = !('fact' in change) && fresh.length && !ctx.oneHopAfter.some(c => c.allergen === fresh[0].allergen)
    ? `<p class="flip"><span>One hop finds nothing.</span><span>The graph finds ${esc(nice(fresh[0].allergen))} ${up} hop${up === 1 ? '' : 's'} up.</span></p>` : '';
  const after = plan.map(s => s.concern), shift = c => after.indexOf(c) - ctx.planBefore.indexOf(c);
  const far = [...ctx.planBefore].sort((a, b) => Math.abs(shift(b)) - Math.abs(shift(a)))[0]; // the section that moved most
  const moved = ctx.planBefore[0] !== after[0] ? `<p class="moved">Now leads with the ${esc(after[0])} answer</p>`
    : far && shift(far) ? `<p class="moved">The ${esc(far)} answer moved ${shift(far) > 0 ? 'down' : 'up'}</p>` : '';
  if (!res.lines.length) {
    return { sum: 'No line reads differently', more: '', pick: null,
      body: `${flip}${moved}${res.changed_facts.length ? `<p class="why-empty">Moved: ${esc(res.changed_facts.map(factName).join(', '))}.</p>` : ''}` };
  }
  const pick = res.lines.find(l => l.claim === 'faq.allergens') || res.lines[0];
  const kept = res.untouched_approved.map(lineName), n = res.lines.length;
  const low = s => /^(Google|AI)\b/.test(s) ? s : s[0].toLowerCase() + s.slice(1);
  const untrue = res.lines.filter(l => l.was_approved).map(l => lineName(l.claim));
  return {
    pick,
    sum: `${n} line${n > 1 ? 's' : ''} rewritten.`,
    body: `${flip}${moved}
    <div class="why-list" id="whyList" role="group" aria-label="Lines that changed" hidden>${res.lines.map(l => `<button class="pill small${l === pick ? ' dark' : ''}" type="button" data-claim="${l.claim}" title="${l.claim}">${esc(lineName(l.claim))}</button>`).join('')}</div>
    <div class="why-path" id="whyPath"></div>
    ${untrue.length ? `<p class="why-note">Approved, now untrue: ${esc(untrue.join(', '))}.</p>` : ''}
    ${kept.length ? `<p class="why-note">The ${esc(kept.map(low).join(' and '))} ${kept.length > 1 ? 'were' : 'was'} approved and ${kept.length > 1 ? 'are' : 'is'} still true; kept.</p>` : ''}`,
    more: '<button class="pill small ghost" type="button" id="whyMore" aria-expanded="false" aria-controls="whyList">Show lines</button> ',
  };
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
  const drafts = Object.entries(lines({ ...f, allergens: f.allergens.filter(a => declared.includes(a)) }, `Bar ${code}`))
    .filter(([, v]) => v && !v.endsWith('[]')); // no text, or a JSON-LD list with nothing in it
  return `<h4>Bar <span class="mono">${esc(code)}</span></h4>`
    + `<div class="bar-cols">${[['Label', declared, 'No allergens declared'], ['One hop', oneHop, 'None found'], ['Graph walk', walk, 'None found']]
      .map(([h, xs, none]) => `<div><h4>${h}</h4>${tagList(xs, none)}</div>`).join('')}</div>`
    + (extra.length ? `<p class="bar-note">Found by the walk, not on the label: ${esc(extra.map(nice).join(', '))}. A person checks this.</p>` : '')
    + (paths.length ? `<ul class="bar-paths">${paths.map(([id, p]) => `<li class="mono" title="${esc(id)}">${esc(p)}</li>`).join('')}</ul>` : '')
    + `<details><summary>${drafts.length} draft lines for this bar</summary><ol>${drafts
      .map(([k, v]) => `<li><b title="${esc(k)}">${esc(lineName(k))}</b> ${esc(v)}</li>`).join('')}</ol></details>`;
}

// ---------- landing: the vertical paths under the pill tabs ----------
export const badgeList = s => (s || '').split(/\s*[.·]\s*/).filter(b => b && !/seriously/i.test(b));

export function vpathHtml({ steps, line, badges }) {
  const card = badges
    ? `<div class="pc"><ul class="pc-badges">${badgeList(line.after).map(b => `<li>${esc(b)}</li>`).join('')}${
      badgeList(line.before).filter(b => !badgeList(line.after).includes(b)).map(b => `<li class="gone"><del>${esc(b)}</del></li>`).join('')}</ul></div>`
    : `<div class="pc"><del>${esc(line.before)}</del><ins>${esc(line.after)}</ins></div>`;
  return steps.map(([shape, colour, id, rel, label = nice(id)]) => `<li class="vp ${shape} ${colour}"><span class="mark" aria-hidden="true"></span><span class="mono" title="${esc(id)}">${esc(label)}</span> <span class="rel">${esc(rel)}</span></li>`).join('')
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

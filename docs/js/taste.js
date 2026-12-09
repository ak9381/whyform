// The taste graph (spec 9): one statement returns You -LEANS-> six dimensions -POLE-> the pole each leans to -NAMES-> its
// techniques. Drawn once as a small fixed node-link picture (wide) and as six rows (phone). No pan, no zoom.

import { esc } from './views.js';
import { nice } from './labels.js';

export const TASTE_GRAPH = 'MATCH (:Client {id: $p})-[l:LEANS]->(d:TasteDim)-[e:POLE]->(tp:TastePole)-[:NAMES]->(t:Technique) '
  + 'RETURN d.id AS dim, d.question AS question, l.value AS lean, e.end AS end, tp.id AS pole, tp.label AS label, collect(t.id) AS techniques';

const ORDER = ['density', 'signal', 'voice', 'colour', 'copy', 'texture']; // the two map axes first, then the four style picks
const DIM = { density: 'space', signal: 'badges', voice: 'headline', colour: 'colour', copy: 'words', texture: 'finish' };
const CHIP = { plain: 'plain-spoken' };

// Six leanings, one per dimension: the pole the saved lean points to, or none when the lean is within 0.1 of the middle.
export function tasteGraph(wf, pid) {
  const rows = wf.act('taste graph', () => wf.query(TASTE_GRAPH, { p: pid }));
  return ORDER.map(dim => {
    const both = rows.filter(r => r.dim === dim);
    if (!both.length) return null;
    const lean = Number(both[0].lean), r = both.find(x => Number(x.end) === (lean >= 0.5 ? 1 : 0)) ?? both[0];
    const strength = Math.min(1, Math.abs(lean - 0.5) * 2), none = strength <= 0.2;
    return { dim, name: DIM[dim] ?? dim, question: r.question, lean, strength, none, pole: none ? null : r.pole, label: none ? 'No lean' : r.label,
      techniques: none ? [] : r.techniques, stroke: Math.round((1 + 3 * strength) * 10) / 10 };
  }).filter(Boolean);
}

export const noPicks = leanings => leanings.every(l => l.none);

// The three words over the graph, read from the same leanings: badges, space, headline.
export function tasteChips(leanings) {
  if (noPicks(leanings)) return ['in the middle'];
  return ['signal', 'density', 'voice'].map(d => leanings.find(l => l.dim === d)?.pole).filter(Boolean).map(p => CHIP[p] ?? p);
}

const say = l => l.none ? `${l.name}: no lean` : `${l.name}: leans ${Math.round(l.strength * 100)}% to ${l.label}, which names ${l.techniques.map(nice).join(', ')}`;

// 720 by 300: You at the left, a leaning per row (stroke 1 to 4 by lean), then the technique its pole names.
export function tasteSvg(leanings) {
  const y = i => 30 + i * 48, X0 = 44, X1 = 236, X2 = 520;
  return `<svg class="tg" viewBox="0 0 720 300" role="group" aria-label="Your taste graph">
    <circle class="tg-you" cx="${X0}" cy="150" r="9"/><text class="tg-you-w" x="${X0}" y="182" text-anchor="middle">You</text>
    ${leanings.map((l, i) => `<g class="tg-l${l.none ? ' none' : ''}" tabindex="0" role="img" aria-label="${esc(say(l))}"><title>${esc(l.question)}</title>
      <rect class="tg-hit" x="${X0}" y="${y(i) - 24}" width="${720 - X0}" height="48"/>
      <path class="tg-lean" d="M${X0} 150 C${X0 + 90} 150 ${X1 - 90} ${y(i)} ${X1} ${y(i)}" stroke-width="${l.stroke}"/>
      <path class="tg-names" d="M${X1} ${y(i)} H${X2}"/>
      <circle class="tg-dim" cx="${X1}" cy="${y(i)}" r="5"/>
      <text class="tg-pole" x="${X1 + 14}" y="${y(i) - 8}">${esc(l.label)}</text>
      <text class="tg-name" x="${X1 + 14}" y="${y(i) + 16}">${esc(l.name)}</text>
      ${l.none ? '' : `<rect class="tg-tech" x="${X2 - 4}" y="${y(i) - 4}" width="8" height="8"/><text class="tg-tech-w" x="${X2 + 14}" y="${y(i) + 5}">${esc(l.techniques.map(nice).join(', '))}</text>`}
    </g>`).join('')}
  </svg>`;
}

// The same six leanings as rows, for a phone: name, a rule as thick as the lean, the pole, its techniques.
export const tasteRows = leanings => `<ul class="tg-rows">${leanings.map(l => `<li class="${l.none ? 'none' : ''}"><span class="tg-name">${esc(l.name)}</span>`
  + `<i style="height:${l.stroke}px" aria-hidden="true"></i><b>${esc(l.label)}</b>${l.none ? '' : `<span class="tg-tech-w">${esc(l.techniques.map(nice).join(', '))}</span>`}</li>`).join('')}</ul>`;

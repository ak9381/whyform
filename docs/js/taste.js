// The taste graph (spec 9): one statement returns You -LEANS-> six dimensions -POLE-> the pole each leans to -NAMES-> its
// techniques. Drawn once as a small fixed node-link picture (wide) and as six rows (phone). No pan, no zoom.

import { esc } from './views.js';
import { plainName } from './labels.js';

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
    const none = Math.abs(lean - 0.5) <= 0.1; // a pick is one pole or the other: the graph holds no strength, so none is drawn
    return { dim, name: DIM[dim] ?? dim, question: r.question, lean, none, pole: none ? null : r.pole, word: none ? '' : CHIP[r.pole] ?? r.pole,
      label: none ? 'No lean' : r.label, techniques: none ? [] : r.techniques };
  }).filter(Boolean);
}

export const noPicks = leanings => leanings.every(l => l.none);

// The three words over the graph, read from the same leanings: badges, space, headline. Each row repeats its word.
export function tasteChips(leanings) {
  if (noPicks(leanings)) return ['in the middle'];
  return ['signal', 'density', 'voice'].map(d => leanings.find(l => l.dim === d)?.word).filter(Boolean);
}
const caption = l => l.none ? l.name : `${l.name}: ${l.word}`;

const say = l => l.none ? `${l.name}: no lean` : `${caption(l)}. Your pick: ${l.label}. Technique it names: ${l.techniques.map(plainName).join(', ')}`;

// 720 by 300: You at the left, a leaning per row under two column labels, then the technique its pole names.
export function tasteSvg(leanings) {
  const y = i => 52 + i * 44, X0 = 44, X1 = 236, X2 = 520;
  return `<svg class="tg" viewBox="0 0 720 300" role="group" aria-label="Your taste graph">
    <circle class="tg-you" cx="${X0}" cy="150" r="9"/><text class="tg-you-w" x="${X0}" y="182" text-anchor="middle">You</text>
    <text class="tg-col" x="${X1 + 14}" y="12">Your pick</text><text class="tg-col" x="${X2 + 14}" y="12">Technique it names</text>
    ${leanings.map((l, i) => `<g class="tg-l${l.none ? ' none' : ''}" tabindex="0" role="img" aria-label="${esc(say(l))}"><title>${esc(l.question)}</title>
      <rect class="tg-hit" x="${X0}" y="${y(i) - 22}" width="${720 - X0}" height="44"/>
      <path class="tg-lean" d="M${X0} 150 C${X0 + 90} 150 ${X1 - 90} ${y(i)} ${X1} ${y(i)}"/>
      <path class="tg-names" d="M${X1} ${y(i)} H${X2}"/>
      <circle class="tg-dim" cx="${X1}" cy="${y(i)}" r="5"/>
      <text class="tg-pole" x="${X1 + 14}" y="${y(i) - 7}">${esc(l.label)}</text>
      <text class="tg-name" x="${X1 + 14}" y="${y(i) + 16}">${esc(caption(l))}</text>
      ${l.none ? '' : `<rect class="tg-tech" x="${X2 - 4}" y="${y(i) - 4}" width="8" height="8"/><text class="tg-tech-w" x="${X2 + 14}" y="${y(i) + 5}">${esc(l.techniques.map(plainName).join(', '))}</text>`}
    </g>`).join('')}
  </svg>`;
}

// The same six leanings as rows, for a phone: the dimension and its word, the pick, the technique it names.
export const tasteRows = leanings => `<ul class="tg-rows">${leanings.map(l => `<li class="${l.none ? 'none' : ''}"><span class="tg-name">${esc(caption(l))}</span>`
  + `<b>${esc(l.label)}</b>${l.none ? '' : `<span class="tg-tech-w">${esc(l.techniques.map(plainName).join(', '))}</span>`}</li>`).join('')}</ul>`;

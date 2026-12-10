// Task 71: the studio's domain-first words, the taste graph, the model view and the true source count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { modelView } from '../../docs/js/model.js';
import { TASTE_GRAPH, tasteGraph, tasteChips, tasteSvg, tasteRows, noPicks } from '../../docs/js/taste.js';
import { TRACE, traceLine } from '../../docs/js/views.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root)).toString();
const html = read('docs/studio.html'), US = 'daybreak-bar-us';
const load = () => Whyform.load({ graphJson: read('docs/data/graph.json'), wasmBytes: fs.readFileSync(new URL('docs/vendor/relate/relate_bg.wasm', root)) });

test('model view: the numbers of each market come from latent.json', () => {
  const { models } = JSON.parse(read('docs/data/latent.json'));
  const us = modelView(models.us), ind = modelView(models.in);
  assert.deepEqual(us.boxes, [['865', 'real sections', 'from 103 pages'], ['25', 'techniques, yes or no', ''], ['2', 'numbers', ''], ['', 'the map', '']]);
  assert.equal(us.say, 'A small linear model: PCA with 2 components, our autoencoder. On 173 held-out sections its reconstruction error is 41% lower than predicting the average section.');
  assert.deepEqual(ind.boxes[0], ['978', 'real sections', 'from 113 pages']);
  assert.match(ind.say, /On 196 held-out sections its reconstruction error is 40% lower than predicting the average section\.$/);
});

test('the model is named only in its full phrase, never in a heading, and never as a neural net', async () => {
  const wf = await load();
  wf.saveTaste(US, { density: 0.2, signal: 0.8, voice: 0.5, colour: 0.15, copy: 0.85, texture: 0.5 });
  const leanings = tasteGraph(wf, US), { models } = JSON.parse(read('docs/data/latent.json'));
  const shown = html + tasteSvg(leanings) + tasteRows(leanings) + JSON.stringify([modelView(models.us), modelView(models.in)]);
  assert.doesNotMatch(shown, /\b(neural|network|deep)\b/i);
  assert.doesNotMatch(html, /autoencoder|steering/i); // the page's own text and headings; the phrase is written by the script
  const code = ['studio.js', 'model.js', 'taste.js', 'smart.js', 'landing.js', 'hood.js', 'views.js'].map(f => read(`docs/js/${f}`)).join('\n');
  const rest = code.replaceAll(/a small linear model, PCA, our autoencoder|a small linear model: PCA with \$\{n\} components, our autoencoder/gi, '');
  assert.doesNotMatch(rest, /autoencoder/i);
});

test('taste graph: one statement under its own action; the chips are the leanings; no picks says so', async () => {
  const wf = await load(), seen = [];
  wf.saveTaste(US, { density: 0.2, signal: 0.8, voice: 0.85, colour: 0.15, copy: 0.5, texture: 0.5 });
  wf.onQuery = q => seen.push(q);
  const l = tasteGraph(wf, US);
  assert.deepEqual(seen.map(q => [q.text, q.action]), [[TASTE_GRAPH, 'taste graph']]);
  assert.deepEqual(l.map(x => [x.dim, x.pole]), [['density', 'airy'], ['signal', 'bold'], ['voice', 'plain'], ['colour', 'muted'], ['copy', null], ['texture', null]]);
  assert.deepEqual(tasteChips(l), ['bold', 'airy', 'plain-spoken']);
  assert.deepEqual(l.filter(x => !x.none).map(x => x.word), ['airy', 'bold', 'plain-spoken', 'muted']); // each row carries its chip word
  // every leaning's pole names the technique the graph says it names
  for (const x of l.filter(x => !x.none)) {
    assert.deepEqual(x.techniques, wf.query('MATCH (:TastePole {id: $id})-[:NAMES]->(t:Technique) RETURN t.id AS t', { id: x.pole }).map(r => r.t));
  }
  const svg = tasteSvg(l), rows = tasteRows(l);
  assert.equal((svg.match(/class="tg-l[ "]/g) || []).length, 6);
  assert.equal((rows.match(/<li/g) || []).length, 6);
  for (const s of ['Room to breathe', 'Say them big', 'One main thing', 'Big vs small', 'No lean', 'badges: bold', 'space: airy']) { assert.ok(svg.includes(s), s); assert.ok(rows.includes(s), s); }
  assert.match(svg, /^<svg class="tg" viewBox="0 0 720 300"/);
  assert.match(svg, />Your pick<\/text><text class="tg-col" x="\d+" y="12">Technique it names</);
  assert.doesNotMatch(svg + rows, /stroke-width|leans \d/); // the graph holds no strength, so no weight is drawn or said
  assert.equal(traceLine(12, 20), '12 of 20 lines of your copy trace to a source');

  wf.saveTaste(US, { density: 0.5, signal: 0.5, voice: 0.5, colour: 0.5, copy: 0.5, texture: 0.5 }); // Skip
  const none = tasteGraph(wf, US);
  assert.ok(noPicks(none) && !noPicks(l));
  assert.deepEqual(tasteChips(none), ['in the middle']);
});

test('the studio words: domain first, and a true count where "every fact" stood', async () => {
  assert.match(html, /<button type="button" data-step="graph">Domain<span class="rail-w"> graph<\/span><\/button>/);
  assert.match(html, /<h1 id="graphTitle" tabindex="-1">Your domain graph<\/h1><p class="l2">Your website and ads are built from it\.<\/p>/);
  assert.match(html, /<h1 id="briefTitle" tabindex="-1">Name your product\.<\/h1>/);
  assert.match(html, /<h1 id="profileTitle" tabindex="-1">Your taste graph<\/h1><p class="l2">Six picks\. Named techniques\.<\/p>/);
  for (const s of ['Six picks are a nudge, not a measurement of you.', 'No picks yet. This is the default.', 'Food pack today']) assert.ok(html.includes(s), s);
  assert.doesNotMatch(html + read('docs/index.html'), /[Ee]very fact|[–—]/);
  // the count, walked line by line here, is what the landing's static text says and what the two pages compute
  const wf = await load();
  const lines = wf.query('MATCH (c:Claim {product: $p}) RETURN c.key AS k', { p: US }).map(r => r.k);
  const sourced = lines.filter(k => wf.query('MATCH (c:Claim {product: $p, key: $k})-[:USES]->(:Fact)-[:FROM_SOURCE]->(s:Source) RETURN s.id AS s LIMIT 1', { p: US, k }).length);
  const tr = wf.query(TRACE, { p: US })[0];
  assert.deepEqual([tr.sourced, tr.lines], [sourced.length, lines.length]);
  assert.ok(sourced.length < lines.length); // not every line: the sentence must stay a count
  assert.ok(read('docs/index.html').includes(`<em class="beat-n" id="traceCount">${traceLine(sourced.length, lines.length, "the demo bar's copy")}</em>`));
  assert.match(read('docs/js/studio.js'), /\$\('#graphTrace'\)\.textContent = traceLine\(tr\.sourced, tr\.lines\);/);
});

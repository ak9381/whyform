// A section's wireframe: pure, deterministic, drawn from structure only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { elements, wireframe, wireframeNode } from '../../docs/js/wireframe.js';

const count = (svg, re) => (svg.match(re) || []).length;
const hero = { bbox: [0, 0, 1440, 720], layout: 'prov-layout-two-col-split',
  components: [{ type: 'button', count: 2 }, { type: 'image-media', count: 131 }, { type: 'text-input', count: 1 }],
  images: [{ role: 'product', count: 10 }] };

test('wireframe: same section, same SVG; size follows the box aspect unless a height is given', () => {
  const a = wireframe(hero, { w: 320 });
  assert.equal(a, wireframe(JSON.parse(JSON.stringify(hero)), { w: 320 }));
  assert.match(a, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 320 160" width="320" height="160"/);
  assert.match(wireframe(hero, { w: 320, h: 90 }), /viewBox="0 0 320 90"/);
  assert.match(wireframe({ bbox: [0, 0, 1440, 9000] }, { w: 200 }), /viewBox="0 0 200 250"/); // a very tall section is clamped
  assert.ok(!/NaN|undefined|Infinity/.test(a));
});

test('wireframe: buttons are pills (first one accent), images are crossed boxes, capped at six', () => {
  const svg = wireframe(hero, { accent: '#ff5500' });
  assert.equal(count(svg, /class="wf-pill"/g), 2);
  assert.equal(count(svg, /fill="#ff5500"/g), 1);
  assert.equal(count(svg, /class="wf-media"/g), 6);
  assert.equal(count(svg, /class="wf-input"/g), 1);
  assert.equal(new Set(svg.match(/#[0-9a-f]{6}/g)).size, 5); // paper, ink, two greys, one accent
});

test('wireframe: cards, stat tiles, logo wall, carousel, table and accordion each draw their own shape', () => {
  const svg = wireframe({ bbox: [0, 0, 1440, 1400], components: [{ type: 'card', count: 4 }, { type: 'stat-tile', count: 3, variant: 'strip' },
    { type: 'logo-strip', count: 12 }, { type: 'carousel', count: 1 }, { type: 'table', count: 1 }, { type: 'accordion', count: 2 }, { type: 'top-bar', count: 1 }] });
  for (const [cls, n] of [['wf-card', 4], ['wf-stat', 3], ['wf-logo', 6], ['wf-table', 1], ['wf-row', 2]]) assert.equal(count(svg, new RegExp(`class="${cls}"`, 'g')), n, cls);
  assert.match(svg, /data-el="carousel"/); assert.match(svg, /data-el="top-bar"/);
});

test('wireframe: a split layout puts text on the left and media on the right; otherwise rows are stacked', () => {
  const x = (svg, cls) => Number(svg.match(new RegExp(`<rect x="([\\d.]+)"[^>]*class="${cls}"`))[1]);
  const split = wireframe(hero), stacked = wireframe({ ...hero, layout: 'prov-layout-single-column' });
  assert.ok(x(split, 'wf-pill') < 160 && x(split, 'wf-media') > 140);
  assert.ok(x(stacked, 'wf-media') < 40);
});

test('wireframe: no word from the site is drawn; an unknown type is a dashed box; an empty section still draws', () => {
  const svg = wireframe({ ...hero, copy: { headline: 'Buy now' }, components: [{ type: 'button', count: 1, label_text: 'Menu' }, { type: 'tooltip', count: 2 }] });
  assert.ok(!/Buy now|Menu|<text/.test(svg));
  assert.equal(count(svg, /class="wf-other"/g), 2);
  for (const s of [{}, undefined, { components: [], images: [] }]) assert.match(wireframe(s), /aria-label="Section wireframe: text only"/);
  assert.match(wireframe({ images: [{ role: 'decor', count: 2 }] }), /data-el="image-media" data-n="2"/); // images without an image-media element
});

test('wireframe: a node picture is a small fixed tile with a data URL; elements lists the children to expand into', () => {
  const n = wireframeNode(hero, 96);
  assert.deepEqual([n.w, n.h], [96, 72]);
  assert.match(n.svg, /viewBox="0 0 96 72"/);
  assert.equal(decodeURIComponent(n.url.replace('data:image/svg+xml,', '')), n.svg);
  assert.equal(wireframeNode(hero).url, n.url);
  assert.deepEqual(elements({ ...hero, components: [{ type: 'stat-tile', count: 3, variant: 'strip', label_text: 'x' }, { type: 'carousel' }] }), [
    { kind: 'component', type: 'stat-tile', count: 3, variant: 'strip' }, { kind: 'component', type: 'carousel', count: 1 },
    { kind: 'image', type: 'product', count: 10 }]);
  assert.deepEqual(elements(), []);
});

test('wireframe: a short section draws fewer rows instead of squeezing them', () => {
  const s = { bbox: [0, 0, 1440, 200], components: ['card', 'stat-tile', 'table', 'accordion', 'logo-strip'].map(type => ({ type, count: 2 })) };
  assert.ok((wireframe(s).match(/data-el=/g) || []).length < (wireframe({ ...s, bbox: [0, 0, 1440, 1400] }).match(/data-el=/g) || []).length);
});

test('wireframe: every captured section in the graph draws, from its own edges', () => {
  const g = JSON.parse(fs.readFileSync(new URL('../../docs/data/graph.json', import.meta.url)));
  const secs = new Map(g.nodes.filter(n => n[0][0] === 'Section' && n[1].bbox).map(n => [`Section|${n[1].id}`, { ...n[1], components: [], images: [] }]));
  for (const [t, a, b, p] of g.rels) {
    if (t === 'HAS_ELEMENT') secs.get(a).components.push({ type: b.split('|')[1], ...p });
    if (t === 'SHOWS') secs.get(a).images.push({ role: b.split('|')[1], ...p });
  }
  assert.equal(secs.size, 1776);
  for (const s of secs.values()) {
    const svg = wireframe(s, { w: 240 }) + wireframeNode(s).svg;
    assert.ok(svg.endsWith('</svg>') && !/NaN|undefined|Infinity|-\d+(\.\d)?" (height|rx)/.test(svg), s.id);
  }
});

// The Check step's Relate pane (app.html). It starts empty. Each approve loads that source's committed slice
// (docs/data/slices: the files the hosted import loads, byte for byte) into Relate in this tab, and the pane draws what
// Relate returns. A source that imports nothing adds nothing, and the pane says so. Nothing here sends anything.
// The rules come first and import in Node; mountPane touches the page.
import { graphSource } from './sources.js';
import { readWhole, colorOf, relColor, tint } from './relatecanvas.js';
import { pacer } from './grow.js';

// Design data the hosted load keeps out of Relate (app-worker/src/load.js DROP and kept; a test holds the two the same).
export const DROP = new Set(['Site', 'Section', 'Pattern', 'Technique', 'Embedding', 'Model', 'Loading', 'Component', 'ImageRole', 'Tell', 'Palette', 'Genre']);
export const kept = g => ({ nodes: g.nodes.filter(([l]) => !DROP.has(l[0])),
  rels: g.rels.filter(([, a, b]) => !DROP.has(a.split('|')[0]) && !DROP.has(b.split('|')[0])) });

// What the approved sources load, by the hosted gate's rules (load.js gate): a source loads the slice of its import
// tool, once, when its URL is the locked one, and only with the slices that slice points at. said(source_id) -> decision.
// -> { load: [{ source_id, slice }] in load order, wait: [source_id] approved but short of a slice they point at }
export function wanted(manifest, plan, said) {
  const got = [], taken = new Set(), of = x => manifest.slices[x.slice];
  for (const s of plan.needs.flatMap(n => n.sources)) {
    const slice = Object.keys(manifest.slices).find(k => manifest.slices[k].tool === (s.mapping?.tool ?? 0)), m = manifest.slices[slice];
    if (!slice || said(s.source_id) !== 'approve' || taken.has(slice) || (m.lock && !graphSource([m.lock], s))) continue;
    taken.add(slice), got.push({ source_id: s.source_id, slice });
  }
  const ok = x => of(x).needs.every(d => taken.has(d));
  return { load: got.filter(ok).sort((a, b) => of(a).needs.length - of(b).needs.length), wait: got.filter(x => !ok(x)).map(x => x.source_id) };
}

const num = v => Number(v).toLocaleString('en-US');
export const grewText = (nodes, rels) => `+${num(nodes)} nodes · +${num(rels)} relationships`;
export const NOTHING = 'nothing loads', WAITS = 'waits for the ingredient taxonomy', FAILED = 'The graph did not load.';
const EMPTY = { nodes: [], links: [], labels: [] }, KEY = 5, HOLD = 45;

async function sha256(text) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');
}

// box: #growPane. -> { warm(plan), sync(plan, said, last), done(), loaded() }
// The rig reads the box: data-state (empty, loading, grown, error), data-seq (decisions handled), data-grew (loads done),
// data-last (grew, nothing, waits), data-nodes, data-rels, data-moving. Each load also fires 'whyform:grew' on the document.
export function mountPane(box, { still = () => false } = {}) {
  const $ = s => box.querySelector(s), el = $('#growCanvas'), outs = [$('#growNodes'), $('#growRels')];
  const at = name => new URL(`../data/slices/${name}`, import.meta.url), files = new Map();
  const file = name => files.get(name) ?? files.set(name, fetch(at(name)).then(r => { if (!r.ok) throw new Error(name); return r.text(); })).get(name);
  const manifest = () => file('manifest.json').then(JSON.parse);
  let wf = null, have = [], busy = Promise.resolve(), fg = null, by = new Map(), shown = [0, 0], raf = 0, ticks = 0, engine = null;
  const set = (k, v) => { box.dataset[k] = String(v); };
  const clear = () => { wf?.db?.free?.(); wf = null; have = []; by = new Map(); if (fg) draw(EMPTY); };

  // The counters roll from what was on screen to what Relate now holds.
  const count = to => {
    const from = shown, t0 = performance.now();
    cancelAnimationFrame(raf);
    const step = now => {
      const p = still() ? 1 : Math.min(1, (now - t0) / 900), e = 1 - (1 - p) ** 3;
      shown = to.map((v, i) => Math.round(from[i] + (v - from[i]) * e));
      shown.forEach((v, i) => { outs[i].textContent = num(v); });
      if (p < 1) raf = requestAnimationFrame(step);
    };
    step(t0);
  };

  // The whole store as Relate returns it. Nodes already drawn keep their places; new ones start off to the cards' side and fly in.
  const draw = d => {
    if (!fg) {
      fg = new globalThis.ForceGraph(el);
      fg.backgroundColor('#ffffff').nodeRelSize(3.5).enablePointerInteraction(false).enableZoomInteraction(false).enablePanInteraction(false)
        .nodeColor(n => colorOf(n.label)).linkColor(l => tint(relColor(l.type), 0.2)).linkWidth(1)
        .cooldownTicks(160).d3AlphaDecay(0.045).d3VelocityDecay(0.3) // the Relate screen's forces; 160 steps and it rests, by count, so a tab in the background rests too
        .onEngineTick(() => { if (ticks++ > HOLD && ticks % 12 === 0) fg.zoomToFit(300, 20); }) // the camera holds still while new dots fly in, then follows
        .onEngineStop(() => { fg.zoomToFit(400, 20); set('moving', false); });
      fg.d3Force('charge').strength(-9);
      fg.d3Force('frame', alpha => { for (const n of fg.graphData().nodes) { n.vx -= n.x * 0.07 * alpha; n.vy -= n.y * 0.07 * alpha; } });
      if (still()) fg.warmupTicks(160).cooldownTicks(0); // reduced motion: drawn at rest
      new ResizeObserver(() => { if (el.clientWidth) fg.width(el.clientWidth).height(el.clientHeight); }).observe(el);
    }
    const far = Math.max(260, 12 * Math.sqrt(d.nodes.length)), w = el.clientWidth, h = el.clientHeight; // about where this many dots come to rest (measured: 910 for 5,996)
    for (const n of d.nodes) {
      const o = by.get(n.id);
      if (o) n.x = o.x, n.y = o.y; else n.x = -far * (1.3 + 1.2 * Math.random()), n.y = far * (Math.random() - 0.5) * 2;
    }
    by = new Map(d.nodes.map(n => [n.id, n])); ticks = 0;
    set('moving', d.nodes.length > 0);
    fg.width(w).height(h).graphData({ nodes: d.nodes, links: d.links });
    if (d.nodes.length && !still()) fg.centerAt(0, 0, 250).zoom(Math.min(w, h) / (2.3 * far), 250);
    $('#growKey').replaceChildren(...d.labels.slice(0, KEY).map(([label]) => {
      const li = document.createElement('li'); li.textContent = label; li.style.setProperty('--c', colorOf(label)); return li;
    }));
    count([d.nodes.length, d.links.length]);
    set('nodes', d.nodes.length); set('rels', d.links.length);
  };
  const note = (text, last) => { $('#growNote').textContent = text; set('last', last); };

  async function run(plan, said, last) {
    const man = await manifest(), w = wanted(man, plan, said), names = w.load.map(x => x.slice);
    if (have.some(n => n !== 'base' && !names.includes(n))) { // an approval was taken back: the store starts again from what is still approved
      clear(); set('state', 'empty');
    }
    const add = names.filter(n => !have.includes(n));
    if (!add.length) {
      if (last && !w.load.some(x => x.source_id === last.id)) note(`${last.name}: ${w.wait.includes(last.id) ? WAITS : NOTHING}`, w.wait.includes(last.id) ? 'waits' : 'nothing');
      return;
    }
    set('state', 'loading');
    const t0 = performance.now(), pace = pacer();
    let nodes = 0, rels = 0;
    if (!wf) { wf = await (engine ??= import('./engine.js')).then(m => m.Whyform.load({ graphJson: { nodes: [], rels: [] } })); add.unshift('base'); } // the hosted load's base goes in with the first source
    for (const n of add) {
      const text = await file(`${n}.json`);
      if (globalThis.crypto?.subtle && await sha256(text) !== man.slices[n].sha256) throw new Error(`${n}: not the locked file`); // shortcut: no SubtleCrypto off https and localhost, so no hash is checked there
      await wf.add(kept(JSON.parse(text)), { onStep: q => { nodes += q.stats?.nodes_created ?? 0; rels += q.stats?.relationships_created ?? 0; return pace(); } });
      have.push(n);
    }
    draw(readWhole(wf));
    const only = w.load.filter(x => add.includes(x.slice)), named = only.length === 1 && only[0].source_id === last?.id;
    note(`${named ? `${last.name}: ` : ''}${grewText(nodes, rels)}`, 'grew');
    set('state', 'grown'); set('grew', Number(box.dataset.grew) + 1);
    document.dispatchEvent(new CustomEvent('whyform:grew', { detail: { sources: only.map(x => x.source_id), slices: add, added: { nodes, rels },
      nodes: by.size, rels: Number(box.dataset.rels), ms: Math.round(performance.now() - t0) } }));
  }

  // The recording rig asks where a named node is drawn (page pixels), to anchor a callout on that real node.
  box.where = name => { const n = [...by.values()].find(x => x.name === name); if (!n || !fg) return null; const p = fg.graph2ScreenCoords(n.x, n.y), r = el.getBoundingClientRect(); return { x: r.x + p.x, y: r.y + p.y, label: n.label, name: n.name }; };
  return {
    // Fetch what an approve will need, so the first one is quick. Nothing is loaded into Relate here.
    warm(plan) {
      manifest().then(m => { for (const [n, s] of Object.entries(m.slices)) if (!s.tool || plan.needs.some(x => x.sources.some(y => y.mapping?.tool === s.tool))) file(`${n}.json`).catch(() => {}); }).catch(() => {});
      (engine ??= import('./engine.js')).catch(() => { engine = null; });
    },
    // One at a time, in the order asked. last: { id, name } of the source just decided, for the note.
    sync(plan, said, last = null) {
      busy = busy.then(() => run(plan, said, last)).catch(err => { console.error(err); files.clear(); clear(); note(FAILED, 'error'); set('state', 'error'); }) // a half-made load is dropped whole
        .then(() => { if (last) set('seq', Number(box.dataset.seq) + 1); });
      return busy;
    },
    done: () => busy,
    loaded: () => have.filter(n => n !== 'base'),
  };
}

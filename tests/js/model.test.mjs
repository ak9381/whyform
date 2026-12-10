// The model loader: the weights file's copies and hash, decode parity with the graph, and each fallback line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { HF_URL, SHA256, TEXT, decode, encode, loadModel } from '../../docs/js/model.js';
import { Whyform } from '../../docs/js/engine.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const file = read('docs/data/latent.json');
const HF = `https://huggingface.co/someone/whyform-latent/resolve/${'a'.repeat(40)}/latent.json`;
const ok = bytes => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array(bytes).buffer });
// A fetch that serves the committed copy for any url not on huggingface.co, and `hub` for one that is.
const fake = (hub, seen = []) => Object.assign(async (url, opts) => { seen.push(url); return url.startsWith('https://huggingface.co/') ? hub(opts) : ok(file); }, { seen });

test('the three copies of latent.json are byte-identical and match SHA256, and the model card prints it', () => {
  assert.ok(file.equals(read('data/sections/latent.json')));
  assert.ok(file.equals(read('hf/latent.json')));
  assert.equal(createHash('sha256').update(file).digest('hex'), SHA256);
  const card = read('hf/README.md').toString();
  assert.ok(card.includes(SHA256));
  assert.equal(card.replaceAll('a small linear model, PCA with two components, our autoencoder', '').match(/autoencoder/i), null);
  assert.doesNotMatch(card, /[\u2013\u2014]|neural|network|deep|model call/i);
});

test('no Hugging Face link ships until the owner sets one', () => assert.equal(HF_URL, ''));

test('decode equals Whyform.decodeAt to 4 decimals at 20 points per market', async () => {
  const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
  const { models } = JSON.parse(file);
  for (const market of ['us', 'in']) {
    for (let i = 0; i < 20; i++) {
      const x = +(-1.6 + 0.17 * i).toFixed(2), y = +(1.4 - 0.13 * i).toFixed(2), mine = decode(models[market], x, y), theirs = wf.decodeAt(x, y, market);
      assert.deepEqual(Object.keys(mine).sort(), Object.keys(theirs).sort());
      for (const t in mine) assert.ok(Math.abs(mine[t] - theirs[t]) < 1.0001e-4, `${market} ${x},${y} ${t}: ${mine[t]} vs ${theirs[t]}`);
    }
  }
});

test('with no link: one request, to this site, and the committed-copy receipt', async () => {
  const f = fake(() => assert.fail('asked Hugging Face'));
  const m = await loadModel({ fetchFn: f });
  assert.equal(f.seen.length, 1);
  assert.match(f.seen[0], /\/docs\/data\/latent\.json$/);
  assert.equal(m.source, 'copy');
  assert.equal(m.note, '');
  assert.equal(m.receipt, 'Loaded whyform-latent-us · committed copy · 65.8 KB · sha256 15a12259…');
  assert.match(m.log, /^model load · .+ · \d+ ms$/);
  assert.deepEqual(m.decode(0.3, -0.2), decode(m.models.us, 0.3, -0.2));
  assert.equal((await loadModel({ fetchFn: f, market: 'in' })).receipt, 'Loaded whyform-latent-in · committed copy · 65.8 KB · sha256 15a12259…');
});

test('a link that is not a commit-pinned huggingface.co latent.json is never fetched', async () => {
  for (const hfUrl of ['https://huggingface.co/someone/whyform-latent/resolve/main/latent.json', 'https://example.com/latent.json', HF + '?x=1']) {
    const f = fake(() => assert.fail('asked'));
    assert.equal((await loadModel({ fetchFn: f, hfUrl })).source, 'copy');
    assert.equal(f.seen.length, 1);
  }
});

test('with the link set and the right bytes: the Hugging Face receipt', async () => {
  const f = fake(() => ok(file));
  const m = await loadModel({ fetchFn: f, hfUrl: HF });
  assert.deepEqual(f.seen, [HF]);
  assert.match(m.receipt, /^Loaded whyform-latent-us from Hugging Face · 65\.8 KB · sha256 15a12259… matches the committed copy · \d+ ms$/);
  assert.match(m.log, /^model load · huggingface\.co · \d+ ms$/);
});

test('timeout, 404 and wrong bytes each fall back to the committed copy with their line', async () => {
  const cases = [
    // never answers; the ref'd timer keeps Node alive, as AbortSignal.timeout's own timer does not
    [opts => new Promise((_, no) => { setTimeout(() => {}, 200); opts.signal.addEventListener('abort', () => no(opts.signal.reason)); }), TEXT.unreachable, { timeoutMs: 30 }],
    [() => ({ ok: false, status: 404 }), TEXT.unreachable, {}],
    [() => { throw new TypeError('Failed to fetch'); }, TEXT.unreachable, {}],
    [() => ok(Buffer.concat([file, Buffer.from(' ')])), TEXT.mismatch, {}],
  ];
  for (const [hub, line, extra] of cases) {
    const f = fake(hub), m = await loadModel({ fetchFn: f, hfUrl: HF, ...extra });
    assert.equal(m.note, line);
    assert.equal(m.source, 'copy');
    assert.equal(m.receipt, 'Loaded whyform-latent-us · committed copy · 65.8 KB · sha256 15a12259…');
    assert.equal(f.seen.length, 2);
    assert.equal(decode(m.models.us, 0, 0)['scale-contrast'], m.decode(0, 0)['scale-contrast']);
  }
  assert.equal(TEXT.unreachable, 'Hugging Face not reachable. Using the committed copy.');
  assert.equal(TEXT.mismatch, 'The Hugging Face file did not match. Using the committed copy.');
});

test('a committed copy that does not match its hash is refused', async () => {
  await assert.rejects(loadModel({ fetchFn: async () => ok(Buffer.from('{"models":{}}')) }), /does not match/);
});

test('encode gives every real section its stored point, in both markets', () => {
  const g = JSON.parse(read('docs/data/graph.json'));
  const bits = new Map();
  for (const [type, a, b] of g.rels) if (type === 'STYLED_WITH') { const s = a.slice(a.indexOf('|') + 1); (bits.get(s) ?? bits.set(s, []).get(s)).push(b.slice(b.indexOf('|') + 1)); }
  const { models } = JSON.parse(file);
  for (const m of Object.values(models)) {
    assert.ok(Object.keys(m.coords).length > 800);
    for (const [id, [x, y]] of Object.entries(m.coords)) {
      const [ex, ey] = encode(m, bits.get(id) ?? []);
      assert.ok(Math.abs(ex - x) < 2e-4 && Math.abs(ey - y) < 2e-4, `${id}: ${ex},${ey} vs ${x},${y}`);
    }
  }
  assert.deepEqual(encode(models.us, ['not-a-technique']), encode(models.us, []));
});

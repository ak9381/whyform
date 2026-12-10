// The design model's loader: fetch the weights file, check its SHA-256, and decode with what was loaded.
// This is a weights download of a small JSON file. No model is called over the network; the arithmetic runs in this tab.

// OWNER: the one constant to set. Leave it empty until the public Hugging Face repo exists; while it is empty (or is not
// a commit-pinned huggingface.co link to latent.json) no request leaves this site and the committed copy is used.
// Form: https://huggingface.co/<user>/whyform-latent/resolve/<40 character commit hash>/latent.json
export const HF_URL = '';

// SHA-256 of docs/data/latent.json (byte-identical to data/sections/latent.json and hf/latent.json; tests/js/model.test.mjs).
export const SHA256 = '15a1225958795a28936b93c6c0eac07cd7c9ce4af20e131a30e117c86f614ff0';

const PINNED = /^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/resolve\/[0-9a-f]{40}\/latent\.json$/;
const COPY = new URL('../data/latent.json', import.meta.url).href;

export const TEXT = {
  unreachable: 'Hugging Face not reachable. Using the committed copy.',
  mismatch: 'The Hugging Face file did not match. Using the committed copy.',
};

// What the model reads at a point: technique id to likelihood, mean + loadings . latent, clamped to 0..1.
// model: one market's entry of latent.json. The same arithmetic as Whyform.decodeAt, on the loaded file.
export function decode(model, x, y) {
  const [cx, cy] = model.components, out = {};
  model.techniques.forEach((t, i) => { out[t] = Math.round(Math.max(0, Math.min(1, model.mean[i] + cx[i] * x + cy[i] * y)) * 1e4) / 1e4; });
  return out;
}

// The other half: a section's yes/no techniques to its point, (bits - mean) . components. Ids the model does not know are ignored.
export function encode(model, on) {
  const has = new Set(on);
  return model.components.map(c => Math.round(model.techniques.reduce((z, t, i) => z + ((has.has(t) ? 1 : 0) - model.mean[i]) * c[i], 0) * 1e4) / 1e4);
}

async function get(url, fetchFn, timeoutMs) {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = await res.arrayBuffer();
  const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
  return { bytes, sha };
}

// Load the weights. Returns { models, source: 'hf' | 'copy', receipt, note, log, sha, bytes, ms, decode(x, y, market) }.
// note is the fallback line when the Hugging Face file was tried and not used, else ''. Throws only if the committed
// copy itself cannot be read or does not match SHA256; the caller then keeps the graph's own decoder.
export async function loadModel({ market = 'us', hfUrl = HF_URL, fetchFn = fetch, timeoutMs = 3000 } = {}) {
  const t0 = performance.now(), name = `whyform-latent-${market}`;
  let got, source = 'copy', note = '', url = COPY;
  if (PINNED.test(hfUrl)) {
    try {
      got = await get(hfUrl, fetchFn, timeoutMs);
      if (got.sha === SHA256) { source = 'hf'; url = hfUrl; } else { got = null; note = TEXT.mismatch; }
    } catch { note = TEXT.unreachable; }
  }
  if (!got) {
    got = await get(COPY, fetchFn, timeoutMs);
    if (got.sha !== SHA256) throw new Error('The committed model file does not match its recorded SHA-256.');
  }
  const { models } = JSON.parse(new TextDecoder().decode(got.bytes));
  if (!models[market]) throw new Error(`No model for market ${market}.`);
  const ms = Math.round(performance.now() - t0), kb = (got.bytes.byteLength / 1000).toFixed(1), short = `sha256 ${got.sha.slice(0, 8)}…`;
  return { models, source, note, sha: got.sha, bytes: got.bytes.byteLength, ms,
    receipt: source === 'hf' ? `Loaded ${name} from Hugging Face · ${kb} KB · ${short} matches the committed copy · ${ms} ms`
      : `Loaded ${name} · committed copy · ${kb} KB · ${short}`,
    log: `model load · ${new URL(url).host || 'local file'} · ${ms} ms`, // the hood's log line (spec 11)
    decode: (x, y, m = market) => decode(models[m], x, y) };
}

// The model view's words (spec 10), in the numbers of one market's entry of latent.json. No engine text is printed.
export const modelPhrase = (n = 2) => `A small linear model: PCA with ${n} components, our autoencoder.`;
export function modelView(m) {
  const n = v => Number(v).toLocaleString('en-US'), pages = /from (\d+)/.exec(m.trained_on)?.[1]; // no count read, no count printed
  return {
    boxes: [[n(Object.keys(m.coords).length), 'real sections', pages ? `from ${n(pages)} pages` : ''],
      [n(m.techniques.length), 'techniques, yes or no', ''], [n(m.components.length), 'numbers', ''], ['', 'the map', '']],
    say: `${modelPhrase(m.components.length)} On ${n(m.heldout.sections)} held-out sections its reconstruction error is `
      + `${Math.round(m.heldout.error_reduction * 100)}% lower than predicting the average section.`,
  };
}

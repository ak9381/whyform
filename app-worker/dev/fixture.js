// LOCAL ONLY. `npm run dev:fixture` (wrangler dev, port 8102): the hosted API with the recorded food-001 calls and
// fetches (tests/fixtures/food-001) standing in for Claude and the web, so app.html can be driven end to end with no
// key and no spend. Nothing in src/ imports this file and wrangler.toml's main is src/index.js, so a deploy never
// bundles it. Guards: every request is refused unless DEV is "1" and the request host is localhost.
import worker, { Accounts, Run as LiveRun } from '../src/index.js';
import c1 from '../../tests/fixtures/food-001/calls/001.json';
import c2 from '../../tests/fixtures/food-001/calls/002.json';
import f1 from '../../tests/fixtures/food-001/fetches/001.json';
import f2 from '../../tests/fixtures/food-001/fetches/002.json';
import f3 from '../../tests/fixtures/food-001/fetches/003.json';
import f4 from '../../tests/fixtures/food-001/fetches/004.json';
import f5 from '../../tests/fixtures/food-001/fetches/005.json';
import f6 from '../../tests/fixtures/food-001/fetches/006.json';
import f7 from '../../tests/fixtures/food-001/fetches/007.json';
import f8 from '../../tests/fixtures/food-001/fetches/008.json';
import f9 from '../../tests/fixtures/food-001/fetches/009.json';
import f10 from '../../tests/fixtures/food-001/fetches/010.json';

const CALLS = [c1, c2], FETCHES = [f1, f2, f3, f4, f5, f6, f7, f8, f9, f10];
export const local = (req, env) => env.DEV === '1' && ['localhost', '127.0.0.1'].includes(new URL(req.url).hostname);

// Claude: the recorded reply for the model asked (Opus plans the needs, Sonnet maps). Any other URL is refused.
export async function claude(url, init) {
  if (!String(url).startsWith('https://api.anthropic.com/v1/messages')) throw new Error(`Fixture mode makes no request to ${url}.`);
  const rec = CALLS.find(c => c.request.model === JSON.parse(init.body).model);
  if (!rec) return Response.json({ error: 'no recorded call for this model' }, { status: 400 });
  return Response.json(String(url).includes('/count_tokens') ? { input_tokens: rec.counted_input_tokens } : rec.response);
}
// The web: the recorded fetch of that URL, or a 404 record.
export const record = async url => structuredClone(FETCHES.find(r => r.url === url)
  ?? { url, at: new Date().toISOString(), status: 404, note: '', bytes: 0, truncated: false, sha256: '', text: '' });

export class Run extends LiveRun {
  constructor(ctx, env) {
    super(ctx, env);
    if (env.DEV !== '1') throw new Error('Fixture mode runs only under wrangler dev.');
    Object.assign(this.core, { http: claude, record });
  }
}
export { Accounts };
export default {
  fetch: (req, env, ctx) => local(req, env) ? worker.fetch(req, env, ctx)
    : Response.json({ error: 'Fixture mode runs only on localhost under wrangler dev.' }, { status: 503 }),
};

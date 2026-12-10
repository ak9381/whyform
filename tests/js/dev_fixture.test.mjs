// The local fixture mode (app-worker/dev/fixture.js) cannot reach production: the deploy never bundles it, and the
// file refuses every request unless DEV is "1" on localhost. Its stand-ins make no network request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const W = new URL('../../app-worker/', import.meta.url), read = p => readFileSync(new URL(p, W), 'utf8');
const src = read('dev/fixture.js');

test('a deploy never bundles the fixture entry and never sets DEV', () => {
  const toml = read('wrangler.toml').replace(/^#.*$/gm, '');
  assert.match(toml, /^main = "src\/index\.js"$/m);
  assert.doesNotMatch(toml, /DEV|\[vars\]|\[env\./);
  for (const f of readdirSync(new URL('src/', W)).filter(f => f.endsWith('.js'))) assert.doesNotMatch(read(`src/${f}`), /dev\/fixture|tests\/fixtures/, f);
  const scripts = JSON.parse(read('package.json')).scripts;
  assert.equal(scripts.deploy, 'wrangler deploy');
  assert.match(scripts['dev:fixture'], /^wrangler dev dev\/fixture\.js /);
});

// The entry imports cloudflare:workers through src/index.js, so Node cannot load it: the guards are run from its text.
test('the fixture entry refuses anything but DEV=1 on localhost, and its Claude stand-in refuses every other URL', async () => {
  const local = new Function('req', 'env', `return (${/export const local = ([^;]+);/.exec(src)[1]})(req, env)`);
  const at = u => ({ url: u });
  assert.equal(local(at('http://localhost:8102/api/health'), { DEV: '1' }), true);
  assert.equal(local(at('http://localhost:8102/api/health'), {}), false);
  assert.equal(local(at('https://whyform-app.example.workers.dev/api/health'), { DEV: '1' }), false);
  assert.match(src, /fetch: \(req, env, ctx\) => local\(req, env\) \? worker\.fetch\(req, env, ctx\)\s+: Response\.json\(\{ error: [^}]+\}, \{ status: 503 \}\)/);
  assert.match(src, /if \(env\.DEV !== '1'\) throw new Error/);
  assert.match(src, /if \(!String\(url\)\.startsWith\('https:\/\/api\.anthropic\.com\/v1\/messages'\)\) throw new Error/);
  assert.doesNotMatch(src, /globalThis\.fetch|await fetch\(/); // no network of its own
});

test('app.html takes ?api= only on localhost and only for a localhost origin', () => {
  const js = readFileSync(new URL('../../docs/js/app.js', import.meta.url), 'utf8');
  const expr = /const LOCAL = ([\s\S]+?);\n/.exec(js)[1];
  const at = (hostname, search) => new Function('location', `return ${expr}`)({ hostname, search });
  assert.equal(at('localhost', '?api=http://localhost:8102'), 'http://localhost:8102');
  assert.equal(at('whyform.pages.dev', '?api=http://localhost:8102'), null);
  assert.equal(at('localhost', '?api=https://evil.example'), null);
  assert.equal(at('localhost', '?api=http://localhost:8102.evil.example'), null);
  assert.equal(at('localhost', ''), null);
});

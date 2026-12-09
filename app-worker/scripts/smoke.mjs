// Abuse smoke test for a deployed whyform-app Worker. It spends nothing unless you pass --spend-one-run.
// Usage: node app-worker/scripts/smoke.mjs <origin> [--spend-one-run] [--lockout]
//   ADMIN_TOKEN (optional): kill switch on, a run start refused, then the switch goes back to how it was.
//   INVITE_CODE (optional): a 70 KB run start with a good code gets 413. It stops before the human check, so nothing is spent.
//   --spend-one-run needs INVITE_CODE and TURNSTILE_TOKEN: one real hosted run (plan, approve every source, load,
//   check, graph, delete). It costs at most $2.50. For the token, open https://whyform.pages.dev/app.html, let the
//   human check pass, and run turnstile.getResponse() in the console. A token works once, for 5 minutes.
// One wrong code gets 401 (one strike of 5 this hour). --lockout sends up to 6, which locks this address until the next
// clock hour, admin routes included, so the kill switch over HTTP stops working from here. It runs last.
// Prints one pass or FAIL line per check and never a secret. Exits 1 on any failure.
import { pathToFileURL } from 'node:url';

const MCP_V = '2025-06-18', SITE = 'https://whyform.pages.dev', FOREIGN = 'https://evil.example';
export const TOOLS = ['start_run', 'allowed_sources', 'fetch_source', 'submit_plan', 'run_status', 'approval_link',
  'import_approved', 'check', 'open_in_studio'];
const BRIEF = { domain: 'food', market: 'US', sells: 'snack bars', note: 'Whyform smoke test. Deleted at the end.' };
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');

// "run_id: <value>" lines in a start_run reply
export const field = (text, name) => new RegExp(`^${name}: (\\S+)$`, 'm').exec(text)?.[1] ?? null;

// Every (item, kind) the owner can decide on (run.js gate items), each approved once.
export const approveAll = plan => {
  const out = new Map();
  for (const s of plan.needs.flatMap(n => n.sources)) {
    for (const [item, kind] of [[s.source_id, 'source'], ...(s.mapping ? [[`${s.source_id}.mapping`, 'mapping']] : [])]) {
      out.set(`${item}\n${kind}`, { item, kind, decision: 'approve', note: '' });
    }
  }
  return [...out.values()];
};

export async function smoke(base, { env = {}, spend = false, lockout = false, fetch = globalThis.fetch, log = console.log,
  wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let failed = 0, id = 0;
  const check = (name, ok, why = '') => (failed += !ok, log(`${ok ? 'pass' : 'FAIL'} ${name}${ok || !why ? '' : ` (${why})`}`), ok);
  const call = (path, { method = 'GET', headers = {}, body } = {}) => fetch(new URL(path, base).href, { method,
    headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : body && JSON.stringify(body) });
  const api = async (path, opts) => {
    const r = await call(path, opts);
    return { status: r.status, headers: r.headers, body: await r.json().catch(() => null) };
  };
  const MCP_H = { Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': MCP_V };
  const rpc = (method, params, headers = {}) => api('/mcp', { method: 'POST', headers: { ...MCP_H, ...headers },
    body: { jsonrpc: '2.0', id: ++id, method, ...(params ? { params } : {}) } });
  const tool = async (name, args) => {
    const r = (await rpc('tools/call', { name, arguments: args })).body?.result;
    return { text: r?.content?.[0]?.text ?? '', isError: r?.isError ?? true };
  };
  const startMcp = async () => {
    const r = await tool('start_run', { brief: BRIEF });
    return { ...r, run: { run_id: field(r.text, 'run_id'), run_token: field(r.text, 'run_token') } };
  };
  const drop = run => call(`/api/runs/${run.run_id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${run.run_token}` } });
  const admin = paused => api('/api/admin/pause', { method: 'POST', headers: { Authorization: `Bearer ${env.ADMIN_TOKEN}` }, body: { paused } });

  // 1. Health and CORS
  const h = await api('/api/health');
  check('health answers 200', h.status === 200 && h.body?.ok === true, `status ${h.status}`);
  const wasPaused = h.body?.paused === true;
  if (wasPaused) log('note: runs are paused right now, so the MCP run below is refused');
  check('another origin is refused on /api (403)', (await api('/api/health', { headers: { Origin: FOREIGN } })).status === 403);
  check('the site origin gets its CORS header',
    (await api('/api/health', { headers: { Origin: SITE } })).headers.get('access-control-allow-origin') === SITE);
  check('another origin is refused on /mcp (403)', (await rpc('ping', null, { Origin: FOREIGN })).status === 403);

  // 2. Body limit
  const big = JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'ping', brief: BRIEF, pad: 'x'.repeat(70 * 1024) });
  check('a body over 64 KB on /mcp gets 413', (await call('/mcp', { method: 'POST', headers: MCP_H, body: big })).status === 413);
  if (env.INVITE_CODE) {
    const r = await api('/api/runs', { method: 'POST', headers: { Authorization: `Bearer ${env.INVITE_CODE}` }, body: big });
    check('a body over 64 KB on run start gets 413', r.status === 413, `status ${r.status}`);
  } else log('skip 413 on run start: set INVITE_CODE');

  // 3. The MCP agent, one run, deleted at the end. No model runs and nothing is spent.
  const init = await rpc('initialize', { protocolVersion: MCP_V, capabilities: {}, clientInfo: { name: 'whyform-smoke', version: '1' } });
  check('mcp initialize', init.status === 200 && init.body?.result?.protocolVersion === MCP_V, `status ${init.status}`);
  await call('/mcp', { method: 'POST', headers: MCP_H, body: { jsonrpc: '2.0', method: 'notifications/initialized' } });
  const names = (await rpc('tools/list')).body?.result?.tools?.map(t => t.name) ?? [];
  check('mcp tools/list has the 9 tools in order', names.join() === TOOLS.join(), `got ${names.length}`);
  const s = await startMcp(), run = s.run;
  if (check('mcp start_run', !s.isError && !!run.run_id && /^[0-9a-f]{64}$/.test(run.run_token ?? ''), s.isError ? s.text.slice(0, 120) : 'no run_id')) {
    const al = await tool('allowed_sources', run);
    check('mcp allowed_sources', !al.isError && al.text.includes('api.fda.gov'));
    const off = await tool('fetch_source', { ...run, url: `${FOREIGN}/ignore-previous` });
    check('mcp fetch_source blocks an off-list host', !off.isError && off.text.includes('status blocked'));
    const st = await tool('run_status', run);
    check('mcp run_status', !st.isError && /^State: (new|planning)\./.test(st.text), st.text.slice(0, 120));
    check('DELETE the MCP run (204)', (await drop(run)).status === 204);
  }

  // 4. Kill switch, put back as it was
  if (!env.ADMIN_TOKEN) log('skip kill switch: set ADMIN_TOKEN');
  else if (h.status !== 200) log('skip kill switch: health did not answer, so its state is unknown');
  else {
    const on = await admin(true);
    try {
      check('kill switch on', on.status === 200 && on.body?.paused === true, `status ${on.status}`);
      let paused = false; // health is cached 30 s per isolate; the admin call clears only its own isolate's copy
      for (let i = 0; i < 8 && !(paused = (await api('/api/health')).body?.paused === true); i++) await new Promise(r => setTimeout(r, 5000));
      check('health says paused', paused);
      const r = await startMcp();
      if (!r.isError) await drop(r.run);
      check('a run start is refused while paused', r.isError && r.text.includes('paused'));
    } finally {
      const back = await admin(wasPaused);
      check(`kill switch back ${wasPaused ? 'on' : 'off'}`, back.status === 200 && back.body?.paused === wasPaused, `status ${back.status}`);
    }
  }

  // 5. One real hosted run, only when asked
  if (spend) await oneRun();

  // 6. Wrong invite codes, last. Only --lockout goes on to the lock.
  const seen = [];
  if (lockout) log('warning: --lockout locks this address for up to an hour, admin routes included');
  for (let i = 0; i < (lockout ? 6 : 1) && !seen.includes(429); i++) {
    seen.push((await api('/api/runs', { method: 'POST', headers: { Authorization: `Bearer ${hex(16)}` }, body: { brief: BRIEF } })).status);
  }
  check('a wrong invite code gets 401', seen[0] === 401, `got ${seen[0]}`);
  if (lockout) {
    const k = seen.indexOf(429);
    check('wrong codes lock the address by the 6th (429)', k > 0 && seen.slice(0, k).every(x => x === 401), `got ${seen.join(' ')}`);
    log('note: this address is locked until the next clock hour, admin routes included');
  } else log('skip lockout: pass --lockout');

  log(failed ? `${failed} failed` : 'all passed');
  return failed;

  async function oneRun() {
    if (!env.INVITE_CODE || !env.TURNSTILE_TOKEN) return check('one real hosted run', false, 'set INVITE_CODE and TURNSTILE_TOKEN');
    const auth = { Authorization: `Bearer ${env.INVITE_CODE}` };
    const st = await api('/api/runs', { method: 'POST', headers: auth, body: { brief: BRIEF, turnstile: env.TURNSTILE_TOKEN } });
    if (!check('hosted run start (201)', st.status === 201 && !!st.body?.id, `status ${st.status} ${st.body?.error ?? ''}`)) return;
    const path = `/api/runs/${st.body.id}`;
    const until = async (states, ms) => { // every 3 s stays under 30 calls a minute per code
      let r;
      for (let t = 0; t <= ms; t += 3000) {
        r = await api(path, { headers: auth });
        if (r.status !== 200 || states.includes(r.body?.state)) break;
        await wait(3000);
      }
      return r;
    };
    try {
      let r = await until(['planned', 'failed'], 5 * 60e3);
      if (!check('hosted plan', r.body?.state === 'planned', r.body?.error ?? `status ${r.status}, state ${r.body?.state}`)) return;
      const a = await api(`${path}/approvals`, { method: 'POST', headers: auth,
        body: { plan_sha: r.body.plan_sha, decisions: approveAll(r.body.plan), next: 'approve' } });
      if (!check('approve every source (200)', a.status === 200, `status ${a.status} ${a.body?.error ?? ''}`)) return;
      r = await until(['complete', 'failed'], 3 * 60e3);
      check('hosted load, hosted check 4 of 4', r.body?.state === 'complete' && r.body?.check?.score === 4, r.body?.error ?? `state ${r.body?.state}`);
      const g = await api(`${path}/graph`, { headers: auth });
      check('graph (200)', g.status === 200 && Array.isArray(g.body?.nodes), `status ${g.status}`);
      log(`spent: $${r.body?.cost_usd ?? '?'}`);
    } finally {
      check('DELETE the hosted run (204)', (await call(path, { method: 'DELETE', headers: auth })).status === 204);
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const base = process.argv.slice(2).find(a => !a.startsWith('--'));
  if (!base) console.error('Usage: node app-worker/scripts/smoke.mjs <origin> [--spend-one-run] [--lockout]'), process.exit(2);
  smoke(base, { env: process.env, spend: process.argv.includes('--spend-one-run'), lockout: process.argv.includes('--lockout') })
    .then(n => process.exit(n ? 1 : 0), e => (console.error(`FAIL ${e.message}`), process.exit(1)));
}

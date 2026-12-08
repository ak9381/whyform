// Hosted Whyform MCP: a thin front Worker speaks MCP over streamable HTTP (2025-06-18, JSON replies) and sends each
// session to its own SQLite-backed Durable Object, which loads the food slice of the committed graph once and keeps it
// in memory. A single Gate object caps new sessions and graph loads per day (the only storage write: one small row).
// No model is called. Request bodies are never logged.
import { DurableObject } from 'cloudflare:workers';
import wasm from '../../docs/vendor/relate/relate_bg.wasm';
import graph from '../../docs/data/graph.json';
import { Whyform } from '../../docs/js/engine.js';
import { PROTOCOLS, Tools, handle, limiter, rpcError, slice } from './mcp.js';

const MAX_BODY = 64 * 1024, PER_MINUTE = 30;
// Free plan: 100k object requests and 13,000 GB-s a day. A loaded session lives about 2 minutes after its last call.
export const CAPS = { perIpHour: 20, sessionsDay: 2000, loadsDay: 500 };
const CORS = {
  'Access-Control-Allow-Origin': '*', // public, read-only, no cookies or auth: any page may call it
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id',
};
const SID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { ...CORS, ...headers } });
const fail = (status, code, message, id = null, headers = {}) => json(rpcError(id, code, message), status, headers);
const busy = (g, id) => fail(g.status, g.status === 404 ? -32001 : -32000, g.message, id, g.retry ? { 'Retry-After': String(g.retry) } : {});

// The one place that counts new sessions and graph loads. State is one row: today's counts, the hour count per IP, and the
// session ids issued today and yesterday (so a session can load its graph only if this endpoint issued it).
export class Gate extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => { this.s = (await ctx.storage.get('state')) ?? null; });
  }

  async fetch(req) {
    const { op, ip, sid } = await req.json(), now = Date.now();
    const day = new Date(now).toISOString().slice(0, 10), hour = Math.floor(now / 3600000);
    const toMidnight = 86400 - Math.floor(now / 1000) % 86400;
    if (this.s?.day !== day) this.s = { day, sessions: 0, loads: 0, ips: {}, today: [], yesterday: this.s?.day ? this.s.today : [] };
    const s = this.s, no = (status, message, retry) => Response.json({ status, message, retry });
    if (op === 'init') {
      if (s.sessions >= CAPS.sessionsDay) return no(429, `The daily limit of ${CAPS.sessionsDay} new sessions is reached. Try again after midnight UTC.`, toMidnight);
      const h = s.ips[ip]?.h === hour ? s.ips[ip] : { h: hour, n: 0 };
      if (h.n >= CAPS.perIpHour) return no(429, `At most ${CAPS.perIpHour} new sessions an hour from one address. Try again later.`, (hour + 1) * 3600 - Math.floor(now / 1000));
      h.n++, s.ips[ip] = h, s.sessions++, s.today.push(sid);
    } else {
      if (!s.today.includes(sid) && !s.yesterday.includes(sid)) return no(404, 'Session not found: send initialize again');
      if (s.loads >= CAPS.loadsDay) return no(429, `The daily limit of ${CAPS.loadsDay} graph loads is reached. Try again after midnight UTC.`, toMidnight);
      s.loads++;
    }
    await this.ctx.storage.put('state', s);
    return Response.json({ status: 200 });
  }
}
const gate = (env, body) => env.GATE.get(env.GATE.idFromName('gate')).fetch('https://gate/', { method: 'POST', body: JSON.stringify(body) }).then(r => r.json());

// The body, read as a stream and dropped past `max` bytes whatever Content-Length says. null when too big.
async function readBody(req, max = MAX_BODY) {
  if (!req.body) return '';
  const reader = req.body.getReader(), parts = [];
  let size = 0;
  for (let r; !(r = await reader.read()).done;) {
    size += r.value.byteLength;
    if (size > max) return reader.cancel(), null;
    parts.push(r.value);
  }
  const all = new Uint8Array(size);
  parts.reduce((at, p) => (all.set(p, at), at + p.byteLength), 0);
  return new TextDecoder().decode(all);
}

// shortcut: per-isolate count, so one IP spread over many isolates gets more; move to a Durable Object if abused
const perIp = limiter();

export class Session extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.limit = limiter();
  }

  async fetch(req) {
    if (req.method === 'DELETE') return this.tools = this.loading = null, new Response(null, { status: 204 });
    const msg = await req.json(), sid = req.headers.get('mcp-session-id');
    if (!this.limit('s')) return fail(429, -32000, `Too many calls: at most ${PER_MINUTE} a minute per session`, msg.id, { 'Retry-After': '60' });
    const cold = !this.tools;
    if (!this.loading) { // first tool call of this object: the gate checks the session was issued here and counts the load
      const g = await gate(this.env, { op: 'load', sid });
      if (g.status !== 200) return busy(g, msg.id);
      this.loading = Whyform.load({ wasmBytes: wasm, graphJson: slice(graph) }).then(wf => new Tools(wf));
    }
    this.tools = await this.loading;
    const out = handle(msg, () => this.tools);
    // one line per call, no arguments. CPU per call: cpuTime in wrangler tail (timers stand still during CPU work)
    console.log(JSON.stringify({ m: msg.method, tool: msg.params?.name, load: cold, err: out.error?.code ?? out.result?.isError }));
    return json(out);
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (url.pathname !== '/mcp') {
      return new Response('Whyform MCP endpoint: POST JSON-RPC to /mcp (streamable HTTP, MCP 2025-06-18).\n', { status: url.pathname === '/' ? 200 : 404, headers: CORS });
    }
    if (req.method === 'GET') return new Response(null, { status: 405, headers: { ...CORS, Allow: 'POST, DELETE' } }); // no server-sent stream
    if (!['POST', 'DELETE'].includes(req.method)) return new Response(null, { status: 405, headers: { ...CORS, Allow: 'POST, DELETE' } });
    if (req.headers.get('origin') === 'null') return fail(403, -32000, 'Forbidden: Origin null'); // sandboxed or file pages
    const ip = req.headers.get('cf-connecting-ip') || 'local';
    if (!perIp(ip)) return fail(429, -32000, `Too many calls: at most ${PER_MINUTE} a minute`, null, { 'Retry-After': '60' });
    const sid = req.headers.get('mcp-session-id'), version = req.headers.get('mcp-protocol-version');
    const stub = id => env.SESSION.get(env.SESSION.idFromName(id));
    if (req.method === 'DELETE') return sid && SID.test(sid) ? stub(sid).fetch(req.url, { method: 'DELETE' }).then(r => new Response(null, { status: r.status, headers: CORS })) : fail(400, -32000, 'Bad Request: no session');
    if (version && !PROTOCOLS.includes(version)) return fail(400, -32000, `Unsupported MCP-Protocol-Version ${version.slice(0, 40)}; supported: ${PROTOCOLS.join(', ')}`);
    if (Number(req.headers.get('content-length')) > MAX_BODY) return fail(413, -32600, `Request over ${MAX_BODY / 1024} KB`);
    const body = await readBody(req);
    if (body === null) return fail(413, -32600, `Request over ${MAX_BODY / 1024} KB`);
    let msg;
    try { msg = JSON.parse(body); } catch { return fail(400, -32700, 'Parse error'); }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return fail(400, -32600, 'Invalid Request: one JSON-RPC 2.0 request or notification per POST');
    }
    if (!('id' in msg)) return new Response(null, { status: 202, headers: CORS }); // notifications/initialized and friends
    if (msg.method === 'initialize') {
      const id = crypto.randomUUID(), g = await gate(env, { op: 'init', ip, sid: id });
      if (g.status !== 200) return busy(g, msg.id);
      return json(handle(msg, null), 200, { 'Mcp-Session-Id': id }); // no object is woken until the first tool call
    }
    if (!(sid && SID.test(sid))) return fail(400, -32000, 'Bad Request: no Mcp-Session-Id; send initialize first', msg.id);
    if (msg.method !== 'tools/call') return json(handle(msg, null)); // ping, tools/list and errors need no graph
    const res = await stub(sid).fetch('https://session/', { method: 'POST', body, headers: { 'Mcp-Session-Id': sid } });
    return new Response(res.body, { status: res.status, headers: { ...CORS, 'Content-Type': 'application/json', ...(res.headers.get('retry-after') ? { 'Retry-After': res.headers.get('retry-after') } : {}) } });
  },
};

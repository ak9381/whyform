// Hosted Whyform MCP: a thin front Worker speaks MCP over streamable HTTP (2025-06-18, JSON replies) and sends each
// session to its own SQLite-backed Durable Object, which loads the food slice of the committed graph once and keeps it
// in memory. Nothing is written to storage. No model is called. Request bodies are never logged.
import { DurableObject } from 'cloudflare:workers';
import wasm from '../../docs/vendor/relate/relate_bg.wasm';
import graph from '../../docs/data/graph.json';
import { Whyform } from '../../docs/js/engine.js';
import { Tools, handle, limiter, rpcError, slice } from './mcp.js';

const MAX_BODY = 64 * 1024, PER_MINUTE = 30;
const CORS = {
  'Access-Control-Allow-Origin': '*', // public, read-only, no cookies or auth: any page may call it
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id',
};
const SID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { ...CORS, ...headers } });
const fail = (status, code, message, id = null) => json(rpcError(id, code, message), status);

// shortcut: per-isolate count, so one IP spread over many isolates gets more; move to a Durable Object if abused
const perIp = limiter();

export class Session extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.live = false; // set by initialize; an evicted object forgets it and the client starts a new session
    this.limit = limiter();
  }

  async fetch(req) {
    if (req.method === 'DELETE') return this.live = false, this.tools = this.loading = null, new Response(null, { status: 204 });
    const msg = await req.json();
    if (msg.method === 'initialize') this.live = true;
    if (!this.live) return fail(404, -32001, 'Session not found: send initialize again', msg.id);
    if (!this.limit('s')) return fail(429, -32000, `Too many calls: at most ${PER_MINUTE} a minute per session`, msg.id);
    const t0 = Date.now(), cold = !this.tools;
    if (msg.method === 'tools/call') this.tools = await (this.loading ??= Whyform.load({ wasmBytes: wasm, graphJson: slice(graph) }).then(wf => new Tools(wf)));
    const out = handle(msg, () => this.tools);
    // one line per call, no arguments. `ms` reads 0 when deployed (timers stand still during CPU work): use cpuTime from wrangler tail
    console.log(JSON.stringify({ m: msg.method, tool: msg.params?.name, load: cold && !!this.tools, ms: Date.now() - t0, err: out.error?.code ?? out.result?.isError }));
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
    if (!perIp(req.headers.get('cf-connecting-ip') || 'local')) return fail(429, -32000, `Too many calls: at most ${PER_MINUTE} a minute`);
    const sid = req.headers.get('mcp-session-id');
    const stub = id => env.SESSION.get(env.SESSION.idFromName(id));
    if (req.method === 'DELETE') return sid && SID.test(sid) ? stub(sid).fetch(req.url, { method: 'DELETE' }).then(r => new Response(null, { status: r.status, headers: CORS })) : fail(400, -32000, 'Bad Request: no session');
    if (Number(req.headers.get('content-length')) > MAX_BODY) return fail(413, -32600, `Request over ${MAX_BODY / 1024} KB`);
    const body = await req.text();
    if (new TextEncoder().encode(body).length > MAX_BODY) return fail(413, -32600, `Request over ${MAX_BODY / 1024} KB`);
    let msg;
    try { msg = JSON.parse(body); } catch { return fail(400, -32700, 'Parse error'); }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return fail(400, -32600, 'Invalid Request: one JSON-RPC 2.0 request or notification per POST');
    }
    if (!('id' in msg)) return new Response(null, { status: 202, headers: CORS }); // notifications/initialized and friends
    const init = msg.method === 'initialize';
    if (!init && !(sid && SID.test(sid))) return fail(400, -32000, 'Bad Request: no Mcp-Session-Id; send initialize first', msg.id);
    const id = init ? crypto.randomUUID() : sid;
    const res = await stub(id).fetch('https://session/', { method: 'POST', body });
    return new Response(res.body, { status: res.status, headers: { ...CORS, 'Content-Type': 'application/json', ...(init && res.ok ? { 'Mcp-Session-Id': id } : {}) } });
  },
};

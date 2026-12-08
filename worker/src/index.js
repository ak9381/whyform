// Hosted Whyform MCP: a thin front Worker speaks MCP over streamable HTTP (2025-06-18, JSON replies) and sends each
// session to its own SQLite-backed Durable Object, which loads the food slice of the committed graph once and keeps it
// in memory. A single Gate object caps new sessions and graph loads per day (the only storage write: one small row).
// No model is called. Request bodies are never logged.
import { DurableObject } from 'cloudflare:workers';
import wasm from '../../docs/vendor/relate/relate_bg.wasm';
import graph from '../../docs/data/graph.json';
import { Whyform } from '../../docs/js/engine.js';
import { Tools, slice } from './mcp.js';
import { GateCore, SessionCore, front } from './http.js';

export class Gate extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => { this.core = new GateCore(await ctx.storage.get('state'), s => ctx.storage.put('state', s)); });
  }

  fetch(req) { return this.core.fetch(req); }
}

export class Session extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.core = new SessionCore(env, () => Whyform.load({ wasmBytes: wasm, graphJson: slice(graph) }).then(wf => new Tools(wf)));
  }

  fetch(req) { return this.core.fetch(req); }
}

export default front;

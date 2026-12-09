// whyform-app: the hosted beta API. The logic lives in app.js (tested in Node); this file only binds it to
// SQLite-backed Durable Objects. Secrets (set by the owner with wrangler): ANTHROPIC_API_KEY, TURNSTILE_SECRET, ADMIN_TOKEN.
import { DurableObject } from 'cloudflare:workers';
import { AccountsCore } from './app.js';
import { worker } from './mcp.js';
import { RunCore } from './run.js';
// The hosted import's inputs, bundled: relate-wasm (as the MCP Worker bundles it) and the slices as text, so their
// sha256 is of the committed bytes (wrangler.toml rules).
import wasm from '../../docs/vendor/relate/relate_bg.wasm';
import manifest from '../slices/manifest.json';
import base from '../slices/base.json';
import off from '../slices/off.json';
import products from '../slices/products.json';
import fda from '../slices/fda.json';

const SLICES = { manifest: JSON.parse(manifest), texts: { base, off, products, fda }, wasm };

export class Accounts extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.core = new AccountsCore(ctx.storage);
  }

  status() { return this.core.status(); }
  auth(hash, ip, runId) { return this.core.auth(hash, ip, runId); }
  start(hash, ip, runId) { return this.core.start(hash, ip, runId); }
  reserve(runId, usdWorstCase) { return this.core.reserve(runId, usdWorstCase); }
  settle(runId, usdActual) { return this.core.settle(runId, usdActual); }
  finish(runId) { return this.core.finish(runId); }
  cancel(runId, ip) { return this.core.cancel(runId, ip); }
  locked(ip) { return this.core.locked(ip); }
  addInvite(hash) { return this.core.addInvite(hash); }
  setPaused(paused) { return this.core.setPaused(paused); }
  limit(key, max) { return this.core.limit(key, max); }
  mcpGate(ip, tool, seen) { return this.core.mcpGate(ip, tool, seen); }
  mcpCall(runId) { return this.core.mcpCall(runId); }
  mcpStart(ip, runId) { return this.core.mcpStart(ip, runId); }
  seen(hash, ip) { return this.core.seen(hash, ip); }
}

// One object per run: receipts in its SQLite storage, the hosted plan pass on an alarm (run.js).
export class Run extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.core = new RunCore(ctx.storage, { env, accounts: env.ACCOUNTS.get(env.ACCOUNTS.idFromName('accounts')), slices: SLICES });
  }

  init(id, brief, planner) { return this.core.init(id, brief, planner); }
  access(key) { return this.core.access(key); }
  get() { return this.core.get(); }
  approve(body) { return this.core.approve(body); }
  recordFetch(token, url) { return this.core.recordFetch(token, url); }
  submitPlan(token, plan) { return this.core.submitPlan(token, plan); }
  newSecret(token) { return this.core.newSecret(token); }
  importApproved(token) { return this.core.importApproved(token); }
  check(token) { return this.core.check(token); }
  graph() { return this.core.graph(); }
  wipe() { return this.core.wipe(); }
  alarm() { return this.core.alarm(); }
}

export default worker; // POST /mcp (mcp.js), everything else app.js

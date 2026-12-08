// whyform-app: the hosted beta API. The logic lives in app.js (tested in Node); this file only binds it to
// SQLite-backed Durable Objects. Secrets (set by the owner with wrangler): ANTHROPIC_API_KEY, TURNSTILE_SECRET, ADMIN_TOKEN.
import { DurableObject } from 'cloudflare:workers';
import { AccountsCore, app } from './app.js';
import { RunCore } from './run.js';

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
}

// One object per run: receipts in its SQLite storage, the hosted plan pass on an alarm (run.js).
export class Run extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.core = new RunCore(ctx.storage, { env, accounts: env.ACCOUNTS.get(env.ACCOUNTS.idFromName('accounts')) });
  }

  init(id, brief, planner) { return this.core.init(id, brief, planner); }
  access(key) { return this.core.access(key); }
  get() { return this.core.get(); }
  approve(body) { return this.core.approve(body); }
  recordFetch(token, url) { return this.core.recordFetch(token, url); }
  submitPlan(token, plan) { return this.core.submitPlan(token, plan); }
  wipe() { return this.core.wipe(); }
  alarm() { return this.core.alarm(); }
}

export default app;

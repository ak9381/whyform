// whyform-app: the hosted beta API. The logic lives in app.js (tested in Node); this file only binds it to
// SQLite-backed Durable Objects. Secrets (set by the owner with wrangler): ANTHROPIC_API_KEY, TURNSTILE_SECRET, ADMIN_TOKEN.
import { DurableObject } from 'cloudflare:workers';
import { AccountsCore, RunCore, app } from './app.js';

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

// One object per run. Task 56 adds the alarm-driven steps.
export class Run extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.core = new RunCore(ctx.storage);
  }

  init(id, brief) { return this.core.init(id, brief); }
  get() { return this.core.get(); }
  approve(body) { return this.core.approve(body); }
  wipe() { return this.core.wipe(); }
}

export default app;

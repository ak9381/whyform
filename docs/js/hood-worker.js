// The console's second copy: its own relate-wasm instance in a Web Worker, loaded from the same graph file. Typed queries
// run here so the page stays live, and hood.js can end a query that runs too long by ending the worker.
import { Whyform } from './engine.js';

// One message in, at most one out. {w}: a write the page's engine really ran, replayed so this copy stays in step.
// {q}: a guarded read; the worker says {start: id} as it begins, then answers {id, rows, ms} or {id, error} with Relate's own message.
export function answer(wf, msg) {
  if (msg.w) {
    try { wf.query(msg.w, msg.params); } catch (e) { return { drift: e.message }; }
    return null;
  }
  const t0 = performance.now();
  try {
    const rows = wf.query(msg.q, msg.params);
    return { id: msg.id, rows, ms: performance.now() - t0 };
  } catch (e) { return { id: msg.id, error: e.message }; }
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  const early = [];
  self.onmessage = ev => early.push(ev.data); // kept in order until the graph is in
  try {
    const wf = await Whyform.load();
    const take = msg => {
      if (msg.q) self.postMessage({ start: msg.id }); // the page's 2 s clock starts here, not while writes are still replaying
      const out = answer(wf, msg);
      if (out) self.postMessage(out);
    };
    self.postMessage({ ready: true });
    self.onmessage = ev => take(ev.data);
    early.forEach(take);
  } catch (e) { self.postMessage({ failed: e.message }); }
}

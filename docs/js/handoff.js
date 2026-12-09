// app.html to studio.html: a hosted run's graph (about 2.3 MB of JSON) through IndexedDB, one key, deleted when the
// studio reads it. Web Storage is too small for it in some browsers. Same origin only; nothing is uploaded.
const DB = 'whyform', STORE = 'handoff', KEY = 'hostedGraph';

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result), r.onerror = () => rej(r.error);
  });
}

function tx(mode, work) {
  return open().then(db => new Promise((res, rej) => {
    const t = db.transaction(STORE, mode), out = work(t.objectStore(STORE));
    t.oncomplete = () => (db.close(), res(out.result)), t.onerror = t.onabort = () => (db.close(), rej(t.error));
  }));
}

export const putGraph = text => tx('readwrite', s => s.put(text, KEY));

// The graph text, or null; the key is gone afterwards either way.
export async function takeGraph() {
  try {
    let got;
    await tx('readwrite', s => { got = s.get(KEY); s.delete(KEY); return got; });
    return typeof got.result === 'string' ? got.result : null;
  } catch { return null; }
}

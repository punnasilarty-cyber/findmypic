// Several face readers at once, each a face-worker.js on its own CPU core, for adding many photos.
// Measured 2026-12-11, 12 photos on a 12-core PC: 1 reader 9.1 s, 2: 5.2 s, 4: 2.7 s, 6: 2.5 s
// (the page alone: 7.8 s, with the graphics card 6.6 s). The card did not help inside a worker, so these use the CPU.
const SIZE = Math.min(4, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
// photos to fetch and read ahead of the one being saved: enough to keep every reader busy
export const READ_AHEAD = SIZE + 2;
let pool;

function start() {
  return (pool ??= (async () => {
    if (!self.OffscreenCanvas || !self.Worker) return null;
    const idle = [];
    // one at a time: the first puts the models in the browser cache for the rest
    for (let i = 0; i < SIZE; i++) {
      const worker = new Worker(new URL('./face-worker.js?v=cc5ef0ef', import.meta.url), { type: 'module' });
      const ok = await new Promise((done) => {
        worker.onmessage = ({ data }) => done(!data.error);
        worker.onerror = () => done(false);
      });
      if (!ok) {
        worker.terminate();
        break;
      }
      idle.push(worker);
    }
    return idle.length ? { idle, waiting: [], size: idle.length } : null;
  })());
}

// how many photos are read at once; 0 = no workers here, the page reads them itself
export const readers = async () => (await start())?.size ?? 0;

// faces in a canvas, as readFaces(canvas, true) gives them; `here` reads on the page when workers cannot
// shortcut: a worker the browser kills (out of memory) never answers and its photo waits forever; add a timeout if that is ever seen
export async function readFacesFast(canvas, here) {
  const p = await start();
  if (!p) return here(canvas);
  const worker = p.idle.pop() ?? (await new Promise((ok) => p.waiting.push(ok)));
  try {
    const photo = await createImageBitmap(canvas);
    return await new Promise((ok, no) => {
      worker.onmessage = ({ data }) => (data.error ? no(new Error(data.error)) : ok(data.faces));
      worker.onerror = (e) => no(new Error(e.message || 'face reader stopped'));
      worker.postMessage({ photo }, [photo]);
    });
  } finally {
    const next = p.waiting.shift();
    if (next) next(worker);
    else if (pool === p) p.idle.push(worker);
    else worker.terminate();
  }
}

// frees their memory once an import is over; the next import starts them again
export async function stopReaders() {
  const p = await pool;
  pool = undefined;
  for (const worker of p?.idle.splice(0) ?? []) worker.terminate();
}

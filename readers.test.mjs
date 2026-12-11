import { test } from 'node:test';
import assert from 'node:assert/strict';

// a stand-in for face-worker.js: a photo marked `stuck` is never answered
let made = 0;
globalThis.self = globalThis;
globalThis.OffscreenCanvas = class {};
globalThis.createImageBitmap = async (canvas) => canvas;
globalThis.Worker = class {
  constructor() {
    made++;
    setTimeout(() => this.onmessage({ data: { ready: true } }));
  }
  postMessage({ photo }) {
    if (!photo.stuck) setTimeout(() => this.onmessage({ data: { faces: [photo.name] } }), 5);
  }
  terminate() {}
};
const { readFacesFast, readers, stopReaders } = await import('./readers.js');

test('a photo that is never answered fails, and the others still get read', async () => {
  const size = await readers();
  const photos = Array.from({ length: size * 3 }, (_, i) => ({ name: i, stuck: i < size }));
  const results = await Promise.allSettled(photos.map((p) => readFacesFast(p, null, 50)));
  assert.equal(results.filter((r) => r.status === 'rejected').length, size);
  assert.match(results[0].reason.message, /อ่านใบหน้า/);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, size * 2);
  assert.equal(made, size * 2); // each stuck reader was replaced
  await stopReaders();
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placer, boxInFrame, zoomAt } from './hud.js';

test('points follow object-fit and the mirrored camera', () => {
  // 200x100 shown in a 100x100 box: cover crops 50px off each side, contain adds 25px above and below
  assert.deepEqual(placer(200, 100, 100, 100)([0.5, 0.5]), [50, 50]);
  assert.deepEqual(placer(200, 100, 100, 100)([0.25, 0]), [0, 0]);
  assert.deepEqual(placer(200, 100, 100, 100, { mirror: true })([0.25, 0]), [100, 0]);
  assert.deepEqual(placer(200, 100, 100, 100, { fit: 'contain' })([0, 0]), [0, 25]);
});

test('a face box follows the 4:3 crop of a result card', () => {
  const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${a} != ${b}`));
  near(boxInFrame([0.2, 0.3, 0.1, 0.2], 400, 300), [0.2, 0.3, 0.1, 0.2]); // already 4:3
  // 3:2 photo: a ninth wider than the card, so a sixteenth goes off each side
  near(boxInFrame([0.8, 0.3, 0.1, 0.2], 600, 400), [0.8375, 0.3, 0.1125, 0.2]);
  // 3:4 portrait: the card shows only the middle, taller parts shift more
  near(boxInFrame([0.5, 0.5, 0.1, 0.1], 300, 400), [0.5, 0.5, 0.1, 0.1 * 16 / 9]);
});

test('zoom keeps the pointed spot still, stays in range and never pans past the picture', () => {
  const size = { w: 100, h: 100, vw: 100, vh: 100 };
  const rest = { s: 1, x: 0, y: 0 };
  assert.deepEqual(zoomAt(rest, 2, 25, 0, size), { s: 2, x: -25, y: 0 });
  assert.equal(zoomAt(rest, 99, 0, 0, size).s, 4);
  assert.deepEqual(zoomAt({ s: 2, x: 50, y: -50 }, 0.1, 10, 10, size), rest);
  assert.deepEqual(zoomAt({ s: 2, x: 0, y: 0 }, 1, 0, 0, size), { s: 2, x: 0, y: 0 });
  assert.equal(zoomAt({ s: 2, x: 999, y: 0 }, 1, 0, 0, size).x, 50);
});

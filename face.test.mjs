import { test } from 'node:test';
import assert from 'node:assert/strict';
import { similarity, unit, nms, decode, agrees, TEMPLATE } from './face.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('alignment lays a turned, scaled, moved face back onto the template', () => {
  const [t, s, mx, my] = [0.4, 2.7, 300, -50];
  const photo = TEMPLATE.map(([x, y]) => [s * (Math.cos(t) * x - Math.sin(t) * y) + mx, s * (Math.sin(t) * x + Math.cos(t) * y) + my]);
  const [a, b, tx, ty] = similarity(photo, TEMPLATE);
  photo.forEach(([x, y], i) => {
    close(a * x - b * y + tx, TEMPLATE[i][0]);
    close(b * x + a * y + ty, TEMPLATE[i][1]);
  });
});

test('unit length, and overlapping boxes keep the surest', () => {
  close(Math.hypot(...unit([3, 4])), 1);
  const kept = nms([{ score: 0.6, box: [0, 0, 10, 10] }, { score: 0.9, box: [1, 1, 10, 10] }, { score: 0.7, box: [50, 50, 10, 10] }]);
  assert.deepEqual(kept.map((f) => f.score), [0.9, 0.7]);
});

test('SCRFD outputs are read by shape, in photo pixels', () => {
  // stride 32: a 20 x 20 grid, 2 anchors per cell; one face at cell (row 3, col 5), anchor 1
  const rows = 800;
  const score = new Float32Array(rows);
  const box = new Float32Array(rows * 4);
  const kps = new Float32Array(rows * 10);
  const i = (3 * 20 + 5) * 2 + 1;
  score[i] = 0.9;
  box.set([1, 1, 2, 3], i * 4);
  kps.set([0.5, 0.5, 1, 1, 0, 0, 0, 0, 0, 0], i * 10);
  // scrambled order and a stray tensor must not matter
  const out = decode([{ dims: [rows, 10], data: kps }, { dims: [7, 1], data: new Float32Array(7) }, { dims: [1, rows, 4], data: box }, { dims: [rows, 1], data: score }], 0.5, 10, 20);
  assert.equal(out.length, 1);
  // cell corner (160, 96) in the 640 input; scale 0.5 doubles it, then the region offset is added
  assert.deepEqual(out[0].box, [(160 - 32) * 2 + 10, (96 - 32) * 2 + 20, 96 * 2, 128 * 2]);
  assert.deepEqual(out[0].points[0], [(160 + 16) * 2 + 10, (96 + 16) * 2 + 20]);
});

test('the graphics card is trusted only when it gives the same numbers', () => {
  assert.equal(agrees([1, 2, 3], [1.001, 2, 2.999]), true);
  assert.equal(agrees([1, 2, 3], [3, 2, 1]), false);
  assert.equal(agrees([1, 2, 3], [NaN, 2, 3]), false);
  assert.equal(agrees([1, 2, 3], [0, 0, 0]), false);
  assert.equal(agrees([1, 2], [1, 2, 3]), false);
});

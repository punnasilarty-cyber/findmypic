import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pose, progress, pace, SLOW, LENGTH, DISTANCE } from './story.js';

test('every card stays a real number in front of the camera through the whole story', () => {
  for (const aspect of [0.5, 1.7]) {
    const n = aspect < 1 ? 35 : 48;
    for (let p = 0; p <= 1; p += 0.05) {
      for (let i = 0; i < n; i++) {
        const k = pose(i, n, p, 12.3, aspect);
        assert.ok([...k.c, ...k.X, ...k.Y, k.alpha, k.bend].every(Number.isFinite));
        assert.ok(k.c[2] < DISTANCE - 1, `card ${i} at ${p} is on the camera`);
        assert.ok(k.alpha >= 0 && k.alpha <= 1);
      }
    }
  }
});

test('the end is the wall for every card, however late it set off', () => {
  for (let i = 0; i < 40; i++) assert.deepEqual(pose(i, 40, 0.97, 3), pose(i, 40, 1, 3));
});

test('the show starts as the flying ring, reaches the wall without a jump and stays there', () => {
  assert.equal(progress(0), 0);
  let before = 0;
  for (let t = 0; t <= LENGTH * 3; t += 0.05) {
    const p = progress(t);
    assert.ok(p <= 1 && p >= before && p - before < 0.02, `jump at ${t}`);
    before = p;
    if (t > LENGTH) assert.equal(p, 1);
  }
});

test('only a steadily slow device is treated as slow, not one hitch', () => {
  assert.ok(pace(16, 50) < SLOW);
  let average = 16;
  for (let i = 0; i < 40; i++) average = pace(average, 40);
  assert.ok(average > SLOW);
});

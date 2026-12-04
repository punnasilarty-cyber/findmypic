import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placer } from './hud.js';

test('points follow object-fit and the mirrored camera', () => {
  // 200x100 shown in a 100x100 box: cover crops 50px off each side, contain adds 25px above and below
  assert.deepEqual(placer(200, 100, 100, 100)([0.5, 0.5]), [50, 50]);
  assert.deepEqual(placer(200, 100, 100, 100)([0.25, 0]), [0, 0]);
  assert.deepEqual(placer(200, 100, 100, 100, { mirror: true })([0.25, 0]), [100, 0]);
  assert.deepEqual(placer(200, 100, 100, 100, { fit: 'contain' })([0, 0]), [0, 25]);
});

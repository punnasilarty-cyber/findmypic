import { test } from 'node:test';
import assert from 'node:assert/strict';
import { warp, planar } from './warp.mjs';

// a 4 x 4 photo whose red channel is the pixel's number
const photo = { width: 4, height: 4, data: Uint8Array.from({ length: 48 }, (_, i) => (i % 3 ? 0 : (i / 3) * 10)) };
const red = (rgb) => Array.from(rgb).filter((_, i) => i % 3 === 0);

test('the crop copies, shifts and turns the photo; outside it is black', () => {
  assert.deepEqual(red(warp(photo, [1, 0, 0, 0], 4)), red(photo.data));
  assert.deepEqual(red(warp(photo, [1, 0, -1, 0], 2)), [10, 20, 50, 60]);
  assert.deepEqual(red(warp(photo, [1, 0, 3, 0], 4)).slice(0, 4), [0, 0, 0, 0]);
  // a quarter turn: x' = -y + 4, y' = x
  assert.deepEqual(red(warp(photo, [0, 1, 4, 0], 4)).slice(0, 4), [120, 80, 40, 0]);
});

test('halving averages the pixels instead of picking one', () => {
  assert.deepEqual(red(warp(photo, [0.5, 0, 0, 0], 2)), [25, 45, 105, 125]);
});

test('planar numbers are centred, channel by channel, and can be mirrored', () => {
  const two = Uint8Array.from([10, 20, 30, 40, 50, 60]);
  assert.deepEqual(Array.from(planar(two, 2, 1, 10, 10)), [0, 3, 1, 4, 2, 5]);
  assert.deepEqual(Array.from(planar(two, 2, 1, 10, 10, true)), [3, 0, 4, 1, 5, 2]);
});

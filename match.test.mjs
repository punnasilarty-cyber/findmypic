import { test } from 'node:test';
import assert from 'node:assert/strict';
import { average, score, addUnique } from './match.js';

test('helpers', () => {
  assert.deepEqual(average([[0, 2], [2, 4]]), [1, 3]);
  assert.equal(score(0.9), 100);
  assert.equal(score(1.3), 0);
  assert.equal(score(1.05), 63);
  const faces = addUnique([], { box: [0, 0, 1, 1] });
  addUnique(faces, { box: [0.1, 0.1, 1, 1] }); // same face from an overlapping tile
  addUnique(faces, { box: [3, 3, 1, 1] });
  assert.equal(faces.length, 2);
});

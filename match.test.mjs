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

test('several selfies of one person become one unit query; someone else is left out', async () => {
  const { combineSelfies } = await import('./match.js');
  const unit = (v) => v.map((x) => x / Math.hypot(...v));
  const me = unit([1, 0.2, 0]);
  const meAgain = unit([1, -0.2, 0]);
  const other = unit([0, 0, 1]);
  const { query, skipped } = combineSelfies([me, meAgain, other]);
  assert.deepEqual(skipped, [2]);
  assert.ok(Math.abs(Math.hypot(...query) - 1) < 1e-9);
  assert.ok(Math.abs(query[0] - 1) < 1e-9 && Math.abs(query[1]) < 1e-9);
  assert.deepEqual(combineSelfies([me]).query.map((x) => +x.toFixed(6)), me.map((x) => +x.toFixed(6)));
});

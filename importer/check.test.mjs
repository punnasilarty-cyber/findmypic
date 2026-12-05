import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compare, median, GOOD } from './check.mjs';

test('faces are compared place by place; a missing one counts against us', () => {
  const site = [
    { box: [0.1, 0.1, 0.2, 0.2], embedding512: '[1,0]' },
    { box: [0.6, 0.6, 0.2, 0.2], embedding512: [0, 1] },
  ];
  const got = compare(site, [{ box: [0.11, 0.1, 0.2, 0.2], d: [1, 0] }]);
  assert.deepEqual(got, [1, 0]);
  assert.ok(median([0.99, 0.98, 0]) >= GOOD);
  assert.ok(median([0.4, 0.3, 0.99]) < GOOD);
  assert.equal(median([]), 0);
});

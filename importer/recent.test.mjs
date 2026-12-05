import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recent } from './recent.mjs';

test('new photos of both lists come once, and each list stops after a run of known ones', async () => {
  const lists = { uploaded: ['n1', 'k1', 'k2', 'k3', 'missed'], posts: ['n1', 'n2', 'k1', 'n3', 'k2'] };
  const walked = [];
  async function* walk(part) {
    for (const id of lists[part]) {
      walked.push(id);
      yield { id };
    }
  }
  const got = [];
  for await (const item of recent(walk, new Map([['k1', true], ['k2', true], ['k3', true]]), 3)) got.push(item.id);
  assert.deepEqual(got.filter((id) => id.startsWith('n')), ['n1', 'n2', 'n3']);
  assert.ok(!walked.includes('missed'));
});

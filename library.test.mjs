import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterPhotos, searchesByDay, toCsv } from './library.js';

const photos = [
  { id: 'fb:1', name: 'กีฬาสี', hidden: false, indexed_at: '2026-01-01', faces: 5 },
  { id: 'file:a', name: 'ไหว้ครู', hidden: false, indexed_at: '2026-03-01', faces: 0 },
  { id: 'fb:2', name: 'กีฬาสี 2', hidden: true, indexed_at: '2026-02-01', faces: 1 },
];
const ids = (o) => filterPhotos(photos, o).map((p) => p.id);

test('filter and sort the library', () => {
  assert.deepEqual(ids(), ['file:a', 'fb:1']);
  assert.deepEqual(ids({ view: 'hidden' }), ['fb:2']);
  assert.deepEqual(ids({ view: 'noface' }), ['file:a']);
  assert.deepEqual(ids({ view: 'fb', q: ' กีฬา ' }), ['fb:1']);
  assert.deepEqual(ids({ sort: 'faces' }), ['fb:1', 'file:a']);
});

test('searches per day', () => {
  const now = new Date(2026, 11, 4, 12);
  const days = searchesByDay([
    { at: new Date(2026, 11, 4, 1).toISOString(), hits: 3 },
    { at: new Date(2026, 11, 4, 2).toISOString(), hits: 0 },
    { at: new Date(2026, 10, 1).toISOString(), hits: 9 }, // too old
  ], now);
  assert.equal(days.length, 7);
  assert.deepEqual([days[6].total, days[6].found, days[0].total], [2, 1, 0]);
});

test('csv quotes text and defuses formulas', () => {
  const csv = toCsv([{ name: '=HYPERLINK("x")', faces: 1, hidden: false, indexed_at: 'd', fb_link: null }]);
  assert.ok(csv.startsWith('﻿'));
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")","1","แสดง","d",""`));
});

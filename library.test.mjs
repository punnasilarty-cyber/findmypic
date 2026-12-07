import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterPhotos, searchesByDay, toCsv, origin, groupCounts, months, filterResults, space, shareBatch, dedupe, fingerprint, samePicture, sameFaces } from './library.js';

const photos = [
  { id: 'fb:1', name: 'กีฬาสี', hidden: false, indexed_at: '2026-01-01', faces: 5 },
  { id: 'file:a', name: 'ไหว้ครู', hidden: false, indexed_at: '2026-03-01', faces: 0 },
  { id: 'fb:2', name: 'กีฬาสี 2', hidden: true, indexed_at: '2026-02-01', faces: 1 },
  { id: 'drive:z', name: 'ไหว้ครู 2', hidden: false, indexed_at: '2026-04-01', faces: 2 },
];
const ids = (o) => filterPhotos(photos, o).map((p) => p.id);

test('filter and sort the library', () => {
  assert.deepEqual(ids(), ['drive:z', 'file:a', 'fb:1']);
  assert.deepEqual(ids({ view: 'drive' }), ['drive:z']);
  assert.deepEqual(ids({ view: 'hidden' }), ['fb:2']);
  assert.deepEqual(ids({ view: 'noface' }), ['file:a']);
  assert.deepEqual(ids({ view: 'fb', q: ' กีฬา ' }), ['fb:1']);
  assert.deepEqual(ids({ sort: 'faces' }), ['fb:1', 'drive:z', 'file:a']);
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

test('groups photos by album, post, unknown Page photo and upload', () => {
  const rows = [
    { photo_id: 'fb:1', album: 'กีฬาสี', taken_at: '2026-11-03T00:00:00Z', faces: 3 },
    { photo_id: 'fb:2', album: 'กีฬาสี', taken_at: '2026-12-01T00:00:00Z', faces: 1 },
    { photo_id: 'fb:3', post_link: 'https://www.facebook.com/9_1', post_text: `ปัจฉิมนิเทศ ${'ก'.repeat(60)}\nบรรทัดสอง`, taken_at: '2026-12-02T00:00:00Z' },
    { photo_id: 'fb:4' },
    { id: 'file:a', faces: 2 },
  ];
  assert.deepEqual(rows.map((r) => origin(r).kind), ['album', 'album', 'post', 'fb', 'upload']);
  assert.ok(origin(rows[2]).label.endsWith('…') && origin(rows[2]).label.length === 48);
  const groups = groupCounts(rows);
  assert.deepEqual([groups[0].label, groups[0].photos, groups[0].faces], ['กีฬาสี', 2, 4]);
  assert.deepEqual(months(rows), [{ key: '2026-12', n: 2 }, { key: '2026-11', n: 1 }, { key: '', n: 2 }]);
  assert.equal(filterResults(rows, { group: 'album:กีฬาสี', month: '2026-12' }).length, 1);
  assert.equal(filterResults(rows, { month: '' }).length, 5);
  assert.deepEqual(filterResults(rows, { group: 'upload' }).map((r) => r.id), ['file:a']);
});

test('in-app browsers, memories summary and feedback buckets', async () => {
  const { inAppBrowser, wrapped, feedbackBuckets } = await import('./library.js');
  assert.equal(inAppBrowser('Mozilla/5.0 (iPhone) Line/14.1.0'), 'LINE');
  assert.equal(inAppBrowser('Mozilla/5.0 [FBAN/FBIOS;FBAV/450.0]'), 'Facebook');
  assert.equal(inAppBrowser('Mozilla/5.0 Instagram 300.0'), 'Instagram');
  assert.equal(inAppBrowser('Mozilla/5.0 (Windows NT 10.0) Chrome/131'), null);

  const w = wrapped([
    { photo_id: 'fb:1', album: 'กีฬาสี', taken_at: '2026-11-03T00:00:00Z', sure: true },
    { photo_id: 'fb:2', album: 'กีฬาสี', taken_at: '2026-11-09T00:00:00Z', sure: true },
    { photo_id: 'fb:3', post_link: 'https://www.facebook.com/9_1', taken_at: '2026-12-02T00:00:00Z', sure: false },
    { id: 'file:a' },
  ]);
  assert.deepEqual([w.total, w.sure, w.activities, w.top.label, w.busiest], [4, 2, 2, 'กีฬาสี', { month: '2026-11', n: 2 }]);
  assert.deepEqual([w.first.slice(0, 10), w.last.slice(0, 10), w.months.length], ['2026-11-03', '2026-12-02', 2]);
  assert.equal(wrapped([]).top, null);

  const b = feedbackBuckets([{ distance: 0.5 }, { distance: 0.82 }, { distance: 1.07 }, { distance: 1.4 }]);
  assert.equal(b.length, 10);
  assert.deepEqual([b[0].n, b[5].n, b[9].n], [2, 1, 1]);
  const y = feedbackBuckets([{ distance: 0.9, answer: 'yes' }, { distance: 0.9, answer: 'no' }, { distance: 0.9 }]);
  assert.deepEqual([y[2].yes, y[2].n], [1, 2]);
});

test('not-me summary ranks photos and counts strictness', async () => {
  const { notMeSummary } = await import('./library.js');
  const s = notMeSummary([
    { photo_id: 'b', strictness: 'loose' }, { photo_id: 'a', strictness: 'normal' }, { photo_id: 'b', strictness: 'normal' }, { photo_id: 'c', strictness: 'x' },
  ], 2);
  assert.deepEqual(s.photos, [{ photo_id: 'b', n: 2 }, { photo_id: 'a', n: 1 }]);
  assert.deepEqual(s.byStrictness, { strict: 0, normal: 2, loose: 1 });
  assert.deepEqual(notMeSummary([{ photo_id: 'a', answer: 'yes' }]).photos, []);
  assert.deepEqual(notMeSummary([]).photos, []);
});

test('space meters warn, stop at 90% and only estimate room from enough photos', () => {
  const limits = { db: 1000, files: 1000 };
  const low = space({ db_bytes: '100', file_bytes: 200, photos: 20 }, limits);
  assert.deepEqual([low.db.level, low.files.level, low.full, low.room], ['ok', 'ok', false, 70]);
  assert.equal(space({ db_bytes: 750, file_bytes: 0, photos: 0 }, limits).db.level, 'warn');
  assert.equal(space({ db_bytes: 900, file_bytes: 0, photos: 0 }, limits).full, true);
  assert.equal(space({ db_bytes: 0, file_bytes: 950, photos: 50 }, limits).room, 0);
  assert.equal(space({ db_bytes: 0, file_bytes: 100, photos: 5 }, limits).room, null);
});

test('work ahead keeps the order, never runs more than asked, and survives a failed job', async () => {
  const { ahead } = await import('./library.js');
  let running = 0;
  let most = 0;
  const job = async (i) => {
    most = Math.max(most, ++running);
    await new Promise((ok) => setTimeout(ok, (5 - i) * 3));
    running--;
    if (i === 2) throw new Error('no');
    return i * 10;
  };
  const got = [];
  for await (const { item, value, error } of ahead([0, 1, 2, 3, 4], 2, job)) got.push(error ? `${item}!` : value);
  assert.deepEqual(got, [0, 10, '2!', 30, 40]);
  assert.equal(most, 3);
});

test('the library splits into a section per day and album, unknown days last', async () => {
  const { byDay } = await import('./library.js');
  const p = (id, taken_at, album = null) => ({ id, taken_at, album });
  const list = [p('fb:1', '2026-11-13T05:00:00+00:00', 'รูปภาพ'), p('file:x', null), p('fb:2', '2026-11-20T05:00:00+00:00'), p('fb:3', '2026-11-13T06:00:00+00:00', 'รูปภาพ')];
  const got = byDay(list).map((g) => [g.day, g.album, g.photos.map((x) => x.id).join()]);
  assert.deepEqual(got, [['2026-11-20', 'จากโพสต์ของเพจ', 'fb:2'], ['2026-11-13', 'รูปภาพ', 'fb:1,fb:3'], ['', 'อัปโหลดเอง', 'file:x']]);
  assert.deepEqual(byDay(list, 'old').map((g) => g.day), ['2026-11-13', '2026-11-20', '']);
});

test('a zip holds every file with its checksum and where it starts', async () => {
  const { zip, crc32 } = await import('./library.js');
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const out = Buffer.concat(zip([{ name: 'a.jpg', bytes: Uint8Array.of(1, 2, 3) }, { name: 'รูป.jpg', bytes: Uint8Array.of(4) }]));
  const end = out.length - 22;
  assert.deepEqual([out.readUInt32LE(0), out.readUInt32LE(end), out.readUInt16LE(end + 10)], [0x04034b50, 0x06054b50, 2]);
  const index = out.readUInt32LE(end + 16);
  const second = index + 46 + out.readUInt16LE(index + 28);
  const at = out.readUInt32LE(second + 42);
  const nameLength = out.readUInt16LE(at + 26);
  assert.equal(out.subarray(at + 30, at + 30 + nameLength).toString(), 'รูป.jpg');
  assert.equal(out[at + 30 + nameLength], 4);
});

test('paged reading keeps every row in order, whatever the total', async () => {
  const { readPages } = await import('./library.js');
  for (const total of [0, 1, 9, 10, 11, 40, 41, 87]) {
    const all = Array.from({ length: total }, (_, i) => i);
    assert.deepEqual(await readPages(async (from, to) => all.slice(from, to + 1), 10, 4), all);
  }
});

test('photos go to the phone ten at a time, then start over', () => {
  assert.deepEqual([shareBatch(24, 0), shareBatch(24, 20), shareBatch(24, 24)].map((b) => [b.from, b.to]), [[0, 10], [20, 24], [0, 10]]);
  assert.match(shareBatch(3, 0).label, /\(3 รูป\)/);
});

test('catch-all albums show as their posts, real albums keep their name', () => {
  const post = (album, post_text) => origin({ id: 'fb:1', album, post_link: 'https://www.facebook.com/9_1', post_text, taken_at: '2026-12-03T05:00:00Z' });
  assert.deepEqual([post('รูปภาพ', 'ไหว้ครู 69\nรายละเอียด').label, post('การอัพโหลดผ่านมือถือ', null).kind], ['ไหว้ครู 69', 'post']);
  assert.match(post('รูปภาพ', null).label, /^โพสต์ 3 /);
  assert.equal(post('วันลอยกระทง', 'x').label, 'วันลอยกระทง');
  assert.equal(origin({ id: 'fb:1', album: 'รูปภาพ' }).kind, 'album');
});

test('a picture posted twice shows once, with the copy that knows its post', () => {
  const box = [0.1, 0.2, 0.3, 0.3];
  const rows = [
    { photo_id: 'a', distance: 0.91234567, box },
    { photo_id: 'b', distance: 0.91234567, box, post_link: 'https://www.facebook.com/p/1' },
    { photo_id: 'c', distance: 0.91234567, box: [0.5, 0.2, 0.3, 0.3] }, // same distance, another place: another photo
    { photo_id: 'd', distance: 1.0, box },
    { photo_id: 'e', distance: 1.0, box: null },
    { photo_id: 'f', distance: 1.0, box: null }, // no box, nothing to compare: both stay
  ];
  assert.deepEqual(dedupe(rows).map((r) => r.photo_id), ['b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(dedupe([]), []);
});

// a 170 x 160 grey picture from a brightness function over the 17 x 16 grid
const picture = (at) => {
  const rgba = new Uint8ClampedArray(170 * 160 * 4);
  for (let y = 0; y < 160; y++) {
    for (let x = 0; x < 170; x++) rgba.fill(at(Math.floor(x / 10), Math.floor(y / 10)), (y * 170 + x) * 4, (y * 170 + x) * 4 + 3);
  }
  return rgba;
};

test('a re-compressed copy has the same fingerprint; another picture or shape does not', () => {
  const one = (x, y) => ((x * 53 + y * 97) % 23) * 11;
  const a = fingerprint(picture(one), 1.5);
  assert.ok(samePicture(a, fingerprint(picture((x, y) => one(x, y) + ((x + y) % 2)), 1.5)));
  assert.ok(!samePicture(a, fingerprint(picture((x, y) => ((x * 31 + y * 7) % 19) * 13), 1.5)));
  assert.ok(!samePicture(a, fingerprint(picture(one), 0.75)));
  assert.equal(fingerprint(picture(() => 128), 1.5), null);
  assert.ok(!samePicture(null, a));
});

test('copies must also agree on the faces', () => {
  const face = (i) => Array.from({ length: 8 }, (_, k) => (k === i ? 1 : 0));
  assert.ok(sameFaces([], []));
  assert.ok(sameFaces([face(0), face(1)], [face(1), face(0)]));
  assert.ok(!sameFaces([face(0)], [face(1)]));
  assert.ok(!sameFaces([face(0)], []));
});


import { test } from 'node:test';
import assert from 'node:assert/strict';
import { folderId, takenAt, drivePhotos, driveBlob, explainDrive } from './drive.js';

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';

test('folderId reads links and bare ids, and refuses the rest', () => {
  assert.equal(folderId(`https://drive.google.com/drive/folders/${ID}?usp=sharing`), ID);
  assert.equal(folderId(`https://drive.google.com/drive/u/1/folders/${ID}`), ID);
  assert.equal(folderId(`https://drive.google.com/open?id=${ID}`), ID);
  assert.equal(folderId(` ${ID} `), ID);
  assert.equal(folderId('https://drive.google.com/file/d/abc/view'), null);
  assert.equal(folderId('hello world'), null);
  assert.equal(folderId(''), null);
});

test('takenAt prefers the camera time and falls back to the upload time', () => {
  assert.equal(takenAt({ imageMediaMetadata: { time: '2026:12:01 10:30:00' }, createdTime: '2026-12-05T00:00:00Z' }), '2026-12-01T03:30:00.000Z');
  assert.equal(takenAt({ createdTime: '2026-12-05T00:00:00Z' }), '2026-12-05T00:00:00.000Z');
  assert.equal(takenAt({ imageMediaMetadata: { time: 'nonsense' } }), null);
});

// a Drive that answers by query: folder -> its children, two pages for the first
function fakeDrive(tree, seen = []) {
  return async (url, { headers }) => {
    seen.push(headers.Authorization);
    const u = new URL(url);
    const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
    const one = u.pathname.match(/\/files\/([^/]+)$/);
    if (one) return tree[one[1]]?.self ? reply(tree[one[1]].self) : reply({ error: { message: 'nope' } }, 404);
    const parent = u.searchParams.get('q').match(/'([^']+)' in parents/)[1];
    const pages = tree[parent].pages;
    const at = Number(u.searchParams.get('pageToken') ?? 0);
    return reply({ files: pages[at], ...(at + 1 < pages.length && { nextPageToken: String(at + 1) }) });
  };
}
const file = (id, mimeType = 'image/jpeg') => ({ id, name: `${id}.jpg`, mimeType, createdTime: '2026-12-05T00:00:00Z' });
const folder = (id, name) => ({ id, name, mimeType: 'application/vnd.google-apps.folder' });

test('drivePhotos walks folders and pages, names the album after the folder, and counts what it cannot read', async () => {
  const tree = {
    root: { self: folder('root', 'กีฬาสี'), pages: [[file('a'), folder('sub', 'เดินขบวน')], [file('b'), file('h', 'image/heic'), file('doc', 'application/pdf')]] },
    sub: { pages: [[file('c', 'image/png')]] },
  };
  const seen = [];
  const skipped = [];
  const got = [];
  for await (const p of drivePhotos('T', 'root', fakeDrive(tree, seen), (f) => skipped.push(f.id))) got.push(p);
  assert.deepEqual(got.map((p) => [p.id, p.album]), [['drive:a', 'กีฬาสี'], ['drive:b', 'กีฬาสี'], ['drive:c', 'เดินขบวน']]);
  assert.deepEqual(skipped, ['h']);
  assert.ok(seen.every((h) => h === 'Bearer T'));
  assert.equal(got[0].link, null);
  assert.equal(got[0].fileId, 'a');
  assert.deepEqual(got.map((p) => [p.folder, p.path]), [['root', 'กีฬาสี'], ['root', 'กีฬาสี'], ['sub', 'กีฬาสี / เดินขบวน']]);
});

test('drivePhotos refuses a file that is not a folder, and reports who is refused', async () => {
  const tree = { f: { self: file('f') } };
  await assert.rejects(async () => { for await (const _ of drivePhotos('T', 'f', fakeDrive(tree))) { /* walk */ } }, /ไม่ใช่โฟลเดอร์/);
  await assert.rejects(async () => { for await (const _ of drivePhotos('T', 'missing', fakeDrive(tree))) { /* walk */ } }, (e) => e.status === 404);
});

test('driveBlob asks for the file itself and explainDrive says what went wrong', async () => {
  let asked;
  const blob = await driveBlob('T', 'x/y', async (url) => ((asked = url), { ok: true, blob: async () => 'bytes' }));
  assert.equal(blob, 'bytes');
  assert.match(asked, /files\/x%2Fy\?alt=media/);
  assert.match(explainDrive({ status: 401 }), /หมดอายุ/);
  assert.match(explainDrive({ status: 403 }), /Drive API/);
  assert.match(explainDrive({ status: 404 }), /ไม่พบ/);
  assert.match(explainDrive(new TypeError('Failed to fetch')), /ติดต่อ/);
});

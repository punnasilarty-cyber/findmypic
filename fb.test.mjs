import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pagePhotos, pickImage, checkToken, explain } from './fb.js';

const img = (width) => ({ width, height: width / 2, source: `s${width}` });
const reply = (body) => async () => ({ json: async () => body });
const all = async (it) => Array.fromAsync(it);

test('picks a big enough image, else the biggest', () => {
  assert.equal(pickImage([img(2048), img(320), img(1600)]), 's1600');
  assert.equal(pickImage([img(320), img(720)]), 's720');
  assert.equal(pickImage([]), undefined);
});

test('follows pages, drops non-Facebook links, surfaces API errors', async () => {
  const pages = [
    { data: [{ id: '1', link: 'https://www.facebook.com/photo?fbid=1', images: [img(720)], album: { name: 'กีฬาสี', link: 'https://www.facebook.com/media/set/?set=a.1' } }], paging: { next: 'https://graph.facebook.com/next' } },
    { data: [{ id: '2', link: 'javascript:alert(1)', images: [img(720)] }] },
  ];
  const got = await all(pagePhotos('t', async () => ({ json: async () => pages.shift() })));
  assert.deepEqual(got.map((p) => [p.id, !!p.link]), [['fb:1', true], ['fb:2', false]]);
  assert.deepEqual(got.map((p) => [p.album, !!p.albumLink]), [['กีฬาสี', true], [null, false]]);
  await assert.rejects(all(pagePhotos('t', reply({ error: { message: 'bad token' } }))), /bad token/);
  await assert.rejects(all(pagePhotos('t', reply({ data: [], paging: { next: 'https://evil.example/' } }))));
});

test('checks a token: page, expiry, and why it fails', async () => {
  const graph = (me, debug) => async (url) => ({ json: async () => (url.includes('debug_token') ? debug : me) });
  const page = { id: '9', name: 'โรงเรียน', category: 'School', picture: { data: { url: 'https://x/p.jpg' } } };
  assert.equal((await checkToken('t', graph(page, { data: { expires_at: 100 } }))).expires, 100000);
  assert.equal((await checkToken('t', graph(page, { data: { expires_at: 0 } }))).expires, 0);
  assert.equal((await checkToken('t', graph(page, { error: { code: 100, message: 'no' } }))).expires, null);
  const why = async (me) => explain(await checkToken('t', graph(me, {})).catch((e) => e));
  assert.equal((await why({ error: { code: 190, error_subcode: 463, message: 'Session has expired' } })).state, 'expired');
  assert.equal((await why({ error: { code: 190, message: 'Invalid OAuth access token' } })).state, 'fail');
  assert.match((await why({ id: '1', name: 'person' })).text, /บัญชีส่วนตัว/);
  assert.match(explain(new TypeError('Failed to fetch')).text, /อินเทอร์เน็ต/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pagePhotos, pickImage, checkToken, explain, pageAlbums, missing, countPhotos, resume, facebookLink } from './fb.js';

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
  const got = await all(pagePhotos('t', async () => ({ json: async () => pages.shift() }), 'uploaded'));
  assert.deepEqual(got.map((p) => [p.id, !!p.link]), [['fb:1', true], ['fb:2', false]]);
  assert.deepEqual(got.map((p) => [p.album, !!p.albumLink]), [['กีฬาสี', true], [null, false]]);
  await assert.rejects(all(pagePhotos('t', reply({ error: { message: 'bad token' } }), 'uploaded')), /bad token/);
  await assert.rejects(all(pagePhotos('t', reply({ data: [], paging: { next: 'https://evil.example/' } }), 'uploaded')));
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

test('reads page details, permissions and albums', async () => {
  const graph = (me, debug) => async (url) => ({ json: async () => (url.includes('debug_token') ? debug : me) });
  const me = { id: '9', name: 'โรงเรียน', category: 'School', link: 'https://www.facebook.com/school', followers_count: 1200, about: 'เพจโรงเรียน' };
  const got = await checkToken('t', graph(me, { data: { expires_at: 0, data_access_expires_at: 200, scopes: ['pages_show_list'], application: 'FindMyPic' } }));
  assert.deepEqual([got.link, got.followers, got.dataExpires, got.app], ['https://www.facebook.com/school', 1200, 200000, 'FindMyPic']);
  assert.deepEqual(missing(got.scopes), ['pages_read_engagement']);
  assert.deepEqual(missing(null), []);
  const pages = [{ data: [{ id: 'a1', name: 'กีฬาสี', count: 40 }], paging: { next: 'https://graph.facebook.com/n' } }, { data: [{ id: 'a2', name: 'ปัจฉิม' }] }];
  assert.deepEqual(await pageAlbums('t', async () => ({ json: async () => pages.shift() })), [{ id: 'a1', name: 'กีฬาสี', count: 40 }, { id: 'a2', name: 'ปัจฉิม', count: 0 }]);
});

test('takes photos from one album, or from posts without duplicates', async () => {
  const urls = [];
  const one = async (url) => (urls.push(url), { json: async () => ({ data: [{ id: '5', images: [img(720)] }] }) });
  const [photo] = await all(pagePhotos('t', one, 'a1'));
  assert.equal(photo.postLink, null);
  assert.match(urls[0], /graph\.facebook\.com\/a1\/photos\?/);

  const pic = (id) => ({ type: 'photo', media: { image: { src: `small${id}` } }, target: { id }, url: `https://www.facebook.com/photo/?fbid=${id}` });
  const post = {
    data: [
      { id: 'p1', permalink_url: 'https://www.facebook.com/p1', created_time: '2026-12-01T00:00:00', attachments: { data: [{ type: 'album', media: { image: { src: 'cover' } }, target: { id: 'x' }, subattachments: { data: [pic('1'), pic('2')] } }] } },
      { id: 'p2', attachments: { data: [pic('2'), { type: 'share', media: { image: { src: 'ext' } }, target: { id: 'web' } }, { type: 'video_inline', media: { image: { src: 'v' } }, target: { id: 'vid' } }] } },
      { id: 'p3' },
    ],
  };
  const graph = async (url) => ({ json: async () => (url.includes('/me/posts') ? post : { images: [img(1600), img(320)] }) });
  const got = await all(pagePhotos('t', graph, 'posts'));
  assert.deepEqual(got.map((p) => p.id), ['fb:1', 'fb:2']);
  assert.deepEqual([got[0].postLink, got[0].taken], ['https://www.facebook.com/p1', '2026-12-01T00:00:00']);
  assert.equal(got[0].name, '2026-12-01');
  assert.equal(await got[0].bigger(), 's1600');
});

test('everything at once: album photos keep their post, posts fill the rest, nothing twice', async () => {
  const albumPhoto = { id: '1', name: ' กีฬาสี ', page_story_id: '9_77', created_time: '2026-11-01', images: [img(720)], album: { name: 'กีฬาสี' } };
  const post = { id: '9_88', permalink_url: 'https://www.facebook.com/9_88', message: 'แชร์มา', attachments: { data: [
    { type: 'photo', media: { image: { src: 'a' } }, target: { id: '1' } },
    { type: 'photo', media: { image: { src: 'b' } }, target: { id: '2' } }] } };
  const graph = async (url) => ({ json: async () => ({ data: url.includes('/me/posts') ? [post] : [albumPhoto] }) });
  const got = await all(pagePhotos('t', graph));
  assert.deepEqual(got.map((p) => [p.id, p.postLink, p.postText, p.album]), [
    ['fb:1', 'https://www.facebook.com/9_77', 'กีฬาสี', 'กีฬาสี'],
    ['fb:2', 'https://www.facebook.com/9_88', 'แชร์มา', null],
  ]);
});

test('counts every photo once across uploads and posts, asking for ids only, and can stop', async () => {
  const urls = [];
  const post = { data: [{ attachments: { data: [{ type: 'album', target: { id: 'x' }, subattachments: { data: [{ type: 'photo', target: { id: '2' } }, { type: 'photo', target: { id: '3' } }] } }, { type: 'share', target: { id: 'web' } }] } }, {}] };
  const graph = async (url) => (urls.push(url), { json: async () => (url.includes('/me/posts') ? post : { data: [{ id: '1' }, { id: '2' }] }) });
  const ids = [];
  assert.equal(await countPhotos('t', (id) => void ids.push(id), graph), 3);
  assert.deepEqual(ids.sort(), ['fb:1', 'fb:2', 'fb:3']);
  assert.ok(urls.every((u) => u.includes('limit=100') && !u.includes('images')));
  assert.equal(await countPhotos('t', () => false, graph), 1);
  await assert.rejects(countPhotos('t', () => {}, async () => ({ json: async () => ({ error: { message: 'bad token' } }) })), /bad token/);
});

test('an import carries on from the remembered result page, then looks at the top', async () => {
  const pic = (id) => ({ id, images: [img(720)] });
  const next = 'https://graph.facebook.com/me/photos?after=A&access_token=old';
  const urls = [];
  const graph = async (url) => {
    urls.push(url);
    const body = url.includes('after=A') ? { data: [pic('3')] } : { data: [pic('9'), pic('2')], paging: { next } };
    return { json: async () => body };
  };
  const [, , third] = await all(pagePhotos('old', graph, 'uploaded'));
  assert.equal(third.at.url, 'https://graph.facebook.com/me/photos?after=A');
  urls.length = 0;
  const got = await all(resume('new', graph, 'uploaded', { at: third.at }, new Map([['fb:2', {}]]), 1));
  assert.ok(urls[0].includes('after=A') && urls[0].endsWith('access_token=new'));
  assert.deepEqual(got.map((p) => [p.id, p.at === null]), [['fb:3', false], ['fb:9', true]]);
  // finished before: only the newest photos are asked for
  urls.length = 0;
  assert.deepEqual((await all(resume('new', graph, 'uploaded', { done: true }, new Map([['fb:2', {}]]), 1))).map((p) => p.id), ['fb:9']);
  assert.equal(urls.length, 1);
});

test('old Facebook address shapes become the ones a phone app understands', () => {
  const f = 'https://www.facebook.com';
  assert.equal(facebookLink(`${f}/110_185`), `${f}/110/posts/185`);
  assert.equal(facebookLink(`${f}/photo.php?fbid=18&set=a.75&type=3`), `${f}/photo/?fbid=18&set=a.75`);
  assert.equal(facebookLink(`${f}/album.php?fbid=75&id=18&aid=10`), `${f}/media/set/?set=a.75&type=3`);
  assert.equal(facebookLink(`${f}/110/posts/185`), `${f}/110/posts/185`);
  assert.equal(facebookLink('https://evil.example/110_185'), null);
  assert.equal(facebookLink(null), null);
});

test('the original is a Drive download, a Facebook page, or nothing', async () => {
  const { originalLink } = await import('./fb.js');
  assert.equal(originalLink({ photo_id: 'drive:1Ab_-9' }).href, 'https://drive.google.com/uc?export=download&id=1Ab_-9');
  assert.equal(originalLink({ id: 'drive:xyz' }).view, 'https://drive.google.com/file/d/xyz/view');
  assert.equal(originalLink({ id: 'fb:1', fb_link: 'https://www.facebook.com/photo?fbid=1' }).label, 'ต้นฉบับใน Facebook ↗');
  assert.equal(originalLink({ id: 'drive:a&b=1' }), null);
  assert.equal(originalLink({ id: 'up:1', fb_link: 'javascript:alert(1)' }), null);
});

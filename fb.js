// Photos a Page uploaded, via the official Graph API. Needs a Page access token
// (pages_show_list, pages_read_engagement). The token is never stored or logged.
const GRAPH = 'https://graph.facebook.com/';
// page_story_id is the post the photo was published in; name is its caption
const PHOTO_FIELDS = 'fields=id,link,name,created_time,page_story_id,images,album%7Bname,link%7D&limit=100';
// a post's photos; subattachments are the pictures of a multi-photo post
const ATTACH = 'type,media,target,url';
const POST_FIELDS = `fields=id,permalink_url,message,created_time,attachments%7B${ATTACH},subattachments.limit(100)%7B${ATTACH}%7D%7D&limit=50`;
// an 'album' attachment points at the album, not a photo: only its subattachments count
const PHOTO_TYPES = new Set(['photo', 'cover_photo', 'profile_media']);

// smallest rendition that is still wide enough to read faces, else the largest one
export function pickImage(images, want = 1600) {
  const bySize = [...images].sort((a, b) => a.width - b.width);
  return (bySize.find((i) => Math.max(i.width, i.height) >= want) ?? bySize.at(-1))?.source;
}

const onFacebook = (url) => (url?.startsWith('https://www.facebook.com/') ? url : null);

// Graph hands out old address shapes. A browser redirects them, but the Facebook app on a phone
// takes the link first and may go nowhere, so use today's shapes. Anything not on Facebook is dropped.
export function facebookLink(href) {
  if (!onFacebook(href)) return null;
  const { pathname, searchParams: q } = new URL(href);
  const site = 'https://www.facebook.com';
  const story = pathname.match(/^\/(\d+)_(\d+)$/);
  if (story) return `${site}/${story[1]}/posts/${story[2]}`;
  const id = /^\d+$/.test(q.get('fbid') ?? '') ? q.get('fbid') : null;
  const set = /^a\.\d+$/.test(q.get('set') ?? '') ? `&set=${q.get('set')}` : '';
  if (id && pathname === '/photo.php') return `${site}/photo/?fbid=${id}${set}`;
  if (id && pathname === '/album.php') return `${site}/media/set/?set=a.${id}&type=3`;
  return href;
}

// what a Graph error means for the person holding the token
const graphError = (e) => Object.assign(new Error(e.message), { code: e.code, subcode: e.error_subcode });
export function explain(error) {
  if (error.code === 190) {
    return error.subcode === 463 || /expired/i.test(error.message)
      ? { state: 'expired', text: 'โทเคนหมดอายุแล้ว ขอโทเคนใหม่' }
      : { state: 'fail', text: 'โทเคนใช้ไม่ได้ ตรวจว่าคัดลอกครบ หรือขอใหม่' };
  }
  if (error.code === 100 && /category/.test(error.message)) return { state: 'fail', text: 'นี่เป็นโทเคนของบัญชีส่วนตัว ต้องใช้โทเคนของเพจ' };
  if (error.code === 10 || (error.code >= 200 && error.code < 300)) return { state: 'fail', text: 'โทเคนยังไม่มีสิทธิ์ pages_read_engagement' };
  return { state: 'fail', text: error.code ? `Facebook ตอบว่า: ${error.message}` : 'ติดต่อ Facebook ไม่ได้ ตรวจอินเทอร์เน็ต' };
}

// Is this a Page token that works, which Page, what may it do, and until when?
// expires: ms time, 0 = no expiry date, null = Facebook did not say; scopes null = not told
export async function checkToken(token, get = fetch) {
  const ask = async (path) => {
    const body = await (await get(`${GRAPH}${path}&access_token=${encodeURIComponent(token)}`)).json();
    if (body.error) throw graphError(body.error);
    return body;
  };
  // only a Page has a category: a personal token must not import someone's own photos
  const me = await ask('me?fields=id,name,category,link,about,fan_count,followers_count,picture.width(200)%7Burl%7D');
  if (!me.category) throw graphError({ code: 100, message: 'no category' });
  let data = {};
  try {
    ({ data = {} } = await ask(`debug_token?input_token=${encodeURIComponent(token)}`));
  } catch { /* some apps do not allow this; the connection itself is fine */ }
  const time = (t) => (typeof t === 'number' ? t * 1000 : null);
  const picture = me.picture?.data?.url;
  return {
    id: me.id,
    name: me.name,
    category: me.category,
    link: onFacebook(me.link) ?? `https://www.facebook.com/${me.id}`,
    about: me.about ?? '',
    followers: me.followers_count ?? me.fan_count ?? null,
    picture: picture?.startsWith('https://') ? picture : null,
    expires: time(data.expires_at),
    dataExpires: time(data.data_access_expires_at) || null,
    scopes: Array.isArray(data.scopes) ? data.scopes : null,
    app: data.application ?? null,
  };
}

// permissions the import needs, and the ones this token lacks (empty when Facebook did not tell)
export const NEEDS = ['pages_show_list', 'pages_read_engagement'];
export const missing = (scopes) => (scopes ? NEEDS.filter((s) => !scopes.includes(s)) : []);

// a result page without its token, safe to remember between visits
function bare(url) {
  const u = new URL(url);
  u.searchParams.delete('access_token');
  return u.href;
}

// follow Graph paging; the token travels with the URL, so never follow anywhere but Graph
async function* pages(url, get, onPage) {
  while (url) {
    if (!url.startsWith(GRAPH)) throw new Error('ลิงก์หน้าถัดไปไม่ใช่ของ Facebook');
    onPage?.(url);
    const body = await (await get(url)).json();
    if (body.error) throw graphError(body.error);
    yield* body.data ?? [];
    url = body.paging?.next;
  }
}

export async function pageAlbums(token, get = fetch) {
  const albums = [];
  for await (const a of pages(`${GRAPH}me/albums?fields=id,name,count&limit=100&access_token=${encodeURIComponent(token)}`, get)) {
    albums.push({ id: a.id, name: a.name, count: a.count ?? 0 });
  }
  return albums;
}

const text = (t) => t?.trim().slice(0, 2000) || null;
// a post id is "<page>_<post>", which Facebook opens as a link
const storyLink = (id) => (/^\d+_\d+$/.test(id ?? '') ? `https://www.facebook.com/${id}` : null);

// from: 'all' = albums and posts together, 'uploaded' = every photo the Page uploaded,
// 'posts' = pictures in the Page's posts (shared ones too), anything else = one album id
// start = the `at` of an earlier photo, to carry on from its result page
export async function* pagePhotos(token, get = fetch, from = 'all', start = null) {
  const key = `access_token=${encodeURIComponent(token)}`;
  if (from === 'all') {
    const seen = new Set();
    for (const part of start?.part === 'posts' ? ['posts'] : ['uploaded', 'posts']) {
      for await (const item of pagePhotos(token, get, part, start?.part === part ? start : null)) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        yield item;
      }
    }
    return;
  }
  if (from === 'posts') return yield* postPhotos(token, get, start);
  const path = from === 'uploaded' ? 'me/photos?type=uploaded&' : `${encodeURIComponent(from)}/photos?`;
  const first = start ? `${start.url}&${key}` : `${GRAPH}${path}${PHOTO_FIELDS}&${key}`;
  let here;
  for await (const p of pages(first, get, (url) => (here = url))) {
    const source = pickImage(p.images ?? []);
    if (!source) continue;
    yield {
      id: `fb:${p.id}`,
      name: p.created_time?.slice(0, 10) ?? p.id,
      link: onFacebook(p.link),
      album: p.album?.name ?? null,
      albumLink: onFacebook(p.album?.link),
      postLink: storyLink(p.page_story_id),
      postText: text(p.name),
      taken: p.created_time ?? null,
      source,
      // single albums are short and are always walked whole
      ...(from === 'uploaded' && { at: { part: from, url: bare(here) } }),
    };
  }
}

// Counting needs ids only, so it asks for nothing else and walks both lists side by side.
// onId gets every photo of pagePhotos(…, 'all') once; returning false stops the walk.
export async function countPhotos(token, onId, get = fetch) {
  const key = `access_token=${encodeURIComponent(token)}`;
  const kinds = 'type,target%7Bid%7D';
  const seen = new Set();
  let stopped = false;
  const add = (id) => {
    if (stopped || !id || seen.has(id)) return;
    seen.add(id);
    if (onId(`fb:${id}`) === false) stopped = true;
  };
  const walk = async (path, read) => {
    try {
      for await (const item of pages(`${GRAPH}${path}&limit=100&${key}`, get)) {
        read(item);
        if (stopped) return;
      }
    } catch (error) {
      stopped = true;
      throw error;
    }
  };
  await Promise.all([
    walk('me/photos?type=uploaded&fields=id', (p) => add(p.id)),
    walk(`me/posts?fields=attachments%7B${kinds},subattachments.limit(100)%7B${kinds}%7D%7D`, (post) => {
      for (const a of post.attachments?.data ?? []) {
        for (const pic of [a, ...(a.subattachments?.data ?? [])]) if (PHOTO_TYPES.has(pic.type)) add(pic.target?.id);
      }
    }),
  ]);
  return seen.size;
}

async function* postPhotos(token, get, start) {
  const key = `access_token=${encodeURIComponent(token)}`;
  const seen = new Set();
  const first = start ? `${start.url}&${key}` : `${GRAPH}me/posts?${POST_FIELDS}&${key}`;
  let here;
  for await (const post of pages(first, get, (url) => (here = url))) {
    const postLink = onFacebook(post.permalink_url);
    for (const a of post.attachments?.data ?? []) {
      for (const pic of [a, ...(a.subattachments?.data ?? [])]) {
        const small = pic.media?.image?.src;
        const photoId = pic.target?.id;
        if (!PHOTO_TYPES.has(pic.type) || !small || !photoId || seen.has(photoId)) continue;
        seen.add(photoId);
        yield {
          // same id as the album import, so a photo is never added twice
          id: `fb:${photoId}`,
          name: post.created_time?.slice(0, 10) ?? photoId,
          link: onFacebook(pic.url) ?? postLink,
          album: null,
          albumLink: null,
          postLink,
          postText: text(post.message),
          taken: post.created_time ?? null,
          source: small,
          at: { part: 'posts', url: bare(here) },
          // posts carry a ~720 px preview; ask for the full photo only when it is really imported
          bigger: async () => {
            const body = await (await get(`${GRAPH}${encodeURIComponent(photoId)}?fields=images&${key}`)).json();
            return pickImage(body.images ?? []) ?? small;
          },
        };
      }
    }
  }
}

// Only what was posted since the last import: both lists run newest first, so each is left
// once a long run of photos is already in the library.
// shortcut: a photo added to an old album behind that run is missed; the full import finds it.
export async function* recent(walk, known, enough = 200, parts = ['uploaded', 'posts']) {
  const seen = new Set();
  for (const part of parts) {
    let old = 0;
    for await (const item of walk(part)) {
      old = known.has(item.id) ? old + 1 : 0;
      if (old >= enough) break;
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      yield item;
    }
  }
}

// What an import walks, given what is remembered from last time:
// nothing = everything; { at } = the rest from there, then what is new; { done } = only what is new.
// New photos come with at: null.
export async function* resume(token, get, from, mark, known, enough = 200) {
  if (!mark?.done) yield* pagePhotos(token, get, from, mark?.at);
  if (!mark) return;
  const parts = from === 'all' ? ['uploaded', 'posts'] : [from];
  for await (const item of recent((part) => pagePhotos(token, get, part), known, enough, parts)) yield { ...item, at: null };
}

// where the full-size picture lives: a Drive file downloads straight away, a Facebook photo opens on its own page
// (we keep only a small copy). null for a photo uploaded by hand: nothing else was kept.
// shortcut: the Drive link needs the file shared by link; otherwise Google asks the visitor to request access.
export function originalLink(photo) {
  const drive = /^drive:([\w-]+)$/.exec(photo.photo_id ?? photo.id ?? '')?.[1];
  if (drive) return { href: `https://drive.google.com/uc?export=download&id=${drive}`, view: `https://drive.google.com/file/d/${drive}/view`, label: 'โหลดภาพต้นฉบับ' };
  const href = facebookLink(photo.fb_link);
  return href ? { href, view: href, label: 'ต้นฉบับใน Facebook ↗' } : null;
}

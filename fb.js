// Photos a Page uploaded, via the official Graph API. Needs a Page access token
// (pages_show_list, pages_read_engagement). The token is never stored or logged.
const START = 'https://graph.facebook.com/me/photos?type=uploaded&fields=id,link,created_time,images,album%7Bname,link%7D&limit=100';

// smallest rendition that is still wide enough to read faces, else the largest one
export function pickImage(images, want = 1600) {
  const bySize = [...images].sort((a, b) => a.width - b.width);
  return (bySize.find((i) => Math.max(i.width, i.height) >= want) ?? bySize.at(-1))?.source;
}

const onFacebook = (url) => (url?.startsWith('https://www.facebook.com/') ? url : null);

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

// Is this a Page token that works, which Page, and until when?
// expires: ms time, 0 = no expiry date, null = Facebook did not say
export async function checkToken(token, get = fetch) {
  const ask = async (path) => {
    const body = await (await get(`https://graph.facebook.com/${path}&access_token=${encodeURIComponent(token)}`)).json();
    if (body.error) throw graphError(body.error);
    return body;
  };
  // only a Page has a category: a personal token must not import someone's own photos
  const me = await ask('me?fields=id,name,category,picture%7Burl%7D');
  if (!me.category) throw graphError({ code: 100, message: 'no category' });
  let expires = null;
  try {
    const { data } = await ask(`debug_token?input_token=${encodeURIComponent(token)}`);
    if (typeof data?.expires_at === 'number') expires = data.expires_at * 1000;
  } catch { /* some apps do not allow this; the connection itself is fine */ }
  const picture = me.picture?.data?.url;
  return { id: me.id, name: me.name, category: me.category, picture: picture?.startsWith('https://') ? picture : null, expires };
}

export async function* pagePhotos(token, get = fetch) {
  let url = `${START}&access_token=${encodeURIComponent(token)}`;
  while (url) {
    // the token travels with the URL: never follow anywhere but Graph
    if (!url.startsWith('https://graph.facebook.com/')) throw new Error('ลิงก์หน้าถัดไปไม่ใช่ของ Facebook');
    const body = await (await get(url)).json();
    if (body.error) throw graphError(body.error);
    for (const p of body.data ?? []) {
      const source = pickImage(p.images ?? []);
      if (!source) continue;
      yield {
        id: `fb:${p.id}`,
        name: p.created_time?.slice(0, 10) ?? p.id,
        link: onFacebook(p.link),
        album: p.album?.name ?? null,
        albumLink: onFacebook(p.album?.link),
        source,
      };
    }
    url = body.paging?.next;
  }
}

// Photos a Page uploaded, via the official Graph API. Needs a Page access token
// (pages_show_list, pages_read_engagement). The token is never stored or logged.
const START = 'https://graph.facebook.com/me/photos?type=uploaded&fields=id,link,created_time,images&limit=100';

// smallest rendition that is still wide enough to read faces, else the largest one
export function pickImage(images, want = 1600) {
  const bySize = [...images].sort((a, b) => a.width - b.width);
  return (bySize.find((i) => Math.max(i.width, i.height) >= want) ?? bySize.at(-1))?.source;
}

export async function* pagePhotos(token, get = fetch) {
  let url = `${START}&access_token=${encodeURIComponent(token)}`;
  while (url) {
    // the token travels with the URL: never follow anywhere but Graph
    if (!url.startsWith('https://graph.facebook.com/')) throw new Error('ลิงก์หน้าถัดไปไม่ใช่ของ Facebook');
    const body = await (await get(url)).json();
    if (body.error) throw new Error(body.error.message);
    for (const p of body.data ?? []) {
      const source = pickImage(p.images ?? []);
      if (!source) continue;
      yield {
        id: `fb:${p.id}`,
        name: p.created_time?.slice(0, 10) ?? p.id,
        link: p.link?.startsWith('https://www.facebook.com/') ? p.link : null,
        source,
      };
    }
    url = body.paging?.next;
  }
}

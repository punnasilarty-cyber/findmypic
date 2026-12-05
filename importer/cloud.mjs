// Supabase as the signed-in admin: Google sign-in in the browser, then the same tables and rules
// as the site. No service_role key, and nothing is written to disk.
import { createServer } from 'node:http';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';

// the address Google sign-in already returns to when the site runs on this computer
const BACK = 'http://localhost:3000/';

async function token(grant, body) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=${grant}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`เข้าสู่ระบบไม่สำเร็จ: ${data.error_description ?? data.msg ?? res.status}`);
  return { access: data.access_token, refresh: data.refresh_token, until: Date.now() + data.expires_in * 1000 };
}

async function signIn() {
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const url = `${SUPABASE_URL}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(BACK)}&code_challenge=${challenge}&code_challenge_method=s256`;
  const code = await new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const query = new URL(req.url, BACK).searchParams;
      const got = query.get('code');
      const why = query.get('error_description');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<meta charset="utf-8"><h1>${got ? 'เข้าสู่ระบบแล้ว กลับไปที่หน้าต่างคำสั่งได้เลย' : 'ยังไม่ได้เข้าสู่ระบบ'}</h1>`);
      if (!got && !why) return;
      clearTimeout(timer);
      server.close();
      server.closeAllConnections();
      if (got) resolve(got);
      else reject(new Error(why));
    });
    const timer = setTimeout(() => {
      server.close();
      reject(new Error('รอเข้าสู่ระบบนานเกิน 5 นาที'));
    }, 300000);
    server.on('error', (e) => reject(e.code === 'EADDRINUSE' ? new Error('พอร์ต 3000 ถูกใช้อยู่ ปิดพรีวิวเว็บในเครื่องก่อน') : e));
    server.listen(3000, 'localhost', () => {
      console.log(`เปิดเบราว์เซอร์ให้เข้าสู่ระบบด้วย Google บัญชีแอดมิน ถ้าไม่เปิด คัดลอกลิงก์นี้:\n${url}\n`);
      // not through a shell, so the & in the address stays part of it
      spawn('rundll32', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore' }).on('error', () => {});
    });
  });
  return token('pkce', { auth_code: code, code_verifier: verifier });
}

export async function connect() {
  let session = await signIn();
  let renewing = null;
  async function call(path, { method = 'GET', body, headers = {}, raw = false } = {}) {
    if (session.until - Date.now() < 300000) {
      renewing ??= token('refresh_token', { refresh_token: session.refresh }).finally(() => (renewing = null));
      session = await renewing;
    }
    const res = await fetch(`${SUPABASE_URL}/${path}`, {
      method,
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access}`, ...(raw ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: raw || body === undefined ? body : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Supabase ${res.status}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }
  const rpc = (name, args = {}) => call(`rest/v1/rpc/${name}`, { method: 'POST', body: args });
  if (!(await rpc('is_staff'))) throw new Error('บัญชีนี้ไม่ได้เป็นแอดมิน');

  // photo id -> whether it already knows its post
  async function known() {
    const all = new Map();
    for (let from = 0; ; from += 1000) {
      const rows = await call(`rest/v1/photos?select=id,post_link&order=id&limit=1000&offset=${from}`);
      for (const r of rows) all.set(r.id, !!r.post_link);
      if (rows.length < 1000) return all;
    }
  }

  const eq = (id) => `id=eq.${encodeURIComponent(id)}`;
  const setPost = (item) => call(`rest/v1/photos?${eq(item.id)}`, { method: 'PATCH', body: { post_link: item.postLink, post_text: item.postText, taken_at: item.taken } });

  async function save({ id, name, link = null, album = null, albumLink = null, postLink = null, postText = null, taken = null }, { faces, thumb }) {
    const path = `${randomUUID()}.jpg`;
    await call(`storage/v1/object/thumbs/${path}`, { method: 'POST', raw: true, body: thumb, headers: { 'Content-Type': 'image/jpeg' } });
    let added = false;
    try {
      await call('rest/v1/photos', { method: 'POST', body: { id, name, fb_link: link, thumb_path: path, album, album_link: albumLink, post_link: postLink, post_text: postText, taken_at: taken } });
      added = true;
      if (faces.length) {
        await call('rest/v1/faces', { method: 'POST', body: faces.map((f) => ({ photo_id: id, embedding512: JSON.stringify(f.d), box: f.box, model: 'arcface-w600k_mbf' })) });
      }
    } catch (error) {
      // take back only what this call put there
      if (added) await call(`rest/v1/photos?${eq(id)}`, { method: 'DELETE' }).catch(() => {});
      await call('storage/v1/object/thumbs', { method: 'DELETE', body: { prefixes: [path] } }).catch(() => {});
      throw error;
    }
  }

  // a few faces the site itself read, to compare ours against
  const siteFaces = () => call('rest/v1/faces?select=photo_id,box,embedding512&model=eq.arcface-w600k_mbf&photo_id=like.fb:*&embedding512=not.is.null&limit=60');

  return { rpc, known, setPost, save, siteFaces };
}

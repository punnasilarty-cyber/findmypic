import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { score } from './match.js?v=e5a4105a';
import { loadFaceReader, readFaces } from './face.js?v=86685642';
import { pagePhotos, checkToken, explain, pageAlbums, missing } from './fb.js?v=93c445d7';
import { filterPhotos, searchesByDay, toCsv } from './library.js?v=8b0ad960';
import { SUPABASE_URL, SUPABASE_KEY, SCHOOL_NAME, SCHOOL_LOGO } from './config.js';
import { countTo, motionOn, burst } from './fx.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};
const status = (text) => ($('status').textContent = text);
const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
const thumbUrl = (path) => sb.storage.from('thumbs').getPublicUrl(path).data.publicUrl;
const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
const date = (t) => (t ? new Date(t).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : '–');

$('school').textContent = SCHOOL_NAME;
if (SCHOOL_LOGO) {
  document.querySelector('.mark').replaceChildren(el('img', { src: SCHOOL_LOGO, alt: '' }));
  document.querySelector('.mark').classList.add('logo');
  document.querySelector('link[rel=icon]').href = SCHOOL_LOGO;
}

// --- pages: #/ #/search #/admin ---
const PAGES = ['', 'search', 'admin'];
// a function declaration, so route() can use it from anywhere in the file
function showTab(name) {
  for (const t of $('tabs').children) t.setAttribute('aria-pressed', t.dataset.tab === name);
  document.querySelectorAll('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== name));
}
function route() {
  let name = location.hash.replace(/^#\/?/, '');
  // users used to be a page of its own; old links open its tab in the admin page
  if (name === 'users') {
    name = 'admin';
    showTab('users');
  }
  // anything else (like a sign-in link's #access_token) shows the home page
  const page = PAGES.includes(name) ? name : '';
  const show = () => {
    document.querySelectorAll('[data-page]').forEach((s) => (s.hidden = s.dataset.page !== page));
    document.querySelectorAll('[data-route]').forEach((a) => a.removeAttribute('aria-current'));
    document.querySelector(`[data-route="${page}"]`)?.setAttribute('aria-current', 'page');
    scrollTo({ top: 0, behavior: 'instant' });
  };
  if (motionOn() && document.startViewTransition) document.startViewTransition(show);
  else show();
  if (page === '') loadStats();
}
// "how it works" scrolls down the home page; it is not a page of its own
$('how-link').onclick = (e) => {
  e.preventDefault();
  $('how').scrollIntoView();
};
addEventListener('hashchange', route);

async function loadStats() {
  const { data } = await sb.rpc('site_stats');
  const s = data?.[0];
  if (!s) return;
  countTo($('stat-photos'), Number(s.photos));
  countTo($('stat-faces'), Number(s.faces));
  $('stat-updated').textContent = date(s.updated_at);
}

// --- face reading ---
// progress for the loading screen (boot.js)
const boot = (percent, text) => dispatchEvent(new CustomEvent('findmypic-boot', { detail: { percent, text } }));

const loadModels = () => loadFaceReader(boot);

async function shrink(source, width, height, max = 1600) {
  const scale = Math.min(1, max / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// --- rendering ---
function figure(photo, hit) {
  const src = thumbUrl(photo.thumb_path);
  const link = el('a', { href: photo.fb_link ?? src, target: '_blank', rel: 'noopener' },
    el('img', { src, alt: photo.name, loading: 'lazy' }));
  const box = hit?.box;
  if (box) {
    // ring around where you are in the photo
    const pad = 0.25;
    const ring = el('span', { className: 'ring' });
    Object.assign(ring.style, {
      left: `${(box[0] - box[2] * pad) * 100}%`, top: `${(box[1] - box[3] * pad) * 100}%`,
      width: `${box[2] * (1 + 2 * pad) * 100}%`, height: `${box[3] * (1 + 2 * pad) * 100}%`,
    });
    link.append(ring);
  }
  const caption = hit ? `ใกล้เคียง ${score(hit.distance)}% · ${photo.name}` : photo.name;
  return el('figure', {}, link, el('figcaption', { textContent: caption }));
}

// a student may ask the school to take a photo down
function askRemoval(photoId) {
  const button = el('button', { className: 'button small', type: 'button', textContent: 'แจ้งลบรูปนี้' });
  button.onclick = async () => {
    const why = prompt('เหตุผลที่ขอให้ลบ (ไม่บังคับ)');
    if (why === null) return;
    button.disabled = true;
    const { error } = await sb.rpc('request_removal', { p: photoId, why: why.trim() || null });
    button.textContent = error ? 'ส่งไม่สำเร็จ' : 'ส่งคำขอแล้ว';
  };
  return el('div', { className: 'tools' }, button);
}

// where a photo came from: the post and what it said, the album, and the photo itself on Facebook
function source(r) {
  const fb = (href) => (href?.startsWith('https://www.facebook.com/') ? href : null);
  const outside = (href, textContent) => el('a', { href, textContent, target: '_blank', rel: 'noopener' });
  const rows = [];
  if (r.taken_at) rows.push(el('p', { textContent: `โพสต์เมื่อ ${new Date(r.taken_at).toLocaleDateString('th-TH', { dateStyle: 'long' })}` }));
  if (r.post_text) rows.push(el('blockquote', { textContent: r.post_text, title: r.post_text }));
  if (fb(r.post_link)) rows.push(outside(r.post_link, 'เปิดโพสต์ที่มีรูปนี้ ↗'));
  if (r.album) rows.push(el('p', {}, 'อัลบั้ม: ', fb(r.album_link) ? outside(r.album_link, r.album) : r.album));
  rows.push(fb(r.fb_link) ? outside(r.fb_link, 'เปิดรูปนี้ใน Facebook ↗') : el('p', { textContent: 'รูปที่โรงเรียนอัปโหลดเอง' }));
  return el('div', { className: 'source' }, ...rows);
}

// rows from find_my_photos: { photo_id, name, fb_link, thumb_path, box, distance, sure }
// plus { album, album_link, post_link, post_text, taken_at } from photo_sources
function renderResults(rows) {
  const card = (r) => {
    const fig = figure(r, r);
    fig.append(source(r), askRemoval(r.photo_id));
    return fig;
  };
  const albums = new Map();
  for (const r of rows) if (r.album) albums.set(r.album, (albums.get(r.album) ?? 0) + 1);
  $('albums').replaceChildren(...[...albums].map(([name, n]) => el('li', { textContent: `${name} · ${n} รูป` })));
  const sure = rows.filter((r) => r.sure);
  const maybe = rows.filter((r) => !r.sure);
  $('results').hidden = false;
  $('sure').replaceChildren(...sure.map(card));
  if (sure.length) {
    countTo($('sure-title'), sure.length, (n) => `พบ ${n} รูป`);
    burst();
  }
  else $('sure-title').textContent = 'ยังไม่พบรูปที่ตรงชัดเจน';
  $('maybe-box').hidden = !maybe.length;
  $('maybe-title').textContent = `อาจจะใช่ (${maybe.length})`;
  $('maybe').replaceChildren(...maybe.map(card));
}

// --- admin: sign in ---
let ready = false;
let isStaff = false;
let me = '';
let library = [];

$('login').onsubmit = async (e) => {
  e.preventDefault();
  $('login-status').textContent = 'กำลังส่ง…';
  // the link may open in a new tab, so remember where to land in storage, not in this page
  localStorage.setItem('findmypic-after-login', 'admin');
  const { error } = await sb.auth.signInWithOtp({
    email: $('email').value.trim(),
    options: { emailRedirectTo: location.origin + location.pathname },
  });
  $('login-status').textContent = error ? error.message.includes('rate limit') ? 'ขอลิงก์ถี่เกินไป รอประมาณหนึ่งชั่วโมง หรือเข้าด้วย Google' : `ส่งไม่สำเร็จ: ${error.message}` : 'ส่งลิงก์ไปที่อีเมลแล้ว เปิดลิงก์บนเครื่องนี้';
};
// asked first: without the provider switched on, Google sign-in lands on a bare error page
$('google').onclick = async () => {
  $('login-status').textContent = 'กำลังไปที่ Google…';
  try {
    const settings = await (await fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_KEY } })).json();
    if (!settings.external?.google) {
      $('login-status').textContent = 'ยังไม่ได้เปิดการเข้าสู่ระบบด้วย Google ในระบบ ใช้ลิงก์ทางอีเมลไปก่อน';
      return;
    }
    localStorage.setItem('findmypic-after-login', 'admin');
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
    if (error) throw error;
  } catch (error) {
    $('login-status').textContent = `เข้าสู่ระบบด้วย Google ไม่สำเร็จ: ${error.message}`;
  }
};
$('logout').onclick = () => {
  disconnect();
  fbState('idle');
  return sb.auth.signOut();
};

async function refreshAdmin(session) {
  isStaff = !!session && !!must(await sb.rpc('is_staff'));
  me = session?.user.email?.toLowerCase() ?? '';
  $('login').hidden = !!session;
  $('signed').hidden = !session;
  document.querySelectorAll('[data-staff]').forEach((n) => (n.hidden = !isStaff));
  $('who').textContent = !session ? ''
    : isStaff ? `เข้าสู่ระบบเป็นแอดมิน: ${me}`
    : `${me} ยังไม่ใช่แอดมิน ให้แอดมินคนอื่นเพิ่มอีเมลนี้ในแท็บผู้ใช้`;
  busy(false);
  if (!isStaff) {
    library = [];
    for (const id of ['library', 'requests', 'closed', 'people', 'kpis', 'days']) $(id).replaceChildren();
    return;
  }
  await loadAdmin();
}
sb.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_IN' && localStorage.getItem('findmypic-after-login')) {
    localStorage.removeItem('findmypic-after-login');
    location.hash = '#/admin';
  }
  // run outside the auth callback: supabase-js warns against awaiting its calls inside it
  setTimeout(() => refreshAdmin(session).catch((error) => ($('who').textContent = error.message)));
});

// --- admin: library ---
async function removePhoto(photo) {
  if (photo.id.startsWith('fb:')) {
    // keep the row hidden so the next sync does not bring it back, but erase its faces (PDPA s.37(3))
    must(await sb.from('photos').update({ hidden: true }).eq('id', photo.id));
    must(await sb.from('faces').delete().eq('photo_id', photo.id));
  } else {
    must(await sb.from('photos').delete().eq('id', photo.id));
    await sb.storage.from('thumbs').remove([photo.thumb_path]);
  }
  $('results').hidden = true;
}

// the server returns at most 1000 rows per request, so read in pages
async function readAll(query) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const page = must(await query().range(from, from + 999));
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

async function loadAdmin() {
  await Promise.all([loadLibrary(), loadRequests(), loadPeople()]);
  await loadOverview();
  $('loaded-at').textContent = `ข้อมูลเมื่อ ${new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}`;
}
$('reload').onclick = () => loadAdmin().catch((error) => ($('loaded-at').textContent = error.message));

for (const tab of $('tabs').children) tab.onclick = () => showTab(tab.dataset.tab);

// --- admin: overview ---
let waitingRequests = 0;
async function loadOverview() {
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const searches = await readAll(() => sb.from('search_log').select('at, hits').gte('at', since).order('at'));
  const shown = library.filter((p) => !p.hidden);
  const newest = shown.reduce((max, p) => (p.indexed_at > max ? p.indexed_at : max), '');
  $('kpis').replaceChildren(...[
    ['รูปที่ค้นได้', shown.length],
    ['ใบหน้าทั้งหมด', shown.reduce((sum, p) => sum + p.faces, 0)],
    ['รูปที่ไม่พบใบหน้า', shown.filter((p) => !p.faces).length],
    ['รูปที่ซ่อนไว้', library.length - shown.length],
    ['คำขอลบรอดู', waitingRequests],
    ['เพิ่มรูปล่าสุด', date(newest)],
  ].map(([label, value]) => el('div', {}, el('dt', { textContent: label }), el('dd', { textContent: value.toLocaleString('th-TH') }))));

  const days = searchesByDay(searches);
  const total = days.reduce((sum, d) => sum + d.total, 0);
  const found = days.reduce((sum, d) => sum + d.found, 0);
  const most = Math.max(1, ...days.map((d) => d.total));
  $('search-note').textContent = total
    ? `ค้นหา ${total} ครั้ง เจอรูป ${found} ครั้ง (${Math.round((found / total) * 100)}%) ระบบเก็บเฉพาะจำนวน ไม่เก็บใบหน้า`
    : 'ยังไม่มีการค้นหาใน 7 วันนี้';
  $('days').replaceChildren(...days.map((d) => {
    const bar = el('span', { className: 'bar' });
    bar.style.width = `${(d.total / most) * 100}%`;
    return el('li', {},
      el('span', { textContent: d.date.toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric' }) }),
      el('span', { className: 'track' }, bar),
      el('b', { textContent: d.total }));
  }));
}

// --- admin: library ---
let showing = 60;
let picked = new Set();
const filtered = () => filterPhotos(library, { q: $('q').value, view: $('view').value, sort: $('sort').value });

async function loadLibrary() {
  const rows = await readAll(() => sb.from('photos')
    .select('id, name, fb_link, thumb_path, hidden, indexed_at, album, album_link, post_link, post_text, taken_at, faces(count)')
    .order('indexed_at', { ascending: false }).order('id'));
  library = rows.map((p) => ({ ...p, faces: p.faces[0]?.count ?? 0 }));
  picked = new Set();
  renderLibrary();
}

function renderSelection() {
  $('remove-selected').hidden = !picked.size;
  $('remove-selected').textContent = `ลบที่เลือก ${picked.size} รูป`;
}

function renderLibrary() {
  const list = filtered();
  $('count').textContent = `พบ ${list.length} รูป`;
  $('more').hidden = list.length <= showing;
  $('library').replaceChildren(...list.slice(0, showing).map((photo) => {
    const fig = figure(photo);
    fig.append(el('p', { className: 'meta', textContent:
      `${photo.album ? `${photo.album} · ` : ''}${photo.faces} ใบหน้า · ${date(photo.indexed_at)} · ${photo.id.startsWith('fb:') ? 'Facebook' : 'อัปโหลด'}` }), source(photo));
    const tools = el('div', { className: 'tools' });
    if (photo.hidden) {
      const back = el('button', { className: 'button small', type: 'button', textContent: 'นำกลับมาแสดง' });
      back.onclick = async () => {
        must(await sb.from('photos').update({ hidden: false }).eq('id', photo.id));
        await loadAdmin();
      };
      tools.append(back);
    } else {
      const box = el('input', { type: 'checkbox', checked: picked.has(photo.id) });
      box.onchange = () => {
        picked[box.checked ? 'add' : 'delete'](photo.id);
        renderSelection();
      };
      const del = el('button', { className: 'button small danger', type: 'button', textContent: 'ลบ' });
      del.onclick = async () => {
        if (!confirm(`ลบ "${photo.name}" ออกจากผลค้นหา?`)) return;
        await removePhoto(photo);
        await loadAdmin();
      };
      tools.append(el('label', { className: 'pick' }, box, 'เลือก'), del);
    }
    fig.append(tools);
    return fig;
  }));
  renderSelection();
}

// a new filter starts again from the top, with nothing selected out of sight
for (const id of ['q', 'view', 'sort']) {
  $(id).oninput = () => {
    showing = 60;
    picked = new Set();
    renderLibrary();
  };
}
$('more').onclick = () => {
  showing += 60;
  renderLibrary();
};

$('remove-selected').onclick = async () => {
  const chosen = library.filter((p) => picked.has(p.id));
  if (!confirm(`ลบ ${chosen.length} รูปออกจากผลค้นหา? รูปที่อัปโหลดเองจะถูกลบถาวร`)) return;
  $('remove-selected').disabled = true;
  try {
    for (const photo of chosen) await removePhoto(photo);
  } catch (error) {
    alert(`ลบได้ไม่ครบ: ${error.message}`);
  }
  $('remove-selected').disabled = false;
  await loadAdmin();
};

$('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([toCsv(filtered())], { type: 'text/csv;charset=utf-8' }));
  el('a', { href: url, download: 'findmypic-photos.csv' }).click();
  URL.revokeObjectURL(url);
};

// --- admin: removal requests ---
async function loadRequests() {
  const columns = 'id, reason, at, photo_id, photos(id, name, thumb_path, fb_link, hidden)';
  const [rows, closed] = await Promise.all([
    sb.from('removal_requests').select(columns).eq('done', false).order('at').then(must),
    sb.from('removal_requests').select(columns).eq('done', true).order('at', { ascending: false }).limit(20).then(must),
  ]);
  waitingRequests = rows.length;
  $('req-count').textContent = rows.length ? `${rows.length} รายการ` : '';
  $('req-badge').hidden = !rows.length;
  $('req-badge').textContent = rows.length;
  const card = (r, ...extra) => el('div', { className: 'item' },
    el('a', { href: r.photos.fb_link ?? thumbUrl(r.photos.thumb_path), target: '_blank', rel: 'noopener' },
      el('img', { src: thumbUrl(r.photos.thumb_path), alt: r.photos.name })),
    el('div', { className: 'grow' },
      el('div', { textContent: r.reason || 'ไม่ได้ระบุเหตุผล' }),
      el('div', { className: 'meta', textContent: `${r.photos.name} · แจ้งเมื่อ ${date(r.at)}` })),
    ...extra);
  const none = (text) => [el('p', { className: 'note', textContent: text })];

  $('requests').replaceChildren(...(rows.length ? rows.map((r) => {
    const done = () => sb.from('removal_requests').update({ done: true }).eq('id', r.id).then(must);
    const remove = el('button', { className: 'button small danger', type: 'button', textContent: 'ลบรูป' });
    remove.onclick = async () => {
      await removePhoto(r.photos);
      await done();
      await loadAdmin();
    };
    const keep = el('button', { className: 'button small', type: 'button', textContent: 'เก็บไว้' });
    keep.onclick = async () => {
      await done();
      await loadAdmin();
    };
    return card(r, remove, keep);
  }) : none('ไม่มีคำขอค้าง')));
  // a deleted upload takes its requests with it, so only hidden or kept photos show here
  $('closed').replaceChildren(...(closed.length
    ? closed.map((r) => card(r, el('span', { className: 'badge wait', textContent: r.photos.hidden ? 'ซ่อนรูปแล้ว' : 'เก็บรูปไว้' })))
    : none('ยังไม่มี')));
}

// --- admin: adding photos ---
// read faces here, then store a thumbnail, the photo row and its faces in Supabase
async function addPhoto({ id, name, link = null, album = null, albumLink = null, postLink = null, postText = null, taken = null }, image) {
  const bitmap = await createImageBitmap(image);
  const canvas = await shrink(bitmap, bitmap.width, bitmap.height);
  const faces = await readFaces(canvas, true);
  const small = await shrink(canvas, canvas.width, canvas.height, 800);
  const blob = await new Promise((ok) => small.toBlob(ok, 'image/jpeg', 0.85));
  const path = `${crypto.randomUUID()}.jpg`;
  must(await sb.storage.from('thumbs').upload(path, blob, { contentType: 'image/jpeg' }));
  try {
    must(await sb.from('photos').insert({ id, name, fb_link: link, thumb_path: path, album, album_link: albumLink, post_link: postLink, post_text: postText, taken_at: taken }));
    if (faces.length) {
      const rows = faces.map((f) => ({ photo_id: id, embedding512: JSON.stringify(f.d), box: f.box, model: 'arcface-w600k_mbf' }));
      const { error } = await sb.from('faces').insert(rows);
      if (error) {
        await sb.from('photos').delete().eq('id', id);
        throw new Error(error.message);
      }
    }
  } catch (error) {
    await sb.storage.from('thumbs').remove([path]);
    throw error;
  }
}

function busy(on) {
  $('files').disabled = on || !ready || !isStaff;
  $('check-button').disabled = $('token').disabled = $('fb-source').disabled = on;
  $('sync-button').disabled = on || !ready || !isStaff || !fbToken;
}

// the token lives in this variable only, until the page is closed or the admin signs out
let fbToken = null;
let stopSync = false;
const PILL = { idle: 'ยังไม่เชื่อมต่อ', checking: 'กำลังตรวจ…', ok: 'เชื่อมต่อสำเร็จ', fail: 'เชื่อมต่อไม่สำเร็จ', expired: 'หมดอายุ' };
function fbState(state, message = '') {
  $('sync').dataset.state = state;
  $('fb-pill').textContent = PILL[state];
  $('fb-message').textContent = message;
}
function expiryText(expires) {
  if (expires === null) return 'Facebook ไม่ได้บอกวันหมดอายุ';
  if (expires === 0) return 'ไม่มีวันหมดอายุ';
  const minutes = Math.round((expires - Date.now()) / 60000);
  const left = minutes >= 2880 ? `${Math.round(minutes / 1440)} วัน` : minutes >= 120 ? `${Math.round(minutes / 60)} ชั่วโมง` : `${Math.max(0, minutes)} นาที`;
  return `${new Date(expires).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })} (อีก ${left})`;
}
const count = (n) => (n === null ? 'Facebook ไม่ได้บอก' : n.toLocaleString('th-TH'));
function showPage(page) {
  $('fb-name').textContent = page.name;
  $('fb-category').textContent = `${page.category} · รหัสเพจ ${page.id}`;
  $('fb-picture').hidden = !page.picture;
  if (page.picture) $('fb-picture').src = page.picture;
  $('fb-about').textContent = page.about;
  $('fb-about').hidden = !page.about;
  $('fb-followers').textContent = count(page.followers);
  $('fb-expiry').textContent = expiryText(page.expires);
  $('fb-data-expiry').textContent = page.dataExpires ? expiryText(page.dataExpires) : 'Facebook ไม่ได้บอก';
  $('fb-app').textContent = page.app ?? 'Facebook ไม่ได้บอก';
  $('fb-checked').textContent = new Date().toLocaleTimeString('th-TH');
  $('fb-link').href = page.link;
  const lacking = missing(page.scopes);
  $('fb-scopes').replaceChildren(...(page.scopes ?? []).concat(lacking).map((scope) =>
    el('li', { className: lacking.includes(scope) ? 'no' : '', textContent: `${lacking.includes(scope) ? 'ขาด' : 'มี'} ${scope}` })));
  $('fb-scopes').hidden = !page.scopes;
  $('fb-albums').textContent = 'กำลังนับ…';
  $('fb-album-list').replaceChildren();
  $('fb-source').value = 'all';
  $('fb-page').hidden = false;
}
async function loadAlbums(token) {
  try {
    const albums = await pageAlbums(token);
    if (token !== fbToken) return;
    $('fb-albums').textContent = `${albums.length} อัลบั้ม · ${count(albums.reduce((n, a) => n + a.count, 0))} รูป`;
    $('fb-album-list').replaceChildren(...albums.map((a) => el('option', { value: a.id, textContent: `${a.name} (${count(a.count)} รูป)` })));
  } catch (error) {
    if (token === fbToken) $('fb-albums').textContent = `อ่านรายการอัลบั้มไม่ได้: ${explain(error).text}`;
  }
}
function disconnect() {
  fbToken = null;
  $('fb-page').hidden = true;
  busy(false);
}

$('token-eye').onclick = () => {
  const show = $('token').type === 'password';
  $('token').type = show ? 'text' : 'password';
  $('token-eye').textContent = show ? 'ซ่อน' : 'แสดง';
  $('token-eye').setAttribute('aria-pressed', show);
};

$('sync').onsubmit = async (e) => {
  e.preventDefault();
  const token = $('token').value.trim();
  if (!token) return fbState('fail', 'วางโทเคนก่อน');
  disconnect();
  $('fb-count').hidden = true;
  $('sync-status').textContent = '';
  fbState('checking');
  $('check-button').disabled = true;
  try {
    const page = await checkToken(token);
    fbToken = token;
    $('token').value = '';
    $('token').placeholder = 'เชื่อมต่อแล้ว วางโทเคนใหม่เพื่อเปลี่ยน';
    showPage(page);
    const lacking = missing(page.scopes);
    fbState('ok', lacking.length ? `โทเคนยังไม่มีสิทธิ์ ${lacking.join(', ')} อาจดึงรูปไม่ได้` : '');
    loadAlbums(token);
  } catch (error) {
    const why = explain(error);
    fbState(why.state, why.text);
  }
  busy(false);
};

$('sync-stop').onclick = () => {
  stopSync = true;
  $('sync-stop').disabled = true;
};
$('sync-button').onclick = async () => {
  if (!fbToken) return;
  busy(true);
  stopSync = false;
  Object.assign($('sync-stop'), { hidden: false, disabled: false });
  $('fb-count').hidden = false;
  const known = new Map(library.map((p) => [p.id, p]));
  const n = { seen: 0, added: 0, skipped: 0, failed: 0 };
  let filled = 0;
  const show = () => Object.entries(n).forEach(([key, v]) => ($(`fb-${key}`).textContent = v));
  show();
  $('sync-status').textContent = 'กำลังขอรายการรูปจากเพจ…';
  let message;
  try {
    for await (const item of pagePhotos(fbToken, fetch, $('fb-source').value)) {
      if (stopSync) break;
      n.seen++;
      const old = known.get(item.id);
      if (old) {
        n.skipped++;
        // photos imported before posts were tracked learn where they were posted
        if (item.postLink && !old.post_link) {
          const { error } = await sb.from('photos').update({ post_link: item.postLink, post_text: item.postText, taken_at: item.taken }).eq('id', item.id);
          if (!error) filled++;
        }
      }
      else {
        $('sync-status').textContent = `กำลังอ่านรูป ${item.album ? `จาก${item.bigger ? '' : 'อัลบั้ม '}${item.album}` : item.name} (${item.name})…`;
        try {
          const res = await fetch(item.bigger ? await item.bigger().catch(() => item.source) : item.source);
          if (!res.ok) throw new Error(`โหลดรูปไม่ได้ (${res.status})`);
          await addPhoto(item, await res.blob());
          n.added++;
        } catch (error) {
          console.error(item.id, error.message);
          n.failed++;
        }
      }
      show();
    }
    message = `${stopSync ? 'หยุดแล้ว' : 'ดึงครบแล้ว'} เพิ่มรูปใหม่ ${n.added} รูป${filled ? ` · เติมข้อมูลโพสต์ให้รูปเดิม ${filled} รูป` : ''}`;
  } catch (error) {
    const why = explain(error);
    fbState(why.state, why.text);
    if (error.code === 190) disconnect();
    message = `ดึงรูปไม่จบ: ${why.text} (เพิ่มไปแล้ว ${n.added} รูป)`;
  }
  $('sync-status').textContent = message;
  $('sync-stop').hidden = true;
  busy(false);
  await loadAdmin();
};

$('files').onchange = async (e) => {
  const files = [...e.target.files];
  const known = new Set(library.map((p) => p.id));
  const failed = [];
  busy(true);
  const bar = $('upload-progress');
  Object.assign(bar, { hidden: false, max: files.length, value: 0 });
  for (const [i, file] of files.entries()) {
    bar.value = i;
    $('upload-status').textContent = `กำลังอ่านและอัปโหลดรูป ${i + 1}/${files.length}…`;
    const id = `file:${file.name}|${file.size}|${file.lastModified}`;
    if (known.has(id)) continue;
    try {
      await addPhoto({ id, name: file.name, album: $('album-name').value.trim() || null }, file);
    } catch (error) {
      console.error(file.name, error);
      failed.push(file.name);
    }
  }
  e.target.value = '';
  busy(false);
  bar.hidden = true;
  $('upload-status').textContent = `เสร็จแล้ว ${files.length - failed.length}/${files.length} รูป (รูปที่เคยเพิ่มแล้วจะข้าม)${failed.length ? ` · อัปโหลดไม่ได้: ${failed.join(', ')}` : ''}`;
  await loadAdmin();
};

// --- users and admins ---
async function loadPeople() {
  const [users, admins] = await Promise.all([
    sb.rpc('list_users').then(must),
    sb.from('admins').select('email, added_by, added_at').order('added_at').then(must),
  ]);
  const seen = new Set(users.map((u) => u.email.toLowerCase()));
  // admins added by email who have not signed in yet
  const waiting = admins.filter((a) => !seen.has(a.email))
    .map((a) => ({ email: a.email, is_admin: true, waiting: true, added_by: a.added_by }));
  const row = (u) => {
    const email = u.email.toLowerCase();
    const kids = [
      el('div', { className: 'grow' },
        el('div', { textContent: email }),
        el('div', { className: 'meta', textContent: u.waiting
          ? `ยังไม่เคยเข้าสู่ระบบ · เพิ่มโดย ${u.added_by ?? '–'}`
          : `เข้าใช้ล่าสุด ${date(u.last_sign_in_at)} · สมัครเมื่อ ${date(u.created_at)}` })),
    ];
    if (u.is_admin) kids.push(el('span', { className: u.waiting ? 'badge wait' : 'badge', textContent: 'แอดมิน' }));
    if (email === me) kids.push(el('span', { className: 'meta', textContent: '(คุณ)' }));
    else {
      const b = el('button', { className: u.is_admin ? 'button small danger' : 'button small', type: 'button',
        textContent: u.is_admin ? 'ถอดแอดมิน' : 'ตั้งเป็นแอดมิน' });
      b.onclick = async () => {
        if (u.is_admin && !confirm(`ถอดสิทธิ์แอดมินของ ${email}?`)) return;
        b.disabled = true;
        try {
          must(u.is_admin
            ? await sb.from('admins').delete().eq('email', email)
            : await sb.from('admins').insert({ email, added_by: me }));
        } catch (error) {
          alert(error.message);
        }
        await loadPeople();
      };
      kids.push(b);
    }
    return el('div', { className: 'item' }, ...kids);
  };
  $('people').replaceChildren(...[...waiting, ...users].map(row));
}

$('add-admin').onsubmit = async (e) => {
  e.preventDefault();
  const email = $('admin-email').value.trim().toLowerCase();
  const { error } = await sb.from('admins').insert({ email, added_by: me });
  $('admin-status').textContent = !error ? `เพิ่ม ${email} เป็นแอดมินแล้ว`
    : error.code === '23505' ? `${email} เป็นแอดมินอยู่แล้ว`
    : `เพิ่มไม่สำเร็จ: ${error.message}`;
  if (!error) $('admin-email').value = '';
  await loadPeople();
};

// --- student: one photo of yourself, read on this device, never uploaded or stored ---
// a photo can always be chosen; its face is read only once consent is ticked
let scanning = false;
let pending = null;
function refreshButton() {
  $('selfie').disabled = scanning;
}
function clearSearch() {
  $('results').hidden = true;
  if ($('shot').src) URL.revokeObjectURL($('shot').src);
  $('shot').removeAttribute('src');
  $('shot').hidden = true;
}
// consent is given afresh each visit, never carried over by the browser restoring the form
$('consent').checked = false;
$('consent').onchange = () => {
  if ($('consent').checked) return tryStart();
  pending = null;
  clearSearch();
  status('เลือกรูปหน้าของคุณ แล้วติ๊กยินยอมเพื่อค้นหา');
};
function pick(file) {
  if (scanning) return;
  clearSearch();
  pending = file;
  $('shot').src = URL.createObjectURL(file);
  $('shot').hidden = false;
  tryStart();
}
function tryStart() {
  $('consent').parentElement.classList.toggle('ask', !!pending && !$('consent').checked);
  if (!pending) {
    if (ready) status('เลือกรูปหน้าของคุณได้เลย');
    return;
  }
  if (!$('consent').checked) return status('ติ๊กยินยอมด้านบน แล้วระบบจะค้นให้ทันที');
  if (!ready) {
    // a failed load keeps its own message and reload button
    if ($('reload-models').hidden) status('กำลังโหลดตัวอ่านใบหน้า จะค้นให้เองเมื่อพร้อม');
    return;
  }
  const file = pending;
  pending = null;
  useFile(file);
}

// only these 512 numbers leave the device, never the image
async function search(descriptor, done) {
  status('กำลังค้นในคลังรูป…');
  const { data, error } = await sb.rpc('find_my_photos_512', { q: JSON.stringify(descriptor) });
  if (error) return status(error.message.includes('too many') ? 'ค้นบ่อยเกินไป รอสักครู่แล้วลองใหม่' : 'ค้นหาไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่');
  // without the sources the photos still show
  const { data: from } = data.length ? await sb.rpc('photo_sources', { ids: data.map((r) => r.photo_id) }) : { data: [] };
  const byId = new Map((from ?? []).map((s) => [s.photo_id, s]));
  renderResults(data.map((r) => ({ ...r, ...byId.get(r.photo_id) })));
  $('results').scrollIntoView();
  status(done);
}

$('selfie').onchange = (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) pick(file);
};
async function useFile(file) {
  clearSearch();
  scanning = true;
  refreshButton();
  $('drop').classList.add('busy');
  status('กำลังอ่านใบหน้าจากรูป…');
  $('shot').src = URL.createObjectURL(file);
  $('shot').hidden = false;
  try {
    const bitmap = await createImageBitmap(file);
    const faces = await readFaces(await shrink(bitmap, bitmap.width, bitmap.height, 1200), false);
    // consent withdrawn while reading: stop here, search nothing
    if ($('shot').hidden) return;
    if (!faces.length) return status('ไม่พบใบหน้าในรูปนี้ ลองรูปที่เห็นหน้าชัดและตรงกว่านี้');
    // several people: use the biggest face, most likely the owner of a selfie
    const face = faces.reduce((a, b) => (b.box[2] * b.box[3] > a.box[2] * a.box[3] ? b : a));
    await search(face.d, faces.length > 1 ? `ค้นเสร็จแล้ว (รูปนี้มี ${faces.length} คน ใช้หน้าที่ใหญ่ที่สุด)` : 'ค้นเสร็จแล้ว');
  } catch (error) {
    console.error(error);
    status('เปิดรูปนี้ไม่ได้ ลองไฟล์ JPG หรือ PNG');
  } finally {
    scanning = false;
    $('drop').classList.remove('busy');
    refreshButton();
  }
}

// the photo box also takes a dropped file
$('drop').ondragover = (e) => {
  e.preventDefault();
  $('drop').classList.add('over');
};
$('drop').ondragleave = () => $('drop').classList.remove('over');
$('drop').ondrop = (e) => {
  e.preventDefault();
  $('drop').classList.remove('over');
  const file = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/'));
  if (!file) return status('วางได้เฉพาะไฟล์รูป');
  pick(file);
};

$('reload-models').onclick = $('reload-reader').onclick = () => location.reload();
route();

const reader = (text) => {
  status(text);
  $('reader-note').textContent = text;
};
// about 27 MB (models and runtime): a slow or dropped connection gets two more tries before giving up
for (let attempt = 1; !ready; attempt++) {
  try {
    await loadModels();
    ready = true;
    boot(100);
    busy(false);
    refreshButton();
    tryStart();
    $('reader-note').textContent = 'ตัวอ่านใบหน้าพร้อมแล้ว เพิ่มรูปได้';
  } catch (error) {
    console.error(error);
    boot(100); // the page's own message and retry take over
    if (attempt >= 3) {
      // the cause is shown, so a screenshot is enough to see what went wrong
      reader(`โหลดตัวอ่านใบหน้าไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่ (${String(error.message || error).slice(0, 120)})`);
      $('reload-models').hidden = $('reload-reader').hidden = false;
      break;
    }
    reader(`โหลดตัวอ่านใบหน้าไม่สำเร็จ กำลังลองใหม่ครั้งที่ ${attempt + 1}…`);
    await new Promise((ok) => setTimeout(ok, 2000 * attempt));
  }
}

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { average, score, addUnique } from './match.js';
import { pagePhotos } from './fb.js';
import { filterPhotos, searchesByDay, toCsv } from './library.js';
import { drawMesh } from './hud.js';
import { SUPABASE_URL, SUPABASE_KEY, SCHOOL_NAME, SCHOOL_LOGO } from './config.js';
import { countTo, motionOn, burst } from './fx.js';

const MODELS = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model';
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
  if (page !== 'search') stopCamera();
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
async function loadModels() {
  const { nets, tf } = faceapi;
  // Brave and some phones block WebGL; tfjs then falls to wasm, whose files we do not ship. CPU is slower but always works.
  if (!(await tf.setBackend('webgl').catch(() => false))) await tf.setBackend('cpu');
  await tf.ready();
  await Promise.all([
    nets.ssdMobilenetv1.loadFromUri(MODELS),
    nets.faceLandmark68Net.loadFromUri(MODELS),
    nets.faceRecognitionNet.loadFromUri(MODELS),
  ]);
}

const detect = (input) => faceapi
  .detectAllFaces(input, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.4, maxResults: 200 }))
  .withFaceLandmarks()
  .withFaceDescriptors();

const round = (v) => Math.round(v * 1000) / 1000;

// Faces as { d: descriptor, box: [x, y, w, h] as 0..1 of the image }. Large photos are also
// read in four overlapping tiles, so small faces at the back of a group shot are found too.
async function readFaces(canvas, tiles = true) {
  const W = canvas.width;
  const H = canvas.height;
  const faces = [];
  const take = (found, ox, oy) => found.forEach(({ descriptor, landmarks, detection: { box } }) =>
    addUnique(faces, { d: Array.from(descriptor), marks: landmarks.positions.map((p) => [(p.x + ox) / W, (p.y + oy) / H]), box: [(box.x + ox) / W, (box.y + oy) / H, box.width / W, box.height / H].map(round) }));
  take(await detect(canvas), 0, 0);
  if (tiles && Math.max(W, H) >= 1000) {
    const tw = Math.round(W * 0.6);
    const th = Math.round(H * 0.6);
    for (const [x, y] of [[0, 0], [W - tw, 0], [0, H - th], [W - tw, H - th]]) {
      const tile = document.createElement('canvas');
      tile.width = tw;
      tile.height = th;
      tile.getContext('2d').drawImage(canvas, x, y, tw, th, 0, 0, tw, th);
      take(await detect(tile), x, y);
    }
  }
  return faces;
}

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

// the album name and the way back to the Page
function source(r) {
  const outside = (href, textContent) => el('a', { href, textContent, target: '_blank', rel: 'noopener' });
  const album = r.album_link?.startsWith('https://www.facebook.com/') ? outside(r.album_link, r.album) : el('span', { textContent: r.album ?? 'ไม่ระบุอัลบั้ม' });
  return el('div', { className: 'source' },
    el('p', {}, 'อัลบั้ม: ', album),
    r.fb_link ? outside(r.fb_link, 'เปิดโพสต์รูปนี้ในเพจ ↗') : el('p', { textContent: 'รูปที่โรงเรียนอัปโหลด' }));
}

// rows from find_my_photos: { photo_id, name, fb_link, thumb_path, box, distance, sure }
// plus { album, album_link } from photo_sources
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
$('logout').onclick = () => sb.auth.signOut();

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
    // keep the row hidden so the next sync does not bring it back
    must(await sb.from('photos').update({ hidden: true }).eq('id', photo.id));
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
    .select('id, name, fb_link, thumb_path, hidden, indexed_at, album, faces(count)')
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
      `${photo.album ? `${photo.album} · ` : ''}${photo.faces} ใบหน้า · ${date(photo.indexed_at)} · ${photo.id.startsWith('fb:') ? 'Facebook' : 'อัปโหลด'}` }));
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
async function addPhoto({ id, name, link = null, album = null, albumLink = null }, image) {
  const bitmap = await createImageBitmap(image);
  const canvas = await shrink(bitmap, bitmap.width, bitmap.height);
  const faces = await readFaces(canvas);
  const small = await shrink(canvas, canvas.width, canvas.height, 800);
  const blob = await new Promise((ok) => small.toBlob(ok, 'image/jpeg', 0.85));
  const path = `${crypto.randomUUID()}.jpg`;
  must(await sb.storage.from('thumbs').upload(path, blob, { contentType: 'image/jpeg' }));
  try {
    must(await sb.from('photos').insert({ id, name, fb_link: link, thumb_path: path, album, album_link: albumLink }));
    if (faces.length) {
      const rows = faces.map((f) => ({ photo_id: id, embedding: JSON.stringify(f.d), box: f.box }));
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
  $('sync-button').disabled = $('files').disabled = on || !ready || !isStaff;
}

$('sync').onsubmit = async (e) => {
  e.preventDefault();
  const token = $('token').value.trim();
  if (!token) return;
  $('token').value = '';
  busy(true);
  const known = new Set(library.map((p) => p.id));
  let added = 0;
  let failed = 0;
  let message;
  try {
    for await (const item of pagePhotos(token)) {
      if (known.has(item.id)) continue;
      $('sync-status').textContent = `กำลังอ่านรูปจากเพจ… เพิ่มแล้ว ${added} รูป`;
      try {
        const res = await fetch(item.source);
        if (!res.ok) throw new Error(`โหลดรูปไม่ได้ (${res.status})`);
        await addPhoto(item, await res.blob());
        added++;
      } catch (error) {
        console.error(item.id, error.message);
        failed++;
      }
    }
    message = `เสร็จแล้ว เพิ่ม ${added} รูป${failed ? ` อ่านไม่ได้ ${failed} รูป` : ''}`;
  } catch (error) {
    message = `ดึงรูปไม่สำเร็จ: ${error.message} (เพิ่มไปแล้ว ${added} รูป)`;
  }
  $('sync-status').textContent = message;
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

// --- student: live selfie only, never uploaded or stored ---
let stream = null;
let watching = 0;
let scanning = false;
// --- what the scanner shows: step 1-4 (5 = all done), a short readout, the ring ---
function hud(phase, text, percent = 0) {
  $('scanner').dataset.phase = phase;
  $('readout').textContent = text;
  $('stage').style.setProperty('--p', percent);
}
// the 128 numbers that are searched, as bars: this, and no picture, is what gets sent
$('signature').append(...Array.from({ length: 128 }, () => el('i')));
function signature(d) {
  $('signature-box').hidden = !d;
  [...$('signature').children].forEach((bar, i) => {
    bar.style.transform = `scaleY(${d ? Math.max(0.08, Math.min(1, Math.abs(d[i]) / 0.3)) : 0.08})`;
    bar.classList.toggle('minus', !!d && d[i] < 0);
  });
}
// real readings only: landmark points found and frames used
function tele(marks, frames = '') {
  $('tele-points').textContent = marks ? `${marks.length} จุด` : '';
  $('tele-frames').textContent = frames;
}
function clearShot() {
  signature(null);
  tele(null);
  if ($('shot').src) URL.revokeObjectURL($('shot').src);
  $('shot').removeAttribute('src');
  $('shot').hidden = true;
  drawMesh($('mesh'), null);
  $('stage').classList.remove('still');
}
function stopCamera() {
  clearShot();
  watching++;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  $('video').hidden = true;
  $('guide').hidden = true;
  $('stage').classList.remove('live', 'lock');
  $('find').textContent = 'เปิดกล้อง';
}

// draw the detected face on the mirrored, cover-fitted video
function showGuide(box) {
  const video = $('video');
  const guide = $('guide');
  guide.hidden = !box;
  if (!box) return;
  const S = $('stage').clientWidth;
  const T = $('stage').clientHeight;
  const k = Math.max(S / video.videoWidth, T / video.videoHeight);
  const ox = (S - video.videoWidth * k) / 2;
  const oy = (T - video.videoHeight * k) / 2;
  Object.assign(guide.style, {
    left: `${S - (ox + (box.x + box.width) * k)}px`, top: `${oy + box.y * k}px`,
    width: `${box.width * k}px`, height: `${box.height * k}px`,
  });
}

// watch the camera; once one face is close and steady for a moment, scan by itself
async function watch() {
  const id = ++watching;
  const video = $('video');
  let steady = 0;
  while (id === watching) {
    if (!scanning && video.readyState >= 2) {
      const found = await faceapi.detectAllFaces(video, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 })).withFaceLandmarks();
      if (id !== watching) return;
      const box = found.length === 1 ? found[0].detection.box : null;
      const { videoWidth: vw, videoHeight: vh } = video;
      drawMesh($('mesh'), box && found[0].landmarks.positions.map((p) => [p.x / vw, p.y / vh]), vw, vh, { mirror: true });
      hud(2, box ? 'ล็อกใบหน้าแล้ว' : 'กำลังหาใบหน้า');
      tele(box && found[0].landmarks.positions);
      const close = box && box.width / video.videoWidth >= 0.2;
      showGuide(box);
      $('stage').classList.toggle('lock', !!close);
      steady = close ? steady + 1 : 0;
      status(!found.length ? 'มองกล้อง ให้เห็นหน้าชัด ๆ'
        : found.length > 1 ? 'ให้อยู่ในกล้องคนเดียว'
        : !close ? 'ขยับเข้าใกล้อีกนิด'
        : 'นิ่งไว้ กำลังจะสแกน…');
      if (steady >= 3) return scan();
    }
    await new Promise((ok) => setTimeout(ok, 250));
  }
}

// several frames averaged: one blink or blur does not decide the result
async function scan() {
  if (scanning || !stream) return;
  scanning = true;
  $('find').disabled = true;
  $('stage').classList.add('busy');
  status('กำลังสแกนใบหน้า…');
  try {
    const video = $('video');
    const reads = [];
    for (let i = 0; i < 5; i++) {
      const faces = await readFaces(await shrink(video, video.videoWidth, video.videoHeight, 640), false);
      if (!stream) return;
      if (faces.length === 1) {
        reads.push(faces[0].d);
        drawMesh($('mesh'), faces[0].marks, video.videoWidth, video.videoHeight, { mirror: true });
      }
      hud(3, `วิเคราะห์ ${(i + 1) * 20}%`, (i + 1) * 20);
      tele(faces[0]?.marks, `เฟรม ${i + 1}/5`);
      await new Promise((ok) => setTimeout(ok, 120));
    }
    if (reads.length < 2) {
      status('อ่านหน้าไม่ชัด ลองที่สว่างขึ้นและมองตรง');
      watch();
      return;
    }
    stopCamera();
    await search(average(reads));
  } finally {
    scanning = false;
    $('stage').classList.remove('busy');
    refreshButton();
  }
}

// only these 128 numbers leave the device, never the image
async function search(descriptor, done = 'ค้นเสร็จแล้ว') {
  status('กำลังค้นในคลังรูป…');
  hud(4, 'กำลังค้นคลังรูป', 100);
  signature(descriptor);
  const { data, error } = await sb.rpc('find_my_photos', { q: JSON.stringify(descriptor) });
  if (error) {
    hud(4, 'ค้นไม่สำเร็จ');
    status(error.message.includes('too many') ? 'ค้นบ่อยเกินไป รอสักครู่แล้วลองใหม่' : 'ค้นหาไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่');
    return;
  }
  // without the sources the photos still show
  const { data: from } = data.length ? await sb.rpc('photo_sources', { ids: data.map((r) => r.photo_id) }) : { data: [] };
  const byId = new Map((from ?? []).map((s) => [s.photo_id, s]));
  hud(5, data.length ? `เจอ ${data.length} รูป` : 'ยังไม่เจอรูป', 100);
  renderResults(data.map((r) => ({ ...r, ...byId.get(r.photo_id) })));
  $('results').scrollIntoView();
  status(done);
}

// a photo from the device instead of the camera; read here, never uploaded
$('selfie').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  stopCamera();
  $('results').hidden = true;
  scanning = true;
  refreshButton();
  $('stage').classList.add('busy');
  status('กำลังอ่านใบหน้าจากรูป…');
  $('shot').src = URL.createObjectURL(file);
  $('shot').hidden = false;
  $('stage').classList.add('still');
  hud(3, 'วิเคราะห์รูป', 30);
  try {
    const bitmap = await createImageBitmap(file);
    const faces = await readFaces(await shrink(bitmap, bitmap.width, bitmap.height, 1200), false);
    // consent withdrawn or the page left while reading: stop here, search nothing
    if ($('shot').hidden) return;
    if (!faces.length) {
      hud(2, 'ไม่พบใบหน้า');
      return status('ไม่พบใบหน้าในรูปนี้ ลองรูปที่เห็นหน้าชัดและตรงกว่านี้');
    }
    // several people: use the biggest face, most likely the owner of a selfie
    const face = faces.reduce((a, b) => (b.box[2] * b.box[3] > a.box[2] * a.box[3] ? b : a));
    drawMesh($('mesh'), face.marks, bitmap.width, bitmap.height, { fit: 'contain' });
    tele(face.marks);
    await search(face.d, faces.length > 1 ? `ค้นเสร็จแล้ว (รูปนี้มี ${faces.length} คน ใช้หน้าที่ใหญ่ที่สุด)` : 'ค้นเสร็จแล้ว');
  } catch (error) {
    console.error(error);
    status('เปิดรูปนี้ไม่ได้ ลองไฟล์ JPG หรือ PNG');
  } finally {
    scanning = false;
    $('stage').classList.remove('busy');
    refreshButton();
  }
};

function refreshButton() {
  $('find').disabled = $('selfie').disabled = !ready || scanning || !$('consent').checked;
}
// consent is given afresh each visit, never carried over by the browser restoring the form
$('consent').checked = false;
$('consent').onchange = () => {
  if (!$('consent').checked) {
    stopCamera();
    $('results').hidden = true;
  }
  hud($('consent').checked ? 2 : 1, $('consent').checked ? 'พร้อมสแกน' : 'รอเริ่มสแกน');
  if (ready) status($('consent').checked ? 'กดเปิดกล้อง หรือเลือกรูปจากเครื่อง' : 'เปิดสวิตช์ยินยอมเพื่อเริ่ม');
  refreshButton();
};

// the idle frame is a big shortcut: open the camera, or point at the consent switch
$('stage').onclick = () => {
  if ($('stage').matches('.live, .still, .busy')) return;
  if (!$('find').disabled) return $('find').click();
  if ($('consent').checked) return;
  $('consent').scrollIntoView({ block: 'center', behavior: 'smooth' });
  $('consent').focus({ preventScroll: true });
};

$('find').onclick = async () => {
  $('find').disabled = true;
  try {
    if (!stream) {
      clearShot();
      $('results').hidden = true;
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
      if (!$('consent').checked || location.hash !== '#/search') return stopCamera();
      $('video').srcObject = stream;
      $('video').hidden = false;
      $('stage').classList.add('live');
      await $('video').play();
      $('stage').scrollIntoView({ block: 'center' });
      $('find').textContent = 'สแกนเลย';
      status('มองกล้อง ระบบจะสแกนเองเมื่อเห็นหน้าชัด');
      watch();
      return;
    }
    await scan();
  } catch (error) {
    console.error(error);
    stopCamera();
    status(error.name === 'NotFoundError'
      ? 'ไม่พบกล้องในเครื่องนี้ ต่อเว็บแคมแล้วลองใหม่'
      : 'ใช้กล้องไม่ได้ ตรวจว่าอนุญาตกล้องแล้ว และเปิดผ่าน localhost หรือ https');
  } finally {
    if (!scanning) refreshButton();
  }
};

$('reload-models').onclick = $('reload-reader').onclick = () => location.reload();
route();

const reader = (text) => {
  status(text);
  $('reader-note').textContent = text;
};
// about 13 MB from a CDN: a slow or dropped connection gets two more tries before giving up
for (let attempt = 1; !ready; attempt++) {
  try {
    await loadModels();
    ready = true;
    busy(false);
    refreshButton();
    status($('consent').checked ? 'พร้อมแล้ว กดเปิดกล้อง หรือเลือกรูปจากเครื่อง' : 'พร้อมแล้ว เปิดสวิตช์ยินยอมเพื่อเริ่ม');
    $('reader-note').textContent = 'ตัวอ่านใบหน้าพร้อมแล้ว เพิ่มรูปได้';
  } catch (error) {
    console.error(error);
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

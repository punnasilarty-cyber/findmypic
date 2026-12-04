import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { average, score, addUnique } from './match.js';
import { pagePhotos } from './fb.js';
import { SUPABASE_URL, SUPABASE_KEY, SCHOOL_NAME, SCHOOL_LOGO } from './config.js';
import { countTo, motionOn } from './fx.js';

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

// --- pages: #/ #/search #/admin #/users ---
const PAGES = ['', 'search', 'admin', 'users'];
function route() {
  const name = location.hash.replace(/^#\/?/, '');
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
  if (page === 'users' && isStaff) loadPeople();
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
  const { nets } = faceapi;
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
  const take = (found, ox, oy) => found.forEach(({ descriptor, detection: { box } }) =>
    addUnique(faces, { d: Array.from(descriptor), box: [(box.x + ox) / W, (box.y + oy) / H, box.width / W, box.height / H].map(round) }));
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

// rows from find_my_photos: { photo_id, name, fb_link, thumb_path, box, distance, sure }
function renderResults(rows) {
  const card = (r) => {
    const fig = figure(r, r);
    fig.append(askRemoval(r.photo_id));
    return fig;
  };
  const sure = rows.filter((r) => r.sure);
  const maybe = rows.filter((r) => !r.sure);
  $('results').hidden = false;
  $('sure').replaceChildren(...sure.map(card));
  if (sure.length) countTo($('sure-title'), sure.length, (n) => `พบ ${n} รูป`);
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
  $('login-status').textContent = error ? `ส่งไม่สำเร็จ: ${error.message}` : 'ส่งลิงก์ไปที่อีเมลแล้ว เปิดลิงก์บนเครื่องนี้';
};
$('logout').onclick = () => sb.auth.signOut();

async function refreshAdmin(session) {
  isStaff = !!session && !!must(await sb.rpc('is_staff'));
  me = session?.user.email?.toLowerCase() ?? '';
  $('login').hidden = !!session;
  $('signed').hidden = !session;
  document.querySelectorAll('[data-staff]').forEach((n) => (n.hidden = !isStaff));
  $('add-admin').hidden = !isStaff;
  $('users-note').hidden = isStaff;
  $('who').textContent = !session ? ''
    : isStaff ? `เข้าสู่ระบบเป็นแอดมิน: ${me}`
    : `${me} ยังไม่ใช่แอดมิน ให้แอดมินคนอื่นเพิ่มอีเมลนี้ในเมนูผู้ใช้`;
  busy(false);
  if (!isStaff) {
    $('library').replaceChildren();
    $('requests').replaceChildren();
    $('people').replaceChildren();
    return;
  }
  if (location.hash === '#/users') loadPeople();
  await Promise.all([loadLibrary(), loadRequests()]);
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

let showing = 60;
async function loadLibrary() {
  // the server returns at most 1000 rows per request, so read in pages
  library = [];
  for (let from = 0; ; from += 1000) {
    const page = must(await sb.from('photos').select('id, name, fb_link, thumb_path, hidden')
      .order('indexed_at', { ascending: false }).range(from, from + 999));
    library.push(...page);
    if (page.length < 1000) break;
  }
  const shown = library.filter((p) => !p.hidden);
  $('count').textContent = `${shown.length} รูป`;
  $('more').hidden = shown.length <= showing;
  $('library').replaceChildren(...shown.slice(0, showing).map((photo) => {
    const fig = figure(photo);
    const del = el('button', { className: 'button small danger', type: 'button', textContent: 'ลบ' });
    del.onclick = async () => {
      if (!confirm(`ลบ "${photo.name}" ออกจากผลค้นหา?`)) return;
      await removePhoto(photo);
      await Promise.all([loadLibrary(), loadRequests()]);
    };
    fig.append(el('div', { className: 'tools' }, del));
    return fig;
  }));
}

$('more').onclick = () => {
  showing += 60;
  loadLibrary();
};

// --- admin: removal requests ---
async function loadRequests() {
  const rows = must(await sb.from('removal_requests')
    .select('id, reason, at, photo_id, photos(id, name, thumb_path, fb_link)')
    .eq('done', false).order('at'));
  $('req-count').textContent = rows.length ? `${rows.length} รายการรอดู` : '';
  if (!rows.length) return $('requests').replaceChildren(el('p', { className: 'note', textContent: 'ไม่มีคำขอค้าง' }));
  $('requests').replaceChildren(...rows.map((r) => {
    const done = () => sb.from('removal_requests').update({ done: true }).eq('id', r.id).then(must);
    const remove = el('button', { className: 'button small danger', type: 'button', textContent: 'ลบรูป' });
    remove.onclick = async () => {
      await done();
      await removePhoto(r.photos);
      await Promise.all([loadLibrary(), loadRequests()]);
    };
    const keep = el('button', { className: 'button small', type: 'button', textContent: 'เก็บไว้' });
    keep.onclick = async () => {
      await done();
      await loadRequests();
    };
    return el('div', { className: 'item' },
      el('a', { href: r.photos.fb_link ?? thumbUrl(r.photos.thumb_path), target: '_blank', rel: 'noopener' },
        el('img', { src: thumbUrl(r.photos.thumb_path), alt: r.photos.name })),
      el('div', { className: 'grow' },
        el('div', { textContent: r.reason || 'ไม่ได้ระบุเหตุผล' }),
        el('div', { className: 'meta', textContent: `${r.photos.name} · แจ้งเมื่อ ${date(r.at)}` })),
      remove, keep);
  }));
}

// --- admin: adding photos ---
// read faces here, then store a thumbnail, the photo row and its faces in Supabase
async function addPhoto({ id, name, link = null }, image) {
  const bitmap = await createImageBitmap(image);
  const canvas = await shrink(bitmap, bitmap.width, bitmap.height);
  const faces = await readFaces(canvas);
  const small = await shrink(canvas, canvas.width, canvas.height, 800);
  const blob = await new Promise((ok) => small.toBlob(ok, 'image/jpeg', 0.85));
  const path = `${crypto.randomUUID()}.jpg`;
  must(await sb.storage.from('thumbs').upload(path, blob, { contentType: 'image/jpeg' }));
  try {
    must(await sb.from('photos').insert({ id, name, fb_link: link, thumb_path: path }));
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
  await loadLibrary();
};

$('files').onchange = async (e) => {
  const files = [...e.target.files];
  const known = new Set(library.map((p) => p.id));
  const failed = [];
  busy(true);
  for (const [i, file] of files.entries()) {
    $('upload-status').textContent = `กำลังอ่านและอัปโหลดรูป ${i + 1}/${files.length}…`;
    const id = `file:${file.name}|${file.size}|${file.lastModified}`;
    if (known.has(id)) continue;
    try {
      await addPhoto({ id, name: file.name }, file);
    } catch (error) {
      console.error(file.name, error);
      failed.push(file.name);
    }
  }
  e.target.value = '';
  busy(false);
  $('upload-status').textContent = `เสร็จแล้ว${failed.length ? ` · อัปโหลดไม่ได้: ${failed.join(', ')}` : ''}`;
  await loadLibrary();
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
function stopCamera() {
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
      const found = await faceapi.detectAllFaces(video, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 }));
      if (id !== watching) return;
      const box = found.length === 1 ? found[0].box : null;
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
      if (faces.length === 1) reads.push(faces[0].d);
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
  const { data, error } = await sb.rpc('find_my_photos', { q: JSON.stringify(descriptor) });
  if (error) {
    status(error.message.includes('too many') ? 'ค้นบ่อยเกินไป รอสักครู่แล้วลองใหม่' : 'ค้นหาไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่');
    return;
  }
  renderResults(data);
  $('results').scrollIntoView();
  status(done);
}

// a photo from the device instead of the camera; read here, never uploaded
$('selfie').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  stopCamera();
  scanning = true;
  refreshButton();
  $('stage').classList.add('busy');
  status('กำลังอ่านใบหน้าจากรูป…');
  try {
    const bitmap = await createImageBitmap(file);
    const faces = await readFaces(await shrink(bitmap, bitmap.width, bitmap.height, 1200), false);
    if (!faces.length) return status('ไม่พบใบหน้าในรูปนี้ ลองรูปที่เห็นหน้าชัดและตรงกว่านี้');
    // several people: use the biggest face, most likely the owner of a selfie
    const face = faces.reduce((a, b) => (b.box[2] * b.box[3] > a.box[2] * a.box[3] ? b : a));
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
$('consent').onchange = () => {
  if (!$('consent').checked) stopCamera();
  if (ready) status($('consent').checked ? 'กดเปิดกล้อง หรือเลือกรูปจากเครื่อง' : 'ติ๊กยินยอมเพื่อเริ่ม');
  refreshButton();
};

$('find').onclick = async () => {
  $('find').disabled = true;
  try {
    if (!stream) {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
      if (!$('consent').checked || location.hash !== '#/search') return stopCamera();
      $('video').srcObject = stream;
      $('video').hidden = false;
      $('stage').classList.add('live');
      await $('video').play();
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

route();

try {
  await loadModels();
  ready = true;
  busy(false);
  refreshButton();
  status('พร้อมแล้ว ติ๊กยินยอมเพื่อเริ่ม');
} catch (error) {
  console.error(error);
  status('โหลดตัวอ่านใบหน้าไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วรีเฟรช');
}

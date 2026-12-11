import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { score, combineSelfies } from './match.js?v=196151de';
import { loadFaceReader, readFaces, useGpu, ORT } from './face.js?v=5d7b4c55';
import { readFacesFast, readers, stopReaders, READ_AHEAD } from './readers.js?v=d591e0fe';
import { resume, checkToken, explain, pageAlbums, missing, countPhotos, facebookLink, originalLink } from './fb.js?v=4425b471';
import { filterPhotos, searchesByDay, toCsv, origin, groupCounts, months, filterResults, dedupe, inAppBrowser, wrapped, feedbackBuckets, notMeSummary, space, megabytes, ahead, byDay, zip, readPages, shareBatch, fingerprint, samePicture, sameFaces } from './library.js?v=00bfe045';
import { SUPABASE_URL, SUPABASE_KEY, SCHOOL_NAME, SCHOOL_LOGO } from './config.js';
import { countTo, motionOn, burst } from './fx.js';
import { boxInFrame, zoomAt } from './hud.js?v=2f8b21fe';
import { SCOPE, folderId, drivePhotos, driveBlob, DOWNLOAD_LIMIT, explainDrive } from './drive.js?v=625c617b';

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

// --- pages: #/ #/search #/help #/admin ---
const PAGES = ['', 'search', 'help', 'support', 'admin'];
// a function declaration, so route() can use it from anywhere in the file
function showTab(name) {
  for (const t of $('tabs').children) t.setAttribute('aria-pressed', t.dataset.tab === name);
  document.querySelectorAll('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== name));
}
function route() {
  let name = location.hash.replace(/^#\/?/, '');
  // a sign-in that failed comes back as #error=…&error_description=…
  if (/(^|&)error_description=/.test(name)) {
    const why = new URLSearchParams(name);
    loginSay(`เข้าสู่ระบบไม่สำเร็จ: ${why.get('error_description')}`, true);
    history.replaceState(null, '', '#/admin');
    name = 'admin';
  }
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
  if (page === '' || page === 'search') loadStats();
  if ((page === 'search' || page === 'admin') && !readerStarted) {
    readerStarted = true;
    startReader();
  }
  // one sign-in card, shown on whichever page needs it
  const slot = document.querySelector(`[data-login-slot="${page}"]`);
  if (slot) {
    slot.append($('login'));
    const search = page === 'search';
    $('login-title').textContent = search ? 'เข้าสู่ระบบก่อนค้นหารูป' : 'เข้าสู่ระบบสำหรับแอดมิน';
    $('login-why').textContent = search
      ? 'ใช้บัญชีของโรงเรียน เพื่อให้แต่ละคนค้นได้เฉพาะรูปของตัวเอง · รูปหน้าของคุณยังอ่านในเครื่อง ไม่ถูกอัปโหลด'
      : 'สำหรับครูและแอดมินที่ดูแลรูปกิจกรรม';
  }
}
addEventListener('hashchange', route);

async function loadStats() {
  const { data } = await sb.rpc('site_stats');
  const s = data?.[0];
  if (!s) return;
  // count when the numbers scroll into view, not while they are still below the fold
  new IntersectionObserver(([e], seen) => {
    if (!e.isIntersecting) return;
    seen.disconnect();
    countTo($('stat-photos'), Number(s.photos), undefined, 1800);
    countTo($('stat-faces'), Number(s.faces), undefined, 1800);
  }, { threshold: 0.4 }).observe($('stat-photos').closest('.stats'));
  const latest = s.latest_post ?? s.updated_at;
  $('stat-updated').textContent = date(latest);
  $('fresh').hidden = !latest;
  $('fresh').textContent = `คลังรูปอัปเดตถึงโพสต์วันที่ ${new Date(latest).toLocaleDateString('th-TH', { dateStyle: 'long' })} · ${Number(s.photos).toLocaleString('th-TH')} รูป`;
}

// accounts that have signed in, and which one this visitor is
async function loadUsers() {
  const { data } = await sb.rpc('user_stats');
  const s = data?.[0];
  if (!s) return;
  const n = (x) => Number(x).toLocaleString('th-TH');
  const mine = s.mine ? `คุณเป็นบัญชีที่ ${n(s.mine)}` : '';
  $('stat-users').textContent = n(s.users);
  $('users-line').textContent = mine;
  $('users-line').hidden = !mine;
  $('me-rank').textContent = mine && `${mine} จาก ${n(s.users)}`;
}

// counted once a day per browser; local previews only read the number
async function loadVisits() {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' });
  const counting = location.hostname !== 'localhost' && localStorage.getItem('findmypic-visit') !== today;
  const { data, error } = await sb.rpc('site_visit', { counting });
  if (error) return;
  if (counting) localStorage.setItem('findmypic-visit', today);
  $('stat-visits').textContent = Number(data).toLocaleString('th-TH');
}
loadVisits().catch(console.error);

// --- face reading ---
// progress for the loading screen (boot.js)
const boot = (percent, text) => dispatchEvent(new CustomEvent('findmypic-boot', { detail: { percent, text } }));

// about 27 MB and a heavy start on the main thread: only the pages that read faces ask for it (see route), so the
// home animation and the loading screen never wait for it or stutter under it
let readerStarted = false;
const loadModels = () => loadFaceReader((percent, text) => {
  boot(percent, text);
  if (text && !ready) status(text);
});

async function shrink(source, width, height, max = 1600) {
  const scale = Math.min(1, max / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// --- rendering ---
// ring around where you are in the photo, a little bigger than the face
function placeRing(ring, box, pad = 0.08) {
  Object.assign(ring.style, {
    left: `${(box[0] - box[2] * pad) * 100}%`, top: `${(box[1] - box[3] * pad) * 100}%`,
    width: `${box[2] * (1 + 2 * pad) * 100}%`, height: `${box[3] * (1 + 2 * pad) * 100}%`,
  });
  return ring;
}
function figure(photo, hit) {
  const src = thumbUrl(photo.thumb_path);
  const link = el('a', { href: facebookLink(photo.fb_link) ?? src, target: '_blank', rel: 'noopener' },
    el('img', { src, alt: photo.name, loading: 'lazy', decoding: 'async' }));
  if (hit?.box) {
    // the card crops the photo to 4:3, so the ring waits for the photo's real shape
    const img = link.firstChild;
    img.onload = () => link.append(placeRing(el('span', { className: 'ring' }), boxInFrame(hit.box, img.naturalWidth, img.naturalHeight)));
  }
  const caption = hit ? `ใกล้เคียง ${score(hit.distance)}% · ${photo.name}` : photo.name;
  return el('figure', {}, link, el('figcaption', { textContent: caption }));
}

// a student may ask the school to take a photo down
async function askRemoval(photoId, button) {
  const why = prompt('เหตุผลที่ขอให้ลบ (ไม่บังคับ)');
  if (why === null) return;
  button.disabled = true;
  const { error } = await sb.rpc('request_removal', { p: photoId, why: why.trim() || null });
  button.textContent = error ? 'ส่งไม่สำเร็จ' : 'ส่งคำขอแล้ว';
}

// the site cannot see transfers; this is only the visitor saying so, and nothing is recorded
$('thanks-go').onclick = () => {
  $('thanks-go').hidden = true;
  $('thanks-card').hidden = false;
  $('thanks-card').scrollIntoView({ block: 'center' });
  burst();
};

// a note to the admins; the server takes it only from signed-in people
$('say-open').onclick = async () => {
  const signed = !!(await sb.auth.getSession()).data.session;
  $('say-text').disabled = $('say-send').disabled = !signed;
  $('say-status').textContent = signed ? '' : 'เข้าสู่ระบบที่หน้า "ค้นหาใบหน้า" ก่อน จึงจะส่งได้';
  $('say').showModal();
};
$('say-close').onclick = () => $('say').close();
// from the results: the note starts with what the search found, in plain sight so it can be deleted
$('rate-open').onclick = async () => {
  await $('say-open').onclick();
  const box = $('say-text');
  if (!box.value || /^\(ค้นเจอ \d+ รูป\) $/.test(box.value)) box.value = `(ค้นเจอ ${found.filter((r) => r.sure).length} รูป) `;
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
};
$('say-form').onsubmit = async (event) => {
  event.preventDefault();
  const message = $('say-text').value.trim();
  if (!message) return;
  $('say-send').disabled = true;
  $('say-status').textContent = 'กำลังส่ง…';
  const { data, error } = await sb.rpc('send_feedback', { message });
  const sent = !error && data;
  if (sent) $('say-text').value = '';
  $('say-status').textContent = error ? 'ส่งไม่สำเร็จ ลองใหม่อีกครั้ง' : sent ? 'ส่งแล้ว ขอบคุณครับ' : 'วันนี้ส่งครบ 5 ข้อความแล้ว';
  $('say-send').disabled = false;
};

// where a photo came from: the post and what it said, the album, and the photo itself on Facebook
function source(r) {
  const outside = (href, textContent) => el('a', { href: facebookLink(href), textContent, target: '_blank', rel: 'noopener' });
  const rows = [];
  if (r.taken_at) rows.push(el('p', { textContent: `โพสต์เมื่อ ${new Date(r.taken_at).toLocaleDateString('th-TH', { dateStyle: 'long' })}` }));
  if (r.post_text) rows.push(el('blockquote', { textContent: r.post_text, title: r.post_text }));
  if (facebookLink(r.post_link)) rows.push(outside(r.post_link, 'เปิดโพสต์ที่มีรูปนี้ ↗'));
  if (r.album) rows.push(el('p', {}, 'อัลบั้ม: ', facebookLink(r.album_link) ? outside(r.album_link, r.album) : r.album));
  const full = originalLink(r);
  if (facebookLink(r.fb_link)) rows.push(outside(r.fb_link, 'เปิดรูปนี้ใน Facebook ↗'));
  else if (full) rows.push(el('a', { href: full.view, textContent: 'เปิดรูปนี้ใน Drive ↗', target: '_blank', rel: 'noopener' }));
  else rows.push(el('p', { textContent: 'รูปที่โรงเรียนอัปโหลดเอง' }));
  return el('div', { className: 'source' }, ...rows);
}

// rows from find_my_photos: { photo_id, name, fb_link, thumb_path, box, distance, sure }
// plus { album, album_link, post_link, post_text, taken_at } from photo_sources
let found = [];
// photos ticked for the zip; and what the button takes when nothing is ticked
let chosen = new Set();
let surest = [];
// photos the person said are theirs (their faces widen the next search), and ones they said are not
const confirmed = new Set();
const rejected = new Set();
// "not me" is remembered on this device for this account, so the photo does not come back in the next search
let notMeKey = '';
const saveNotMe = () => localStorage.setItem(notMeKey, JSON.stringify([...rejected].slice(-500)));
function loadNotMe(userId) {
  notMeKey = `findmypic-notme:${userId ?? ''}`;
  rejected.clear();
  try { for (const id of JSON.parse(localStorage.getItem(notMeKey) ?? '[]')) rejected.add(id); } catch { /* a broken value is the same as none */ }
}
// the rows of the last search before "not me" took any out, so they can be brought back without searching again
let lastRows = [];
function notMeButton() {
  $('notme-undo').hidden = !rejected.size;
  $('notme-undo').textContent = `แสดงรูปที่เอาออก (${rejected.size})`;
}
const KIND = { album: 'อัลบั้ม: ', post: 'โพสต์: ', fb: '', upload: '' };
const monthName = (key) => (key ? new Date(`${key}-01T00:00:00`).toLocaleDateString('th-TH', { month: 'long', year: 'numeric' }) : 'ไม่ทราบวันที่');
function renderResults(rows) {
  found = rows;
  chosen = new Set();
  $('zip-note').textContent = '';
  const option = (value, textContent) => el('option', { value, textContent });
  $('rf-group').replaceChildren(option('', `ทุกที่มา (${rows.length})`),
    ...groupCounts(rows).map((g) => option(g.key, `${KIND[g.kind]}${g.label} (${g.photos})`)));
  $('rf-month').replaceChildren(option('', 'ทุกช่วงเวลา'), ...months(rows).map((m) => option(m.key, `${monthName(m.key)} (${m.n})`)));
  $('result-filter').hidden = rows.length < 2;
  showResults(true);
}
function showResults(first = false) {
  const rows = filterResults(found, { group: $('rf-group').value, month: $('rf-month').value });
  const sure = rows.filter((r) => r.sure);
  const maybe = rows.filter((r) => !r.sure);
  // the card is the picture; the post, "not me" and removal are in the viewer it opens
  const card = (list) => (r, i) => {
    const fig = figure(r, r);
    // a plain click opens the viewer; ctrl/middle click still opens Facebook in a new tab
    fig.querySelector('a').onclick = (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      e.preventDefault();
      openViewer(list, i);
    };
    // small tiles: the number alone; the viewer says it in words
    Object.assign(fig.querySelector('figcaption'), { textContent: `${score(r.distance)}%`, title: 'ความใกล้เคียง' });
    const box = el('input', { type: 'checkbox', checked: chosen.has(r.photo_id), ariaLabel: 'เลือกรูปนี้' });
    box.onchange = () => {
      chosen[box.checked ? 'add' : 'delete'](r.photo_id);
      zipLabel();
    };
    fig.append(el('label', { className: 'take', title: 'ติ๊กรูปที่เป็นคุณ เพื่อค้นเพิ่มหรือดาวน์โหลด' }, box));
    return fig;
  };
  // sections in the order shown; the viewer walks the same order
  const sections = (list) => {
    const groups = byDay(list.map((r) => ({ ...r, id: r.photo_id })));
    const order = groups.flatMap((g) => g.photos);
    let i = 0;
    return groups.map((g) => el('section', {},
      el('div', { className: 'day-head' },
        el('h3', { textContent: g.day ? new Date(`${g.day}T00:00:00`).toLocaleDateString('th-TH', { dateStyle: 'long' }) : 'ไม่ทราบวันที่โพสต์' }),
        el('span', { textContent: `${g.album} · ${g.photos.length} รูป` })),
      el('div', { className: 'grid found' }, ...g.photos.map((r) => card(order)(r, i++)))));
  };
  surest = sure;
  zipLabel();
  notMeButton();
  $('results').hidden = false;
  $('memories-open').hidden = $('share-go').hidden = !found.length;
  $('loose-hint').hidden = searchedAt === 'loose' || found.filter((r) => r.sure).length >= 3;
  $('sure').replaceChildren(...sections(sure));
  if (first && sure.length) {
    countTo($('sure-title'), sure.length, (n) => `พบ ${n} รูป`);
    burst();
  } else $('sure-title').textContent = sure.length ? `พบ ${sure.length} รูป` : found.some((r) => r.sure) ? 'ไม่มีรูปที่ใช่แน่ในตัวกรองนี้' : 'ยังไม่พบรูปที่ตรงชัดเจน';
  $('maybe-box').hidden = !maybe.length;
  // nothing sure at all: say what to try, and how far the archive reaches
  const none = !found.some((r) => r.sure);
  $('advice').hidden = !none;
  $('how-cards').hidden = $('match-note').hidden = !found.length;
  const upTo = $('stat-updated').textContent.trim();
  $('advice-upto').textContent = /\d/.test(upTo) ? ` ตอนนี้คลังมีโพสต์ถึง ${upTo}` : '';
  $('maybe-title').textContent = `อาจจะใช่ (${maybe.length})`;
  $('maybe').replaceChildren(...sections(maybe));
  $('rf-count').textContent = rows.length === found.length ? '' : `แสดง ${rows.length} จาก ${found.length} รูป`;
}
$('rf-group').onchange = $('rf-month').onchange = () => showResults();
$('notme-undo').onclick = () => {
  rejected.clear();
  saveNotMe();
  notMeButton();
  if (!lastRows.length) return status('ตั้งไว้แล้ว ค้นใหม่อีกครั้งเพื่อเห็นรูปเหล่านั้น');
  renderResults(dedupe(lastRows));
  status('แสดงรูปที่เอาออกกลับมาแล้ว');
};

const toZip = () => (chosen.size ? found.filter((r) => chosen.has(r.photo_id)) : surest);
function zipLabel() {
  const n = toZip().length;
  $('zip-go').hidden = !n;
  $('zip-go').textContent = chosen.size ? `ดาวน์โหลดที่เลือก ${n} รูป (.zip)` : `ดาวน์โหลดทั้งหมด ${n} รูป (.zip)`;
  phoneLabel();
  $('more-go').hidden = !chosen.size;
  $('more-go').textContent = `ใช่ฉัน ${chosen.size} รูป ค้นเพิ่ม`;
}
$('more-go').onclick = async () => {
  if (!lastQuery || scanning) return;
  const ticked = new Set(chosen);
  const before = new Set(found.map((r) => r.photo_id));
  for (const id of ticked) confirmed.add(id);
  $('more-go').disabled = true;
  const ok = await search(lastQuery, '', searchedAt);
  $('more-go').disabled = false;
  if (!ok) return;
  // the ticks stay, so the same photos can still be downloaded
  chosen = ticked;
  showResults();
  const more = found.filter((r) => !before.has(r.photo_id)).length;
  status(more ? `เจอเพิ่ม ${more} รูป ดูในผลด้านล่าง` : 'ไม่เจอรูปเพิ่มจากที่ติ๊ก ลองติ๊กรูปมุมอื่นของคุณ');
};
// the full-size Facebook photo, through the "original" function; null = only our small copy is to be had
const originals = new Map();
// paused 2026-12-11: true turns it on again (needs the "original" function deployed, its FB_PAGE_TOKEN, and the privacy.html line)
let originalsOff = true; // also set when not set up or the Facebook token ran out: stop asking until the next visit
function originalUrl(r) {
  const id = r.photo_id ?? r.id;
  if (originalsOff || !id?.startsWith('fb:')) return Promise.resolve(null);
  if (!originals.has(id)) {
    originals.set(id, sb.functions.invoke('original', { body: { id } }).then(({ data, error }) => {
      if (error) originalsOff = true;
      return data?.url ?? null;
    }));
  }
  return originals.get(id);
}
async function photoBlob(r) {
  const url = await originalUrl(r);
  const big = url && (await fetch(url).catch(() => null));
  const res = big?.ok ? big : await fetch(thumbUrl(r.thumb_path));
  if (!res.ok) throw new Error(res.status);
  return res.blob();
}
const photoFile = async (r, i) => {
  const blob = await photoBlob(r);
  const name = `findmypic-${String(i + 1).padStart(3, '0')}-${r.name}`.replace(/\.jpe?g$/i, '').replace(/[\\/:*?"<>|\s]+/g, '-');
  return { name: `${name}.jpg`, bytes: new Uint8Array(await blob.arrayBuffer()) };
};

// straight into the phone's share sheet, so nobody has to unpack a zip
const toPhone = matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] });
let shared = { key: '', done: 0, files: null };
function phoneLabel() {
  const rows = toZip();
  const key = rows.map((r) => r.photo_id).join();
  if (key !== shared.key) shared = { key, done: 0, files: null };
  $('phone-go').hidden = !toPhone || !rows.length;
  $('phone-go').textContent = shareBatch(rows.length, shared.done).label;
}
$('phone-go').onclick = async () => {
  const rows = toZip();
  const state = shared;
  const { from, to } = shareBatch(rows.length, state.done);
  $('phone-go').disabled = true;
  try {
    if (!state.files) {
      $('zip-note').textContent = 'กำลังเตรียมรูป…';
      state.files = await Promise.all(rows.slice(from, to).map(async (r, i) => {
        const f = await photoFile(r, from + i);
        return new File([f.bytes], f.name, { type: 'image/jpeg' });
      }));
    }
    await navigator.share({ files: state.files });
    state.done = to;
    state.files = null;
    $('zip-note').textContent = to < rows.length ? `ส่งแล้ว ${to} จาก ${rows.length} รูป กดอีกครั้งเพื่อทำชุดถัดไป` : `ส่งครบ ${rows.length} รูปแล้ว`;
  } catch (error) {
    // a slow download uses up the tap the share sheet needs; the files are kept for the next tap
    if (error.name === 'NotAllowedError' && state.files) $('zip-note').textContent = 'รูปพร้อมแล้ว กดปุ่มอีกครั้ง';
    else if (error.name === 'AbortError') $('zip-note').textContent = '';
    else {
      console.error(error.message);
      $('zip-note').textContent = 'ส่งเข้ามือถือไม่ได้ ใช้ปุ่มดาวน์โหลด .zip แทน';
    }
  }
  $('phone-go').disabled = false;
  phoneLabel();
};

$('zip-go').onclick = async () => {
  const rows = toZip();
  const files = [];
  $('zip-go').disabled = true;
  for (const [i, r] of rows.entries()) {
    $('zip-note').textContent = `กำลังรวมรูป ${i + 1}/${rows.length}…`;
    try {
      files.push(await photoFile(r, i));
    } catch (error) {
      console.error(r.photo_id, error.message);
    }
  }
  if (files.length) {
    const url = URL.createObjectURL(new Blob(zip(files), { type: 'application/zip' }));
    el('a', { href: url, download: 'findmypic-photos.zip' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  const lost = rows.length - files.length;
  $('zip-note').textContent = files.length ? `บันทึกแล้ว ${files.length} รูป${lost ? ` · โหลดไม่ได้ ${lost} รูป` : ''}` : 'โหลดรูปไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่';
  $('zip-go').disabled = false;
};

// --- who is searching ---
let canSearch = false;
async function refreshSearcher(session) {
  if (session === undefined) ({ data: { session } } = await sb.auth.getSession());
  const email = session?.user.email?.toLowerCase() ?? '';
  if (notMeKey !== `findmypic-notme:${session?.user.id ?? ''}`) loadNotMe(session?.user.id);
  canSearch = !!session && (await sb.rpc('can_search')).data === true;
  $('finder-body').hidden = !canSearch;
  $('no-access').hidden = !session || canSearch;
  $('na-email').textContent = email;
  $('me-email').textContent = email;
  $('me-avatar').textContent = email.slice(0, 1).toUpperCase();
  if (!canSearch) {
    pending = null;
    clearSearch();
  }
}
$('me-logout').onclick = $('na-logout').onclick = () => $('logout').onclick();

// Google refuses sign-in inside LINE, Facebook and Instagram; offer the way out
const inApp = inAppBrowser(navigator.userAgent);
if (inApp) {
  $('inapp').hidden = false;
  $('inapp-name').textContent = inApp;
  const url = new URL(location.href);
  if (inApp === 'LINE') {
    url.searchParams.set('openExternalBrowser', '1');
    $('inapp-open').href = url.href;
  } else if (/Android/i.test(navigator.userAgent)) {
    $('inapp-open').href = `intent://${url.host}${url.pathname}${url.search}${url.hash}#Intent;scheme=https;package=com.android.chrome;end`;
  } else $('inapp-open').hidden = true;
}
$('inapp-copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    $('inapp-copy').textContent = 'คัดลอกแล้ว ไปวางใน Safari หรือ Chrome';
  } catch {
    prompt('คัดลอกลิงก์นี้ไปเปิดในเบราว์เซอร์', location.href);
  }
};

// "this is not me": it leaves your results and helps tune the thresholds; no face is sent
async function notMe(r) {
  const { error } = await sb.rpc('not_me', { p: r.photo_id, d: r.distance, s: r.sure, strictness: searchedAt });
  if (error) {
    status(error.message.includes('too many') ? 'วันนี้ตอบครบ 100 รูปแล้ว พรุ่งนี้ตอบต่อได้' : 'ส่งไม่สำเร็จ ลองใหม่อีกครั้ง');
    return false;
  }
  rejected.add(r.photo_id);
  saveNotMe();
  confirmed.delete(r.photo_id);
  chosen.delete(r.photo_id);
  found = found.filter((x) => x.photo_id !== r.photo_id);
  showResults();
  status('ขอบคุณ เอารูปนี้ออกแล้ว และจะไม่โผล่ในการค้นครั้งหน้า · กด "แสดงรูปที่เอาออก" ถ้ากดผิด');
  return true;
}

// --- memories: a summary of your results, drawn as an image you can keep ---
const thaiMonth = (key, style = 'short') => new Date(`${key}-01T00:00:00`).toLocaleDateString('th-TH', { month: style, year: 'numeric' });
const thaiDay = (t) => new Date(t).toLocaleDateString('th-TH', { dateStyle: 'medium' });
let memory = null;
function openMemories() {
  memory = wrapped(found);
  const w = memory;
  const facts = [
    ['รูปที่ใช่แน่', w.sure],
    ['กิจกรรมที่มีเรา', w.activities],
    ['เดือนที่มีรูปมากสุด', w.busiest ? `${thaiMonth(w.busiest.month, 'long')} · ${w.busiest.n} รูป` : '–'],
    ['กิจกรรมที่เจอบ่อยสุด', w.top ? `${w.top.label} · ${w.top.photos} รูป` : '–'],
  ];
  $('mem-grid').replaceChildren(...facts.map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: typeof v === 'number' ? v.toLocaleString('th-TH') : v }))));
  const most = Math.max(1, ...w.months.map((m) => m.n));
  $('mem-timeline').replaceChildren(...w.months.slice(-12).map((m, i) => {
    const bar = el('span', { className: 'mem-bar', title: `${thaiMonth(m.month)} · ${m.n} รูป` });
    bar.style.setProperty('--h', `${Math.max(8, (m.n / most) * 100)}%`);
    bar.style.setProperty('--i', i);
    return el('div', { className: 'mem-col' }, bar, el('small', { textContent: thaiMonth(m.month).replace(/\s?\d{4}$/, '') }));
  }));
  $('mem-timeline').hidden = !w.months.length;
  $('mem-foot').textContent = w.first ? `ตั้งแต่ ${thaiDay(w.first)} ถึง ${thaiDay(w.last)}` : 'ยังไม่ทราบวันที่ของรูป';
  $('memories').showModal();
  if (motionOn()) countTo($('mem-total'), w.total, (n) => n.toLocaleString('th-TH'));
  else $('mem-total').textContent = w.total.toLocaleString('th-TH');
}
$('memories-open').onclick = openMemories;

// only the site's address is shared, never a photo or a result
$('share-go').onclick = async () => {
  const url = location.origin + location.pathname;
  try {
    if (navigator.share) return await navigator.share({ title: 'FindMyPic', text: 'หารูปกิจกรรมของตัวเองในคลังรูปโรงเรียน', url });
    await navigator.clipboard.writeText(url);
    $('share-go').textContent = 'คัดลอกลิงก์แล้ว';
  } catch (error) {
    // closing the share sheet is not a failure
    if (error.name !== 'AbortError') $('share-go').textContent = url;
  }
};
$('noface-retry').onclick = () => $('upload-open').click();
$('memories-close').onclick = () => $('memories').close();
$('memories').onclick = (e) => {
  if (e.target === $('memories')) $('memories').close();
};
// a 1080 × 1350 card in the site's black and yellow, made on this device
$('memories-save').onclick = async () => {
  const w = memory;
  if (!w) return;
  await document.fonts.ready;
  const c = el('canvas', { width: 1080, height: 1350 });
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 1080, 1350);
  sky.addColorStop(0, '#15131c');
  sky.addColorStop(1, '#2a2410');
  g.fillStyle = sky;
  g.fillRect(0, 0, 1080, 1350);
  for (let i = 0; i < 140; i++) {
    g.fillStyle = `rgba(255, 244, 200, ${0.15 + ((i * 37) % 60) / 100})`;
    g.beginPath();
    g.arc((i * 241) % 1080, (i * 137) % 1350, (i % 3) + 0.6, 0, Math.PI * 2);
    g.fill();
  }
  const font = (size, weight = 700) => `${weight} ${size}px Seed, system-ui, sans-serif`;
  g.textAlign = 'center';
  g.fillStyle = '#f7c600';
  g.font = font(34, 400);
  g.fillText('FindMyPic · ความทรงจำของฉัน', 540, 150);
  g.fillStyle = '#ffffff';
  g.font = font(260);
  g.fillText(w.total.toLocaleString('th-TH'), 540, 440);
  g.font = font(48, 400);
  g.fillText('รูปกิจกรรมที่มีฉัน', 540, 520);
  const rows = [
    ['ใช่แน่', `${w.sure.toLocaleString('th-TH')} รูป`],
    ['กิจกรรม', `${w.activities.toLocaleString('th-TH')} กิจกรรม`],
    ['เดือนที่มีรูปมากสุด', w.busiest ? thaiMonth(w.busiest.month, 'long') : '–'],
    ['เจอบ่อยสุด', w.top ? w.top.label : '–'],
  ];
  g.textAlign = 'left';
  rows.forEach(([k, v], i) => {
    const y = 660 + i * 120;
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.beginPath();
    g.roundRect(120, y - 70, 840, 100, 24);
    g.fill();
    g.fillStyle = '#c9c9ce';
    g.font = font(32, 400);
    g.fillText(k, 160, y - 10);
    g.fillStyle = '#ffffff';
    g.font = font(38);
    g.textAlign = 'right';
    g.fillText(v.length > 26 ? `${v.slice(0, 25)}…` : v, 920, y - 8);
    g.textAlign = 'left';
  });
  g.textAlign = 'center';
  g.fillStyle = '#f7c600';
  g.font = font(30, 400);
  g.fillText(w.first ? `${thaiDay(w.first)} – ${thaiDay(w.last)}` : SCHOOL_NAME, 540, 1200);
  g.fillStyle = '#8f8d96';
  g.font = font(26, 400);
  g.fillText(SCHOOL_NAME, 540, 1260);
  c.toBlob((blob) => {
    const a = el('a', { href: URL.createObjectURL(blob), download: 'findmypic-memories.png' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
};

// --- full-screen viewer for search results ---
let viewing = [];
let at = 0;
let sharpen;
function openViewer(list, i) {
  viewing = list;
  showPhoto(i);
  if (!$('viewer').open) $('viewer').showModal();
}
function showPhoto(i) {
  at = Math.max(0, Math.min(viewing.length - 1, i));
  const r = viewing[at];
  resetZoom();
  // the admin library opens here too: no match, so nothing about "me"
  $('viewer-ring').hidden = $('viewer-yes').hidden = $('viewer-notme').hidden = $('viewer-remove').hidden = r.distance == null;
  yesLabel(r);
  const full = originalLink(r);
  $('viewer-original').hidden = !full;
  if (full) Object.assign($('viewer-original'), { href: full.href, textContent: full.label });
  Object.assign($('viewer-remove'), { textContent: 'แจ้งลบรูปนี้', disabled: false });
  // an <img> keeps showing the old photo until the new one arrives: hide it so the new ring never sits on it
  const img = $('viewer-img');
  $('viewer-photo').classList.add('loading');
  $('viewer-photo').classList.remove('failed');
  img.onload = () => $('viewer-photo').classList.remove('loading');
  img.onerror = () => $('viewer-photo').classList.replace('loading', 'failed'); // no ring without a photo
  img.src = thumbUrl(r.thumb_path);
  img.alt = r.name;
  const save = $('viewer-download');
  save.textContent = 'บันทึกรูปย่อ';
  save.classList.remove('primary');
  // the small copy shows at once; wait a moment so flipping fast does not ask for every photo passed by
  clearTimeout(sharpen);
  sharpen = setTimeout(async () => {
    const url = await originalUrl(r);
    if (!url || viewing[at] !== r) return;
    $('viewer-original').hidden = true;
    save.textContent = 'โหลดภาพต้นฉบับ';
    save.classList.add('primary');
    const big = new Image();
    big.onload = () => viewing[at] === r && (img.src = url);
    big.src = url;
  }, 300);
  for (const next of [viewing[at - 1], viewing[at + 1]]) if (next) new Image().src = thumbUrl(next.thumb_path);
  if (r.box) placeRing($('viewer-box'), r.box);
  $('viewer-box').hidden = !r.box || !ringsOn;
  $('viewer-count').textContent = `รูป ${at + 1} จาก ${viewing.length}`;
  $('viewer-prev').disabled = at === 0;
  $('viewer-next').disabled = at === viewing.length - 1;
  $('viewer-info').replaceChildren(
    el('p', { className: 'viewer-score', textContent: r.distance == null ? r.name : `ใกล้เคียง ${score(r.distance)}% · ${r.sure ? 'ใช่แน่' : 'อาจจะใช่'}` }),
    source(r));
}
// "this is me": the same tick as the corner of the card, so it feeds the zip and "search for more"
function yesLabel(r) {
  const on = chosen.has(r.photo_id);
  Object.assign($('viewer-yes'), { textContent: on ? '✓ ใช่รูปเรา' : 'ใช่รูปเรา' });
  $('viewer-yes').setAttribute('aria-pressed', on);
}
$('viewer-yes').onclick = () => {
  const r = viewing[at];
  const on = !chosen.has(r.photo_id);
  chosen[on ? 'add' : 'delete'](r.photo_id);
  // a missing function or a full daily limit must not break the tick; the answer is only for statistics
  if (on) sb.rpc('answer_match', { p: r.photo_id, d: r.distance, s: r.sure, strictness: searchedAt, a: 'yes' }).then(({ error }) => error && console.warn('answer_match', error.message));
  zipLabel();
  yesLabel(r);
};
// the corner ticks on the cards follow what was ticked in the viewer
$('viewer').addEventListener('close', () => { if (!$('results').hidden) showResults(); });
$('viewer-notme').onclick = async () => {
  const r = viewing[at];
  $('viewer-notme').disabled = true;
  const ok = await notMe(r);
  $('viewer-notme').disabled = false;
  if (!ok) return;
  viewing = viewing.filter((x) => x !== r);
  if (viewing.length) showPhoto(at);
  else $('viewer').close();
};
$('viewer-remove').onclick = () => askRemoval(viewing[at].photo_id, $('viewer-remove'));
$('viewer-prev').onclick = () => showPhoto(at - 1);
$('viewer-next').onclick = () => showPhoto(at + 1);
$('viewer-close').onclick = () => $('viewer').close();
// one switch for the ring on the result cards and in the viewer, remembered on this device
let ringsOn = localStorage.getItem('findmypic-rings') !== 'off';
function showRings() {
  $('rings').textContent = $('viewer-ring').textContent = `วงหน้า: ${ringsOn ? 'เปิด' : 'ปิด'}`;
  $('results').classList.toggle('no-rings', !ringsOn);
  for (const id of ['rings', 'viewer-ring']) $(id).setAttribute('aria-pressed', ringsOn);
  $('viewer-box').hidden = !ringsOn || !viewing[at]?.box;
}
showRings();
$('rings').onclick = $('viewer-ring').onclick = () => {
  ringsOn = !ringsOn;
  localStorage.setItem('findmypic-rings', ringsOn ? 'on' : 'off');
  showRings();
};
// --- zoom: buttons, wheel, pinch, double tap; drag to move once zoomed ---
let view = { s: 1, x: 0, y: 0 };
function setView(next) {
  view = next;
  const photo = $('viewer-photo');
  photo.style.transform = view.s === 1 ? '' : `translate(${view.x}px, ${view.y}px) scale(${view.s})`;
  photo.style.setProperty('--z', view.s);
  $('viewer-stage').classList.toggle('zoomed', view.s > 1);
  $('viewer-out').disabled = view.s === 1;
  $('viewer-in').disabled = view.s === 4;
}
const resetZoom = () => setView({ s: 1, x: 0, y: 0 });
// to = a screen point to keep still (the middle of the photo when not given)
function zoom(factor, to, move = { x: 0, y: 0 }) {
  const photo = $('viewer-photo');
  const box = photo.getBoundingClientRect();
  const cx = box.left + box.width / 2 - view.x;
  const cy = box.top + box.height / 2 - view.y;
  const next = zoomAt({ ...view, x: view.x + move.x, y: view.y + move.y }, factor, to ? to.x - cx : view.x, to ? to.y - cy : view.y,
    { w: photo.offsetWidth, h: photo.offsetHeight, vw: $('viewer-stage').clientWidth, vh: $('viewer-stage').clientHeight });
  setView(next);
}
$('viewer-in').onclick = () => zoom(1.5);
$('viewer-out').onclick = () => zoom(1 / 1.5);
$('viewer-stage').addEventListener('wheel', (e) => {
  e.preventDefault();
  zoom(Math.exp(-e.deltaY * 0.002), { x: e.clientX, y: e.clientY });
}, { passive: false });

const fingers = new Map();
let startX = 0;
let moved = false;
let tapped = null;
// a drag that ends outside the photo must not count as a click on the backdrop
$('viewer').onclick = (e) => {
  if (!moved && (e.target === $('viewer') || e.target === $('viewer-stage'))) $('viewer').close();
};
$('viewer').onkeydown = (e) => {
  if (e.key === 'ArrowLeft') showPhoto(at - 1);
  if (e.key === 'ArrowRight') showPhoto(at + 1);
  if (e.key === '+' || e.key === '=') zoom(1.5);
  if (e.key === '-') zoom(1 / 1.5);
};
$('viewer-stage').onpointerdown = (e) => {
  if (e.target.closest('button')) return;
  if (!fingers.size) {
    moved = false;
    startX = e.clientX;
  } else moved = true;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  // capture only on the photo: capturing a press on the backdrop would change what gets clicked
  if ($('viewer-photo').contains(e.target)) e.target.setPointerCapture(e.pointerId);
};
$('viewer-stage').onpointermove = (e) => {
  const was = fingers.get(e.pointerId);
  if (!was) return;
  const now = { x: e.clientX, y: e.clientY };
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  fingers.set(e.pointerId, now);
  if (Math.hypot(now.x - was.x, now.y - was.y) > 3) moved = true;
  const move = { x: now.x - was.x, y: now.y - was.y };
  if (other) {
    const apart = (a) => Math.hypot(a.x - other.x, a.y - other.y) || 1;
    zoom(apart(now) / apart(was), { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 }, { x: move.x / 2, y: move.y / 2 });
  } else if (view.s > 1) zoom(1, null, move);
};
$('viewer-stage').onpointerup = $('viewer-stage').onpointercancel = (e) => {
  if (!fingers.delete(e.pointerId) || fingers.size || e.type === 'pointercancel') return;
  if (moved) {
    // swiping turns the page only when the photo is not zoomed
    const dx = e.clientX - startX;
    if (view.s === 1 && Math.abs(dx) > 50) showPhoto(at + (dx < 0 ? 1 : -1));
    return;
  }
  if (!$('viewer-photo').contains(e.target)) return;
  if (tapped && e.timeStamp - tapped.t < 300 && Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) < 30) {
    tapped = null;
    if (view.s > 1) resetZoom();
    else zoom(2.5, { x: e.clientX, y: e.clientY });
  } else tapped = { t: e.timeStamp, x: e.clientX, y: e.clientY };
};
$('viewer').onclose = () => fingers.clear();
// the image lives on another origin, so a plain <a download> would only open it
$('viewer-download').onclick = async () => {
  const r = viewing[at];
  const button = $('viewer-download');
  button.disabled = true;
  try {
    const blob = await photoBlob(r);
    const a = el('a', { href: URL.createObjectURL(blob), download: `findmypic-${r.name}.jpg`.replace(/[\\/:*?"<>|\s]+/g, '-') });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch {
    open(thumbUrl(r.thumb_path), '_blank', 'noopener');
  }
  button.disabled = false;
};

// --- admin: sign in ---
let ready = false;
// Google Drive: the admin's read-only access, kept for this tab only (sessionStorage), about an hour
const DRIVE_KEY = 'findmypic-drive';
let isStaff = false;
let me = '';
let library = [];

// the page to come back to after signing in
const here = () => (location.hash.includes('search') ? 'search' : 'admin');
function loginSay(text, bad = false) {
  $('login-status').textContent = text;
  $('login-status').classList.toggle('bad', bad);
}
// asked first: without the provider switched on, Google sign-in lands on a bare error page
$('google').onclick = async () => {
  $('google').disabled = true;
  loginSay('กำลังไปที่ Google…');
  try {
    const settings = await (await fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_KEY } })).json();
    if (!settings.external?.google) {
      loginSay('ยังไม่ได้เปิดการเข้าสู่ระบบด้วย Google แจ้งครูที่ดูแลระบบ', true);
    } else {
      localStorage.setItem('findmypic-after-login', here());
      const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
      if (error) throw error;
      return;
    }
  } catch (error) {
    loginSay(`เข้าสู่ระบบด้วย Google ไม่สำเร็จ: ${error.message}`, true);
  }
  $('google').disabled = false;
};
$('recheck').onclick = async () => {
  $('recheck').disabled = true;
  const { data } = await sb.auth.getSession();
  await refreshAdmin(data.session).catch((error) => ($('role').textContent = error.message));
  $('recheck').disabled = false;
};
$('logout').onclick = () => {
  forgetToken();
  sessionStorage.removeItem(DRIVE_KEY);
  sessionStorage.removeItem(`${DRIVE_KEY}-want`);
  fbState('idle');
  return sb.auth.signOut();
};

async function refreshAdmin(session) {
  isStaff = !!session && !!must(await sb.rpc('is_staff'));
  me = session?.user.email?.toLowerCase() ?? '';
  $('login').hidden = !!session;
  $('signed').hidden = !session;
  document.querySelectorAll('[data-staff]').forEach((n) => (n.hidden = !isStaff));
  $('who').textContent = me;
  $('avatar').textContent = me.slice(0, 1).toUpperCase();
  $('role').textContent = !session ? '' : isStaff ? 'แอดมิน' : 'ยังไม่ได้เป็นแอดมิน';
  $('ns-email').textContent = me;
  $('not-staff').hidden = !session || isStaff;
  if (session) {
    $('google').disabled = false;
    loginSay('');
  }
  busy(false);
  if (!isStaff) {
    forgetToken();
    fbState('idle');
    library = [];
    for (const id of ['library', 'requests', 'closed', 'people', 'kpis', 'days', 'kinds', 'top-groups', 'access-list', 'feedback-bars', 'notes']) $(id).replaceChildren();
    return;
  }
  restoreToken();
  await loadAdmin();
}
sb.auth.onAuthStateChange((event, session) => {
  const to = localStorage.getItem('findmypic-after-login');
  if (event === 'SIGNED_IN' && to) {
    localStorage.removeItem('findmypic-after-login');
    location.hash = `#/${to === 'search' ? 'search' : 'admin'}`;
  }
  // run outside the auth callback: supabase-js warns against awaiting its calls inside it
  setTimeout(() => {
    keepDriveAccess(session);
    refreshAdmin(session).catch((error) => ($('role').textContent = error.message));
    refreshSearcher(session).catch(console.error);
    loadUsers().catch(console.error);
  });
});

// --- admin: library ---
async function removePhoto(photo) {
  // a Page or Drive photo stays as a hidden row, or the next import would bring it back
  if (/^(fb|drive):/.test(photo.id)) {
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
const readAll = (query) => readPages(async (from, to) => must(await query().range(from, to)));

// reads how full the project is, and shows whether Supabase answers at all. null = could not tell
async function checkSpace() {
  const started = performance.now();
  const { data, error } = await sb.rpc('space_used');
  const pill = $('space-pill');
  if (error || !data?.[0]) {
    $('space').dataset.level = 'off';
    pill.textContent = 'เชื่อมต่อไม่ได้';
    $('space-note').textContent = `อ่านพื้นที่จาก Supabase ไม่ได้ จึงยังไม่ให้เพิ่มรูป${error ? ` (${error.message})` : ''}`;
    return null;
  }
  const s = space(data[0]);
  const level = s.full ? 'full' : s.db.level === 'warn' || s.files.level === 'warn' ? 'warn' : 'ok';
  $('space').dataset.level = level;
  pill.textContent = `เชื่อมต่อ Supabase แล้ว · ${Math.round(performance.now() - started)} ms`;
  for (const [key, m] of [['files', s.files], ['db', s.db]]) {
    $(`space-${key}`).value = Math.min(1, m.share);
    $(`space-${key}`).dataset.level = m.level;
    $(`space-${key}-text`).textContent = `${megabytes(m.used)} จาก ${megabytes(m.limit)} (${Math.round(m.share * 100)}%)`;
  }
  $('space-note').textContent = s.full
    ? 'พื้นที่ใกล้เต็ม ระบบหยุดรับรูปใหม่แล้ว ลบรูปที่ไม่ใช้ หรืออัปเกรดแพ็ก Supabase'
    : [level === 'warn' ? 'พื้นที่เริ่มเหลือน้อย' : 'พื้นที่ยังพอ', s.room === null ? '' : `เพิ่มรูปได้อีกราว ${s.room.toLocaleString('th-TH')} รูป (ประมาณจากรูปที่มี)`].filter(Boolean).join(' · ');
  return s;
}
// why no more photos may be added now, or '' when there is room
async function noRoom() {
  const s = await checkSpace();
  if (!s) return 'เช็กพื้นที่ Supabase ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่';
  return s.full ? 'พื้นที่ Supabase ใกล้เต็ม (เกิน 90%)' : '';
}
const SPACE_EVERY = 20; // photos between checks while adding
$('space-check').onclick = () => checkSpace();

// Re-saves stored thumbnails smaller, at the same path, so nothing that points at them changes.
// Squeezed files are left out by the database (0024); one that would save under 20% is kept and looked at again next time. Re-import a photo to get the sharper copy back.
const SQUEEZE_QUALITY = 0.65;
async function squeeze(limit) {
  const note = $('squeeze-note');
  const buttons = [$('squeeze-try'), $('squeeze-all')];
  buttons.forEach((b) => (b.disabled = true));
  const stop = $('squeeze-stop');
  let stopped = false;
  stop.hidden = stop.disabled = false;
  // the ones already on the way still finish, so no file is left half written
  stop.onclick = () => (stopped = stop.disabled = true);
  let seen = 0, done = 0, saved = 0, failed = 0, total = 0;
  const show = () => (note.textContent = `ตรวจแล้ว ${seen} จาก ${total} รูป · บีบแล้ว ${done} รูป · ประหยัด ${megabytes(saved)}${failed ? ` · พลาด ${failed}` : ''}`);
  const one = async (path) => {
    const old = await (await fetch(thumbUrl(path), { cache: 'reload' })).blob();
    const bitmap = await createImageBitmap(old);
    const canvas = await shrink(bitmap, bitmap.width, bitmap.height, 800);
    bitmap.close();
    const small = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', SQUEEZE_QUALITY));
    if (small && small.size < old.size * 0.8) {
      must(await sb.storage.from('thumbs').upload(path, small, { contentType: 'image/jpeg', upsert: true }));
      saved += old.size - small.size;
      done++;
    }
  };
  try {
    const queue = must(await sb.rpc('unsqueezed_thumbs')).slice(0, limit);
    total = queue.length;
    // 12 at a time: the wait is the network, not this device; more only crowds a home line
    await Promise.all(Array.from({ length: 12 }, async () => {
      for (let path; !stopped && (path = queue.shift()); ) {
        try { await one(path); } catch { failed++; }
        seen++;
        if (seen % 10 === 0) show();
      }
    }));
    show();
    if (stopped) note.textContent = `หยุดแล้ว · ${note.textContent}`;
    await checkSpace();
  } catch (error) {
    note.textContent = `หยุดกลางคัน: ${error.message}`;
  }
  buttons.forEach((b) => (b.disabled = false));
  stop.hidden = true;
}
$('squeeze-try').onclick = () => squeeze(20);
$('squeeze-all').onclick = () => squeeze(Infinity);

// Files left in storage by photos that are gone. The database picks them; deleting goes through Storage.
$('orphans-clear').onclick = async () => {
  const note = $('orphans-note');
  const button = $('orphans-clear');
  button.disabled = true;
  try {
    note.textContent = 'กำลังตรวจ…';
    const files = must(await sb.rpc('orphan_thumbs'));
    if (!files.length) note.textContent = 'ไม่มีไฟล์ค้าง';
    else if (!confirm(`ลบไฟล์ค้าง ${files.length} ไฟล์ (${megabytes(files.reduce((sum, f) => sum + f.bytes, 0))}) ถาวร ย้อนกลับไม่ได้`)) note.textContent = 'ยกเลิกแล้ว ไม่ได้ลบอะไร';
    else {
      let gone = 0;
      for (let from = 0; from < files.length; from += 100) {
        gone += must(await sb.storage.from('thumbs').remove(files.slice(from, from + 100).map((f) => f.name))).length;
        note.textContent = `ลบแล้ว ${gone} จาก ${files.length} ไฟล์`;
      }
      if (gone < files.length) note.textContent += ' · บางไฟล์ลบไม่ได้';
      else if (files.length === 1000) note.textContent += ' · ยังมีอีก กดซ้ำได้';
      await checkSpace();
    }
  } catch (error) {
    note.textContent = `ล้างไม่สำเร็จ: ${error.message}`;
  }
  button.disabled = false;
};

// false until the list of photos has loaded: counts would read 0 and an import would think all is new
let libraryOk = false;
// each part loads on its own: one that fails is named, the rest still show
async function loadAdmin() {
  const parts = [['รายการรูป', loadLibrary], ['คำขอลบ', loadRequests], ['ผู้ใช้', loadPeople], ['การเข้าถึง', loadAccess], ['พื้นที่', checkSpace], ['ข้อความจากผู้ใช้', loadNotes], ['ประวัติ', loadHistory]];
  const done = await Promise.allSettled(parts.map(([, load]) => load()));
  libraryOk = done[0].status === 'fulfilled';
  const failed = parts.filter((_, i) => done[i].status === 'rejected').map(([name]) => name);
  for (const d of done) if (d.status === 'rejected') console.error(d.reason);
  await loadOverview().catch((error) => {
    console.error(error);
    failed.push('สถิติ');
  });
  $('load-error').hidden = !failed.length;
  $('load-error-text').textContent = `โหลดไม่สำเร็จ: ${failed.join(', ')} · ข้อมูลในคลังไม่ได้หาย ลองใหม่อีกครั้ง`;
  $('loaded-at').textContent = `ข้อมูลเมื่อ ${new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}`;
}
$('load-retry').onclick = async () => {
  $('load-retry').disabled = true;
  // without this a second failure looks like a dead button
  $('load-error-text').textContent = 'กำลังโหลดใหม่…';
  await loadAdmin().finally(() => ($('load-retry').disabled = false));
};
$('search-days').onchange = () => loadOverview().catch((error) => ($('loaded-at').textContent = error.message));
$('reload').onclick = () => loadAdmin().catch((error) => ($('loaded-at').textContent = error.message));

for (const tab of $('tabs').children) tab.onclick = () => {
  showTab(tab.dataset.tab);
  if (tab.dataset.tab === 'log') loadHistory().catch((error) => ($('history-count').textContent = error.message));
};

// --- admin: history ---
// [what was done, unit when one line stands for several]
const DID = {
  photo_add: ['เพิ่มรูป', 'รูป'], photo_delete: ['ลบรูป', 'รูป'], photo_hide: ['ซ่อนรูป', 'รูป'], photo_show: ['เอารูปกลับมา', 'รูป'],
  admin_add: ['เพิ่มแอดมิน'], admin_delete: ['ปลดแอดมิน'], access_add: ['เพิ่มสิทธิ์ค้นรูป'], access_delete: ['เอาสิทธิ์ค้นรูปออก'],
  request_done: ['ปิดคำขอลบ', 'รายการ'], note_done: ['อ่านข้อความติชมแล้ว', 'ข้อความ'],
};
async function loadHistory() {
  const rows = must(await sb.from('admin_log').select('at, who, action, detail, n').order('at', { ascending: false }).limit(200));
  $('history-count').textContent = rows.length ? `${rows.length} รายการล่าสุด` : '';
  $('history').replaceChildren(...(rows.length ? rows.map((r) => {
    const [did, unit] = DID[r.action] ?? [r.action];
    const when = new Date(r.at).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
    return el('div', { className: 'item' }, el('div', { className: 'grow' },
      el('b', { textContent: unit && (r.n > 1 || unit === 'รูป') ? `${did} ${r.n.toLocaleString('th-TH')} ${unit}` : did }),
      el('div', { textContent: r.detail ?? '' }),
      el('div', { className: 'meta', textContent: `${when} · ${r.who}` })));
  }) : [el('p', { className: 'note', textContent: 'ยังไม่มีประวัติ จะเริ่มบันทึกตั้งแต่การกระทำครั้งต่อไป' })]));
}
$('history-reload').onclick = () => loadHistory().catch((error) => ($('history-count').textContent = error.message));

// --- admin: overview ---
let waitingRequests = 0;
async function loadOverview() {
  const span = Number($('search-days').value);
  const since = new Date(Date.now() - span * 864e5).toISOString();
  const searches = await readAll(() => sb.from('search_log').select('at, hits').gte('at', since).order('at'));
  const shown = library.filter((p) => !p.hidden);
  const newest = shown.reduce((max, p) => (p.indexed_at > max ? p.indexed_at : max), '');
  $('kpis').replaceChildren(...(!libraryOk ? [] : [
    ['รูปที่ค้นได้', shown.length],
    ['ใบหน้าทั้งหมด', shown.reduce((sum, p) => sum + p.faces, 0)],
    ['รูปที่ไม่พบใบหน้า', shown.filter((p) => !p.faces).length],
    ['รูปที่ซ่อนไว้', library.length - shown.length],
    ['คำขอลบรอดู', waitingRequests],
    ['เพิ่มรูปล่าสุด', date(newest)],
  ]).map(([label, value]) => el('div', {}, el('dt', { textContent: label }), el('dd', { textContent: value.toLocaleString('th-TH') }))));

  // where the searchable photos came from, and the biggest albums and posts
  const groups = groupCounts(shown);
  const kinds = [['album', 'อัลบั้ม'], ['post', 'โพสต์ (ไม่อยู่ในอัลบั้ม)'], ['fb', 'รูปจากเพจ ไม่ทราบโพสต์'], ['upload', 'อัปโหลดเอง']]
    .map(([kind, label]) => [label, shown.filter((p) => origin(p).kind === kind).length]);
  const biggest = Math.max(1, ...kinds.map(([, n]) => n));
  $('kinds').replaceChildren(...kinds.map(([label, n]) => {
    const bar = el('span', { className: 'bar' });
    bar.style.width = `${(n / biggest) * 100}%`;
    return el('li', {}, el('span', { textContent: label }), el('span', { className: 'track' }, bar), el('b', { textContent: n.toLocaleString('th-TH') }));
  }));
  const top = groups.filter((g) => g.kind === 'album' || g.kind === 'post').slice(0, 8);
  $('top-groups').replaceChildren(...(!libraryOk ? [] : top.length ? top.map((g) => el('li', {},
    facebookLink(g.link) ? el('a', { href: facebookLink(g.link), target: '_blank', rel: 'noopener', textContent: `${KIND[g.kind]}${g.label}` }) : el('span', { textContent: `${KIND[g.kind]}${g.label}` }),
    el('small', { textContent: `${g.photos.toLocaleString('th-TH')} รูป · ${g.faces.toLocaleString('th-TH')} ใบหน้า` })))
    : [el('li', { className: 'note', textContent: 'ยังไม่มีรูปจากอัลบั้มหรือโพสต์' })]));
  if (!libraryOk) $('kinds').replaceChildren();

  // where people said "not me": strangers slipping in close to 1.05 mean the bar for "sure" is too loose
  let { data: answers, error: noAnswer } = await sb.from('match_feedback').select('photo_id, distance, sure, strictness, answer').limit(5000);
  if (noAnswer) ({ data: answers } = await sb.from('match_feedback').select('photo_id, distance, sure, strictness').limit(5000)); // before migration 0018
  const all = answers ?? [];
  const yesCount = all.filter((r) => r.answer === 'yes').length;
  const said = all.filter((r) => r.answer !== 'yes');
  const wrongSure = said.filter((r) => r.sure).length;
  const wrongMaybe = said.length - wrongSure;
  $('feedback-note').textContent = !said.length ? (yesCount ? `ยังไม่มีใครกด "ไม่ใช่รูปเรา" · ตอบว่า "ใช่" ${yesCount.toLocaleString('th-TH')} ครั้ง` : 'ยังไม่มีใครกด "ไม่ใช่รูปเรา"')
    : `กดไปแล้ว ${said.length.toLocaleString('th-TH')} ครั้ง · เป็นรูปที่ระบบบอกว่า "ใช่แน่" ${wrongSure.toLocaleString('th-TH')} ครั้ง · "อาจจะใช่" ${wrongMaybe.toLocaleString('th-TH')} ครั้ง${
      wrongSure / said.length > 0.3 ? ' · มากเกินไป ควรลดเกณฑ์ "ใช่แน่" ลง' : ''}${yesCount ? ` · ตอบว่า "ใช่" ${yesCount.toLocaleString('th-TH')} ครั้ง` : ''}`;
  const { photos: topNotMe, byStrictness } = notMeSummary(all);
  $('feedback-by').hidden = !all.length;
  $('feedback-by').textContent = `ตามความเข้มการค้น: เข้ม ${byStrictness.strict} · ปกติ ${byStrictness.normal} · กว้าง ${byStrictness.loose}`;
  const nameOf = new Map(library.map((p) => [p.id, p.name]));
  $('feedback-top-title').hidden = !topNotMe.length;
  $('feedback-top').replaceChildren(...topNotMe.map((t) => el('li', {}, el('span', { textContent: nameOf.get(t.photo_id) ?? t.photo_id }), el('small', { textContent: `${t.n} คนตอบว่าไม่ใช่` }))));
  const buckets = feedbackBuckets(all);
  const peak = Math.max(1, ...buckets.map((b) => b.n));
  $('feedback-bars').hidden = $('feedback-key').hidden = !all.length;
  $('feedback-bars').replaceChildren(...buckets.map((b) => {
    const bar = el('span', { className: 'bar' });
    bar.style.width = `${(b.n / peak) * 100}%`;
    return el('li', {}, el('span', { textContent: `ระยะ ${b.lo.toFixed(2)}` }), el('span', { className: 'track' }, bar), el('b', { textContent: `${b.n} / ${b.yes}`, title: 'ไม่ใช่ / ใช่' }));
  }));

  const days = searchesByDay(searches, new Date(), span);
  const total = days.reduce((sum, d) => sum + d.total, 0);
  const found = days.reduce((sum, d) => sum + d.found, 0);
  const most = Math.max(1, ...days.map((d) => d.total));
  $('search-note').textContent = total
    ? `ค้นหา ${total} ครั้ง เจอรูป ${found} ครั้ง (${Math.round((found / total) * 100)}%) ระบบเก็บเฉพาะจำนวน ไม่เก็บใบหน้า`
    : `ยังไม่มีการค้นหาใน ${span} วันนี้`;
  $('days').replaceChildren(...days.map((d) => {
    const bar = el('span', { className: 'bar' });
    bar.style.width = `${(d.total / most) * 100}%`;
    return el('li', {},
      el('span', { textContent: d.date.toLocaleDateString('th-TH', span > 7 ? { day: 'numeric', month: 'short' } : { weekday: 'short', day: 'numeric' }) }),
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
    .select('id, name, fb_link, thumb_path, hidden, indexed_at, album, album_link, post_link, post_text, taken_at, face_count, fp')
    .order('indexed_at', { ascending: false }).order('id'));
  library = rows.map((p) => ({ ...p, faces: p.face_count }));
  picked = new Set();
  renderLibrary();
}

function renderSelection() {
  $('remove-selected').hidden = !picked.size;
  $('remove-selected').textContent = `ลบที่เลือก ${picked.size} รูป`;
}

// one photo in the library: the picture, one line about it, its links, and what can be done
function libraryCard(photo) {
  const src = thumbUrl(photo.thumb_path);
  const outside = (href, textContent) => el('a', { href: facebookLink(href), textContent, target: '_blank', rel: 'noopener' });
  const links = el('p', { className: 'links' });
  if (facebookLink(photo.post_link)) links.append(outside(photo.post_link, 'โพสต์ ↗'));
  if (facebookLink(photo.fb_link)) links.append(outside(photo.fb_link, 'รูป ↗'));
  const open = el('a', { href: facebookLink(photo.fb_link) ?? src, target: '_blank', rel: 'noopener' }, el('img', { src, alt: photo.name, loading: 'lazy', decoding: 'async' }));
  const fig = el('figure', {},
    open,
    // a page photo is named by its date, which the section heading already says
    el('p', { className: 'meta', title: photo.post_text ?? '', textContent: `${photo.id.startsWith('fb:') ? '' : `${photo.name} · `}${photo.faces ? `${photo.faces} ใบหน้า` : 'ไม่พบใบหน้า'}` }),
    links);
  // a plain click shows the photo here; the "รูป ↗" link is the way to Facebook
  fig.photo = photo;
  open.onclick = (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    e.preventDefault();
    const cards = [...$('library').querySelectorAll('figure')];
    openViewer(cards.map((c) => c.photo), cards.indexOf(fig));
  };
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
}

function renderLibrary() {
  const list = filtered();
  const sort = $('sort').value;
  $('count').textContent = `พบ ${list.length} รูป`;
  $('more').hidden = list.length <= showing;
  const grid = (photos) => el('div', { className: 'grid small' }, ...photos.map(libraryCard));
  let left = showing;
  // sorted by number of faces, sections by day would break the order asked for
  $('library').replaceChildren(...(sort === 'faces' ? [grid(list.slice(0, showing))] : byDay(list, sort).flatMap((g) => {
    if (left <= 0) return [];
    const shown = g.photos.slice(0, left);
    left -= shown.length;
    const title = g.day ? new Date(`${g.day}T00:00:00`).toLocaleDateString('th-TH', { dateStyle: 'long' }) : 'ไม่ทราบวันที่โพสต์';
    const album = facebookLink(g.link)
      ? el('a', { href: facebookLink(g.link), textContent: `${g.album} ↗`, target: '_blank', rel: 'noopener' })
      : el('span', { textContent: g.album });
    const head = el('div', { className: 'day-head' }, el('h3', { textContent: title }), album, el('span', { textContent: `${g.photos.length} รูป` }));
    // hidden photos are brought back one at a time, so there is nothing to tick there
    if ($('view').value !== 'hidden') {
      const all = g.photos.every((p) => picked.has(p.id));
      const pickAll = el('button', { className: 'button small', type: 'button', textContent: all ? 'ยกเลิกทั้งหมวด' : `เลือกทั้งหมวด (${g.photos.length})` });
      pickAll.onclick = () => {
        for (const p of g.photos) picked[all ? 'delete' : 'add'](p.id);
        renderLibrary();
      };
      head.append(pickAll);
    }
    return [el('section', {}, head, grid(shown))];
  })));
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
    for (const [i, photo] of chosen.entries()) {
      $('remove-selected').textContent = `กำลังลบ ${i + 1}/${chosen.length}…`;
      await removePhoto(photo);
    }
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
  tabBadge();
  const card = (r, ...extra) => el('div', { className: 'item' },
    el('a', { href: facebookLink(r.photos.fb_link) ?? thumbUrl(r.photos.thumb_path), target: '_blank', rel: 'noopener' },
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

// --- admin: notes from users ---
// the tab holds both removal requests and users' notes, so its number counts both
let waitingNotes = 0;
function tabBadge() {
  const n = waitingRequests + waitingNotes;
  $('req-badge').hidden = !n;
  $('req-badge').textContent = n;
  $('req-badge').title = `คำขอลบ ${waitingRequests} · ติชม ${waitingNotes}`;
}
async function loadNotes() {
  const { data: rows, count, error } = await sb.from('feedback').select('id, message, at', { count: 'exact' }).eq('done', false).order('at', { ascending: false }).limit(100);
  if (error) throw error;
  waitingNotes = count ?? rows.length;
  tabBadge();
  $('note-count').textContent = waitingNotes ? `${waitingNotes} ข้อความ` : '';
  $('notes').replaceChildren(...(rows.length ? rows.map((n) => {
    const read = el('button', { className: 'button small', type: 'button', textContent: 'อ่านแล้ว' });
    read.onclick = async () => {
      read.disabled = true;
      must(await sb.from('feedback').update({ done: true }).eq('id', n.id));
      await loadNotes();
    };
    return el('div', { className: 'item' },
      el('div', { className: 'grow' }, el('div', { textContent: n.message }), el('div', { className: 'meta', textContent: date(n.at) })),
      read);
  }) : [el('p', { className: 'note', textContent: 'ยังไม่มีข้อความ' })]));
}

// --- admin: adding photos ---
// read faces here, then store a thumbnail, the photo row and its faces in Supabase
// what the importers did, kept on this device so it is still there after a reload
const LOG_KEY = 'findmypic-log';
let workLog = JSON.parse(localStorage.getItem(LOG_KEY) ?? '[]');
const showLog = () => ($('log-lines').textContent = workLog.join('\n'));
function note(text) {
  workLog = [...workLog, `${new Date().toLocaleTimeString('th-TH')} ${text}`].slice(-600);
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(workLog));
  } catch { /* storage full: the log is only on screen */ }
  if ($('work-log').open) showLog();
}
// a step with no "เสร็จ" line after it is the one that hung
async function logged(what, job) {
  const from = performance.now();
  const took = () => `${((performance.now() - from) / 1000).toFixed(1)} วิ`;
  note(`${what} …`);
  try {
    const value = await job();
    note(`${what} เสร็จ ${took()}`);
    return value;
  } catch (error) {
    note(`${what} ไม่สำเร็จ ${took()}: ${error.message}`);
    throw error;
  }
}
$('work-log').ontoggle = showLog;
$('log-copy').onclick = () => navigator.clipboard.writeText(workLog.join('\n')).then(() => ($('log-copy').textContent = 'คัดลอกแล้ว'));
$('log-clear').onclick = () => {
  workLog = [];
  localStorage.removeItem(LOG_KEY);
  showLog();
};

async function readPhoto(image, name = image.name ?? '') {
  const bitmap = await createImageBitmap(image);
  const canvas = await shrink(bitmap, bitmap.width, bitmap.height);
  bitmap.close();
  const faces = await logged(`อ่านหน้า ${name}`, () => readFacesFast(canvas, async (c) => (await useGpu(), readFaces(c, true))));
  const small = await shrink(canvas, canvas.width, canvas.height, 800);
  const blob = await new Promise((ok) => small.toBlob(ok, 'image/jpeg', SQUEEZE_QUALITY));
  return { faces, blob, fp: printOf(small, small.width, small.height) };
}

// the 800 px picture, so a photo read now and one read back from storage give the same fingerprint
function printOf(picture, width, height) {
  const tiny = el('canvas', { width: 170, height: 160 }).getContext('2d', { willReadFrequently: true });
  tiny.imageSmoothingQuality = 'high';
  tiny.drawImage(picture, 0, 0, 170, 160);
  return fingerprint(tiny.getImageData(0, 0, 170, 160).data, width / height);
}

// --- the same picture from two places is kept once ---
// shortcut: the skipped copy's id is remembered on this device only; another device reads it once more and skips it again
const TWINS_KEY = 'findmypic-twins';
const twins = JSON.parse(localStorage.getItem(TWINS_KEY) ?? '{}');
const saved = new Map(); // added since the library was last loaded
let checking = Promise.resolve();
// ids that need no import: in the library, or a copy of a photo that still is
function knownIds() {
  const have = new Set(library.map((p) => p.id));
  for (const [copy, original] of Object.entries(twins)) if (have.has(original)) have.add(copy);
  return have;
}
// photos added before fingerprints were kept learn theirs from the stored thumbnail, before the next import
async function fillPrints(say) {
  const missing = library.filter((p) => !p.fp);
  for (const [i, p] of missing.entries()) {
    say(`กำลังจำลายนิ้วมือรูปเดิม ${i + 1}/${missing.length}…`);
    try {
      const bitmap = await createImageBitmap(await (await fetch(thumbUrl(p.thumb_path))).blob());
      p.fp = printOf(bitmap, bitmap.width, bitmap.height);
      bitmap.close();
      if (p.fp) await sb.from('photos').update({ fp: p.fp }).eq('id', p.id);
    } catch (error) {
      console.error(p.id, error.message);
    }
  }
}
async function findTwin(id, fp, faces) {
  for (const p of [...library, ...saved.values()]) {
    if (p.id === id || !samePicture(p.fp, fp)) continue;
    // a removed photo has had its faces erased: the picture alone keeps its copy out
    if (p.hidden) return p;
    const theirs = p.ds ?? must(await sb.from('faces').select('embedding512').eq('photo_id', p.id)).map((f) => JSON.parse(f.embedding512));
    if (sameFaces(faces.map((f) => f.d), theirs)) return p;
  }
  return null;
}

// false = skipped as a copy of a photo already here
async function savePhoto({ id, name, link = null, album = null, albumLink = null, postLink = null, postText = null, taken = null }, { faces, blob, fp }) {
  // one check at a time, or two copies saving together would both get in
  const turn = checking.then(async () => {
    const twin = fp && await findTwin(id, fp, faces);
    if (!twin) saved.set(id, { id, fp, ds: faces.map((f) => f.d) });
    return twin;
  });
  checking = turn.catch(() => {});
  const twin = await turn;
  if (twin) {
    // the Facebook copy knows its post; the photo that stays learns it
    if (postLink && !twin.post_link) {
      await sb.from('photos').update({ fb_link: link, post_link: postLink, post_text: postText }).eq('id', twin.id);
    }
    twins[id] = twin.id;
    localStorage.setItem(TWINS_KEY, JSON.stringify(twins));
    return false;
  }
  const path = `${crypto.randomUUID()}.jpg`;
  try {
    must(await sb.storage.from('thumbs').upload(path, blob, { contentType: 'image/jpeg' }));
    must(await sb.from('photos').insert({ id, name, fb_link: link, thumb_path: path, album, album_link: albumLink, post_link: postLink, post_text: postText, taken_at: taken, fp }));
    if (faces.length) {
      const rows = faces.map((f) => ({ photo_id: id, embedding512: JSON.stringify(f.d), box: f.box, model: 'arcface-w600k_mbf' }));
      const { error } = await sb.from('faces').insert(rows);
      if (error) {
        await sb.from('photos').delete().eq('id', id);
        throw new Error(error.message);
      }
    }
  } catch (error) {
    saved.delete(id);
    await sb.storage.from('thumbs').remove([path]);
    throw error;
  }
  return true;
}

const readerName = async () => {
  const at = await readers();
  return at ? `อ่านพร้อมกัน ${at} รูป` : (await useGpu()) ? 'การ์ดจอช่วย' : 'CPU';
};

function busy(on) {
  $('files').disabled = on || !ready || !isStaff;
  $('drive-connect').disabled = $('drive-folder').disabled = driveBusy = on;
  driveButtons();
  $('check-button').disabled = $('token').disabled = $('fb-source').disabled = $('sync-fresh').disabled = on;
  $('sync-button').disabled = on || !ready || !isStaff || !fbToken;
}

// the token is kept for this tab (survives a reload); ticking the box keeps it on this device
// until sign-out
const TOKEN_KEY = 'findmypic-fb-token';
let fbToken = null;
function dropSaved() {
  sessionStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(TOKEN_KEY);
}
function saveToken() {
  dropSaved();
  ($('token-keep').checked ? localStorage : sessionStorage).setItem(TOKEN_KEY, fbToken);
}
function forgetToken() {
  dropSaved();
  disconnect();
}
function restoreToken() {
  const kept = localStorage.getItem(TOKEN_KEY);
  const saved = kept ?? sessionStorage.getItem(TOKEN_KEY);
  // auth events repeat, so leave a connection or a running check alone
  if (!saved || fbToken || $('sync').dataset.state === 'checking') return;
  $('token-keep').checked = !!kept;
  $('token').value = saved;
  $('sync').requestSubmit();
}
$('token-keep').onchange = () => {
  if (fbToken) saveToken();
  // unticking must take it off this device even while not connected
  else if (!$('token-keep').checked) localStorage.removeItem(TOKEN_KEY);
};
let stopSync = false;
let fbPage = null;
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
  $('fb-link').href = facebookLink(page.link) ?? '#';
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
function showTotal(total, have, note = '') {
  $('fb-total').textContent = total === null ? '–' : count(total);
  $('fb-have').textContent = total === null ? '–' : count(have);
  $('fb-left').textContent = total === null ? '–' : count(total - have);
  $('fb-total-note').textContent = note;
}
// Facebook gives no total for a Page, so every photo the import would take is walked.
// A run is dropped when the connection changes under it.
let countRun = 0;
$('fb-total-go').onclick = async () => {
  if (!fbToken) return;
  const run = ++countRun;
  const known = knownIds();
  let total = 0;
  let have = 0;
  $('fb-total-go').disabled = true;
  showTotal(0, 0, 'กำลังนับ… เพจที่มีรูปมากอาจใช้เวลาหลายนาที');
  try {
    await countPhotos(fbToken, (id) => {
      if (run !== countRun) return false;
      total++;
      if (known.has(id)) have++;
      showTotal(total, have, 'กำลังนับ… เพจที่มีรูปมากอาจใช้เวลาหลายนาที');
    });
    if (run === countRun) showTotal(total, have, 'นับครบแล้ว (ทั้งโพสต์และอัลบั้ม ไม่นับรูปซ้ำ)');
  } catch (error) {
    if (run === countRun) showTotal(total, have, `นับไม่จบ ตัวเลขคือเท่าที่นับได้: ${explain(error).text}`);
  }
  if (run === countRun) $('fb-total-go').disabled = false;
};
function resetTotal() {
  countRun++;
  $('fb-total-go').disabled = false;
  showTotal(null);
}
function disconnect() {
  resetTotal();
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
    fbPage = page.id;
    saveToken();
    $('token').value = '';
    $('token').placeholder = 'เชื่อมต่อแล้ว วางโทเคนใหม่เพื่อเปลี่ยน';
    showPage(page);
    const lacking = missing(page.scopes);
    fbState('ok', lacking.length ? `โทเคนยังไม่มีสิทธิ์ ${lacking.join(', ')} อาจดึงรูปไม่ได้` : '');
    loadAlbums(token);
  } catch (error) {
    const why = explain(error);
    if (why.state === 'expired') dropSaved();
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
  if (!libraryOk) return ($('sync-status').textContent = 'รายการรูปในคลังยังโหลดไม่สำเร็จ กด "ลองใหม่" ด้านบนก่อนดึง');
  resetTotal();
  busy(true);
  stopSync = false;
  Object.assign($('sync-stop'), { hidden: false, disabled: false });
  $('fb-count').hidden = false;
  saved.clear();
  await fillPrints((text) => ($('sync-status').textContent = text));
  const known = new Map(library.map((p) => [p.id, p]));
  for (const id of knownIds()) if (!known.has(id)) known.set(id, { post_link: 'copy' });
  let copies = 0;
  // how far the last import got, per Page and source, on this device
  const from = $('fb-source').value;
  const markKey = `findmypic-sync:${fbPage}:${from}`;
  const remembers = ['all', 'uploaded', 'posts'].includes(from);
  if ($('sync-fresh').checked) localStorage.removeItem(markKey);
  $('sync-fresh').checked = false;
  const mark = remembers ? JSON.parse(localStorage.getItem(markKey)) : null;
  const how = mark?.done ? ' · ดูเฉพาะรูปใหม่' : mark ? ' · ต่อจากครั้งก่อน' : '';
  const n = { seen: 0, added: 0, skipped: 0, failed: 0, ...mark?.n };
  let page = null;
  let filled = 0;
  let stopped = '';
  const show = () => Object.entries(n).forEach(([key, v]) => ($(`fb-${key}`).textContent = v));
  show();
  $('sync-status').textContent = 'กำลังเตรียมตัวอ่านใบหน้า…';
  const reader = await readerName();
  $('sync-status').textContent = `กำลังขอรายการรูปจากเพจ…${how}`;
  let message;
  const saving = new Set();
  let begun = 0;
  let read = 0;
  const since = performance.now();
  const download = async (item) => {
    if (known.has(item.id)) return null;
    return logged(`โหลด ${item.name}`, async () => {
      const res = await fetch(item.bigger ? await item.bigger().catch(() => item.source) : item.source, { signal: AbortSignal.timeout(DOWNLOAD_LIMIT) });
      if (!res.ok) throw new Error(`โหลดรูปไม่ได้ (${res.status})`);
      return res.blob();
    });
  };
  const fail = (item, error) => {
    console.error(item.id, error.message);
    n.failed++;
  };
  try {
    // shortcut: READ_AHEAD photos fetched and read at a time and 4 saves; raise saves only if the network is what waits
    const readOne = async (item) => {
      const blob = await download(item);
      return blob && readPhoto(blob, item.name);
    };
    for await (const { item, value, error: lost } of ahead(resume(fbToken, fetch, from, mark, known), READ_AHEAD, readOne)) {
      if (stopSync) break;
      // the look at the newest photos passes many already here: do not count those again
      if (item.at === null && known.has(item.id)) continue;
      // remember the result page before this one: its photos may still be saving
      if (item.at && item.at.url !== page?.at.url) {
        if (page) localStorage.setItem(markKey, JSON.stringify(page));
        page = { at: item.at, n: { ...n } };
      }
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
        // an unfinished run over the newest photos must not count as "up to date"
        if (item.at === null) localStorage.removeItem(markKey);
        // checked before the first new photo and every few after it
        if (begun++ % SPACE_EVERY === 0 && (stopped = await noRoom())) break;
        const pace = read ? ` · รูปละ ${((performance.now() - since) / 1000 / read).toFixed(1)} วินาที` : '';
        $('sync-status').textContent = `กำลังอ่านรูป ${item.album ? `จาก${item.bigger ? '' : 'อัลบั้ม '}${item.album}` : item.name} (${item.name})… · ${reader}${pace}${how}`;
        try {
          if (lost) throw lost;
          const photo = value;
          read++;
          const job = logged(`บันทึก ${item.name}`, () => savePhoto(item, photo))
            .then((added) => {
                if (added) n.added++;
                else {
                  n.skipped++;
                  copies++;
                }
                known.set(item.id, { post_link: added ? item.postLink : 'copy' });
              }, (error) => fail(item, error))
            .finally(() => {
              saving.delete(job);
              show();
            });
          saving.add(job);
          if (saving.size >= 4) await Promise.race(saving);
        } catch (error) {
          fail(item, error);
        }
      }
      show();
    }
    await Promise.all(saving);
    if (remembers && !stopped && !stopSync) localStorage.setItem(markKey, JSON.stringify({ done: true }));
    message = `${stopped ? `หยุดเพราะ${stopped}` : stopSync ? 'หยุดแล้ว' : 'ดึงครบแล้ว'} เพิ่มรูปใหม่ ${n.added} รูป${filled ? ` · เติมข้อมูลโพสต์ให้รูปเดิม ${filled} รูป` : ''}${copies ? ` · ข้ามรูปซ้ำจากแหล่งอื่น ${copies} รูป` : ''}`;
  } catch (error) {
    // photos already read are still being saved: let them finish before counting
    await Promise.all(saving);
    const why = explain(error);
    fbState(why.state, why.text);
    if (error.code === 190) disconnect();
    // Facebook no longer accepts the remembered position: start over next time
    if (error.code === 100) localStorage.removeItem(markKey);
    message = `ดึงรูปไม่จบ: ${why.text} (เพิ่มไปแล้ว ${n.added} รูป)`;
  }
  $('sync-status').textContent = message;
  note(message);
  stopReaders();
  $('sync-stop').hidden = true;
  busy(false);
  await loadAdmin();
};

// --- admin: photos from a Google Drive folder ---
// Google sign-in again, asking for read-only Drive access too; it comes back with a token for this hour only
function driveAccess() {
  try {
    const kept = JSON.parse(sessionStorage.getItem(DRIVE_KEY));
    if (kept?.token && kept.until > Date.now() + 60000) return kept.token;
  } catch { /* unreadable: treated as not connected */ }
  sessionStorage.removeItem(DRIVE_KEY);
  return null;
}
function driveRefresh() {
  const kept = driveAccess() && JSON.parse(sessionStorage.getItem(DRIVE_KEY));
  $('drive-pill').textContent = kept ? `เชื่อมต่อแล้ว · อีก ${Math.max(1, Math.round((kept.until - Date.now()) / 60000))} นาที` : 'ยังไม่เชื่อมต่อ';
  driveButtons();
}
// what the last check of the folder found; cleared when the link changes
let driveFound = null;
let driveBusy = false;
const driveChosen = () => (driveFound?.photos ?? []).filter((p) => !driveFound.off.has(p.folder));
function driveFresh() {
  const have = knownIds();
  return driveChosen().filter((p) => !have.has(p.id));
}
// one line per folder; a ticked folder is pulled
function driveList() {
  const have = knownIds();
  const folders = new Map();
  for (const p of driveFound?.photos ?? []) {
    const f = folders.get(p.folder) ?? { path: p.path, all: 0, fresh: 0 };
    f.all++;
    if (!have.has(p.id)) f.fresh++;
    folders.set(p.folder, f);
  }
  $('drive-albums').replaceChildren(...[...folders].map(([id, f]) => {
    const box = el('input', { type: 'checkbox', checked: !driveFound.off.has(id) });
    box.onchange = () => {
      if (box.checked) driveFound.off.delete(id);
      else driveFound.off.add(id);
      driveButtons();
    };
    return el('li', {}, el('label', {}, box, el('span', { textContent: f.path })), el('b', { textContent: `${f.all} รูป · ใหม่ ${f.fresh}` }));
  }));
  $('drive-albums').hidden = $('drive-pick').hidden = !folders.size;
  return folders.size;
}
function driveTickAll(on) {
  if (!driveFound) return;
  driveFound.off = new Set(on ? [] : driveFound.photos.map((p) => p.folder));
  driveList();
  driveButtons();
}
$('drive-all').onclick = () => driveTickAll(true);
$('drive-none').onclick = () => driveTickAll(false);
function driveButtons() {
  const off = driveBusy || !ready || !isStaff || !driveAccess();
  const count = driveFresh().length;
  $('drive-check').disabled = off;
  for (const box of $('drive-pick').parentElement.querySelectorAll('#drive-albums input, #drive-pick button')) box.disabled = driveBusy;
  $('drive-go').disabled = off || !count;
  $('drive-go').textContent = count ? `2. ดึงรูปใหม่ ${count.toLocaleString('th-TH')} รูป` : '2. ดึงรูป';
}
function keepDriveAccess(session) {
  if (sessionStorage.getItem(`${DRIVE_KEY}-want`) && session?.provider_token) {
    sessionStorage.setItem(DRIVE_KEY, JSON.stringify({ token: session.provider_token, until: Date.now() + 55 * 60000 }));
    sessionStorage.removeItem(`${DRIVE_KEY}-want`);
  }
  driveRefresh();
}
const driveSay = (text) => ($('drive-status').textContent = text);
$('drive-connect').onclick = async () => {
  sessionStorage.setItem(`${DRIVE_KEY}-want`, '1');
  localStorage.setItem('findmypic-after-login', 'admin');
  // the same account, or the site would sign in as someone else
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: location.origin + location.pathname, scopes: SCOPE, queryParams: me ? { login_hint: me } : {} },
  });
  if (error) driveSay(`เชื่อม Google Drive ไม่สำเร็จ: ${error.message}`);
};
let stopDrive = false;
$('drive-stop').onclick = () => {
  stopDrive = true;
  $('drive-stop').disabled = true;
};
$('drive-folder').oninput = () => {
  const text = $('drive-folder').value.trim();
  const ok = Boolean(folderId(text));
  $('drive-folder').setAttribute('aria-invalid', Boolean(text) && !ok);
  $('drive-link').textContent = !text ? '' : ok ? '✓ ได้ลิงก์โฟลเดอร์แล้ว กดปุ่ม 1 ได้เลย' : '✗ ไม่ใช่ลิงก์โฟลเดอร์ ลิงก์ต้องมีคำว่า /folders/';
  driveFound = null;
  $('drive-count').hidden = $('drive-albums').hidden = $('drive-pick').hidden = true;
  driveSay('');
  driveButtons();
};
function driveStart() {
  busy(true);
  stopDrive = false;
  Object.assign($('drive-stop'), { hidden: false, disabled: false });
}
const driveShow = (n) => Object.entries(n).forEach(([key, v]) => ($(`drive-${key}`).textContent = v));

// step 1: list the folder only, nothing is downloaded or saved
$('drive-check').onclick = async () => {
  const root = folderId($('drive-folder').value);
  if (!root) return driveSay('วางลิงก์โฟลเดอร์ Google Drive ก่อน (ลิงก์ที่มีคำว่า /folders/)');
  if (!libraryOk) return driveSay('รายการรูปในคลังยังโหลดไม่สำเร็จ กด "ลองใหม่" ด้านบนก่อนตรวจ');
  const token = driveAccess();
  if (!token) return driveSay('การเชื่อม Drive หมดอายุ กด "เชื่อม Google Drive" ใหม่');
  driveFound = null;
  driveStart();
  $('drive-count').hidden = $('drive-albums').hidden = $('drive-pick').hidden = true;
  driveSay('กำลังตรวจโฟลเดอร์…');
  const have = knownIds();
  const photos = new Map();
  let unreadable = 0;
  let message;
  try {
    for await (const item of drivePhotos(token, root, fetch, () => unreadable++)) {
      if (stopDrive) break;
      photos.set(item.id, item);
      if (photos.size % 100 === 0) driveSay(`กำลังตรวจโฟลเดอร์… เจอแล้ว ${photos.size.toLocaleString('th-TH')} รูป`);
    }
    driveFound = { photos: [...photos.values()], unreadable, off: new Set() };
    const folders = driveList();
    const fresh = driveFresh().length;
    driveShow({ seen: photos.size, added: 0, skipped: photos.size - fresh, failed: 0 });
    $('drive-count').hidden = false;
    message = `${stopDrive ? 'หยุดตรวจก่อนครบ' : 'ตรวจครบแล้ว'} เจอ ${photos.size} รูป ใน ${folders} โฟลเดอร์ · ${fresh ? `รูปใหม่ ${fresh} รูป เอาติ๊กออกจากโฟลเดอร์ที่ไม่ดึง แล้วกดปุ่มดึงรูป` : 'ไม่มีรูปใหม่ให้ดึง'}${unreadable ? ` · เปิดไม่ได้ ${unreadable} ไฟล์ (เช่น HEIC)` : ''}`;
  } catch (error) {
    message = `ตรวจโฟลเดอร์ไม่สำเร็จ: ${explainDrive(error)}`;
  }
  driveSay(message);
  $('drive-stop').hidden = true;
  busy(false);
};

// step 2: download and read only the new photos from that check
$('drive-go').onclick = async () => {
  if (!libraryOk) return driveSay('รายการรูปในคลังยังโหลดไม่สำเร็จ กด "ลองใหม่" ด้านบนก่อนดึง');
  const token = driveAccess();
  if (!token) return driveSay('การเชื่อม Drive หมดอายุ กด "เชื่อม Google Drive" ใหม่');
  const todo = driveFresh();
  if (!todo.length) return;
  driveStart();
  saved.clear();
  await fillPrints(driveSay);
  let copies = 0;
  const chosen = driveChosen().length;
  const n = { seen: chosen, added: 0, skipped: chosen - todo.length, failed: 0 };
  const show = () => driveShow(n);
  show();
  driveSay('กำลังเตรียมตัวอ่านใบหน้า…');
  const reader = await readerName();
  const saving = new Set();
  let begun = 0;
  let read = 0;
  let stopped = '';
  let message;
  const since = performance.now();
  try {
    // shortcut: fetched, read and saved as many at a time as the Facebook import
    for await (const { item, value, error: lost } of ahead(todo, READ_AHEAD, async (item) => readPhoto(await logged(`โหลด ${item.name}`, () => driveBlob(token, item.fileId)), item.name))) {
      if (stopDrive) break;
      // a refused token would fail every photo after it: stop and say so
      if (lost?.status === 401 || lost?.status === 403) throw lost;
      if (begun++ % SPACE_EVERY === 0 && (stopped = await noRoom())) break;
      const pace = read ? ` · รูปละ ${((performance.now() - since) / 1000 / read).toFixed(1)} วินาที` : '';
      driveSay(`กำลังอ่านรูป ${begun}/${todo.length}: ${item.name} (${item.album}) · ${reader}${pace}`);
      try {
        if (lost) throw lost;
        const photo = value;
        read++;
        const job = logged(`บันทึก ${item.name}`, () => savePhoto(item, photo))
          .then((added) => {
            if (added) n.added++;
            else {
              n.skipped++;
              copies++;
            }
          }, (error) => {
            console.error(item.id, error.message);
            n.failed++;
          })
          .finally(() => {
            saving.delete(job);
            show();
          });
        saving.add(job);
        if (saving.size >= 4) await Promise.race(saving);
      } catch (error) {
        console.error(item.id, error.message);
        n.failed++;
      }
      show();
    }
    await Promise.all(saving);
    message = `${stopped ? `หยุดเพราะ${stopped}` : stopDrive ? 'หยุดแล้ว' : 'ดึงครบแล้ว'} เพิ่มรูปใหม่ ${n.added} รูป${copies ? ` · ข้ามรูปซ้ำ ${copies} รูป` : ''}`;
  } catch (error) {
    await Promise.all(saving);
    message = `ดึงรูปไม่จบ: ${explainDrive(error)} (เพิ่มไปแล้ว ${n.added} รูป)`;
  }
  note(message);
  stopReaders();
  driveSay(message);
  $('drive-stop').hidden = true;
  busy(false);
  await loadAdmin();
  driveList();
  driveButtons();
};

$('files').onchange = async (e) => {
  const files = [...e.target.files];
  const known = knownIds();
  saved.clear();
  await fillPrints((text) => ($('upload-status').textContent = text));
  let copies = 0;
  const failed = [];
  let added = 0;
  let stopped = '';
  busy(true);
  const bar = $('upload-progress');
  const idOf = (file) => `file:${file.name}|${file.size}|${file.lastModified}`;
  const todo = files.filter((file) => !known.has(idOf(file)));
  Object.assign(bar, { hidden: false, max: todo.length || 1, value: 0 });
  $('upload-status').textContent = 'กำลังเตรียมตัวอ่านใบหน้า…';
  await readers();
  // several photos are read at once, and read ones upload in the background
  const saving = new Set();
  const fail = (file, error) => {
    console.error(file.name, error);
    failed.push(file.name);
  };
  for await (const { item: file, value, error: lost } of ahead(todo, READ_AHEAD, readPhoto)) {
    if (added % SPACE_EVERY === 0 && (stopped = await noRoom())) break;
    added++;
    $('upload-status').textContent = `กำลังอ่านและอัปโหลดรูป ${added}/${todo.length}…`;
    try {
      if (lost) throw lost;
      const meta = { id: idOf(file), name: file.name, album: $('album-name').value.trim() || null };
      const job = logged(`บันทึก ${file.name}`, () => savePhoto(meta, value))
        .then((isNew) => isNew || copies++, (error) => fail(file, error))
        .finally(() => {
          saving.delete(job);
          bar.value++;
        });
      saving.add(job);
      if (saving.size >= 4) await Promise.race(saving);
    } catch (error) {
      fail(file, error);
      bar.value++;
    }
  }
  await Promise.all(saving);
  note(`อัปโหลดไฟล์จบ ${added} รูป ไม่สำเร็จ ${failed.length}`);
  stopReaders();
  e.target.value = '';
  busy(false);
  bar.hidden = true;
  $('upload-status').textContent = stopped ? `หยุดอัปโหลด: ${stopped} (เพิ่มไปแล้ว ${added - failed.length} รูป)` : `เสร็จแล้ว ${files.length - failed.length}/${files.length} รูป (รูปที่เคยเพิ่มแล้วจะข้าม)${copies ? ` · ข้ามรูปซ้ำ ${copies} รูป` : ''}${failed.length ? ` · อัปโหลดไม่ได้: ${failed.join(', ')}` : ''}`;
  await loadAdmin();
};

// --- users and admins ---
async function loadPeople() {
  const [users, admins] = await Promise.all([
    sb.rpc('list_users').then(must),
    sb.from('admins').select('email, added_by, added_at, locked').order('added_at').then(must),
  ]);
  const locked = new Set(admins.filter((a) => a.locked).map((a) => a.email));
  const seen = new Set(users.map((u) => u.email.toLowerCase()));
  // admins added by email who have not signed in yet
  const waiting = admins.filter((a) => !seen.has(a.email))
    .map((a) => ({ email: a.email, is_admin: true, waiting: true, added_by: a.added_by }));
  const when = (t) => (t ? `${new Date(t).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })} น.` : '–');
  const row = (u) => {
    const email = u.email.toLowerCase();
    const lines = u.waiting
      ? [`ยังไม่เคยเข้าสู่ระบบ · เพิ่มโดย ${u.added_by ?? '–'}`]
      : [
        `สมัคร ${when(u.created_at)} · เข้าสู่ระบบล่าสุด ${when(u.last_sign_in_at)}`,
        // absent until the database has the newer list_users
        u.searches === undefined ? '' : u.searches
          ? `ค้นแล้ว ${u.searches} ครั้ง · ใน 30 นาทีนี้ ${u.recent}/15 · ค้นล่าสุด ${when(u.last_search)}`
          : 'ยังไม่เคยค้น',
      ];
    const kids = [
      el('div', { className: 'grow' },
        el('div', { textContent: [u.number && `#${u.number}`, u.name, email].filter(Boolean).join(' · ') }),
        ...lines.filter(Boolean).map((textContent) => el('div', { className: 'meta', textContent }))),
    ];
    if (u.is_admin) kids.push(el('span', { className: u.waiting ? 'badge wait' : 'badge', textContent: locked.has(email) ? 'แอดมินหลัก' : 'แอดมิน' }));
    if (email === me) kids.push(el('span', { className: 'meta', textContent: '(คุณ)' }));
    // the database refuses to remove a locked admin, so no button is offered
    else if (!locked.has(email)) {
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

// who may search: domains and single emails; an empty list lets every signed-in account search
async function loadAccess() {
  const rows = must(await sb.from('search_access').select('value, added_at').order('value'));
  $('access-list').replaceChildren(...(rows.length ? rows.map((r) => {
    const drop = el('button', { type: 'button', className: 'chip-x', textContent: '×', ariaLabel: `เอา ${r.value} ออก` });
    drop.onclick = async () => {
      if (!confirm(`เอา ${r.value} ออกจากรายชื่อที่ค้นได้?`)) return;
      must(await sb.from('search_access').delete().eq('value', r.value));
      await loadAccess();
    };
    return el('li', { className: 'chip' }, el('span', { textContent: r.value }), drop);
  }) : [el('li', { className: 'note', textContent: 'ยังไม่ได้จำกัด ตอนนี้ทุกบัญชีที่เข้าสู่ระบบค้นได้' })]));
}
$('access-form').onsubmit = async (e) => {
  e.preventDefault();
  let value = $('access-value').value.trim().toLowerCase();
  // "school.ac.th" means the whole domain
  if (!value.includes('@')) value = `@${value}`;
  const { error } = await sb.from('search_access').insert({ value });
  $('access-status').textContent = !error ? `เพิ่ม ${value} แล้ว`
    : error.code === '23505' ? `${value} อยู่ในรายชื่อแล้ว`
    : error.code === '23514' ? 'รูปแบบไม่ถูก ใช้ @โดเมน หรืออีเมลเต็ม'
    : `เพิ่มไม่สำเร็จ: ${error.message}`;
  if (!error) $('access-value').value = '';
  await loadAccess();
};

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

// --- student: up to 5 photos of yourself, read on this device, never uploaded or stored ---
// photos can always be chosen; their faces are read only once consent is ticked
const MAX_SELFIES = 5;
let scanning = false;
let pending = null;
let lastQuery = null; // the combined 512 numbers, kept only on this page to search again wider
let searchedAt = 'normal';
function refreshButton() {
  $('selfie').disabled = $('cam-open').disabled = $('upload-open').disabled = scanning;
}
function clearShots() {
  for (const img of $('shots').querySelectorAll('img')) URL.revokeObjectURL(img.src);
  $('shots').replaceChildren();
  $('shots').hidden = true;
}
function clearSearch() {
  $('results').hidden = true;
  $('noface').hidden = true;
  lastQuery = null;
  confirmed.clear();
  lastRows = [];
  if ($('shot').src) URL.revokeObjectURL($('shot').src);
  $('shot').removeAttribute('src');
  $('shot').hidden = true;
  clearShots();
}
// consent is given afresh each visit, never carried over by the browser restoring the form
$('consent').checked = false;
$('consent').onchange = () => {
  if ($('consent').checked) return tryStart();
  pending = null;
  clearSearch();
  status('เลือกรูปหน้าของคุณ แล้วติ๊กยินยอมเพื่อค้นหา');
};
function pick(files) {
  if (scanning) return;
  clearSearch();
  pending = files.slice(0, MAX_SELFIES);
  $('shot').src = URL.createObjectURL(pending[0]);
  $('shot').hidden = false;
  if (pending.length > 1) {
    $('shots').replaceChildren(...pending.map((f, i) => el('li', {}, el('img', { src: URL.createObjectURL(f), alt: `รูปที่ ${i + 1}` }))));
    $('shots').hidden = false;
  }
  if (files.length > MAX_SELFIES) status(`ใช้ ${MAX_SELFIES} รูปแรก`);
  tryStart();
}
function tryStart() {
  $('consent').parentElement.classList.toggle('ask', !!pending && !$('consent').checked);
  if (!pending) {
    if (ready) status('');
    return;
  }
  if (!$('consent').checked) return status('ติ๊กยินยอมด้านบน แล้วระบบจะค้นให้ทันที');
  if (!ready) {
    // a failed load keeps its own message and reload button
    if ($('reload-models').hidden) status('กำลังโหลดตัวอ่านใบหน้า จะค้นให้เองเมื่อพร้อม');
    return;
  }
  const files = pending;
  pending = null;
  useFiles(files);
}

// only these 512 numbers leave the device, never the image
async function search(descriptor, done, level = 'normal') {
  status('กำลังค้นในคลังรูป…');
  const mine = [...confirmed].slice(-10);
  const { data, error } = await sb.rpc('find_my_photos_512', { q: JSON.stringify(descriptor), strictness: level, ...(mine.length && { mine }) });
  if (error) {
    if (error.code === '42501') {
      await refreshSearcher();
      return status('ต้องเข้าสู่ระบบด้วยบัญชีที่มีสิทธิ์ก่อนค้นหา');
    }
    return status(error.message.includes('too many') ? 'ค้นครบ 15 ครั้งใน 30 นาทีแล้ว รอสักครู่แล้วลองใหม่' : 'ค้นหาไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่');
  }
  lastQuery = descriptor;
  searchedAt = level;
  // without the sources the photos still show
  const { data: from } = data.length ? await sb.rpc('photo_sources', { ids: data.map((r) => r.photo_id) }) : { data: [] };
  const byId = new Map((from ?? []).map((s) => [s.photo_id, s]));
  lastRows = data.map((r) => ({ ...r, ...byId.get(r.photo_id) }));
  renderResults(dedupe(lastRows.filter((r) => !rejected.has(r.photo_id))));
  // a wider search is asked for to see more, so its extra photos start open
  $('maybe-box').open = level === 'loose';
  $('results').scrollIntoView();
  status(done);
  return true;
}
// the wider search reuses the same numbers; the photos are not read twice
$('loose-try').onclick = () => {
  if (lastQuery && !scanning) search(lastQuery, 'ค้นแบบกว้างแล้ว', 'loose');
};

$('selfie').onchange = (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (files.length) pick(files);
};
$('upload-open').onclick = () => $('selfie').click();
$('selfie-camera').onchange = $('selfie').onchange;

// one still from the live camera, then it goes the same way as a chosen file
let camera = null;
$('cam').onclose = () => {
  camera?.getTracks().forEach((t) => t.stop());
  camera = null;
};
addEventListener('hashchange', () => $('cam').close());
$('cam-close').onclick = () => $('cam').close();
$('cam-open').onclick = async () => {
  if (!navigator.mediaDevices?.getUserMedia) return $('selfie-camera').click();
  $('cam-open').disabled = true; // a second press while the browser asks would leave a camera on
  const from = location.hash;
  try {
    camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
  } catch {
    return status('เปิดกล้องไม่ได้ อนุญาตให้ใช้กล้อง หรือกด "เลือกรูป" แทน');
  } finally {
    refreshButton();
  }
  if (location.hash !== from) return $('cam').onclose();
  $('cam-video').srcObject = camera;
  $('cam').showModal();
};
$('cam-shoot').onclick = () => {
  const video = $('cam-video');
  if (!video.videoWidth) return; // no picture from the camera yet
  const canvas = el('canvas', { width: video.videoWidth, height: video.videoHeight });
  canvas.getContext('2d').drawImage(video, 0, 0);
  canvas.toBlob((blob) => {
    $('cam').close();
    pick([new File([blob], 'camera.jpg', { type: 'image/jpeg' })]);
  }, 'image/jpeg', 0.92);
};

// the biggest face in each photo, most likely its owner
const biggest = (faces) => faces.reduce((a, b) => (b.box[2] * b.box[3] > a.box[2] * a.box[3] ? b : a));
async function useFiles(files) {
  scanning = true;
  refreshButton();
  $('drop').classList.add('busy');
  // one step per photo read, and one for the search
  const bar = $('search-progress');
  Object.assign(bar, { hidden: false, max: files.length + 1, value: 0 });
  const read = [];
  const notes = [];
  try {
    for (const [i, file] of files.entries()) {
      status(files.length > 1 ? `กำลังอ่านใบหน้า รูปที่ ${i + 1}/${files.length}…` : 'กำลังอ่านใบหน้าจากรูป…');
      bar.value = i + 0.3;
      // reading holds the page busy: let the new text and bar be drawn first
      await new Promise((ok) => setTimeout(ok, 50));
      try {
        const bitmap = await createImageBitmap(file);
        const faces = await readFaces(await shrink(bitmap, bitmap.width, bitmap.height, 1200), false);
        if (faces.length) read.push({ i, d: biggest(faces).d, many: faces.length > 1 });
        else notes.push(`รูปที่ ${i + 1} ไม่พบใบหน้า`);
      } catch {
        notes.push(`รูปที่ ${i + 1} เปิดไม่ได้`);
      }
      $('shots').children[i]?.classList.toggle('bad', !read.some((r) => r.i === i));
      // consent withdrawn while reading: stop here, search nothing
      if ($('shot').hidden) return;
    }
    if (!read.length) $('selfie-tips').open = true;
    if (!read.length) {
      $('noface-text').textContent = files.length > 1 ? 'ไม่พบใบหน้าในรูปที่เลือก ลองรูปที่เห็นหน้าชัดและตรงกว่านี้' : 'ไม่พบใบหน้าในรูปนี้ ลองรูปที่เห็นหน้าชัดและตรงกว่านี้';
      $('noface').hidden = false;
      return status('');
    }
    const { query, skipped } = combineSelfies(read.map((r) => r.d));
    for (const k of skipped) {
      notes.push(`รูปที่ ${read[k].i + 1} ดูไม่ใช่คนเดียวกับรูปแรก จึงไม่ใช้`);
      $('shots').children[read[k].i]?.classList.add('bad');
    }
    if (read.some((r) => r.many)) notes.push('รูปที่มีหลายคนใช้หน้าที่ใหญ่ที่สุด');
    const used = read.length - skipped.length;
    bar.value = files.length + 0.3;
    await search(query, [`ค้นเสร็จแล้ว${used > 1 ? ` ใช้ ${used} รูป` : ''}`, ...notes].join(' · '));
  } finally {
    scanning = false;
    bar.hidden = true;
    $('drop').classList.remove('busy');
    refreshButton();
  }
}

// the photo box also takes dropped files
$('drop').ondragover = (e) => {
  e.preventDefault();
  $('drop').classList.add('over');
};
$('drop').ondragleave = () => $('drop').classList.remove('over');
$('drop').ondrop = (e) => {
  e.preventDefault();
  $('drop').classList.remove('over');
  const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
  if (!files.length) return status('วางได้เฉพาะไฟล์รูป');
  if (!$('selfie').disabled) pick(files);
};

$('reload-models').onclick = $('reload-reader').onclick = () => location.reload();
const reader = (text) => {
  status(text);
  $('reader-note').textContent = text;
};
// a slow or dropped connection gets two more tries before giving up
async function startReader() {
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
}

route();
// What the loading screen waits for is what the first page really needs:
//  home    the pictures of the card show (story.js reports how many have arrived), so the show starts smooth
//  search and admin    the face reader, which reports its own steps through loadModels
//  anything else    nothing: it opens at once
const landing = location.hash.replace(/^#\/?/, '');
const story = document.getElementById('story');
if (!PAGES.includes(landing) || landing === '') {
  if (story && !story.hidden) {
    const show = ({ percent }) => boot(percent, percent < 100 ? 'กำลังโหลดรูปกิจกรรม…' : 'พร้อมแล้ว');
    show(window.__story ?? { percent: 10 });
    addEventListener('findmypic-story', (e) => show(e.detail));
    setTimeout(() => boot(100), 12000); // never lock anyone out
  } else boot(100);
} else if (landing !== 'search' && landing !== 'admin') boot(100);

// While someone looks at the home page, the face reader's files (about 27 MB) download quietly into the
// offline cache, so the search page opens ready instead of making them wait. Network only: nothing is
// started on the main thread, so the card show stays smooth. Once per device (sw.js keeps them), and not
// for someone who asked their phone to save data.
if (!navigator.connection?.saveData) {
  const warm = () => {
    if (readerStarted) return;
    for (const url of ['models/det_500m.onnx', 'models/w600k_mbf.onnx', `${ORT}ort.wasm.min.mjs`, `${ORT}ort-wasm-simd-threaded.mjs`, `${ORT}ort-wasm-simd-threaded.wasm`]) {
      fetch(url).then((res) => res.arrayBuffer()).catch(() => {});
    }
  };
  const later = () => setTimeout(() => (window.requestIdleCallback ?? setTimeout)(warm), 3000);
  if (document.readyState === 'complete') later();
  else addEventListener('load', later, { once: true });
}

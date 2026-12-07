// What the admin page works out from the rows; no page or database access here.

// photos: { id, name, hidden, indexed_at, faces } with faces already a number
export function filterPhotos(list, { q = '', view = 'shown', sort = 'new' } = {}) {
  const words = q.trim().toLowerCase();
  const keep = {
    shown: (p) => !p.hidden,
    hidden: (p) => p.hidden,
    noface: (p) => !p.hidden && !p.faces,
    fb: (p) => !p.hidden && p.id.startsWith('fb:'),
    drive: (p) => !p.hidden && p.id.startsWith('drive:'),
    file: (p) => !p.hidden && p.id.startsWith('file:'),
  }[view];
  const order = {
    new: (a, b) => b.indexed_at.localeCompare(a.indexed_at),
    old: (a, b) => a.indexed_at.localeCompare(b.indexed_at),
    faces: (a, b) => b.faces - a.faces,
  }[sort];
  return list.filter((p) => keep(p) && `${p.name} ${p.album ?? ''}`.toLowerCase().includes(words)).sort(order);
}

// searches: { at, hits }. Returns the last `days` days, oldest first, in this device's time zone.
export function searchesByDay(rows, now = new Date(), days = 7) {
  const key = (d) => d.toDateString();
  const out = Array.from({ length: days }, (_, i) => ({
    date: new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1 - i)), total: 0, found: 0,
  }));
  const byKey = new Map(out.map((d) => [key(d.date), d]));
  for (const r of rows) {
    const day = byKey.get(key(new Date(r.at)));
    if (!day) continue;
    day.total++;
    if (r.hits > 0) day.found++;
  }
  return out;
}

// a leading = + - @ would run as a formula in a spreadsheet, so it gets a quote mark in front
const cell = (v) => {
  const text = String(v ?? '');
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
};

// the mark at the start makes Excel read Thai correctly
export const toCsv = (list) => `﻿${[
  ['ชื่อรูป', 'จำนวนใบหน้า', 'สถานะ', 'เพิ่มเมื่อ', 'ลิงก์ Facebook'],
  ...list.map((p) => [p.name, p.faces, p.hidden ? 'ซ่อน' : 'แสดง', p.indexed_at, p.fb_link]),
].map((row) => row.map(cell).join(',')).join('\r\n')}`;

// --- grouping photos by where they came from (search results and admin stats) ---

const short = (text, max = 48) => {
  const line = text.trim().split('\n')[0];
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

// Facebook's own catch-all albums: they hold ordinary posts, so the post says more than their name
const CATCH_ALL = new Set(['รูปภาพ', 'การอัพโหลดผ่านมือถือ']);

// a post often has no words; its day then tells it from the others
const postName = (p) => {
  if (p.post_text?.trim()) return short(p.post_text);
  return p.taken_at ? `โพสต์ ${new Date(p.taken_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })}` : 'โพสต์ของเพจ';
};

// an album, a Page post, a Page photo whose post is unknown, or one the school uploaded
export function origin(p) {
  const id = p.id ?? p.photo_id ?? '';
  if (p.album && !(p.post_link && CATCH_ALL.has(p.album))) return { kind: 'album', key: `album:${p.album}`, label: p.album, link: p.album_link ?? null };
  if (p.post_link) return { kind: 'post', key: `post:${p.post_link}`, label: postName(p), link: p.post_link };
  if (id.startsWith('fb:')) return { kind: 'fb', key: 'fb', label: 'รูปจากเพจ (ไม่ทราบโพสต์)', link: null };
  return { kind: 'upload', key: 'upload', label: 'รูปที่โรงเรียนอัปโหลด', link: null };
}

// groups with how many photos and faces each, biggest first
export function groupCounts(rows) {
  const groups = new Map();
  for (const r of rows) {
    const o = origin(r);
    const g = groups.get(o.key) ?? { ...o, photos: 0, faces: 0 };
    g.photos++;
    g.faces += typeof r.faces === 'number' ? r.faces : 0;
    groups.set(o.key, g);
  }
  return [...groups.values()].sort((a, b) => b.photos - a.photos || a.label.localeCompare(b.label, 'th'));
}

// '2026-12' from a date, '' when the date is not known
export const monthOf = (r) => r.taken_at?.slice(0, 7) ?? '';

// months present in the rows, newest first, the unknown month last
export function months(rows) {
  const count = new Map();
  for (const r of rows) count.set(monthOf(r), (count.get(monthOf(r)) ?? 0) + 1);
  return [...count].map(([key, n]) => ({ key, n })).sort((a, b) => (!a.key) - (!b.key) || b.key.localeCompare(a.key));
}

// The same picture posted twice has the same face numbers and box, so a search returns it as several rows with
// one distance and one box (checked on the library: every group of identical faces has identical boxes).
// Keep one, preferring the row that knows its post. shortcut: a re-sized copy has slightly different numbers and stays.
export function dedupe(rows) {
  const kept = new Map();
  for (const r of rows) {
    const key = r.box ? `${r.distance.toFixed(4)}|${r.box.join()}` : r.photo_id;
    const old = kept.get(key);
    if (!old || (!old.post_link && r.post_link)) kept.set(key, r);
  }
  return [...kept.values()];
}

export const filterResults = (rows, { group = '', month = '' } = {}) =>
  rows.filter((r) => (!group || origin(r).key === group) && (!month || monthOf(r) === month));

// Google refuses to sign in inside these apps' built-in browsers
export function inAppBrowser(ua = '') {
  if (/\bLine\//i.test(ua)) return 'LINE';
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/FBAN|FBAV|FB_IAB|FBIOS/i.test(ua)) return 'Facebook';
  if (/TikTok|musical_ly|BytedanceWebview/i.test(ua)) return 'TikTok';
  return null;
}

// a "memories" summary of search results; dates are taken_at ('2026-12-01T…')
export function wrapped(rows) {
  const dated = rows.filter((r) => r.taken_at).map((r) => r.taken_at).sort();
  const byMonth = new Map();
  for (const d of dated) byMonth.set(d.slice(0, 7), (byMonth.get(d.slice(0, 7)) ?? 0) + 1);
  const busiest = [...byMonth].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0];
  const groups = groupCounts(rows).filter((g) => g.kind === 'album' || g.kind === 'post');
  return {
    total: rows.length,
    sure: rows.filter((r) => r.sure).length,
    activities: groups.length,
    top: groups[0] ?? null,
    busiest: busiest ? { month: busiest[0], n: busiest[1] } : null,
    first: dated[0] ?? null,
    last: dated.at(-1) ?? null,
    months: [...byMonth].sort((a, b) => a[0].localeCompare(b[0])).map(([month, n]) => ({ month, n })),
  };
}

// "not me" answers per 0.05 of distance, to see where strangers start to slip in
export function feedbackBuckets(rows, from = 0.8, to = 1.3, step = 0.05) {
  const buckets = [];
  for (let lo = from; lo < to - 1e-9; lo += step) buckets.push({ lo: +lo.toFixed(2), hi: +(lo + step).toFixed(2), n: 0, yes: 0 });
  // closer than `from` counts in the first bucket, further than `to` in the last
  // n counts "not me", yes counts "this is me"; an old row without an answer is a "not me"
  for (const r of rows) (buckets.find((x) => r.distance < x.hi) ?? buckets.at(-1))[r.answer === 'yes' ? 'yes' : 'n']++;
  return buckets;
}

// photos that most people said "not me" to, and the answers per search strictness
export function notMeSummary(rows, top = 5) {
  const per = new Map();
  const byStrictness = { strict: 0, normal: 0, loose: 0 };
  for (const r of rows) {
    if (r.answer === 'yes') continue;
    per.set(r.photo_id, (per.get(r.photo_id) ?? 0) + 1);
    if (r.strictness in byStrictness) byStrictness[r.strictness]++;
  }
  const photos = [...per].map(([photo_id, n]) => ({ photo_id, n })).sort((a, b) => b.n - a.n || a.photo_id.localeCompare(b.photo_id)).slice(0, top);
  return { photos, byStrictness };
}

// Supabase free plan: 500 MB of database, 1 GB of files. Change these when the plan changes.
export const LIMITS = { db: 500 * 1024 ** 2, files: 1024 ** 3 };
export const STOP_AT = 0.9; // imports stop here, so the site itself keeps working

// row: { db_bytes, file_bytes, photos } from space_used()
export function space(row, limits = LIMITS) {
  const meter = (used, limit) => {
    const share = used / limit;
    return { used, limit, share, level: share >= STOP_AT ? 'full' : share >= 0.75 ? 'warn' : 'ok' };
  };
  const db = meter(Number(row.db_bytes), limits.db);
  const files = meter(Number(row.file_bytes), limits.files);
  const photos = Number(row.photos);
  // how many more photos fit, from what the photos so far have taken; too few photos say nothing
  const room = photos < 20 || !files.used
    ? null
    : Math.max(0, Math.floor((files.limit * STOP_AT - files.used) / (files.used / photos)));
  return { db, files, room, full: db.level === 'full' || files.level === 'full' };
}

export const megabytes = (bytes) => `${(bytes / 1024 ** 2).toLocaleString('th-TH', { maximumFractionDigits: bytes < 1024 ** 3 / 10 ? 1 : 0 })} MB`;

// Starts job on up to `size` items before they are asked for, and hands them back in order.
// A job that fails comes back as { item, error } instead of stopping the line.
export async function* ahead(items, size, job) {
  const queue = [];
  for await (const item of items) {
    queue.push(job(item).then((value) => ({ item, value }), (error) => ({ item, error })));
    if (queue.length > size) yield queue.shift();
  }
  while (queue.length) yield queue.shift();
}

// The admin library in sections: one per day posted and album, in the order the day sort asks for.
// Photos with no known day come last. Inside a section the incoming order is kept.
export function byDay(list, sort = 'new') {
  const groups = new Map();
  for (const p of list) {
    const day = p.taken_at ? new Date(p.taken_at).toLocaleDateString('sv') : '';
    const album = p.album ?? (p.id.startsWith('fb:') ? 'จากโพสต์ของเพจ' : 'อัปโหลดเอง');
    const key = `${day}|${album}`;
    if (!groups.has(key)) groups.set(key, { day, album, link: p.album_link ?? null, photos: [] });
    groups.get(key).photos.push(p);
  }
  const way = sort === 'old' ? 1 : -1;
  return [...groups.values()].sort((a, b) => (!a.day) - (!b.day) || way * a.day.localeCompare(b.day) || a.album.localeCompare(b.album, 'th'));
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export const crc32 = (bytes) => (bytes.reduce((c, b) => CRC[(c ^ b) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;

// A zip of [{ name, bytes }] without compression (photos are compressed already), as parts for a Blob.
// shortcut: no zip64, so under 4 GB and 65535 files; far beyond what one person's search returns
export function zip(files) {
  const record = (fields) => {
    const out = new DataView(new ArrayBuffer(fields.reduce((n, [size]) => n + size, 0)));
    let at = 0;
    for (const [size, value] of fields) {
      out[size === 2 ? 'setUint16' : 'setUint32'](at, value, true);
      at += size;
    }
    return new Uint8Array(out.buffer);
  };
  const parts = [];
  const index = [];
  let offset = 0;
  for (const { name, bytes } of files) {
    const label = new TextEncoder().encode(name);
    // version, "names are UTF-8", stored, no time, date 1980-01-01, checksum, sizes, name length
    const common = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 33], [4, crc32(bytes)], [4, bytes.length], [4, bytes.length], [2, label.length], [2, 0]];
    parts.push(record([[4, 0x04034b50], ...common]), label, bytes);
    index.push(record([[4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), label);
    offset += 30 + label.length + bytes.length;
  }
  const size = index.reduce((n, p) => n + p.length, 0);
  return [...parts, ...index, record([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0]])];
}

// every row of a query that answers at most `size` at a time, asking for `at` pages side by side
export async function readPages(page, size = 1000, at = 4) {
  const rows = [];
  for (let from = 0; ; from += size * at) {
    const batch = await Promise.all(Array.from({ length: at }, (_, i) => page(from + i * size, from + (i + 1) * size - 1)));
    for (const some of batch) {
      rows.push(...some);
      if (some.length < size) return rows;
    }
  }
}

// Phones take only a few files per share sheet (Chrome allows 10), so they go a handful at a time.
export const shareBatch = (total, done) => {
  const from = done >= total ? 0 : done;
  const to = Math.min(from + 10, total);
  const which = total <= 10 ? `${total} รูป` : `รูปที่ ${from + 1}–${to} จาก ${total}`;
  return { from, to, label: `บันทึก/แชร์ลงมือถือ (${which})` };
};

// A picture's fingerprint, to spot the same photo coming from two places (Facebook re-sizes and re-compresses it,
// so the bytes differ). "width/height|256 bits": is each cell of a 17 x 16 grey grid brighter than the one before it.
// rgba is the picture drawn at 170 x 160, so every cell is the average of a 10 x 10 block.
export function fingerprint(rgba, aspect) {
  const grid = new Float64Array(17 * 16);
  for (let y = 0; y < 160; y++) {
    for (let x = 0; x < 170; x++) {
      const i = (y * 170 + x) * 4;
      grid[Math.floor(y / 10) * 17 + Math.floor(x / 10)] += (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 100000;
    }
  }
  let hex = '';
  let set = 0;
  for (let y = 0; y < 16; y++) {
    let row = 0;
    for (let x = 0; x < 16; x++) {
      const bit = grid[y * 17 + x + 1] > grid[y * 17 + x] + 1 ? 1 : 0;
      row = (row << 1) | bit;
      set += bit;
    }
    hex += row.toString(16).padStart(4, '0');
  }
  // a nearly flat picture says nothing about itself, and would match every other flat one
  return set < 24 ? null : `${aspect.toFixed(3)}|${hex}`;
}

// strict on purpose: a duplicate that slips through costs a little space, a skipped photo is lost
export const SAME_BITS = 10;
export function bitsApart(a, b) {
  let apart = 0;
  for (let i = 0; i < 64; i += 4) {
    for (let v = parseInt(a.slice(i, i + 4), 16) ^ parseInt(b.slice(i, i + 4), 16); v; v &= v - 1) apart++;
  }
  return apart;
}
// A matching fingerprint is not enough: two certificates on one template differ by only a few bits.
// So the faces must agree too. a and b are lists of face numbers; a copy's faces are almost identical.
export function sameFaces(a, b) {
  const [few, many] = a.length <= b.length ? [a, b] : [b, a];
  if (few.length < many.length * 0.7) return false;
  return few.every((f) => many.some((g) => Math.hypot(...f.map((v, i) => v - g[i])) < 0.7));
}
export function samePicture(a, b) {
  if (!a || !b) return false;
  const [ra, ha] = a.split('|');
  const [rb, hb] = b.split('|');
  return Math.abs(ra - rb) <= ra * 0.015 && bitsApart(ha, hb) <= SAME_BITS;
}

// What the admin page works out from the rows; no page or database access here.

// photos: { id, name, hidden, indexed_at, faces } with faces already a number
export function filterPhotos(list, { q = '', view = 'shown', sort = 'new' } = {}) {
  const words = q.trim().toLowerCase();
  const keep = {
    shown: (p) => !p.hidden,
    hidden: (p) => p.hidden,
    noface: (p) => !p.hidden && !p.faces,
    fb: (p) => !p.hidden && p.id.startsWith('fb:'),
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

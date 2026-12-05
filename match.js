// Thresholds and the search itself live in supabase (find_my_photos); see supabase/tests.
export function average(list) {
  return list[0].map((_, i) => list.reduce((sum, v) => sum + v[i], 0) / list.length);
}

// 0..100 for people, not maths. ArcFace distance between unit vectors: 0.9 or closer reads as 100, 1.3 as 0
export const score = (d) => Math.round(Math.max(0, Math.min(1, (1.3 - d) / 0.4)) * 100);

// boxes are [x, y, w, h]; a face seen again in an overlapping tile is the same face
export function overlap(a, b) {
  const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / (a[2] * a[3] + b[2] * b[3] - inter);
}

export function addUnique(faces, face) {
  if (!faces.some((f) => overlap(f.box, face.box) > 0.3)) faces.push(face);
  return faces;
}

const distance = (a, b) => Math.sqrt(a.reduce((sum, v, i) => sum + (v - b[i]) ** 2, 0));

// several selfies of one person become one query: the mean of the faces that look like the first,
// back to unit length. A face further than `apart` from the first is someone else and is left out.
export function combineSelfies(faces, apart = 1.1) {
  const [first] = faces;
  const kept = faces.map((f, i) => (i === 0 || distance(f, first) <= apart ? f : null));
  const mean = average(kept.filter(Boolean));
  const length = Math.hypot(...mean) || 1;
  return { query: mean.map((v) => v / length), skipped: kept.flatMap((f, i) => (f ? [] : [i])) };
}

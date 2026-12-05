// Do our numbers match the ones the website computed for the same Page photos?
// Wrong numbers would be saved and then never found, so nothing is added unless they do.
const overlap = (p, q) => {
  const w = Math.min(p[0] + p[2], q[0] + q[2]) - Math.max(p[0], q[0]);
  const h = Math.min(p[1] + p[3], q[1] + q[3]) - Math.max(p[1], q[1]);
  return w > 0 && h > 0 ? (w * h) / (p[2] * p[3] + q[2] * q[3] - w * h) : 0;
};

// cosine of every site face with our face in the same place (0 when we found none there)
export function compare(site, ours) {
  return site.map((s) => {
    const same = ours.find((f) => overlap(f.box, s.box) > 0.5);
    if (!same) return 0;
    const theirs = typeof s.embedding512 === 'string' ? JSON.parse(s.embedding512) : s.embedding512;
    return theirs.reduce((sum, v, i) => sum + v * same.d[i], 0);
  });
}

export const median = (values) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;
export const GOOD = 0.9;

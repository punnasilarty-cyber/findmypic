// The face mesh drawn over the scanner. Drawing only; nothing here is stored or sent.

// Where a point of a w×h picture (as fractions 0..1) lands in an S×T box that shows it with object-fit.
export function placer(w, h, S, T, { fit = 'cover', mirror = false } = {}) {
  const k = (fit === 'cover' ? Math.max : Math.min)(S / w, T / h);
  const ox = (S - w * k) / 2;
  const oy = (T - h * k) / 2;
  return ([x, y]) => {
    const px = ox + x * w * k;
    return [mirror ? S - px : px, oy + y * h * k];
  };
}

// a face box [x, y, width, height] as parts of the photo, moved to parts of a 4:3 frame that crops it to cover
export function boxInFrame([x, y, width, height], w, h) {
  const at = placer(w, h, 4, 3);
  const [left, top] = at([x, y]);
  const [right, bottom] = at([x + width, y + height]);
  return [left / 4, top / 3, (right - left) / 4, (bottom - top) / 3];
}

// Zoom a picture keeping the point (px, py), measured from its centre, under the finger or mouse.
// view = { s, x, y }; the picture is w×h and shows through a vw×vh stage: no panning past its edges.
export function zoomAt({ s, x, y }, factor, px, py, { w, h, vw, vh }, most = 4) {
  const to = Math.min(most, Math.max(1, s * factor));
  const hold = (value, size, view) => {
    const reach = to === 1 ? 0 : Math.max(0, (size * to - view) / 2);
    return Math.min(reach, Math.max(-reach, value)) || 0;
  };
  return { s: to, x: hold(px - (px - x) * (to / s), w, vw), y: hold(py - (py - y) * (to / s), h, vh) };
}

// the 68 landmarks: [from, to, closed]
const OUTLINES = [[0, 16], [17, 21], [22, 26], [27, 30], [31, 35], [36, 41, true], [42, 47, true], [48, 59, true], [60, 67, true]];
// extra spokes so it reads as a mesh
const SPOKES = [0, 2, 4, 6, 8, 10, 12, 14, 16, 19, 24, 36, 45, 48, 54];

export function drawMesh(canvas, marks, w, h, options) {
  const S = canvas.clientWidth;
  const T = canvas.clientHeight;
  Object.assign(canvas, { width: S, height: T }); // also clears
  if (!marks) return;
  const points = marks.map(placer(w, h, S, T, options));
  const ctx = canvas.getContext('2d');
  const line = (ids, closed) => {
    ids.forEach((id, i) => ctx[i ? 'lineTo' : 'moveTo'](...points[id]));
    if (closed) ctx.lineTo(...points[ids[0]]);
  };
  ctx.lineWidth = 1;
  ctx.shadowColor = '#f7c600';
  ctx.shadowBlur = 6;
  ctx.strokeStyle = 'rgba(247, 198, 0, 0.35)';
  ctx.beginPath();
  for (const id of SPOKES) line([30, id]);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(247, 198, 0, 0.9)';
  ctx.beginPath();
  for (const [from, to, closed] of OUTLINES) line(Array.from({ length: to - from + 1 }, (_, i) => from + i), closed);
  ctx.stroke();
  ctx.fillStyle = '#fff';
  for (const [x, y] of points) ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
}

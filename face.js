// Face reading in the browser with InsightFace models (non-commercial use, see models/README.md):
// SCRFD-500M finds faces and five landmarks, ArcFace (MobileFaceNet, WebFace600K) turns each
// aligned face into 512 numbers of length 1. Photos never leave the device.
// The maths at the top has no browser parts, so face.test.mjs checks it in Node.
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
const DET = 640;
const STRIDES = [8, 16, 32];
// where ArcFace expects the eyes, nose and mouth corners in its 112 x 112 input
export const TEMPLATE = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];
// a face whose eyes are closer than this (in pixels of the photo read) is too small to describe
// reliably: its numbers come out average-looking and match strangers
const MIN_EYES = 10;

// Rotation + scale + shift that lays src points onto dst (least squares, Umeyama 1991):
// x' = a x - b y + tx, y' = b x + a y + ty
export function similarity(src, dst) {
  const n = src.length;
  const mean = (pts, k) => pts.reduce((s, p) => s + p[k], 0) / n;
  const [sx, sy, dx, dy] = [mean(src, 0), mean(src, 1), mean(dst, 0), mean(dst, 1)];
  let dot = 0;
  let cross = 0;
  let size = 0;
  for (let i = 0; i < n; i++) {
    const [px, py, qx, qy] = [src[i][0] - sx, src[i][1] - sy, dst[i][0] - dx, dst[i][1] - dy];
    dot += px * qx + py * qy;
    cross += px * qy - py * qx;
    size += px * px + py * py;
  }
  const a = dot / size;
  const b = cross / size;
  return [a, b, dx - (a * sx - b * sy), dy - (b * sx + a * sy)];
}

export function unit(v) {
  const len = Math.hypot(...v) || 1;
  return Array.from(v, (x) => x / len);
}

const iou = (p, q) => {
  const w = Math.min(p[0] + p[2], q[0] + q[2]) - Math.max(p[0], q[0]);
  const h = Math.min(p[1] + p[3], q[1] + q[3]) - Math.max(p[1], q[1]);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (p[2] * p[3] + q[2] * q[3] - w * h);
};
export function nms(faces, limit = 0.4) {
  const kept = [];
  for (const f of [...faces].sort((a, b) => b.score - a.score)) if (!kept.some((k) => iou(k.box, f.box) > limit)) kept.push(f);
  return kept;
}

// SCRFD's nine outputs, told apart by shape (not by name or order, which differ between exports):
// rows = cells x 2 anchors for strides 8, 16, 32; columns 1 = score, 4 = box edges, 10 = five points.
// Edges and points are in stride units from the cell corner. scale/ox/oy map back to photo pixels.
export function decode(outputs, scale, ox = 0, oy = 0, minScore = 0.5) {
  const byStride = new Map();
  for (const { dims, data } of outputs) {
    const rows = dims.length === 3 ? dims[1] : dims[0];
    const stride = DET / Math.sqrt(rows / 2);
    if (!STRIDES.includes(stride)) continue;
    const part = byStride.get(stride) ?? {};
    part[{ 1: 'score', 4: 'box', 10: 'kps' }[dims.at(-1)]] = data;
    byStride.set(stride, part);
  }
  const faces = [];
  for (const [stride, { score, box, kps }] of byStride) {
    if (!score || !box || !kps) continue;
    const side = DET / stride;
    for (let i = 0; i < score.length; i++) {
      if (!(score[i] >= minScore)) continue;
      const cell = i >> 1;
      const cx = (cell % side) * stride;
      const cy = Math.floor(cell / side) * stride;
      const at = (x, y) => [x / scale + ox, y / scale + oy];
      const [x1, y1] = at(cx - box[i * 4] * stride, cy - box[i * 4 + 1] * stride);
      const [x2, y2] = at(cx + box[i * 4 + 2] * stride, cy + box[i * 4 + 3] * stride);
      const points = [0, 1, 2, 3, 4].map((k) => at(cx + kps[i * 10 + k * 2] * stride, cy + kps[i * 10 + k * 2 + 1] * stride));
      faces.push({ score: score[i], box: [x1, y1, x2 - x1, y2 - y1], points });
    }
  }
  return faces;
}

// --- browser part ---
let ort;
let detector;
let embedder;

export async function loadFaceReader(progress = () => {}) {
  progress(15, 'กำลังโหลดตัวประมวลผล…');
  ort = await import(`${ORT}ort.wasm.min.mjs`);
  ort.env.wasm.wasmPaths = ORT;
  // GitHub Pages cannot send the headers that allow threads; ask for one instead of a warning
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  const open = (file) => ort.InferenceSession.create(new URL(`models/${file}`, import.meta.url).href, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  progress(35, 'กำลังโหลดตัวหาใบหน้า…');
  detector = await open('det_500m.onnx');
  progress(55, 'กำลังโหลดตัวจำใบหน้า ArcFace…');
  embedder = await open('w600k_mbf.onnx');
  progress(90, 'เกือบเสร็จแล้ว…');
  // the first run of each model sets up memory; do it now, not while someone waits
  await faces(canvasOf(DET, DET), false);
  await describe(canvasOf(112, 112), TEMPLATE);
}

function canvasOf(width, height) {
  return Object.assign(document.createElement('canvas'), { width, height });
}

// RGB, centred: (v - mean) / std, channel by channel; flip mirrors left and right
function tensor(canvas, mean, std, flip = false) {
  const { width: w, height: h } = canvas;
  const px = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const out = new Float32Array(3 * w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = (y * w + (flip ? w - 1 - x : x)) * 4;
      const to = y * w + x;
      for (let c = 0; c < 3; c++) out[c * w * h + to] = (px[from + c] - mean) / std;
    }
  }
  return new ort.Tensor('float32', out, [1, 3, h, w]);
}

// one pass of SCRFD over a region of the photo, scaled to fit 640 x 640 from the top left
async function detectRegion(photo, x, y, w, h, minScore) {
  const scale = DET / Math.max(w, h);
  const input = canvasOf(DET, DET);
  input.getContext('2d').drawImage(photo, x, y, w, h, 0, 0, w * scale, h * scale);
  const out = await detector.run({ [detector.inputNames[0]]: tensor(input, 127.5, 128) });
  return decode(detector.outputNames.map((n) => out[n]), scale, x, y, minScore);
}

async function describe(photo, points) {
  const [a, b, tx, ty] = similarity(points, TEMPLATE);
  const crop = canvasOf(112, 112);
  const ctx = crop.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.setTransform(a, b, -b, a, tx, ty);
  ctx.drawImage(photo, 0, 0);
  // the face and its mirror image: the sum is steadier than either alone (the ArcFace paper's flip test)
  const sum = new Float32Array(512);
  for (const flip of [false, true]) {
    const out = await embedder.run({ [embedder.inputNames[0]]: tensor(crop, 127.5, 127.5, flip) });
    out[embedder.outputNames[0]].data.forEach((v, i) => (sum[i] += v));
  }
  return unit(sum);
}

// Faces in a canvas, largest first, as { d: 512 numbers, box: [x, y, w, h] as 0..1 of the image, score }.
// group = a library photo: also read four overlapping 60% tiles, so faces at the back of a crowd are found.
async function faces(photo, group) {
  const { width: W, height: H } = photo;
  const found = await detectRegion(photo, 0, 0, W, H, 0.5);
  if (group && Math.max(W, H) >= 1000) {
    const [tw, th] = [Math.round(W * 0.6), Math.round(H * 0.6)];
    for (const [x, y] of [[0, 0], [W - tw, 0], [0, H - th], [W - tw, H - th]]) found.push(...(await detectRegion(photo, x, y, tw, th, 0.5)));
  }
  const usable = nms(found).filter((f) => Math.hypot(f.points[1][0] - f.points[0][0], f.points[1][1] - f.points[0][1]) >= MIN_EYES);
  usable.sort((p, q) => q.box[2] * q.box[3] - p.box[2] * p.box[3]);
  const result = [];
  for (const f of usable.slice(0, 200)) {
    const box = [f.box[0] / W, f.box[1] / H, f.box[2] / W, f.box[3] / H].map((v) => Math.round(v * 1000) / 1000);
    result.push({ d: await describe(photo, f.points), box, score: f.score });
  }
  return result;
}
export { faces as readFaces };

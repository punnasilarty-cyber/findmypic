// The site's face reading (face.js), run natively: same models, same choices, all CPU cores.
import { fileURLToPath } from 'node:url';
import ort from 'onnxruntime-node';
import sharp from 'sharp';
import { similarity, unit, decode, regions, pickFaces, TEMPLATE, DET } from '../face.js';
import { warp, planar } from './warp.mjs';

const model = (name) => fileURLToPath(new URL(`../models/${name}`, import.meta.url));

export async function loadReader(providers = ['cpu']) {
  // 3 = errors only; the models' harmless warnings would bury the progress lines
  const open = (name) => ort.InferenceSession.create(model(name), { logSeverityLevel: 3, executionProviders: providers });
  const [detector, embedder] = [await open('det_500m.onnx'), await open('w600k_mbf.onnx')];
  const run = (session, values, side) => session.run({ [session.inputNames[0]]: new ort.Tensor('float32', values, [1, 3, side, side]) });

  async function detect(photo, [x, y, w, h]) {
    const scale = DET / Math.max(w, h);
    const [rw, rh] = [Math.min(DET, Math.round(w * scale)), Math.min(DET, Math.round(h * scale))];
    const input = await sharp(photo.data, { raw: { width: photo.width, height: photo.height, channels: 3 } })
      .extract({ left: x, top: y, width: w, height: h })
      .resize(rw, rh, { fit: 'fill' })
      .extend({ right: DET - rw, bottom: DET - rh, background: '#000' })
      .raw().toBuffer();
    const out = await run(detector, planar(input, DET, DET, 127.5, 128), DET);
    return decode(detector.outputNames.map((n) => out[n]), scale, x, y, 0.5);
  }

  async function describe(photo, points) {
    const crop = warp(photo, similarity(points, TEMPLATE));
    const sum = new Float32Array(512);
    // the face and its mirror image, as the site does
    for (const flip of [false, true]) {
      const out = await run(embedder, planar(crop, 112, 112, 127.5, 127.5, flip), 112);
      out[embedder.outputNames[0]].data.forEach((v, i) => (sum[i] += v));
    }
    return unit(sum);
  }

  // image bytes -> { faces, thumb }, sized as the site sizes them (1600 to read, 800 to keep)
  return async function readPhoto(bytes) {
    const { data, info } = await sharp(bytes).rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#000' }).toColourspace('srgb')
      .raw().toBuffer({ resolveWithObject: true });
    const photo = { data, width: info.width, height: info.height };
    const found = [];
    for (const region of regions(photo.width, photo.height, true)) found.push(...(await detect(photo, region)));
    const faces = [];
    for (const f of pickFaces(found, photo.width, photo.height)) faces.push({ d: await describe(photo, f.points), box: f.box });
    const thumb = await sharp(data, { raw: { width: photo.width, height: photo.height, channels: 3 } })
      .resize({ width: 800, height: 800, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 }).toBuffer();
    return { faces, thumb };
  };
}

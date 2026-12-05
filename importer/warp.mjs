// The 112 x 112 face crop ArcFace reads, cut without a browser canvas.
// [a, b, tx, ty] is similarity()'s: x' = a x - b y + tx, y' = b x + a y + ty (photo -> crop).
export function warp({ data, width, height }, [a, b, tx, ty], size = 112) {
  const out = new Uint8Array(size * size * 3);
  const k = a * a + b * b;
  // a face much bigger than the crop is averaged over several points per pixel, or it would alias
  const n = Math.min(4, Math.max(1, Math.round(1 / Math.sqrt(k))));
  const at = (x, y, c) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : data[(y * width + x) * 3 + c]);
  for (let v = 0; v < size; v++) {
    for (let u = 0; u < size; u++) {
      const sum = [0, 0, 0];
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const dx = u + (i + 0.5) / n - tx;
          const dy = v + (j + 0.5) / n - ty;
          const x = (a * dx + b * dy) / k - 0.5;
          const y = (a * dy - b * dx) / k - 0.5;
          const [x0, y0] = [Math.floor(x), Math.floor(y)];
          const [fx, fy] = [x - x0, y - y0];
          for (let c = 0; c < 3; c++) {
            sum[c] += (at(x0, y0, c) * (1 - fx) + at(x0 + 1, y0, c) * fx) * (1 - fy)
              + (at(x0, y0 + 1, c) * (1 - fx) + at(x0 + 1, y0 + 1, c) * fx) * fy;
          }
        }
      }
      for (let c = 0; c < 3; c++) out[(v * size + u) * 3 + c] = Math.round(sum[c] / (n * n));
    }
  }
  return out;
}

// interleaved RGB bytes -> the planar, centred numbers the models take; flip mirrors left and right
export function planar(rgb, width, height, mean, std, flip = false) {
  const out = new Float32Array(3 * width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + (flip ? width - 1 - x : x)) * 3;
      for (let c = 0; c < 3; c++) out[c * width * height + y * width + x] = (rgb[from + c] - mean) / std;
    }
  }
  return out;
}

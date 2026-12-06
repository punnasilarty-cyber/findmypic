// Home page "card story": one set of picture cards that flies as a tunnel, folds into a drum,
// then opens into a tilted wall and stays there. Plain WebGL, no library.
// The cards show library photos chosen by eye: activities without close-up faces, no documents with names.
// A card stays plain dark until its photo arrives.
// To go back to the old hero, remove the <script src="story.js"> tag in index.html.

import { SUPABASE_URL } from './config.js';

// shortcut: a fixed list (visitors may not list the library). Edit it here to change the pictures;
// a photo deleted from the library simply leaves its card dark.
const PHOTOS = [
  'e39641ae-a8e3-484d-935a-0cfece95fb95', '5cdc5a42-cd05-42c8-969c-d17d92a6e9da', '48501e27-1b26-495f-b22e-47236f2c32a8',
  '70e7d9e5-efd0-4798-92c0-4e6f97e7945f', '43c779a9-f1b7-49f6-a74b-6d2b8d847624', 'e3b1af8f-2e22-485d-a966-7146bddf23dc',
  '2cb29a61-0016-409c-98cf-13283e8b759f', '2b5a5473-63b4-49d5-9b43-393b7a18b423', '55864bb0-3799-4715-95f8-e894ee4bcacb',
  '29e10e6b-0c2e-4dcb-8ce7-114d048e4798', 'f8512c46-9716-4ffb-9f93-699363ec37e2', 'a1718621-d86a-4e39-aba2-a96b363df16a',
  'b9d2fffd-ed1e-4698-aaff-8c540264eb3d', 'a5fc3cd8-5396-499d-8683-dc911c1df18d', '41c9b17a-1e42-482d-9c64-233d509f6e1c',
  'd5c6cb5d-c371-4bde-ba96-a002fcbc3a45',
  '0ecdd3a3-1a02-4aa8-8f67-979d8c3d97bb', '64c4435c-ba80-460d-88a8-616534f54e25', '05f6a6d5-72c5-4cb1-bca5-df6bf5cd0c9a',
  'eb41454d-1bef-4a6d-82a1-03ec6747660b', '58ad6ee4-a053-4a15-8c13-923286d7a67e', 'b836b63d-4e41-4b9c-930c-4a70b238f06d',
  '0fd7c8e0-0c2c-4504-a53d-2a9c08bdea35', '87c6ddbf-683e-4eb8-b6bc-a4da109079e1', '9072dfc3-5fda-4275-a3eb-d46bbad779d5',
  '20a5e609-005a-4e69-9eae-d9e3927fcf30', '51ec4d0d-9991-49f6-b8e6-2909716af481', 'e3bbb672-3542-40c7-b9b7-dca9d29c2b07',
  'def1f688-02ec-4605-a1a2-2b50f2814ce9', 'dc5224e5-318c-48f6-a01a-8122be947ec9', 'b76e8755-d669-492b-ac2f-2055836472b3',
  '8494679d-e789-4c20-b95f-d1cad6a98abb', '33fbf203-779b-4d09-8a8f-e8aae4e47b27', '7f05925d-8d75-46b5-a1f3-a4a87bc9a1c6',
  'd08d00ce-75b0-4397-af11-ea21a7cbb918', '31c0f1f3-4d66-421f-9c0c-d7d444bc3ab4', '89641262-4e39-4531-bdf1-5a121f2a6150',
  '74bfa601-1d13-4371-b402-dadbe2d2a1f1', '1bf984cd-96c3-4685-af37-d317352cd174', 'c0d23393-1bf4-4125-bb40-71851f51f112',
  '2894f144-b6bc-4f72-8d98-3306ef612b54', '6cbafd5c-b146-49c6-9f36-c4e5911d6513', '6078182d-1d8e-4abb-9b54-3ee91a8b5801',
  '5a19829d-3b11-46b3-830e-be9edeb52ca1', 'bddac6f3-5cf0-441a-83c3-0c0b58ecbf78', 'd0fa1f26-4794-4e31-8aec-5e1c0ebb8d1a',
  '4748a867-1656-4be8-92d3-d99f9dee1637', '87f15bd5-b6e6-426f-a7e2-3aba884388eb',
];

export const FOCAL = 2.4;
export const DISTANCE = 10;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
const wrap = (v, size) => ((((v + size / 2) % size) + size) % size) - size / 2;

// turn a vector around x, then y, then z
function turn([x, y, z], rx, ry, rz) {
  [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
  [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
  [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
  return [x, y, z];
}

const W = 1.1;
const H = 1.47;
const card = (c, rx, ry, rz, size, alpha, bend) =>
  ({ c, X: turn([W * size, 0, 0], rx, ry, rz), Y: turn([0, H * size, 0], rx, ry, rz), alpha, bend });

// each formation says where card i is at a time (seconds)
// rings of ten that open outward from the middle and come toward the camera, one after another
function tunnel(i, n, time, aspect) {
  const group = Math.floor(i / 10);
  const groups = Math.ceil(n / 10);
  const a = ((i % 10) / 10) * Math.PI * 2 + group * 0.314 + time * 0.09;
  const u = (((group / groups + (i % 2) * (0.5 / groups) + time * 0.045) % 1) + 1) % 1; // 0 born, 1 gone
  const r = 1.1 + u * u * 4.6;
  const wide = clamp(aspect, 0.55, 1.6);
  return card([Math.cos(a) * r * wide, Math.sin(a) * r, -5 + u * 8.5],
    Math.sin(i * 1.7 + time * 0.5) * 0.28, Math.cos(i * 2.3 + time * 0.4) * 0.35, a * 0.5 + Math.sin(i * 3.1) * 0.2,
    0.8, smooth(u * 5) * smooth((1 - u) * 6), 0.04);
}

function drum(i, n, time) {
  const a = (i / n) * Math.PI * 2 + time * 0.35;
  const R = 1.65;
  const tilt = 0.24;
  // pages stand along the radius, like a book opened all the way round
  return {
    c: turn([Math.sin(a) * R, 0, Math.cos(a) * R], tilt, 0, 0),
    X: turn([Math.sin(a) * W * 1.15, 0, Math.cos(a) * W * 1.15], tilt, 0, 0),
    Y: turn([0, H * 1.15, 0], tilt, 0, 0),
    alpha: 1,
    bend: 0.06,
  };
}

function wall(i, n, time, aspect) {
  const cols = aspect < 1 ? 5 : 8; // tight rows, like a printed sheet
  const rows = Math.ceil(n / cols);
  const col = i % cols;
  const x = (col - (cols - 1) / 2) * 1.18;
  const y = wrap((Math.floor(i / cols) - (rows - 1) / 2) * 1.55 + time * 0.3 * (col % 2 ? 1 : -1), rows * 1.55);
  const size = 1.45;
  const [rx, ry, rz] = [-0.55, 0.12, 0.32];
  const c = turn([x * size, y * size, -x * x * 0.09], rx, ry, rz);
  return card(c, rx, ry + x * 0.14, rz, size, smooth((rows * 0.775 - Math.abs(y)) * 2), 0.18);
}

const blend = (a, b, t) => (t <= 0 ? a : t >= 1 ? b : {
  c: mix(a.c, b.c, t), X: mix(a.X, b.X, t), Y: mix(a.Y, b.Y, t), alpha: lerp(a.alpha, b.alpha, t), bend: lerp(a.bend, b.bend, t),
});

// how far card i has gone in a change that runs from `from` to `to`; later cards leave a little later
const step = (p, from, to, i, n) => smooth((((p - from) / (to - from)) * 1.35) - (i / n) * 0.35);

export function pose(i, n, p, time, aspect = 1.6) {
  const folding = step(p, 0.16, 0.44, i, n);
  const opening = step(p, 0.58, 0.88, i, n);
  const first = folding < 1 ? blend(tunnel(i, n, time, aspect), drum(i, n, time), folding) : drum(i, n, time);
  return opening > 0 ? blend(first, wall(i, n, time, aspect), opening) : first;
}

// the show runs by itself: [seconds it takes, progress it ends at]; holds repeat the number before
const SCRIPT = [[6, 0], [3.5, 0.51], [3, 0.51], [3.5, 1]];
export const LENGTH = SCRIPT.reduce((sum, [seconds]) => sum + seconds, 0);

export function progress(time) {
  let left = time;
  let from = 0;
  for (const [seconds, to] of SCRIPT) {
    if (left < seconds) return lerp(from, to, left / seconds);
    left -= seconds;
    from = to;
  }
  return from;
}

// --- drawing ---

// a running average of the time between frames, in ms; above SLOW the device is not keeping up
export const pace = (average, dt) => average + (dt - average) * 0.05;
export const SLOW = 24;

// one picture per card, so none repeats: 48 on a wide screen, 35 on a narrow one
const CELLS = 8; // the sheet holds 8 by 8 pictures of 256 px

// draw a photo cropped from the middle to the card's 3:4 into one 256 px cell canvas
function crop(cell, photo) {
  const wide = Math.min(photo.naturalWidth, photo.naturalHeight * 0.75);
  const tall = wide / 0.75;
  cell.getContext('2d').drawImage(photo, (photo.naturalWidth - wide) / 2, (photo.naturalHeight - tall) / 2, wide, tall, 0, 0, 256, 256);
}

// the sheet before any photo is in it: every cell plain dark
function blank() {
  const sheet = Object.assign(document.createElement('canvas'), { width: 2048, height: 2048 });
  const g = sheet.getContext('2d');
  g.fillStyle = '#1c1c20';
  g.fillRect(0, 0, 2048, 2048);
  return sheet;
}

const VERTEX = `
attribute vec2 q;
uniform vec3 uC, uX, uY, uN;
uniform mediump vec2 uBlur; // the same precision as in the fragment shader
uniform float uBend, uAspect;
varying vec2 vUv;
void main() {
  vec2 g = q * (1.02 + 1.6 * abs(uBlur)); // room for the soft edge and the smear outside the card
  vUv = g + 0.5;
  vec3 p = uC + uX * g.x + uY * g.y + uN * uBend * (g.x * g.x - 0.08);
  gl_Position = vec4(p.x * ${FOCAL.toFixed(1)} / uAspect, p.y * ${FOCAL.toFixed(1)}, 0.0, ${DISTANCE.toFixed(1)} - p.z);
}`;

const FRAGMENT = `
precision mediump float;
uniform sampler2D uTex;
uniform vec2 uCell, uBlur;
uniform float uAlpha, uLight;
varying vec2 vUv;
// 1 inside the rounded card, 0 outside
float inside(vec2 uv) {
  vec2 d = abs((uv - 0.5) * vec2(0.75, 1.0)) - vec2(0.375, 0.5) + 0.045;
  return 1.0 - smoothstep(-0.006, 0.006, length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 0.045);
}
vec3 picture(vec2 uv) {
  vec2 c = clamp(uv, 0.004, 0.996);
  return texture2D(uTex, (uCell + vec2(c.x, 1.0 - c.y)) / ${CELLS}.0).rgb;
}
void main() {
  // a card that hardly moves needs one sample, not 4: far less work for a phone
  if (dot(uBlur, uBlur) < 0.00002) {
    float still = inside(vUv);
    gl_FragColor = vec4(picture(vUv) * uLight, 1.0) * still * uAlpha;
    return;
  }
  vec3 colour = vec3(0.0);
  float cover = 0.0;
  // red, green and blue are smeared from slightly different places: coloured edges when moving
  for (int i = 0; i < 4; i++) {
    float s = float(i) / 3.0 - 0.5;
    vec2 r = vUv + uBlur * (s + 0.22), g = vUv + uBlur * s, b = vUv + uBlur * (s - 0.22);
    float m = inside(g); // one test for all three colours: the coloured fringe stays, the cost drops by a third
    colour += vec3(picture(r).r, picture(g).g, picture(b).b) * m;
    cover += m;
  }
  gl_FragColor = vec4(colour * uLight, cover) / 4.0 * uAlpha;
}`;

// how far the pictures have come, for the loading screen (app.js shows it); read by anyone who starts late
const report = (percent) => {
  window.__story = { percent };
  dispatchEvent(new CustomEvent('findmypic-story', { detail: { percent } }));
};

function start(story) {
  report(10);
  const canvas = story.querySelector('canvas');
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, powerPreference: 'high-performance' });
  if (!gl) return report(100); // the old hero stays
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return report(100), console.warn('story:', gl.getProgramInfoLog(program));
  gl.useProgram(program);

  // a card is a strip of 10 slices, so it can bend
  const points = [];
  for (let i = 0; i < 10; i++) {
    const a = i / 10 - 0.5;
    const b = (i + 1) / 10 - 0.5;
    points.push(a, -0.5, b, -0.5, a, 0.5, a, 0.5, b, -0.5, b, 0.5);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
  const q = gl.getAttribLocation(program, 'q');
  gl.enableVertexAttribArray(q);
  gl.vertexAttribPointer(q, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const at = Object.fromEntries(['uC', 'uX', 'uY', 'uN', 'uBlur', 'uBend', 'uAspect', 'uCell', 'uAlpha', 'uLight']
    .map((name) => [name, gl.getUniformLocation(program, name)]));

  const texture = gl.createTexture();
  const upload = (sheet) => {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  };
  upload(blank());
  const cell = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
  const image = async (src) => {
    const img = Object.assign(new Image(), { crossOrigin: 'anonymous', src });
    await img.decode();
    return img;
  };
  // photos are fetched for as many cards as are on screen: more only if the screen turns wide
  let asked = 0;
  // the show starts only when the first set of pictures is in the card sheet, so no picture is fetched,
  // decoded or uploaded while the cards are flying (that was the stutter at the drum)
  let loaded = false;
  let arrived = 0;
  const finish = () => {
    if (loaded) return;
    loaded = true;
    report(100);
  };
  setTimeout(finish, 9000); // a slow connection must not hold the page: the rest of the cards fill in dark, then light up
  const fill = async (n) => {
    if (n <= asked) return;
    let from = asked;
    asked = n;
    // in dozens, so the first pictures show without waiting for the last. Each photo uploads only its own
    // 256 px cell (not the whole 16 MB sheet), and the mipmaps are rebuilt once per dozen: no frame is held up
    for (; from < n; from += 12) {
      await Promise.allSettled(PHOTOS.slice(from, Math.min(from + 12, n)).map(async (id, k) => {
        const i = from + k;
        crop(cell, await image(`${SUPABASE_URL}/storage/v1/object/public/thumbs/${id}.jpg`));
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, (i % CELLS) * 256, Math.floor(i / CELLS) * 256, gl.RGBA, gl.UNSIGNED_BYTE, cell);
      }).map((one) => one.finally(() => !loaded && report(10 + Math.round((85 * ++arrived) / n)))));
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    finish();
  };

  const old = document.querySelector('.show');
  story.hidden = false;
  old.hidden = true;
  fill(canvas.clientWidth < canvas.clientHeight ? 35 : 48);
  canvas.addEventListener('webglcontextlost', () => { story.hidden = true; old.hidden = false; });

  const header = document.querySelector('.top');
  new ResizeObserver(() => story.style.setProperty('--top-h', `${header.offsetHeight}px`)).observe(header);
  const word = story.querySelector('.story-word');
  const words = ['กิจกรรม', 'กีฬาสี', 'วิชาการ', 'ค่าย', 'วันเด็ก'];
  let spoken = 0;
  let frame = 0;
  let visible = false;
  let before = [];
  let last = 0;
  let born = 0;
  let nextWord = 0;
  const shown = {};
  let sum = 0;
  let count = 0;
  let scale = 1;
  let lite = false;
  const project = ([x, y, z]) => { const w = Math.max(0.5, DISTANCE - z); return [(x * FOCAL) / w, (y * FOCAL) / w]; };
  const add = (a, b, k) => a.map((v, i) => v + b[i] * k);

  const draw = (now) => {
    frame = 0;
    if (!visible) return;
    if (!loaded) { // wait for the pictures: the loading screen is still up
      frame = requestAnimationFrame(draw);
      return;
    }
    // at most ~60 frames a second (every other refresh on 120 Hz, every second on 90 Hz): an even pace looks
    // smoother than a fast one that misses now and then
    if (now - last < 14) {
      frame = requestAnimationFrame(draw);
      return;
    }
    born ||= now;
    const time = (now - born) / 1000;
    const dt = Math.min(50, now - last || 16);
    last = now;
    const p = progress(time);
    // a style write restyles the page: only when the value moved (both are constant for most of the show)
    const intro = (1 - smooth((p - 0.1) / 0.14)).toFixed(2);
    const outro = smooth((p - 0.84) / 0.12).toFixed(2);
    if (intro !== shown.intro) story.style.setProperty('--intro', (shown.intro = intro));
    if (outro !== shown.outro) story.style.setProperty('--outro', (shown.outro = outro));
    story.classList.toggle('ended', p > 0.9);
    story.classList.toggle('started', p < 0.17);

    if (time > nextWord) {
      nextWord = time + 2.2;
      word.textContent = words[spoken++ % words.length];
      word.animate([{ transform: 'translateY(0.6em)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 450, easing: 'cubic-bezier(0.2,0.8,0.2,1)' });
    }

    // The canvas shrinks step by step while frames take too long (never grows back: resizing is itself a hitch),
    // and only at the very bottom does the motion smear go too. The smear hides the lost sharpness.
    if (time > 1) {
      sum += dt;
      if (++count === 20) {
        if (sum / count > 21) {
          if (scale > 0.5) scale = Math.max(0.5, scale * 0.82);
          else lite = true;
        }
        sum = count = 0;
      }
    }
    const ratio = Math.min(1.25, devicePixelRatio || 1) * scale;
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const aspect = width / Math.max(1, height);
    gl.uniform1f(at.uAspect, aspect);

    const n = aspect < 1 ? 35 : 48;
    fill(n);
    const burst = 1 - (1 - clamp(time / 1.8)) ** 3; // at first the cards fly out of the middle
    const cards = Array.from({ length: n }, (_, i) => ({ i, ...pose(i, n, p, time, aspect) }));
    // far ones first, so near ones cover them
    cards.sort((a, b) => a.c[2] - b.c[2]);
    const flying = 1 - smooth((p - 0.16) / 0.2);
    // on a narrow screen the drum and wall are pulled back to fit
    const fit = lerp(clamp(aspect * 1.15, 0.62, 1), 1, flying);

    for (const k of cards) {
      const c = k.c.map((v) => v * burst * fit);
      const X = k.X.map((v) => v * fit);
      const Y = k.Y.map((v) => v * fit);
      const here = project(c);
      const was = before[k.i] ?? here;
      before[k.i] = here;
      // smear along the way the card moved, plus outward while flying
      let vx = ((here[0] - was[0]) * 16) / dt * 3 + here[0] * 0.028 * flying;
      let vy = ((here[1] - was[1]) * 16) / dt * 3 + here[1] * 0.028 * flying;
      if (Math.hypot(here[0] - was[0], here[1] - was[1]) > 0.5) vx = vy = 0; // it jumped to the far end
      const ex = add(project(add(c, X, 0.5)), project(add(c, X, -0.5)), -1);
      const ey = add(project(add(c, Y, 0.5)), project(add(c, Y, -0.5)), -1);
      const det = ex[0] * ey[1] - ex[1] * ey[0];
      let bx = 0;
      let by = 0;
      // A card seen edge-on (small det) would get a wild smear; a smear under 3% of the card cannot be seen. Both are
      // drawn with one sample instead of four: in the turning drum that is nearly every card, and it was the GPU
      // overload that froze the whole page on phones.
      if (Math.abs(det) > 0.01) {
        bx = (vx * ey[1] - vy * ey[0]) / det;
        by = (vy * ex[0] - vx * ex[1]) / det;
        const length = Math.hypot(bx, by);
        if (length < 0.03) bx = by = 0;
        else if (length > 0.22) { bx *= 0.22 / length; by *= 0.22 / length; }
      }
      const normal = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]];
      const size = Math.hypot(...normal) || 1;
      const reach = Math.hypot(...X);
      gl.uniform3fv(at.uC, c);
      gl.uniform3fv(at.uX, X);
      gl.uniform3fv(at.uY, Y);
      gl.uniform3fv(at.uN, normal.map((v) => (v / size) * reach));
      gl.uniform2f(at.uBlur, lite ? 0 : bx, lite ? 0 : by);
      gl.uniform1f(at.uBend, k.bend);
      gl.uniform2f(at.uCell, k.i % CELLS, Math.floor(k.i / CELLS));
      gl.uniform1f(at.uAlpha, k.alpha);
      gl.uniform1f(at.uLight, clamp(0.82 + c[2] * 0.07, 0.4, 1.05));
      gl.drawArrays(gl.TRIANGLES, 0, 60);
    }
    frame = requestAnimationFrame(draw);
  };

  // rest while out of sight (another page, or scrolled past)
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !frame) {
      before = [];
      frame = requestAnimationFrame(draw);
    }
  }).observe(story);
}

if (typeof document !== 'undefined') {
  const story = document.getElementById('story');
  if (story) start(story);
}

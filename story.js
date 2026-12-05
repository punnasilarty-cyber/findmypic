// Home page "card story": one set of picture cards that flies as a tunnel, folds into a drum,
// then opens into a tilted wall and stays there. Plain WebGL, no library.
// The cards show library photos chosen by eye: activities without close-up faces, no documents with names.
// Drawn posters stand in until they load.
// To go back to the old hero, remove the <script src="story.js"> tag in index.html.

import { SUPABASE_URL } from './config.js';

// shortcut: a fixed list (visitors may not list the library). Edit it here to change the pictures;
// a photo deleted from the library simply leaves its drawn poster in place.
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

const WORDS = ['กีฬาสี', 'ไหว้ครู', 'ค่ายพักแรม', 'วิชาการ', 'ลอยกระทง', 'วันเด็ก', 'ดนตรี', 'จิตอาสา',
  'ทัศนศึกษา', 'ปัจฉิม', 'กีฬา', 'นิทรรศการ', 'วันครู', 'ชมรม', 'กิจกรรม', 'ประชุม'];
const INKS = [['#1546e0', '#fff'], ['#f4f1e8', '#16161a'], ['#f7c600', '#16161a'], ['#1c1c22', '#f7c600'], ['#e8442e', '#fff']];

// one picture per card, so none repeats: 48 on a wide screen, 35 on a narrow one
const CELLS = 8; // the sheet holds 8 by 8 pictures of 256 px

// put a photo over cell i, cropped from the middle to the card's 3:4
function place(sheet, i, photo) {
  const g = sheet.getContext('2d');
  const wide = Math.min(photo.naturalWidth, photo.naturalHeight * 0.75);
  const tall = wide / 0.75;
  g.drawImage(photo, (photo.naturalWidth - wide) / 2, (photo.naturalHeight - tall) / 2, wide, tall,
    (i % CELLS) * 256, Math.floor(i / CELLS) * 256, 256, 256);
}

// 16 made-up posters on one sheet, 4 by 4
function posters() {
  const sheet = Object.assign(document.createElement('canvas'), { width: 2048, height: 2048 });
  const g = sheet.getContext('2d');
  for (let i = 0; i < 16; i++) {
    const [back, ink] = INKS[i % INKS.length];
    g.save();
    g.translate((i % 4) * 512, Math.floor(i / 4) * 512);
    g.scale(512 / 384, 1); // drawn as 3:4, kept in a square cell
    g.fillStyle = back;
    g.fillRect(0, 0, 384, 512);
    const sky = g.createLinearGradient(0, 90, 0, 400);
    sky.addColorStop(0, ['#8fd0ff', '#ffb36b', '#9be3a8', '#c9a6ff'][i % 4]);
    sky.addColorStop(1, ['#fff3c4', '#ff6f91', '#1f7a5a', '#2b2f6b'][i % 4]);
    g.fillStyle = sky;
    g.fillRect(28, 120, 328, 300);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath();
    g.arc(90 + (i % 5) * 50, 180, 30, 0, 7);
    g.fill();
    // a few people
    g.fillStyle = 'rgba(22,22,26,0.82)';
    for (let k = 0; k < 2 + (i % 3); k++) {
      const x = 192 + (k - (1 + (i % 3)) / 2) * 82;
      const y = 300 + ((i + k) % 3) * 14;
      g.beginPath();
      g.arc(x, y, 28, 0, 7);
      g.fill();
      g.beginPath();
      g.ellipse(x, 420, 44, 420 - y - 22, 0, Math.PI, 0);
      g.fill();
    }
    g.fillStyle = ink;
    g.font = "700 60px 'LINE Seed Sans TH', 'Leelawadee UI', sans-serif";
    g.fillText(WORDS[i], 28, 92, 328);
    g.font = "400 22px 'LINE Seed Sans TH', 'Leelawadee UI', sans-serif";
    g.fillText('โรงเรียนสังขะวิทยาคม', 28, 470, 328);
    g.restore();
  }
  return sheet;
}

// the 16 posters repeated over the whole sheet, until the photos arrive
function blank() {
  const sheet = Object.assign(document.createElement('canvas'), { width: 2048, height: 2048 });
  const drawn = posters();
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) sheet.getContext('2d').drawImage(drawn, x * 1024, y * 1024, 1024, 1024);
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
  // a card that hardly moves needs one sample, not 9: far less work for a phone
  if (dot(uBlur, uBlur) < 0.00002) {
    float still = inside(vUv);
    gl_FragColor = vec4(picture(vUv) * uLight, 1.0) * still * uAlpha;
    return;
  }
  vec3 colour = vec3(0.0);
  float cover = 0.0;
  // red, green and blue are smeared from slightly different places: coloured edges when moving
  for (int i = 0; i < 9; i++) {
    float s = float(i) / 8.0 - 0.5;
    vec2 r = vUv + uBlur * (s + 0.22), g = vUv + uBlur * s, b = vUv + uBlur * (s - 0.22);
    vec3 m = vec3(inside(r), inside(g), inside(b));
    colour += vec3(picture(r).r, picture(g).g, picture(b).b) * m;
    cover += (m.r + m.g + m.b) / 3.0;
  }
  gl_FragColor = vec4(colour * uLight, cover) / 9.0 * uAlpha;
}`;

function start(story) {
  const canvas = story.querySelector('canvas');
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, powerPreference: 'high-performance' });
  if (!gl) return; // the old hero stays
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return console.warn('story:', gl.getProgramInfoLog(program));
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
  const image = async (src) => {
    const img = Object.assign(new Image(), { crossOrigin: 'anonymous', src });
    await img.decode();
    return img;
  };
  (async () => {
    await document.fonts.ready;
    const sheet = blank();
    upload(sheet);
    // shortcut: chosen once at load; a screen turned from tall to wide shows drawn posters on the extra cards
    const wanted = PHOTOS.slice(0, canvas.clientWidth < canvas.clientHeight ? 35 : 48);
    // in dozens, so the first pictures show without waiting for the last
    for (let from = 0; from < wanted.length; from += 12) {
      await Promise.allSettled(wanted.slice(from, from + 12).map(async (id, k) =>
        place(sheet, from + k, await image(`${SUPABASE_URL}/storage/v1/object/public/thumbs/${id}.jpg`))));
      upload(sheet);
    }
  })();

  const old = document.querySelector('.show');
  story.hidden = false;
  old.hidden = true;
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
  const project = ([x, y, z]) => { const w = Math.max(0.5, DISTANCE - z); return [(x * FOCAL) / w, (y * FOCAL) / w]; };
  const add = (a, b, k) => a.map((v, i) => v + b[i] * k);

  const draw = (now) => {
    frame = 0;
    if (!visible) return;
    // on 120-180 Hz screens draw every other refresh: an even pace looks smoother than a missed one
    if (now - last < 10) {
      frame = requestAnimationFrame(draw);
      return;
    }
    born ||= now;
    const time = (now - born) / 1000;
    const dt = Math.min(50, now - last || 16);
    last = now;
    const p = progress(time);
    story.style.setProperty('--intro', (1 - smooth((p - 0.1) / 0.14)).toFixed(3));
    story.style.setProperty('--outro', smooth((p - 0.84) / 0.12).toFixed(3));
    story.classList.toggle('ended', p > 0.9);
    story.classList.toggle('started', p < 0.17);

    if (time > nextWord) {
      nextWord = time + 2.2;
      word.textContent = words[spoken++ % words.length];
      word.animate([{ transform: 'translateY(0.6em)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 450, easing: 'cubic-bezier(0.2,0.8,0.2,1)' });
    }

    const ratio = Math.min(1.25, devicePixelRatio || 1);
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const aspect = width / Math.max(1, height);
    gl.uniform1f(at.uAspect, aspect);

    const n = aspect < 1 ? 35 : 48;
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
      if (Math.abs(det) > 0.002) {
        bx = (vx * ey[1] - vy * ey[0]) / det;
        by = (vy * ex[0] - vx * ex[1]) / det;
        const length = Math.hypot(bx, by);
        if (length > 0.22) { bx *= 0.22 / length; by *= 0.22 / length; }
      }
      const normal = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]];
      const size = Math.hypot(...normal) || 1;
      const reach = Math.hypot(...X);
      gl.uniform3fv(at.uC, c);
      gl.uniform3fv(at.uX, X);
      gl.uniform3fv(at.uY, Y);
      gl.uniform3fv(at.uN, normal.map((v) => (v / size) * reach));
      gl.uniform2f(at.uBlur, bx, by);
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

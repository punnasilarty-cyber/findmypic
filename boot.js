// The loading screen. Kept apart from app.js, so it still lets people in when that script fails.
const screen = document.getElementById('boot');
const behind = document.querySelectorAll('body > header, body > main, body > footer');
const root = document.documentElement;
// held here: the timers below can fire after the screen has been removed
const [bar, note, skip, reload] = ['bar', 'text', 'skip', 'reload'].map((id) => document.getElementById(`boot-${id}`));
let heard = false;
let closed = false;

behind.forEach((n) => (n.inert = true));
function enter() {
  if (closed) return;
  closed = true;
  behind.forEach((n) => (n.inert = false));
  root.classList.remove('booting');
  screen.classList.add('done');
  setTimeout(() => screen.remove(), 400);
}

// The bar only moves forward and glides to what has really loaded, so it never jumps back or freezes in steps;
// the screen opens once the bar has actually reached the end.
let target = 0;
let shown = 0;
let label = '';
function glide() {
  if (closed) return;
  shown = Math.min(target, shown + Math.max(0.4, (target - shown) * 0.12));
  bar.value = shown;
  note.textContent = shown < 100 && label ? `${label} ${Math.floor(shown)}%` : label;
  if (shown >= 100) return enter();
  requestAnimationFrame(glide);
}
addEventListener('findmypic-boot', ({ detail: { percent, text } }) => {
  if (!heard) requestAnimationFrame(glide);
  heard = true;
  target = Math.max(target, Math.min(100, percent));
  if (text) label = text;
});
skip.onclick = enter;
reload.onclick = () => location.reload();
setTimeout(() => (skip.hidden = false), 6000);
// a slow connection must not lock anyone out; a page whose script never started says so instead
setTimeout(() => {
  if (heard) return enter();
  note.textContent = 'โหลดไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่';
  reload.hidden = false;
}, 20000);

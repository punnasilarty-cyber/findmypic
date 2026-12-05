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

addEventListener('findmypic-boot', ({ detail: { percent, text } }) => {
  heard = true;
  bar.value = percent;
  if (text) note.textContent = text;
  if (percent >= 100) enter();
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

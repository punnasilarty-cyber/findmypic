// Motion only. Follows the device setting until the visitor presses the toggle. The app works the same without it.
const root = document.documentElement;
const saved = localStorage.getItem('findmypic-fx');
let on = saved ? saved === 'on' : !matchMedia('(prefers-reduced-motion: reduce)').matches;
const toggle = document.getElementById('fx-toggle');
function apply() {
  root.classList.toggle('fx', on);
  toggle?.setAttribute('aria-pressed', on);
  if (!on) ['--px', '--py'].forEach((v) => root.style.removeProperty(v));
}
toggle?.addEventListener('click', () => {
  on = !on;
  localStorage.setItem('findmypic-fx', on ? 'on' : 'off');
  apply();
});
apply();

// the picture wall leans toward the mouse
addEventListener('pointermove', (e) => {
  if (!on || e.pointerType === 'touch') return;
  root.style.setProperty('--px', (e.clientX / innerWidth - 0.5).toFixed(3));
  root.style.setProperty('--py', (e.clientY / innerHeight - 0.5).toFixed(3));
}, { passive: true });

export const motionOn = () => on;

export function countTo(node, total, text = (n) => n.toLocaleString('th-TH')) {
  if (!on || !total) return void (node.textContent = text(total));
  const start = performance.now();
  const tick = (now) => {
    const t = Math.max(0, Math.min(1, (now - start) / 700));
    node.textContent = text(Math.round(total * (1 - (1 - t) ** 3)));
    if (t < 1) requestAnimationFrame(tick);
  };
  tick(start);
}

const seen = new IntersectionObserver((entries) => entries.forEach((e) => {
  if (!e.isIntersecting) return;
  e.target.classList.add('in');
  seen.unobserve(e.target);
}), { threshold: 0.1 });
document.querySelectorAll('[data-reveal]').forEach((n) => seen.observe(n));

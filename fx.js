// Motion only; the app works the same without it.
// Shown to everyone, also where the device asks for less motion: the owner's choice (2026-12-04).
const root = document.documentElement;
const on = true;
root.classList.add('fx');

// the picture wall leans toward the mouse
const wall = document.querySelector('.wall');
addEventListener('pointermove', (e) => {
  if (!on || !wall || e.pointerType === 'touch' || scrollY > innerHeight) return;
  wall.style.setProperty('--px', (e.clientX / innerWidth - 0.5).toFixed(3));
  wall.style.setProperty('--py', (e.clientY / innerHeight - 0.5).toFixed(3));
}, { passive: true });

export const motionOn = () => on;

export function countTo(node, total, text = (n) => n.toLocaleString('th-TH'), ms = 700) {
  if (!on || !total) return void (node.textContent = text(total));
  const start = performance.now();
  const tick = (now) => {
    const t = Math.max(0, Math.min(1, (now - start) / ms));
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

// --- gold sparks rising through the hero; they rest when out of sight ---
const hero = null; // calm look; sparks: document.querySelector('.show')
if (hero) {
  const canvas = Object.assign(document.createElement('canvas'), { className: 'sparks', ariaHidden: 'true' });
  hero.prepend(canvas);
  const ctx = canvas.getContext('2d');
  // one glow drawn once, then stamped: much cheaper than a shadow per spark
  const glow = Object.assign(document.createElement('canvas'), { width: 32, height: 32 });
  const g = glow.getContext('2d');
  const fade = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  fade.addColorStop(0, '#fff6c2');
  fade.addColorStop(0.25, 'rgba(247, 198, 0, 0.9)');
  fade.addColorStop(1, 'rgba(247, 198, 0, 0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 32, 32);

  let sparks = [], frame = 0, visible = false, last = 0;
  const spark = (y = Math.random()) => ({
    x: Math.random(), y, size: 4 + Math.random() ** 3 * 22, speed: 0.02 + Math.random() * 0.06, phase: Math.random() * 6.3,
  });
  const draw = (now) => {
    frame = 0;
    if (!on || !visible) return void ctx.clearRect(0, 0, canvas.width, canvas.height);
    const step = Math.min(0.05, (now - last) / 1000);
    last = now;
    const { clientWidth: w, clientHeight: h } = canvas;
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    ctx.clearRect(0, 0, w, h);
    for (const p of sparks) {
      p.y -= p.speed * step;
      if (p.y < -0.05) Object.assign(p, spark(1.05));
      ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(now / 900 + p.phase));
      ctx.drawImage(glow, p.x * w + Math.sin(now / 1800 + p.phase) * 14, p.y * h, p.size, p.size);
    }
    frame = requestAnimationFrame(draw);
  };
  const wake = () => {
    if (frame || !on || !visible) return;
    if (!sparks.length) sparks = Array.from({ length: innerWidth < 760 ? 16 : 36 }, () => spark());
    last = performance.now();
    frame = requestAnimationFrame(draw);
  };
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    wake();
  }).observe(hero);
}

// --- cards lean toward the mouse ---
let leaning;
addEventListener('pointermove', (e) => {
  const card = false && e.pointerType === 'mouse' ? // calm look; leaning: on instead of false
    e.target.closest?.('.stats div, .steps li, .assure article') : null;
  if (leaning && leaning !== card) leaning.style.transform = '';
  leaning = card;
  if (!card) return;
  const box = card.getBoundingClientRect();
  const x = (e.clientX - box.left) / box.width - 0.5;
  const y = (e.clientY - box.top) / box.height - 0.5;
  card.style.transform = `perspective(700px) rotateX(${(-y * 10).toFixed(2)}deg) rotateY(${(x * 12).toFixed(2)}deg) translateY(-6px)`;
}, { passive: true });

// --- a short shower of gold when photos are found ---
export function burst() {
  if (!on) return;
  for (let i = 0; i < 48; i++) {
    const bit = Object.assign(document.createElement('i'), { className: 'bit', ariaHidden: 'true' });
    document.body.append(bit);
    const angle = Math.random() * Math.PI * 2;
    const far = 120 + Math.random() * 280;
    bit.animate([
      { transform: 'translate(0, 0) rotate(0)', opacity: 1 },
      { transform: `translate(${Math.cos(angle) * far}px, ${Math.sin(angle) * far + 180}px) rotate(${Math.random() * 720}deg)`, opacity: 0 },
    ], { duration: 900 + Math.random() * 700, easing: 'cubic-bezier(0.2, 0.7, 0.4, 1)' }).onfinish = () => bit.remove();
  }
}

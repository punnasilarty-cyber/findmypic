// "Add to home screen". The site works the same without it.
navigator.serviceWorker?.register('sw.js').catch((error) => console.warn('offline cache off:', error.message));

const button = document.getElementById('install');
const bar = document.getElementById('install-bar');
const NO_BAR = 'findmypic-install-no'; // closed with x: stay quiet for 14 days
const quiet = () => Date.now() - Number(localStorage.getItem(NO_BAR)) < 14 * 864e5;
const hide = () => (button.hidden = bar.hidden = true);
let offer = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  offer = e;
  button.hidden = false;
  bar.hidden = quiet();
});
const install = async () => {
  hide();
  offer?.prompt();
  offer = null;
};
button.onclick = document.getElementById('install-go').onclick = install;
document.getElementById('install-x').onclick = () => {
  localStorage.setItem(NO_BAR, Date.now());
  bar.hidden = true;
};
addEventListener('appinstalled', hide);

// iPhone and iPad have no install button to offer, only the Share menu
if (/iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone) {
  document.getElementById('install-ios').hidden = false;
  if (!quiet()) {
    document.getElementById('install-text').textContent = 'iPhone: กดปุ่มแชร์ แล้วเลือก "เพิ่มไปยังหน้าจอโฮม"';
    bar.hidden = false;
    document.getElementById('install-go').hidden = true;
  }
}

// A new release reaches an open tab by itself: on load and whenever the tab is shown again, the page is compared with
// the live one and reloaded if the stamped scripts differ. Not on the search and admin pages, where a reload would lose
// the photos someone just picked; those get the update on the next visit.
const stamps = (html) => [...html.matchAll(/src="([\w.-]+\.js\?v=\w+)"/g)].map((m) => m[1]).sort().join();
const mine = stamps(document.documentElement.outerHTML);
async function update() {
  if (/^#\/?(search|admin)/.test(location.hash) || !mine) return;
  try {
    const live = await (await fetch(location.pathname, { cache: 'no-store' })).text();
    if (stamps(live) && stamps(live) !== mine && sessionStorage.getItem('findmypic-updated') !== stamps(live)) {
      sessionStorage.setItem('findmypic-updated', stamps(live)); // once per release: never a reload loop
      location.reload();
    }
  } catch {}
}
setTimeout(update, 3000);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && update());

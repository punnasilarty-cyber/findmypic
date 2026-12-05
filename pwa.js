// "Add to home screen". The site works the same without it.
navigator.serviceWorker?.register('sw.js').catch((error) => console.warn('offline cache off:', error.message));

const button = document.getElementById('install');
let offer = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  offer = e;
  button.hidden = false;
});
button.onclick = async () => {
  button.hidden = true;
  offer?.prompt();
  offer = null;
};
addEventListener('appinstalled', () => (button.hidden = true));

// iPhone and iPad have no install button to offer, only the Share menu
if (/iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone) document.getElementById('install-ios').hidden = false;

// Light or dark: the saved choice, else what the device asks for. Loaded in <head>, so no flash.
(() => {
  const KEY = 'findmypic-theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const apply = () => {
    const theme = localStorage.getItem(KEY) ?? (system.matches ? 'dark' : 'light');
    root.dataset.theme = theme;
    document.getElementById('theme')?.setAttribute('aria-label', theme === 'dark' ? 'เปลี่ยนเป็นโหมดสว่าง' : 'เปลี่ยนเป็นโหมดมืด');
  };
  apply();
  system.addEventListener('change', apply);
  addEventListener('storage', apply); // another tab changed it
  addEventListener('DOMContentLoaded', () => {
    apply();
    const button = document.getElementById('theme');
    if (button) button.onclick = () => {
      localStorage.setItem(KEY, root.dataset.theme === 'dark' ? 'light' : 'dark');
      apply();
    };
  });
})();

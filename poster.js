// The poster as a PNG: drawn from what the page already shows (same words, same pictures, same
// places), so the page stays the one thing to edit. 6 pixels per millimetre of the A4 sheet.
const sheet = document.querySelector('main');

document.getElementById('save').onclick = async () => {
  await Promise.all([...sheet.querySelectorAll('img')].map((img) => img.decode()));
  const page = sheet.getBoundingClientRect();
  const k = 1260 / page.width;
  const canvas = Object.assign(document.createElement('canvas'), { width: 1260, height: Math.round(page.height * k) });
  const g = canvas.getContext('2d');
  const place = (r) => [(r.left - page.left) * k, (r.top - page.top) * k, r.width * k, r.height * k];
  const px = (value) => parseFloat(value) * k;

  // backgrounds, borders and the round step numbers
  const box = (el, style, rect) => {
    const [x, y, w, h] = rect;
    g.beginPath();
    g.roundRect(x, y, w, h, style.borderRadius.endsWith('%') ? w / 2 : px(style.borderRadius));
    if (style.backgroundColor !== 'rgba(0, 0, 0, 0)') {
      g.fillStyle = style.backgroundColor;
      g.fill();
    }
    if (el.tagName === 'HEADER') {
      g.fillStyle = style.borderBottomColor;
      g.fillRect(x, y + h - px(style.borderBottomWidth), w, px(style.borderBottomWidth));
    } else if (parseFloat(style.borderTopWidth)) {
      g.lineWidth = px(style.borderTopWidth);
      g.strokeStyle = style.borderTopColor;
      g.stroke();
    }
  };
  for (const el of [sheet, ...sheet.querySelectorAll('*')]) box(el, getComputedStyle(el), place(el.getBoundingClientRect()));

  for (const img of sheet.querySelectorAll('img')) {
    const style = getComputedStyle(img);
    const [x, y, w, h] = place(img.getBoundingClientRect());
    const inset = px(style.paddingTop) + px(style.borderTopWidth);
    g.imageSmoothingEnabled = !img.classList.contains('qr');
    g.drawImage(img, x + inset, y + inset, w - 2 * inset, h - 2 * inset);
  }

  // words, line by line where the browser put them
  g.textBaseline = 'middle';
  const write = (text, style, rect) => {
    const [x, y, , h] = place(rect);
    g.font = `${style.fontWeight} ${px(style.fontSize)}px ${style.fontFamily}`;
    g.fillStyle = style.color;
    g.fillText(text, x, y + h / 2);
  };
  const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const style = getComputedStyle(node.parentElement);
    // Thai has no spaces between words, so find where each line breaks letter by letter
    let line = null;
    for (let i = 0; i < node.length; i++) {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const rect = range.getClientRects()[0];
      if (!rect) continue;
      if (line && Math.abs(rect.top - line.rect.top) > rect.height / 2) {
        write(line.text.trim(), style, line.rect);
        line = null;
      }
      if (line) line.text += node.data[i];
      else if (node.data[i].trim()) line = { text: node.data[i], rect };
    }
    if (line) write(line.text.trim(), style, line.rect);
  }
  // the step numbers come from CSS, which the walk above cannot see
  sheet.querySelectorAll('li').forEach((li, i) => {
    const style = getComputedStyle(li, '::before');
    const [x, y, w] = place(li.getBoundingClientRect());
    const size = px(style.width);
    g.beginPath();
    g.arc(x + w / 2, y + size / 2, size / 2, 0, Math.PI * 2);
    g.fillStyle = style.backgroundColor;
    g.fill();
    g.fillStyle = style.color;
    g.font = `700 ${px(style.fontSize)}px ${style.fontFamily}`;
    g.textAlign = 'center';
    g.fillText(i + 1, x + w / 2, y + size / 2);
    g.textAlign = 'start';
  });

  canvas.toBlob((blob) => {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'findmypic-poster.png' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
};

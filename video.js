const url = location.origin + location.pathname;
const msg = document.getElementById('msg');
document.getElementById('share').addEventListener('click', async () => {
  const data = { title: 'FindMyPic SKW', text: 'ในรูปกิจกรรมของโรงเรียน มีคุณอยู่ไหม? ดูวิธีค้นหารูปของตัวเอง', url };
  try {
    if (navigator.share) return await navigator.share(data);
    await navigator.clipboard.writeText(url);
    msg.textContent = 'คัดลอกลิงก์แล้ว';
  } catch (e) { if (e.name !== 'AbortError') msg.textContent = url; }
});

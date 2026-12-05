// One action per screen. Pictures are drawings, not screenshots. Nothing is sent or saved except the step number.
const $ = (id) => document.getElementById(id);

const win = (url, body) => `<figure><div class="win"><div class="bar"><i></i><i></i><i></i><span>${url}</span></div><div class="pane">${body}</div></div><figcaption><b>ภาพจำลอง</b> กดตรงกรอบเหลือง</figcaption></figure>`;
const hit = (text, cls = 'btn') => `<span class="${cls} hit" data-n="👆">${text}</span>`;
const box = (text, cls = 'opt') => `<span class="${cls}">${text}</span>`;
const open = (url, label) => `<a class="button primary big" href="${url}" target="_blank" rel="noopener">${label} ↗</a>`;
const copy = (text) => `<div class="copy"><code>${text}</code><button type="button" class="button" data-copy="${text}">คัดลอก</button></div>`;
const right = (html) => `<div class="side wide">${html}</div>`;
const dialog = (html) => `<div class="dialog">${html}</div>`;

const DEV = 'developers.facebook.com';
const EXP = 'developers.facebook.com/tools/explorer';
const NEW = 'developers.facebook.com/apps/creation';

// [part, title, what to do, extra control, picture, what you should see, help]
const steps = [
  ['เตรียมตัว', 'นั่งหน้าคอมพิวเตอร์ แล้วเปิด Chrome', ['ใช้คอมพิวเตอร์ ไม่ใช้มือถือ', 'เปิดโปรแกรม Chrome (วงกลมสีแดง เขียว เหลือง)'], '', '', 'มีหน้าต่าง Chrome เปิดอยู่', 'ไม่มี Chrome ใช้ Microsoft Edge ก็ได้'],
  ['เตรียมตัว', 'ล็อกอิน Facebook ของคุณ', ['กดปุ่มสีเหลืองด้านล่าง', 'ล็อกอินบัญชีที่<b>เป็นแอดมินเพจโรงเรียน</b>', 'พิมพ์รหัสผ่านในหน้าของ Facebook เท่านั้น', 'เสร็จแล้วกลับมาแท็บนี้'], open('https://www.facebook.com/', 'เปิด Facebook'), '', 'เห็นหน้าฟีด Facebook ที่มีชื่อคุณ', 'ถ้าไม่แน่ใจว่าเป็นแอดมินไหม ลองเปิดเพจโรงเรียน ถ้ามีปุ่มจัดการเพจ แปลว่าใช่'],
  ['สมัคร (ทำครั้งเดียว)', 'เปิดหน้าสมัครนักพัฒนา', ['กดปุ่มสีเหลือง', 'ถ้ามีปุ่ม <b>Get Started</b> ให้กด'], open('https://developers.facebook.com/async/registration', 'เปิดหน้าสมัคร'), win(DEV, `<div class="line between"><b>Meta for Developers</b>${hit('Get Started')}</div><div class="blk"></div>`), 'ขึ้นหน้าให้กดยอมรับข้อตกลง', 'ถ้าเห็นเมนู <b>My Apps</b> แปลว่าเคยสมัครแล้ว กด “ทำแล้ว” ผ่านไปได้ 4 ข้อ'],
  ['สมัคร (ทำครั้งเดียว)', 'กด Next ที่หน้าข้อตกลง', ['อ่านข้อตกลง', 'กดปุ่ม <b>Next</b>'], '', win(DEV, dialog(`<b>Platform Terms</b><div class="blk"></div><div class="line end">${hit('Next')}</div>`)), 'ขึ้นหน้าให้ยืนยันบัญชี', 'ปุ่มกดไม่ได้ ให้เลื่อนหน้าลงล่างสุดก่อน'],
  ['สมัคร (ทำครั้งเดียว)', 'ใส่เบอร์โทร แล้วใส่รหัสที่ได้', ['ใส่เบอร์โทรของคุณ', 'รอ SMS หรืออีเมลจาก Meta', 'พิมพ์รหัสนั้นลงในหน้า Meta', 'ถ้าถามอีเมล ก็ยืนยันแบบเดียวกัน', '<b>อย่าบอกรหัสนี้ใคร</b>'], '', win(DEV, dialog(`<label>Phone number</label>${box('08X-XXX-XXXX', 'field')}<label>รหัสที่ได้</label>${hit('• • • • • •', 'field')}`)), 'ผ่านไปหน้าเลือกอาชีพ', 'ไม่ได้ SMS รอ 2 นาทีแล้วกดส่งใหม่'],
  ['สมัคร (ทำครั้งเดียว)', 'เลือกอาชีพ', ['เลือก <b>Student</b> (หรือข้อที่ตรงกับคุณ)', 'กดปุ่มยืนยันด้านล่าง'], '', win(DEV, dialog(`<b>Your role</b>${box('○ Developer')}${hit('◉ Student', 'opt')}${box('○ อื่น ๆ')}`)), 'มุมขวาบนมีคำว่า <b>My Apps</b>', 'สมัครไม่ได้เพราะอายุหรือบัญชีใหม่ ให้แอดมินเพจคนอื่นทำแทน'],
  ['สร้างแอป (ทำครั้งเดียว)', 'เปิดหน้าสร้างแอป', ['กดปุ่มสีเหลือง', '“แอป” ตรงนี้ไม่ต้องติดตั้ง ไม่ต้องเขียนโปรแกรม เป็นแค่การลงชื่อกับ Meta'], open('https://developers.facebook.com/apps/creation/', 'เปิดหน้าสร้างแอป'), '', 'ขึ้นช่องให้ใส่ชื่อแอป', 'ถ้าขึ้นหน้ารายการแอป ให้กดปุ่ม <b>Create App</b>'],
  ['สร้างแอป (ทำครั้งเดียว)', 'ตั้งชื่อ ใส่อีเมล กด Next', ['ช่องชื่อ: กดคัดลอกคำข้างล่าง แล้วไปวาง (กด Ctrl กับ V พร้อมกัน)', 'ช่องอีเมล: ใส่อีเมลของคุณ', 'กด <b>Next</b>'], copy('MyPicSchool'), win(NEW, `<label>App name</label>${box('MyPicSchool', 'field')}<label>App contact email</label>${box('อีเมลของคุณ', 'field')}<div class="line end">${hit('Next')}</div>`), 'ขึ้นหน้า Use cases', 'ถ้าบอกว่าชื่อใช้ไม่ได้ ตั้งชื่ออื่นที่ไม่มีคำว่า FB, Face, Insta'],
  ['สร้างแอป (ทำครั้งเดียว)', 'ติ๊กข้อ “จัดการเพจ” กด Next', ['หาข้อ <b>Manage everything on your Page</b>', 'ติ๊กข้อนี้<b>ข้อเดียว</b>', 'กด <b>Next</b>'], '', win(NEW, `<b>Use cases</b>${hit('☑ Manage everything on your Page', 'opt')}${box('☐ ข้ออื่น', 'opt dim')}<div class="line end">${box('Next', 'btn')}</div>`), 'ขึ้นหน้า Business', 'หาไม่เจอ ให้เลื่อนดูทั้งรายการ หรือส่งภาพหน้าจอมาถามผม'],
  ['สร้างแอป (ทำครั้งเดียว)', 'ไม่ผูกบัญชีธุรกิจ กด Next', ['เลือกข้อ <b>I don’t want to connect a business portfolio yet.</b>', '(แปลว่า ยังไม่ผูกบัญชีธุรกิจ)', 'กด <b>Next</b>'], '', win(NEW, `${box('○ A verified business portfolio')}${hit('◉ I don’t want to connect a business portfolio yet.', 'opt')}<div class="line end">${box('Next', 'btn')}</div>`), 'ขึ้นหน้า Requirements', 'ถ้าไม่มีหน้านี้ ข้ามได้'],
  ['สร้างแอป (ทำครั้งเดียว)', 'กด Next แล้วกด Go to dashboard', ['หน้า Requirements กด <b>Next</b>', 'หน้าสรุป กด <b>Go to dashboard</b>', 'ถ้าถามรหัสผ่าน ใส่ในหน้า Facebook เท่านั้น'], '', win(NEW, `<b>Overview</b><div class="blk"></div><div class="line end">${hit('Go to dashboard')}</div>`), 'เข้าหน้าแอป มีชื่อ MyPicSchool อยู่ด้านบน', 'ไม่ต้องกด Publish หรือ App Review ใด ๆ'],
  ['สร้างแอป (ทำครั้งเดียว)', 'เข้าเมนู Use cases กด Customize', ['มองเมนูด้านซ้าย กด <b>Use cases</b>', 'ที่แถวจัดการเพจ กด <b>Customize</b>'], '', win(DEV + ' · แอปของคุณ', `<div class="cols"><div class="line between"><span>Manage everything on your Page</span>${hit('Customize')}</div><div class="side">${box('Dashboard', 'field')}${box('Use cases', 'field')}</div></div>`), 'เห็นรายชื่อสิทธิ์ที่ขึ้นต้นด้วย pages_', 'บางหน้ามีการ์ดบน Dashboard เขียนว่า Customize the … use case กดอันนั้นได้'],
  ['สร้างแอป (ทำครั้งเดียว)', 'กด Add ที่ pages_read_engagement', ['หาแถว <code>pages_read_engagement</code>', 'กดปุ่ม <b>Add</b> ท้ายแถว'], '', win(DEV + ' · Use cases', `<div class="line between"><span>pages_show_list</span><span class="ok">เพิ่มแล้ว</span></div><div class="line between"><span>pages_read_engagement</span>${hit('Add')}</div>`), 'ทั้งสองแถวขึ้นว่าเพิ่มแล้ว', '<b>ข้อนี้ข้ามไม่ได้</b> ไม่งั้นอีก 3 ข้อจะหาคำนี้ไม่เจอ'],
  ['ขอโทเคน', 'เปิด Graph API Explorer', ['กดปุ่มสีเหลือง', 'หน้านี้ดูซับซ้อน แต่เราใช้แค่แถบด้านขวา'], open('https://developers.facebook.com/tools/explorer/', 'เปิด Explorer'), '', 'เห็นแถบด้านขวามีคำว่า Meta App', 'จอแคบไป ให้ขยายหน้าต่าง Chrome ให้เต็มจอ'],
  ['ขอโทเคน', 'เลือกแอปของคุณ', ['แถบขวา ช่อง <b>Meta App</b>', 'กดแล้วเลือก <b>MyPicSchool</b>'], '', win(EXP, right(`<label>Meta App</label>${hit('MyPicSchool ▾', 'field')}<label>User or Page</label>${box('User Token ▾', 'field')}`)), 'ช่อง Meta App เขียนชื่อแอปของคุณ', 'ไม่มีชื่อในรายการ กดรีเฟรชหน้า (ปุ่ม F5)'],
  ['ขอโทเคน', 'เพิ่มสิทธิ์ข้อที่ 1', ['แถบขวา กด <b>Add a Permission</b>', 'กดคัดลอกคำข้างล่าง วางในช่องค้นหา', 'กดเลือกคำนั้น'], copy('pages_show_list'), win(EXP, right(`<label>Permissions</label>${hit('Add a Permission ▾', 'field')}<span class="chip">pages_show_list ✕</span>`)), 'มี pages_show_list อยู่ในรายการ', 'สิทธิ์ของเพจอาจซ่อนในกลุ่ม Events, Groups and Pages'],
  ['ขอโทเคน', 'เพิ่มสิทธิ์ข้อที่ 2', ['ทำแบบข้อที่แล้วอีกครั้ง ด้วยคำนี้'], copy('pages_read_engagement'), win(EXP, right(`<label>Permissions</label>${box('Add a Permission ▾', 'field')}<span class="chip">pages_show_list ✕</span>${hit('pages_read_engagement ✕', 'chip')}`)), 'มีครบ 2 คำในรายการ', 'หาไม่เจอ แปลว่ายังไม่ได้กด Add ในแอป กด “ย้อนกลับ” ไปข้อ 13'],
  ['ขอโทเคน', 'กดปุ่มขอโทเคน', ['กด <b>Generate Access Token</b> (บางทีเขียน Get Access Token)'], '', win(EXP, right(`<label>Access Token</label>${box('(ว่าง)', 'field')}${hit('Generate Access Token')}`)), 'มีหน้าต่าง Facebook เด้งขึ้นมา', 'ไม่เด้ง ให้ดูที่ช่องที่อยู่เว็บ มีไอคอนบล็อก pop-up ให้กดอนุญาต'],
  ['ขอโทเคน', 'อนุญาตเพจโรงเรียน', ['กด <b>ดำเนินการต่อ / Continue</b>', 'ติ๊กเลือก<b>เพจโรงเรียน</b>', 'กดต่อไปจนถึง <b>บันทึก / Save</b>', 'หน้าต่างจะปิดเอง'], '', win('facebook.com/dialog', dialog(`<b>เลือกเพจ</b>${hit('☑ เพจโรงเรียนของคุณ', 'opt')}${box('☐ เพจอื่น')}<div class="line end">${box('ดำเนินการต่อ', 'btn')}</div>`)), 'ช่อง Access Token มีตัวอักษรยาว ๆ', 'ไม่มีให้เลือกเพจ ไปที่การตั้งค่า Facebook → Business integrations → ลบ MyPicSchool แล้วกดขอใหม่'],
  ['ขอโทเคน', 'เปลี่ยนเป็นโทเคนของเพจ', ['กดช่อง <b>User or Page</b>', 'ใต้คำว่า <b>Page Access Tokens</b> กด<b>ชื่อเพจโรงเรียน</b>', '<b>ข้อนี้คนพลาดบ่อยที่สุด</b>'], '', win(EXP, right(`<label>User or Page</label>${box('User Token ▾', 'field')}<div class="pick-menu"><small>User Token</small><span>Get User Access Token</span><small>Page Access Tokens</small>${hit('เพจโรงเรียนของคุณ', 'on')}</div>`)), 'ช่อง User or Page เขียนชื่อเพจ', 'ไม่มีหัวข้อ Page Access Tokens แปลว่ายังไม่ได้ติ๊กเพจในข้อที่แล้ว'],
  ['ขอโทเคน', 'ลองเช็กว่าถูกโทเคนไหม', ['กดคัดลอกคำข้างล่าง', 'ลบของเดิมในช่องคำสั่งด้านบน แล้ววาง', 'กด <b>Submit</b>'], copy('me?fields=name,category'), win(EXP, `<div class="line">${box('me?fields=name,category', 'field grow')}${hit('Submit')}</div><pre>{\n  "name": "เพจโรงเรียน",\n  <mark>"category": "School"</mark>\n}</pre>`), 'ผลขึ้น<b>ชื่อเพจ</b> และมีบรรทัด category', 'ถ้าขึ้นชื่อตัวคุณหรือขึ้น error กด “ย้อนกลับ” ไปเลือกชื่อเพจใหม่'],
  ['ขอโทเคน', 'คัดลอกโทเคน', ['กดไอคอนคัดลอกข้างช่อง <b>Access Token</b>', 'อย่าส่งให้ใคร อย่าแคปจอ'], '', win(EXP, right(`<label>Access Token</label><div class="line">${box('EAA••••••••••••', 'field grow')}${hit('⧉')}</div>`)), 'คัดลอกแล้ว (บางทีไม่มีข้อความบอก)', 'ไม่มีไอคอน ให้คลิกในช่อง กด Ctrl+A แล้ว Ctrl+C'],
  ['ดึงรูป', 'เปิดหน้าแอดมิน FindMyPic', ['กดปุ่มสีเหลือง', 'เข้าสู่ระบบด้วย Google', 'กดแท็บ <b>เพิ่มรูป</b>'], open('./#/admin', 'เปิดหน้าแอดมิน'), '', 'เห็นกล่อง “ดึงรูปจากเพจ Facebook”', 'คัดลอกอย่างอื่นทับไปแล้ว กลับไปคัดลอกโทเคนใหม่ที่ข้อก่อน'],
  ['ดึงรูป', 'วางโทเคน แล้วกดตรวจ', ['คลิกในช่องโทเคน', 'กด Ctrl กับ V พร้อมกัน', 'กด <b>ตรวจการเชื่อมต่อ</b>'], '', win('FindMyPic · แอดมิน', `<div class="line">${box('••••••••••••', 'field grow')}${hit('ตรวจการเชื่อมต่อ')}</div><div class="card-ok"><b>เพจโรงเรียนของคุณ</b><small>โทเคนหมดอายุ: อีก 60 นาที</small></div>`), 'ป้ายสีเขียว “เชื่อมต่อสำเร็จ” และชื่อเพจถูกต้อง', 'ป้ายแดง อ่านข้อความใต้ช่อง ส่วนใหญ่แก้โดยกลับไปทำข้อ 14 ใหม่'],
  ['ดึงรูป', 'กดดึงรูป', ['กด <b>ดึงรูปจากเพจนี้</b>', 'อย่าปิดหน้านี้', 'ครั้งแรกกด <b>หยุด</b> ตอนได้สัก 50 รูป'], '', win('FindMyPic · แอดมิน', `${hit('ดึงรูปจากเพจนี้')}<div class="card-ok"><b>เพิ่มใหม่ 12</b><small>เจอในเพจ 12 · ไม่สำเร็จ 0</small></div>`), 'ตัวเลข “เพิ่มใหม่” เพิ่มขึ้นเรื่อย ๆ', 'ปุ่มเป็นสีเทา รอข้อความ “ตัวอ่านใบหน้าพร้อมแล้ว”'],
];

const SKIP_TO = steps.findIndex(([part]) => part === 'ขอโทเคน');
const saved = () => Number(localStorage.getItem('findmypic-token-step')) || 0;
let at = Math.min(Math.max(saved(), 0), steps.length);

function render(focus) {
  localStorage.setItem('findmypic-token-step', at);
  $('meter').max = steps.length;
  $('meter').value = at;
  $('back').disabled = at === 0;
  const done = at === steps.length;
  $('next').hidden = done;
  $('skip').hidden = at >= SKIP_TO;
  if (done) {
    $('count').textContent = `ครบ ${steps.length} ข้อแล้ว`;
    $('card').innerHTML = '<h2 tabindex="-1">เสร็จแล้ว 🎉</h2><p>ครั้งต่อไปโทเคนจะหมดอายุแล้ว ให้เริ่มที่ “ขอโทเคนใหม่” ได้เลย ไม่ต้องสมัครหรือสร้างแอปอีก</p>';
  } else {
    const [part, title, todo, control, picture, ok, help] = steps[at];
    $('count').textContent = `${part} · ข้อ ${at + 1} จาก ${steps.length}`;
    $('card').innerHTML = `<h2 tabindex="-1">${title}</h2><ul class="todo-list">${todo.map((t) => `<li>${t}</li>`).join('')}</ul>${control}${picture}
      <div class="seen"><b>✓ ทำถูกแล้วจะเห็น</b><p>${ok}</p></div><details class="stuck"><summary>ไม่เหมือน? กดตรงนี้</summary><p>${help}</p></details>`;
  }
  if (focus) {
    $('card').querySelector('h2').focus({ preventScroll: true });
    scrollTo({ top: 0, behavior: 'instant' });
  }
}
const go = (n) => {
  at = Math.min(Math.max(n, 0), steps.length);
  render(true);
};
$('next').onclick = () => go(at + 1);
$('back').onclick = () => go(at - 1);
$('skip').onclick = () => go(SKIP_TO);
$('restart').onclick = () => go(0);
$('card').onclick = async (e) => {
  const button = e.target.closest('[data-copy]');
  if (!button) return;
  try {
    await navigator.clipboard.writeText(button.dataset.copy);
    button.textContent = 'คัดลอกแล้ว ✓';
  } catch {
    button.textContent = 'คัดลอกไม่ได้ ลากเลือกเอง';
  }
};
render(false);

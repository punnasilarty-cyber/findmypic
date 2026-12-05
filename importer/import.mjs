// Adds the Page's photos from this computer:  node importer/import.mjs [all|new|uploaded|posts|<album id>]
// Ctrl+C stops after the photos in hand; run it again to carry on (photos already in are skipped).
import { createInterface } from 'node:readline';
import { pagePhotos, checkToken, explain, pickImage } from '../fb.js';
import { ahead, space } from '../library.js';
import { loadReader } from './read.mjs';
import { recent } from './recent.mjs';
import { connect } from './cloud.mjs';
import { compare, median, GOOD } from './check.mjs';

const SPACE_EVERY = 20;
const from = process.argv[2] ?? 'all';

// typed or pasted without showing on screen; kept only in memory
const askHidden = (question) => new Promise((ok) => {
  const lines = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  lines._writeToOutput = () => {};
  lines.question('', (answer) => {
    lines.close();
    process.stdout.write('\n');
    ok(answer.trim());
  });
  // after question(): it clears the line, which would wipe a prompt written before it
  process.stdout.write(question);
});

const download = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`โหลดรูปไม่ได้ (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
};

async function sameAsSite(cloud, token, readPhoto) {
  const byPhoto = Map.groupBy(await cloud.siteFaces(), (f) => f.photo_id);
  const scores = [];
  for (const [id, site] of [...byPhoto].slice(0, 5)) {
    const body = await (await fetch(`https://graph.facebook.com/${encodeURIComponent(id.slice(3))}?fields=images&access_token=${encodeURIComponent(token)}`)).json();
    const url = pickImage(body.images ?? []);
    if (!url) continue;
    scores.push(...compare(site, (await readPhoto(await download(url))).faces));
    if (scores.length >= 10) break;
  }
  if (!scores.length) throw new Error('ยังไม่มีรูปที่เว็บอ่านไว้ให้เทียบ ดึงจากหน้าเว็บสักสองสามรูปที่มีคนก่อน แล้วรันใหม่');
  const middle = median(scores);
  console.log(`เทียบกับหน้าเว็บ ${scores.length} ใบหน้า ค่ากลางความตรงกัน ${middle.toFixed(3)} (ต้องได้ ${GOOD} ขึ้นไป)`);
  if (middle < GOOD) throw new Error('ตัวเลขใบหน้าไม่ตรงกับหน้าเว็บ ไม่บันทึกอะไร');
}

async function noRoom(cloud) {
  const [row] = await cloud.rpc('space_used');
  return space(row).full ? 'พื้นที่ Supabase ใกล้เต็ม (เกิน 90%)' : '';
}

async function main() {
  console.log('กำลังโหลดตัวอ่านใบหน้า…');
  // DirectML = the graphics card on Windows; without a usable one the CPU does it. Either way
  // sameAsSite below refuses numbers that differ from the website's.
  let card = true;
  const readPhoto = await loadReader(['dml']).catch(() => {
    card = false;
    return loadReader();
  });
  console.log(`ตัวอ่านใบหน้า: ${card ? 'การ์ดจอ' : 'CPU'}`);
  const cloud = await connect();
  console.log('เข้าสู่ระบบแอดมินแล้ว');
  const token = await askHidden('วาง Page access token แล้วกด Enter (จะไม่แสดงบนจอ): ');
  const page = await checkToken(token);
  console.log(`เพจ: ${page.name}`);
  await sameAsSite(cloud, token, readPhoto);

  const known = await cloud.known();
  console.log(`ในคลังมีแล้ว ${known.size} รูป กำลังดึง… (กด Ctrl+C เพื่อหยุด)`);
  const n = { added: 0, skipped: 0, failed: 0 };
  const saving = new Set();
  let begun = 0;
  let read = 0;
  let stop = '';
  process.once('SIGINT', () => {
    stop = 'คุณสั่งหยุด';
    console.log('\nกำลังเก็บรูปที่ค้างให้เสร็จก่อน…');
  });
  const since = Date.now();
  const job = async (item) => (known.has(item.id) ? null : download(item.bigger ? await item.bigger().catch(() => item.source) : item.source));
  const fail = (item, error) => {
    n.failed++;
    console.log(`  ไม่สำเร็จ ${item.id}: ${error.message}`);
  };
  try {
    for await (const { item, value, error } of ahead(from === 'new' ? recent((part) => pagePhotos(token, fetch, part), known) : pagePhotos(token, fetch, from), 4, job)) {
      if (stop) break;
      if (known.has(item.id)) {
        n.skipped++;
        // photos imported before posts were tracked learn where they were posted
        if (item.postLink && !known.get(item.id)) await cloud.setPost(item).then(() => known.set(item.id, true), () => {});
        continue;
      }
      if (begun++ % SPACE_EVERY === 0 && (stop = await noRoom(cloud))) break;
      try {
        if (error) throw error;
        const photo = await readPhoto(value);
        read++;
        const task = cloud.save(item, photo)
          .then(() => n.added++, (why) => fail(item, why))
          .finally(() => saving.delete(task));
        saving.add(task);
        console.log(`${read}. ${item.name} ${item.album ?? 'โพสต์'} · ${photo.faces.length} ใบหน้า · รูปละ ${((Date.now() - since) / 1000 / read).toFixed(1)} วินาที`);
        if (saving.size >= 3) await Promise.race(saving);
      } catch (why) {
        fail(item, why);
      }
    }
  } finally {
    await Promise.all(saving);
    console.log(`\n${stop ? `หยุดเพราะ${stop}` : 'จบ'}: เพิ่มใหม่ ${n.added} · มีอยู่แล้ว ${n.skipped} · ไม่สำเร็จ ${n.failed}`);
  }
}

main().then(() => process.exit(0), (error) => {
  console.error(error.code ? explain(error).text : error.message);
  process.exit(1);
});

# FindMyPic: โครงสร้างระบบ (ร่าง 2026-12-04)

ต่อจาก `2026-12-04-findmypic-design.md` ตอนนี้ทุกอย่างอยู่ในเบราว์เซอร์เครื่องเดียว
เอกสารนี้วางระบบจริงให้นักเรียนทั้งโรงเรียนค้นจากมือถือตัวเองได้

## ภาพรวม

```
 Facebook Page ──Graph API──▶ [หน้าแอดมิน]  อ่านใบหน้าในเบราว์เซอร์
                                   │ บันทึกรูปย่อ + ตัวเลขใบหน้า
                                   ▼
                     ┌──────── Supabase ────────┐
                     │ Auth   ใครเข้าได้          │
                     │ Postgres + pgvector       │
                     │   photos, faces, ...      │
                     │ Storage  รูปย่อ (private)  │
                     │ RPC  find_my_photos()     │
                     └───────────▲──────────────┘
                                 │ ส่งแค่ตัวเลข 128 ค่า
 [มือถือนักเรียน]  ถ่ายสด ▶ อ่านหน้าในเครื่อง ─┘ ◀ ได้รายการรูป + ลิงก์โพสต์
```

หลักการ: **ภาพใบหน้าไม่ออกจากเครื่อง** และ**นักเรียนอ่านข้อมูลใบหน้าคนอื่นตรง ๆ ไม่ได้** ต้องผ่าน RPC เท่านั้น

## ส่วนประกอบ

| ส่วน | ทำอะไร | ของที่มีแล้ว |
|---|---|---|
| หน้าเว็บ (static) | หน้าค้นหา + แผงแอดมิน, โฮสต์ GitHub Pages ได้ | `index.html`, `app.js`, `style.css` |
| ตัวอ่านใบหน้า | `@vladmandic/face-api` ในเบราว์เซอร์ ทั้งตอนเก็บและตอนค้น (ต้องเป็นตัวเดียวกันเสมอ) | `readFaces()` |
| ตัวดึงเพจ | Graph API `/me/photos?type=uploaded` ด้วย Page token | `fb.js` |
| ฐานข้อมูล | Supabase Postgres + pgvector | ยังไม่มี |
| ที่เก็บรูปย่อ | Supabase Storage bucket `thumbs` (private, signed URL) | ยังไม่มี |
| การเทียบหน้า | RPC `find_my_photos` ในฐานข้อมูล | ตรรกะเดียวกับ `match.js` |

## ฐานข้อมูล

```sql
create extension if not exists vector;

create table photos (
  id          text primary key,          -- 'fb:<photo id>'
  fb_link     text,                      -- ลิงก์กลับไปโพสต์
  taken_at    date,
  thumb_path  text not null,             -- ใน bucket thumbs
  hidden      boolean not null default false,  -- แอดมินซ่อน / มีคนขอลบ
  indexed_at  timestamptz not null default now()
);

create table faces (
  id        bigserial primary key,
  photo_id  text not null references photos on delete cascade,
  embedding vector(128) not null,
  model     text not null default 'face-api-1.7.15'  -- กันเทียบข้ามโมเดล
);
create index on faces using hnsw (embedding vector_l2_ops);

create table staff (user_id uuid primary key references auth.users);  -- ใครเป็นแอดมิน
create table search_log (user_id uuid, at timestamptz default now(), hits int);  -- ไม่เก็บ embedding
create table removal_requests (photo_id text, user_id uuid, reason text, at timestamptz default now(), done boolean default false);
```

**RLS**
- `faces`: ไม่มี policy อ่านสำหรับนักเรียนเลย (ปิดทั้งตาราง) แอดมินเขียนได้
- `photos`: นักเรียนอ่านได้เฉพาะแถวที่ RPC ส่งกลับ (ไม่ให้ select ตรง) แอดมินจัดการได้
- `thumbs` bucket: private, RPC คืน path แล้วหน้าเว็บขอ signed URL อายุสั้น
- `staff`, `search_log`: แอดมินอ่านได้เท่านั้น

**RPC** `find_my_photos(q vector(128))` — `security definer`
1. ตรวจว่าล็อกอินแล้ว และค้นไม่เกิน N ครั้งต่อชั่วโมง (นับจาก `search_log`)
2. หาใบหน้าที่ใกล้สุดต่อรูป ตัดที่ระยะ 0.55, แยก "ใช่" ≤ 0.45 / "อาจจะใช่"
3. ไม่นับรูป `hidden`, บันทึก `search_log` (จำนวนผล ไม่บันทึกหน้า)
4. คืน `photo_id, fb_link, thumb_path, distance` ไม่เกิน 200 แถว

ค่าตัด 0.45 / 0.55 ย้ายจาก `match.js` มาอยู่ใน RPC ที่เดียว และ `match.test.mjs` เปลี่ยนเป็นเทสต์ SQL หรือเก็บไว้ใช้กับโหมดออฟไลน์

## การไหลของงาน

**แอดมินดึงรูป**
1. ล็อกอิน (ต้องอยู่ในตาราง `staff`)
2. วาง Page token (ใช้ในหน้านั้นแล้วทิ้ง) → `fb.js` ไล่ทุกหน้า
3. ข้ามรูปที่ `photos.id` มีแล้ว → โหลดรูป → อ่านใบหน้า → อัปโหลดรูปย่อ 600px → insert `photos` + `faces`
4. ทำต่อจากที่ค้างได้ เพราะเช็ก id ก่อนเสมอ

**นักเรียนค้นหา**
1. ล็อกอิน → ติ๊กยินยอม (เก็บเวลาที่ยินยอม)
2. เปิดกล้อง → ต้องเจอหน้าเดียว → ได้ตัวเลข 128 ค่า
3. เรียก `find_my_photos` → แสดงรูปย่อ กดแล้วไปโพสต์บน Facebook
4. ปุ่ม "ขอลบรูปนี้" → `removal_requests` → แอดมินกดซ่อน

**ลบข้อมูล**: ซ่อน = `hidden=true` (ซิงก์ครั้งหน้าไม่ดึงกลับมา), ลบจริง = ลบแถว + ไฟล์ย่อ, `faces` หายตามด้วย cascade

## ความปลอดภัยและ PDPA

- ข้อมูลใบหน้าเป็นข้อมูลอ่อนไหว ต้องมีหน้าแจ้งความเป็นส่วนตัว และโรงเรียนเห็นชอบก่อนเปิด
- ผู้เยาว์: อาจต้องให้ผู้ปกครองยินยอม (โรงเรียนตัดสิน)
- กันการเอาหน้าคนอื่นมาค้น: ต้องล็อกอิน, ถ่ายสดเท่านั้น, จำกัดจำนวนครั้ง, มี log ให้ตรวจย้อนหลัง (กันได้ไม่ 100%)
- Page token: ไม่เก็บในฐานข้อมูล ไม่ส่งเข้าเซิร์ฟเวอร์ ใช้ในเบราว์เซอร์แอดมินแล้วทิ้ง
- `service_role` key ไม่อยู่ในหน้าเว็บเด็ดขาด หน้าเว็บใช้ publishable key + RLS

## ลำดับทำ

1. สร้างโปรเจกต์ Supabase + migration ตารางด้านบน + RPC + เทสต์ RLS
2. ล็อกอินและแผงแอดมิน ย้ายการบันทึกจาก IndexedDB ไป Supabase
3. หน้าค้นหาเรียก RPC + signed URL + ปุ่มขอลบ
4. หน้าความเป็นส่วนตัว + ขอโรงเรียนเห็นชอบ
5. ขึ้น GitHub Pages (https ทำให้กล้องมือถือใช้ได้)
6. ทีหลังถ้าจำเป็น: ซิงก์อัตโนมัติรายวัน (Edge Function + token เก็บเป็น secret)

## ตัดสินแล้ว

1. **ล็อกอินด้วย Google ของโรงเรียน** (ผู้ใช้เลือก 2026-12-04) — Supabase Auth provider Google;
   ตรวจโดเมนอีเมลฝั่งเซิร์ฟเวอร์ (ใน RPC และ RLS: `auth.jwt()->>'email' like '%@<โดเมนโรงเรียน>'`)
   ไม่พึ่งแค่ `hd` ในหน้าล็อกอิน เพราะฝั่งเบราว์เซอร์แก้ได้
2. Supabase โปรเจกต์ใหม่ แยกข้อมูลใบหน้า (ค่าที่ผู้สร้างเสนอ รอยืนยัน)
3. ค้นได้ 10 ครั้งต่อชั่วโมงต่อคน (ค่าที่ผู้สร้างเสนอ แก้ได้)

## ยังต้องรู้

- โดเมนอีเมล Google ของโรงเรียน
- ใครเป็นผู้ดูแล Google Workspace ของโรงเรียน (ต้องอนุญาตให้แอปภายนอกใช้ล็อกอินได้ ถ้าโรงเรียนจำกัดไว้)

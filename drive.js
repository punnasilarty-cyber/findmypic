// Photos in a Google Drive folder, read with the admin's own read-only access (scope drive.readonly).
// The access token comes from the admin's Google sign-in, lasts about an hour, and is never stored in the database.
const API = 'https://www.googleapis.com/drive/v3/';
export const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const FOLDER = 'application/vnd.google-apps.folder';
export const DOWNLOAD_LIMIT = 180_000;
// what a browser can decode; HEIC and the rest are counted and left out
const IMAGES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// the folder id from a pasted link, or from the bare id
export function folderId(text = '') {
  const t = text.trim();
  const found = t.match(/\/folders\/([\w-]{10,})/) ?? t.match(/[?&]id=([\w-]{10,})/);
  if (found) return found[1];
  return /^[\w-]{10,}$/.test(t) ? t : null;
}

// when the photo was taken: the camera's own time ("2026:12:01 10:30:00"), else when it was uploaded
// shortcut: the camera time has no zone, so it is read as Thai time; fix if a school outside Thailand uses this
export function takenAt(file) {
  const m = file.imageMediaMetadata?.time?.match(/^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)$/);
  const when = m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}+07:00` : file.createdTime;
  return when && !Number.isNaN(Date.parse(when)) ? new Date(when).toISOString() : null;
}

const driveError = (status, body) => Object.assign(new Error(body?.error?.message ?? `Drive ${status}`), { status });

export function explainDrive(error) {
  if (error.status === 401) return 'การเชื่อม Drive หมดอายุ กด "เชื่อม Google Drive" ใหม่';
  if (error.status === 403) return 'Google ไม่อนุญาต: เปิด Google Drive API ในโปรเจกต์ Google Cloud และเพิ่มสิทธิ์ drive.readonly ในหน้า OAuth consent ก่อน';
  if (error.status === 404) return 'ไม่พบโฟลเดอร์นี้ หรือบัญชีที่เชื่อมไม่มีสิทธิ์เข้า';
  return error.status ? `Google Drive ตอบว่า: ${error.message}` : 'ติดต่อ Google Drive ไม่ได้ ตรวจอินเทอร์เน็ต';
}

async function ask(token, path, get, signal) {
  const res = await get(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal });
  if (!res.ok) throw driveError(res.status, await res.json().catch(() => null));
  return res;
}

export async function driveBlob(token, fileId, get = fetch) {
  // the limit covers the whole file, so one stuck download cannot hold up the import
  return (await ask(token, `files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, get, AbortSignal.timeout(DOWNLOAD_LIMIT))).blob();
}

// Every picture in the folder and the folders under it, shaped like fb.js's photos so the importer treats them alike.
// The album is the folder that holds the picture. onSkip gets pictures this site cannot read.
export async function* drivePhotos(token, root, get = fetch, onSkip = () => {}) {
  const top = await (await ask(token, `files/${encodeURIComponent(root)}?fields=id,name,mimeType&supportsAllDrives=true`, get)).json();
  if (top.mimeType !== FOLDER) throw Object.assign(new Error('ลิงก์นี้ไม่ใช่โฟลเดอร์'), { status: 404 });
  const folders = [{ id: top.id, name: top.name, path: top.name }];
  const fields = encodeURIComponent('nextPageToken,files(id,name,mimeType,createdTime,imageMediaMetadata(time))');
  for (const dir of folders) {
    let page = '';
    do {
      const q = encodeURIComponent(`'${dir.id}' in parents and trashed=false`);
      const body = await (await ask(token, `files?q=${q}&fields=${fields}&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`, get)).json();
      for (const f of body.files ?? []) {
        if (f.mimeType === FOLDER) folders.push({ id: f.id, name: f.name, path: `${dir.path} / ${f.name}` });
        else if (IMAGES.has(f.mimeType)) {
          yield { id: `drive:${f.id}`, fileId: f.id, name: f.name, link: null, album: dir.name, folder: dir.id, path: dir.path, albumLink: null, postLink: null, postText: null, taken: takenAt(f) };
        } else if (f.mimeType?.startsWith('image/')) onSkip(f);
      }
      page = body.nextPageToken ?? '';
    } while (page);
  }
}

// One face reader off the page (see readers.js). Says { ready } or { error } once its models are in,
// then for each { photo: ImageBitmap } answers { faces } or { error }.
import { loadFaceReader, readFaces } from './face.js?v=5d7b4c55';

const ready = loadFaceReader();
ready.then(() => postMessage({ ready: true }), (error) => postMessage({ error: String(error?.message ?? error) }));
onmessage = async ({ data: { photo } }) => {
  try {
    await ready;
    postMessage({ faces: await readFaces(photo, true) });
  } catch (error) {
    postMessage({ error: String(error?.message ?? error) });
  } finally {
    photo?.close();
  }
};

// Only what was posted since the last import: both lists run newest first, so each is left
// once a long run of photos is already in the library.
// shortcut: a photo added to an old album behind that run is missed; the full import finds it.
export async function* recent(walk, known, enough = 200) {
  const seen = new Set();
  for (const part of ['uploaded', 'posts']) {
    let old = 0;
    for await (const item of walk(part)) {
      old = known.has(item.id) ? old + 1 : 0;
      if (old >= enough) break;
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      yield item;
    }
  }
}

// GitHub Pages lets browsers keep a file for 10 minutes, so a new page could meet an old stylesheet.
// Each page names its files with ?v=<content hash>; this fails when a file changed and the pages did not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

// fx.js is also imported by app.js without a version: adding one here would load it twice
const FILES = ['style.css', 'guide.css', 'boot.js', 'app.js', 'fb-token-easy.js', 'story.js'];
const stamp = (file) => createHash('sha1').update(readFileSync(new URL(file, import.meta.url), 'utf8').replaceAll('\r\n', '\n')).digest('hex').slice(0, 8);

test('pages point at the current version of their files', () => {
  const pages = readdirSync(new URL('.', import.meta.url)).filter((f) => f.endsWith('.html'));
  for (const page of pages) {
    const html = readFileSync(new URL(page, import.meta.url), 'utf8');
    for (const [, file, version] of html.matchAll(/(?:href|src)="([\w-]+\.(?:css|js))(?:\?v=(\w*))?"/g)) {
      if (FILES.includes(file)) assert.equal(version, stamp(file), `${page}: use ${file}?v=${stamp(file)}`);
    }
  }
});

// modules only app.js imports: a new app.js with an old cached fb.js fails on a missing export
const MODULES = ['match.js', 'face.js', 'fb.js', 'library.js', 'hud.js', 'drive.js', 'readers.js'];
test('app.js imports the current version of its modules', () => {
  const app = readFileSync(new URL('app.js', import.meta.url), 'utf8');
  for (const file of MODULES) assert.ok(app.includes(`'./${file}?v=${stamp(file)}'`), `app.js: import './${file}?v=${stamp(file)}'`);
});

// the background face readers load their own copies: an old one would read faces another way
test('the background face readers load the current face reading code', () => {
  for (const [file, uses] of [['readers.js', 'face-worker.js'], ['face-worker.js', 'face.js']]) {
    const code = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.ok(code.includes(`'./${uses}?v=${stamp(uses)}'`), `${file}: use './${uses}?v=${stamp(uses)}'`);
  }
});

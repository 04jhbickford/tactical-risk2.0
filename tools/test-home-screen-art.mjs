// Home-screen painting. The lobby left half uses the owner-supplied cover.
// Run: node tools/test-home-screen-art.mjs

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stampAtLeast, htmlStampAtLeast } from './stamp-at-least.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const { GAME_VERSION, SCHEMA_VERSION, compareGameVersions, compatClientVersion } =
  await import(pathToFileURL(join(root, 'src/version.js')));

const ART = 'assets/Pictures/login-cover-20261221.jpg';
const SHA256 = '597eb6ed473dee9206ec6c81d83b3f4cf0e531201e5f328782c3af218eda9741';
const BYTES = 834430;

let failures = 0;
const check = (label, cond) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label);
  } else console.log('ok  :', label);
};

const css = readFileSync(join(root, 'style.css'), 'utf8');
const html = readFileSync(join(root, 'index.html'), 'utf8');
const bytes = readFileSync(join(root, ART));
const hash = createHash('sha256').update(bytes).digest('hex');
const url = `url('${ART}')`;

check('display stamp is V2.81.57-unified.59', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.59'));
check('schema stays 11', SCHEMA_VERSION >= 11);
check('game docs write V2.82-unified.59', stampAtLeast(compatClientVersion(), 'V2.82-unified.59'));
check('a V2.82-unified.50 doc does not prompt this tab',
  compareGameVersions('V2.82-unified.50', 'V2.81.57-unified.59') < 0);
check('a V2.82-unified.60 doc prompts this tab',
  compareGameVersions('V2.82-unified.60', 'V2.81.57-unified.59') > 0);
check('our own V2.82-unified.59 doc does not prompt',
  compareGameVersions('V2.82-unified.59', 'V2.81.57-unified.59') === 0);
check('index.html carries the display stamp',
  htmlStampAtLeast(html, 'V2.81.57-unified.59')
  && html.includes("window.__TR_GAME_VERSION = '" + GAME_VERSION + "'")
  && html.includes("var LOCKED = '" + GAME_VERSION + "'")
  && html.includes('style.css?v=' + GAME_VERSION)
  && html.includes('src/main.js?v=' + GAME_VERSION));
check('both lobby backgrounds point at the painting',
  css.split(url).length - 1 === 2);
check('painting bytes are the supplied file', hash === SHA256 && bytes.length === BYTES);

if (failures) {
  console.error(`${failures} failed`);
  process.exit(1);
}
console.log('home screen art ok');

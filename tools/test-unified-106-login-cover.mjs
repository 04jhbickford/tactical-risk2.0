// V2.81.57-unified.106 — login cover is the owner-supplied 2026-12-21 painting.
// Run: node tools/test-unified-106-login-cover.mjs

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);

const STAMP = 'V2.81.57-unified.108';
const ART = 'assets/Pictures/login-cover-20261221.jpg';
const OLD = 'grok-image-702f41b9-ce2d-4291-a3b2-4f29bd8e8695.png';
const SHA256 = '597eb6ed473dee9206ec6c81d83b3f4cf0e531201e5f328782c3af218eda9741';

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra == null ? '' : extra);
  } else {
    console.log('ok  :', label);
  }
};

function cssBlocks(css, selector) {
  const blocks = [];
  const token = `${selector} {`;
  let from = 0;
  while (from < css.length) {
    const start = css.indexOf(token, from);
    if (start < 0) break;
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    if (open < 0 || close < 0) break;
    blocks.push(css.slice(open + 1, close));
    from = close + 1;
  }
  return blocks;
}

function jpegSize(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = buf[i + 1];
    if (marker === 0xd9) return null;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) return null;
    const sof = (marker >= 0xc0 && marker <= 0xc3)
      || (marker >= 0xc5 && marker <= 0xc7)
      || (marker >= 0xc9 && marker <= 0xcb)
      || (marker >= 0xcd && marker <= 0xcf);
    if (sof) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

const css = readFileSync(join(root, 'style.css'), 'utf8');
const html = readFileSync(join(root, 'index.html'), 'utf8');
const bytes = readFileSync(join(root, ART));
const size = jpegSize(bytes);
const hash = createHash('sha256').update(bytes).digest('hex');
const plain = cssBlocks(css, '.lobby-overlay::before').find((block) => block.includes('background')) || '';
const modern = cssBlocks(css, '.lobby-overlay.modern::before').find((block) => block.includes('background')) || '';
const modernAfter = cssBlocks(css, '.lobby-overlay.modern::after')[0] || '';
const url = `url('${ART}')`;

console.log('=== cover file ===');
check('cover file is a non-empty JPEG', bytes.length > 0 && size != null, size);
check('cover is 1254×1254', size?.width === 1254 && size?.height === 1254, size);
check('cover bytes are the committed painting', hash === SHA256 && bytes.length === 834430);

console.log('=== style.css ===');
check('.lobby-overlay::before uses the new cover', plain.includes(url) && plain.includes('center top / contain no-repeat'));
check('.lobby-overlay.modern::before uses the new cover', modern.includes(url) && modern.includes('center top / contain no-repeat'));
check('both lobby heroes point at the new cover', css.split(url).length - 1 === 2);
check('style.css has no old grok cover', !css.includes(OLD));
check('desktop hero stays unobscured', /display:\s*none/.test(modernAfter));

console.log('=== stamp ===');
check('display stamp is V2.81.57-unified.108', GAME_VERSION === STAMP);
check('schema stays 12', SCHEMA_VERSION === 12);
check('index.html pins .107', [
  `name="tr-game-version" content="${STAMP}"`,
  `window.__TR_GAME_VERSION = '${STAMP}'`,
  `var LOCKED = '${STAMP}'`,
  `style.css?v=${STAMP}`,
  `src/main.js?v=${STAMP}`,
].every((pin) => html.includes(pin)));
check('no .106 pin remains', !html.includes('unified.106') && !readFileSync(join(root, 'src/version.js'), 'utf8').includes("GAME_VERSION = 'V2.81.57-unified.106'"));

if (failures) {
  console.error(`${failures} failed`);
  process.exit(1);
}
console.log('login cover ok');

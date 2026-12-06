import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const {
  UnitRenderer, FACTORY_DAMAGE_COLOR, FACTORY_DAMAGE_BG, factoryDamageLabelOrigin, factoryDamageFontWorld,
} = await import(pathToFileURL(join(root, 'src/map/unitRenderer.js')).href);

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) { failures += 1; console.error('FAIL:', label, extra === undefined ? '' : extra); }
  else console.log('ok  :', label);
};

// Fake 2D context: every call is logged in order with the fill/stroke style at that moment.
function makeCtx() {
  const ops = [];
  const ctx = {
    font: '', textAlign: '', textBaseline: '', lineJoin: '', miterLimit: 0, lineWidth: 0, strokeStyle: '', fillStyle: '',
    save() { ops.push({ op: 'save' }); },
    restore() { ops.push({ op: 'restore' }); },
    measureText(text) { return { width: 10 * String(text).length }; },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: this.fillStyle }); },
    strokeText(text, x, y) { ops.push({ op: 'strokeText', text, x, y, strokeStyle: this.strokeStyle }); },
    fillText(text, x, y) { ops.push({ op: 'fillText', text, x, y, fillStyle: this.fillStyle }); },
  };
  return { ctx, ops };
}
const draw = (damage, iconSize = 24, zoom = 1, ix = 100, iy = 100) => {
  const { ctx, ops } = makeCtx();
  UnitRenderer.prototype._drawFactoryDamageOnIcon.call({}, ctx, ix, iy, iconSize, damage, zoom);
  return ops;
};
const idx = (ops, name) => ops.findIndex((r) => r.op === name);

check('FACTORY_DAMAGE_BG is white', FACTORY_DAMAGE_BG === '#ffffff');

for (const [damage, iconSize, zoom] of [[3, 24, 1], [12, 30, 0.5], [7, 20, 2]]) {
  const tag = `damage ${damage}, icon ${iconSize}, zoom ${zoom}`;
  const ops = draw(damage, iconSize, zoom);
  const rects = ops.filter((r) => r.op === 'fillRect');
  const strokes = ops.filter((r) => r.op === 'strokeText');
  const fills = ops.filter((r) => r.op === 'fillText');
  check(`${tag}: exactly one backing rect, one stroke, one fill`, rects.length === 1 && strokes.length === 1 && fills.length === 1);
  const [rect] = rects, [stroke] = strokes, [fill] = fills;
  // Draw order: backing first, then the black outline, then the red digits on top.
  check(`${tag}: backing is drawn BEFORE the outline and the digits`, idx(ops, 'fillRect') < idx(ops, 'strokeText') && idx(ops, 'strokeText') < idx(ops, 'fillText'));
  check(`${tag}: backing is white, outline black, digits red`,
    rect.fillStyle === '#ffffff' && stroke.strokeStyle === 'rgba(0,0,0,0.92)' && fill.fillStyle === FACTORY_DAMAGE_COLOR);
  // Position: the rect is centred on the digit box (origin .. origin + measured width x font height) and equally padded.
  const origin = factoryDamageLabelOrigin(100, 100, iconSize);
  const fontPx = factoryDamageFontWorld(iconSize, zoom);
  const textW = 10 * String(damage).length;
  check(`${tag}: digits are drawn at the label origin`, fill.x === origin.x && fill.y === origin.y && stroke.x === origin.x && stroke.y === origin.y);
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  check(`${tag}: backing is centred on the number`, Math.abs(cx - (origin.x + textW / 2)) < 1e-9 && Math.abs(cy - (origin.y + fontPx / 2)) < 1e-9, { cx, cy });
  check(`${tag}: backing fully covers the number with padding on every side`,
    rect.x < origin.x && rect.y < origin.y && rect.x + rect.w > origin.x + textW && rect.y + rect.h > origin.y + fontPx);
  check(`${tag}: padding is even left/right and top/bottom`,
    Math.abs((origin.x - rect.x) - (rect.x + rect.w - origin.x - textW)) < 1e-9
    && Math.abs((origin.y - rect.y) - (rect.y + rect.h - origin.y - fontPx)) < 1e-9);
  check(`${tag}: drawn inside one save/restore`, ops[0].op === 'save' && ops[ops.length - 1].op === 'restore');
}

const wide = draw(12, 30, 1).find((r) => r.op === 'fillRect');
const narrow = draw(2, 30, 1).find((r) => r.op === 'fillRect');
check('a two-digit number gets a wider backing than a one-digit number', wide.w > narrow.w);
check('with damage 0 nothing is drawn', draw(0).length === 0);
check('negative damage draws nothing', draw(-2).length === 0);

if (failures) { console.error(`\n${failures} failed`); process.exit(1); }
console.log('\nfactory damage background checks passed');

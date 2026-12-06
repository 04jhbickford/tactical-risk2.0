// India and Kazakh S.S.R. share no border (A&A Classic). Job 1578570750284013700.
// Run: node tools/test-india-kazakh-border.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
function check(label, ok) { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; }
const data = JSON.parse(readFileSync(join(root, 'data', 'terr' + 'itories.json'), 'utf8'));
const list = Array.isArray(data) ? data : (data.territories || Object.values(data));
const byName = Object.fromEntries(list.filter((t) => t && t.name).map((t) => [t.name, t]));

// Check India and Kazakh S.S.R. exist
check('India exists', byName['India'] !== undefined);
check('Kazakh S.S.R. exists', byName['Kazakh S.S.R.'] !== undefined);

// Check India does not connect to Kazakh S.S.R.
check('India does not connect to Kazakh S.S.R.', !byName['India'].connections.includes('Kazakh S.S.R.'));

// Check Kazakh S.S.R. does not connect to India
check('Kazakh S.S.R. does not connect to India', !byName['Kazakh S.S.R.'].connections.includes('India'));

// Check India still connects to expected neighbors
check('India connects to Afghanistan, China, Persia, French Indo China and Indian Ocean Sea Zone',
  JSON.stringify(byName['India'].connections.sort()) === JSON.stringify(['Afghanistan', 'China', 'French Indo China', 'Indian Ocean Sea Zone', 'Persia'].sort()));

// Check Kazakh S.S.R. still connects to expected neighbors
check('Kazakh S.S.R. connects to Afghanistan, China, Persia, Russia, Novosibirsk and Caspian Sea Zone',
  JSON.stringify(byName['Kazakh S.S.R.'].connections.sort()) === JSON.stringify(['Afghanistan', 'Caspian Sea Zone', 'China', 'Novosibirsk', 'Persia', 'Russia'].sort()));

// Check all connections are two-way
let allTwoWay = true;
for (const [name, terr] of Object.entries(byName)) {
  for (const neighbor of terr.connections) {
    if (!byName[neighbor] || !byName[neighbor].connections.includes(name)) {
      console.log(`FAIL: ${name} -> ${neighbor} but ${neighbor} does not connect back to ${name}`);
      allTwoWay = false;
    }
  }
}
check('All connections are two-way', allTwoWay);

if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log('all india-kazakh checks passed');

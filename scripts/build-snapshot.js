import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ElectionAggregator } from '../lib/aggregator.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../docs/data');

async function main() {
  const agg = new ElectionAggregator();
  const { mayors, councilors } = await agg.refreshAll();

  await fs.mkdir(DATA_DIR, { recursive: true });
  await Promise.all([
    fs.writeFile(
      path.join(DATA_DIR, 'snapshot.json'),
      JSON.stringify(mayors, null, 2),
      'utf8'
    ),
    fs.writeFile(
      path.join(DATA_DIR, 'councilors.json'),
      JSON.stringify(councilors, null, 2),
      'utf8'
    ),
  ]);

  const mayorCities = mayors?.cities?.length || 0;
  const councilorDistricts = (councilors?.cities || []).reduce(
    (acc, c) => acc + c.districtCount,
    0
  );
  console.log(
    `[build-snapshot] Wrote docs/data/snapshot.json (${mayorCities} cities) & docs/data/councilors.json (${councilorDistricts} districts)`
  );
  process.exit(0);
}

main().catch((err) => {
  console.error('[build-snapshot] Failed:', err);
  process.exit(1);
});

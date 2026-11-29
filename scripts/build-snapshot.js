import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AdminStore } from '../lib/admin-store.js';
import { ElectionAggregator } from '../lib/aggregator.js';
import { NationalElectionEngine } from '../lib/national-election.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../docs/data');

async function main() {
  const adminStore = new AdminStore();
  await adminStore.init();

  const agg = new ElectionAggregator(adminStore);
  const { mayors, councilors } = await agg.refreshAll();

  const nationalEngine = new NationalElectionEngine(adminStore);
  const national = nationalEngine.getSnapshot();
  const publicConfig = adminStore.getPublicConfig();

  await fs.mkdir(DATA_DIR, { recursive: true });

  const writes = [];
  const mayorHasVotes = (mayors?.cities || []).some((c) => c.totalMedianVotes > 0);
  if (mayorHasVotes) {
    writes.push(
      fs.writeFile(path.join(DATA_DIR, 'snapshot.json'), JSON.stringify(mayors, null, 2), 'utf8')
    );
  }

  const councilorHasVotes = (councilors?.cities || []).some((c) => c.activeDistricts > 0);
  if (councilorHasVotes) {
    writes.push(
      fs.writeFile(
        path.join(DATA_DIR, 'councilors.json'),
        JSON.stringify(councilors, null, 2),
        'utf8'
      )
    );
  }

  writes.push(
    fs.writeFile(path.join(DATA_DIR, 'national.json'), JSON.stringify(national, null, 2), 'utf8'),
    fs.writeFile(
      path.join(DATA_DIR, 'public-config.json'),
      JSON.stringify(publicConfig, null, 2),
      'utf8'
    )
  );

  await Promise.all(writes);

  const mayorCities = mayors?.cities?.length || 0;
  const councilorDistricts = (councilors?.cities || []).reduce(
    (acc, c) => acc + c.districtCount,
    0
  );
  console.log(
    `[build-snapshot] Wrote docs/data (2026: ${mayorCities} cities / ${councilorDistricts} districts; national: ${national.legislative.districtCount} districts)`
  );
  process.exit(0);
}

main().catch((err) => {
  console.error('[build-snapshot] Failed:', err);
  process.exit(1);
});

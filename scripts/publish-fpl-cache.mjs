import { writeFile } from 'node:fs/promises';
import { createSources } from '../server/sources.mjs';
import { encodeSnapshot } from '../server/fpl-cache.mjs';

// This job has no FPL account, session or cookie. Failure never overwrites an older snapshot.
const data = await createSources({ config: { FPL_SOURCE: 'official' } }).snapshot();
await writeFile(process.argv[2], encodeSnapshot(data), 'utf8');
console.log(`Captured ${data.elements.length} public players and ${data.fixtures.length} fixtures at ${new Date(data.updated).toISOString()}.`);

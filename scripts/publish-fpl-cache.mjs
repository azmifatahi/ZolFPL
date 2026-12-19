import { writeFile } from 'node:fs/promises';
import { createSources } from '../server/sources.mjs';
import { encodeSnapshot } from '../server/fpl-cache.mjs';

// This job has no FPL account, session or cookie. Failure never overwrites an older snapshot.
try {
  const data = await createSources({ config: { FPL_SOURCE: 'official' } }).snapshot();
  await writeFile(process.argv[2], encodeSnapshot(data), 'utf8');
  const summary = `Captured ${data.elements.length} public players and ${data.fixtures.length} fixtures at ${new Date(data.updated).toISOString()}.`;
  console.log(summary);
  if (process.env.GITHUB_ACTIONS) console.log(`::notice title=Official FPL snapshot verified::${summary}`);
} catch (error) {
  // Report only the public upstream status, not URLs, bodies, or headers from the provider.
  const reason = error?.cause?.message?.match(/^Upstream HTTP \d{3}$/)?.[0] ?? 'network, timeout, or invalid data';
  if (process.env.GITHUB_ACTIONS) console.error(`::error title=Official FPL read unavailable::${reason}`);
  else console.error(`Official FPL read unavailable (${reason}).`);
  process.exitCode = 1;
}

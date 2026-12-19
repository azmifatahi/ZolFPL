import { createReadStream } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { APPLICATION_ID, packageVersion } from './version.mjs';

const [path, output, fingerprint] = process.argv.slice(2);
const { version, code, apk } = await packageVersion();
if (!path || !output || basename(path) !== apk || !/^[a-f0-9]{64}$/i.test(fingerprint ?? '')) {
  throw new Error(`Usage: node scripts/make-update-manifest.mjs <path/${apk}> <manifest-path> <signing-cert-sha256>`);
}
const { size } = await stat(path);
if (size < 1 || size > 150_000_000) throw new Error('APK is outside allowed size limits.');
const hash = createHash('sha256');
for await (const chunk of createReadStream(path)) hash.update(chunk);
const metadata = { applicationId: APPLICATION_ID, versionName: version, versionCode: code,
  size, sha256: hash.digest('hex'), apk, signerSha256: fingerprint.toLowerCase() };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(metadata, null, 2) + '\n');
const checksums = `${metadata.sha256}  ${apk}\n`;
await writeFile(join(dirname(path), 'SHA256SUMS.txt'), checksums);
await writeFile(`${path}.sha256`, checksums);

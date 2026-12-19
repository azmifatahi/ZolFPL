import { readFile } from 'node:fs/promises';
import { APPLICATION_ID, androidVersion, packageVersion } from './version.mjs';

const [file, tag, expected] = process.argv.slice(2);
const prior = JSON.parse(await readFile(file, 'utf8'));
const code = androidVersion(tag.slice(1));
if (tag !== `v${prior.versionName}` || prior.applicationId !== APPLICATION_ID || prior.versionCode !== code
  || !/^[a-f0-9]{64}$/.test(expected) || prior.signerSha256 !== expected
  || (await packageVersion()).code <= code) {
  throw new Error('Published release continuity check failed: application ID, signer, or version differs from the established release line.');
}

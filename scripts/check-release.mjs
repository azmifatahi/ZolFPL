import { readFile, appendFile } from 'node:fs/promises';
import { ANDROID_VERSION_FLOOR, MAX_VERSION_CODE, androidVersion, packageVersion } from './version.mjs';

const { version, code, tag, apk } = await packageVersion();
const oldTags = process.argv[2] ? (await readFile(process.argv[2], 'utf8')).split(/\s+/).filter(Boolean) : [];
if (process.env.GITHUB_REF_NAME && process.env.GITHUB_REF_NAME !== tag) throw new Error(`Tag must be ${tag} to match package.json.`);
if (process.env.VITE_API_ORIGIN) {
  const url = new URL(process.env.VITE_API_ORIGIN);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || ['localhost','127.0.0.1','[::1]'].includes(url.hostname)) {
    throw new Error('ZOLFPL_API_ORIGIN must be a deployed HTTPS origin (no path or credentials).');
  }
}
let previous = '';
let previousCode = 0;
for (const old of oldTags) {
  if (!old.startsWith('v')) continue;
  let oldCode;
  try { oldCode = androidVersion(old.slice(1)); } catch { continue; }
  if (code <= oldCode) throw new Error(`Release ${tag} must be newer than published tag ${old}.`);
  if (oldCode > previousCode) { previous = old; previousCode = oldCode; }
}
// The public release list cannot attest to an older APK distributed outside GitHub.
const installed = process.env.ANDROID_PREVIOUS_VERSION_CODE;
if (process.env.GITHUB_REF_NAME && !previous && !installed) {
  throw new Error('Set ANDROID_PREVIOUS_VERSION_CODE to the old APK versionCode, or 0 only for the first-ever distribution.');
}
if (installed && (!/^(0|[1-9]\d{0,9})$/.test(installed) || Number(installed) > MAX_VERSION_CODE)) {
  throw new Error('ANDROID_PREVIOUS_VERSION_CODE must be an Android versionCode (or 0 for no preceding APK).');
}
const minimum = Math.max(ANDROID_VERSION_FLOOR, previousCode, Number(installed || 0));
if (code <= minimum) throw new Error(`Release ${tag} must use a versionCode higher than ${minimum}.`);
if (process.env.GITHUB_OUTPUT) {
  await appendFile(process.env.GITHUB_OUTPUT, `version=${version}\ncode=${code}\ntag=${tag}\napk=${apk}\nprevious_tag=${previous}\nversion_floor=${minimum}\n`);
}
console.log(`${tag} → Android versionCode ${code} (previous floor: ${minimum})`);

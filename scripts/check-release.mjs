import { readFile, appendFile } from 'node:fs/promises';
import { androidVersion, packageVersion } from './version.mjs';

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
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `version=${version}\ncode=${code}\ntag=${tag}\napk=${apk}\nprevious_tag=${previous}\n`);
console.log(`${tag} → Android versionCode ${code}`);

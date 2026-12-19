import { readFile } from 'node:fs/promises';

export const APPLICATION_ID = 'com.zolfpl.app';
export const MAX_VERSION_CODE = 2_100_000_000;
export function androidVersion(version) {
  if (typeof version !== 'string' || !/^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.test(version)) throw new Error('Expected a stable major.minor.patch version.');
  const [a, b, c] = version.split('.').map(Number);
  const code = a * 1_000_000 + b * 1_000 + c;
  if (code < 1 || code > MAX_VERSION_CODE) throw new Error('Android versionCode is out of range.');
  return code;
}
// The last previously distributed app version. This remains authoritative even if its GitHub Release is deleted.
export const ANDROID_VERSION_FLOOR = androidVersion('1.0.2');

export async function packageVersion() {
  const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const code = androidVersion(version);
  return { version, code, tag: `v${version}`, apk: `ZolFPL-${version}.apk` };
}

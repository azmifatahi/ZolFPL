import { readFile } from 'node:fs/promises';

export const APPLICATION_ID = 'com.zolfpl.app';
export function androidVersion(version) {
  if (typeof version !== 'string' || !/^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.test(version)) throw new Error('Expected a stable major.minor.patch version.');
  const [a, b, c] = version.split('.').map(Number);
  const code = a * 1_000_000 + b * 1_000 + c;
  if (code < 1 || code > 2_100_000_000) throw new Error('Android versionCode is out of range.');
  return code;
}
export async function packageVersion() {
  const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const code = androidVersion(version);
  return { version, code, tag: `v${version}`, apk: `ZolFPL-${version}.apk` };
}

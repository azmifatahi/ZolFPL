import { readFileSync } from 'node:fs';
import { ANDROID_VERSION_FLOOR, APPLICATION_ID, MAX_VERSION_CODE, packageVersion } from './version.mjs';

// Run with the output of `aapt2 dump badging` on the actual APK, not a source manifest.
const [buildType, floor = String(ANDROID_VERSION_FLOOR)] = process.argv.slice(2);
if (!['debug', 'release'].includes(buildType) || !/^[1-9]\d{0,9}$/.test(floor) || Number(floor) > MAX_VERSION_CODE) {
  throw new Error('Expected a build type (debug/release) and a valid previous versionCode.');
}
const { version, code } = await packageVersion();
const lines = readFileSync(0, 'utf8').split(/\r?\n/);
const packages = lines.filter(line => line.startsWith('package:'));
const identity = /^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'(?:\s|$)/.exec(packages[0] ?? '');
if (packages.length !== 1 || !identity || identity[1] !== APPLICATION_ID || identity[2] !== String(code) || identity[3] !== version) {
  throw new Error(`APK must have applicationId ${APPLICATION_ID}, versionCode ${code} and versionName ${version}.`);
}
const debuggable = lines.some(line => /^application-debuggable(?:\s|$)/.test(line));
if (debuggable !== (buildType === 'debug')) throw new Error(`The APK debuggable flag does not match ${buildType}.`);
const minimum = Math.max(ANDROID_VERSION_FLOOR, Number(floor));
if (code <= minimum) throw new Error(`APK versionCode ${code} must be higher than ${minimum}.`);
console.log(`Verified ${buildType} APK: ${APPLICATION_ID} ${version} (${code} > ${minimum}).`);

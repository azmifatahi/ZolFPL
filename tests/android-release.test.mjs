import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { ANDROID_VERSION_FLOOR, APPLICATION_ID, packageVersion } from '../scripts/version.mjs';

const runNode = (script, args = [], options = {}) => spawnSync(process.execPath, [`scripts/${script}.mjs`, ...args], {
  encoding: 'utf8', env: { PATH: process.env.PATH, ...options.env }, input: options.input,
});

test('release tag validation preserves the known prior app version when old GitHub Releases are deleted', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'zolfpl-release-floor-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { version, tag, code } = await packageVersion();
  const ghOutput = join(dir, 'github-output');
  const tags = join(dir, 'released-tags');
  await writeFile(tags, 'fpl-public-cache\n');
  const check = (previous, ref = tag) => runNode('check-release', [tags], {
    env: { GITHUB_REF_NAME: ref, ...(previous === undefined ? {} : { ANDROID_PREVIOUS_VERSION_CODE: previous }) },
  });
  const valid = runNode('check-release', [tags], {
    env: { GITHUB_REF_NAME: tag, ANDROID_PREVIOUS_VERSION_CODE: String(ANDROID_VERSION_FLOOR), GITHUB_OUTPUT: ghOutput },
  });
  assert.equal(valid.status, 0, valid.stderr);
  assert.match(valid.stdout, new RegExp(`Android versionCode ${code}`));
  assert.match(await readFile(ghOutput, 'utf8'), new RegExp(`^version_floor=${ANDROID_VERSION_FLOOR}$`, 'm'));
  assert.equal(check(undefined).status, 0); // The known 1.0.2 floor still applies after its release is deleted.
  assert.equal(check('0').status, 0); // An explicit lower floor cannot reduce the repository's known baseline.
  assert.match(check(String(code)).stderr, /must use a versionCode higher/);
  assert.match(check(String(code + 1)).stderr, /must use a versionCode higher/);
  assert.match(check('1.0.0').stderr, /must be an Android versionCode/);
  assert.match(check('0', `unmatched-${version}`).stderr, /Tag must be/);
  await writeFile(tags, 'v1.0.0\n');
  assert.equal(check(undefined).status, 0);
  await writeFile(tags, `${tag}\n`);
  assert.match(check('0').stderr, /must be newer than published tag/);
});

test('APK publishing gate validates aapt2 identity and rejects a debug build or non-increasing code', async () => {
  const { version, code } = await packageVersion();
  const apk = (app = APPLICATION_ID, versionCode = code, versionName = version) =>
    `package: name='${app}' versionCode='${versionCode}' versionName='${versionName}' platformBuildVersionName='15'\n`;
  const check = (input, type = 'release', floor) => runNode('check-apk-identity', [type, ...(floor ? [String(floor)] : [])], { input });
  const release = apk();
  const debug = release + 'application-debuggable\n';
  assert.equal(check(release).status, 0);
  assert.equal(check(debug, 'debug').status, 0);
  assert.match(check(debug).stderr, /debuggable flag does not match release/);
  assert.match(check(release, 'debug').stderr, /debuggable flag does not match debug/);
  assert.match(check(apk('com.other.app') + `application-label:'${release.trim()}'\n`).stderr, /APK must have applicationId/);
  assert.match(check(apk(APPLICATION_ID, code - 1)).stderr, /APK must have applicationId/);
  assert.match(check(apk(APPLICATION_ID, code, '1.0.0')).stderr, /APK must have applicationId/);
  assert.match(check(release, 'release', code).stderr, /must be higher than/);
});

test('CI signing helper fails closed, keeps inputs private and cleans up even when the build fails', { skip: process.platform !== 'linux' }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'zolfpl-signing-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('../scripts/build-signed-android.sh', import.meta.url));
  // Fake bytes + a fake gradlew process. This test does not create or use a signing key.
  const bytes = 'test-fixture-not-a-keystore';
  const inputs = {
    PATH: process.env.PATH, RUNNER_TEMP: dir,
    ANDROID_KEYSTORE_BASE64: Buffer.from(bytes).toString('base64'),
    ANDROID_KEYSTORE_PASSWORD: 'dummy-store-value', ANDROID_KEY_ALIAS: 'dummy-alias-value', ANDROID_KEY_PASSWORD: 'dummy-key-value',
  };
  await writeFile(join(dir, 'gradlew'), `#!/usr/bin/env bash
set -euo pipefail
[[ ! -v ANDROID_KEYSTORE_BASE64 ]]
[[ "$1 $2 $3 $4 $5" == '--no-daemon --no-scan --no-configuration-cache --no-build-cache :app:assembleRelease' ]]
[[ "$(stat -c '%a' "$ANDROID_KEYSTORE_PATH")" == 600 ]]
[[ "$(stat -c '%a' "$(dirname "$ANDROID_KEYSTORE_PATH")")" == 700 ]]
[[ "$(<"$ANDROID_KEYSTORE_PATH")" == '${bytes}' ]]
printf 'Signed as %s with %s' "$ANDROID_KEY_ALIAS" "$ANDROID_KEY_PASSWORD"
printf 'Store password: %s' "$ANDROID_KEYSTORE_PASSWORD" >&2
exit "\${FAKE_BUILD_STATUS:-0}"
`, { mode: 0o700 });
  const sign = (overrides = {}) => spawnSync('bash', [script], {
    cwd: dir, env: { ...inputs, ...overrides }, encoding: 'utf8',
  });
  const missing = sign({ ANDROID_KEY_PASSWORD: '' });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /Missing release signing secret: ANDROID_KEY_PASSWORD/);
  const wrapped = sign({ ANDROID_KEYSTORE_BASE64: `${inputs.ANDROID_KEYSTORE_BASE64}\n` });
  assert.notEqual(wrapped.status, 0);
  assert.match(wrapped.stderr, /single line without whitespace/);
  const failed = sign({ FAKE_BUILD_STATUS: '1' });
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /signing output was suppressed/);
  const passed = sign();
  assert.equal(passed.status, 0, passed.stderr);
  const output = [missing, wrapped, failed, passed].map(result => result.stdout + result.stderr).join('\n');
  for (const value of [bytes, inputs.ANDROID_KEYSTORE_BASE64, inputs.ANDROID_KEYSTORE_PASSWORD, inputs.ANDROID_KEY_ALIAS, inputs.ANDROID_KEY_PASSWORD]) {
    assert.ok(!output.includes(value));
  }
  assert.deepEqual(await readdir(dir), ['gradlew']);
});

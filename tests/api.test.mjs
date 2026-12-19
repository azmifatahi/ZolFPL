import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApi } from '../server/api.mjs';
import { cachedSources, createSources } from '../server/sources.mjs';
import { androidVersion, packageVersion } from '../scripts/version.mjs';

const response = (data, status = 200) => Response.json(data, { status });
const base = 'https://fantasy.premierleague.com/api/';
const root = 'https://github.com/azmifatahi/ZolFPL/releases/download/v1.2.3/';
const checksum = 'a'.repeat(64);

async function serve(t, api) {
  const listener = api.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  t.after(() => new Promise(resolve => listener.close(resolve)));
  return `http://127.0.0.1:${listener.address().port}`;
}

test('source cache coalesces live snapshots and projects only public data', async t => {
  const calls = [];
  const fetcher = async url => {
    calls.push(url);
    if (url === `${base}bootstrap-static/`) return response({
      events: [{ id: 1, deadline_time: '2026-08-20T12:00:00Z' }], teams: [{ id: 1, name: 'Liverpool' }],
      elements: [{ id: 1, web_name: 'Salah', privateField: 'do not expose' }],
    });
    if (url === `${base}fixtures/`) return response([{ id: 1, team_h_score: 0, team_a_score: 0, started: true, event: 1 }]);
    if (url === `${base}entry/12/event/1/picks/`) return response({ picks: [{ element: 1, position: 1, is_captain: true }], entry_history: { bank: 12 } });
    return response({}, 404);
  };
  const host = await serve(t, createApi({}, { fetcher }));
  const results = await Promise.all([fetch(`${host}/fpl/snapshot`), fetch(`${host}/fpl/snapshot`)]);
  assert.deepEqual(calls.sort(), [`${base}bootstrap-static/`, `${base}fixtures/`]);
  const feed = await results[0].json();
  assert.equal(feed.stale, false);
  assert.equal(feed.fixtures[0].team_h_score, 0);
  assert.equal(feed.elements[0].privateField, undefined);
  assert.equal((await fetch(`${host}/fpl/entry/12/39`)).status, 400);
  const entry = await (await fetch(`${host}/fpl/entry/12/1`)).json();
  assert.deepEqual(entry.picks, [{ element: 1, position: 1, captain: true, vice: false }]);
  assert.equal((await fetch(`${host}/fpl/entry/9/1`)).status, 404);
  assert.equal((await fetch(`${host}/fpl/entry/12/1`, { method: 'POST' })).status, 404);
});

test('expired source serves an explicitly stale value and honors Retry-After', async () => {
  let now = 1000, attempts = 0;
  const cached = cachedSources(async () => {
    attempts++;
    return attempts === 1 ? response({ sample: true }) : new Response(null, { status: 429, headers: { 'Retry-After': '650' } });
  }, () => now);
  const load = read => read(`${base}fixtures/`);
  const initial = await cached('fixture', 30, load);
  assert.equal(initial.stale, false);
  now += 60;
  assert.equal((await cached('fixture', 30, load)).stale, true);
  now += 440_000;
  assert.ok((await cached('fixture', 30, load)).payload.sample);
  assert.equal(attempts, 2);
});

test('GitHub release assets must match tag, package ID, APK size and digest', async () => {
  const manifest = { versionName: '1.2.3', versionCode: 1002003, applicationId: 'com.zolfpl.app', size: 321, sha256: checksum, signerSha256: checksum, apk: 'ZolFPL-1.2.3.apk' };
  const assets = [
    { name: manifest.apk, size: 321, digest: `sha256:${checksum}`, browser_download_url: `${root}${manifest.apk}` },
    { name: 'zolfpl-update.json', size: 350, browser_download_url: `${root}zolfpl-update.json` },
  ];
  const fetcher = (property, altered) => async url => {
    if (url.startsWith('https://api.github.com/')) return response({ tag_name: 'v1.2.3', assets, body: 'Notes' });
    if (url === `${root}zolfpl-update.json`) return response({ ...manifest, ...(property ? { [property]: altered } : {}) });
    throw new Error('Unknown URL');
  };
  const valid = await createSources({ config: {}, fetcher: fetcher() }).update();
  assert.equal(valid.code, manifest.versionCode);
  assert.equal(valid.apk, `${root}${manifest.apk}`);
  await assert.rejects(() => createSources({ config: {}, fetcher: fetcher('sha256', 'c'.repeat(64)) }).update());
  await assert.rejects(() => createSources({ config: {}, fetcher: fetcher('applicationId', 'wrong.app') }).update());
  const unsafeRedirect = async url => {
    if (url.startsWith('https://api.github.com/')) return response({ tag_name: 'v1.2.3', assets });
    if (url === `${root}zolfpl-update.json`) return new Response(null, { status: 302, headers: { location: 'http://example.invalid/manifest' } });
    assert.fail(`Asset fetch should never reach ${url}`);
  };
  await assert.rejects(() => createSources({ config: {}, fetcher: unsafeRedirect }).update());
});

test('vault requires a key, stores only an envelope and enforces atomic revision conflicts', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'zolfpl-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const host = await serve(t, createApi({ CLOUD_DIR: dir, FPL_DEMO_ONLY: '1' }));
  const target = `${host}/vault`, headers = { Authorization: `Bearer ${'b'.repeat(64)}`, 'Content-Type': 'application/json' };
  const iv = 'A'.repeat(16), ciphertext = 'B'.repeat(32);
  assert.equal((await fetch(target)).status, 401);
  const none = await fetch(target, { headers });
  assert.equal(none.headers.get('cache-control'), 'no-store');
  assert.equal((await none.json()).revision, null);
  const put = body => fetch(target, { method: 'PUT', headers, body: JSON.stringify(body) });
  const [one, two] = await Promise.all([put({ iv, ciphertext, revision: null }), put({ iv, ciphertext, revision: null })]);
  assert.deepEqual([one.status, two.status].sort(), [200, 409]);
  const { revision, ciphertext: encrypted } = await (await fetch(target, { headers })).json();
  assert.equal(encrypted, ciphertext);
  assert.equal((await put({ iv, ciphertext, revision })).status, 200);
  assert.equal((await put({ iv, ciphertext, revision })).status, 409);
  const [path] = await readdir(dir);
  assert.deepEqual(Object.keys(JSON.parse(await readFile(join(dir, path), 'utf8'))).sort(), ['ciphertext', 'iv', 'revision']);
});

test('release code bumps monotonically across minor and major versions', async () => {
  assert.ok(androidVersion('1.0.0') > androidVersion('0.999.999'));
  assert.ok(androidVersion('1.9.0') > androidVersion('1.8.999'));
  assert.throws(() => androidVersion('1.1000.0'));
  assert.throws(() => androidVersion('3000.0.0'));
  assert.throws(() => androidVersion('1.2.3-rc.1'));
  const pkg = await packageVersion();
  assert.equal(pkg.tag, `v${pkg.version}`);
});

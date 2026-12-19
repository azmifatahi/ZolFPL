import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createApi } from '../server/api.mjs';
import { CACHE_TAG, CACHE_MAX_AGE, encodeSnapshot, decodeSnapshot } from '../server/fpl-cache.mjs';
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


const mirrorUrl = `https://api.github.com/repos/azmifatahi/ZolFPL/releases/tags/${CACHE_TAG}`;
const sample = now => ({ updated: now, stale: false, events: [{ id: 1, deadline_time: '2026-08-14T17:30:00Z' }],
  teams: Array.from({ length: 20 }, (_, i) => ({ id: i + 1, name: `CLUB ${i + 1}` })),
  elements: [{ id: 1, team: 1, web_name: 'Sample', now_cost: 85 }], fixtures: [{ id: 1, event: 1, team_h: 1, team_a: 2 }] });

test('public mirror keeps its original timestamp, is never live, and expires', () => {
  const now = Date.now();
  const feed = sample(now - 200_000);
  const body = encodeSnapshot(feed, now);
  const recovered = decodeSnapshot(body, now);
  assert.equal(recovered.updated, feed.updated);
  assert.equal(recovered.stale, true);
  assert.equal(recovered.source, 'github');
  assert.deepEqual(recovered.elements, feed.elements);
  assert.throws(() => decodeSnapshot(body, feed.updated + CACHE_MAX_AGE + 1), /expired/);
  assert.throws(() => decodeSnapshot('invalid release notes', now));
  assert.throws(() => encodeSnapshot({ ...feed, stale: true }, now));
});

test('official provider cooldown allows a GitHub fallback; official-only and demo modes never use it', async () => {
  const calls = [];
  const feed = sample(Date.now() - 300_000);
  const fetcher = async (url, options) => {
    calls.push(url);
    assert.equal(options.headers.Cookie, undefined);
    assert.equal(options.headers.Authorization, undefined);
    if (url === mirrorUrl) return response({ tag_name: CACHE_TAG, draft: false, prerelease: true, body: encodeSnapshot(feed) });
    assert.ok(url.startsWith(base));
    return new Response(null, { status: 429, headers: { 'Retry-After': '420' } });
  };
  const source = createSources({ config: {}, fetcher });
  const [first, second] = await Promise.all([source.snapshot(), source.snapshot()]);
  assert.equal(first.source, 'github');
  assert.equal(first.updated, feed.updated);
  assert.equal(first.stale, true);
  assert.deepEqual(first, second);
  assert.equal(calls.filter(url => url === mirrorUrl).length, 1);
  await assert.rejects(source.entry(12, 1), err => err.wait > 410_000);
  assert.equal(calls.filter(url => url.startsWith(base)).length, 2);
  calls.length = 0;
  await assert.rejects(createSources({ config: { FPL_SOURCE: 'official' }, fetcher }).snapshot());
  assert.ok(calls.every(url => url.startsWith(base)));
  calls.length = 0;
  await assert.rejects(createSources({ config: { FPL_DEMO_ONLY: '1' }, fetcher }).snapshot());
  assert.equal(calls.length, 0);
  assert.equal((await createSources({ config: { FPL_SOURCE: 'github' }, fetcher }).snapshot()).updated, feed.updated);
  assert.deepEqual(calls, [mirrorUrl]);
});

test('API gives a bounded cooldown and no synthetic snapshot on total outage', async t => {
  const host = await serve(t, createApi({}, { fetcher: async () => new Response(null, { status: 429, headers: { 'Retry-After': '420' } }) }));
  const res = await fetch(`${host}/fpl/snapshot`, { headers: { Origin: 'https://localhost' } });
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal(res.headers.get('Access-Control-Expose-Headers'), 'Retry-After');
  assert.ok(+res.headers.get('Retry-After') > 410);
  assert.deepEqual(await res.json(), { error: 'fpl_unavailable' });
});

test('public reads abort at the configured timeout and start a cooldown', async () => {
  let calls = 0, elapsed = 0;
  const load = read => read(`${base}fixtures/`);
  const cache = cachedSources((_url, options) => new Promise((_resolve, reject) => {
    calls++;
    const standIn = setTimeout(() => reject(new Error('Expected an abort')), 150);
    options.signal.addEventListener('abort', () => { clearTimeout(standIn); elapsed++; reject(options.signal.reason); }, { once: true });
  }), Date.now, () => 10);
  await assert.rejects(cache('fixtures', 1000, load), err => err.wait > 29_000);
  await assert.rejects(cache('fixtures', 1000, load));
  assert.equal(calls, 1);
  assert.equal(elapsed, 1);
});

test('release scripts publish a reproducible checksum file and reject version or signer regression', async t => {
  const run = promisify(execFile);
  const exec = (script, ...args) => run(process.execPath, [`scripts/${script}.mjs`, ...args], { env: { PATH: process.env.PATH } });
  const dir = await mkdtemp(join(tmpdir(), 'zolfpl-release-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const current = await packageVersion();
  const apk = join(dir, current.apk), manifest = join(dir, 'zolfpl-update.json');
  const sampleBytes = 'Test bytes, not a signed APK';
  await writeFile(apk, sampleBytes);
  await exec('make-update-manifest', apk, manifest, checksum);
  const expectedHash = createHash('sha256').update(sampleBytes).digest('hex');
  assert.equal(await readFile(`${apk}.sha256`, 'utf8'), `${expectedHash}  ${current.apk}\n`);
  assert.equal(await readFile(join(dir, 'SHA256SUMS.txt'), 'utf8'), `${expectedHash}  ${current.apk}\n`);
  const metadata = JSON.parse(await readFile(manifest, 'utf8'));
  assert.equal(metadata.sha256, expectedHash);
  assert.equal(metadata.applicationId, 'com.zolfpl.app');
  assert.equal(metadata.signerSha256, checksum);
  assert.equal(metadata.versionCode, current.code);
  const tags = join(dir, 'tags.txt');
  await writeFile(tags, current.tag);
  await assert.rejects(exec('check-release', tags), /must be newer/);
  const prior = join(dir, 'prior.json');
  await writeFile(prior, JSON.stringify({ ...metadata, versionName: '0.9.9', versionCode: androidVersion('0.9.9') }));
  await exec('check-release-continuity', prior, 'v0.9.9', checksum);
  await assert.rejects(exec('check-release-continuity', prior, 'v0.9.9', 'b'.repeat(64)), /continuity check failed/);
  await assert.rejects(exec('check-release-continuity', manifest, current.tag, checksum), /continuity check failed/);
});

test('public picks preserve denial and cooldown status without forwarding login data', async t => {
  for (const status of [401, 403, 429]) {
    const upstream = [];
    const host = await serve(t, createApi({}, { fetcher: async (url, init) => {
      upstream.push(url);
      assert.equal(init.headers.Authorization, undefined);
      assert.equal(init.headers.Cookie, undefined);
      return new Response('Not a public response', { status, headers: { 'Retry-After': '600', 'Set-Cookie': 'provider=private' } });
    } }));
    const read = id => fetch(`${host}/fpl/entry/${id}/9`, { headers: { Authorization: 'Bearer test-client', Cookie: 'client=test-client' } });
    const first = await read(7);
    assert.equal(first.status, status);
    assert.deepEqual(await first.json(), { error: 'entry_unavailable' });
    assert.equal(first.headers.get('Set-Cookie'), null);
    assert.ok(Number(first.headers.get('Retry-After')) >= 599);
    assert.equal((await read(7)).status, status);
    if (status !== 401) assert.equal((await read(8)).status, status);
    assert.deepEqual(upstream, [`${base}entry/7/event/9/picks/`]);
  }
});

test('a recent negative lookup expires before a successful picks cache would', async () => {
  let now = 1000, attempts = 0;
  const cached = cachedSources(async () => ++attempts === 1 ? response(null, 404) : response({ picks: [] }), () => now);
  const read = () => cached('picks', payload => payload === null ? 45_000 : 600_000, get => get(`${base}entry/1/event/1/picks/`, { allow404: true }));
  assert.equal((await read()).payload, null);
  now += 44_000;
  assert.equal((await read()).payload, null);
  now += 1100;
  assert.deepEqual((await read()).payload, { picks: [] });
  assert.equal(attempts, 2);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { demoSquad } from '../src/domain/demo';
import type { Dataset } from '../src/domain/model';
import { ApiError } from '../src/services/api';
import { openWorkspaces, parseWorkspaces, sealWorkspace, unsealWorkspace, WorkspaceConflict, type WorkspaceLocker, type WorkspaceRecord } from '../src/services/locker';
import { cachedSnapshot, emptyDataset, preferSnapshot, retryFeed } from '../src/services/snapshot';
import { demoDataset } from '../src/domain/demo';
import { defaults, emptyWorkspace, restorePreferences } from '../src/services/storage';
import { saveDraft } from '../src/services/workspace';

const work = saveDraft(emptyWorkspace('demo'), demoSquad, 'مسودة الجولة - Secure XI', 26);
const raw = JSON.stringify({ demo: work });

function migrationFixture() {
  let old: string | null = raw;
  let record: WorkspaceRecord | null = null;
  let writes = 0;
  const legacy = { read: () => old, remove: (value: string) => { if (value === old) old = null; } };
  const locker: WorkspaceLocker = { read: async () => record, write: async (value, expected) => {
    if ((record?.revision ?? null) !== expected) throw new WorkspaceConflict();
    const revision = (++writes).toString(16).padStart(32, '0');
    record = { value, revision };
    return revision;
  } };
  return { legacy, locker, writes: () => writes };
}

test('legacy migration verifies a committed record before removing plaintext and reopens it unchanged', async () => {
  const { legacy, locker, writes } = migrationFixture();
  const first = await openWorkspaces(locker, legacy);
  assert.equal(first.value.demo.drafts[0].name, 'مسودة الجولة - Secure XI');
  assert.deepEqual(first.value.demo.working.ids, demoSquad.ids);
  assert.equal(legacy.read(), null);
  const recovered = await openWorkspaces(locker, legacy);
  assert.deepEqual(recovered, first);
  assert.equal(writes(), 1);
});

test('migration never erases the legacy draft when commit, verification, or decryption fails', async () => {
  for (const stage of ['writing', 'verification', 'decrypting']) {
    const { legacy, locker } = migrationFixture();
    const broken = stage === 'writing' ? { ...locker, write: async () => { throw new Error('disk full'); } }
      : stage === 'verification' ? { ...locker, read: async () => null }
        : { ...locker, read: async () => { throw new Error('key unavailable'); } };
    await assert.rejects(openWorkspaces(broken, legacy));
    assert.equal(legacy.read(), raw);
  }
  assert.throws(() => parseWorkspaces('{"demo":{"working":null}}'));
});

test('workspace AES-GCM uses a new nonce, protects content and revision, and can reopen after preference changes', async () => {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const rev = '1'.repeat(32);
  const a = await sealWorkspace(key, raw, rev), b = await sealWorkspace(key, raw, '2'.repeat(32));
  assert.notDeepEqual(a.iv, b.iv);
  assert.equal(key.extractable, false);
  assert.ok(!Buffer.from(a.ciphertext).includes(Buffer.from(work.drafts[0].name)));
  const wrongKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await assert.rejects(unsealWorkspace(wrongKey, a));
  await assert.rejects(unsealWorkspace(key, { ...a, revision: b.revision }));
  const mutated = a.ciphertext.slice(0);
  new Uint8Array(mutated)[0] ^= 1;
  await assert.rejects(unsealWorkspace(key, { ...a, ciphertext: mutated }));
  for (const prefs of [{ ...defaults, lang: 'en', theme: 'dark' }, { ...defaults, lang: 'ar', theme: 'light' }] as const) {
    assert.equal(restorePreferences(prefs).lang, prefs.lang);
    assert.equal(restorePreferences(prefs).theme, prefs.theme);
    assert.equal(await unsealWorkspace(key, a), raw);
  }
});

test('cached data preserves provenance and timestamps, never assumes demo is genuine, and never rolls back', () => {
  const now = Date.now(), fixtures = demoDataset(now);
  const live: Dataset = { ...fixtures, season: '2026', updated: now, mode: 'live', source: 'official' };
  assert.equal(cachedSnapshot(null), emptyDataset);
  assert.equal(cachedSnapshot(fixtures), emptyDataset);
  const recovered = cachedSnapshot(live, now);
  assert.equal(recovered.mode, 'stale');
  assert.equal(recovered.updated, now);
  assert.equal(cachedSnapshot({ ...live, updated: now + 4 * 60_000 }, now), emptyDataset);
  const mirror: Dataset = { ...live, source: 'github', mode: 'stale', updated: now - 1000 };
  assert.equal(preferSnapshot(live, mirror).updated, now);
  assert.equal(preferSnapshot(live, { ...mirror, updated: now }).source, 'official');
  assert.equal(preferSnapshot(live, { ...live, updated: now + 1 }).updated, now + 1);
});

test('transient reads retry once; a provider cooldown prevents extra attempts', async () => {
  const feed = demoDataset(Date.now());
  const delays: number[] = [];
  const wait = async (ms: number) => { delays.push(ms); };
  let reads = 0;
  assert.equal(await retryFeed(async () => { if (!reads++) throw new Error('timeout'); return feed; }, wait), feed);
  assert.equal(reads, 2);
  assert.deepEqual(delays, [1250]);
  await assert.rejects(retryFeed(async () => { reads++; throw new ApiError(429, 420_000); }, wait), ApiError);
  assert.equal(reads, 3);
  assert.deepEqual(delays, [1250]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApi } from '../server/api.mjs';
import { ApiError } from '../src/services/api.ts';
import { makeVaultKey, syncCloud } from '../src/services/cloud.ts';
import { demoSquad } from '../src/domain/demo.ts';
import { emptyWorkspace } from '../src/services/storage.ts';
import { saveDraft } from '../src/services/workspace.ts';

test('encrypted drafts sync across independent sessions, including deletion; corrupted data is not overwritten', async t => {
  const vault = await mkdtemp(join(tmpdir(), 'zolfpl-cloud-sync-'));
  const app = createApi({ CLOUD_DIR: vault });
  const listener = app.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  t.after(async () => {
    await new Promise(resolve => listener.close(resolve));
    await rm(vault, { recursive: true, force: true });
  });
  const session = () => async (endpoint, options) => {
    const res = await fetch(`http://127.0.0.1:${listener.address().port}/${endpoint}`, options);
    if (!res.ok) throw new ApiError(res.status);
    return res.json();
  };
  const secret = makeVaultKey();
  const draft = saveDraft(emptyWorkspace('2026'), demoSquad, 'مستند خاص - My private eleven', 26).drafts[0];
  const a = session(), b = session();
  const result = await syncCloud(secret, { '2026': [draft] }, a);
  const restored = await syncCloud(secret, {}, b);
  assert.deepEqual(restored, result);
  assert.equal(restored['2026'][0].name, draft.name);
  assert.equal(restored['2026'][0].ids.length, 15);
  const [file] = await readdir(vault);
  const path = join(vault, file), stored = await readFile(path, 'utf8');
  assert.ok(!stored.includes(draft.name) && !stored.includes(secret));
  assert.deepEqual(Object.keys(JSON.parse(stored)).sort(), ['ciphertext', 'iv', 'revision']);
  await syncCloud(secret, { '2026': [{ ...draft, deleted: true, updated: draft.updated + 1 }] }, a);
  assert.equal((await syncCloud(secret, restored, b))['2026'][0].deleted, true);
  const envelope = JSON.parse(await readFile(path, 'utf8'));
  const modified = JSON.stringify({ ...envelope, ciphertext: (envelope.ciphertext[0] === 'A' ? 'B' : 'A') + envelope.ciphertext.slice(1) });
  await writeFile(path, modified);
  await assert.rejects(syncCloud(secret, {}, session()));
  assert.equal(await readFile(path, 'utf8'), modified);
});

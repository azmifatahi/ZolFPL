import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, readdir, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export function vaultRoutes(api, directory, limit = 1500) {
  const root = resolve(directory);
  const auth = /^Bearer ([a-f0-9]{64})$/;
  let queue = Promise.resolve();
  const pathFor = request => {
    const key = auth.exec(request.get('Authorization') ?? '')?.[1];
    return key ? resolve(root, `${createHash('sha256').update(key).digest('hex')}.json`) : null;
  };
  async function read(path) {
    try { return JSON.parse(await readFile(path, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  }
  const noCache = res => res.set('Cache-Control', 'no-store');
  api.get('/vault', async (req, res) => {
    noCache(res);
    const path = pathFor(req);
    if (!path) return res.status(401).json({ error: 'invalid_vault_key' });
    const data = await read(path);
    return res.json(data ?? { revision: null });
  });
  api.put('/vault', async (req, res) => {
    noCache(res);
    const path = pathFor(req);
    if (!path) return res.status(401).json({ error: 'invalid_vault_key' });
    const { iv, ciphertext, revision } = req.body ?? {};
    if (typeof iv !== 'string' || !/^[A-Za-z0-9_-]{16}$/.test(iv) || typeof ciphertext !== 'string'
      || !/^[A-Za-z0-9_-]{22,160000}$/.test(ciphertext) || (revision !== null && (typeof revision !== 'string' || !/^[a-f0-9]{32}$/.test(revision)))) {
      return res.status(400).json({ error: 'invalid_vault_payload' });
    }
    const job = queue.then(async () => {
      const current = await read(path);
      if ((current?.revision ?? null) !== revision) return res.status(409).json({ error: 'vault_conflict' });
      await mkdir(root, { recursive: true, mode: 0o700 });
      if (!current && (await readdir(root)).length >= limit) return res.status(507).json({ error: 'vault_limit' });
      const next = { revision: randomBytes(16).toString('hex'), iv, ciphertext };
      const tmp = `${path}.${next.revision}.tmp`;
      try {
        await writeFile(tmp, JSON.stringify(next), { mode: 0o600, flag: 'wx' });
        await rename(tmp, path);
      } finally { await unlink(tmp).catch(() => {}); }
      return res.json({ revision: next.revision });
    });
    queue = job.catch(() => {});
    await job;
  });
}

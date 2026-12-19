import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { createSources } from './sources.mjs';
import { vaultRoutes } from './vault.mjs';

export function createApi(config = {}, { fetcher } = {}) {
  const api = express();
  const source = createSources({ config, fetcher });
  api.disable('x-powered-by');
  api.set('etag', false);
  const hops = Number(config.TRUST_PROXY_HOPS ?? 0);
  if (Number.isInteger(hops) && hops > 0 && hops <= 3) api.set('trust proxy', hops);
  const origins = new Set(['https://localhost', ...(config.CORS_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean)]);
  api.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    const origin = req.get('Origin');
    if (origin) {
      res.vary('Origin');
      if (origins.has(origin)) res.set('Access-Control-Allow-Origin', origin).set('Access-Control-Expose-Headers', 'Retry-After');
    }
    if (req.method === 'OPTIONS') {
      if (!origins.has(origin)) return res.sendStatus(403);
      return res.set('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS').set('Access-Control-Allow-Headers', 'Content-Type, Authorization').sendStatus(204);
    }
    next();
  });
  const limiter = (limit, windowMs) => rateLimit({ limit, windowMs, standardHeaders: 'draft-8', legacyHeaders: false,
    validate: { xForwardedForHeader: false }, message: { error: 'rate_limited' } });
  api.use(limiter(150, 60000));
  api.get('/status', (_req, res) => res.json({ ok: true, cloud: Boolean(config.CLOUD_DIR) }));
  api.get('/fpl/snapshot', async (_req, res) => {
    try { res.set('Cache-Control', 'public, max-age=25').json(await source.snapshot()); }
    catch (err) { res.status(503).set('Cache-Control', 'no-store').set('Retry-After', String(Math.max(2, Math.ceil((err.wait ?? 2_000) / 1000)))).json({ error: 'fpl_unavailable' }); }
  });
  api.get('/fpl/entry/:id/:round', limiter(10, 60_000), async (req, res) => {
    try {
      const entry = await source.entry(Number(req.params.id), Number(req.params.round));
      if (!entry) return res.set('Cache-Control', 'no-store').status(404).json({ error: 'picks_not_published' });
      res.set('Cache-Control', 'public, max-age=60').json(entry);
    } catch (e) {
      if (e instanceof TypeError && e.message === 'Invalid entry or round') return res.status(400).json({ error: 'invalid_entry' });
      // Report blocked public reads without exposing upstream login pages, headers or credentials.
      const status = [401, 403, 429].includes(e.upstreamStatus) ? e.upstreamStatus : 503;
      res.set('Cache-Control', 'no-store').set('Retry-After', String(Math.max(2, Math.ceil((e.wait ?? 2_000) / 1000)))).status(status).json({ error: 'entry_unavailable' });
    }
  });
  api.get('/updates', async (_req, res) => {
    try { res.json({ release: await source.update() }); }
    catch { res.status(503).json({ error: 'release_unavailable' }); }
  });
  api.use('/vault', limiter(12, 60_000), express.json({ limit: '170kb' }));
  if (config.CLOUD_DIR) vaultRoutes(api, config.CLOUD_DIR);
  api.use((_req, res) => res.status(404).json({ error: 'not_found' }));
  api.use((err, _req, res, _next) => res.status(err.status >= 400 && err.status < 500 ? err.status : 500).json({ error: 'request_failed' }));
  return api;
}

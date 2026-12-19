import express from 'express';
import { fileURLToPath } from 'node:url';
import { createApi } from './api.mjs';

const app = express();
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
app.disable('x-powered-by');
app.use('/api', createApi(process.env));
app.use((_, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'" });
  next();
});
app.use('/assets', express.static(`${dist}assets`, { immutable: true, maxAge: '1y' }));
app.use(express.static(dist, { maxAge: '1h', setHeaders(res, path) { if (path.endsWith('/index.html')) res.set('Cache-Control', 'no-cache'); } }));
app.listen(Number(process.env.PORT ?? 4173), '0.0.0.0', () => console.log(`ZolFPL listening on port ${process.env.PORT ?? 4173}`));

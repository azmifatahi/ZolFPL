import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { createApi } from './server/api.mjs';
import pkg from './package.json';

export default defineConfig(({ mode }) => {
  const config = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  return {
    plugins: [react(), { name: 'zolfpl-api', configureServer(server) {
      server.middlewares.use('/api', createApi(config));
    }}],
    server: { host: '0.0.0.0', allowedHosts: ['.e2b.app'], watch: { ignored: ['**/android/**', '**/.vault/**'] } },
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  };
});

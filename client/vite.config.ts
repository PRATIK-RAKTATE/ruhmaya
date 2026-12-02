import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const root = fileURLToPath(new URL('.', import.meta.url));
const envDir = fileURLToPath(new URL('../', import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, envDir, ['BRAINER_DEV_API_PORT', 'BRAINER_PORT', 'PORT']);
  const target = 'http://127.0.0.1:' + (env.BRAINER_DEV_API_PORT ?? env.BRAINER_PORT ?? env.PORT ?? '3000');
  return {
    root,
    base: './',
    plugins: [react()],
    build: { outDir: '../server/dist/client', emptyOutDir: true },
    server: { proxy: { '/api': target, '/healthz': target } }
  };
});

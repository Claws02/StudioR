import tailwind from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { offline } from './tools/offline.ts';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative paths, so the built folder works at any address: a domain root, GitHub Pages or a self-hosted server.
  base: './',
  plugins: [react(), tailwind(), offline()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  define: { __APP_VERSION__: JSON.stringify((JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version) },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 2600 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60_000 },
});

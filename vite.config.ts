import { crx } from '@crxjs/vite-plugin';
import { defineConfig } from 'vite';
import manifest from './manifest.config';

export default defineConfig({
  plugins: [crx({ manifest })],
  build: { target: 'chrome123', chunkSizeWarningLimit: 900, rollupOptions: { input: { letter: 'src/letter/index.html' } } },
});

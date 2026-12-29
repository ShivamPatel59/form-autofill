import { defineConfig } from 'vite';

// Serves the test forms. 127.0.0.1 and localhost count as different sites, which the embedded-form test relies on.
export default defineConfig({
  root: import.meta.dirname,
  server: { port: 5179, strictPort: true, host: '127.0.0.1', allowedHosts: ['localhost'] },
  optimizeDeps: { include: ['react', 'react-dom/client', 'react-select', 'react/jsx-dev-runtime'] },
});

import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e', timeout: 20_000, use: { actionTimeout: 5_000 }, fullyParallel: true, workers: 3, reporter: 'list',
  webServer: { command: 'npx vite --config fixtures/vite.config.ts', url: 'http://127.0.0.1:5179/traps.html', reuseExistingServer: true },
});

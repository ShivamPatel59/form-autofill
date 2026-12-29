import { defineConfig } from 'vitest/config';

// Real requests to Groq with a made-up applicant. Waits for the free per-minute limit, so it takes a few minutes.
export default defineConfig({ test: { include: ['tests/prompts/**/*.test.ts'], testTimeout: 240_000, fileParallelism: false } });

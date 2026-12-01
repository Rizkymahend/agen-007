import { defineConfig } from 'vitest/config';
import base from './vitest.config';

// Integration tests hit real Postgres/Redis and share state, so they run serially.
// Built by spreading (not mergeConfig) so the base exclude list does not hide these files.
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['tests/integration/**/*.int.test.ts'],
    exclude: ['**/node_modules/**'],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});

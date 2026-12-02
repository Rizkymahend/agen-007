import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const pkg = (name: string) =>
  fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url));

// Tests run against TypeScript sources so no build step is needed first.
export default defineConfig({
  resolve: {
    alias: {
      '@agen-007/shared': pkg('shared'),
      '@agen-007/config': pkg('config'),
      '@agen-007/database': pkg('database'),
      '@agen-007/blockchain': pkg('blockchain'),
      '@agen-007/montra': pkg('montra'),
      '@agen-007/x-connectors': pkg('x-connectors'),
      '@agen-007/analyzer': pkg('analyzer'),
      '@agen-007/ai': pkg('ai'),
      '@agen-007/accounting': pkg('accounting'),
      '@agen-007/risk': pkg('risk'),
      '@agen-007/notify': pkg('notify'),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    // Integration tests need real Postgres/Redis: run them with npm run test:integration.
    exclude: ['tests/integration/**', '**/node_modules/**'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['apps/api/src/**', 'apps/worker/src/scanner/**', 'packages/*/src/**'],
      exclude: [
        'apps/api/src/main.ts',
        'apps/api/src/realtime.ts',
        'packages/database/src/prisma-repositories.ts',
      ],
    },
  },
});

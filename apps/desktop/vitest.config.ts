import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Never scan build output or packaged app copies for tests.
    include: ['test/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html'],
      reportsDirectory: './coverage',
      include: ['src/**/*.ts'],
    },
  },
});

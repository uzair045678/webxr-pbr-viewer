import { defineConfig } from 'vitest/config';

// BASE_PATH is set by the Pages workflow; the default works for dev and preview.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});

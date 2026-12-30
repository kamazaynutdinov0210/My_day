import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    environment: 'jsdom',
    root: '.',
    cache: {
      dir: '.vitest/cache',
    },
    sequence: {
      shuffler: undefined,
    },
  },
})
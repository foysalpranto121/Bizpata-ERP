/** Vitest config for `npm run export:dataset`: runs only the dataset export, with the app's @ alias. */
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  test: {
    include: ['scripts/export-demo-dataset.ts'],
    testTimeout: 60_000,
  },
})

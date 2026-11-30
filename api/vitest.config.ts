import { defineConfig } from 'vitest/config'

// Each test file starts its own in-memory Postgres (WASM) and runs every migration, which is slow
// when several start at once. Run the files one at a time and allow time for the setup.
export default defineConfig({
  test: {
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 180_000,
  },
})

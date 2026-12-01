import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    // The router plugin must come before the React plugin.
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    // Each file starts its own jsdom; with all cores in use, workers time out or crash on this machine.
    maxWorkers: 2,
    exclude: ['api/**', 'e2e/**', 'node_modules/**', 'dist/**'],
    // The first screen in a test file loads its routes lazily, which can take a few seconds.
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
})

import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  optimizeDeps: { exclude: ['blackbox'] },
  worker: { format: 'es' },
})

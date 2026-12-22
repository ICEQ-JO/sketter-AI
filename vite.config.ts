import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const api = 'http://127.0.0.1:4747'
export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500, rollupOptions: { input: { main: 'web/index.html', viewer: 'web/viewer.html' } } },
  server: { proxy: { '/api': api, '/frame': api, '/files': api } },
})

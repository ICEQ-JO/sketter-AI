import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Relative addresses, so it works at any path, GitHub Pages included.
export default defineConfig({ root: import.meta.dirname, base: './', plugins: [react()], build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 900 } })

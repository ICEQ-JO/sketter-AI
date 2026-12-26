import fs from 'node:fs'
import path from 'node:path'
import { build, defineConfig, type InlineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const api = 'http://127.0.0.1:4747'
const out = path.resolve('dist')

/** The viewer that goes along with a sent canvas: the same app, all in one file. */
const sent: InlineConfig = {
  configFile: false,
  root: 'web',
  logLevel: 'warn',
  plugins: [react()],
  build: { outDir: path.join(out, '.sent'), emptyOutDir: true, assetsInlineLimit: () => true, cssCodeSplit: false, modulePreload: false, chunkSizeWarningLimit: 9000, rollupOptions: { input: 'web/sent.html', output: { codeSplitting: false } } },
}
const alsoSent = (): Plugin => ({
  name: 'skitter-sent',
  apply: 'build',
  async closeBundle() {
    await build(sent)
    const dir = path.join(out, '.sent')
    const read = (href: string) => fs.readFileSync(path.join(dir, href), 'utf8')
    let html = read('sent.html')
    html = html.replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_, f) => `<style>${read(f)}</style>`)
    let js = ''
    html = html.replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g, (_, f) => ((js += read(f)), ''))
    // It runs after the canvas has been read, so it goes last.
    html = html.replace('</body>', () => `<script type="module">${js.replace(/<\/script/gi, '<\\/script')}</script></body>`)
    fs.writeFileSync(path.join(out, 'sent.html'), html)
    fs.rmSync(dir, { recursive: true })
  },
})

export default defineConfig({
  root: 'web',
  plugins: [react(), alsoSent()],
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500, rollupOptions: { input: { main: 'web/index.html', viewer: 'web/viewer.html' } } },
  server: { proxy: { '/api': api, '/frame': api, '/files': api } },
})

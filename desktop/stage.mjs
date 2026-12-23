// Puts everything the app needs in stage/, bundled, so it ships without a big node_modules.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const here = import.meta.dirname
const root = path.join(here, '..')
const need = createRequire(path.join(root, 'package.json'))
const { rolldown } = need('rolldown')
const out = path.join(here, 'stage')
fs.rmSync(out, { recursive: true, force: true })

execFileSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'warn'], { cwd: root, stdio: 'inherit' })
fs.cpSync(path.join(root, 'dist'), path.join(out, 'dist'), { recursive: true })

const bundle = async (input, file, external) => {
  const b = await rolldown({ input, external, platform: 'node', cwd: input.startsWith(here) ? here : root })
  await b.write({ file: path.join(out, file), format: 'esm', codeSplitting: false })
}
await bundle(path.join(root, 'src/server.ts'), 'lib/server.js', ['puppeteer-core', /^pdfjs-dist/])
await bundle(path.join(root, 'src/mcp.ts'), 'lib/mcp.js', [])
await bundle(path.join(here, 'main.js'), 'main.js', ['electron'])
for (const f of ['frame.js', 'frame.css']) fs.copyFileSync(path.join(root, 'src', f), path.join(out, 'lib', f))

// PDF reading loads its worker from a file beside it, so it stays as it is.
const pdf = path.join(root, 'node_modules/pdfjs-dist')
for (const f of ['package.json', 'LICENSE', 'legacy/build/pdf.mjs', 'legacy/build/pdf.worker.mjs']) fs.cpSync(path.join(pdf, f), path.join(out, 'node_modules/pdfjs-dist', f))
fs.copyFileSync(path.join(here, 'preload.cjs'), path.join(out, 'preload.cjs'))
fs.copyFileSync(path.join(here, 'build/icon.png'), path.join(out, 'icon.png'))

const { version, description, license } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify({
  name: 'skitter', productName: 'Skitter', version, description, license, type: 'module', main: 'main.js', desktopName: 'skitter.desktop',
  author: { name: 'Skitter contributors', email: 'noreply@github.com' }, homepage: 'https://skitter-canvas.vercel.app',
  dependencies: { 'pdfjs-dist': JSON.parse(fs.readFileSync(path.join(pdf, 'package.json'), 'utf8')).version },
}, null, 2))

// Opens a throwaway copy of Skitter and takes pictures: light, dark and phone. Never touches real canvases.
// node scripts/look.mjs [folder for the pictures] [#project/canvas]   Run npm run build first.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import puppeteer from 'puppeteer-core'
import { findChrome } from '../src/shot.ts'

const root = path.join(import.meta.dirname, '..')
const [out = path.join(os.tmpdir(), 'skitter-look'), where = ''] = process.argv.slice(2)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitter-'))
const port = 4800 + Math.floor(Math.random() * 90)
fs.mkdirSync(out, { recursive: true })
fs.cpSync(path.join(root, 'examples'), dir, { recursive: true })
const app = spawn(process.execPath, [path.join(root, 'src/server.ts')], { env: { ...process.env, SKITTER_PORT: String(port), SKITTER_DIR: dir }, stdio: 'inherit' })
const url = `http://localhost:${port}/`
let browser
try {
  for (let i = 0; ; i++) {
    if (await fetch(`${url}api/health`).then((r) => r.ok, () => false)) break
    if (i > 100) throw new Error('Skitter did not start')
    await new Promise((r) => setTimeout(r, 100))
  }
  browser = await puppeteer.launch({ executablePath: findChrome() })
  await Promise.all([['light', 1440, 900], ['dark', 1440, 900], ['phone', 390, 780]].map(async ([name, width, height]) => {
    const page = await (await browser.createBrowserContext()).newPage()
    page.on('pageerror', (e) => { console.error(`${name}: ${e.message}`); process.exitCode = 1 })
    await page.setViewport({ width, height, isMobile: name === 'phone', hasTouch: name === 'phone' })
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: name === 'dark' ? 'dark' : 'light' }])
    await page.goto(url + where)
    await new Promise((r) => setTimeout(r, 3500))
    await page.screenshot({ path: path.join(out, `${name}.png`) })
    console.log(path.join(out, `${name}.png`))
  }))
} finally {
  await browser?.close()
  app.kill()
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}

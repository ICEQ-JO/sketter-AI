// Measures how much work moving around takes, on a small and a full made-up canvas. Fails when the full one got slow.
// npm run build && npm run speed
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import puppeteer from 'puppeteer-core'
import { findChrome } from '../src/shot.ts'

const root = path.join(import.meta.dirname, '..')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitter-speed-'))
const port = 5400 + Math.floor(Math.random() * 90)
const nap = (ms) => new Promise((r) => setTimeout(r, ms))
const url = `http://localhost:${port}/`

/** Sections of 40 boxes, with arrows between them. Every sixth arrow has words. */
function make(name, n) {
  const [items, arrows, cols] = [[], [], Math.ceil(Math.sqrt(n / 40))]
  for (let k = 0; k < n; k++) {
    const [s, c] = [Math.floor(k / 40), k % 40]
    const [x, y] = [(s % cols) * 2000, Math.floor(s / cols) * 1500]
    if (!c) items.push({ id: `part-${s}`, type: 'section', title: `Part ${s}`, x: x - 40, y: y - 80, w: 1900, h: 1350 })
    items.push({ id: `n${k}`, type: 'shape', shape: ['round', 'rect', 'diamond', 'cylinder', 'ellipse'][k % 5], title: '', text: `Thing ${k}\nwith a short line`, x: x + (c % 8) * 230, y: y + Math.floor(c / 8) * 250, w: 180, h: 90, color: ['ink', 'red', 'blue', 'green'][k % 4], fill: ['none', 'tint', 'hatch', 'dither'][k % 4] })
    if (c % 5) arrows.push({ id: `a${k}`, from: `n${k - 1}`, to: `n${k}`, ...(k % 6 === 0 && { label: 'goes to' }) })
  }
  fs.mkdirSync(path.join(dir, 'speed', name), { recursive: true })
  fs.writeFileSync(path.join(dir, 'speed', name, 'canvas.json'), JSON.stringify({ items, arrows }))
}
make('small', 100)
make('full', 1000)

const app = spawn(process.execPath, [path.join(root, 'src/server.ts')], { env: { ...process.env, SKITTER_PORT: String(port), SKITTER_DIR: dir }, stdio: 'ignore' })
let browser
const sent = {}

/** Milliseconds of work for each frame. The middle of three goes, since other programs get in the way. */
async function measure(canvas, close) {
  const page = await browser.newPage()
  if (!(canvas in sent)) (sent[canvas] = 0), page.on('request', (r) => { if (r.url().endsWith('/api/measure')) sent[canvas]++ })
  await page.setViewport({ width: 1600, height: 1000 })
  const cdp = await page.createCDPSession()
  const wheel = (deltaX, deltaY, modifiers = 0) => cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 800, y: 450, deltaX, deltaY, modifiers })
  await page.goto(`${url}#speed/${canvas}`)
  await page.waitForSelector('.world > .item')
  if (close) for (let i = 0; i < 8; i++) await wheel(0, -30, 2)
  await nap(2500)
  const go = async (step) => {
    const all = []
    for (let k = 0; k < 3; k++) {
      await page.tracing.start({ categories: ['devtools.timeline', 'cc'] })
      for (let i = 0; i < 24; i++) await step(i), await nap(8)
      await nap(100)
      const frames = JSON.parse(Buffer.from(await page.tracing.stop()).toString()).traceEvents.filter((e) => e.ph === 'X' && e.name === 'ProxyMain::BeginMainFrame')
      all.push(frames.reduce((sum, e) => sum + e.dur / 1000, 0) / Math.max(1, frames.length))
    }
    return all.sort((a, b) => a - b)[1]
  }
  const move = await go((i) => wheel(10, i < 12 ? 10 : -10))
  const zoom = await go((i) => wheel(0, i < 12 ? 8 : -8, 2))
  await page.close()
  return { move, zoom }
}

try {
  for (let i = 0; !(await fetch(`${url}api/health`).then((r) => r.ok, () => false)); i++) {
    if (i > 100) throw new Error('Skitter did not start')
    await nap(100)
  }
  browser = await puppeteer.launch({ executablePath: findChrome(), args: process.env.CI ? ['--no-sandbox'] : [] })
  const small = await measure('small')
  const full = await measure('full')
  const close = await measure('full', true)
  // Computers differ, so the full canvas is held against the small one on the same computer. Anything that fits in a frame is fine.
  const show = (name, r, most) => {
    for (const k of ['move', 'zoom']) {
      const limit = Math.max(16, small[k] * most)
      const bad = most && r[k] > limit
      if (bad) process.exitCode = 1
      console.log(`${bad ? 'SLOW' : 'ok  '} ${name}, ${k}: ${r[k].toFixed(1)} ms a frame${most ? `, at most ${limit.toFixed(1)}` : ''}`)
    }
  }
  show('100 shapes', small)
  show('1,000 shapes', full, 5)
  show('1,000 shapes, close up', close, 3)
  // Boxes measure their text the first time. One request each would save and send the whole canvas a thousand times.
  if (sent.full > 20) process.exitCode = 1
  console.log(`${sent.full > 20 ? 'SLOW' : 'ok  '} opening 1,000 new shapes: ${sent.full} requests to save their sizes, at most 20`)
} finally {
  await browser?.close()
  app.kill()
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}

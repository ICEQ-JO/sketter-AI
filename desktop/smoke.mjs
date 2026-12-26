// Uses a built app the way people and agents do. node smoke.mjs <path to the app>
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import puppeteer from 'puppeteer-core'

const exe = path.resolve(process.argv[2])
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skitter smoke '))
const [port, debug] = [4899, 4898]
const env = { ...process.env, SKITTER_PORT: String(port), SKITTER_DIR: path.join(tmp, 'work'), SKITTER_DATA: path.join(tmp, 'data'), XDG_DATA_HOME: path.join(tmp, 'share'), SKITTER_NO_UPDATE: '1' }
const get = (p) => fetch(`http://127.0.0.1:${port}/api/${p}`).then((r) => r.json())
const until = async (what, f, ms = 40_000) => {
  for (const t = Date.now(); Date.now() - t < ms; await new Promise((r) => setTimeout(r, 150))) { const v = await f().catch(() => null); if (v) return v }
  throw new Error(`${what} did not happen`)
}
const check = (what, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) process.exitCode = 1 }
const gone = () => until('closing', async () => !(await get('health').catch(() => null)), 15_000)

const flags = process.argv.slice(3)
let t0 = Date.now()
const app = spawn(exe, [`--remote-debugging-port=${debug}`, ...flags], { env, stdio: 'inherit' })
try {
  await until('starting', () => get('health'))
  console.log(`     answered after ${Date.now() - t0} ms`)
  const browser = await until('the window', () => puppeteer.connect({ browserURL: `http://127.0.0.1:${debug}`, defaultViewport: null }))
  const page = await until('the home page', async () => (await browser.pages()).find((p) => p.url().startsWith(`http://localhost:${port}`)))
  await page.waitForFunction(() => document.body.innerText.includes('What are we making?'), { timeout: 20_000 })
  check(`home page shows after ${Date.now() - t0} ms`, true)
  await page.screenshot({ path: path.join(import.meta.dirname, 'out', 'smoke-home.png') })
  await browser.disconnect()

  const info = await get('tree')
  check('says how to connect an agent', info.mcpEnv.ELECTRON_RUN_AS_NODE === '1' && fs.existsSync(info.mcp[1]))
  console.log(`     chat finds: ${info.brains.filter((b) => b.here).map((b) => b.name).join(', ') || 'no agent'}`)
  const agent = new Client({ name: 'smoke', version: '1' })
  await agent.connect(new StdioClientTransport({ command: info.mcp[0], args: info.mcp.slice(1), env: { ...env, ...info.mcpEnv }, stderr: 'inherit' }))
  const call = async (name, args = {}) => { const r = await agent.callTool({ name, arguments: args }); if (r.isError) throw new Error(`${name}: ${r.content[0].text}`); return r.content }
  check('an agent draws', (await call('diagram', { canvas: 'smoke/one', text: 'a: One\nb: Two\na > b' }))[0].text.startsWith('ok'))
  await call('write', { canvas: 'smoke/one', items: [{ id: 'page', size: 'square', html: '<style>body{background:#f40}</style><h1>Hello</h1><script>nope()</script>' }] })
  const [shot, words] = await call('see', { canvas: 'smoke/one', ids: ['page'] })
  fs.writeFileSync(path.join(import.meta.dirname, 'out', 'smoke-see.jpg'), Buffer.from(shot.data, 'base64'))
  check('an agent sees its page', shot.type === 'image' && shot.data.length > 4000)
  check('and is told about its script error', /nope/.test(words?.text ?? ''))
  const pdf = path.join(tmp, 'a.pdf')
  fs.writeFileSync(pdf, makePdf('Skitter reads this'))
  const made = (await call('write', { canvas: 'smoke/one', items: [{ id: 'doc', file: pdf }] }))[0].text
  check('an agent reads a PDF', /Skitter reads this/.test((await call('read', { canvas: 'smoke/one', ids: ['doc'] }))[0].text) || (console.log(made), false))

  const sent = await fetch(`http://127.0.0.1:${port}/api/send?project=smoke`).then((r) => r.text())
  const opened = await fetch(`http://127.0.0.1:${port}/api/open`, { method: 'POST', headers: { 'x-skitter': '1' }, body: sent }).then((r) => r.json())
  check('a canvas is sent as a file and opened again', opened.project === 'smoke-2')

  app.kill()
  await gone()
  t0 = Date.now()
  check('an agent opens the closed app by itself', /one/.test((await call('list'))[0].text))
  console.log(`     ready after ${Date.now() - t0} ms`)
  await call('see', { canvas: 'smoke/one', ids: ['page'] })
  await new Promise((r) => setTimeout(r, 500))
  check('and it stays open', !!(await get('health')))
  process.kill((await get('health')).pid)
  await gone()
  await new Promise((r) => setTimeout(r, 1500))
  check('it comes back after a crash', /one/.test((await call('list'))[0].text))
  process.kill((await get('health')).pid)
  await agent.close()
} catch (e) {
  console.error('FAIL', e)
  process.exitCode = 1
} finally {
  app.kill()
  await gone().catch(() => {})
  await new Promise((r) => setTimeout(r, 1000))
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
}
process.exit()

function makePdf(text) {
  const body = `BT /F1 24 Tf 40 100 Td (${text}) Tj ET`
  const parts = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${body.length}>>stream\n${body}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
  let out = '%PDF-1.4\n'
  const at = parts.map((p, i) => { const o = out.length; out += `${i + 1} 0 obj${p}endobj\n`; return o })
  const x = out.length
  return `${out}xref\n0 6\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`
}

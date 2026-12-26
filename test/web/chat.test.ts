// The chat, used like a person would, in a real browser, with a stand-in for the agent program.
// npm run build && npm run test:web   It makes its own server and folder, and never touches real canvases.
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import puppeteer, { type Browser, type KeyInput, type Page } from 'puppeteer-core'
import { findChrome } from '../../src/shot.ts'
import type { Doc } from '../../src/types.ts'

const root = path.join(import.meta.dirname, '../..')
const slow = process.env.CI ? 3 : 1 // the computers there are busy
const pictures = path.join(os.tmpdir(), 'skitter-web-tests') // of what went wrong

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitter-chat-web-'))
const fake = fs.mkdtempSync(path.join(os.tmpdir(), 'skitter-fake-'))
let port = 0
let app: ChildProcess
let browser: Browser
let page: Page
const errors: string[] = []

/** Tries again until it holds. The last reason it did not is the one you see. */
async function soon<T>(check: () => T | Promise<T>, ms = 8000): Promise<T> {
  for (const end = Date.now() + ms * slow; ; await new Promise((r) => setTimeout(r, 25))) {
    try {
      return await check()
    } catch (e) {
      if (Date.now() > end) throw e
    }
  }
}
const saved = (): Doc => JSON.parse(fs.readFileSync(path.join(dir, 'web/chat/canvas.json'), 'utf8'))
const texts = () => saved().items.map((i) => i.text)

async function visit(width = 1280, height = 800, touch = false) {
  const p = await (await browser.createBrowserContext()).newPage()
  p.on('pageerror', (e) => errors.push(String((e as Error).stack ?? e)))
  p.setDefaultTimeout(8000 * slow)
  await p.setViewport({ width, height, hasTouch: touch, isMobile: touch })
  await p.emulateFocusedPage(true)
  await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  await p.goto(`http://localhost:${port}/#web/chat`)
  await p.waitForSelector('#ask')
  return p
}
const all = (sel: string) => page.$$eval(sel, (els) => els.map((e) => e.textContent!.trim()))
/** The last thing matching says this. */
const says = (sel: string, want: string | RegExp) => soon(async () => {
  const now = (await all(sel)).at(-1) ?? ''
  typeof want === 'string' ? assert.equal(now, want) : assert.match(now, want)
})
const click = async (sel: string, n = -1) => {
  await page.waitForSelector(sel)
  const els = await page.$$(sel)
  await els.at(n)!.click()
}
const press = async (keys: string) => {
  const [key, ...held] = keys.split(' ').reverse() as KeyInput[]
  for (const k of held) await page.keyboard.down(k)
  await page.keyboard.press(key)
  for (const k of held) await page.keyboard.up(k)
}
const write = async (text: string, keys = 'Enter') => {
  await page.focus('#ask')
  await page.keyboard.type(text)
  await press(keys)
}
const idle = () => page.waitForSelector('.compose .stop', { hidden: true })
const reply = '.msg.agent .md'

before(async () => {
  assert.ok(fs.existsSync(path.join(root, 'dist/index.html')), 'Run npm run build first')
  const executablePath = findChrome()
  assert.ok(executablePath, 'This needs Chrome, Chromium or Edge. Set SKITTER_CHROME to its path')
  const s = net.createServer().listen(0, '127.0.0.1')
  await once(s, 'listening')
  port = (s.address() as net.AddressInfo).port
  s.close()
  await once(s, 'close')
  // No real agent may ever be started from here.
  const agents = Object.fromEntries(['claude', 'codex', 'opencode'].map((n) => [`SKITTER_${n.toUpperCase()}`, path.join(root, `test/agents/${n}.mjs`)]))
  app = spawn(process.execPath, [path.join(root, 'src/server.ts')], { env: { ...process.env, ...agents, SKITTER_PORT: String(port), SKITTER_DIR: dir, SKITTER_FAKE_DIR: fake, SKITTER_FAKE_MS: '100' }, stdio: ['ignore', 'ignore', 'inherit'] })
  await soon(async () => assert.ok(await fetch(`http://localhost:${port}/api/health`).then((r) => r.ok, () => false), 'Skitter did not start'), 20_000)
  const r = await fetch(`http://localhost:${port}/api/create`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-skitter': '1' }, body: JSON.stringify({ project: 'web', canvas: 'chat' }) })
  assert.ok(r.ok)
  browser = await puppeteer.launch({ executablePath, args: process.env.CI ? ['--no-sandbox'] : [] })
})
after(async () => {
  await browser?.close()
  if (app && app.exitCode === null) app.kill(), await once(app, 'exit')
  for (const d of [dir, fake]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})

describe('the chat', () => {
  const step = (name: string, run: () => Promise<void>) => it(name, async () => {
    try {
      await run()
      assert.deepEqual(errors, [])
    } catch (e) {
      fs.mkdirSync(pictures, { recursive: true })
      const at = path.join(pictures, `chat-${name.replace(/\W+/g, '-')}.png`)
      await page?.screenshot({ path: at as `${string}.png` })
      throw new Error(`${(e as Error).message}\nPicture: ${at}`, { cause: e })
    }
  })

  step('sends, and shows HTML in a reply as words', async () => {
    page = await visit()
    await click('[aria-label="Open chat"]')
    await write('hello')
    await says(reply, 'ok: hello')
    await write('<img src=x onerror="window.ran=1">')
    await says(reply, /^ok: <img/)
    assert.equal(await page.evaluate(() => (window as { ran?: number }).ran), undefined)
    await idle()
  })

  step('keeps what was not sent through a reload', async () => {
    await page.focus('#ask')
    await page.keyboard.type('half a thought')
    await page.reload()
    await page.waitForSelector('#ask')
    await soon(async () => assert.equal(await page.$eval('#ask', (e) => (e as HTMLTextAreaElement).value), 'half a thought'))
    await page.focus('#ask')
    await page.evaluate(() => (document.activeElement as HTMLTextAreaElement).select()) // Ctrl+A does not do this on a Mac
    await press('Backspace')
  })

  step('queues, lets a waiting message be changed, stops, and holds it until sent', async () => {
    await write('slow one')
    await page.waitForSelector('.compose .stop')
    await write('next thing')
    await says('.queue li p', 'next thing')
    await click('[aria-label="Edit waiting message"]')
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Edit waiting message' && document.activeElement.tagName === 'TEXTAREA')
    await page.keyboard.type(' changed')
    await press('Enter')
    await says('.queue li p', 'next thing changed')
    await click('.compose .stop')
    await says('.queue.held header b', 'Waiting for you')
    await says('.msg.agent .aside', 'Stopped')
    await click('.queue header .solid')
    await says(reply, 'ok: next thing changed')
    await idle()
  })

  step('says something in the middle of the work', async () => {
    await write('use tools')
    await page.waitForSelector('.compose .stop')
    await write('go left', 'Control Enter')
    await says(reply, 'Changed course: go left')
    await says('.msg.user .aside', 'Said while working')
    await idle()
  })

  step('edits a message in a copy of the canvas, uses it, and goes back', async () => {
    await page.$eval('.msg.user [aria-label="Edit"]', (e) => (e as HTMLElement).click())
    await page.waitForSelector('.edit textarea:focus')
    await page.evaluate(() => (document.activeElement as HTMLTextAreaElement).select()) // Ctrl+A does not do this on a Mac
    await page.keyboard.type('draw pear')
    await press('Enter')
    await says('.versions .version[aria-current]', 'Draw pear')
    await says(reply, 'Drew pear.')
    await idle()
    assert.ok(!texts().includes('pear'), 'the copy also drew on the original')
    await click('.versions .version', 0)
    await soon(async () => assert.ok((await all(reply)).includes('ok: next thing changed')))
    await click('.versions .version')
    await says(reply, 'Drew pear.')
    await click('.versions .solid')
    await soon(() => assert.ok(texts().includes('pear')))
    await page.waitForSelector('.versions', { hidden: true })
    await click('.split button')
    await soon(() => assert.ok(!texts().includes('pear')))
    await soon(async () => assert.ok((await all(reply)).includes('ok: next thing changed')))
    await click('.versions .version')
    await says(reply, 'Drew pear.')
    await click('[aria-label="Delete this version"]')
    await page.waitForSelector('.versions', { hidden: true })
    await soon(async () => assert.ok((await all(reply)).includes('ok: next thing changed')))
  })

  step('draws 3 ways in one thread, keeps one, and brings the others back', async () => {
    await click('[aria-label="New thread"]')
    await click('[aria-label="Try 3 ways"]')
    await write('draw way')
    await soon(async () => assert.equal((await page.$$('.ways .keep')).length, 3))
    await soon(async () => assert.equal((await page.$$('.way-tag')).length, 3))
    const ways = () => texts().filter((t) => t === 'way').length
    await soon(() => assert.equal(ways(), 3))
    await click('.way-tag button', 1)
    await soon(() => assert.equal(ways(), 1))
    await page.waitForSelector('.way-tag', { hidden: true })
    await click('.kept button')
    await soon(() => assert.equal(ways(), 3))
    await click('.ways .see', 0)
    await page.waitForSelector('.way-tag.on')
    await click('.ways .keep', 0)
    await soon(() => assert.equal(ways(), 1))
    await write('recall')
    await says(reply, /draw way/)
    await idle()
  })

  step('undoes what an older reply drew, and keeps the newer', async () => {
    await click('[aria-label="New thread"]')
    await write('draw alpha')
    await says(reply, 'Drew alpha.')
    await idle()
    await write('draw beta')
    await says(reply, 'Drew beta.')
    await idle()
    await soon(() => assert.ok(texts().includes('alpha') && texts().includes('beta')))
    await soon(async () => assert.equal((await page.$$('.acts .undo')).length, 2))
    await page.$eval('.acts .undo', (e) => (e as HTMLElement).click())
    await soon(() => assert.deepEqual([texts().includes('alpha'), texts().includes('beta')], [false, true]))
  })

  const paste = async () => {
    await page.focus('#ask')
    await page.evaluate(async () => {
      const c = document.createElement('canvas')
      c.width = 2400
      c.height = 1200
      c.getContext('2d')!.fillRect(100, 100, 900, 500)
      const data = new DataTransfer()
      data.items.add(new File([await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!)))], 'shot.png', { type: 'image/png' }))
      document.querySelector('#ask')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    })
    await page.waitForSelector('.thumbs li:not(.going) img')
  }
  step('takes a pasted picture to the agent', async () => {
    await paste()
    await write('look')
    await says(reply, 'ok: look (1 pictures)')
    // Made smaller on the way, and still there to see.
    await soon(async () => assert.equal(await page.$eval('.msg.user .pics img', (e) => (e as HTMLImageElement).naturalWidth), 1568))
    assert.ok(!saved().items.some((i) => i.type === 'image'), 'the picture also landed on the canvas')
  })

  step('takes the style of a picture with one press', async () => {
    await idle()
    await paste()
    await page.click('.quick ::-p-text(Use this style)')
    await soon(async () => assert.match(await page.$eval('.msg.agent:last-of-type, .msg.agent', () => [...document.querySelectorAll('.msg.agent')].at(-1)!.textContent!), /Take the look of this project.*\(1 pictures\)/s))
    assert.equal(await page.$('.thumbs'), null)
  })

  step('works on a phone', async () => {
    await page.browserContext().close()
    page = await visit(390, 780, true)
    await write('from a phone', 'Enter')
    await says('.answer p', 'ok: from a phone')
    const sizes = await page.$$eval('.bar-chat button', (els) => els.map((e) => e.getBoundingClientRect()).filter((r) => r.width).map((r) => [r.width, r.height]))
    assert.ok(sizes.every(([w, h]) => w >= 44 && h >= 44), `a button is too small for a finger: ${JSON.stringify(sizes)}`)
    const box = await page.$eval('.bar-chat', (e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, height: r.height } })
    assert.ok(box.left >= 0 && box.right <= 390 && box.height <= 780 * 0.4 + 1, JSON.stringify(box))
  })
})

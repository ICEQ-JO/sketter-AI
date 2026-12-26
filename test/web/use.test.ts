// Uses Skitter like a person would, in a real browser, and checks both the screen and what was saved.
// npm run build && npm run test:web   It makes its own server and folder, and never touches real canvases.
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import puppeteer, { type Browser, type ElementHandle, type Frame, type KeyInput, type Page } from 'puppeteer-core'
import { findChrome } from '../../src/shot.ts'
import type { Doc, Draft, Item, Op } from '../../src/types.ts'

const root = path.join(import.meta.dirname, '../..')
const slow = process.env.CI ? 3 : 1 // the computers there are busy
const pictures = path.join(os.tmpdir(), 'skitter-web-tests') // of what went wrong

// ---------- a server, and what it saved ----------

type Server = { dir: string; port: number; app: ChildProcess }
const freePort = async () => {
  const s = net.createServer().listen(0, '127.0.0.1')
  await once(s, 'listening')
  const { port } = s.address() as net.AddressInfo
  s.close()
  await once(s, 'close')
  return port
}
const start = async (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitter-web-')), at?: number): Promise<Server> => {
  const port = at ?? (await freePort())
  const app = spawn(process.execPath, [path.join(root, 'src/server.ts')], { env: { ...process.env, SKITTER_PORT: String(port), SKITTER_DIR: dir }, stdio: ['ignore', 'ignore', 'inherit'] })
  await soon(async () => assert.ok(await fetch(`http://localhost:${port}/api/health`).then((r) => r.ok, () => false), 'Skitter did not start'), 20_000)
  return { dir, port, app }
}
const stop = async (s: Server) => {
  if (s.app.exitCode !== null || s.app.signalCode !== null) return
  s.app.kill()
  await once(s.app, 'exit')
}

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

let main: Server
let browser: Browser

const post = async (action: string, data: object) => {
  const r = await fetch(`http://localhost:${main.port}/api/${action}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-skitter': '1', 'x-agent': 'tester' }, body: JSON.stringify(data) })
  assert.ok(r.ok, `${action}: ${await r.clone().text()}`)
  return r.json()
}
const file = (canvas: string, name = 'canvas.json') => fs.readFileSync(path.join(main.dir, 'web', canvas, name), 'utf8')
const saved = (canvas: string): Doc => JSON.parse(file(canvas))
const one = (canvas: string, id: string) => saved(canvas).items.find((i) => i.id === id) ?? assert.fail(`${id} is not saved`)
const place = ({ x, y, w, h }: Item) => [x, y, w, h]

const box = (id: string, x: number, y: number, more: Partial<Item> = {}): Op => ({ op: 'add', item: { id, type: 'shape', shape: 'round', text: id, x, y, w: 180, h: 90, ...more } })
/** It keeps its size. One that fits its content shrinks a moment after it loads, and a click on its middle can miss. */
const frame = (id: string, x: number, html: string, [w, h] = [1280, 720]): Op => ({ op: 'add', item: { id, type: 'html', title: id, x, y: 0, w, h, auto: false }, html })

// ---------- a person ----------

type Person = Awaited<ReturnType<typeof visit>>
async function visit(canvas: string, { width = 1280, height = 800, motion = false, touch = false, server = main, first = () => {} } = {}) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String((e as Error).stack ?? e)))
  page.setDefaultTimeout(8000 * slow)
  await page.setViewport({ width, height, hasTouch: touch })
  // Several pages are open at the same time, and each has to believe it is the one in front.
  await page.emulateFocusedPage(true)
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: motion ? 'no-preference' : 'reduce' }])
  await page.evaluateOnNewDocument(first)
  await page.goto(`http://localhost:${server.port}/#${canvas && `web/${canvas}`}`)
  await page.waitForSelector(canvas ? '.stage' : '.home')

  const see = (sel: string) => page.waitForSelector(sel)
  const gone = (sel: string) => page.waitForSelector(sel, { hidden: true })
  const count = (sel: string) => page.$$eval(sel, (all) => all.length)
  const says = (sel: string, text: string | RegExp) => soon(async () => {
    const now = await page.$eval(sel, (el) => el.textContent)
    typeof text === 'string' ? assert.equal(now.trim(), text) : assert.match(now, text)
  })
  /** Where something is on the screen, once it stands still. dx and dy go from its top left corner, or its middle without them. */
  const at = async (sel: string, dx?: number, dy?: number) => {
    await see('.world:not(.moving)')
    await see(sel)
    const r = await page.evaluate(async (sel) => {
      const now = () => { const { x, y, width, height } = document.querySelector(sel)?.getBoundingClientRect() ?? new DOMRect(); return { x, y, width, height } }
      for (let was = now(); ; ) {
        // Two pictures later. With less motion every change still takes 1 ms, so the first one shows where it was.
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        const is = now()
        if (is.width && JSON.stringify(is) === JSON.stringify(was)) return is
        was = is
      }
    }, sel)
    return { x: r.x + (dx ?? r.width / 2), y: r.y + (dy ?? r.height / 2) }
  }
  type Spot = { x: number; y: number }
  const drag = async (a: Spot, b: Spot, during?: () => Promise<unknown>) => {
    await page.mouse.move(a.x, a.y)
    await page.mouse.down()
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 })
    await page.mouse.move(b.x, b.y, { steps: 4 })
    await during?.()
    await page.mouse.up()
  }
  const click = async (sel: string, dx?: number, dy?: number) => {
    const p = await at(sel, dx, dy)
    await page.mouse.click(p.x, p.y)
  }
  const press = async (keys: string) => {
    const [key, ...held] = keys.split(' ').reverse() as KeyInput[]
    for (const k of held) await page.keyboard.down(k)
    await page.keyboard.press(key)
    for (const k of held) await page.keyboard.up(k)
  }
  const pick = async (key: string, tool: string) => (await press(key), await see(`.board.tool-${tool}`))
  const inside = (id: string): Promise<Frame> => soon(async () => {
    const f = await (await page.$(`[data-frame="${id}"][data-current]`))?.contentFrame()
    assert.ok(f && (await f.evaluate(() => document.readyState === 'complete' && !!document.body.children.length)), `${id} did not load`)
    return f
  })
  /** The middle of the view on the canvas, and how close it is. */
  const view = () => page.evaluate(() => {
    const [stage, world] = [document.querySelector('.stage')!.getBoundingClientRect(), document.querySelector('.world')!]
    const m = new DOMMatrix(getComputedStyle(world).transform)
    return { x: Math.round((stage.width / 2 - m.e) / m.a), y: Math.round((stage.height / 2 - m.f) / m.a), k: +m.a.toFixed(3) }
  })
  return { page, context, errors, see, gone, count, says, at, drag, click, press, pick, inside, view }
}

/** One canvas with these things on it, and a person looking at it. */
function use(name: string, canvas: string, ops: Op[], run: (me: Person, join: typeof visit) => Promise<unknown>, how: Parameters<typeof visit>[1] = {}) {
  it(name, { timeout: 45_000 * slow }, async () => {
    const here: Person[] = []
    const join: typeof visit = async (...a) => { const p = await visit(...a); here.push(p); return p }
    if (canvas) await post('create', { project: 'web', canvas })
    if (ops.length) await post('ops', { project: 'web', canvas, ops })
    try {
      await run(await join(canvas, how), join)
      assert.deepEqual(here.flatMap((p) => p.errors), [], 'the page had errors')
    } catch (e) {
      fs.mkdirSync(pictures, { recursive: true })
      for (const [n, p] of here.entries()) {
        const to = path.join(pictures, `${canvas || 'home'}-${n + 1}.png`)
        await p.page.screenshot({ path: to }).then(() => console.error(`${name}: ${to}`, ...p.errors), () => {})
      }
      throw e
    } finally {
      await Promise.all(here.map((p) => p.context.close()))
    }
  })
}

before(async () => {
  assert.ok(fs.existsSync(path.join(root, 'dist/index.html')), 'Run npm run build first')
  const executablePath = findChrome()
  assert.ok(executablePath, 'This needs Chrome, Chromium or Edge. Set SKITTER_CHROME to its path')
  main = await start()
  await post('create', { project: 'web', canvas: 'start' })
  browser = await puppeteer.launch({ executablePath, args: process.env.CI ? ['--no-sandbox'] : [] })
})
after(async () => {
  await browser?.close()
  if (!main) return
  await stop(main)
  fs.rmSync(main.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})

describe('a person', { concurrency: 4 }, () => {
  // ---------- drawing ----------

  use('draws a box, types in it, drags it, and takes it back', 'box', [], async ({ page, see, gone, says, at, drag, press, pick, count, click }) => {
    await see('.hello')
    await pick('r', 'shape')
    await drag({ x: 400, y: 300 }, { x: 620, y: 420 }, () => see('.marquee.shape'))
    await see('.item.is-shape [contenteditable]')
    await see('.board.tool-select')
    await page.keyboard.type('Hello')
    await press('Escape')
    await gone('[contenteditable]')
    await says('.item.is-shape', 'Hello')
    const was = await soon(() => { const i = saved('box').items[0]; assert.equal(i.text, 'Hello'); return i })
    assert.deepEqual([was.type, was.shape, was.w, was.h], ['shape', 'round', 220, 120])

    const from = await at('.item')
    await drag(from, { x: from.x + 150, y: from.y + 80 }, () => gone('.ui.bar'))
    await soon(() => assert.deepEqual(place(one('box', was.id)), [was.x + 150, was.y + 80, 220, 120]))
    await see('.ui.bar')
    assert.deepEqual(await at('.item'), { x: from.x + 150, y: from.y + 80 })

    await press('Control z')
    await soon(() => assert.deepEqual(place(one('box', was.id)), place(was)))
    await soon(async () => assert.deepEqual(await at('.item'), from))
    await press('Control Shift z')
    await soon(async () => assert.deepEqual(await at('.item'), { x: from.x + 150, y: from.y + 80 }))
    assert.equal(one('box', was.id).x, was.x + 150)
    // The buttons do the same: the drag, the words, and the box itself.
    for (const left of [1, 1, 0]) {
      const { rev } = JSON.parse(file('box', '.local.json'))
      await click('[aria-label="Undo"]')
      await soon(() => assert.ok(JSON.parse(file('box', '.local.json')).rev > rev))
      await soon(async () => assert.equal(await count('.item'), left))
    }
    await see('[aria-label="Undo"]:disabled')
    assert.deepEqual(saved('box').items, [])
  })

  use('draws an arrow between two boxes, and moves its end to a third', 'arrow', [box('one', 0, 0), box('two', 400, 0), box('three', 400, 260)], async ({ see, at, drag, click, pick, count }) => {
    await pick('a', 'arrow')
    await drag(await at('[data-id=one]'), await at('[data-id=two]'), () => see('[data-id=two].target'))
    const a = await soon(() => { const { arrows } = saved('arrow'); assert.equal(arrows.length, 1); return arrows[0] })
    assert.deepEqual([a.from, a.to], ['one', 'two'])
    await see(`g.arrow.on[data-id=${a.id}]`)
    await see('.board.tool-select')
    await drag(await at('[data-end=to]'), await at('[data-id=three]'))
    await soon(() => assert.deepEqual([saved('arrow').arrows[0].from, saved('arrow').arrows[0].to], ['one', 'three']))
    assert.equal(await count('g.arrow'), 1)
    // It holds on to what it is tied to.
    const line = () => at('g.arrow .hit')
    const was = await line()
    const p = await at('[data-id=three]')
    await drag(p, { x: p.x, y: p.y + 90 })
    await soon(async () => assert.ok((await line()).y > was.y + 30))
    await click('.stage', 300, 200)
    await see('.stage:not(:has(.item.on))')
  })

  use('pulls new boxes out of the dots of a box', 'dots', [box('one', 0, 0)], async ({ page, see, gone, at, drag, click, press, count }) => {
    await click('[data-id=one]')
    const dot = await at('.dot.at-right')
    await drag(dot, { x: dot.x + 250, y: dot.y + 250 }) // far enough that its toolbar does not cover the first
    await see('.item.is-shape [contenteditable]')
    await press('Escape')
    await gone('[contenteditable]')
    await soon(() => assert.equal(saved('dots').items.length, 2))
    await click('[data-id=one]')
    await see('[data-id=one].on')
    await click('.dot.at-bottom[data-of=one]')
    await see('.item.is-shape [contenteditable]')
    await page.keyboard.type('Below')
    await press('Escape')
    await soon(() => assert.ok(saved('dots').items.some((i) => i.text === 'Below' && i.y > 90)))
    assert.deepEqual(saved('dots').arrows.map((a) => a.from), ['one', 'one'])
    assert.equal(await count('g.arrow'), 2)
  })

  use('resizes from a corner and from a side', 'resize', [box('one', 0, 0)], async ({ see, at, drag, click }) => {
    await click('[data-id=one]')
    await see('.frame [data-handle=se]')
    const from = await at('[data-handle=se]')
    await drag(from, { x: from.x + 60, y: from.y + 40 })
    await soon(() => assert.deepEqual(place(one('resize', 'one')), [0, 0, 240, 130]))
    await see('.frame [data-handle=w]')
    const side = await at('[data-handle=w]')
    await drag(side, { x: side.x - 50, y: side.y + 30 })
    await soon(() => assert.deepEqual(place(one('resize', 'one')), [-50, 0, 290, 130]))
  })

  use('selects a few things with a box around them, moves and deletes them', 'marquee', [box('one', 0, 0), box('two', 0, 140), box('far', 500, 0)], async ({ page, see, gone, at, drag, press, count }) => {
    await drag(await at('[data-id=one]', -30, -30), await at('[data-id=two]', 220, 120), () => see('.marquee'))
    await gone('.marquee')
    await see('.frame.many')
    assert.deepEqual(await page.$$eval('.item.on', (all) => all.map((i) => (i as HTMLElement).dataset.id)), ['one', 'two'])
    const p = await at('[data-id=one]')
    await page.keyboard.down('Alt') // without lining up
    await drag(p, { x: p.x + 40, y: p.y + 33 })
    await page.keyboard.up('Alt')
    await soon(() => assert.deepEqual([place(one('marquee', 'one')), place(one('marquee', 'two')), place(one('marquee', 'far'))], [[40, 33, 180, 90], [40, 173, 180, 90], [500, 0, 180, 90]]))
    await press('Delete')
    await gone('[data-id=one]')
    await soon(() => assert.deepEqual(saved('marquee').items.map((i) => i.id), ['far']))
    await press('Control z')
    await soon(async () => assert.equal(await count('.item'), 3))
    assert.equal(saved('marquee').items.length, 3)
  })

  use('lines things up while dragging, and a section takes along what is in it', 'slide', [{ op: 'add', item: { id: 'part', type: 'section', title: 'Part', x: 0, y: 0, w: 400, h: 290 } }, box('in', 100, 100), box('out', 600, 100)], async ({ at, drag, see }) => {
    const p = await at('[data-id=out]')
    await drag(p, { x: p.x - 60, y: p.y + 4 }, () => see('.guide'))
    await soon(() => assert.deepEqual(place(one('slide', 'out')), [540, 100, 180, 90]))
    const tag = await at('[data-id=part] .tag')
    await drag(tag, { x: tag.x - 80, y: tag.y + 171 })
    await soon(() => assert.notEqual(one('slide', 'part').x, 0))
    const part = one('slide', 'part')
    assert.deepEqual(place(one('slide', 'in')), [part.x + 100, part.y + 100, 180, 90])
    assert.deepEqual(place(one('slide', 'out')), [540, 100, 180, 90])
  })

  use('draws with the pen, and rubs it out', 'pen', [box('one', 0, 0), box('two', 0, 300)], async ({ page, see, gone, at, drag, pick }) => {
    const [a, b] = [await at('[data-id=one]', 300, 20), await at('[data-id=one]', 420, 90)]
    await pick('p', 'pen')
    await drag(a, b, () => see('.live-ink'))
    const ink = await soon(() => saved('pen').items.find((i) => i.type === 'ink') ?? assert.fail('no drawing is saved'))
    assert.ok(Math.abs(ink.w - 120) < 3 && Math.abs(ink.h - 70) < 3 && ink.pts!.length >= 9, JSON.stringify(ink))
    await see('.item.is-ink path')
    await gone('.live-ink')
    await pick('e', 'eraser')
    // From the drawing over the first box. The second stays.
    await drag({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, await at('[data-id=one]'), () => see('[data-id=one].rubbed'))
    await soon(() => assert.deepEqual(saved('pen').items.map((i) => i.id), ['two']))
    await soon(async () => assert.deepEqual(await page.$$eval('.item', (all) => all.map((i) => (i as HTMLElement).dataset.id)), ['two']))
  })

  use('writes text on an empty place, and a note and a section', 'words', [], async ({ page, see, gone, drag, press, pick }) => {
    await page.mouse.click(500, 300, { count: 2 })
    await see('.item.is-text [contenteditable]')
    await page.keyboard.type('A heading')
    await press('Escape')
    await gone('[contenteditable]')
    await pick('n', 'note')
    await page.mouse.click(500, 500)
    await see('.item.is-note [contenteditable]')
    await press('Escape') // left empty, so it goes away again
    await gone('.item.is-note')
    await pick('s', 'section')
    await drag({ x: 700, y: 200 }, { x: 1000, y: 400 })
    await see('.item.is-section [contenteditable]')
    await page.keyboard.type('Part one')
    await press('Enter')
    await soon(() => assert.deepEqual(saved('words').items.map((i) => [i.type, i.text ?? i.title]), [['section', 'Part one'], ['text', 'A heading']]))
  })

  // ---------- moving around ----------

  use('pans and zooms without changing anything', 'view', [box('one', 0, 0)], async ({ page, see, at, view, drag, pick, press, says }) => {
    await see('.world:not(.moving)')
    const was = await view()
    assert.equal(was.k, 1)
    const doc = file('view')
    await pick('h', 'hand')
    const p = await at('[data-id=one]')
    // Let go while moving and the canvas glides on, so hold still first.
    const still = () => new Promise((r) => setTimeout(r, 120))
    await drag(p, { x: p.x + 120, y: p.y + 60 }, still)
    await soon(async () => { const v = await view(); assert.ok(v.x < was.x - 80 && v.y < was.y - 40 && v.k === 1, JSON.stringify(v)) })
    await pick('v', 'select')
    await page.keyboard.down('Space')
    await see('.stage.panning')
    await drag(p, { x: p.x - 120, y: p.y - 60 }, still)
    await page.keyboard.up('Space')
    await soon(async () => assert.deepEqual(await view(), was))
    await page.mouse.wheel({ deltaX: 40, deltaY: 30 })
    await soon(async () => { const v = await view(); assert.ok(v.x > was.x && v.y > was.y && v.k === 1, JSON.stringify(v)) })
    await page.keyboard.down('Control')
    await page.mouse.wheel({ deltaY: -120 })
    await page.keyboard.up('Control')
    await soon(async () => assert.ok((await view()).k > 1))
    await says('.zoom .pct', `${Math.round((await view()).k * 100)}%`)
    await press('Shift 1')
    await soon(async () => assert.equal((await view()).k, 1.25)) // everything, as close as it gets
    await see('[aria-label="Undo"]:not(:disabled)') // adding the box is still the last step
    assert.equal(file('view'), doc)
  })

  use('moves the canvas with one finger, and a thing only when it is selected', 'finger', [box('one', 0, 0)], async ({ page, see, view, at }) => {
    const swipe = async (x: number, y: number) => {
      const t = await page.touchscreen.touchStart(x, y)
      for (let i = 1; i <= 4; i++) await t.move(x + i * 20, y)
      // Held still first. A quick swipe glides on, and can take the box off the screen.
      await new Promise((r) => setTimeout(r, 150))
      await t.end()
    }
    /** On a slow computer a swipe goes on arriving after it was sent, and what is measured before that has moved. */
    const moved = async () => {
      await soon(async () => assert.notDeepEqual(await view(), was))
      for (let last = was, now = await view(); JSON.stringify(now) !== JSON.stringify(last); now = await view()) (last = now), await new Promise((r) => setTimeout(r, 400))
    }
    const before = file('finger')
    let was = await view()
    await swipe(500, 550)
    await moved()
    was = await view()
    let p = await at('[data-id=one]')
    await swipe(p.x, p.y)
    await moved()
    assert.equal(file('finger'), before)
    p = await at('[data-id=one]')
    await page.touchscreen.tap(p.x, p.y)
    await see('[data-id=one].on')
    was = await view()
    await swipe(p.x, p.y)
    await soon(() => assert.ok(one('finger', 'one').x > 20))
  }, { touch: true })
  use('moves and zooms with two fingers, and a finger that was drawing leaves nothing', 'touch', [box('one', 0, 0)], async ({ page, see, gone, view, pick }) => {
    await see('.world:not(.moving)')
    const was = await view()
    const doc = file('touch')
    await pick('p', 'pen')
    const a = await page.touchscreen.touchStart(500, 550)
    for (const x of [480, 460, 440]) await a.move(x, 560)
    await see('.live-ink')
    const b = await page.touchscreen.touchStart(700, 550)
    for (const x of [430, 420, 400, 380]) await a.move(x, 560)
    await soon(async () => assert.ok((await view()).k > was.k * 1.1))
    await a.end()
    await b.end()
    await gone('.live-ink')
    assert.equal(file('touch'), doc)
    // One finger draws again after that.
    const c = await page.touchscreen.touchStart(500, 550)
    for (const x of [480, 460, 440, 420]) await c.move(x, 570)
    await c.end()
    await soon(() => assert.equal(saved('touch').items.filter((i) => i.type === 'ink').length, 1))
  }, { touch: true })

  // ---------- copying ----------

  /** The events a browser sends for Ctrl C and Ctrl V. The computer's own clipboard is left alone. */
  const clipboard = (page: Page, type: 'copy' | 'cut' | 'paste', text?: string) => page.evaluate((type, text) => {
    const w = window as unknown as { held?: DataTransfer }
    if (type !== 'paste' || text !== undefined) w.held = new DataTransfer()
    if (text !== undefined) w.held!.setData('text/plain', text)
    ;(document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent(type, { clipboardData: w.held, bubbles: true, cancelable: true }))
  }, type, text)

  use('copies boxes with their arrow, here and to another canvas', 'copy', [box('one', 0, 0), box('two', 300, 0), { op: 'arrow', arrow: { from: 'one', to: 'two', label: 'to' } }], async ({ page, see, press, count }) => {
    await post('create', { project: 'web', canvas: 'copy-to' })
    await see('g.arrow')
    await press('Control a')
    await see('.frame.many')
    await clipboard(page, 'copy')
    await clipboard(page, 'paste')
    await soon(() => assert.equal(saved('copy').items.length, 4))
    const { items, arrows } = saved('copy')
    assert.deepEqual(items.slice(2).map((i) => [i.text, i.x, i.y]), [['one', 32, 32], ['two', 332, 32]])
    assert.deepEqual([arrows[1].from, arrows[1].to, arrows[1].label], [items[2].id, items[3].id, 'to'])
    await soon(async () => assert.deepEqual([await count('.item'), await count('.item.on')], [4, 2]))
    await press('Control d')
    await soon(() => assert.equal(saved('copy').items.length, 6))

    await page.evaluate(() => void (location.hash = 'web/copy-to'))
    await see('.hello')
    await clipboard(page, 'paste')
    await soon(() => assert.deepEqual([saved('copy-to').items.map((i) => i.text), saved('copy-to').arrows.length], [['one', 'two'], 1]))
    await clipboard(page, 'paste', 'Words from elsewhere')
    await soon(() => assert.ok(saved('copy-to').items.some((i) => i.type === 'note' && i.text === 'Words from elsewhere')))
  })

  // ---------- others change it too ----------

  use('sees what an agent does at once, also while typing', 'agent', [box('one', 0, 0), box('two', 0, 200)], async ({ page, see, says, at, press }) => {
    await see('[data-id=two]')
    await post('agent/edit', { canvas: 'web/agent', changes: [{ id: 'two', text: 'Changed' }] })
    await says('[data-id=two]', 'Changed')
    await see('[data-id=two].flash')
    const p = await at('[data-id=one]')
    await page.mouse.click(p.x, p.y, { count: 2 })
    await see('[data-id=one] [contenteditable]')
    await page.keyboard.type('Mine')
    await post('agent/write', { canvas: 'web/agent', items: [{ id: 'three', type: 'note', text: 'New', x: 300, y: 0 }] })
    await see('[data-id=three]')
    await page.keyboard.type(' and more')
    await press('Escape')
    await soon(() => assert.equal(one('agent', 'one').text, 'Mine and more'))
    await says('[data-id=one]', 'Mine and more')
    // Another program, such as git, changes the file.
    fs.writeFileSync(path.join(main.dir, 'web/agent/canvas.json'), file('agent').replace('Changed', 'From the file'))
    await says('[data-id=two]', 'From the file')
  })

  use('sees an agent draw before it is done', 'draft', [box('one', 0, 0)], async ({ page, see, gone, says, view, count }) => {
    const hear = (draft: Draft) => page.evaluate((d) => (window as unknown as { line: EventSource }).line.dispatchEvent(new MessageEvent('message', { data: d })), JSON.stringify({ draft }))
    const item = { id: 'far', type: 'shape', shape: 'round', title: '', text: 'Soon', x: 3000, y: 0, w: 180, h: 90 } as Item
    await see('.world:not(.moving)')
    await hear({ chat: 'c', items: [item], arrows: [], html: {} })
    await says('.sketches [data-id=far]', 'Soon')
    await soon(async () => assert.ok((await view()).x > 2000, 'the view did not follow'))
    await post('agent/write', { canvas: 'web/draft', items: [{ id: 'far', type: 'shape', text: 'Done', x: 3000, y: 0 }] }).catch(() => post('agent/diagram', { canvas: 'web/draft', text: 'far: Done' }))
    await says('.world > .item[data-id=far]', 'Done')
    await gone('.sketches [data-id=far]')
    assert.equal(await count('[data-id=far]'), 1)
  }, { first: () => { window.EventSource = class extends EventSource { constructor(url: string | URL) { super(url); Object.assign(window, { line: this }) } } } })

  use('shares the canvas with a second page', 'two', [box('one', 0, 0)], async (me, join) => {
    const other = await join('two')
    await other.see('[data-id=one]')
    const p = await me.at('[data-id=one]')
    await me.drag(p, { x: p.x + 90, y: p.y + 50 })
    await soon(async () => assert.deepEqual(await other.at('[data-id=one]'), { x: p.x + 90, y: p.y + 50 }))
    await other.click('[data-id=one]')
    await other.press('Delete')
    await me.gone('[data-id=one]')
    // Something that is gone is not selected any more.
    await me.gone('.ui.bar')
    assert.deepEqual(saved('two').items, [])
    await post('trash', { project: 'web', canvas: 'two' })
    await me.says('.toast', /renamed or moved to the trash/)
  })

  it('says when Skitter stopped, and goes on when it is back', { timeout: 45_000 * slow }, async () => {
    let server = await start()
    const dir = path.join(server.dir, 'web/gone')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'canvas.json'), JSON.stringify({ items: [{ ...box('one', 0, 0), id: 'one', type: 'shape', title: '', text: 'Before', x: 0, y: 0, w: 180, h: 90 }], arrows: [] }))
    const me = await visit('gone', { server })
    try {
      await me.says('[data-id=one]', 'Before')
      await stop(server)
      await me.says('.toast', /Lost the connection/)
      fs.writeFileSync(path.join(dir, 'canvas.json'), fs.readFileSync(path.join(dir, 'canvas.json'), 'utf8').replace('Before', 'After'))
      server = await start(server.dir, server.port)
      await soon(async () => assert.equal(await me.page.$eval('[data-id=one]', (e) => (e as HTMLElement).innerText.trim()), 'After'), 15_000)
      await me.gone('.toast')
      assert.deepEqual(me.errors, [])
    } finally {
      await me.context.close()
      await stop(server)
      fs.rmSync(server.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
  })

  // ---------- presenting ----------

  const slide = (n: number) => frame(`s${n}`, n * 1500, `<h1>Slide ${n}</h1>`)
  use('plans a talk, presents it, and comes back', 'talk', [slide(1), slide(2), slide(3)], async ({ page, see, gone, says, click, press, count, at, view }) => {
    await see('[data-id=s3]')
    await see('.world:not(.moving)')
    const was = await view()
    await press('Shift P')
    await see('.board.planning .plan')
    assert.equal(await count('.plan li.in'), 3)
    await press('Escape')
    await gone('.plan')
    await soon(async () => assert.deepEqual(await view(), was))
    // Leave one out, and take it back in.
    await page.click('.top.right ::-p-text(Present)')
    await see('.plan')
    await click('.plan [aria-label="Leave out s2"]')
    await soon(() => assert.equal(one('talk', 's2').skip, true))
    await soon(async () => assert.equal(await count('.plan li.in'), 2))
    await click('.plan .rest button')
    await see('.plan [aria-label="Put in s2"]')
    await click('.plan [aria-label="Put in s2"]')
    await soon(async () => assert.equal(await count('.plan li.in'), 3))
    assert.ok(!one('talk', 's2').skip)

    await press('Enter')
    await see('.board.presenting')
    await says('.deck .count', '1 / 3')
    await see('[data-id=s1].showing')
    await press('ArrowRight')
    await says('.deck .count', '2 / 3')
    await see('[data-id=s2].showing')
    // It fills the screen.
    await soon(async () => assert.ok(await page.$eval('[data-id=s2]', (el) => { const r = el.getBoundingClientRect(); return Math.abs(r.x + r.width / 2 - innerWidth / 2) < 2 && Math.abs(r.width - innerWidth) < 2 || Math.abs(r.height - innerHeight) < 2 })))
    await press('ArrowRight')
    await says('.deck .count', '3 / 3')
    await press('ArrowRight')
    await says('.curtain', /The end/)
    await press('ArrowLeft')
    await gone('.curtain')
    await press('ArrowLeft')
    await says('.deck .count', '2 / 3')
    await press('g')
    await see('.overview')
    await press('Escape')
    await gone('.overview')
    await see('.board.presenting')
    await press('Escape')
    await see('.board:not(.presenting)')
    await see('.ui.tools')
    await at('[data-id=s2]')
  }, { motion: true })

  // The third slide listens for clicks itself. Our own listeners in src/frame.js must not count as that, or no click turns a slide.
  use('goes on with a click on a plain slide, but not on something to use', 'clicks', [slide(1), frame('s2', 1500, '<h1>Two</h1><button onclick="this.textContent = \'Pressed\'">Press</button>'), frame('s3', 3000, '<h1>Three</h1><p>-</p><script>document.body.style.minHeight = "90vh"; document.body.addEventListener("click", () => (document.querySelector("p").textContent += "x"))</script>'), slide(4)], async ({ page, see, says, press, inside, at }) => {
    await see('[data-id=s4]')
    await press('Shift P')
    await see('.plan')
    await press('Enter')
    await says('.deck .count', '1 / 4')
    await inside('s1')
    const middle = async (id: string) => { await see(`[data-id=${id}].showing`); return at(`[data-id=${id}]`) }
    const tap = async (p: { x: number; y: number }) => page.mouse.click(p.x, p.y)
    await tap(await middle('s1'))
    await says('.deck .count', '2 / 4')
    // The keys do not stay behind in the slide that was clicked.
    await press('ArrowLeft')
    await says('.deck .count', '1 / 4')
    await tap(await middle('s1'))
    await says('.deck .count', '2 / 4')
    const two = await inside('s2')
    await middle('s2')
    await (await two.$('button'))!.click()
    await soon(async () => assert.equal(await two.$eval('button', (b) => b.textContent), 'Pressed'))
    await tap(await middle('s2'))
    // Had the button turned the slide as well, this would be the fourth.
    await says('.deck .count', '3 / 4')
    const three = await inside('s3')
    await tap(await middle('s3'))
    await soon(async () => assert.equal(await three.$eval('p', (p) => p.textContent), '-x'))
    await press('ArrowLeft')
    await says('.deck .count', '2 / 4')
  })

  // ---------- in frames ----------

  use('submits a form in a frame, with its button and with Enter', 'form', [frame('form', 0, `<form id="a"><input name="first"><button>Send</button></form><form id="b"><input name="second"></form><p></p>
<script>for (const f of document.forms) f.addEventListener('submit', (e) => { e.preventDefault(); const p = document.querySelector('p'); p.textContent += f.id + ':' + f.elements[0].value + ' '; keep({ sent: p.textContent.trim() }) })</script>`, [640, 400])], async ({ page, see, click, inside }) => {
    const f = await inside('form')
    await click('[data-id=form] .body')
    await see('[data-id=form].inside')
    const sent = (text: string) => soon(async () => assert.equal(await f.$eval('p', (p) => p.textContent!.trim()), text))
    await (await f.$('[name=first]'))!.click()
    await page.keyboard.type('Ada')
    await (await f.$('button'))!.click()
    await sent('a:Ada')
    await (await f.$('[name=first]'))!.click()
    await page.keyboard.press('Enter')
    await sent('a:Ada a:Ada')
    await (await f.$('[name=second]'))!.click()
    await page.keyboard.type('Bo')
    await page.keyboard.press('Enter')
    await sent('a:Ada a:Ada b:Bo')
    await soon(() => {
      const { set, kept } = JSON.parse(file('form', 'values.json')).form
      assert.deepEqual([set, kept], [{ first: 'Ada', second: 'Bo' }, { sent: 'a:Ada a:Ada b:Bo' }])
    })
  })

  use('changes the words in a frame', 'text', [frame('card', 0, '<h1>Old title</h1><p>Old words</p>', [640, 400])], async ({ page, see, gone, count, click, inside, press }) => {
    await inside('card')
    await click('[data-id=card] .tag')
    await see('.ui.bar button')
    await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.ui.bar button')].find((b) => b.innerText === 'Edit text')!.click())
    const type = async (el: string, text: string) => {
      await soon(async () => assert.equal(await count('[data-frame=card]'), 1)) // the new version has taken over
      const f = await inside('card')
      await f.waitForSelector('html.sk-editing')
      await (await f.$(el))!.click()
      await f.waitForSelector(`${el}[contenteditable]`)
      await f.$eval(el, (e) => getSelection()!.selectAllChildren(e))
      await page.keyboard.type(text)
    }
    await type('h1', 'New title')
    await press('Enter')
    await soon(() => assert.equal(file('text', 'card.html'), '<h1>New title</h1><p>Old words</p>'))
    await soon(async () => assert.equal(await (await inside('card')).$eval('h1', (e) => e.textContent), 'New title'))
    // A click elsewhere saves too.
    await type('p', 'New words')
    await page.mouse.click(300, 750)
    await gone('[data-id=card].inside')
    await soon(() => assert.equal(file('text', 'card.html'), '<h1>New title</h1><p>New words</p>'))
  })

  use('keeps what is typed in a frame while an earlier change to it is saved', 'typing', [frame('card', 0, '<h1>Old title</h1><p>Old words</p>', [640, 400])], async ({ page, see, gone, click, inside }) => {
    let f = await inside('card')
    await click('[data-id=card] .tag')
    await see('.ui.bar button')
    await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.ui.bar button')].find((b) => b.innerText === 'Edit text')!.click())
    await f.waitForSelector('html.sk-editing')
    for (const [el, text] of [['h1', 'New title'], ['p', 'Quite a few new words, typed at an ordinary speed']]) {
      await (await f.$(el))!.click()
      await f.waitForSelector(`${el}[contenteditable]`)
      await f.$eval(el, (e) => getSelection()!.selectAllChildren(e))
      await page.keyboard.type(text, { delay: 25 })
    }
    await soon(() => assert.match(file('typing', 'card.html'), /New title/))
    await page.mouse.click(300, 750)
    await gone('[data-id=card].inside')
    await soon(() => assert.equal(file('typing', 'card.html'), '<h1>New title</h1><p>Quite a few new words, typed at an ordinary speed</p>'))
    await soon(async () => assert.match((await (f = await inside('card')).$eval('p', (e) => e.textContent!)), /ordinary speed/))
    await see('.board.tool-select')
  })

  // ---------- frames that rest ----------

  const ticking = '<p id=n>0</p><p id=t></p><script>requestAnimationFrame(function f() { n.textContent = +n.textContent + 1; t.textContent = performance.now(); requestAnimationFrame(f) })</script>'

  use('draws a small frame less often, a tiny one not at all, and goes on where it stopped', 'pace', [frame('clock', 0, ticking, [600, 400])], async ({ page, inside }) => {
    const f = await inside('clock')
    const read = (id: string) => f.$eval(id, (e) => +e.textContent!)
    const now = () => f.evaluate(() => ['#n', '#t'].map((id) => +document.querySelector(id)!.textContent!))
    // By the frame's own clock, since a busy computer does not wait exactly a second.
    const drawn = async () => {
      const [n, t] = await now()
      await new Promise((r) => setTimeout(r, 1000))
      const [m, u] = await now()
      return m === n ? 0 : ((m - n) * 1000) / (u - t)
    }
    const wide = () => page.$eval('[data-id=clock]', (e) => e.getBoundingClientRect().width)
    const zoomTo = async (px: number) => { while ((await wide()) > px) await page.keyboard.press('-'), await new Promise((r) => setTimeout(r, 60)) }
    await page.mouse.move(5, 500)
    await zoomTo(150)
    await soon(async () => { const n = await drawn(); assert.ok(n > 2 && n < 8, `${n} times a second`) })
    await zoomTo(30)
    await soon(async () => assert.equal(await drawn(), 0))
    const stopped = await read('#t')
    await new Promise((r) => setTimeout(r, 1500))
    await page.keyboard.press('0')
    await soon(async () => assert.ok((await read('#t')) > stopped))
    assert.ok((await read('#t')) - stopped < 1400, 'its clock stood still too')
  })

  // The desktop app takes the picture. Here a stand-in does.
  const camera = () => {
    if (self !== top) return
    const w = window as any
    const now = Date.now
    Date.now = () => now() + (w.later ?? 0)
    w.skitterApp = { onNews: () => () => {}, news: async () => null, dark: () => {}, snap: async () => ((w.shots = (w.shots ?? 0) + 1), new ArrayBuffer(8)) }
    localStorage.setItem('skitter-view:web/away', JSON.stringify({ x: 300, y: 200, k: 0.4 }))
  }
  const rows: Op[] = [...Array(8)].map((_, i) => ({ op: 'add', item: { id: `f${i}`, type: 'html', title: `f${i}`, x: i < 1 ? 0 : 12_000, y: i * 500, w: 600, h: 400 }, html: ticking }))
  use('takes a frame nobody saw for a while out of memory, and back when you return or it changes', 'away', rows, async ({ page, see, gone, inside }) => {
    const page0 = '[data-id=f0] iframe'
    const far = async (x: number) => { await page.mouse.move(900, 600); await page.mouse.wheel({ deltaX: x }) }
    const leave = async () => {
      await far(5000)
      await new Promise((r) => setTimeout(r, 500))
      await page.evaluate(() => void ((window as any).later = ((window as any).later ?? 0) + 40_000))
      await see('[data-id=f0] .stand-in')
      await gone(page0)
    }
    await inside('f0')
    await page.waitForFunction(() => (window as any).shots > 0)
    await leave()
    await far(-5000)
    await inside('f0')
    await gone('[data-id=f0] .stand-in')
    await leave()
    await post('ops', { project: 'web', canvas: 'away', ops: [{ op: 'html', id: 'f0', html: '<p>New</p>' }] })
    await see(page0)
  }, { first: camera })

  // ---------- sent and opened again ----------

  const probe = '<p></p><script>const r = []; try { parent.document.title; r.push("parent") } catch {} try { localStorage.x = 1; r.push("storage") } catch {} fetch("/api/tree").then(() => r.push("network"), () => {}).then(() => document.querySelector("p").textContent = `reached: ${r}`)</script>'
  use('opens a sent file in the browser, walled in, and drops several at once into Skitter', 'gift', [
    { op: 'add', item: { type: 'note', id: 'early', text: 'early', x: 0, y: 600, w: 100, h: 100 } },
    { op: 'add', item: { type: 'section', id: 'part', title: 'Part', x: 0, y: 0, w: 900, h: 500 } }, frame('game', 50, probe, [300, 200]),
  ], async ({ page, see, inside, count }) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitter-sent-'))
    const [gift, bad, text] = ['gift.html', 'bad.html', 'letter.txt'].map((n) => path.join(dir, n))
    const sent = await fetch(`http://localhost:${main.port}/api/send?project=web&canvas=gift`).then((r) => r.text())
    fs.writeFileSync(gift, sent)
    fs.writeFileSync(bad, '<script type="application/json" id="skitter-pack">{"skitter":1,"sheets":[1]}</script>')
    fs.writeFileSync(text, 'some words')
    await page.goto(`file://${gift}`)
    await soon(async () => assert.equal(await (await inside('game')).$eval('p', (p) => p.textContent), 'reached: '))
    // A section comes with the first thing in it, not before everything else.
    await page.click('.sent-bar ::-p-text(Watch it being made)')
    await page.click('.rewind [aria-label=Pause]')
    await page.$eval('.rewind input', (i) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, '1'); i.dispatchEvent(new Event('input', { bubbles: true })) })
    await soon(async () => assert.equal(await count('.item:not(.later)'), 1))
    await see('[data-id=early]:not(.later)')

    await page.goto(`http://localhost:${main.port}/`)
    const input = (await page.waitForSelector('.home > input[type=file]')) as ElementHandle<HTMLInputElement>
    await input.uploadFile(gift, text, bad, gift)
    await see('.stage')
    const { tree } = await fetch(`http://localhost:${main.port}/api/tree`).then((r) => r.json()) as { tree: { project: string; canvases: { name: string; count: number }[] }[] }
    assert.deepEqual(tree.map((t) => t.project).filter((p) => /^web-/.test(p)), ['web-2', 'web-3'])
    assert.deepEqual(tree.flatMap((t) => t.canvases).filter((c) => /^(letter|bad)/.test(c.name)).map((c) => [c.name, c.count]), [['letter', 1]])
    fs.rmSync(dir, { recursive: true })
  })
  use('lets go of a value when its only arrow is deleted, right after opening', 'unplug', [frame('knob', 0, '<input type=range name=light value=70>', [300, 160]), frame('lamp', 500, '<p>none</p><script>live(({ light = 0 }) => { document.querySelector("p").textContent = "light " + light })</script>', [300, 160]), { op: 'arrow', arrow: { id: 'cord', from: 'knob', to: 'lamp' } }], async ({ page, see, inside }) => {
    const lamp = async (says: string) => soon(async () => assert.equal(await (await inside('lamp')).$eval('p', (p) => p.textContent), says))
    await lamp('light 70')
    await new Promise((r) => setTimeout(r, 600)) // saved
    await page.reload()
    await see('.stage')
    await lamp('light 70')
    await post('agent/edit', { canvas: 'web/unplug', changes: [{ id: 'knob > lamp', delete: true }] })
    await lamp('light 0')
  })
  use('says that a frame is too small, until it is tall enough', 'fit', [frame('list', 0, '<div style="height:400px">long</div>', [300, 200])], async () => {
    const read = async () => ((await fetch(`http://localhost:${main.port}/api/agent/read`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-skitter': '1' }, body: '{"canvas":"web/fit"}' }).then((r) => r.json())) as { text: string }).text
    await soon(async () => assert.match(await read(), /taller than the 300x200 frame/))
    await post('agent/edit', { canvas: 'web/fit', changes: [{ id: 'list', h: 460 }] })
    await soon(async () => assert.doesNotMatch(await read(), /taller than/))
  })
  use('closes what is new on a phone', 'news', [box('a', 0, 0)], async ({ page, see, gone }) => {
    await post('agent/write', { canvas: 'web/news', items: [{ id: 'b', text: 'New' }] })
    await page.goto('about:blank')
    await page.evaluateOnNewDocument(() => { if (self === top && location.protocol === 'http:') localStorage.setItem('skitter-seen:web/news', '1000') })
    await page.goto(`http://localhost:${main.port}/#web/news`)
    await see('.away')
    await page.click('.away [aria-label=Close]')
    await gone('.away')
  }, { width: 390, height: 780 })

  // ---------- getting there ----------

  use('gets home from an address that makes no sense', '', [], async ({ page, see }) => {
    await page.goto('about:blank')
    await page.goto(`http://localhost:${main.port}/#web/%E0%A4%A`)
    await see('.home')
    await page.evaluate(() => void (location.hash = 'web/start'))
    await see('.stage')
    await page.evaluate(() => void (location.hash = '%'))
    await see('.home')
  })
})

import fs from 'node:fs'
import type { Browser, Page } from 'puppeteer-core'
import { inApp, shootInApp } from './desktop.ts'
import { assertPublic } from './links.ts'
import { Oops } from './store.ts'

const PLACES = [
  process.env.SKITTER_CHROME, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge', '/snap/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
]

export const findChrome = () => PLACES.find((p) => p && fs.existsSync(p))

let browser: Promise<Browser> | null = null
let idle: NodeJS.Timeout

let line: Promise<unknown> = Promise.resolve()
/** One page at a time: Chrome stops drawing a page when another opens in front of it. */
const withPage = <T>(use: (page: Page) => Promise<T>): Promise<T> => {
  const job = line.then(() => openPage(use))
  line = job.catch(() => {})
  return job
}
async function openPage<T>(use: (page: Page) => Promise<T>) {
  const exe = findChrome()
  if (!exe) throw new Oops('Screenshots need Chrome, Chromium or Edge. Set SKITTER_CHROME to its path.')
  browser ??= import('puppeteer-core').then((p) => p.default.launch({ executablePath: exe, headless: true, args: ['--hide-scrollbars', '--mute-audio'] }))
  clearTimeout(idle)
  let page
  try {
    const b = await browser
    page = await b.newPage()
  } catch (e) {
    browser = null
    throw e
  }
  try {
    return await use(page)
  } finally {
    await page.close().catch(() => {})
    idle = setTimeout(() => {
      browser?.then((b) => b.close()).catch(() => {})
      browser = null
    }, 60_000)
    idle.unref()
  }
}
const settle = async (page: Page, url: string) => {
  await page.goto(url, { waitUntil: 'load', timeout: 15_000 })
  await page.waitForNetworkIdle({ idleTime: 200, timeout: 5000 }).catch(() => {})
}
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms))
// Entrances that have not ended, also ones that wait to begin. Endless ones do not count.
const MOVING = 'document.getAnimations().some((a) => a.playState !== "finished" && a.effect?.getComputedTiming().endTime !== Infinity)'
/** A picture once nothing moves any more: two in a row are the same. Something that never rests gets a second. */
async function calm(page: Page, take: () => Promise<string>) {
  const end = Date.now() + 1000
  for (let last = ''; ; ) {
    const now = await take()
    const busy = (await Promise.all(page.frames().map((f) => f.evaluate(MOVING).catch(() => false)))).some(Boolean)
    if ((now === last && !busy) || Date.now() > end) return now
    last = now
    await nap(120)
  }
}

/** A small JPEG of a page, plus any script errors, so the agent can check its own work. */
export async function shoot(url: string, w: number, h: number, max = 1000) {
  if (inApp) return shootInApp(url, w, h, max)
  return withPage(async (page) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(String((e as Error).message ?? e)))
    await page.setViewport({ width: Math.round(w), height: Math.min(4000, Math.round(h)), deviceScaleFactor: Math.min(1, max / Math.max(w, Math.min(h, 4000))) })
    await settle(page, url)
    const over = await page.evaluate('document.body.scrollHeight - innerHeight') as number
    const wide = await page.evaluate('document.documentElement.scrollWidth - innerWidth') as number
    return { data: await calm(page, () => page.screenshot({ type: 'jpeg', quality: 72, encoding: 'base64' })), errors, over, wide }
  })
}

/** A picture of an outside page: one screen, or with \`tall\` as far down as it goes, up to 4,000 pixels. */
export async function picture(url: string, w: number, h: number, tall: boolean) {
  await assertPublic(url)
  // A player or map is made to sit inside a page, and some refuse to draw on their own.
  if (!tall) url = `data:text/html,${encodeURIComponent(`<body style="margin:0"><iframe src="${url.replace(/"/g, '%22')}" style="border:0;width:100vw;height:100vh;display:block"></iframe>`)}`
  if (inApp) return (await shootInApp(url, w, h, 1000, { outside: true, tall })).data
  return withPage(async (page) => {
    // Everything the page asks for is checked too, so it cannot be used to look at this network.
    await page.setRequestInterception(true)
    page.on('request', (r) => {
      if (/^(data|blob):/.test(r.url())) return void r.continue().catch(() => {})
      assertPublic(r.url()).then(() => r.continue(), () => r.abort()).catch(() => {})
    })
    const scale = Math.min(1, 1000 / w)
    await page.setViewport({ width: Math.round(w), height: Math.round(h), deviceScaleFactor: scale })
    await settle(page, url)
    await nap(900)
    if (tall) {
      const full = await page.evaluate('document.documentElement.scrollHeight') as number
      await page.setViewport({ width: Math.round(w), height: Math.max(Math.round(h), Math.min(4000, full)), deviceScaleFactor: scale })
      await new Promise((r) => setTimeout(r, 700)) // pictures that wait to be scrolled to
    }
    return await page.screenshot({ type: 'jpeg', quality: 70, encoding: 'base64' })
  })
}
export const closeBrowser = async () => void (await browser?.then((b) => b.close()).catch(() => {}))

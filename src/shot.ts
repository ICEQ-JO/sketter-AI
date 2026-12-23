import fs from 'node:fs'
import type { Browser } from 'puppeteer-core'
import { inApp, shootInApp } from './desktop.ts'
import { Oops } from './store.ts'

const PLACES = [
  process.env.SKITTER_CHROME, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge', '/snap/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
]

let browser: Promise<Browser> | null = null
let idle: NodeJS.Timeout

/** A small JPEG of a page, plus any script errors, so the agent can check its own work. */
export async function shoot(url: string, w: number, h: number, max = 1000) {
  if (inApp) return shootInApp(url, w, h, max)
  const exe = PLACES.find((p) => p && fs.existsSync(p))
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
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String((e as Error).message ?? e)))
  try {
    await page.setViewport({ width: Math.round(w), height: Math.min(4000, Math.round(h)), deviceScaleFactor: Math.min(1, max / Math.max(w, Math.min(h, 4000))) })
    await page.goto(url, { waitUntil: 'load', timeout: 15_000 })
    await page.waitForNetworkIdle({ idleTime: 400, timeout: 5000 }).catch(() => {})
    await new Promise((r) => setTimeout(r, 900)) // let entrance animations finish
    return { data: await page.screenshot({ type: 'jpeg', quality: 72, encoding: 'base64' }), errors }
  } finally {
    await page.close().catch(() => {})
    idle = setTimeout(() => {
      browser?.then((b) => b.close()).catch(() => {})
      browser = null
    }, 60_000)
    idle.unref()
  }
}
export const closeBrowser = async () => void (await browser?.then((b) => b.close()).catch(() => {}))

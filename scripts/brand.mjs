// Draws the README banner and the share image from docs/brand/make.html. node scripts/brand.mjs [path to Chrome]
import puppeteer from 'puppeteer-core'
const root = new URL('../', import.meta.url)
const b = await puppeteer.launch({ executablePath: process.argv[2] ?? '/usr/bin/google-chrome', args: ['--allow-file-access-from-files'] })
const p = await b.newPage()
for (const [file, w, h, dark] of [['docs/brand/banner-light.png', 1600, 560, 0], ['docs/brand/banner-dark.png', 1600, 560, 1], ['docs/brand/social.png', 1280, 640, 0], ['site/public/social.png', 1280, 640, 0]]) {
  await p.setViewport({ width: w, height: h })
  await p.goto(new URL(`docs/brand/make.html?w=${w}&h=${h}&dark=${dark}`, root).href)
  await p.evaluate(() => document.fonts.load('40px J').then(() => document.fonts.ready))
  await p.screenshot({ path: new URL(file, root).pathname })
}
await b.close()

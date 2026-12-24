// Draws the logo files, the app icon, the README banner, the share image and the pictures for X. node scripts/brand.mjs [path to Chrome]
import fs from 'node:fs'
import puppeteer from 'puppeteer-core'
import { sun, svg } from './logo.mjs'
const root = new URL('../', import.meta.url)
const put = (f, text) => fs.writeFileSync(new URL(f, root), text)
put('docs/brand/logo.svg', svg())
put('docs/brand/logo-small.svg', svg({ n: 16 }))
put('docs/brand/logo-ink.svg', svg({ color: '#191c1e' }))
put('docs/brand/logo-white.svg', svg({ color: '#ffffff' }))
put('site/public/icon.svg', svg({ n: 16 }))
put('web/mark.ts', `// Made by scripts/brand.mjs. Change scripts/logo.mjs instead.\nexport const SUN = '${sun()}'\n`)
const page = fs.readFileSync(new URL('site/index.html', root), 'utf8')
put('site/index.html', page.replace(/(<path id="sun"[^>]* d=")[^"]*/, `$1${sun()}`))
fs.mkdirSync(new URL('docs/brand/x', root), { recursive: true })
const b = await puppeteer.launch({ executablePath: process.argv[2] ?? '/usr/bin/google-chrome', args: ['--allow-file-access-from-files'] })
const p = await b.newPage()
for (const [file, w, h, dark, x = 0] of [['docs/brand/banner-light.png', 1600, 560, 0], ['docs/brand/banner-dark.png', 1600, 560, 1], ['docs/brand/social.png', 1280, 640, 0], ['site/public/social.png', 1280, 640, 0], ['docs/brand/x/header-light.png', 1500, 500, 0, 1], ['docs/brand/x/header-dark.png', 1500, 500, 1, 1]]) {
  await p.setViewport({ width: w, height: h })
  await p.goto(new URL(`docs/brand/make.html?w=${w}&h=${h}&dark=${dark}&x=${x}`, root).href)
  await p.evaluate(() => document.fonts.load('40px J').then(() => document.fonts.ready))
  await p.screenshot({ path: new URL(file, root).pathname })
}
// The app icon keeps a clear edge, and X cuts its picture into a circle.
for (const [file, size, o] of [['desktop/build/icon.png', 1024, { bg: '#121314', pad: 9, round: 11 }], ['docs/brand/x/profile-dark.png', 800, { bg: '#121314', pad: 9 }], ['docs/brand/x/profile-light.png', 800, { bg: '#f7f8f8', pad: 9 }]]) {
  await p.setViewport({ width: size, height: size })
  await p.setContent(`<style>body{margin:0}svg{display:block}</style>${svg(o)}`)
  await p.screenshot({ path: new URL(file, root).pathname, omitBackground: true })
}
await b.close()

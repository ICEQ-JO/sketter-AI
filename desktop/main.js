// The desktop app: a window on Skitter's own server, which runs beside it.
import { execFile } from 'node:child_process'
import { lookup } from 'node:dns/promises'
import fs from 'node:fs'
import { BlockList } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, session, shell, utilityProcess } from 'electron'
import updater from 'electron-updater'

const PORT = Number(process.env.SKITTER_PORT ?? 4747)
const BASE = `http://localhost:${PORT}`
const HIDDEN = '--background'
const IDLE = 30 * 60_000
const REPO = 'https://github.com/ICEQ-JO/skitter'
const mac = process.platform === 'darwin'

if (process.env.SKITTER_DATA) app.setPath('userData', process.env.SKITTER_DATA)
const home = app.getPath('userData')
const memo = path.join(home, 'settings.json')
let settings = {}
try { settings = JSON.parse(fs.readFileSync(memo, 'utf8')) } catch {}
const save = (more) => {
  settings = { ...settings, ...more }
  fs.mkdirSync(home, { recursive: true })
  fs.writeFileSync(memo, JSON.stringify(settings, null, 2))
}
const folder = () => process.env.SKITTER_DIR ?? settings.folder ?? path.join(os.homedir(), 'Skitter')

/** What an agent runs to reach this app. An AppImage lives at a new address each run, so the script is kept outside it. */
const exe = process.env.APPIMAGE ?? process.execPath
const script = path.join(home, 'mcp.mjs')
// Where Linux blocks the sandbox, an AppImage puts --no-sandbox first, which Node refuses. Already having it last stops that.
const mcp = { command: exe, args: process.env.APPIMAGE ? [script, '--no-sandbox'] : [script], env: { ELECTRON_RUN_AS_NODE: '1' } }

let win
let server
let quitting = false
let seen = Date.now()

const healthy = () => fetch(`http://127.0.0.1:${PORT}/api/health`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json()).then((j) => !!j.skitter, () => false)

/** Apps opened from an icon get a bare PATH. The user's shell knows where `claude` is. */
const shellPath = () => new Promise((done) => {
  if (process.platform === 'win32') return done([process.env.PATH, path.join(os.homedir(), '.local', 'bin')].join(';'))
  const extra = [`${os.homedir()}/.local/bin`, '/opt/homebrew/bin', '/usr/local/bin']
  execFile(process.env.SHELL || '/bin/sh', ['-ilc', 'env'], { timeout: 4000, maxBuffer: 1e7 }, (_, out) => {
    const found = String(out ?? '').match(/^PATH=(.+)$/m)?.[1]
    done([...new Set([...(found ?? process.env.PATH ?? '').split(':'), ...extra])].filter((p) => p && !(process.env.APPDIR && p.startsWith(process.env.APPDIR))).join(':'))
  })
})

async function serve() {
  if (await healthy()) return true // already running, from a terminal perhaps
  const env = { ...process.env, PATH: await shellPath(), SKITTER_PORT: String(PORT), SKITTER_DIR: folder(), SKITTER_MCP: JSON.stringify(mcp) }
  // The AppImage's own libraries are not for the programs Skitter starts.
  if (process.env.APPDIR) for (const k of ['LD_LIBRARY_PATH', 'GSETTINGS_SCHEMA_DIR']) delete env[k]
  let said = ''
  let gone = false
  server = utilityProcess.fork(path.join(import.meta.dirname, 'lib', 'server.js'), [], { env, stdio: 'pipe', serviceName: 'Skitter server' })
  server.stdout?.on('data', (d) => process.stdout.write(d))
  server.stderr?.on('data', (d) => (said = (said + d).slice(-1500), process.stderr.write(d)))
  server.on('message', async (m) => {
    if (m.type === 'active') seen = Date.now()
    if (m.type === 'shoot') {
      const reply = await shoot(m).catch((e) => ({ error: String(e.message ?? e) }))
      server?.postMessage({ type: 'shot', id: m.id, ...reply })
    }
  })
  server.on('exit', () => {
    gone = true
    server = undefined
    if (quitting) return
    if (!win) return app.quit() // nobody is looking, and an agent can open it again
    dialog.showMessageBox({ type: 'error', message: 'Skitter stopped working', detail: `Your work is saved in ${folder()}.\n\n${said.trim()}`, buttons: ['Restart', 'Quit'] }).then((r) => (r.response === 0 && app.relaunch(), app.quit()))
  })
  for (let i = 0; i < 150 && !gone; i++) {
    if (await healthy()) return true
    await new Promise((r) => setTimeout(r, 60))
  }
  dialog.showErrorBox('Skitter could not start', said.trim() || `Nothing answered on port ${PORT}.`)
  return false
}

const inside = new BlockList()
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) inside.addSubnet(ip, bits, 'ipv4')
for (const [ip, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96]]) inside.addSubnet(ip, bits, 'ipv6')
/** Whether an address is out on the web, not on this computer or network. */
async function isPublic(url) {
  const u = new URL(url)
  if (/^(data|blob):$/.test(u.protocol)) return true
  if (!/^(https?|wss?):$/.test(u.protocol)) return false
  const found = await lookup(u.hostname.replace(/^\[|\]$/g, ''), { all: true })
  return !found.some((a) => inside.check(a.address, a.family === 6 ? 'ipv6' : 'ipv4'))
}

/** Waits until pictures are in and nothing moves any more: two views in a row are the same. At most as long as before. */
async function calm(contents) {
  const end = Date.now() + 1300
  const busy = '[...document.images].some((i) => !i.complete) || document.fonts.status !== "loaded" || document.getAnimations().some((a) => a.playState !== "finished" && a.effect?.getComputedTiming().endTime !== Infinity)'
  let last = null
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, 150))
    const now = (await contents.capturePage()).toBitmap()
    const moving = await Promise.all(contents.mainFrame.framesInSubtree.map((f) => f.executeJavaScript(busy).catch(() => false)))
    if (last?.equals(now) && !moving.some(Boolean)) return
    last = now
  }
}

/** Pictures for agents and for sleeping pages, made by the app itself, so nobody needs Chrome. */
async function shoot({ url, w, h, max, outside: web, tall }) {
  if (web ? !(await isPublic(url)) : !url.startsWith(`${BASE}/`)) throw new Error('not a page to take a picture of')
  const k = Math.min(1, max / Math.max(w, Math.min(h, 4000)))
  const page = new BrowserWindow({ show: false, frame: false, useContentSize: true, width: Math.round(w), height: Math.min(4000, Math.round(h)), enableLargerThanScreen: true, webPreferences: { offscreen: true, sandbox: true, partition: web ? 'web-shots' : 'shots' } })
  const errors = []
  try {
    page.webContents.setAudioMuted(true)
    page.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    if (web) {
      // Electron says yes to camera, microphone and location unless told otherwise.
      const { session } = page.webContents
      session.setPermissionRequestHandler((_, what, answer) => answer(false))
      session.setPermissionCheckHandler(() => false)
      session.removeAllListeners('will-download').on('will-download', (e) => e.preventDefault())
    }
    // Everything an outside page asks for is checked too.
    if (web) page.webContents.session.webRequest.onBeforeRequest((r, done) => isPublic(r.url).then((ok) => done({ cancel: !ok }), () => done({ cancel: true })))
    page.webContents.on('console-message', (e) => e.level === 'error' && /^Uncaught/.test(e.message) && errors.push(e.message.replace(/^Uncaught (\w*Error: )?/, '$1')))
    await Promise.race([page.loadURL(url), new Promise((_, no) => setTimeout(() => no(new Error('the page took too long')), 15_000))])
    if (web) await new Promise((r) => setTimeout(r, 1300)) // let pictures and entrance animations finish
    else await calm(page.webContents)
    if (tall) {
      const full = await page.webContents.executeJavaScript('document.documentElement.scrollHeight')
      page.setContentSize(Math.round(w), Math.max(Math.round(h), Math.min(4000, full)))
      await new Promise((r) => setTimeout(r, 700))
    }
    const img = await page.webContents.capturePage()
    return { data: img.resize({ width: Math.max(1, Math.round(w * k)) }).toJPEG(72).toString('base64'), errors }
  } finally {
    page.destroy()
  }
}

/** Websites on the canvas are pages of their own, like tabs in a browser. They keep their own logins and can reach neither Skitter nor this network. */
const WEB = 'persist:web'
const known = new Map()
function reachable(url) {
  const { protocol, hostname } = new URL(url)
  const key = `${protocol}//${hostname}`
  const was = known.get(key)
  if (was && Date.now() - was.at < 30_000) return was.ok
  const ok = isPublic(url).catch(() => false)
  if (known.size > 2000) known.clear()
  known.set(key, { ok, at: Date.now() })
  return ok
}
function websites() {
  const web = session.fromPartition(WEB)
  // Sites turn away browsers they do not know, so this one gives only the name of its engine.
  web.setUserAgent(web.getUserAgent().replace(/ (?!Mozilla|AppleWebKit|Chrome|Safari)[\w.-]+\/[\d.]+(?= |$)/g, ''))
  web.webRequest.onBeforeRequest((r, done) => /^(data|blob):/.test(r.url) ? done({}) : reachable(r.url).then((ok) => done({ cancel: !ok }), () => done({ cancel: true })))
  const fine = (what) => what === 'fullscreen' || what === 'clipboard-sanitized-write'
  web.setPermissionRequestHandler((_, what, done) => done(fine(what)))
  web.setPermissionCheckHandler((_, what) => fine(what))
  app.on('web-contents-created', (_, page) => {
    if (page.session !== web) return
    let used = 0
    page.on('input-event', (_, i) => { if (/^(mouseDown|mouseUp|rawKeyDown|keyDown)$/.test(i.type)) used = Date.now() })
    page.on('before-input-event', (_, i) => { if (i.type === 'keyDown' && i.key === 'Escape') letGo() })
    // Sign-in windows open here, so the site hears back. Other new tabs go to the browser, and only after a click.
    page.setWindowOpenHandler(({ url, disposition }) => {
      if (Date.now() - used > 2000 || !/^(https?:|about:blank)/.test(url)) return { action: 'deny' }
      if (disposition === 'new-window') return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } } }
      outside(url)
      return { action: 'deny' }
    })
  })
}
/** Escape pressed inside a page never reaches the canvas by itself. */
const letGo = () => win?.webContents.executeJavaScript("dispatchEvent(new Event('skitter:leave'))").catch(() => {})

const outside = (url) => /^(https?|mailto):/.test(url) && shell.openExternal(url)

/** No title bar: Skitter runs to the top, with the system's own buttons over it in matching colours. */
const buttons = (dark = settings.dark ?? nativeTheme.shouldUseDarkColors) => ({ color: '#00000000', symbolColor: dark ? '#f2f4f5' : '#1a2024', height: process.platform === 'win32' ? 44 : 68 })

function show() {
  if (win) return win.isMinimized() && win.restore(), win.show(), win.focus()
  const { width = 1360, height = 860, x, y, full } = settings.window ?? {}
  win = new BrowserWindow({ width, height, x, y, minWidth: 420, minHeight: 480, title: 'Skitter', titleBarStyle: 'hidden', titleBarOverlay: mac || buttons(), ...(mac && { trafficLightPosition: { x: 18, y: 15 } }), icon: path.join(import.meta.dirname, 'icon.png'), autoHideMenuBar: true, backgroundColor: settings.dark ?? nativeTheme.shouldUseDarkColors ? '#121314' : '#f7f8f8', webPreferences: { sandbox: true, webviewTag: true, spellcheck: false, preload: path.join(import.meta.dirname, 'preload.cjs'), additionalArguments: [`--skitter=${BASE}`] } })
  if (full) win.maximize()
  win.webContents.on('will-attach-webview', (e, prefs, params) => {
    if (params.partition !== WEB || !/^https?:/.test(params.src)) return e.preventDefault()
    delete prefs.preload
    delete prefs.additionalArguments
    Object.assign(prefs, { nodeIntegration: false, nodeIntegrationInSubFrames: false, contextIsolation: true, sandbox: true, webSecurity: true, webviewTag: false })
  })
  win.webContents.on('before-input-event', (_, i) => { if (i.type === 'keyDown' && i.key === 'Escape' && win.webContents.focusedFrame?.parent) letGo() })
  win.webContents.setWindowOpenHandler(({ url }) => (outside(url), { action: 'deny' }))
  win.webContents.on('will-navigate', (e) => { if (!e.url.startsWith(`${BASE}/`)) e.preventDefault(), outside(e.url) })
  win.on('close', () => save({ window: { ...win.getNormalBounds(), full: win.isMaximized() } }))
  win.on('closed', () => ((win = undefined), mac || app.quit()))
  win.loadURL(`${BASE}/`)
}

async function pick() {
  const r = await dialog.showOpenDialog({ title: 'Where should your canvases be kept?', defaultPath: folder(), properties: ['openDirectory', 'createDirectory'] })
  if (r.canceled) return
  save({ folder: r.filePaths[0] })
  app.relaunch()
  app.quit()
}

const { autoUpdater } = updater
let asked = false // someone pressed Check for Updates, so answer even when there is nothing
let news = null
const tell = (n) => ((news = n), win?.webContents.send('news', n))
const say = (message, detail) => asked && ((asked = false), dialog.showMessageBox({ message, detail }))
function updates() {
  const ours = (e) => e.senderFrame?.origin === BASE && e.senderFrame === win?.webContents.mainFrame
  ipcMain.handle('news', (e) => (ours(e) ? news : null))
  // A picture of a part of our own window, for a frame that is about to leave memory.
  ipcMain.handle('snap', async (e, r) => ours(e) && [r?.x, r?.y, r?.w, r?.h].every(Number.isFinite) ? (await win.webContents.capturePage({ x: Math.round(r.x), y: Math.round(r.y), width: Math.max(1, Math.round(r.w)), height: Math.max(1, Math.round(r.h)) })).toJPEG(82) : null)
  ipcMain.on('menu', (e, x, y) => ours(e) && Menu.getApplicationMenu().popup({ window: win, x: Math.round(+x), y: Math.round(+y) }))
  ipcMain.on('dark', (e, dark) => {
    if (!ours(e) || typeof dark !== 'boolean') return
    if (settings.dark !== dark) save({ dark })
    if (!mac) win.setTitleBarOverlay(buttons(dark))
  })
  ipcMain.on('update', (e) => {
    if (!ours(e) || !news) return
    if (news.by === 'download') return outside(`${REPO}/releases/latest`)
    quitting = true
    autoUpdater.quitAndInstall(true, true)
  })
  if (!app.isPackaged || process.env.SKITTER_NO_UPDATE) return
  // Macs only let signed apps replace themselves, so there the button opens the download.
  autoUpdater.autoDownload = !mac
  autoUpdater.on('error', (e) => say('Could not check for updates', String(e.message).split('\n')[0]))
  autoUpdater.on('update-not-available', () => say('You have the newest Skitter', `Version ${app.getVersion()}`))
  autoUpdater.on('update-available', (i) => {
    if (mac) tell({ version: i.version, by: 'download' })
    say(`Skitter ${i.version} is out`, mac ? 'Press the update button to download it.' : 'It is downloading. An update button shows when it is ready.')
  })
  autoUpdater.on('update-downloaded', (i) => tell({ version: i.version, by: 'restart' }))
  const look = () => autoUpdater.checkForUpdates().catch(() => {})
  look()
  setInterval(look, 3600_000).unref()
}

function menu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [
      { label: 'Show My Canvases', click: () => (fs.mkdirSync(folder(), { recursive: true }), shell.openPath(folder())) },
      { label: 'Keep Canvases Somewhere Else…', click: pick },
      { type: 'separator' },
      { label: 'Check for Updates…', enabled: app.isPackaged, click: () => ((asked = true), autoUpdater.checkForUpdates().catch(() => {})) },
      { type: 'separator' },
      { role: mac ? 'close' : 'quit' },
    ] },
    { role: 'editMenu' },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
    { role: 'help', submenu: [{ label: 'Skitter on GitHub', click: () => outside(REPO) }, { label: 'Report a Problem', click: () => outside(`${REPO}/issues/new`) }] },
  ]))
}

/** An AppImage is one file with no installer, so it adds its own icon to the app menu. */
function addIcon() {
  if (!process.env.APPIMAGE) return
  const data = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share')
  const icon = path.join(data, 'icons', 'hicolor', '512x512', 'apps', 'skitter.png')
  const entry = path.join(data, 'applications', 'skitter.desktop')
  const text = `[Desktop Entry]\nType=Application\nName=Skitter\nComment=One canvas for you and your agent\nExec="${exe}" %U\nIcon=${icon}\nTerminal=false\nCategories=Graphics;\nStartupWMClass=skitter\n`
  try {
    if (fs.existsSync(entry) && fs.readFileSync(entry, 'utf8') === text) return
    for (const f of [icon, entry]) fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(icon, fs.readFileSync(path.join(import.meta.dirname, 'icon.png')))
    fs.writeFileSync(entry, text)
  } catch (e) {
    console.error(e)
  }
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', async (_, argv) => {
    await app.whenReady()
    if (!server && !(await serve())) return // the one in the terminal was closed
    if (!argv.includes(HIDDEN)) show()
  })
  app.on('activate', () => show())
  app.on('window-all-closed', () => {}) // pictures for agents open and close windows too
  app.on('before-quit', () => (quitting = true, server?.kill()))
  app.whenReady().then(async () => {
    fs.mkdirSync(home, { recursive: true })
    fs.writeFileSync(script, fs.readFileSync(path.join(import.meta.dirname, 'lib', 'mcp.js')))
    menu()
    websites()
    updates()
    if (!(await serve())) return app.quit()
    if (process.argv.includes(HIDDEN)) {
      // Started by an agent. It leaves by itself when nobody has used it for a while.
      if (mac) app.dock?.hide()
      setInterval(() => !win && Date.now() - seen > IDLE && app.quit(), 60_000).unref()
    } else show()
    addIcon()
  })
}

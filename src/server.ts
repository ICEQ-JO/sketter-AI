import { address, linked, linkMap, linkMention, peek, picks } from './backlinks.ts'
import { brains, join, joined, models } from './brains.ts'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import * as agent from './agent.ts'
import * as chat from './chat.ts'
import * as versions from './versions.ts'
import { active, LINK } from './desktop.ts'
import { PRESETS } from './design.ts'
import { keep, MIME, pictureType } from './files.ts'
import { arriving } from './live.ts'
import { baseOf } from './names.ts'
import { FRAME_CSP, page } from './page.ts'
import { facts, pack, unpack, wrap } from './send.ts'
import { closeBrowser } from './shot.ts'
import { agentOf, Oops, Store } from './store.ts'
import { SHAPES, type Item, type Op } from './types.ts'

const ROOT = path.join(import.meta.dirname, '..')
// Run from a copy of the code, work stays in it. Installed with npm, it goes to the home folder.
const INSTALLED = import.meta.filename.endsWith('.js')
const DIST = path.join(ROOT, 'dist')
const PORT = Number(process.env.SKITTER_PORT ?? 4747)
const BASE = `http://localhost:${PORT}`
const store = new Store(process.env.SKITTER_DIR ?? (INSTALLED ? path.join(os.homedir(), 'Skitter') : path.join(ROOT, 'projects')))
const FRAME_JS = fs.readFileSync(path.join(import.meta.dirname, 'frame.js'), 'utf8')
const FRAME_CSS = fs.readFileSync(path.join(import.meta.dirname, 'frame.css'), 'utf8')
const VIEWER = path.join(DIST, 'sent.html')
// Only this app may put a frame inside a page.
const FRAME_HEAD = { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': `sandbox allow-scripts; ${FRAME_CSP}; frame-ancestors 'self'`, 'x-frame-options': 'SAMEORIGIN', 'cache-control': 'no-store' }
/** What to type to connect an agent to this copy of Skitter. */
const MCP = LINK ? [LINK.command, ...LINK.args] : ['node', path.join(import.meta.dirname, INSTALLED ? 'mcp.js' : 'mcp.ts')]
const MINE = { command: MCP[0], args: MCP.slice(1), env: LINK?.env ?? {} }
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

/** Only pages from this app may call it. The custom header stops plain cross-site forms. */
function allowed(req: http.IncomingMessage) {
  const host = req.headers.host ?? ''
  if (!LOCAL.test(host)) return false
  if (req.method === 'GET') return true
  const { origin } = req.headers
  return req.headers['x-skitter'] === '1' && (!origin || origin === `http://${host}` || (LOCAL.test(origin.replace(/^http:\/\//, '')) && process.env.SKITTER_DEV === '1'))
}

async function body(req: http.IncomingMessage, limit: number) {
  const parts: Buffer[] = []
  let size = 0
  for await (const p of req) {
    size += p.length
    if (size > limit) throw new Oops(`Too large. The limit is ${Math.round(limit / 1e6)} MB.`)
    parts.push(p)
  }
  return Buffer.concat(parts)
}

const server = http.createServer(async (req, res) => {
  const json = (data: unknown, code = 200) => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end(JSON.stringify(data))
  }
  if (!allowed(req)) return json({ error: 'forbidden' }, 403)
  active()
  try {
    const url = new URL(req.url!, BASE)
    const [root, a, b, c] = url.pathname.split('/').slice(1).map(decodeURIComponent)
    const q = url.searchParams

    // Another site cannot read a reply, but could still load a picture or video from here, or hold a stream open.
    // Browsers say where a request comes from. Agents and the app's own pages pass.
    if (req.method === 'GET' && (root === 'api' || root === 'files' || root === 'pics') && /^(cross|same)-site$/.test(String(req.headers['sec-fetch-site']))) return json({ error: 'forbidden' }, 403)

    if (root === 'frame') {
      const board = store.get(a, b)
      const html = board.snap.html[c]
      if (html === undefined) return json({ error: 'not found' }, 404)
      res.writeHead(200, FRAME_HEAD)
      return res.end(page(html, { design: store.design(a, b), css: FRAME_CSS, js: FRAME_JS, began: { ...board.lives[c], got: arriving(board.snap.doc, board.lives, c) } }))
    }
    if (root === 'draft') {
      if (!store.names().some((t) => t.project === a)) return json({ error: 'not found' }, 404)
      // A frame that is still being written. The same walls, and its script tags do not run yet.
      res.writeHead(200, FRAME_HEAD)
      return res.end(page(`<script>addEventListener('message', (e) => { if (e.source === parent && typeof e.data?.draft === 'string') document.body.innerHTML = e.data.draft }); parent.postMessage({ sk: 'draft' }, '*')</script>`, { design: store.design(a, b), css: FRAME_CSS, js: FRAME_JS }))
    }
    if (root === 'files') return file(path.join(store.assets(a), path.basename(b)), req, res, true)
    if (root === 'pics') return file(chat.picture(store.get(a, b), c), req, res, true)
    if (root !== 'api') {
      const f = path.join(DIST, path.normalize(url.pathname))
      const ok = f.startsWith(DIST + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()
      return file(ok ? f : path.join(DIST, 'index.html'), req, res)
    }

    if (req.method === 'GET') {
      if (a === 'health') return json({ skitter: 2, pid: process.pid })
      if (a === 'tree') return json({ tree: store.tree(), chat: chat.available(), brains: brains(), presets: PRESETS, mcp: MCP, mcpEnv: LINK?.env ?? {}, dir: store.dir })
      if (a === 'search') {
        await store.index()
        return json({ found: store.search(q.get('q') ?? '', q.has('canvas') ? { project: q.get('project')!, canvas: q.get('canvas')! } : undefined) })
      }
      if (a === 'models') return json(await models(q.get('brain')).then((list) => ({ models: list }), (e) => ({ models: [], error: e.message })))
      if (a === 'joined') return json({ joined: joined(MINE) })
      if (a === 'links') return json({ back: store.backlinks(q.get('project')!, q.get('canvas')!), out: store.leads(q.get('project')!, q.get('canvas')!) })
      const from = { project: q.get('project') ?? '', canvas: q.get('canvas') ?? '' }
      if (a === 'picks') return json(picks(store.all(from), store.links(from), { project: q.get('project')!, canvas: q.get('canvas')! }, q.get('q') ?? '', q.get('not') || undefined))
      if (a === 'address') return json({ link: address(store.get(q.get('project')!, q.get('canvas')!), q.get('id') ?? '', store.all(from), store.links(from).go) })
      if (a === 'peek') {
        const is = peek(store.resolve(q.get('project')!, q.get('canvas')!, q.get('to') ?? ''), store.all(from), store.links(from))
        // Words say what a note is. Anything else is easier to recognise as a picture.
        return json({ peek: is && !/^(note|text|file|docx|audio|x|linkedin)$/.test(is.type ?? '') && !SHAPES.includes(is.type as never) ? { ...is, sketch: store.sketch(is.project, is.canvas) } : is })
      }
      if (a === 'linked') return json(linked(store.get(q.get('project')!, q.get('canvas')!), q.get('id') || undefined, store.all(from), store.links(from)))
      if (a === 'linkmap') return json(linkMap(store.all(), store.links()))
      if (a === 'resolve') return json({ to: store.resolve(q.get('project')!, q.get('canvas')!, q.get('to') ?? '') })
      if (a === 'send') {
        if (!fs.existsSync(VIEWER)) throw new Oops('The app is not built yet. Run: npm run build')
        const viewer = fs.readFileSync(VIEWER, 'utf8')
        const [project, canvas] = [q.get('project')!, q.get('canvas') || undefined]
        const p = pack(store, project, canvas, { css: FRAME_CSS, js: FRAME_JS })
        if (q.has('facts')) return json(facts(p, viewer.length))
        const name = `${baseOf(canvas ?? project)}.html`
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="canvas.html"; filename*=UTF-8''${encodeURIComponent(name)}` })
        return res.end(wrap(viewer, p))
      }
      if (a === 'events') {
        const board = store.get(q.get('project')!, q.get('canvas')!)
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
        const push = (p: unknown) => void res.write(`data: ${JSON.stringify(p)}\n\n`)
        push({ lives: board.lives, from: '' })
        push({ state: board.state(), by: 'user', touched: [] })
        board.listeners.add(push)
        const end = () => void res.end()
        board.ends.add(end)
        // Other programs may change the files too, such as git.
        const look = setInterval(() => { try { board.refresh() } catch {} }, 2000)
        const beat = setInterval(() => (active(), res.write(':\n\n')), 20_000)
        res.on('close', () => (clearInterval(beat), clearInterval(look), board.listeners.delete(push), board.ends.delete(end)))
        return
      }
      return json({ error: 'not found' }, 404)
    }

    if (a === 'upload') {
      const board = store.get(q.get('project')!, q.get('canvas')!)
      const data = await body(req, 200e6)
      const n = (k: string) => (q.has(k) ? Number(q.get(k)) : undefined)
      return json({ ids: board.apply([await agent.fileOp(board, q.get('name') || 'file', data, { x: n('x'), y: n('y'), w: n('w'), h: n('h'), free: true })], 'user') })
    }

    if (a === 'open') return json(unpack(store, (await body(req, 400e6)).toString()))
    if (a === 'chat-picture') return json({ name: chat.addPicture(store.get(q.get('project')!, q.get('canvas')!), String(req.headers['content-type']), await body(req, 10e6)) })

    let d: any
    try {
      d = JSON.parse((await body(req, 20e6)).toString() || '{}')
    } catch (e) {
      throw e instanceof Oops ? e : new Oops('bad JSON')
    }

    if (a === 'agent') return await agentOf.run(String(req.headers['x-agent'] ?? 'someone').slice(0, 60), async () => {
      if (b === 'list') return json({ text: store.names().map((t) => `${t.project}/\n${t.canvases.map((x) => `  ${x}`).join('\n')}`).join('\n') || 'No projects yet. write to "project/canvas" to create one.' })
      const [p, name, extra] = String(d.canvas ?? '').split('/')
      if (!name || extra) throw new Oops('canvas must be "project/canvas"')
      const board = chat.homeOf(String(req.headers['x-agent'] ?? ''), p, name) ?? store.get(p, name, b === 'write' || b === 'edit' || b === 'diagram')
      if (b === 'read') return json({ text: await agent.read(board, d.ids) })
      if (b === 'write') return json({ text: await agent.write(board, d.items ?? [], d.arrows, d.localFiles === true) })
      if (b === 'diagram') return json({ text: await agent.diagram(board, String(d.text ?? ''), d) })
      if (b === 'edit') return json({ text: await agent.edit(board, d.changes, d.arrows, d.arrange, d.design, { remember: d.remember, forget: d.forget, talk: d.talk }) })
      if (b === 'see') return json(await agent.see(board, d.ids, BASE))
      if (b === 'changes') {
        const gone = new AbortController()
        res.on('close', () => gone.abort())
        await board.wait(Math.min(55, Number(d.wait) || 0), gone.signal)
        return gone.signal.aborted ? undefined : json({ text: board.news() || 'No changes.' })
      }
      return json({ error: 'not found' }, 404)
    })

    if (a === 'join') {
      await join(d.brain, MINE).catch((e) => { throw new Oops(`Could not connect it: ${e.message}`) })
      return json({ joined: joined(MINE) })
    }
    if (a === 'rename') return store.rename(d.project, d.canvas, d.to), json({ ok: true })
    if (a === 'order') return store.setOrder(String(d.project), d.order), json({ ok: true })
    if (a === 'restore') return store.restore(String(d.token), d.project, d.canvas), json({ ok: true })
    if (a === 'trash') return json({ token: store.trash(d.project, d.whole ? undefined : d.canvas) })
    const board = store.get(d.project, d.canvas, a === 'create')
    switch (a) {
      case 'create': return json({ ok: true })
      case 'ops': return json({ ids: board.apply(d.ops as Op[], 'user'), links: board.followed, rev: board.side.rev })
      case 'link-mention': return json({ ok: linkMention(board, String(d.id), store.get(d.to.project, d.to.canvas), d.to.id, store.links(d).go) })
      case 'live': board.hearLive(d.lives ?? {}, String(d.from)); return json({ ok: true })
      case 'undo':
        // The Undo in a message takes back that one change, not whatever came after it.
        if (d.rev !== undefined && d.rev !== board.side.rev) throw new Oops('More has changed since. Use undo at the bottom left instead.')
        board.undo(); return json({ ok: true })
      case 'redo': board.redo(); return json({ ok: true })
      case 'still': await agent.still(board, String(d.id)); return json({ ok: true })
      case 'reader': return json({ ids: await agent.reader(board, String(d.id)) })
      case 'link': return json({ ids: await agent.addLink(board, String(d.url), d.at as Partial<Item>) })
      case 'source': return json({ html: board.snap.html[d.id] ?? null })
      case 'measure': board.measureAll(Array.isArray(d.list) ? d.list : [d]); return json({ ok: true })
      case 'problem':
        // A frame's script words its own errors, so agents see whose they are, on one line.
        if (d.text) board.problems.set(d.id, `frame says: ${String(d.text).replace(/[\s\p{Cc}]+/gu, ' ').slice(0, 300)}`)
        else board.problems.delete(d.id)
        return json({ ok: true })
      case 'notes': store.setNotes(d.project, String(d.text ?? '')); return json({ ok: true })
      case 'chat': return json(chat.ask(board, d, PORT))
      case 'chat-fork': return json(chat.fork(board, d, PORT))
      case 'chat-queue': chat.waiting(board, d, PORT); return json({ ok: true })
      case 'chat-go': chat.goOn(board, d.chat, PORT); return json({ ok: true })
      case 'chat-stop': chat.stop(board, d.chat, PORT); return json({ ok: true })
      case 'chat-undo': chat.takeBack(board, String(d.msg)); return json({ ok: true })
      case 'chat-keep': chat.keep(board, d, PORT); return json({ ok: true })
      case 'chat-back': chat.back(board, d); return json({ ok: true })
      case 'version-use': return json(versions.use(board))
      case 'version-drop': return json(versions.drop(board, String(d.version)))
      case 'version-bring': versions.bring(board, String(d.token), String(d.version)); return json({ ok: true })
      case 'version-rename': versions.rename(board, d.name); return json({ ok: true })
      case 'chat-rename': chat.rename(board, d.chat, d.title); return json({ ok: true })
      case 'chat-delete': chat.remove(board, d.chat, PORT); return json({ ok: true })
    }
    json({ error: 'not found' }, 404)
  } catch (e) {
    if (!(e instanceof Oops)) console.error(e)
    if (!res.headersSent) json({ error: (e as Error).message }, e instanceof Oops ? 400 : 500)
    else res.end()
  }
})

function file(f: string, req: http.IncomingMessage, res: http.ServerResponse, users = false) {
  if (!fs.existsSync(f) || !fs.statSync(f).isFile()) {
    res.writeHead(users ? 404 : 503, { 'content-type': 'text/plain' })
    return void res.end(users ? 'Not found' : 'The app is not built yet. Run: npm run build')
  }
  const ext = path.extname(f).toLowerCase()
  const { size } = fs.statSync(f)
  const head: http.OutgoingHttpHeaders = { 'content-type': MIME[ext] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff' }
  // No other site may embed the app. It embeds uploaded files and the document viewer itself.
  const own = users || path.basename(f) === 'viewer.html'
  head['x-frame-options'] = own ? 'SAMEORIGIN' : 'DENY'
  head['content-security-policy'] = `frame-ancestors ${own ? "'self'" : "'none'"}`
  // Uploaded SVG or HTML must not run as part of the app.
  if (users) head['content-security-policy'] += "; sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:"
  else {
    head['access-control-allow-origin'] = '*' // the sandboxed document viewer loads its own script
    head['cache-control'] = f.includes(`${path.sep}assets${path.sep}`) ? 'max-age=31536000, immutable' : 'no-store'
  }
  const m = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/)
  if (m && (m[1] || m[2])) {
    const start = m[1] ? +m[1] : Math.max(0, size - +m[2])
    const end = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1
    if (start > end) return void res.writeHead(416, { 'content-range': `bytes */${size}` }).end()
    res.writeHead(206, { ...head, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 })
    return void fs.createReadStream(f, { start, end }).pipe(res)
  }
  res.writeHead(200, { ...head, 'content-length': size })
  fs.createReadStream(f).pipe(res)
}

server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is busy. Is Skitter already running? ${BASE}` : e.message)
  process.exit(1)
})
server.listen(PORT, '127.0.0.1', () => console.log(`Skitter is at ${BASE}`))
for (const s of ['SIGINT', 'SIGTERM'] as const)
  process.on(s, async () => {
    chat.stopAll()
    await closeBrowser()
    process.exit(0)
  })

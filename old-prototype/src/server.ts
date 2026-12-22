import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { SkitError } from './core.ts'
import { Store } from './store.ts'

const ROOT = path.join(import.meta.dirname, '..')
const DIST = path.join(ROOT, 'dist')
const PORT = Number(process.env.SKITTER_PORT ?? 4747)
const store = new Store(process.env.SKITTER_DIR ?? path.join(ROOT, 'canvases'))

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml',
}

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

/** Only pages served from this machine may talk to the server. */
function allowed(req: http.IncomingMessage) {
  if (!LOCAL.test(req.headers.host ?? '')) return false
  const { origin } = req.headers
  if (origin && !LOCAL.test(origin.replace(/^https?:\/\//, ''))) return false
  return req.method === 'GET' || !!req.headers['content-type']?.startsWith('application/json')
}

async function body(req: http.IncomingMessage) {
  const parts: Buffer[] = []
  let size = 0
  for await (const p of req) {
    size += p.length
    if (size > 2_000_000) throw new SkitError('too large')
    parts.push(p)
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString() || '{}')
  } catch {
    throw new SkitError('bad JSON')
  }
}

const server = http.createServer(async (req, res) => {
  const send = (code: number, data: unknown) => {
    res.writeHead(code, { 'content-type': 'application/json' })
    res.end(JSON.stringify(data))
  }
  if (!allowed(req)) return send(403, { error: 'forbidden' })
  try {
    const url = new URL(req.url!, 'http://localhost')
    const [, api, kind, name, action] = url.pathname.split('/')
    if (api !== 'api') return serve(url.pathname, res)
    if (kind === 'health') return send(200, { skitter: true })
    if (kind === 'canvases') return send(200, store.list())
    if (kind !== 'c' || !name) return send(404, { error: 'not found' })

    if (req.method === 'GET') {
      const c = store.get(name)
      if (action === 'events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
        const push = (p: unknown) => res.write(`data: ${JSON.stringify(p)}\n\n`)
        push({ state: c.state(), by: 'user', touched: [] })
        c.listeners.add(push)
        const beat = setInterval(() => res.write(':\n\n'), 20_000)
        req.on('close', () => (clearInterval(beat), c.listeners.delete(push)))
        return
      }
      if (action === 'read') return send(200, { text: c.read(url.searchParams.get('at') || undefined) })
      if (action === 'changes') {
        const gone = new AbortController()
        res.on('close', () => gone.abort())
        return send(200, { text: await c.changes(Math.min(55, Number(url.searchParams.get('wait')) || 0), gone.signal) })
      }
      return send(404, { error: 'not found' })
    }

    const b = await body(req)
    const text = String(b.text ?? '')
    const c = store.get(name, action === 'edit' || action === 'agent-edit')
    switch (action) {
      case 'agent-edit': return send(200, { text: await c.agentEdit(text) })
      case 'edit': c.edit(text, 'user'); break
      case 'undo': c.undo(); break
      case 'ask': c.ask(String(b.addr), text); break
      case 'follow-up': c.followUp(Number(b.id), text); break
      case 'resolve': c.resolve(Number(b.id)); break
      case 'ink':
        if (!Array.isArray(b.pts) || !b.pts.every(Number.isFinite)) throw new SkitError('bad ink')
        c.draw(b.pts, String(b.near))
        break
      case 'fit': c.fit = { rev: Number(b.rev), tight: b.tight ?? {} }; break
      default: return send(404, { error: 'not found' })
    }
    send(200, { ok: true })
  } catch (e) {
    if (!(e instanceof SkitError)) console.error(e)
    send(e instanceof SkitError ? 400 : 500, { error: (e as Error).message })
  }
})

function serve(pathname: string, res: http.ServerResponse) {
  let file = path.join(DIST, path.normalize(decodeURIComponent(pathname)))
  if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
  if (!fs.existsSync(file)) {
    res.writeHead(503, { 'content-type': 'text/plain' })
    return res.end('The app is not built yet. Run: npm run build')
  }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
}

server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is busy. Is Skitter already running? http://localhost:${PORT}` : e.message)
  process.exit(1)
})
server.listen(PORT, '127.0.0.1', () => console.log(`Skitter → http://localhost:${PORT}`))

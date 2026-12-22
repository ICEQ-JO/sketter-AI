import fs from 'node:fs'
import path from 'node:path'
import { applyEdit, diff, emptyDoc, find, outline, parse, readAt, serialize, SkitError, type Change, type Doc } from './core.ts'

export type By = 'user' | 'agent'
export type Entry = { rev: number; by: By; addr: string; text: string; at: number }
export type Ask = { id: number; addr: string; open: boolean; msgs: { by: By; text: string; at: number }[] }
export type Ink = { id: string; pts: number[]; near: string }
export type State = { name: string; rev: number; doc: Doc; asks: Ask[]; ink: Ink[]; log: Entry[]; canUndo: boolean }
export type Push = { state: State; by: By; touched: string[] }

type Snapshot = { doc: Doc; ink: Ink[] }
type Side = { rev: number; seen: number; asks: Ask[]; ink: Ink[]; log: Entry[] }

export const NAME = /^[a-z0-9][a-z0-9-]{0,60}$/

/** One canvas: a .skit file for the content, plus a sidecar for threads, ink and history. */
export class Canvas {
  readonly name: string
  readonly file: string
  private sideFile: string
  doc: Doc
  text = ''
  side: Side = { rev: 0, seen: 0, asks: [], ink: [], log: [] }
  private past: Snapshot[] = []
  listeners = new Set<(p: Push) => void>()
  private waiters = new Set<() => void>()
  /** What the browser measured: sections whose content had to shrink. */
  fit: { rev: number; tight: Record<string, number> } = { rev: 0, tight: {} }

  constructor(dir: string, name: string) {
    this.name = name
    this.file = path.join(dir, `${name}.skit`)
    this.sideFile = path.join(dir, '.skitter', `${name}.json`)
    this.doc = emptyDoc(name)
    if (fs.existsSync(this.file)) {
      this.text = fs.readFileSync(this.file, 'utf8')
      this.doc = parse(this.text)
    }
    if (fs.existsSync(this.sideFile)) this.side = { ...this.side, ...JSON.parse(fs.readFileSync(this.sideFile, 'utf8')) }
  }

  state(): State {
    const { rev, asks, ink, log } = this.side
    return { name: this.name, rev, doc: this.doc, asks, ink, log: log.slice(-80), canUndo: this.past.length > 0 }
  }

  private save(writeDoc = true) {
    fs.mkdirSync(path.dirname(this.sideFile), { recursive: true })
    const put = (file: string, data: string) => {
      fs.writeFileSync(file + '.tmp', data)
      fs.renameSync(file + '.tmp', file)
    }
    if (writeDoc) {
      this.text = serialize(this.doc)
      put(this.file, this.text)
    }
    put(this.sideFile, JSON.stringify(this.side))
  }

  private commit(by: By, changes: Change[], writeDoc = true) {
    if (!changes.length) return
    const rev = ++this.side.rev
    for (const c of changes) this.side.log.push({ rev, by, at: Date.now(), ...c })
    this.side.log = this.side.log.slice(-400)
    this.save(writeDoc)
    const push = { state: this.state(), by, touched: changes.map((c) => c.addr) }
    for (const l of this.listeners) l(push)
    if (by === 'user') for (const w of this.waiters) w()
  }

  private remember() {
    this.past.push({ doc: this.doc, ink: this.side.ink })
    if (this.past.length > 200) this.past.shift()
  }

  edit(text: string, by: By) {
    // Ink lives in the sidecar, so handle `del ink3` here.
    const gone: string[] = []
    const rest = text.replace(/^del (ink\d+)[ \t]*$/gm, (_, id) => {
      if (!this.side.ink.some((k) => k.id === id)) throw new SkitError(`nothing called "${id}"`)
      gone.push(id)
      return ''
    })
    const { doc, replies } = applyEdit(this.doc, rest)
    for (const r of replies) if (!this.side.asks.some((a) => a.id === r.ask)) throw new SkitError(`no thread #${r.ask}`)
    const changes = diff(this.doc, doc)
    if (by === 'agent') this.guard(changes)
    if (changes.length || gone.length) this.remember()
    this.doc = doc
    this.side.ink = this.side.ink.filter((k) => !gone.includes(k.id))
    changes.push(...gone.map((id) => ({ addr: id, text: `- ${id}` })))
    for (const r of replies) {
      const ask = this.side.asks.find((a) => a.id === r.ask)!
      ask.msgs.push({ by, text: r.text, at: Date.now() })
      if (by === 'agent') ask.open = false
      changes.push({ addr: ask.addr, text: `reply #${ask.id}: ${r.text}` })
    }
    this.commit(by, changes)
    return changes
  }

  /** Refuse to overwrite something the user changed that the agent hasn't seen yet. */
  private guard(changes: Change[]) {
    const news = this.unseen()
    const clash = news.filter((e) => !e.text.startsWith('thread #') && changes.some((c) => c.addr === e.addr || e.addr.startsWith(c.addr + '.')))
    if (!clash.length) return
    this.markSeen()
    throw new SkitError(`not applied: the user just changed what you are editing.\n${lines(news)}\nSend it again if you still want it.`)
  }

  fromFile() {
    let text: string
    try {
      text = fs.readFileSync(this.file, 'utf8')
    } catch {
      return // deleted or mid-rename
    }
    if (text === this.text) return
    const doc = parse(text)
    this.text = text
    const changes = diff(this.doc, doc)
    if (changes.length) this.remember()
    this.doc = doc
    this.commit('user', changes, false)
  }

  undo() {
    const last = this.past.pop()
    if (!last) return
    const changes = diff(this.doc, last.doc)
    const now = this.side.ink
    this.doc = last.doc
    this.side.ink = last.ink
    for (const k of last.ink) if (!now.includes(k)) changes.push({ addr: k.id, text: `+ ${k.id}` })
    for (const k of now) if (!last.ink.includes(k)) changes.push({ addr: k.id, text: `- ${k.id}` })
    this.commit('user', changes.map((c) => ({ ...c, text: `undo: ${c.text}` })))
  }

  ask(addr: string, text: string) {
    const id = Math.max(0, ...this.side.asks.map((a) => a.id)) + 1
    this.side.asks.push({ id, addr, open: true, msgs: [{ by: 'user', text, at: Date.now() }] })
    this.commit('user', [{ addr, text: `thread #${id} on ${addr}: ${text}` }])
  }

  followUp(id: number, text: string) {
    const ask = this.side.asks.find((a) => a.id === id)
    if (!ask) throw new SkitError(`no thread #${id}`)
    ask.open = true
    ask.msgs.push({ by: 'user', text, at: Date.now() })
    this.commit('user', [{ addr: ask.addr, text: `thread #${id} on ${ask.addr}: ${text}` }])
  }

  resolve(id: number) {
    const ask = this.side.asks.find((a) => a.id === id)
    if (!ask) throw new SkitError(`no thread #${id}`)
    this.side.asks = this.side.asks.filter((a) => a !== ask)
    this.commit('user', [{ addr: ask.addr, text: `thread #${id} closed` }])
  }

  draw(pts: number[], near: string) {
    this.remember()
    const n = Math.max(0, ...this.side.ink.map((k) => +k.id.slice(3))) + 1
    const id = `ink${n}`
    this.side.ink = [...this.side.ink, { id, pts, near }]
    this.commit('user', [{ addr: id, text: `+ ${id} drawn over ${near}` }])
  }

  // ---------- what the agent sees (plain text, kept short) ----------

  private unseen = () => this.side.log.filter((e) => e.by === 'user' && e.rev > this.side.seen)

  private markSeen() {
    this.side.seen = this.side.rev
    this.save(false)
  }

  /** User changes since the agent last looked. Reading them marks them seen. */
  news() {
    const n = this.unseen()
    this.markSeen()
    return n.length ? `user changed:\n${lines(n)}` : ''
  }

  read(addr?: string) {
    let out: string
    if (!addr) {
      out = outline(this.doc)
      if (this.side.ink.length) out += '\n' + this.side.ink.map((k) => `${k.id} (user drawing over ${k.near})`).join('\n')
    } else if (addr === 'all') out = serialize(this.doc).trimEnd()
    else {
      out = addr
        .split(/[\s,]+/)
        .map((a) => {
          const t = readAt(this.doc, a)
          if (t === undefined) throw new SkitError(`nothing called "${a}"`)
          return t
        })
        .join('\n')
    }
    const open = this.side.asks.filter((a) => a.open)
    if (open.length) out += '\nopen threads:\n' + open.map((a) => `#${a.id} on ${a.addr}: ${a.msgs.map((m) => (m.by === 'agent' ? `(you) ${m.text}` : m.text)).join(' / ')}`).join('\n')
    return [out, this.crowded(), this.news()].filter(Boolean).join('\n')
  }

  crowded() {
    const t = Object.entries(this.fit.tight).filter(([id]) => find(this.doc, id))
    return t.length ? `crowded: ${t.map(([id, s]) => `${id} (shrunk to ${Math.round(s * 100)}%)`).join(', ')}. Trim or split.` : ''
  }

  async agentEdit(text: string) {
    const changes = this.edit(text, 'agent')
    const rev = this.side.rev
    // If a browser is open, give it a moment to report sections that don't fit.
    for (let i = 0; i < 16 && this.listeners.size && this.fit.rev < rev; i++) await new Promise((r) => setTimeout(r, 50))
    return [changes.length ? `ok\n${changes.map((c) => c.text).join('\n')}` : 'ok, nothing changed', this.crowded(), this.news()].filter(Boolean).join('\n')
  }

  async changes(wait: number, signal?: AbortSignal) {
    if (!this.unseen().length && wait > 0) {
      await new Promise<void>((done) => {
        const end = () => {
          clearTimeout(timer)
          this.waiters.delete(end)
          signal?.removeEventListener('abort', end)
          done()
        }
        const timer = setTimeout(end, wait * 1000)
        this.waiters.add(end)
        signal?.addEventListener('abort', end)
      })
    }
    if (signal?.aborted) return ''
    return this.news() || 'no changes'
  }
}

const lines = (es: Entry[]) => es.map((e) => `  ${e.text}`).join('\n')

export class Store {
  readonly dir: string
  private open = new Map<string, Canvas>()

  constructor(dir: string) {
    this.dir = dir
    fs.mkdirSync(dir, { recursive: true })
    fs.watch(dir, (_, f) => {
      if (!f?.endsWith('.skit')) return
      const c = this.open.get(f.slice(0, -5))
      try {
        c?.fromFile()
      } catch (e) {
        console.error(`${f}: ${(e as Error).message}`)
      }
    })
  }

  list() {
    return fs.readdirSync(this.dir).filter((f) => f.endsWith('.skit')).map((f) => f.slice(0, -5)).sort()
  }

  get(name: string, create = false) {
    if (!NAME.test(name)) throw new SkitError(`bad canvas name "${name}". Use lowercase letters, numbers and dashes`)
    let c = this.open.get(name)
    if (!c) {
      if (!create && !fs.existsSync(path.join(this.dir, `${name}.skit`))) throw new SkitError(`no canvas "${name}". Existing: ${this.list().join(', ') || 'none'}`)
      c = new Canvas(this.dir, name)
      this.open.set(name, c)
    }
    return c
  }
}

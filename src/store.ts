import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { areas, mini, nameOf, slides } from './areas.ts'
import { cachedText } from './files.ts'
import { keep, relinked, Web, type Links, type Relink } from './backlinks.ts'
import { eachText } from './html.ts'
import { linkName, type Place, type Ref } from './wiki.ts'
import { PRESETS } from './design.ts'
import { arrange } from './diagram.ts'
import { inside, route } from './geometry.ts'
import { baseOf, idOf, SLUG, versionOf } from './names.ts'
import { clean, empty, tellValues, type Lives } from './live.ts'
import { loose } from './types.ts'
import type { Arrow, ArrowStyle, By, Chat, Doc, Draft, End, Entry, Item, Op, Push, State, Sketch, Tree, Version } from './types.ts'

/** A problem worth telling the user or agent about. */
export class Oops extends Error {}

const hash = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 10)
const GAP = 80
const WIRED = 150 // between live frames, so the values on an arrow can be read
const LIVE = /\blive\(|<(input|select|textarea|output)\b[^>]*\bname=/i

export type Snap = { doc: Doc; html: Record<string, string> }
/** What makes a folder a version. old: this is what the canvas was before a version took its place. brought: the threads that came along then. */
export type Try = { name: string; old?: boolean; brought?: string[] }
type Side = { rev: number; seen: number; log: Entry[]; chats: Chat[]; try?: Try }

export const SIZES: Record<string, { w: number; h: number; auto?: boolean }> = {
  slide: { w: 1280, h: 720, auto: false },
  square: { w: 1080, h: 1080, auto: false },
  phone: { w: 390, h: 844, auto: false },
  desktop: { w: 1440, h: 900, auto: true },
  page: { w: 960, h: 720, auto: true },
  card: { w: 480, h: 320, auto: true },
}
const DEFAULT: Record<string, { w: number; h: number }> = {
  mark: { w: 4, h: 4 }, shape: { w: 180, h: 90 }, ink: { w: 100, h: 100 }, section: { w: 1000, h: 640 },
  html: SIZES.page, note: { w: 260, h: 180 }, text: { w: 520, h: 80 }, image: { w: 640, h: 420 }, video: { w: 960, h: 540 }, audio: { w: 420, h: 64 },
  pdf: { w: 720, h: 940 }, docx: { w: 820, h: 940 }, file: { w: 320, h: 110 }, youtube: { w: 960, h: 540 }, x: { w: 520, h: 420 }, linkedin: { w: 504, h: 680 }, embed: { w: 960, h: 600 }, web: { w: 420, h: 330 },
}

const hits = (a: Item, b: { x: number; y: number; w: number; h: number }, pad = 0) =>
  a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y

/** The nearest open place, spiralling out from where it was asked for. */
function clear(doc: Doc, item: Item) {
  const things = doc.items.filter((o) => o.type !== 'section' && !loose(o))
  for (let ring = 0; ring < 40; ring++)
    for (let k = 0; k < Math.max(1, ring * 8); k++) {
      const t = (k / Math.max(1, ring * 8)) * Math.PI * 2
      const at = { x: Math.round(item.x + Math.cos(t) * ring * 120), y: Math.round(item.y + Math.sin(t) * ring * 90), w: item.w, h: item.h }
      if (!things.some((o) => hits(o, at, 64))) return { x: at.x, y: at.y }
    }
  return { x: item.x, y: item.y }
}

/** Say what a pen stroke was drawn on, so an agent knows without seeing it. */
function over(doc: Doc, ink: Item) {
  const c = { x: ink.x + ink.w / 2, y: ink.y + ink.h / 2 }
  const on = doc.items.findLast((i) => !loose(i) && i.type !== 'section' && c.x >= i.x && c.x <= i.x + i.w && c.y >= i.y && c.y <= i.y + i.h)
  return on ? `, drawn over ${on.id} (${Math.round(((c.x - on.x) / on.w) * 100)}% across, ${Math.round(((c.y - on.y) / on.h) * 100)}% down)` : ''
}

const cut = (s: string, n = 80) => JSON.stringify(s.length > n ? s.slice(0, n) + '…' : s)

/** One mark as a line an agent can act on: which, on what, where, and what to do. */
function markLine(doc: Doc, m: Item) {
  const arrow = doc.arrows.find((a) => a.id === m.on)
  const on = doc.items.find((i) => i.id === m.on)
  const area = m.w > 8 && m.h > 8
  const c = { x: m.x + (area ? m.w / 2 : 0), y: m.y + (area ? m.h / 2 : 0) }
  const under = area && !on ? doc.items.filter((i) => !loose(i) && i.x + i.w / 2 > m.x && i.x + i.w / 2 < m.x + m.w && i.y + i.h / 2 > m.y && i.y + i.h / 2 < m.y + m.h).map((i) => i.id) : []
  const where = arrow ? `on arrow ${arrowName(arrow)}`
    : on ? `on ${on.id}${m.el ? `, element ${m.el}${m.quote ? ` ${cut(m.quote)}` : ''}` : ''}${on.type === 'shape' || on.type === 'note' ? '' : ` (${Math.round(((c.x - on.x) / on.w) * 100)}% across, ${Math.round(((c.y - on.y) / on.h) * 100)}% down${area ? `, area ${m.w}x${m.h}` : ''})`}`
    : under.length ? `around ${under.join(', ')}` : `on empty canvas at ${m.x},${m.y}${area ? ` ${m.w}x${m.h}` : ''}`
  return `${m.id} ${where}: ${JSON.stringify(m.text ?? '')}`
}

/** Marks stay on what they are pinned to: they follow it, and go when it goes. */
function tether(old: Doc, doc: Doc, stretch = true) {
  const gone: string[] = []
  for (const m of doc.items) {
    if (m.type !== 'mark' || !m.on) continue
    const was = old.items.find((i) => i.id === m.id)
    const [a, b] = [old.items.find((i) => i.id === m.on), doc.items.find((i) => i.id === m.on)]
    if (!b) {
      const line = doc.arrows.find((x) => x.id === m.on)
      const prior = old.arrows.find((x) => x.id === m.on)
      if (!line) gone.push(m.id)
      else if (prior && was) {
        const get = (d: Doc) => (id: string) => d.items.find((i) => i.id === id)
        const [p, q] = [route(prior, get(old))?.mid, route(line, get(doc))?.mid]
        if (p && q) (m.x = Math.round(m.x + q.x - p.x)), (m.y = Math.round(m.y + q.y - p.y))
      }
      continue
    }
    if (!a || !was || was.on !== m.on || was.x !== m.x || was.y !== m.y || (a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h)) continue
    m.x = Math.round(b.x + (m.x - a.x) * (stretch ? b.w / a.w : 1))
    m.y = Math.round(b.y + (m.y - a.y) * (stretch && !b.auto ? b.h / a.h : 1))
  }
  if (gone.length) doc.items = doc.items.filter((i) => !gone.includes(i.id))
  return gone
}

const writeSafe = (file: string, data: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file + '.tmp', data)
  fs.renameSync(file + '.tmp', file)
}

/** Change the nth piece of visible text, never markup or code. */
export function replaceText(html: string, find: string, replace: string, nth = 0): string | null {
  let seen = 0
  let done = false
  const out = eachText(html, (plain) => {
    if (done || !plain.includes(find) || seen++ !== nth) return null
    done = true
    return plain.replace(find, () => replace)
  })
  return done ? out : null
}

/** Which version of a file this is. Files are replaced whole, so the number of the file changes too. '' is no file. */
const stamp = (file: string) => {
  try {
    const s = fs.statSync(file)
    return `${s.mtimeMs}:${s.size}:${s.ino}`
  } catch {
    return ''
  }
}
/** Read a file that only helps. One that cannot be read is put aside, so the canvas still opens and nothing is thrown away. */
function helper(file: string): unknown {
  if (!fs.existsSync(file)) return
  try {
    const found = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (found && typeof found === 'object') return found
  } catch {}
  try { fs.renameSync(file, `${file}.broken`) } catch {}
}
const LOST = '<p>The file of this frame is missing. Put it back in the folder of this canvas, or delete the frame.</p>'

/** Files are open to other programs, so what they hold is checked. Small mistakes are mended, because one of them can stop every canvas. */
function sound(doc: Doc): Doc {
  const words = (o: Record<string, unknown>, keys: string[]) => { for (const k of keys) if (o[k] !== undefined && typeof o[k] !== 'string') o[k] === null ? delete o[k] : (o[k] = JSON.stringify(o[k])) }
  if (!Array.isArray(doc.items) || !Array.isArray(doc.arrows) || [...doc.items, ...doc.arrows].some((i) => typeof i?.id !== 'string')) throw new Error('it is not a list of items and arrows')
  const ids = new Set<string>()
  for (const i of doc.items) {
    words(i, ['title', 'text', 'src'])
    i.title ??= ''
    for (const k of ['x', 'y', 'w', 'h'] as const) if (!Number.isFinite(i[k])) i[k] = k === 'x' || k === 'y' ? 0 : (DEFAULT[i.type]?.[k] ?? 100)
    // An id is also the name of a file in this folder.
    i.id = i.id.replace(/[\\/:*?"<>|\0]/g, '-')
    // Two branches in git can each add a thing with the same name.
    for (let n = 2, id = i.id; ids.has(i.id); n++) i.id = `${id}-${n}`
    ids.add(i.id)
  }
  return doc
}

const things = (s: Snap) => new Map([...s.doc.items, ...s.doc.arrows].map((i) => [i.id, JSON.stringify(i) + (s.html[i.id] ?? '')]))
/** What is different between two moments: a sign and an id for each. */
function changed(before: Snap, after: Snap): [sign: string, id: string][] {
  const [a, b] = [things(before), things(after)]
  return [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k)).map((k) => [!b.has(k) ? '-' : !a.has(k) ? '+' : '~', k])
}

/** Take the step from `before` to `after` on another version of the canvas, such as the one without what an agent did. */
function carry(on: Snap, before: Snap, after: Snap): Snap {
  const doc = structuredClone(on.doc)
  const html = { ...on.html }
  for (const [, id] of changed(before, after))
    for (const kind of ['items', 'arrows'] as const) {
      const list = doc[kind] as Record<string, unknown>[]
      const [a, b] = [before, after].map((s) => (s.doc[kind] as unknown as Record<string, unknown>[]).find((i) => i.id === id))
      if (!a && !b) continue
      const at = list.findIndex((i) => i.id === id)
      const rewritten = before.html[id] !== after.html[id]
      if (!b) {
        if (at >= 0) list.splice(at, 1)
        delete html[id]
      } else if (at >= 0) {
        for (const k of new Set([...Object.keys(a ?? {}), ...Object.keys(b)])) if (JSON.stringify(a?.[k]) !== JSON.stringify(b[k])) b[k] === undefined ? delete list[at][k] : (list[at][k] = structuredClone(b[k]))
        if (rewritten && after.html[id] !== undefined) html[id] = after.html[id]
      } else if (!a || rewritten || ['text', 'title', 'label'].some((k) => a[k] !== b[k])) {
        // Someone wrote in it, so it is theirs too now. Only moving it does not make it so.
        list[b.type === 'section' ? 'unshift' : 'push'](structuredClone(b))
        if (after.html[id] !== undefined) html[id] = after.html[id]
      }
    }
  const have = new Set(doc.items.map((i) => i.id))
  doc.arrows = doc.arrows.filter((a) => [a.from, a.to].every((e) => typeof e !== 'string' || have.has(e)))
  for (const a of doc.arrows) have.add(a.id)
  for (const m of doc.items) if (m.type === 'mark' && m.on && !have.has(m.on)) delete m.on, delete m.el
  return { doc, html }
}

/** A thread as it was left, also by an older version. Nothing runs in it, and what was still waiting waits for the person. */
function mend(c: Chat) {
  c.busy = false
  delete c.status
  if (c.queue?.length) c.held = true
  for (const m of c.msgs) (m.id ??= randomUUID()), delete m.undo, delete m.back, m.ways?.forEach((w) => (delete w.busy, delete w.status))
  const last = c.msgs.at(-1)
  if (last?.role === 'agent' && last.secs === undefined && !last.error) last.stopped = true
}

/** Drawings used to be kept apart from other items. */
function upgrade(raw: Partial<Doc> & { ink?: { id: string; pts: number[] }[] }): Doc {
  const { ink = [], items = [], arrows = [] } = raw
  for (const k of ink) {
    const xs = k.pts.filter((_, i) => i % 2 === 0)
    const ys = k.pts.filter((_, i) => i % 2)
    const [x, y] = [Math.min(...xs), Math.min(...ys)]
    items.push({ id: k.id, type: 'ink', title: '', x, y, w: Math.max(1, Math.max(...xs) - x), h: Math.max(1, Math.max(...ys) - y), color: 'red', pts: xs.flatMap((px, i) => [px - x, ys[i] - y, 0.5]) })
  }
  return { items, arrows }
}

const endName = (e: End) => (typeof e === 'string' ? e : `${Math.round(e.x)},${Math.round(e.y)}`)
export const arrowName = (a: Pick<Arrow, 'from' | 'to'>) => `${endName(a.from)} > ${endName(a.to)}`
const STYLE = ['label', 'line', 'start', 'end', 'color', 'dash', 'weight', 'clean', 'fromSide', 'toSide'] as const

/** Which agent is asking. Each one has its own idea of what it has already seen. */
export const agentOf = new AsyncLocalStorage<string>()
const NOTES = 2400 // characters. Memory that grows without end stops being read.

export class Board {
  readonly store: Store
  readonly project: string
  readonly canvas: string
  readonly dir: string
  snap: Snap = { doc: { items: [], arrows: [] }, html: {} }
  side: Side = { rev: 0, seen: 0, log: [], chats: [] }
  private past: Snap[] = []
  private future: Snap[] = []
  listeners = new Set<(p: Push) => void>()
  private waiters = new Set<() => void>()
  private seenBy = new Map<string, number>()
  problems = new Map<string, string>() // frame id -> what the browser reported
  lives: Lives = {} // frame id -> the values in it

  /** What is on disk as far as we know: the version of each file, and what was in it. */
  private disk = new Map<string, string>()
  private wrote: { doc?: Doc; html: Record<string, string> } = { html: {} }
  /** Why the last change is not on disk yet, or ''. */
  unsaved = ''
  private again: NodeJS.Timeout | undefined
  /** Renamed, deleted or moved away. Nothing may write to its old folder again. */
  dead = false
  /** Pages that are watching, to be let go when it is. */
  ends = new Set<() => void>()
  /** The canvas as it would be without what one agent did in one turn. While the turn runs, by says whose it is. */
  shadows = new Map<string, Snap>()
  private by = new Map<string, string>()
  /** Everything an agent made that works beside others on the same question. */
  made = new Map<string, Set<string>>()

  constructor(store: Store, project: string, canvas: string) {
    this.store = store
    this.project = project
    this.canvas = canvas
    this.dir = store.folder(project, canvas)
    if (fs.existsSync(this.file('canvas.json'))) this.snap = this.load()
    this.side = { ...this.side, ...(helper(this.file('.local.json')) as Partial<Side>) }
    for (const c of this.side.chats) mend(c)
    // One that worked for a message goes with it. Older versions had threads like that without one.
    this.side.chats = this.side.chats.filter((c) => !c.way?.in || this.side.chats.some((p) => p.id === c.way!.in))
    for (const c of this.side.chats) if (c.way && !c.way.in) delete c.way
    this.loadLives()
  }
  private file = (name: string) => path.join(this.dir, name)

  /** Read the canvas from disk. Frames that did not change are not read again. */
  private load(): Snap {
    const at = stamp(this.file('canvas.json'))
    let doc: Doc
    try {
      doc = sound(upgrade(JSON.parse(fs.readFileSync(this.file('canvas.json'), 'utf8'))))
    } catch (e) {
      throw new Oops(`"${this.name}" needs repair. ${this.file('canvas.json')} cannot be read: ${(e as Error).message.replace(/\s+/g, ' ').slice(0, 160)}. Nothing was changed. Correct that file, or put back an older copy.`)
    }
    this.disk.set('canvas.json', at)
    this.wrote.doc = doc
    const html: Record<string, string> = {}
    for (const { id, type } of doc.items) {
      if (type !== 'html') continue
      const name = `${id}.html`
      const now = stamp(this.file(name))
      if (this.wrote.html[id] === undefined || now !== this.disk.get(name)) {
        let text = LOST
        if (now) try { text = fs.readFileSync(this.file(name), 'utf8') } catch {}
        this.wrote.html[id] = text
        this.disk.set(name, now)
      }
      html[id] = this.wrote.html[id]
    }
    return { doc, html }
  }
  private loadLives() {
    this.disk.set('values.json', stamp(this.file('values.json')))
    for (const [id, v] of Object.entries(helper(this.file('values.json')) ?? {})) this.setLive(id, v)
  }

  /** Take on what another program changed in the files, as a step that can be undone. Always before a change of our own, so theirs is never written over. */
  refresh() {
    if (this.dead || !this.disk.has('canvas.json')) return
    const same = (name: string) => stamp(this.file(name)) === (this.disk.get(name) ?? '')
    if (!stamp(this.file('canvas.json'))) {
      this.close()
      throw new Oops(`no canvas "${this.name}"`)
    }
    if (!same('values.json')) {
      this.loadLives()
      for (const l of this.listeners) l({ lives: this.lives, from: '' })
    }
    if (same('canvas.json') && Object.keys(this.snap.html).every((id) => same(`${id}.html`))) return
    const before = this.snap
    const next = this.load()
    const list = changed(before, next)
    if (!list.length && JSON.stringify(before.doc) === JSON.stringify(next.doc)) return
    this.remember(before)
    // Links stay as they are: files that come from elsewhere already belong together.
    this.snap = next
    this.commit(before, 'user', list.length ? list.map(([sign, id]) => ({ id, text: `${sign} ${id}: changed in its file`, content: true })) : [{ id: 'canvas', text: 'the order of things changed in the file' }])
  }
  private remember(before: Snap) {
    this.past.push(before)
    if (this.past.length > 100) this.past.shift()
    this.future = []
  }

  close() {
    this.dead = true
    clearTimeout(this.again)
    for (const end of this.ends) end()
  }

  get name() {
    return `${this.project}/${this.canvas}`
  }
  /** The canvas this is a version of, or itself. */
  get base() {
    return baseOf(this.canvas)
  }
  /** Fill a new folder, or put something else in this one. It is not a step in what people do on it. */
  settleIn(snap: Snap, lives: Lives) {
    this.snap = snap
    this.lives = {}
    this.forget()
    for (const [id, v] of Object.entries(lives)) if (snap.html[id] !== undefined) this.setLive(id, v)
    this.late = true
    this.save()
  }

  state(): State {
    const design = this.store.design(this.project, this.canvas)
    const v = Object.fromEntries(Object.entries(this.snap.html).map(([id, h]) => [id, hash(h + design)]))
    return { project: this.project, canvas: this.canvas, rev: this.side.rev, doc: this.snap.doc, v, design, notes: this.store.notes(this.project), canUndo: this.past.length > 0, canRedo: this.future.length > 0, log: this.side.log.slice(-60), chats: this.side.chats.filter((c) => !c.way), ...this.store.family(this.project, this.canvas) }
  }

  /** Write what is not on disk yet, also what failed before. Frames go first, so canvas.json never names one that is not there. */
  save() {
    if (this.dead) return
    const { doc, html } = this.snap
    const put = (name: string, data: string) => (writeSafe(this.file(name), data), this.disk.set(name, stamp(this.file(name))))
    this.attempt(() => {
      for (const id in html) if (this.wrote.html[id] !== html[id]) put(`${id}.html`, html[id]), (this.wrote.html[id] = html[id])
      if (this.wrote.doc !== doc) put('canvas.json', JSON.stringify(doc, null, 1)), (this.wrote.doc = doc)
      for (const id in this.wrote.html) if (html[id] === undefined) fs.rmSync(this.file(`${id}.html`), { force: true }), this.disk.delete(`${id}.html`), delete this.wrote.html[id]
      this.saveLives()
      writeSafe(this.file('.local.json'), JSON.stringify(this.side))
      this.unsaved = ''
    })
  }
  saveSide() {
    if (!this.dead) this.attempt(() => writeSafe(this.file('.local.json'), JSON.stringify(this.side)))
  }
  private late = false // values that are not on disk yet
  private saveLives() {
    if (!this.late) return
    writeSafe(this.file('values.json'), JSON.stringify(Object.fromEntries(Object.entries(this.lives).filter(([, v]) => !empty(v))), null, 1))
    this.disk.set('values.json', stamp(this.file('values.json')))
    this.late = false
  }
  /** A full disk or a file someone holds open: keep the change here and try again. */
  private attempt(write: () => void) {
    clearTimeout(this.again)
    try {
      write()
    } catch (e) {
      this.unsaved = (e as Error).message
    }
    if (this.unsaved) (this.again = setTimeout(() => this.save(), 3000)).unref()
  }
  private told() {
    if (this.unsaved) throw new Oops(`This is on the canvas, but it could not be saved to disk yet: ${this.unsaved}. Skitter keeps trying. Do not make the change again.`)
  }
  private alive() {
    if (this.dead) throw new Oops(`"${this.name}" was renamed or moved to the trash.`)
    this.refresh()
  }

  push(by: By, touched: string[]) {
    const p: Push = { state: this.state(), by, touched }
    for (const l of this.listeners) l(p)
  }
  pushChat(chat: Chat) {
    if (chat.way) return
    for (const l of this.listeners) l({ chat })
  }

  private setLive(id: string, raw: unknown) {
    const v = SLUG.test(id) && clean(raw)
    if (!v || (!this.lives[id] && empty(v))) return false
    this.lives[id] = v
    return true
  }
  /** Values from the frames in an open page. They are kept beside the canvas and are not steps to undo. */
  hearLive(lives: Lives, from: string) {
    const ids = Object.keys(lives).filter((id) => this.snap.html[id] !== undefined && this.setLive(id, lives[id]))
    if (!ids.length || this.dead) return
    this.late = true
    this.attempt(() => this.saveLives())
    for (const l of this.listeners) l({ lives: Object.fromEntries(ids.map((id) => [id, this.lives[id]])), from })
  }

  private commit(before: Snap, by: By, changes: Omit<Entry, 'rev' | 'by' | 'at'>[]) {
    if (!changes.length) return
    const rev = ++this.side.rev
    for (const c of changes) this.side.log.push({ rev, by, ...(by === 'agent' && agentOf.getStore() && { who: agentOf.getStore() }), at: Date.now(), ...c })
    this.side.log = this.side.log.slice(-300)
    const mine = by === 'agent' && this.made.get(agentOf.getStore() ?? '')
    if (mine) for (const c of changes) mine.add(c.id)
    this.shade(before, by === 'agent' ? agentOf.getStore() : undefined)
    this.save()
    this.push(by, changes.map((c) => c.id))
    if (by === 'user') for (const w of this.waiters) w()
  }

  /** Everyone else's changes also happen on the canvas without an agent's turn. */
  private shade(before: Snap, by?: string) {
    for (const [who, s] of this.shadows) if ((this.by.get(who) ?? who) !== by) this.shadows.set(who, carry(s, before, this.snap))
  }
  shadow(id: string, agent: string) {
    this.shadows.set(id, this.snap)
    this.by.set(id, agent)
  }
  renameShadow(from: string, to: string) {
    this.shadow(to, this.by.get(from)!)
    this.shadows.set(to, this.shadows.get(from)!)
    this.shadows.delete(from)
    this.by.delete(from)
  }
  /** The turn is over: what this agent does next is someone else's work to it. Only the newest are kept. */
  settle(id: string, keep: boolean, most: number) {
    this.by.set(id, '')
    if (!keep) this.shadows.delete(id), this.by.delete(id)
    const done = [...this.shadows.keys()].filter((k) => this.by.get(k) === '')
    for (const k of done.slice(0, Math.max(0, done.length - most))) {
      this.shadows.delete(k), this.by.delete(k)
      for (const c of this.side.chats) for (const m of c.msgs) if (m.id === k) delete m.undo
    }
  }
  /** One of several agents that try different directions at once may only change what it made itself. */
  fence(agent: string) {
    this.made.set(agent, new Set())
    this.shadow(`way ${agent}`, agent)
  }
  unfence(agent: string) {
    this.shadows.delete(`way ${agent}`)
    this.by.delete(`way ${agent}`)
    this.made.delete(agent)
  }
  /** Whether this belongs to someone else, for an agent that may only change its own. */
  fenced(agent: string, id: string) {
    const { items = [], arrows = [] } = this.shadows.get(`way ${agent}`)?.doc ?? {}
    return items.some((i) => i.id === id) || arrows.some((a) => a.id === id)
  }
  private outside(ops: Op[], agent: string) {
    if (!this.shadows.has(`way ${agent}`)) return
    for (const o of ops) {
      const ids = o.op === 'design' ? ['the look'] : 'ids' in o ? o.ids : 'id' in o ? [o.id] : []
      const not = ids.find((id) => o.op === 'design' || this.fenced(agent, id))
      if (not) this.fail(`you are trying one of several directions, so ${not} cannot be changed. Add new things instead, or change what you made`)
    }
  }

  need(doc: Doc, id: string): Item {
    return doc.items.find((i) => i.id === id) ?? this.fail(`nothing called "${id}". ${this.like(doc, id)}`)
  }
  /** Names close to a wrong one. Listing everything on a big canvas would cost more than the mistake. */
  private like(doc: Doc, id: string) {
    const words = id.toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => w.length > 2)
    const near = doc.items.filter((i) => words.some((w) => `${i.id} ${i.title} ${i.text ?? ''}`.toLowerCase().includes(w)))
    const list = near.length ? near : doc.items
    return list.length ? `${near.length ? 'Close to it' : 'Items'}: ${list.slice(0, 20).map((i) => i.id).join(', ')}${list.length > 20 ? ` and ${list.length - 20} more` : ''}` : 'The canvas is empty.'
  }
  private fail(msg: string): never {
    throw new Oops(msg)
  }

  private check(p: Partial<Item>) {
    for (const k of ['x', 'y', 'w', 'h'] as const) if (p[k] !== undefined && !Number.isFinite(p[k])) this.fail(`${k} must be a number`)
    for (const k of ['title', 'text', 'src'] as const) if (p[k] !== undefined && p[k] !== null && typeof p[k] !== 'string') this.fail(`${k} must be text`)
  }

  /** Apply a list of changes. All or nothing. Returns the ids that were touched. */
  apply(ops: Op[], by: By): string[] {
    this.alive()
    const me = by === 'agent' && agentOf.getStore()
    if (me) this.outside(ops, me)
    const before = this.snap
    const doc = structuredClone(before.doc)
    const html = { ...before.html }
    const log: Omit<Entry, 'rev' | 'by' | 'at'>[] = []
    let used = new Set<string>() // empty: count again
    const taken = () => (used.size ? used : (used = new Set([...doc.items.map((i) => i.id), ...doc.arrows.map((a) => a.id), 'design'])))
    const fresh = (want: string) => {
      const base = idOf(want) || 'item'
      const t = taken()
      if (!t.has(base)) return base
      let n = 2
      while (t.has(`${base}-${n}`)) n++
      return `${base}-${n}`
    }
    let design: string | undefined
    const batch: Item[] = []
    const reborn: string[] = []

    for (const o of ops) {
      switch (o.op) {
        case 'add': {
          const size = Object.hasOwn(DEFAULT, o.item.type) ? DEFAULT[o.item.type] : this.fail(`unknown type "${o.item.type}"`)
          this.check(o.item)
          if (o.html !== undefined && typeof o.html !== 'string') this.fail('html must be text')
          const given = Object.fromEntries(Object.entries(o.item).filter(([, v]) => v !== undefined)) as Partial<Item>
          const item = { title: '', x: 0, y: 0, ...size, ...given, id: fresh(o.item.id || o.item.title || o.item.type) } as Item
          if (given.x === undefined || given.y === undefined) Object.assign(item, this.spot(doc, item, o.near, batch, o.html && LIVE.test(o.html) ? WIRED : GAP))
          else if (o.free) Object.assign(item, clear(doc, item))
          item.x = Math.round(item.x)
          item.y = Math.round(item.y)
          // Sections sit behind what they hold.
          if (item.type === 'section') doc.items.unshift(item)
          else doc.items.push(item)
          used.add(item.id)
          batch.push(item)
          if (item.type === 'html') (html[item.id] = o.html ?? ''), reborn.push(item.id)
          log.push({ id: item.id, text: item.type === 'mark' ? `+ ${markLine(doc, item)}` : `+ ${item.id} (${item.shape ?? item.type}${item.title || item.text ? ` ${JSON.stringify((item.title || item.text)!.slice(0, 80))}` : ''}) at ${item.x},${item.y} ${item.w}x${item.h}${item.type === 'ink' ? over(doc, item) : ''}` })
          break
        }
        case 'set': {
          const item = this.need(doc, o.id)
          // The id is the name of a file, and the type says which. Neither ever changes.
          const { id: _, type: __, ...p } = o.props as Partial<Item>
          this.check(p)
          const was = { ...item }
          Object.assign(item, p)
          for (const k of Object.keys(item) as (keyof Item)[]) if (item[k] === undefined || item[k] === null) delete item[k]
          item.w = Math.max(4, item.w)
          item.h = Math.max(4, item.h)
          const moved = was.x !== item.x || was.y !== item.y
          const sized = was.w !== item.w || was.h !== item.h
          const parts = [moved && `moved to ${item.x},${item.y}`, sized && `resized to ${item.w}x${item.h}`, was.title !== item.title && `title "${item.title}"`, was.text !== item.text && `text ${JSON.stringify(item.text)}`, was.color !== item.color && `color ${item.color}`, was.shape !== item.shape && `shape ${item.shape}`].filter(Boolean)
          if (parts.length || JSON.stringify(was) !== JSON.stringify(item)) log.push({ id: o.id, text: item.type === 'mark' ? `~ ${markLine(doc, item)}` : `~ ${o.id}: ${parts.join(', ') || 'settings'}`, content: was.text !== item.text })
          break
        }
        case 'html':
          if (this.need(doc, o.id).type !== 'html') this.fail(`"${o.id}" is not an html frame`)
          if (typeof o.html !== 'string') this.fail('html must be text')
          if (html[o.id] !== o.html) log.push({ id: o.id, text: `~ ${o.id}: rewritten`, content: true })
          html[o.id] = o.html
          break
        case 'replace': {
          if (this.need(doc, o.id).type !== 'html') this.fail(`"${o.id}" is not an html frame`)
          const src = html[o.id]
          let next: string | null
          if (by === 'user') next = replaceText(src, o.find, o.replace, o.nth) ?? this.fail('That text is made by code in the frame. Ask the agent to change it.')
          else {
            const n = o.find ? src.split(o.find).length - 1 : 0
            if (n !== 1) this.fail(n ? `"${o.find.slice(0, 60)}" appears ${n} times in ${o.id}. Use a longer, unique piece` : `not found in ${o.id}: "${o.find.slice(0, 80)}". Read it first`)
            next = src.replace(o.find, () => o.replace)
          }
          html[o.id] = next
          const cut = (s: string) => JSON.stringify(s.trim().length > 60 ? s.trim().slice(0, 60) + '…' : s.trim())
          log.push({ id: o.id, text: by === 'user' ? `~ ${o.id}: ${cut(o.find)} is now ${cut(o.replace)}` : `~ ${o.id}: edited`, content: true })
          break
        }
        case 'del':
          for (const id of o.ids) {
            if (!taken().has(id) || id === 'design') this.fail(`nothing called "${id}"`)
            const arrow = doc.arrows.find((a) => a.id === id)
            doc.items = doc.items.filter((i) => i.id !== id)
            doc.arrows = doc.arrows.filter((a) => a.id !== id && a.from !== id && a.to !== id)
            delete html[id]
            used.clear()
            log.push({ id, text: arrow ? `- arrow ${arrowName(arrow)}` : `- ${id}`, content: !arrow })
          }
          break
        case 'arrow': {
          const { from, to, id, ...style } = o.arrow
          for (const e of [from, to]) if (typeof e === 'string') this.need(doc, e)
          if (from === to) this.fail('an arrow needs two different ends')
          const old = by === 'agent' ? doc.arrows.find((a) => a.from === from && a.to === to) : undefined
          const clean = Object.fromEntries(Object.entries(style).filter(([, v]) => v !== undefined)) as ArrowStyle
          if (old) Object.assign(old, clean)
          else doc.arrows.push({ id: fresh(id || 'arrow'), from, to, ...clean }), used.add(doc.arrows.at(-1)!.id)
          log.push({ id: old?.id ?? doc.arrows.at(-1)!.id, text: `${old ? '~' : '+'} arrow ${arrowName({ from, to })}${style.label ? ` "${style.label}"` : ''}` })
          break
        }
        case 'set-arrow': {
          const a = doc.arrows.find((x) => x.id === o.id) ?? this.fail(`no arrow "${o.id}"`)
          for (const e of [o.props.from, o.props.to]) if (typeof e === 'string') this.need(doc, e)
          const was = JSON.stringify(a)
          Object.assign(a, o.props)
          for (const k of STYLE) if (a[k] === undefined || a[k] === null || a[k] === '') delete a[k]
          if (JSON.stringify(a) !== was) log.push({ id: a.id, text: `~ arrow ${arrowName(a)}${o.props.label !== undefined ? ` label "${o.props.label}"` : ''}` })
          break
        }
        case 'arrange': {
          for (const id of o.ids) this.need(doc, id)
          if (o.ids.length < 2) break
          for (const [id, p] of arrange(doc, o.ids, o.as, GAP)) {
            Object.assign(this.need(doc, id), p)
            log.push({ id, text: `~ ${id}: moved to ${p.x},${p.y}` })
          }
          break
        }
        case 'order': {
          const some = doc.items.filter((i) => o.ids.includes(i.id))
          const rest = doc.items.filter((i) => !o.ids.includes(i.id))
          doc.items = o.to === 'front' ? [...rest, ...some] : [...some, ...rest]
          if (some.length) log.push({ id: some[0].id, text: `~ ${some.map((i) => i.id).join(', ')}: sent to ${o.to}` })
          break
        }
        case 'design':
          design = o.css
          log.push({ id: 'design', text: '~ design changed', content: true })
      }
    }
    if (by === 'agent') this.guard(log.filter((l) => l.content).map((l) => l.id))
    for (const id of tether(before.doc, doc)) log.push({ id, text: `- ${id}` })
    if (!log.length) return []
    this.remember(before)
    this.become({ doc, html }, by, log)
    // A new frame that takes an old name starts with nothing in it.
    const stale = reborn.filter((id) => this.lives[id])
    if (stale.length) this.hearLive(Object.fromEntries(stale.map((id) => [id, { set: {}, kept: {}, out: {} }])), '')
    if (design !== undefined) this.store.setDesign(this.project, design, this)
    this.commit(before, by, log)
    this.told()
    return [...new Set(log.map((l) => l.id))]
  }

  /** The place and size a new item would get, without making it. */
  guess(item: Partial<Item> & Pick<Item, 'id' | 'type'>, near: string | undefined, before: Item[], html = ''): Item {
    const full = { title: '', x: 0, y: 0, ...DEFAULT[item.type], ...item } as Item
    const doc = { ...this.snap.doc, items: [...this.snap.doc.items, ...before] }
    return item.x === undefined ? { ...full, ...this.spot(doc, full, doc.items.some((o) => o.id === near) ? near : undefined, before, LIVE.test(html) ? WIRED : GAP) } : full
  }
  /** Shown while it is being written. Nothing is saved. */
  pushDraft(draft: Draft) {
    for (const l of this.listeners) l({ draft })
  }

  /** What everything here is called, by id. */
  names = () => new Map(this.snap.doc.items.filter((i) => i.type !== 'mark' && i.type !== 'ink').map((i) => [i.id, linkName(i)]))

  /** Take on a new state. Links to anything it renames follow, here and on other canvases, and none is taken over by a new thing with an old name. */
  private become(next: Snap, by: By, log: Omit<Entry, 'rev' | 'by' | 'at'>[] = [], pin = true) {
    const old = this.store.links(this)
    // In order, because the first of two things with one name is the one a link finds.
    const was = JSON.stringify([...this.names()])
    this.snap = next
    this.followed = 0
    if (was === JSON.stringify([...this.names()])) return
    this.quiet = log
    try {
      this.followed = this.store.hold(old, by, { home: this, pin })
    } finally {
      this.quiet = null
    }
  }
  /** How many places the last change renamed a link in. */
  followed = 0
  private quiet: Omit<Entry, 'rev' | 'by' | 'at'>[] | null = null

  /** Give links new words. Not a step to undo here: earlier steps get the new words too, so undo never breaks a link. */
  relink(map: Relink, by: By, only?: Set<string>) {
    if (!this.quiet) try { this.refresh() } catch { return 0 } // not over a change someone made in its file
    const before = this.snap
    const [next, ids] = relinked(before, map, only)
    if (!ids.length) return 0
    this.snap = next
    const lines = ids.map((id) => ({ id, text: `~ ${id}: links follow a new name, ${[...map.values()].slice(0, 3).map((n) => `[[${n.to}]]`).join(', ')}` }))
    if (this.quiet) this.quiet.push(...lines)
    else {
      this.past = this.past.map((s) => relinked(s, map)[0])
      this.future = this.future.map((s) => relinked(s, map)[0])
      this.commit(before, by, lines)
    }
    return ids.length
  }

  /** Open space for a block of things, beside something or under everything. */
  place(size: { w: number; h: number }, near?: string) {
    return this.spot(this.snap.doc, { ...size, type: 'section' } as Item, near, [])
  }

  /** Details that arrive late, like a link's title. Not a change worth undoing. */
  fill(id: string, props: Partial<Item>) {
    if (this.dead) return
    this.refresh()
    if (!Object.keys(props).length || !this.snap.doc.items.some((i) => i.id === id)) return
    const before = this.snap
    const doc = structuredClone(before.doc)
    Object.assign(doc.items.find((i) => i.id === id)!, props)
    this.snap = { ...before, doc }
    this.shade(before)
    this.save()
    this.push('user', [])
  }

  /** New things go beside what they relate to, or in a row under everything else. */
  private spot(doc: Doc, item: Item, near: string | undefined, batch: Item[], gap = GAP) {
    const small = item.type === 'note' || item.type === 'text'
    if (near) {
      const it = this.need(doc, near)
      const holds = (s: Item) => s.type === 'section' && s !== it && it.x >= s.x && it.y >= s.y && it.x + it.w <= s.x + s.w && it.y + it.h <= s.y + s.h
      // A whole diagram goes beside the section, not into it.
      const n = item.type === 'section' ? (doc.items.filter(holds).sort((a, b) => b.w * b.h - a.w * a.h)[0] ?? it) : it
      // To the right if there is room, or below when right would end up far away.
      const slide = (down: boolean) => {
        const at = { x: down ? n.x : n.x + n.w + gap, y: down ? n.y + n.h + gap : n.y, w: item.w, h: item.h }
        const from = down ? at.y : at.x
        for (let i = 0; i < 200; i++) {
          const hit = doc.items.find((o) => o.type !== 'mark' && o !== n && !holds(o) && hits(o, at, 20))
          if (!hit) break
          if (down) at.y = hit.y + hit.h + gap
          else at.x = hit.x + hit.w + gap
        }
        return { at: { x: at.x, y: at.y }, far: (down ? at.y : at.x) - from }
      }
      const [right, below] = [slide(false), slide(true)]
      // What a heading is about goes under it.
      if (n.type === 'text' && !small && below.far < 900) return below.at
      return right.far > 900 && below.far < right.far ? below.at : right.at
    }
    const things = doc.items.filter((i) => i.type !== 'mark')
    if (!things.length) return { x: 0, y: 0 }
    const last = batch.at(-1)
    const left = Math.min(...things.map((i) => i.x))
    if (last) {
      const row = batch.filter((b) => b.y === last.y)
      const x = last.x + last.w + gap
      if (x + item.w - row[0].x <= 4400) return { x, y: last.y }
    }
    return { x: left, y: Math.max(...things.map((i) => i.y + i.h)) + (small ? GAP : GAP * 1.5) }
  }

  /** Refuse to overwrite something the user edited that the agent has not seen. */
  private guard(ids: string[]) {
    const clash = this.unseen().filter((e) => e.content && ids.includes(e.id))
    if (!clash.length) return
    const news = this.news()
    throw new Oops(`Not applied. ${clash.every((e) => e.by === 'user') ? 'The user' : 'Someone'} edited this after you last looked.\n${news}\nRead it again, keep their change, and resend.`)
  }

  measure(id: string, h: number, w?: number) {
    this.measureAll([{ id, h, w }])
  }
  /** What the browser measured, all at once: a new diagram measures every box, and each save sends the whole canvas. */
  measureAll(list: { id: string; h: number; w?: number }[]) {
    this.alive()
    const before = this.snap
    const doc = structuredClone(before.doc)
    const grown = list.map((m) => this.fit(doc, m.id, m.h, m.w))
    if (!grown.some(Boolean)) return
    if (grown.includes('pushed')) tether(before.doc, doc, false)
    this.snap = { ...before, doc }
    this.save()
    this.push('user', [])
  }
  /** Give one thing its measured size, and push down whatever it now covers. */
  private fit(doc: Doc, id: string, h: number, w?: number): 'grown' | 'pushed' | undefined {
    const me = doc.items.find((i) => i.id === id)
    if (!me) return
    if (me.type === 'shape' && h > me.h && h < 4000) {
      // Shapes only ever grow, to fit their text.
      me.h = Math.ceil(h)
      return 'grown'
    }
    if (me.type === 'text' && w && Number.isFinite(w) && Number.isFinite(h) && (Math.abs(w - me.w) > 2 || Math.abs(h - me.h) > 2)) {
      Object.assign(me, { w: Math.ceil(w), h: Math.ceil(h) })
      return 'grown'
    }
    // Older slides were saved as if their height could follow the content. They stay slides.
    if (!me.auto || !Number.isFinite(h) || slides(doc.items).includes(me)) return
    h = Math.max(me.type === 'html' ? 80 : 20, Math.min(me.type === 'html' ? 12000 : 100_000, Math.round(h)))
    if (Math.abs(me.h - h) < 3) return
    const clear = doc.items.filter((o) => o !== me && !hits(me, o)).map((o) => o.id)
    me.h = h
    const queue = [me]
    for (let n = 0; queue.length && n < 300; n++) {
      const top = queue.shift()!
      for (const o of doc.items)
        if (o !== top && o !== me && o.type !== 'section' && !loose(o) && clear.includes(o.id) && o.y > top.y && hits(top, o)) {
          o.y = top.y + top.h + GAP
          queue.push(o)
        }
    }
    return 'pushed'
  }

  /** The steps up to here lead to another canvas than this one. */
  forget() {
    this.past = []
    this.future = []
  }
  /** Bring back what one step took away, with everything that came after it still there. */
  regain(gone: Snap, had: Snap, why: string) {
    this.alive()
    this.revert(carry(this.snap, gone, had), why)
  }

  /** Take back everything since a moment, as one step that can itself be undone. */
  revert(to: Snap, why = 'The user took back everything you did in your last turn') {
    const before = this.snap
    this.remember(before)
    this.become(to, 'user', [], false)
    this.commit(before, 'user', [{ id: 'canvas', text: why, content: true }])
    this.told()
  }

  undo = () => this.travel(this.past, this.future, 'undo')
  redo = () => this.travel(this.future, this.past, 'redo')

  private travel(from: Snap[], to: Snap[], word: string) {
    this.alive()
    const last = from.pop()
    if (!last) return
    const before = this.snap
    to.push(before)
    // Going back a step puts the old words back by itself. Only names are followed.
    this.become(last, 'user', [], false)
    const list = changed(before, this.snap)
    this.commit(before, 'user', list.length ? list.map(([sign, id]) => ({ id, text: `${word}: ${sign} ${id}`, content: true })) : [{ id: 'canvas', text: word }])
    this.told()
  }

  // ---------- what the agent hears ----------

  private unseen = () => {
    const me = agentOf.getStore()
    const seen = (me ? this.seenBy.get(me) : undefined) ?? this.side.seen
    return this.side.log.filter((e) => e.rev > seen && (e.by === 'user' || (me && e.who && e.who !== me)))
  }

  news() {
    const n = this.unseen()
    const me = agentOf.getStore()
    if (me) this.seenBy.set(me, this.side.rev)
    if (this.side.seen !== this.side.rev) {
      this.side.seen = this.side.rev
      this.saveSide()
    }
    if (!n.length) return ''
    // Ten nudges of the same box are one piece of news.
    const last = new Map<string, string>()
    for (const e of n) {
      const line = e.by === 'user' ? e.text : `another agent: ${e.text}`
      const key = line.replace(/(moved to|resized to) \S+/g, '$1')
      last.delete(key)
      last.set(key, line)
    }
    const lines = [...last.values()]
    const more = lines.length - 24 // after a big edit, reading the canvas says it in fewer words
    return `${n.every((e) => e.by === 'user') ? 'The user changed' : 'Changed since you looked'}:\n${more > 0 ? `  ${more} earlier changes, read the canvas to see them\n` : ''}${lines.slice(-24).map((t) => `  ${t}`).join('\n')}`
  }

  /** What the user asked for by pinning notes to things. */
  marks(ids?: string[]) {
    const { doc } = this.snap
    const list = doc.items.filter((i) => i.type === 'mark' && (!ids || ids.includes(i.id)))
    return list.length ? `Marks from the user. Each asks for one change, right where it is pinned. Make the change, then delete the mark (edit, delete: true) so the user sees it is done:\n${list.map((m) => `  ${markLine(doc, m)}`).join('\n')}` : ''
  }

  outline() {
    const d = this.snap.doc
    const items = d.items.filter((i) => i.type !== 'mark')
    if (items.length > 60) return this.overview(items)
    const line = (i: Item) =>
      `${i.id} ${i.shape ?? i.type}${i.color ? ` ${i.color}` : ''} @${i.x},${i.y} ${i.w}x${i.h}${i.title ? ` "${i.title}"` : ''}${i.text ? ` ${JSON.stringify(i.text.slice(0, 160))}` : ''}${i.src && /^https?:/.test(i.src) ? ` ${i.src}` : ''}${i.type === 'html' ? ` ${this.snap.html[i.id].length} chars` : ''}`
    return [
      `${this.name}: ${items.length} items`,
      ...items.map(line),
      ...(d.arrows.length ? [`arrows: ${d.arrows.map((a) => `${arrowName(a)}${a.label ? `: ${a.label}` : ''}`).join('; ')}`] : []),
      ...[tellValues(d, this.lives)].filter(Boolean),
      ...(this.marks() ? [this.marks()] : []),
    ].join('\n')
  }

  /** A big canvas as a map: what is where, by name. The details are one read away. */
  private overview(items: Item[]) {
    const short = (i: Item) => (nameOf(i).length > 34 ? `${nameOf(i).slice(0, 33)}…` : nameOf(i))
    const names = (list: Item[]) => list.slice(0, 14).map((i) => (i.type === 'shape' ? short(i) : `${i.id} (${i.type})`)).join(', ') + (list.length > 14 ? ` and ${list.length - 14} more` : '')
    const at = (i: { x: number; y: number; w: number; h: number }) => `@${i.x},${i.y} ${i.w}x${i.h}`
    return [
      `${this.name}: ${items.length} items, ${this.snap.doc.arrows.length} arrows. This is a map of it. read(ids: ["a-section-id"]) lists what is inside: ids, sizes and arrows.`,
      ...areas(items).flatMap((a) => [
        `# ${a.name || 'Other'}${a.id ? ` (${a.id})` : ''} ${at(a)}`,
        ...a.sections.map((s) => `  ${s.id} "${s.title}" ${at(s)}: ${names(items.filter((i) => i !== s && i.type !== 'section' && inside(s, i)))}`),
        ...(a.rest.length ? [`  outside sections: ${names(a.rest)}`] : []),
      ]),
      ...[tellValues(this.snap.doc, this.lives, undefined, 500)].filter(Boolean),
      ...(this.marks() ? [this.marks()] : []),
    ].join('\n')
  }

  /** Everything in a section, with the arrows that touch it. */
  within(s: Item) {
    const d = this.snap.doc
    const mine = d.items.filter((i) => i !== s && i.type !== 'mark' && inside(s, i))
    const ids = new Set(mine.map((i) => i.id))
    return [
      ...mine.map((i) => `${i.id} ${i.shape ?? i.type}${i.color ? ` ${i.color}` : ''} @${i.x},${i.y} ${i.w}x${i.h} ${JSON.stringify((i.text || i.title || '').slice(0, 200))}`),
      `arrows: ${d.arrows.filter((a) => ids.has(a.from as string) || ids.has(a.to as string)).map((a) => `${arrowName(a)}${a.label ? `: ${a.label}` : ''}`).join('; ') || 'none'}`,
    ].join('\n')
  }

  /** Things that lie on top of each other, which nobody wants and a picture costs far more to show. */
  clashes(ids: string[]) {
    const items = this.snap.doc.items.filter((i) => i.type !== 'section' && !loose(i))
    return items.flatMap((a, n) => items.slice(n + 1).filter((b) => (ids.includes(a.id) || ids.includes(b.id)) && hits(a, b, -6)).map((b) => `${a.id} and ${b.id}`))
  }
  report(ids?: string[]) {
    const p = [...this.problems].filter(([id]) => (!ids || ids.includes(id)) && this.snap.html[id] !== undefined)
    return p.length ? `Problems seen in the browser:\n${p.map(([id, t]) => `  ${id}: ${t}`).join('\n')}` : ''
  }

  async wait(seconds: number, signal: AbortSignal) {
    if (this.unseen().length || seconds <= 0) return
    await new Promise<void>((done) => {
      const end = () => {
        clearTimeout(timer)
        this.waiters.delete(end)
        done()
      }
      const timer = setTimeout(end, seconds * 1000)
      this.waiters.add(end)
      signal.addEventListener('abort', end)
    })
  }
}

export class Store {
  readonly dir: string
  private boards = new Map<string, Board>()

  constructor(dir: string) {
    this.dir = dir
    fs.mkdirSync(dir, { recursive: true })
  }

  /** Where a canvas is kept. Its versions are inside it, so they are renamed, moved and deleted with it. */
  folder = (project: string, canvas: string) => {
    const v = versionOf(canvas)
    return v ? path.join(this.dir, project, v.base, '.versions', v.n) : path.join(this.dir, project, canvas)
  }
  private numbers(project: string, canvas: string) {
    try {
      return fs.readdirSync(path.join(this.folder(project, baseOf(canvas)), '.versions')).filter((n) => versionOf(`x~${n}`) && fs.existsSync(path.join(this.folder(project, `${baseOf(canvas)}~${n}`), 'canvas.json'))).sort((a, b) => +a - +b)
    } catch {
      return []
    }
  }
  /** The other versions of a canvas that can be opened. */
  versions = (project: string, canvas: string) => this.numbers(project, canvas).flatMap((n) => { try { return [this.open(project, `${baseOf(canvas)}~${n}`)] } catch { return [] } })
  /** What a page needs to know about them. before: what a version took the place of. */
  family(project: string, canvas: string): { versions: Version[]; before?: Version } {
    const list = this.versions(project, canvas)
    if (!list.length) return { versions: [] }
    const about = (b: Board): Version => ({ canvas: b.canvas, name: b.side.try?.name ?? 'Original', busy: b.side.chats.some((c) => c.busy) })
    const old = list.find((b) => b.side.try?.old)
    const rest = list.filter((b) => b !== old)
    return { versions: rest.length ? [{ ...about(this.open(project, baseOf(canvas))), name: 'Original' }, ...rest.map(about)] : [], ...(old && { before: about(old) }) }
  }
  /** Pages on the other versions show what is new here, such as an agent that is done. */
  tell(b: Board) {
    for (const o of [...this.boards.values()]) if (o !== b && o.project === b.project && o.base === b.base && o.listeners.size) o.push('user', [])
  }
  /** A new version of a canvas, holding what it is given. */
  branch(from: Board, snap: Snap, name: string): Board {
    const last = Math.max(1, ...this.numbers(from.project, from.canvas).map(Number))
    const canvas = `${from.base}~${last + 1}`
    const own = path.join(from.dir, 'design.css')
    const b = new Board(this, from.project, canvas)
    b.side.try = { name }
    if (fs.existsSync(own)) writeSafe(path.join(b.dir, 'design.css'), fs.readFileSync(own, 'utf8'))
    b.settleIn(snap, from.lives)
    if (b.unsaved) throw new Oops(`The copy could not be saved: ${b.unsaved}`)
    this.boards.set(b.name, b)
    return b
  }

  names() {
    // A Mac may list a name with its accents apart. Use the joined one wherever it opens the same folder.
    const whole = (d: string, name: string) => (fs.existsSync(path.join(d, name.normalize('NFC'))) ? name.normalize('NFC') : name)
    const dirs = (d: string) => fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => whole(d, e.name)).filter(SLUG.test).sort()
    return dirs(this.dir).map((project) => ({ project, canvases: dirs(path.join(this.dir, project)).filter((c) => fs.existsSync(path.join(this.dir, project, c, 'canvas.json'))) }))
  }

  /** Everything the home page shows: names, dates and a sketch of each canvas. */
  tree = (): Tree => this.names().map(({ project, canvases }) => ({ project, look: this.look(project), ordered: this.order(project).length > 0, canvases: this.sorted(project, canvases).map((name) => {
    try {
      this.get(project, name)
      return this.small(project, name)
    } catch (e) {
      return { name, at: 0, news: 0, count: 0, mini: [], lines: [], parts: [], last: '', busy: false, marks: 0, broken: (e as Error).message }
    }
  }) }))
  /** The order people gave the canvases of a project. A plain file, like the rest. */
  order(project: string): string[] {
    try {
      const list = JSON.parse(fs.readFileSync(path.join(this.dir, project, 'book.json'), 'utf8')).order
      return Array.isArray(list) ? list.map(String) : []
    } catch {
      return []
    }
  }
  private sorted(project: string, canvases: string[]) {
    const order = this.order(project)
    const at = (c: string) => (order.includes(c) ? order.indexOf(c) : order.length)
    return canvases.toSorted((a, b) => at(a) - at(b))
  }
  setOrder(project: string, order: unknown) {
    const have = this.names().find((t) => t.project === project)?.canvases
    if (!have || !Array.isArray(order)) throw new Oops(`no project "${project}"`)
    writeSafe(path.join(this.dir, project, 'book.json'), JSON.stringify({ order: order.filter((c) => have.includes(c)) }, null, 1))
  }

  /** One canvas in small, for a card that links to it. */
  sketch = (project: string, name: string): Sketch => ({ ...this.small(project, name), project, look: this.look(project) })

  private look(project: string) {
    const css = this.design(project)
    // It colors the app's own page, so it may not ask for a picture from somewhere.
    const token = (k: string) => css.match(new RegExp(`--${k}:\\s*([^;]+);`))?.[1].trim().replace(/^.*(url|image|src|\\).*$/is, '') ?? ''
    return { bg: token('bg'), fg: token('fg'), accent: token('accent') }
  }
  private small(project: string, name: string): Tree[number]['canvases'][number] {
    const b = this.open(project, name)
    const items = b.snap.doc.items.filter((i) => i.type !== 'mark')
    const at = b.side.log.at(-1)?.at ?? fs.statSync(path.join(this.folder(project, name), 'canvas.json')).mtimeMs
    const parts = areas(items).flatMap((a): { id: string; name: string; x: number; y: number; w: number; h: number }[] => (a.name ? [a] : a.sections.map((s) => ({ ...s, name: s.title })))).filter((a) => a.name)
    const mid = new Map(items.map((i) => [i.id, [i.x + i.w / 2, i.y + i.h / 2]]))
    const lines = b.snap.doc.arrows.slice(0, 400).flatMap((a) => (typeof a.from === 'string' && typeof a.to === 'string' && mid.has(a.from) && mid.has(a.to) ? [[...mid.get(a.from)!, ...mid.get(a.to)!].map(Math.round)] : []))
    // What was last said here, so you remember what this was about.
    const last = b.side.chats[0]?.msgs.findLast((m) => m.role === 'user')?.text ?? ''
    return {
      name, at, news: b.side.log.findLast((l) => l.by === 'agent')?.at ?? 0, count: items.length, parts: parts.slice(0, 12).map(({ id, name, x, y, w, h }) => ({ id, name, x, y, w, h })), lines, last: last.slice(0, 140), busy: [b, ...this.versions(project, name)].some((x) => x.side.chats.some((c) => c.busy)), marks: b.snap.doc.items.length - items.length,
      mini: items.slice(0, 500).map(mini),
    }
  }

  private web = new Web()
  /** Every link in every canvas. Only canvases that changed since last time are read again. */
  links = (from?: { project: string; canvas: string }) => {
    if (!from || !versionOf(from.canvas)) return this.web.read(this.all())
    const key = `${from.project}/${from.canvas}`
    return (this.webs.get(key) ?? this.webs.set(key, new Web()).get(key)!).read(this.all(from))
  }
  private webs = new Map<string, Web>()
  /** Every canvas that can be read, as it was last read. One that needs repair does not hold up the others. */
  all = (from?: { project: string; canvas: string }) => {
    // Seen from a version, it stands where its canvas is. Nothing else sees versions, or every name would be there twice.
    const v = from && versionOf(from.canvas) ? from : undefined
    return this.names().flatMap(({ project, canvases }) => canvases.flatMap((canvas) => { try { return [this.open(project, v?.project === project && baseOf(v.canvas) === canvas ? v.canvas : canvas)] } catch { return [] } }))
  }
  private broken = new Map<string, { at: string; why: Error }>()
  private open(project: string, canvas: string): Board {
    const key = `${project}/${canvas}`
    const have = this.boards.get(key)
    if (have) return have
    const at = stamp(path.join(this.folder(project, canvas), 'canvas.json'))
    const was = this.broken.get(key)
    if (was?.at === at) throw was.why
    try {
      const b = new Board(this, project, canvas)
      this.boards.set(key, b)
      this.broken.delete(key)
      return b
    } catch (e) {
      this.broken.set(key, { at, why: e as Error })
      throw e
    }
  }

  /** Where [[target]] leads, seen from one canvas. */
  resolve(project: string, canvas: string, target: string): Ref | null {
    return this.links({ project, canvas }).go(target, { project, canvas })
  }

  /** Where each link written on a canvas leads, or null for a name nothing has yet. */
  leads = (project: string, canvas: string) => Object.fromEntries(this.links({ project, canvas }).all.filter((l) => l.project === project && l.canvas === canvas).map((l) => [l.target, l.to]))

  /** For each item on a canvas, everything anywhere that links to it with [[ ]]. Links to the canvas itself are under ''. */
  backlinks(project: string, canvas: string): Record<string, Ref[]> {
    return Object.fromEntries([...(this.links({ project, canvas }).back.get(`${project}/${canvas}`) ?? [])].map(([id, list]) => [id, list.filter((l, n) => list.findIndex((o) => o.id === l.id && o.project === l.project && o.canvas === l.canvas) === n).map(({ project, canvas, id, name }) => ({ project, canvas, id, name }))]))
  }

  /**
   * A link never changes where it leads unless someone changes the link. Names do change: things are renamed, or something
   * new takes a name that was already in use. This compares every link with where it led before, and gives it new words
   * where the old ones would now lead elsewhere. Returns how many places changed.
   * `moved` says where a place is now. Without `pin`, only renamed things are followed.
   */
  hold(old: Links, by: By, { home, pin = true, moved = (p) => p }: { home?: Board; pin?: boolean; moved?: <T extends Place>(p: T) => T } = {}): number {
    let count = 0
    // A changed link can sit in the first line of a note, which renames that note too.
    for (let round = 0; round < 4; round++) {
      const now = this.links(home)
      if (now === old) break
      const names = new Map(this.all(home).map((b) => [b.name, b.names()]))
      const edits = new Map<Board, { map: Relink; ids: Set<string> }>()
      for (const l of old.all) {
        if (!l.to) continue
        const here = moved(l)
        const place = names.get(`${moved(l.to).project}/${moved(l.to).canvas}`)
        const name = l.to.id ? place?.get(l.to.id) : moved(l.to).canvas
        // What it led to is gone. Its words stay, so it works again when that comes back.
        if (!place || name === undefined || !names.has(`${here.project}/${here.canvas}`)) continue
        if (!pin && name === l.to.name) continue
        const next = keep(l.target, l.to, { ...moved(l.to), name }, here, now.go)
        if (!next) continue
        const from = this.open(here.project, here.canvas)
        if (home && home.base !== home.canvas && from !== home) continue // a version changes nothing but itself
        const e = edits.get(from) ?? edits.set(from, { map: new Map(), ids: new Set() }).get(from)!
        e.map.set(l.target, next)
        e.ids.add(l.id)
      }
      if (!edits.size) break
      old = now
      moved = (p) => p
      for (const [board, e] of edits) count += board.relink(e.map, by, board === home ? e.ids : undefined)
    }
    return count
  }

  /** Read the files nothing has read yet, so search can see inside them. */
  async index() {
    for (const b of this.all()) for (const i of b.snap.doc.items) if (i.src && !/^https?:/.test(i.src)) await cachedText(this.assets(b.project), i.src)
  }

  /** Find words anywhere: in every canvas, box, note, frame and thread title. */
  search(q: string, only?: Place) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return []
    const out: { project: string; canvas: string; id: string; text: string; type: string; area?: string }[] = []
    for (const { project, canvas, snap: { doc, html } } of this.all()) {
        if (only && (project !== only.project || canvas !== only.canvas)) continue
        const parts = areas(doc.items)
        const sections = doc.items.filter((i) => i.type === 'section')
        const inFile = (i: Item) => {
          const kept = i.src && path.join(this.assets(project), '.text', `${path.basename(i.src)}.txt`)
          return kept && fs.existsSync(kept) ? fs.readFileSync(kept, 'utf8').slice(0, 200_000) : ''
        }
        let n = 0
        for (const i of doc.items) {
          const text = [i.title, i.text, i.meta?.title, html[i.id]?.replace(/<(script|style)\b[\s\S]*?<\/\1>|<[^>]*>/gi, ' '), inFile(i)].filter(Boolean).join(' ').replace(/\s+/g, ' ')
          const low = text.toLowerCase()
          if (!text || !words.every((w) => low.includes(w))) continue
          const at = Math.max(0, low.indexOf(words[0]) - 24)
          const home = sections.find((s) => s !== i && inside(s, i)) ?? i
          out.push({ project, canvas, id: i.id, type: i.shape ?? i.type, text: `${at ? '…' : ''}${text.slice(at, at + 90)}`, area: home !== i ? home.title : parts.find((p) => p.rest.includes(i))?.name || undefined })
          if (++n >= (only ? 80 : 12)) break
        }
    }
    return out.slice(0, 80)
  }

  private under = (project: string, canvas?: string) => [...this.boards].filter(([k]) => (canvas ? k === `${project}/${canvas}` || k.startsWith(`${project}/${canvas}~`) : k.startsWith(`${project}/`)))
  private idle(project: string, canvas?: string) {
    if (this.under(project, canvas).some(([, b]) => b.side.chats.some((c) => c.busy))) throw new Oops('The agent is working there. Stop it or wait for it to finish first.')
  }
  /** Its folder is somewhere else now. An agent in the middle of a reply must not bring the old one back. */
  private release(project: string, canvas?: string) {
    for (const [k, b] of this.under(project, canvas)) b.close(), this.boards.delete(k)
  }

  rename(project: string, canvas: string | undefined, to: string) {
    if (!SLUG.test(project) || (canvas !== undefined && !SLUG.test(canvas)) || !SLUG.test(to) || to === 'assets') throw new Oops('Use letters, numbers and dashes in the name.')
    const from = canvas ? path.join(this.dir, project, canvas) : path.join(this.dir, project)
    const target = canvas ? path.join(this.dir, project, to) : path.join(this.dir, to)
    if (!fs.existsSync(from)) throw new Oops('That no longer exists.')
    if (fs.existsSync(target)) throw new Oops(`"${to}" already exists.`)
    this.idle(project, canvas)
    const old = this.links()
    const order = canvas ? this.order(project) : []
    fs.renameSync(from, target)
    if (order.length) this.setOrder(project, order.map((c) => (c === canvas ? to : c)))
    this.release(project, canvas)
    // Links that named the old place name the new one.
    this.hold(old, 'user', { moved: (p) => (p.project !== project || (canvas && p.canvas !== canvas) ? p : canvas ? { ...p, canvas: to } : { ...p, project: to }) })
  }

  /** Takes in a project made in another folder, under a name nothing here has. Its own links follow. */
  adopt(from: Store, project: string) {
    let to = project
    for (let n = 2; fs.existsSync(path.join(this.dir, to)); n++) to = `${project}-${n}`
    if (to !== project) from.rename(project, undefined, to)
    const old = this.links()
    fs.renameSync(path.join(from.dir, to), path.join(this.dir, to))
    this.hold(old, 'user')
    return to
  }

  assets(project: string) {
    if (!SLUG.test(project)) throw new Oops('bad project name')
    if (!fs.existsSync(path.join(this.dir, project))) throw new Oops(`no project "${project}"`)
    return path.join(this.dir, project, 'assets')
  }

  get(project: string, canvas: string, create = false): Board {
    if (!SLUG.test(project) || !(SLUG.test(canvas) || versionOf(canvas)) || canvas === 'assets') throw new Oops(`bad canvas "${project}/${canvas}". Use project/canvas with lowercase letters, numbers and dashes`)
    const key = `${project}/${canvas}`
    let b = this.boards.get(key)
    try {
      b?.refresh()
    } catch (e) {
      if (!b!.dead) throw e
      this.boards.delete(key)
      b = undefined
    }
    if (b) return b
    if (fs.existsSync(path.join(this.folder(project, canvas), 'canvas.json'))) return this.open(project, canvas)
    if (!create || versionOf(canvas)) throw new Oops(`no canvas "${key}"`)
    // A new canvas can have a name that links already use for something else.
    const old = this.links()
    // New projects start with the house look.
    if (!fs.existsSync(path.join(this.dir, project))) writeSafe(path.join(this.dir, project, 'design.css'), PRESETS.Dither)
    b = new Board(this, project, canvas)
    b.save()
    this.boards.set(key, b)
    if (old.all.length) this.hold(old, 'user')
    return b
  }

  /** Deleting moves the folder to .trash, so nothing is lost by a slip. */
  trash(project: string, canvas?: string) {
    if (!SLUG.test(project) || (canvas !== undefined && !SLUG.test(canvas) && !versionOf(canvas))) throw new Oops('That cannot be deleted.')
    const from = canvas ? this.folder(project, canvas) : path.join(this.dir, project)
    if (!fs.existsSync(from)) throw new Oops('That no longer exists.')
    this.idle(project, canvas)
    const token = `${Date.now()}-${project}${canvas ? `-${canvas.replace('~', '-version-')}` : ''}`
    const to = path.join(this.dir, '.trash', token)
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.renameSync(from, to)
    this.release(project, canvas)
    return token
  }
  restore(token: string, project: string, canvas?: string) {
    if (!/^\d+-[\p{L}\p{N}\p{M}-]+$/u.test(token) || !SLUG.test(project) || (canvas && !SLUG.test(canvas) && !versionOf(canvas))) throw new Oops('That cannot be restored.')
    const from = path.join(this.dir, '.trash', token)
    const to = canvas ? this.folder(project, canvas) : path.join(this.dir, project)
    if (canvas && versionOf(canvas) && !fs.existsSync(this.folder(project, baseOf(canvas)))) throw new Oops('The canvas it belongs to no longer exists.')
    if (!fs.existsSync(from)) throw new Oops('That is no longer in the trash.')
    if (fs.existsSync(to)) throw new Oops(`"${canvas ?? project}" already exists.`)
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.renameSync(from, to)
  }

  /** What agents should remember about a project: decisions, not a diary. A plain file anyone can edit. */
  notes(project: string) {
    const f = path.join(this.dir, project, 'notes.md')
    return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim() : ''
  }
  setNotes(project: string, text: string) {
    if (!fs.existsSync(path.join(this.dir, project))) throw new Oops(`no project "${project}"`)
    writeSafe(path.join(this.dir, project, 'notes.md'), text.trim() + '\n')
    for (const b of this.boards.values()) if (b.project === project) b.push('user', [])
  }
  remember(project: string, text: string) {
    const line = `- ${new Date().toLocaleDateString('sv')}: ${text.replace(/\s+/g, ' ').trim().slice(0, 240)}`
    const now = this.notes(project)
    if (now.length + line.length > NOTES) throw new Oops(`The project notes are full. Drop what no longer holds with edit(forget: "words from the line"), then add this.\n${now}`)
    this.setNotes(project, `${now}\n${line}`)
  }
  forget(project: string, words: string) {
    const lines = this.notes(project).split('\n')
    const hit = lines.filter((l) => l.toLowerCase().includes(words.toLowerCase().trim()))
    if (hit.length !== 1) throw new Oops(`"${words}" must match exactly one line of the notes, it matches ${hit.length}.`)
    this.setNotes(project, lines.filter((l) => l !== hit[0]).join('\n'))
  }

  /** A version can have its own look, so trying one out changes no other canvas. */
  design(project: string, canvas = '') {
    const own = versionOf(canvas) && path.join(this.folder(project, canvas), 'design.css')
    const f = own && fs.existsSync(own) ? own : path.join(this.dir, project, 'design.css')
    return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : PRESETS.Plain
  }
  setDesign(project: string, css: string, from: Board) {
    if (versionOf(from.canvas)) return writeSafe(path.join(from.dir, 'design.css'), css)
    writeSafe(path.join(this.dir, project, 'design.css'), css)
    for (const b of this.boards.values()) if (b !== from && b.project === project) b.push('user', [])
  }
}

// Versions: copies of a canvas to try something else in. The chat goes with the canvas, so what was said and what is there always match.
import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync, gzip } from 'node:zlib'
import { agentOf, Oops, type Board, type Snap } from './store.ts'
import type { Chat, Msg } from './types.ts'
import { baseOf } from './names.ts'

const MOMENTS = 40 // on disk, for each canvas
const recent = new WeakMap<Board, Map<string, Snap>>()
const folder = (b: Board) => path.join(b.dir, '.chat', 'was')
const file = (b: Board, id: string) => path.join(folder(b), `${path.basename(id)}.json.gz`)

/** Remember how the canvas was when something was said, so people can go another way from there. */
export function moment(b: Board, id: string) {
  const { snap } = b
  if (!recent.has(b)) recent.set(b, new Map())
  const near = recent.get(b)!
  near.set(id, snap)
  if (near.size > 8) near.delete(near.keys().next().value!)
  gzip(JSON.stringify(snap), (e, data) => {
    if (e || b.dead) return
    // A full disk only loses the way back. The canvas itself is kept elsewhere.
    try {
      fs.mkdirSync(folder(b), { recursive: true })
      fs.writeFileSync(file(b, id), data)
      const all = fs.readdirSync(folder(b)).map((n) => ({ n, at: fs.statSync(path.join(folder(b), n)).mtimeMs })).sort((x, y) => y.at - x.at)
      for (const { n } of all.slice(MOMENTS)) fs.rmSync(path.join(folder(b), n), { force: true })
    } catch {}
  })
}
function at(b: Board, id: string): Snap | undefined {
  const near = recent.get(b)?.get(id)
  if (near) return near
  try {
    const s = JSON.parse(gunzipSync(fs.readFileSync(file(b, id))).toString()) as Snap
    return Array.isArray(s.doc?.items) && Array.isArray(s.doc.arrows) && s.html ? s : undefined
  } catch {}
}

/** The canvas as it was at a message: before something was said, or once a reply was done. As it is now, if that is not known. */
export function snapAt(b: Board, chat: Chat, n: number): Snap {
  const next = chat.msgs[n].role === 'user' ? chat.msgs[n] : chat.msgs.slice(n + 1).find((m) => m.role === 'user')
  return (next && at(b, next.id)) ?? b.snap
}

/** What a thread needs beside its words: pictures that were sent, and how the canvas was. */
export function carryFiles(from: Board, to: Board, chats: Chat[]) {
  const all = chats.flatMap((c) => [...c.msgs, ...(c.queue ?? [])])
  const copy = (name: string) => {
    const [a, b] = [path.join(from.dir, '.chat', name), path.join(to.dir, '.chat', name)]
    if (!fs.existsSync(a) || fs.existsSync(b)) return
    fs.mkdirSync(path.dirname(b), { recursive: true })
    fs.copyFileSync(a, b)
  }
  for (const m of all) for (const p of m.pics ?? []) copy(path.basename(p))
  for (const m of all) copy(path.join('was', `${path.basename(m.id)}.json.gz`))
  const near = recent.get(from)
  if (near) recent.set(to, new Map([...(recent.get(to) ?? []), ...near]))
}

/** Words that name a version. */
export const nameFor = (text: string) => {
  const s = text.replace(/\s+/g, ' ').trim().replace(/^\p{Ll}/u, (c) => c.toUpperCase())
  return s.length > 32 ? `${s.slice(0, 32).replace(/\s+\S*$/, '')}…` : s
}

const quiet = (b: Board) => {
  if (b.side.chats.some((c) => c.busy)) throw new Oops('The agent is still working. Stop it or wait until it is done.')
}
const plain = (c: Chat): Chat => ({ ...c, msgs: c.msgs.map(({ undo, back, ...m }: Msg) => m) })

/**
 * Put a version in the place of the canvas. What was there takes the version's folder, so nothing is lost,
 * and doing this again puts everything back.
 */
export function use(v: Board) {
  const mine = v.side.try
  if (!mine) throw new Oops('This is the canvas itself.')
  const main = v.store.get(v.project, v.base)
  v.refresh()
  quiet(v)
  quiet(main)
  const [a, b] = [{ snap: main.snap, lives: main.lives, css: v.store.design(main.project) }, { snap: v.snap, lives: v.lives, css: v.store.design(v.project, v.canvas) }]
  const coming = v.side.chats.map(plain)
  // The thread it came from is about what was there before, so it goes along with that.
  const from = new Set(mine.old ? mine.brought : coming.map((c) => c.from?.chat))
  const going = main.side.chats.filter((c) => from.has(c.id)).map(plain)
  // Only one canvas can be the one from before. An earlier one goes to the trash.
  if (!mine.old) for (const o of v.store.versions(v.project, v.canvas)) if (o !== v && o.side.try?.old) v.store.trash(o.project, o.canvas)
  carryFiles(main, v, going)
  carryFiles(v, main, coming)
  // The folder that keeps the old one is written first. If the computer stops in between, there are two copies and not none.
  const spare = { chats: v.side.chats, try: v.side.try }
  v.side.chats = going
  v.side.try = { name: mine.name, old: !mine.old, brought: coming.map((c) => c.id) }
  v.shadows.clear()
  v.settleIn(a.snap, a.lives)
  if (v.unsaved) {
    Object.assign(v.side, spare)
    v.settleIn(b.snap, b.lives)
    throw new Oops('This could not be saved, so nothing was changed.')
  }
  main.side.chats = [...coming, ...main.side.chats.filter((c) => !from.has(c.id))]
  main.revert(b.snap, 'The user put another version of this canvas in its place')
  main.forget()
  main.hearLive(b.lives, '')
  if (a.css !== b.css) {
    v.store.setDesign(v.project, a.css, v)
    v.store.setDesign(main.project, b.css, main)
  }
  main.push('user', [])
  v.push('user', [])
  v.store.tell(main)
  return { canvas: main.canvas, chat: coming[0]?.id }
}

/** Put a version away. It goes to the trash, like a canvas. */
export function drop(b: Board, canvas: string) {
  if (baseOf(canvas) !== b.base || canvas === b.base) throw new Oops('That is not a version of this canvas.')
  const name = b.store.get(b.project, canvas).side.try?.name ?? ''
  const token = b.store.trash(b.project, canvas)
  b.store.get(b.project, b.base).push('user', [])
  b.store.tell(b.store.get(b.project, b.base))
  return { token, name }
}
export function bring(b: Board, token: string, canvas: string) {
  b.store.restore(token, b.project, canvas)
  b.store.get(b.project, b.base).push('user', [])
  b.store.tell(b.store.get(b.project, b.base))
}
export function rename(b: Board, name: unknown) {
  if (!b.side.try) throw new Oops('This is the canvas itself.')
  b.side.try.name = nameFor(String(name ?? '')) || b.side.try.name
  b.saveSide()
  b.push('user', [])
  b.store.tell(b)
}

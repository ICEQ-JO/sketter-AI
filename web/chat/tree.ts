// How threads belong together: forks, versions of a message, and ways tried side by side.
import type { Chat } from '../../src/types.ts'
import { when } from './store.ts'

/** The thread and everything it was forked from, nearest first. */
export function line(chats: Chat[], c: Chat) {
  const out = [c]
  for (let p = c.from?.chat; p; p = out.at(-1)!.from?.chat) {
    const up = chats.find((x) => x.id === p)
    if (!up || out.includes(up)) break
    out.push(up)
  }
  return out
}

/** Splits shown in a thread, by the message they follow. '' means before the first one. */
export function splits(chats: Chat[], c: Chat) {
  const out = new Map<string, { ids: string[]; n: number }>()
  const have = new Set(c.msgs.map((m) => m.id))
  const mine = line(chats, c)
  const at = new Map<string, Chat[]>()
  // Newest threads come first in the list, so the versions read in the order they were made.
  for (const x of [...chats].reverse()) if (x.from) {
    const key = x.from.msg
    at.set(key, [...(at.get(key) ?? []), x])
  }
  for (const [msg, forks] of at) {
    // A fork of the very first message shares nothing, so its versions stand at the top on both sides.
    const found = have.has(msg) && forks.some((f) => f.msgs.some((m) => m.id === msg))
    const sources = forks.flatMap((f) => chats.find((x) => x.id === f.from!.chat && x.from?.msg !== msg) ?? [])
    const all = [...new Set([...sources, ...forks])]
    const me = mine.find((x) => all.includes(x))
    // A split before the first message has no id to hang on, so only its own family shows it.
    if (!me || all.length < 2) continue
    const key = found ? msg : ''
    if (!out.has(key)) out.set(key, { ids: all.map((x) => x.id), n: all.indexOf(me) })
  }
  return out
}

export const ways = (chats: Chat[], c?: Chat) => (c?.way ? chats.filter((x) => x.way?.group === c.way!.group).sort((a, b) => a.way!.n - b.way!.n) : [])

export type Family = { key: string; rows: { chat: Chat; depth: number }[]; at: number }
/** A thread with its forks under it. Ways tried together stand together. */
export function families(chats: Chat[]): Family[] {
  const byRoot = new Map<string, Chat[]>()
  for (const c of chats) {
    const root = line(chats, c).at(-1)!
    const key = root.way?.group ?? root.id
    byRoot.set(key, [...(byRoot.get(key) ?? []), c])
  }
  return [...byRoot].map(([key, list]) => {
    const rows: Family['rows'] = []
    const add = (c: Chat, depth: number) => {
      if (rows.some((r) => r.chat === c)) return
      rows.push({ chat: c, depth })
      for (const x of [...list].reverse()) if (x.from?.chat === c.id) add(x, Math.min(depth + 1, 2))
    }
    const roots = list.filter((c) => !list.some((x) => x.id === c.from?.chat))
    roots.sort((a, b) => (a.way?.n ?? 0) - (b.way?.n ?? 0)).forEach((c) => add(c, 0))
    list.forEach((c) => add(c, 0))
    return { key, rows, at: Math.max(...list.map(when)) }
  }).sort((a, b) => b.at - a.at)
}

export function group(f: Family, unseen: (c: Chat) => boolean, open: string | null, now = Date.now()) {
  if (f.rows.some((r) => r.chat.busy)) return 'Working'
  if (f.rows.some((r) => r.chat.held || (r.chat.id !== open && unseen(r.chat)))) return 'Waiting for you'
  const day = new Date(now).setHours(0, 0, 0, 0)
  return f.at >= day ? 'Today' : f.at >= new Date(day - 1).setHours(0, 0, 0, 0) ? 'Yesterday' : 'Earlier'
}
export const GROUPS = ['Working', 'Waiting for you', 'Today', 'Yesterday', 'Earlier']

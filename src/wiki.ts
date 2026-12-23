// [[Links]] between things, as in Obsidian. Shared by the app, the server and agents, so all three agree.
import type { Item } from './types.ts'

export const WIKI = /\[\[([^[\]\n|]+)(?:\|([^[\]\n]+))?\]\]/g

/** What an item is called: its title, else the first line written in it. */
export const linkName = (i: Item) => (i.title || i.text?.split('\n').find((l) => l.trim())?.replace(WIKI, (_, t, l) => l ?? t).replace(/^#+\s*/, '') || i.id).trim().slice(0, 80)

/** The part after #: a page ("p3") or a moment ("1:30"). */
export const spotOf = (s?: string) => (s && /^(p\d+|(\d+:)?\d{1,2}:\d{2})$/.test(s) ? s : undefined)

/** Seconds from "1:30" or "1:02:03". */
export const seconds = (s: string) => s.split(':').reduce((t, n) => t * 60 + +n, 0)

const plain = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

export function findItem(items: Item[], name: string): Item | undefined {
  const n = plain(name)
  const list = items.filter((i) => i.type !== 'mark' && i.type !== 'ink')
  return list.find((i) => i.id.toLowerCase() === n) ?? list.find((i) => plain(linkName(i)) === n) ?? list.find((i) => plain(linkName(i).replace(/\.\w{1,5}$/, '')) === n)
}

/** findItem for many names at once: reads the items once. */
export function finder(items: Item[]): (name: string) => Item | undefined {
  const [ids, names, bare] = [new Map<string, Item>(), new Map<string, Item>(), new Map<string, Item>()]
  const put = (m: Map<string, Item>, k: string, i: Item) => void (m.has(k) || m.set(k, i))
  for (const i of items) {
    if (i.type === 'mark' || i.type === 'ink') continue
    put(ids, i.id.toLowerCase(), i)
    put(names, plain(linkName(i)), i)
    put(bare, plain(linkName(i).replace(/\.\w{1,5}$/, '')), i)
  }
  return (name) => ids.get(plain(name)) ?? names.get(plain(name)) ?? bare.get(plain(name))
}

/** Every link written in an item. A frame is read for its visible words and data-link attributes. */
export function linksIn(i: Item, html?: string): string[] {
  if (i.type === 'mark') return []
  const words = [i.text, html?.replace(/<(script|style)\b[\s\S]*?<\/\1>|<[^>]*>/gi, ' ')].filter(Boolean).join('\n')
  const marked = [...(html ?? '').matchAll(/\bdata-link\s*=\s*"([^"]+)"/g)].map((m) => m[1])
  return [...new Set([...[...words.matchAll(WIKI)].map((m) => m[1].trim()), ...marked])]
}

export type Place = { project: string; canvas: string }
export type Ref = Place & { id?: string; at?: string; name: string }
type Canvas = Place & { items: () => Item[]; find?: (name: string) => Item | undefined }
const findIn = (c: Canvas, name: string) => (c.find ? c.find(name) : findItem(c.items(), name))

/** Where a link leads: here first, then this project, then anywhere. */
export function resolve(target: string, here: Place, all: Canvas[]): Ref | null {
  const cut = target.lastIndexOf('#')
  const [name, tail] = cut > 0 ? [target.slice(0, cut).trim(), target.slice(cut + 1).trim()] : [target.trim(), undefined]
  const at = spotOf(tail)
  const same = (c: Place) => c.project === here.project && c.canvas === here.canvas
  const order = [...all.filter(same), ...all.filter((c) => c.project === here.project && !same(c)), ...all.filter((c) => c.project !== here.project)]
  const canvas = order.find((c) => plain(`${c.project}/${c.canvas}`) === plain(name)) ?? order.find((c) => plain(c.canvas) === plain(name).replace(/ /g, '-'))
  const item = (c: Canvas, n: string): Ref | null => {
    const i = findIn(c, n)
    return i ? { project: c.project, canvas: c.canvas, id: i.id, at, name: linkName(i) } : null
  }
  // canvas#thing
  if (canvas && tail && !at) return item(canvas, tail)
  for (const c of order) {
    const found = item(c, name)
    if (found) return found
    // A canvas of this project comes before a thing in another one.
    if (canvas && c.project === here.project && !order.some((o) => o.project === here.project && findIn(o, name))) break
  }
  return canvas ? { project: canvas.project, canvas: canvas.canvas, name: canvas.canvas } : null
}

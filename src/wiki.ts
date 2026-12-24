// [[Links]] between things, as in Obsidian. Shared by the app, the server and agents, so all three agree.
import { decode, wordsOf } from './html.ts'
import type { Item } from './types.ts'

export const WIKI = /\[\[([^[\]\n|]+)(?:\|([^[\]\n]+))?\]\]/g

/** A name without its file ending. */
export const bare = (s: string) => s.replace(/\.\w{1,5}$/, '')

/** What an item is called: its title, else the first line written in it. */
export const linkName = (i: Item) => (i.title || i.text?.split('\n').find((l) => l.trim())?.replace(WIKI, (_, t, l) => l ?? t).replace(/^#+\s*/, '').replace(/(\*\*|__|\*|`)(\S|\S.*?\S)\1/g, '$2') || i.id).trim().slice(0, 80).trim()

/** The target when a text is one link and nothing else. */
export const lone = (text?: string) => text?.trim().match(/^\[\[([^[\]\n|]+)(?:\|[^[\]\n]+)?\]\]$/)?.[1].trim()

/** The part after #: a page ("p3") or a moment ("1:30"). */
export const spotOf = (s?: string) => (s && /^(p\d+|(\d+:)?\d{1,2}:\d{2})$/.test(s) ? s : undefined)

/** Seconds from "1:30" or "1:02:03". */
export const seconds = (s: string) => s.split(':').reduce((t, n) => t * 60 + +n, 0)

/** Two names are the same when they read the same: big or small letters, curly or straight quotes, bold or not. */
export const plain = (s: string) => s.trim().slice(0, 80).normalize('NFC').toLowerCase().replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"').replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim()

type Book = { find: (name: string) => Item | undefined; names: Set<string> }

/** Finds things by name: what they are called, then without a file ending, then by id. Reads the items once. */
export function finder(items: Item[]): Book {
  const [ids, names, short] = [new Map<string, Item>(), new Map<string, Item>(), new Map<string, Item>()]
  const put = (m: Map<string, Item>, k: string, i: Item) => void (m.has(k) || m.set(k, i))
  for (const i of items) {
    if (i.type === 'mark' || i.type === 'ink') continue
    put(ids, i.id.toLowerCase(), i)
    // A text that is only a link reads like what it leads to. With that name it would lead to itself.
    if (!i.title && lone(i.text)) continue
    put(names, plain(linkName(i)), i)
    put(short, plain(bare(linkName(i))), i)
  }
  return { find: (name) => names.get(plain(name)) ?? short.get(plain(name)) ?? ids.get(plain(name)), names: new Set([...ids.keys(), ...names.keys(), ...short.keys()]) }
}
export const findItem = (items: Item[], name: string) => finder(items).find(name)

/** Every link written in an item. A frame is read for its visible words and data-link attributes. */
export function linksIn(i: Item, html?: string): string[] {
  if (i.type === 'mark') return []
  const words = [i.text, html && wordsOf(html)].filter(Boolean).join('\n')
  const marked = [...(html ?? '').matchAll(/\bdata-link\s*=\s*"([^"]+)"/g)].map((m) => decode(m[1]).trim())
  return [...new Set([...[...words.matchAll(WIKI)].map((m) => m[1].trim()), ...marked])]
}

export type Place = { project: string; canvas: string }
export type Ref = Place & { id?: string; at?: string; name: string; type?: string }
type Canvas = Place & { items: () => Item[]; book?: Book }
export type Go = (target: string, here: Place) => Ref | null

/** Where links lead: this canvas first, then this project, then anywhere. Reads the canvases once, for many links. */
export function resolver(all: Canvas[]): Go {
  type Known = Canvas & { book: Book }
  const [places, things] = [new Map<string, Known[]>(), new Map<string, Known[]>()]
  const put = (m: Map<string, Known[]>, k: string, c: Known) => void (m.get(k)?.push(c) ?? m.set(k, [c]))
  for (const c of all) {
    const known = { ...c, book: c.book ?? finder(c.items()) }
    put(places, c.canvas, known)
    put(places, `${c.project}/${c.canvas}`, known)
    for (const n of known.book.names) put(things, n, known)
  }
  const item = (c: Known | undefined, name: string): Ref | null => {
    const i = c?.book.find(name)
    return i ? { project: c!.project, canvas: c!.canvas, id: i.id, at: undefined, name: linkName(i), type: i.shape ?? i.type } : null
  }
  return function go(target, here): Ref | null {
    const near = (list: Known[] = []) => list.find((c) => c.project === here.project && c.canvas === here.canvas) ?? list.find((c) => c.project === here.project)
    const place = (name: string) => { const l = places.get(plain(name).replace(/ /g, '-')); return near(l) ?? l?.[0] }
    const thing = (name: string) => {
      const list = things.get(plain(name))
      const canvas = place(name)
      // A canvas of any name comes before a thing in another project.
      return item(near(list), name) ?? (canvas ? { project: canvas.project, canvas: canvas.canvas, name: canvas.canvas } : item(list?.[0], name))
    }
    const cut = target.lastIndexOf('#')
    const [name, tail] = cut > 0 ? [target.slice(0, cut).trim(), target.slice(cut + 1).trim()] : [target.trim(), '']
    const at = spotOf(tail)
    if (at) { const to = go(name, here); return to?.id ? { ...to, at } : to }
    if (!tail) return thing(name)
    // canvas#thing, then a name with a # in it, then a heading in a file.
    const whole = item(place(name), tail) ?? thing(target)
    if (whole) return whole
    const to = thing(name)
    if (to?.type === 'file') return { ...to, at: tail }
    return place(name) ? null : to
  }
}

export const resolve = (target: string, here: Place, all: Canvas[]) => resolver(all)(target, here)

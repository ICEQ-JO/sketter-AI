import { inside, type Rect } from './geometry.ts'
import { loose, type Item, type Mini } from './types.ts'
import { WIKI } from './wiki.ts'

/** A named part of a canvas: a big heading and everything gathered under it, or a slide and what stands beside it. */
export type Area = { id: string; name: string; x: number; y: number; w: number; h: number; sections: Item[]; rest: Item[]; slide?: Item }

export const around = (box: Rect[]): Rect => {
  const [x, y] = [Math.min(...box.map((i) => i.x)), Math.min(...box.map((i) => i.y))]
  return { x, y, w: Math.max(...box.map((i) => i.x + i.w)) - x, h: Math.max(...box.map((i) => i.y + i.h)) - y }
}
const row = (a: Item, b: Item) => (Math.abs(a.y - b.y) < 120 ? a.x - b.x : a.y - b.y)
const split = (list: Item[]) => ({ sections: list.filter((i) => i.type === 'section').sort(row), rest: list.filter((i) => i.type !== 'section').sort(row) })
// A link drawn as a card is a thing on the canvas, not the name of a part.
export const heading = (i: Item) => i.type === 'text' && !i.card && (i.size ?? 52) >= 36 && !!i.text?.trim()
export const nameOf = (i: Item) => (i.title || i.text?.split('\n')[0].replace(WIKI, (_, t, l) => l ?? t) || i.id).trim()

/** Enough of an item to draw it small. */
export const mini = (i: Item): Mini => ({ t: i.type, x: i.x, y: i.y, w: i.w, h: i.h, ...(i.color && { c: i.color }), ...(i.fill && { f: i.fill }), ...(i.type === 'html' && { id: i.id }), ...(i.type === 'youtube' && i.src && { v: i.src.match(/embed\/([\w-]{6,20})/)?.[1] }), ...((i.type === 'image' || i.type === 'video') && i.src && { src: i.src }), ...(i.type === 'web' && (i.meta?.snap || /^https:/.test(i.meta?.image ?? '')) && { p: i.meta!.snap ?? i.meta!.image }), ...(i.type !== 'ink' && i.type !== 'html' && { s: nameOf(i).slice(0, 60) }) })

/** Where to go for a part: the slide itself, not the long row beside it. */
export const spotOf = (a: Area): Rect => a.slide ?? a

/** Cuts a list where nothing crosses, along one side. A little overlap does not count, people place things by hand. */
function cut<T extends Rect>(list: T[], at: 'x' | 'y', size: 'w' | 'h'): T[][] {
  const out: T[][] = []
  let end = -Infinity
  for (const i of list.toSorted((a, b) => a[at] - b[at])) {
    if (i[at] + i[size] * 0.1 >= end) out.push([i])
    else out.at(-1)!.push(i)
    end = Math.max(end, i[at] + i[size] * 0.9)
  }
  return out
}
/** Reading order: rows from the top, each from the left. What stands beside something tall is read as a column. */
export function reading<T extends Rect>(list: T[]): T[] {
  if (list.length < 2) return list
  const rows = cut(list, 'y', 'h')
  if (rows.length > 1) return rows.flatMap(reading)
  const columns = cut(list, 'x', 'w')
  if (columns.length > 1) return columns.flatMap(reading)
  return list.toSorted((a, b) => (Math.abs(a.y - b.y) < Math.min(a.h, b.h) / 2 ? a.x - b.x : a.y - b.y))
}

/** Two or more wide frames of the same fixed size are a deck. Older slides were saved as if their height could follow the content. */
export function slides(items: Item[]): Item[] {
  const list = items.filter((i) => i.type === 'html' && i.w >= 900 && (i.auto ? Math.abs(i.w / i.h - 16 / 9) < 0.01 : i.w / i.h > 1.5 && i.w / i.h < 1.9))
  const same = list.filter((i) => list.some((o) => o !== i && Math.abs(o.w - i.w) < 3 && Math.abs(o.h - i.h) < 3))
  return reading(same)
}

const NEAR = 500 // how far apart things in a row may be and still belong to its slide
/** What stands beside or under a slide belongs to it. */
function beside(deck: Item[], items: Item[]) {
  const out = new Map(deck.map((s) => [s, [] as Item[]]))
  const reach = new Map(deck.map((s) => [s, s.x + s.w]))
  for (const i of items.toSorted((a, b) => a.x - b.x)) {
    const row = deck.filter((s) => i.x >= s.x + s.w && i.y + i.h / 2 > s.y - 150 && i.y < s.y + s.h && i.x - reach.get(s)! < NEAR).toSorted((a, b) => b.x - a.x || Math.abs(a.y - i.y) - Math.abs(b.y - i.y))[0]
    const over = deck.filter((s) => i.y >= s.y + s.h && i.y - s.y - s.h < NEAR && i.x < s.x + s.w && i.x + i.w > s.x).toSorted((a, b) => b.y - a.y || a.x - b.x)[0]
    const home = row ?? over
    if (!home) continue
    out.get(home)!.push(i)
    if (row) reach.set(row, Math.max(reach.get(row)!, i.x + i.w))
  }
  return out
}

/** The headings that name topics. Where big ones stand among smaller ones, the small ones are titles of single things. */
function main(heads: Item[]) {
  const sizes = heads.map((i) => i.size ?? 52).sort((a, b) => b - a)
  const level = sizes.find((s) => sizes.filter((o) => o >= s * 0.8).length > 1) ?? 0
  return heads.filter((i) => (i.size ?? 52) >= level * 0.8)
}

/** Finds the parts of a canvas from its headings and sections. Nobody has to maintain a table of contents. topics: only from the main headings. */
export function areas(all: Item[], topics = false): Area[] {
  const items = all.filter((i) => !loose(i))
  const deck = slides(items)
  // A section around slides only says where they are.
  const sections = items.filter((i) => i.type === 'section' && !deck.some((s) => inside(i, s)))
  const whole = items.filter((i) => !deck.includes(i) && !sections.some((s) => s !== i && inside(s, i)))
  const kept = beside(deck, whole)
  const taken = new Set([...kept.values()].flat())
  const top = whole.filter((i) => !taken.has(i))
  const heads = topics ? main(top.filter(heading)) : top.filter(heading)
  const groups = new Map<Item | null, Item[]>()
  for (const i of top) {
    if (heads.includes(i)) continue
    let [best, cost] = [null as Item | null, Infinity]
    for (const h of heads) {
      const [dx, dy] = [i.x - h.x, i.y - h.y]
      if (dy < -40 || dx < -900) continue
      const c = Math.max(0, dy) + Math.abs(dx) * 0.5
      if (c < cost) [best, cost] = [h, c]
    }
    groups.set(best, [...(groups.get(best) ?? []), i])
  }
  const list = [...heads, null].flatMap((h) => {
    const mine = groups.get(h) ?? []
    if (!h && !mine.length) return []
    const box = h ? [h, ...mine] : mine
    return [{ id: h?.id ?? '', name: h ? nameOf(h) : '', ...around(box), ...split(mine) }]
  })
  const shown = deck.map((s): Area => ({ id: s.id, name: nameOf(s), ...around([s, ...kept.get(s)!]), ...split(kept.get(s)!), slide: s }))
  return shown.concat(reading(list.filter((a) => a.id)), list.filter((a) => !a.id))
}

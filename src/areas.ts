import { inside, type Rect } from './geometry.ts'
import { loose, type Item, type Mini } from './types.ts'

/** A named part of a canvas: a big heading and everything gathered under it, or a slide and what stands beside it. */
export type Area = { id: string; name: string; x: number; y: number; w: number; h: number; sections: Item[]; rest: Item[]; slide?: Item }

export const around = (box: Rect[]): Rect => {
  const [x, y] = [Math.min(...box.map((i) => i.x)), Math.min(...box.map((i) => i.y))]
  return { x, y, w: Math.max(...box.map((i) => i.x + i.w)) - x, h: Math.max(...box.map((i) => i.y + i.h)) - y }
}
const row = (a: Item, b: Item) => (Math.abs(a.y - b.y) < 120 ? a.x - b.x : a.y - b.y)
const split = (list: Item[]) => ({ sections: list.filter((i) => i.type === 'section').sort(row), rest: list.filter((i) => i.type !== 'section').sort(row) })
export const heading = (i: Item) => i.type === 'text' && (i.size ?? 52) >= 36 && !!i.text?.trim()
export const nameOf = (i: Item) => (i.title || i.text?.split('\n')[0] || i.id).trim()

/** Enough of an item to draw it small. */
export const mini = (i: Item): Mini => ({ t: i.type, x: i.x, y: i.y, w: i.w, h: i.h, ...(i.color && { c: i.color }), ...(i.fill && { f: i.fill }), ...(i.type === 'html' && { id: i.id }), ...(i.type === 'youtube' && i.src && { v: i.src.match(/embed\/([\w-]{6,20})/)?.[1] }), ...((i.type === 'image' || i.type === 'video') && i.src && { src: i.src }), ...(i.type === 'web' && i.meta?.image && /^https:/.test(i.meta.image) && { p: i.meta.image }), ...(i.type !== 'ink' && i.type !== 'html' && { s: nameOf(i).slice(0, 60) }) })

/** Where to go for a part: the slide itself, not the long row beside it. */
export const spotOf = (a: Area): Rect => a.slide ?? a

/** Reading order: rows from the top, each from the left. */
export function reading<T extends Rect>(list: T[]): T[] {
  const rows: T[][] = []
  for (const i of list.toSorted((a, b) => a.y - b.y)) {
    const row = rows.at(-1)
    if (row && i.y < row[0].y + row[0].h * 0.5) row.push(i)
    else rows.push([i])
  }
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x))
}

/** Two or more wide frames of a fixed size are a deck. Older slides were saved as if their height could follow the content. */
export function slides(items: Item[]): Item[] {
  const list = items.filter((i) => i.type === 'html' && i.w >= 900 && (i.auto ? Math.abs(i.w / i.h - 16 / 9) < 0.01 : i.w / i.h > 1.5 && i.w / i.h < 1.9))
  return list.length > 1 ? reading(list) : []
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

/** Finds the parts of a canvas from its headings and sections. Nobody has to maintain a table of contents. */
export function areas(all: Item[]): Area[] {
  const items = all.filter((i) => !loose(i))
  const deck = slides(items)
  // A section around slides only says where they are.
  const sections = items.filter((i) => i.type === 'section' && !deck.some((s) => inside(i, s)))
  const whole = items.filter((i) => !deck.includes(i) && !sections.some((s) => s !== i && inside(s, i)))
  const kept = beside(deck, whole)
  const taken = new Set([...kept.values()].flat())
  const top = whole.filter((i) => !taken.has(i))
  const heads = top.filter(heading)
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
    return [{ id: h?.id ?? '', name: h ? h.text!.split('\n')[0].trim() : '', ...around(box), ...split(mine) }]
  })
  const shown = deck.map((s): Area => ({ id: s.id, name: nameOf(s), ...around([s, ...kept.get(s)!]), ...split(kept.get(s)!), slide: s }))
  return shown.concat(reading(list.filter((a) => a.id)), list.filter((a) => !a.id))
}

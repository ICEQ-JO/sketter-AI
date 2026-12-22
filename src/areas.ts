import { inside } from './geometry.ts'
import { loose, type Item } from './types.ts'

/** A named part of a canvas: a big heading and everything gathered under it. */
export type Area = { id: string; name: string; x: number; y: number; w: number; h: number; sections: Item[]; rest: Item[] }

const heading = (i: Item) => i.type === 'text' && (i.size ?? 52) >= 36 && !!i.text?.trim()
export const nameOf = (i: Item) => (i.title || i.text?.split('\n')[0] || i.id).trim()

/** Finds the parts of a canvas from its headings and sections. Nobody has to maintain a table of contents. */
export function areas(all: Item[]): Area[] {
  const items = all.filter((i) => !loose(i))
  const sections = items.filter((i) => i.type === 'section')
  const top = items.filter((i) => !sections.some((s) => s !== i && inside(s, i)))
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
    const x = Math.min(...box.map((i) => i.x))
    const y = Math.min(...box.map((i) => i.y))
    const row = (a: Item, b: Item) => (Math.abs(a.y - b.y) < 120 ? a.x - b.x : a.y - b.y)
    return [{ id: h?.id ?? '', name: h ? h.text!.split('\n')[0].trim() : '', x, y, w: Math.max(...box.map((i) => i.x + i.w)) - x, h: Math.max(...box.map((i) => i.y + i.h)) - y, sections: mine.filter((i) => i.type === 'section').sort(row), rest: mine.filter((i) => i.type !== 'section').sort(row) }]
  })
  return list.sort((a, b) => (a.id ? 0 : 1) - (b.id ? 0 : 1) || a.y - b.y || a.x - b.x)
}

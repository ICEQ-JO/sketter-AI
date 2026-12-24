// What to show when presenting, and in which order.
import { areas, around, heading, nameOf, reading, slides } from './areas.ts'
import { inside, type Rect } from './geometry.ts'
import { loose, type Arrow, type Item } from './types.ts'

/** One stop. more: what can be looked at up close from here. */
export type Stop = { id: string; name: string; r: Rect; pad: number; ids: string[]; more: Stop[] }

const NEAR = 170
const gap = (a: Rect, b: Rect) => Math.max(b.x - a.x - a.w, a.x - b.x - b.w, b.y - a.y - a.h, a.y - b.y - b.h, 0)
const light = (i: Item) => i.type === 'note' || i.type === 'text' || i.type === 'shape'

/** Things that only make sense together: joined by arrows, in one section, or a note right beside what it is about. */
function groups(all: Item[], arrows: Arrow[]): Item[][] {
  const items = all.filter((i) => !loose(i))
  const sections = items.filter((i) => i.type === 'section')
  const home = new Map(items.map((i) => [i, i]))
  const root = (i: Item): Item => (home.get(i) === i ? i : root(home.get(i)!))
  const join = (a: Item, b: Item) => void home.set(root(a), root(b))
  const boxed = new Set<Item>()
  for (const i of items) {
    // The biggest section around it, so a section in a section is not a stop of its own.
    const s = sections.filter((s) => s !== i && inside(s, i)).toSorted((a, b) => b.w * b.h - a.w * a.h)[0]
    if (s) join(i, s), boxed.add(i)
  }
  const byId = new Map(items.map((i) => [i.id, i]))
  const free = (i: Item) => !boxed.has(i) && i.type !== 'section'
  const tied = new Set<Item>()
  for (const a of arrows) {
    const [from, to] = [a.from, a.to].map((e) => (typeof e === 'string' ? byId.get(e) : undefined))
    // Sections are slides by themselves, also when an arrow leads from one to the next.
    if (from && to && (free(from) || free(to))) join(from, to), tied.add(from), tied.add(to)
  }
  for (const i of items) {
    if (!free(i) || !light(i) || tied.has(i)) continue
    const others = items.filter((o) => o !== i && !boxed.has(o))
    // A heading belongs to what is under it.
    const under = heading(i) ? others.filter((o) => !heading(o) && o.y >= i.y && o.y - i.y - i.h < 320 && o.x < i.x + Math.max(i.w, 900) && o.x + o.w > i.x) : others.filter((o) => !heading(o))
    const best = under.toSorted((a, b) => gap(i, a) - gap(i, b))[0]
    if (best && (heading(i) || gap(i, best) < NEAR)) join(i, best)
  }
  const out = new Map<Item, Item[]>()
  for (const i of items) out.set(root(i), [...(out.get(root(i)) ?? []), i])
  return [...out.values()]
}

const stop = (ids: Item[], main: Item | undefined, pen: Item[]): Stop => {
  const r = around(ids)
  const whole = ids.length === 1 || main?.type === 'section'
  return { id: (main ?? ids[0]).id, name: nameOf(main ?? ids[0]), r, pad: whole && !light(ids[0]) ? 0 : 60, ids: [...ids, ...pen.filter((p) => gap(r, p) === 0)].map((i) => i.id), more: [] }
}

function stops(items: Item[], arrows: Arrow[], pen: Item[]): Stop[] {
  return reading(groups(items, arrows).map((g) => {
    const head = g.find(heading)
    const parts = g.filter((i) => i.type === 'section' || (!light(i) && !g.some((s) => s.type === 'section' && inside(s, i)))).filter((i, _, l) => !l.some((s) => s !== i && s.type === 'section' && inside(s, i)))
    const s = stop(g, head ?? (parts.length === 1 ? parts[0] : g.find((i) => i.title) ?? g[0]), pen)
    if (parts.length > 1) s.more = reading(parts).map((p) => stop([p, ...g.filter((i) => i !== p && p.type === 'section' && inside(p, i))], p, pen))
    return { ...s.r, s }
  })).map((x) => x.s)
}

/** Slides when there are slides, each with what stands beside it. Otherwise sections, live sets, diagrams and frames, in reading order. */
export function deck(all: Item[], arrows: Arrow[]): Stop[] {
  const items = all.filter((i) => i.type !== 'mark')
  const pen = items.filter((i) => i.type === 'ink')
  if (!slides(items).length) return stops(items, arrows, pen)
  const list = areas(items)
  return list.filter((a) => a.slide).map((a) => {
    const s = a.slide!
    const own = [...a.sections, ...a.rest]
    const on = own.filter((i) => gap(s, i) === 0)
    const rest = items.filter((i) => own.some((o) => o === i || (o.type === 'section' && inside(o, i))) && !on.includes(i))
    return { ...stop([s], s, pen), ids: [s, ...items.filter((i) => light(i) || loose(i)).filter((i) => gap(s, i) === 0)].map((i) => i.id), more: stops(rest, arrows, pen) }
  })
}

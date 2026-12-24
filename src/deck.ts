// What to show when presenting, and in which order.
import { areas, around, heading, nameOf, reading, type Area } from './areas.ts'
import { inside, type Rect } from './geometry.ts'
import { loose, type Arrow, type Item } from './types.ts'

/** One stop. more: what can be looked at up close from here. steps: those are on the way, because the whole is too small to read.
 *  topic: the heading it is under. named: its name is not in the picture, so it is written above. max: how far to zoom in. out: not in the talk. */
export type Stop = { id: string; name: string; topic: string; named?: boolean; r: Rect; pad: number; max: number; ids: string[]; more: Stop[]; steps?: boolean; slide?: boolean; out?: boolean }
export type Screen = { w: number; h: number }

const NEAR = 170
const gap = (a: Rect, b: Rect) => Math.max(b.x - a.x - a.w, a.x - b.x - b.w, b.y - a.y - a.h, a.y - b.y - b.h, 0)
const CARD = new Set(['web', 'file', 'audio', 'x', 'linkedin'])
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
    if (!free(i) || (!light(i) && i.type !== 'audio') || tied.has(i)) continue
    const others = items.filter((o) => o !== i && !boxed.has(o))
    // A heading belongs to what is under it.
    const under = heading(i) ? others.filter((o) => !heading(o) && o.y >= i.y && o.y - i.y - i.h < 320 && o.x < i.x + Math.max(i.w, 900) && o.x + o.w > i.x) : others.filter((o) => !heading(o))
    const best = heading(i) ? reading(under)[0] : under.toSorted((a, b) => gap(i, a) - gap(i, b))[0]
    if (best && (heading(i) || gap(i, best) < NEAR)) join(i, best)
  }
  // A row of links, posts or files is one thing to look at.
  const cards = items.filter((i) => free(i) && CARD.has(i.type) && i.w < 600)
  for (const a of cards) for (const b of cards) if (a !== b && gap(a, b) < 130) join(a, b)
  const out = new Map<Item, Item[]>()
  for (const i of items) out.set(root(i), [...(out.get(root(i)) ?? []), i])
  return [...out.values()]
}

const FULL = new Set(['html', 'image', 'video', 'youtube']) // these may touch the edges of the screen
const PAGE = new Set(['pdf', 'docx', 'web', 'x', 'linkedin', 'embed', 'file'])
const PAD = 56
const READ = 15 // pixels. Words smaller than this on the screen cannot be read from a chair.
const size = (i: Item) => i.size ?? (i.type === 'text' ? 52 : i.type === 'shape' ? 22 : 20)
const words = (items: Item[]) => items.filter((i) => light(i) && i.text?.trim()).map(size)
const zoom = (r: Rect, s: Screen, pad = PAD) => Math.min(Math.max(80, s.w - pad * 2) / r.w, Math.max(80, s.h - pad * 2) / r.h)

const stop = (items: Item[], main: Item | undefined, pen: Item[]): Stop => {
  // A section by itself is shown by what is in it. Its own box would leave that hanging in a corner. Next to other things it keeps its box and name.
  const alone = main?.type === 'section'
  const held = [...items.filter((i) => i.type !== 'section'), ...(alone ? [] : items.filter((i) => i.type === 'section').map((s) => ({ ...s, y: s.y - 34, h: s.h + 34 })))]
  const box = around(held.length ? held : items)
  const drawn = pen.filter((p) => gap(box, p) === 0)
  const r = around([box, ...drawn])
  const first = main ?? items[0]
  // Words grow until they fill a room, and a heading may be bigger than what is under it.
  const max = Math.min(84 / Math.max(1, ...words(items.filter((i) => !heading(i)))), 130 / Math.max(1, ...words(items.filter(heading))))
  // A tall picture, or one that is drawn on, gets some air.
  const full = items.length === 1 && FULL.has(first.type) && !drawn.length && !(first.type === 'image' && r.w / r.h < 1.6)
  return { id: first.id, name: nameOf(first), topic: '', ...(alone && first.title && { named: true }), r, pad: full ? 0 : PAD, max: full ? 8 : items.some((i) => light(i) && i.text) && items.every((i) => light(i) || i.type === 'section') ? Math.min(5, Math.max(1.25, max)) : 2.5, ids: [...items, ...drawn].map((i) => i.id), more: [] }
}

/** The closer looks a stop needs before its words can be read, each as wide as the screen allows. */
function closer(s: Stop, items: Item[], screen: Screen): Stop[] {
  const mine = items.filter((i) => s.ids.includes(i.id) && i.type !== 'section' && !loose(i))
  const least = Math.min(...words(mine))
  if (mine.length < 2 || least * Math.min(s.max, zoom(s.r, screen)) >= READ) return []
  const k = (READ * 1.35) / least
  const [w, h] = [(screen.w - PAD * 2) / k, (screen.h - PAD * 2) / k]
  const [cols, rows] = [Math.ceil(s.r.w / w), Math.ceil(s.r.h / h)]
  const tiles = new Map<number, Item[]>()
  const slot = (at: number, of: number) => Math.min(of - 1, Math.max(0, Math.floor(at * of)))
  for (const i of mine) {
    const n = slot((i.y + i.h / 2 - s.r.y) / s.r.h, rows) * cols + slot((i.x + i.w / 2 - s.r.x) / s.r.w, cols)
    tiles.set(n, [...(tiles.get(n) ?? []), i])
  }
  const looks: Item[][] = []
  for (const [, t] of [...tiles].sort((a, b) => a[0] - b[0])) {
    const both = around([...(looks.at(-1) ?? []), ...t])
    if (looks.length && both.w <= w && both.h <= h) looks.at(-1)!.push(...t)
    else looks.push(t)
  }
  // Everything stays in the picture, so it is clear where you are.
  return looks.length < 2 ? [] : looks.map((l) => ({ ...s, ...((o) => ({ id: o.id, name: nameOf(o) }))(reading(l).find((i) => i.text || i.title) ?? l[0]), r: around(l), max: k * 1.5, more: [], steps: undefined }))
}

function stops(items: Item[], arrows: Arrow[], pen: Item[], screen: Screen): Stop[] {
  return reading(groups(items, arrows).map((g) => {
    const head = g.find(heading)
    const parts = g.filter((i) => i.type === 'section' || (!light(i) && !g.every((s) => CARD.has(s.type)) && !g.some((s) => s.type === 'section' && inside(s, i)))).filter((i, _, l) => !l.some((s) => s !== i && s.type === 'section' && inside(s, i)))
    const s = stop(g, head ?? (parts.length === 1 ? parts[0] : g.find((i) => i.title) ?? g[0]), pen)
    const looks = closer(s, items, screen)
    if (parts.length > 1) {
      // A note goes along with the page or picture it stands beside.
      const things = parts.filter((p) => p.type !== 'section')
      const beside = Map.groupBy(things.length ? g.filter((i) => i !== head && light(i) && !parts.some((p) => inside(p, i))) : [], (i) => things.toSorted((a, b) => gap(i, a) - gap(i, b))[0])
      s.more = reading(parts).flatMap((p) => {
        const one = stop([p, ...g.filter((i) => i !== p && p.type === 'section' && inside(p, i)), ...(beside.get(p) ?? []).filter((i) => gap(i, p) < NEAR * 2)], p, pen)
        const near = looks.length ? closer(one, items, screen) : []
        return near.length ? near : [one]
      })
      // What stands between the parts would otherwise only be seen from far away.
      const seen = new Set(s.more.flatMap((x) => x.ids))
      if (looks.length && g.some((i) => i !== head && i.text && !seen.has(i.id))) s.more = looks
    } else s.more = looks
    // Pages and posts smaller than life size are hard to read as well.
    if (s.more.length && (looks.length || (parts.some((p) => PAGE.has(p.type)) && zoom(s.r, screen) < 1))) s.steps = true
    return { ...s.r, s }
  })).map((x) => x.s)
}

/** Topic by topic, so a talk never goes back to one it has left. */
function topics(items: Item[], arrows: Arrow[], pen: Item[], list: Area[], screen: Screen): Stop[] {
  const all = stops(items, arrows, pen, screen)
  const home = new Map(list.flatMap((a, n) => [...a.sections, ...a.rest].map((i): [string, number] => [i.id, n]).concat(a.id ? [[a.id, n]] : [])))
  const under = all.map((s) => home.get(s.id) ?? home.get(s.ids.find((id) => home.has(id)) ?? '') ?? list.length)
  const byId = new Map(items.map((i) => [i.id, i]))
  const order = [...new Set(under)].sort((a, b) => a - b).flatMap((n) => reading(all.filter((_, i) => under[i] === n).map((s) => ({ ...s.r, s, n }))))
  return order.flatMap(({ s, n }) => {
    const alone = s.ids.length === 1 && heading(byId.get(s.id)!)
    // A heading by itself is no stop when its topic has others. It is written above those.
    if (alone && under.filter((x) => x === n).length > 1) return []
    const [topic, head] = [list[n]?.name ?? '', byId.get(list[n]?.id)]
    return [{ ...s, topic: s.ids.includes(list[n]?.id) ? '' : topic, more: s.more.map((m) => ({ ...m, topic: head && inside(m.r, head) ? '' : topic })) }]
  })
}

/** The order people gave it. What they have not placed stays behind what it follows on the canvas. */
function placed(list: Stop[], items: Item[]): Stop[] {
  const byId = new Map(items.map((i) => [i.id, i]))
  const runs: { turn: number; stops: Stop[] }[] = [{ turn: -Infinity, stops: [] }]
  for (const s of list) {
    const { turn, skip } = byId.get(s.id)!
    const one = { ...s, out: skip ?? s.out }
    if (turn !== undefined) runs.push({ turn, stops: [one] })
    else runs.at(-1)!.stops.push(one)
  }
  return runs.sort((a, b) => a.turn - b.turn).flatMap((r) => r.stops)
}

/** Every stop there could be, topic by topic, also those left out of the talk. With slides, only the slides are in it at first, each with what stands beside it. */
export function deck(all: Item[], arrows: Arrow[], screen: Screen = { w: 1600, h: 900 }): Stop[] {
  const items = all.filter((i) => i.type !== 'mark')
  const pen = items.filter((i) => i.type === 'ink')
  const list = areas(items, true)
  const [decked, rest] = [list.filter((a) => a.slide), list.filter((a) => !a.slide)]
  const slides = decked.map(({ slide, sections, rest }): Stop => {
    const [s, own] = [slide!, [...sections, ...rest]]
    const near = items.filter((i) => gap(s, i) > 0 && own.some((o) => o === i || (o.type === 'section' && inside(o, i))))
    return { ...stop([s], s, []), slide: true, ids: [s, ...items.filter((i) => light(i) || loose(i)).filter((i) => gap(s, i) === 0)].map((i) => i.id), more: stops(near, arrows, pen, screen) }
  })
  const taken = new Set(decked.flatMap((a) => [a.slide!, ...a.sections, ...a.rest]))
  const free = items.filter((i) => !taken.has(i) && ![...taken].some((t) => t.type === 'section' && inside(t, i)))
  const others = topics(free, arrows, pen, rest, screen)
  const byId = new Map(items.map((i) => [i.id, i]))
  // A scribble far from everything is for whoever wrote it. It can be put in.
  const scribble = (s: Stop) => others.length > 3 && s.ids.length === 1 && /^(note|shape)$/.test(byId.get(s.id)!.type)
  const talk = others.map((s) => (slides.length || scribble(s) ? { ...s, out: true } : s))
  if (!slides.length) return placed(talk, items)
  // The slides stay together, where they stand among the topics.
  const box = around(slides.map((s) => s.r))
  const at = talk.findIndex((s) => reading([s.r, box])[0] === box)
  return placed(at < 0 ? [...talk, ...slides] : [...talk.slice(0, at), ...slides, ...talk.slice(at)], items)
}

/** What to present. talk: what is in it. all: also what was left out by itself. pick: only what holds these. */
export type Show = { what: 'talk' | 'all' | 'pick'; ids?: string[] }
export const holds = (s: Stop, ids: string[]) => ids.some((id) => s.id === id || s.ids.includes(id) || s.more.some((m) => m.ids.includes(id)))
export function cast(whole: Stop[], { what, ids = [] }: Show, dropped: (id: string) => boolean): Stop[] {
  return whole.filter((s) => (what === 'pick' ? holds(s, ids) : !s.out || (what === 'all' && !dropped(s.id))))
}
/** The choices worth offering, and the likely one. One selected thing is where to start, more are what to show. */
export function choices(whole: Stop[], sel: string[], dropped: (id: string) => boolean, last?: string | null): { options: Show[]; now: Show } {
  const [talk, all, pick]: Show[] = [{ what: 'talk' }, { what: 'all' }, { what: 'pick', ids: sel }]
  const [inTalk, inAll, picked] = [talk, all, pick].map((o) => cast(whole, o, dropped))
  const base = [...(inTalk.length ? [talk] : []), ...(inAll.length > inTalk.length || !inTalk.length ? [all] : [])]
  const some = picked.length > 0 && picked.length < inAll.length
  const usual = base.find((o) => o.what === last) ?? base[0]
  const now = picked.length > 1 ? (some ? pick : base.at(-1)!) : picked.length && !cast(whole, usual, dropped).includes(picked[0]) ? base.at(-1)! : usual
  return { options: [...base, ...(some ? [pick] : [])], now }
}

/** n: which stop. m: which part of it is up close, or -1 for the whole stop. id: so it stays put when stops come and go. */
export type At = { id: string; n: number; m: number }

/** Right and left go through the talk, with the closer looks that are needed to read it. Down goes into what stands beside a slide, up comes back. */
export function walk(deck: Stop[], { n, m }: At, key: string): [number, number] | 'end' | null {
  const last = deck.length - 1
  const deep = (deck[n]?.more.length ?? 0) - 1
  const next = (): [number, number] | 'end' => (n < last ? [n + 1, -1] : 'end')
  if (/^(ArrowRight|PageDown| |Enter)$/.test(key)) return deck[n]?.steps && m < deep ? [n, m + 1] : next()
  if (/^(ArrowLeft|PageUp|Backspace)$/.test(key)) return m >= 0 ? [n, deck[n]?.steps ? m - 1 : -1] : n ? [n - 1, deck[n - 1].steps ? deck[n - 1].more.length - 1 : -1] : null
  if (key === 'ArrowDown') return m < deep ? [n, m + 1] : next()
  if (key === 'ArrowUp') return m >= 0 ? [n, m - 1] : n ? [n - 1, -1] : null
  if (key === 'Home') return [0, -1]
  if (key === 'End') return [last, -1]
  return null
}

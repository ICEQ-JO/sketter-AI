import type { Arrow, Item } from '../src/types.ts'
import type { Camera, Rect } from './camera.ts'

const LIGHT = new Set(['shape', 'ink', 'note', 'text', 'section'])
const FEW = 200 // below this everything can stay
const REST = 1500 // new and changed things measure their text first, so they are left alone this long

const meet = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
const around = (r: Rect, by: number): Rect => ({ x: r.x - r.w * by, y: r.y - r.h * by, w: r.w * (1 + by * 2), h: r.h * (1 + by * 2) })
const within = (o: Rect, r: Rect) => r.x >= o.x && r.y >= o.y && r.x + r.w <= o.x + o.w && r.y + r.h <= o.y + o.h
const look = (i: Item) => [i.text, i.title, i.w, i.size, i.font, i.shape, i.card].join('\n')

/** What is out of sight: everything light that does not touch the view. Pages and players are never in it, their scripts go on. */
export function outside(items: Item[], arrows: Arrow[], view: Rect, keep: (id: string) => boolean) {
  const at = new Map(items.map((i) => [i.id, i]))
  const off = new Set(items.filter((i) => LIGHT.has(i.type) && !keep(i.id) && !i.text?.includes('{') && !meet(i, view)).map((i) => i.id))
  for (const a of arrows) {
    if (keep(a.id)) continue
    const ends = [a.from, a.to].map((e) => (typeof e === 'string' ? (keep(e) ? undefined : at.get(e)) : { ...e, w: 0, h: 0 }))
    if (!ends[0] || !ends[1]) continue
    const [p, q] = ends as Rect[]
    // A curve can swing out this far past the things it joins.
    const x = Math.min(p.x, q.x) - 420
    const y = Math.min(p.y, q.y) - 420
    if (!meet({ x, y, w: Math.max(p.x + p.w, q.x + q.w) + 420 - x, h: Math.max(p.y + p.h, q.y + q.h) + 420 - y }, view)) off.add(a.id)
  }
  return off
}

/** Hides what is out of sight on a full canvas, so moving around stays light. Works on the page directly, like the camera. */
export class Cull {
  private cam: Camera
  private items: Item[] = []
  private arrows: Arrow[] = []
  private kept = new Set<string>()
  private looks = new Map<string, string>()
  private fresh = new Map<string, number>()
  private seen: Rect | null = null
  private k = 0
  private timer = 0
  private any = false
  constructor(cam: Camera) {
    this.cam = cam
  }

  /** After every change. `kept` are never hidden: what is selected or in use. */
  set(items: Item[], arrows: Arrow[], kept: string[]) {
    const changed = items !== this.items || arrows !== this.arrows
    if (changed) {
      const looks = new Map(items.map((i) => [i.id, look(i)]))
      for (const [id, l] of looks) if (this.looks.get(id) !== l) this.fresh.set(id, Date.now())
      this.looks = looks
      this.items = items
      this.arrows = arrows
    }
    this.kept = new Set(kept)
    this.check(true)
  }

  /** Called on every step of the camera. Mostly the last answer still holds, because it looked past the edges. */
  check = (again = false) => {
    const world = this.cam.world
    if (!world || (this.items.length + this.arrows.length < FEW && !this.any)) return
    const [view, k] = [this.cam.view(), this.cam.k]
    if (!again && this.seen && within(this.seen, around(view, 0.15)) && k < this.k * 1.7) return
    this.seen = around(view, 0.75)
    this.k = k
    clearTimeout(this.timer)
    const now = Date.now()
    for (const [id, t] of this.fresh) if (now - t >= REST) this.fresh.delete(id)
    if (this.fresh.size) this.timer = window.setTimeout(this.check, REST, true)
    const off = this.items.length + this.arrows.length < FEW ? new Set<string>() : outside(this.items, this.arrows, this.seen, (id) => this.kept.has(id) || this.fresh.has(id))
    this.any = off.size > 0
    for (const el of world.querySelectorAll<HTMLElement>(':scope > .item, :scope > .lines > g, :scope > .labels > div')) el.toggleAttribute('data-off', off.has(el.dataset.id!))
  }
  stop = () => clearTimeout(this.timer)
}

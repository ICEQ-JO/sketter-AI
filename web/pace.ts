import type { Item } from '../src/types.ts'
import type { Camera, Rect } from './camera.ts'

type View = Rect & { k: number }
type Seen = { items: Item[]; inside?: string; hover: string | null; shown: Set<string> | null; tied: Set<string>; v: Record<string, string> }
type Shot = { url: string; v: string; w: number }

const FULL = 4 // this many move at full speed, the biggest first
const USED = 60_000 // someone was just playing with it
const AWAY = 30_000 // out of sight this long
const snap = (globalThis as unknown as { skitterApp?: { snap?: (r: Rect) => Promise<ArrayBuffer | null> } }).skitterApp?.snap
const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
const wide = (r: Rect, by: number): Rect => ({ x: r.x - r.w * by, y: r.y - r.h * by, w: r.w * (1 + by * 2), h: r.h * (1 + by * 2) })

/** How often each frame may draw: null is as often as it likes, 0 is not at all. Like an eye, sharp where people look and coarse around it. */
export function paces(items: Rect[], views: View[], use: (n: number) => 'full' | 'some' | null): (number | null)[] {
  const px = items.map((i) => Math.max(0, ...views.filter((v) => meets(i, v)).map((v) => Math.max(i.w, i.h) * v.k)))
  const biggest = px.map((p, n) => ({ p, n })).filter((x) => x.p >= 420).sort((a, b) => b.p - a.p).slice(0, FULL).map((x) => x.n)
  return px.map((p, n) => {
    const by = use(n)
    if (by === 'full' || biggest.includes(n)) return null
    return p >= 180 ? 12 : p >= 40 ? 6 : by ? 6 : 0
  })
}

/** Tells every frame how often to draw, and takes the ones nobody has seen for a while out of memory. Works on the page directly, like the camera. */
export class Pace {
  on = localStorage.getItem('skitter-pace') !== 'off'
  /** The pictures that stand in for frames taken out. */
  away: Record<string, string> = {}
  private cam: Camera
  private changed: () => void
  private see: Seen = { items: [], hover: null, shown: null, tied: new Set(), v: {} }
  private told = new WeakMap<object, number | null>()
  private used = new Map<string, number>()
  private loud = new Set<string>()
  private last = new Map<string, number>() // when it was last in sight
  private shots = new Map<string, Shot>()
  private timer = 0
  private rest = 0
  private tick = 0
  private busy = false
  constructor(cam: Camera, changed: () => void) {
    this.cam = cam
    this.changed = changed
  }
  start = () => {
    this.tick = window.setInterval(() => this.leave(), 5000)
    return () => (clearInterval(this.tick), clearTimeout(this.timer), clearTimeout(this.rest), this.shots.forEach((s) => URL.revokeObjectURL(s.url)))
  }
  set(see: Seen) {
    this.see = see
    this.check()
  }
  toggle() {
    this.on = !this.on
    localStorage.setItem('skitter-pace', this.on ? 'on' : 'off')
    this.check()
  }
  hear(id: string, d: { sk: string; on?: boolean }) {
    if (d.sk === 'used') this.used.set(id, Date.now())
    else if (d.sk === 'loud') this.loud[d.on ? 'add' : 'delete'](id)
    else {
      // A new page in it starts at full speed and has to be told again.
      const f = this.frame(id)
      if (f) this.told.delete(f)
    }
    this.check()
  }
  private frame = (id: string) => document.querySelector<HTMLIFrameElement>(`iframe[data-frame="${CSS.escape(id)}"][data-current]`)

  /** Soon, not now: the camera calls this on every step. */
  check = () => {
    this.timer ||= window.setTimeout(this.tell, 90)
    clearTimeout(this.rest)
    if (snap) this.rest = window.setTimeout(this.picture, 900)
  }
  private views(): View[] {
    const now = { ...this.cam.view(), k: this.cam.k }
    // Where the camera is heading counts already, so a frame is awake by the time you get there.
    return this.cam.heading ? [now, this.cam.heading] : [now]
  }
  private tell = () => {
    this.timer = 0
    if (!this.cam.stage) return
    const { items, inside, hover, shown } = this.see
    const [views, now] = [this.views(), Date.now()]
    const use = (n: number) => {
      const id = items[n].id
      return !this.on || id === inside || id === hover || shown?.has(id) || this.loud.has(id) || now - (this.used.get(id) ?? 0) < USED ? ('full' as const) : this.used.has(id) ? ('some' as const) : null
    }
    let back = false
    paces(items, views, use).forEach((fps, n) => {
      const { id } = items[n]
      // One that was changed comes back too, so its size and errors are known.
      if (views.some((v) => meets(items[n], wide(v, 1))) || use(n) || (this.away[id] && this.shots.get(id)?.v !== this.see.v[id])) {
        this.last.set(id, now)
        if (this.away[id]) (back = true), delete this.away[id]
      }
      const f = this.frame(id)
      if (!f?.contentWindow || (this.told.get(f) ?? null) === fps) return
      this.told.set(f, fps)
      f.contentWindow.postMessage({ sk: 'pace', fps }, '*')
    })
    if (back) (this.away = { ...this.away }), this.changed()
  }

  /** Out of memory: long out of sight, never touched, silent, not joined to anything, and with a picture of how it looked. */
  private leave() {
    const { items, tied, v } = this.see
    if (!this.on || document.hidden || items.length < 7) return
    const go = items.filter(({ id }) => !this.away[id] && Date.now() - (this.last.get(id) ?? Date.now()) > AWAY && !this.used.has(id) && !this.loud.has(id) && !tied.has(id) && this.shots.get(id)?.v === v[id])
    if (!go.length) return
    this.away = { ...this.away, ...Object.fromEntries(go.map(({ id }) => [id, this.shots.get(id)!.url])) }
    this.changed()
  }
  /** Keeps a picture of every frame that stands clear on the screen. */
  private picture = async () => {
    if (!this.on || this.busy || document.hidden || this.see.shown || this.see.items.length < 7) return
    this.busy = true
    const ui = [...document.querySelectorAll('.ui, .popover, .side-panel, dialog[open]')].map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height }))
    const at = [this.cam.x, this.cam.y, this.cam.k].join()
    for (const { id } of this.see.items) {
      if ([this.cam.x, this.cam.y, this.cam.k].join() !== at) break
      const f = this.frame(id)
      const [r, v, had] = [f?.getBoundingClientRect(), this.see.v[id], this.shots.get(id)]
      if (!r || r.width < 160 || r.x < 0 || r.y < 0 || r.right > innerWidth || r.bottom > innerHeight || (had?.v === v && r.width < had.w * 1.4)) continue
      const box = { x: r.x, y: r.y, w: r.width, h: r.height }
      if (ui.some((u) => meets(u, box))) continue
      const data = await snap!(box).catch(() => null)
      if (!data || [this.cam.x, this.cam.y, this.cam.k].join() !== at) continue
      const url = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }))
      if (had && !Object.values(this.away).includes(had.url)) URL.revokeObjectURL(had.url)
      this.shots.set(id, { url, v, w: r.width })
    }
    this.busy = false
  }
}

import { interpolateZoom } from 'd3-interpolate'

export type Rect = { x: number; y: number; w: number; h: number }
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** The new picture takes over from the old one, however far apart they are. */
export const crossfade = (change: () => void) => ('startViewTransition' in document && !calm() ? void document.startViewTransition(change).ready.catch(() => {}) : void requestAnimationFrame(change))
export const bounds = (r: Rect[]): Rect | null => {
  if (!r.length) return null
  const x = Math.min(...r.map((b) => b.x))
  const y = Math.min(...r.map((b) => b.y))
  return { x, y, w: Math.max(...r.map((b) => b.x + b.w)) - x, h: Math.max(...r.map((b) => b.y + b.h)) - y }
}

/** x, y is the world point in the middle of the stage. Moves the DOM directly, without React. */
export class Camera {
  x = 0
  y = 0
  k = 0.5
  stage: HTMLElement | null = null
  world: HTMLElement | null = null
  onChange = () => {}
  /** Space the floating panels take, so nothing is centered behind them. */
  inset = { l: 0, t: 0, r: 0, b: 0 }
  /** Where a flight ends, while it is on its way. */
  heading: (Rect & { k: number }) | null = null
  private frame = 0
  private settle = 0

  // Measuring the page on every frame is slow. It only changes when the window does.
  private size: DOMRect | null = null
  measure = () => void (this.size = null)
  private box = () => (this.size ??= this.stage?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight))

  apply() {
    if (!this.world || !this.stage) return
    const b = this.box()
    const [tx, ty] = [b.width / 2 - this.x * this.k, b.height / 2 - this.y * this.k]
    this.world.style.transform = `translate(${tx}px, ${ty}px) scale(${this.k})`
    // The handles always keep their size. Resizing every name restyles the whole canvas, so they follow in steps too small to notice, and on a very full canvas when the zoom ends.
    ;(this.world.lastElementChild as HTMLElement).style.setProperty('--ik', String(1 / this.k))
    if (Math.abs(Math.log(this.k / (this.scale || 1e-9))) > 0.12 && this.world.childElementCount < 250) this.ik()
    let step = 24 * this.k
    while (step < 14) step *= 4
    while (step > 60) step /= 2
    step = Math.round(step) // whole pixels, so every dot is equally sharp
    this.stage.style.backgroundSize = `${step}px ${step}px`
    this.stage.style.backgroundPosition = `${Math.round(tx)}px ${Math.round(ty)}px`
    // Skip pointer hit-testing inside frames while moving.
    this.world.classList.add('moving')
    clearTimeout(this.settle)
    this.settle = window.setTimeout(() => (this.world?.classList.remove('moving'), this.ik()), 140)
    this.onChange()
  }

  private scale = 0
  private ik() {
    if (this.scale !== this.k) this.world?.style.setProperty('--ik', String(1 / (this.scale = this.k)))
  }

  stop = () => (cancelAnimationFrame(this.frame), (this.heading = null), void (this.rest = null))

  /** Travel that is still to come: pixels on screen, and zoom around a point. */
  private rest: { x: number; y: number; z: number; px: number; py: number; ms: number; t: number } | null = null

  /** Cover a distance over a moment, fast first and then slower. More of it while moving adds up. */
  glide(by: { x?: number; y?: number; z?: number; px?: number; py?: number }, ms: number) {
    const { x = 0, y = 0, z = 0, px = 0, py = 0 } = by
    if (calm()) return (this.stop(), this.shift(x, y), this.zoomed(px, py, Math.exp(z)), this.apply())
    const going = this.rest
    if (!going) this.stop()
    // Turning around starts at once, without finishing the old way first.
    const add = (was: number, more: number) => (was * more < 0 ? more : was + more)
    this.rest = { x: add(going?.x ?? 0, x), y: add(going?.y ?? 0, y), z: add(going?.z ?? 0, z), px: z ? px : (going?.px ?? 0), py: z ? py : (going?.py ?? 0), ms, t: going?.t ?? performance.now() }
    if (!going) this.frame = requestAnimationFrame(this.ease)
  }
  private ease = (now: number) => {
    const r = this.rest
    if (!r) return
    const done = Math.hypot(r.x, r.y) < 0.4 && Math.abs(r.z) < 0.0008
    // The same speed on any screen, and no jump after a slow frame.
    const part = done ? 1 : 1 - Math.exp(-Math.min(50, Math.max(4, now - r.t)) / r.ms)
    this.shift(r.x * part, r.y * part)
    if (r.z) this.zoomed(r.px, r.py, Math.exp(r.z * part))
    Object.assign(r, { x: r.x * (1 - part), y: r.y * (1 - part), z: r.z * (1 - part), t: now })
    if (done) this.rest = null
    else this.frame = requestAnimationFrame(this.ease)
    this.apply()
  }

  toWorld(px: number, py: number) {
    const b = this.box()
    return { x: (px - b.left - b.width / 2) / this.k + this.x, y: (py - b.top - b.height / 2) / this.k + this.y }
  }
  toScreen(x: number, y: number) {
    const b = this.box()
    return { x: (x - this.x) * this.k + b.width / 2, y: (y - this.y) * this.k + b.height / 2 }
  }
  /** The part of the world people can see, without what panels cover. */
  view(): Rect {
    const b = this.box()
    const { l, t, r, b: bottom } = this.inset
    const a = this.toWorld(b.left + l, b.top + t)
    return { ...a, w: (b.width - l - r) / this.k, h: (b.height - t - bottom) / this.k }
  }
  private shift(dx: number, dy: number) {
    this.x -= dx / this.k
    this.y -= dy / this.k
  }
  pan(dx: number, dy: number) {
    this.stop()
    this.shift(dx, dy)
    this.apply()
  }
  zoomAt(px: number, py: number, f: number) {
    this.stop()
    this.zoomed(px, py, f)
    this.apply()
  }
  private zoomed(px: number, py: number, f: number) {
    const a = this.toWorld(px, py)
    this.k = Math.min(8, Math.max(0.02, this.k * f))
    const b = this.toWorld(px, py)
    this.x += a.x - b.x
    this.y += a.y - b.y
  }
  zoom(f: number) {
    const b = this.box()
    this.zoomAt(b.left + b.width / 2, b.top + b.height / 2, f)
  }
  /** Go to an exact view, as it was. */
  to(v: { x: number; y: number; k: number }, now = false) {
    const b = this.box()
    const inset = this.inset
    this.inset = { l: 0, t: 0, r: 0, b: 0 }
    this.fly({ x: v.x - b.width / 2 / v.k, y: v.y - b.height / 2 / v.k, w: b.width / v.k, h: b.height / v.k }, 0, 8, now)
    this.inset = inset
  }
  /** Fly out, across and in, so people keep their sense of place. */
  fly(r: Rect, pad = 72, max = 1.4, now = false) {
    this.stop()
    const b = this.box()
    const { l, t: top, r: right, b: bottom } = this.inset
    const k = Math.max(0.02, Math.min(max, Math.max(80, b.width - l - right - pad * 2) / Math.max(1, r.w), Math.max(80, b.height - top - bottom - pad * 2) / Math.max(1, r.h)))
    const path = interpolateZoom([this.x, this.y, b.width / this.k], [r.x + r.w / 2 + (right - l) / 2 / k, r.y + r.h / 2 + (bottom - top) / 2 / k, b.width / k])
    this.heading = { x: r.x + r.w / 2 - b.width / 2 / k, y: r.y + r.h / 2 - b.height / 2 / k, w: b.width / k, h: b.height / k, k }
    const time = now || calm() ? 0 : Math.min(1100, Math.max(260, path.duration * 0.6))
    const start = performance.now()
    const step = (t0: number) => {
      const t = time ? Math.min(1, Math.max(0, (t0 - start) / time)) : 1
      const [x, y, w] = path(1 - (1 - t) ** 4)
      this.x = x
      this.y = y
      this.k = b.width / w
      this.apply()
      if (t < 1) this.frame = requestAnimationFrame(step)
      else this.heading = null
    }
    if (time) this.frame = requestAnimationFrame(step)
    else step(start)
  }
}

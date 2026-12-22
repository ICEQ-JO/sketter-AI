import { interpolateZoom } from 'd3-interpolate'

export type Rect = { x: number; y: number; w: number; h: number }
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

const MIN = 0.03
const MAX = 6
export const FAR = 0.36

/** Moves the world element directly, so panning never waits for React. */
export class Camera {
  x = 0
  y = 0
  k = 0.3
  world: HTMLElement | null = null
  onChange = () => {}
  private frame = 0

  apply() {
    if (this.world) {
      const { style, dataset } = this.world
      style.transform = `translate(${innerWidth / 2 - this.x * this.k}px, ${innerHeight / 2 - this.y * this.k}px) scale(${this.k})`
      style.setProperty('--ik', String(1 / this.k))
      const lod = this.k < FAR ? 'far' : 'near'
      if (dataset.lod !== lod) dataset.lod = lod
    }
    this.onChange()
  }

  stop() {
    cancelAnimationFrame(this.frame)
  }

  toWorld(px: number, py: number) {
    return { x: (px - innerWidth / 2) / this.k + this.x, y: (py - innerHeight / 2) / this.k + this.y }
  }

  pan(dx: number, dy: number) {
    this.stop()
    this.x -= dx / this.k
    this.y -= dy / this.k
    this.apply()
  }

  zoomAt(px: number, py: number, factor: number) {
    this.stop()
    const before = this.toWorld(px, py)
    this.k = Math.min(MAX, Math.max(MIN, this.k * factor))
    const after = this.toWorld(px, py)
    this.x += before.x - after.x
    this.y += before.y - after.y
    this.apply()
  }

  /** Fly out, across and in, so you keep your sense of place. */
  fly(r: Rect, pad = { x: 80, y: 90 }) {
    this.stop()
    const k = Math.max(MIN, Math.min(2.4, (innerWidth - pad.x * 2) / r.w, (innerHeight - pad.y * 2) / r.h))
    const to: [number, number, number] = [r.x + r.w / 2, r.y + r.h / 2, innerWidth / k]
    const path = interpolateZoom([this.x, this.y, innerWidth / this.k], to)
    const time = calm() ? 0 : Math.min(1500, Math.max(350, path.duration * 0.8))
    const start = performance.now()
    const step = (now: number) => {
      const t = time ? Math.min(1, Math.max(0, (now - start) / time)) : 1
      const [x, y, w] = path(t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)
      this.x = x
      this.y = y
      this.k = innerWidth / w
      this.apply()
      if (t < 1) this.frame = requestAnimationFrame(step)
    }
    this.frame = requestAnimationFrame(step)
  }
}

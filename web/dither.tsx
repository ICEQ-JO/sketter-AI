import { memo, useEffect, useRef } from 'react'
import type { Mini } from '../src/types.ts'
import { calm, type Rect } from './camera.ts'

/** An 8×8 Bayer matrix: which dots light up first as something gets brighter. */
export const BAYER = (() => {
  let m = [[0]]
  while (m.length < 8) m = [...m.map((r) => [...r.map((v) => v * 4), ...r.map((v) => v * 4 + 2)]), ...m.map((r) => [...r.map((v) => v * 4 + 3), ...r.map((v) => v * 4 + 1)])]
  return m.flat().map((v) => (v + 0.5) / 64)
})()

/** Dots for a dithered fill, dense at the bottom and clear at the top, as one path. */
export function ditherPath(w: number, h: number) {
  const s = Math.max(4, Math.ceil(Math.sqrt((w * h) / 6000)))
  let d = ''
  for (let y = 0; y * s < h; y++) {
    const v = Math.max(0, (y * s) / h - 0.42) * 1.4
    for (let x = 0; x * s < w; x++) {
      const from = x
      while (x * s < w && v > BAYER[(y % 8) * 8 + (x % 8)]) x++
      if (x > from) d += `M${from * s} ${y * s}h${(x - from) * s}v${s}h${(from - x) * s}z`
    }
  }
  return d
}

const REST = 12_000

/** Slow dunes in one-bit dots. The pointer lights them up. Draws only while visible. */
export function Dunes({ className, sun = false, up = true }: { className: string; sun?: boolean; up?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  // The sun waits on the horizon and climbs when there is something to do.
  const climb = useRef({ to: 1, now: up ? 1 : 0, paint: () => {}, wake: () => {} })
  useEffect(() => {
    climb.current.to = up ? 1 : 0
    climb.current.wake()
    if (calm()) climb.current.paint()
  }, [up])
  useEffect(() => {
    const el = ref.current!
    const g = el.getContext('2d')!
    const CELL = 4
    let [frame, last, seen] = [0, 0, true]
    let [w, h] = [0, 0]
    let image: ImageData
    let data: Uint32Array
    const probe = document.createElement('i')
    el.after(probe)
    const color = (name: string) => {
      probe.style.color = `var(${name})`
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      c.fillStyle = getComputedStyle(probe).color
      c.fillRect(0, 0, 1, 1)
      return new Uint32Array(c.getImageData(0, 0, 1, 1).data.buffer)[0]
    }
    let [ink, hot] = [0, 0]
    const tint = () => ([ink, hot] = [color('--ink'), color('--hot')])
    const mouse = { x: -999, y: -999, on: 0 }
    const size = () => {
      w = el.width = Math.max(1, Math.ceil(el.clientWidth / CELL))
      h = el.height = Math.max(1, Math.ceil(el.clientHeight / CELL))
      image = g.createImageData(w, h)
      data = new Uint32Array(image.data.buffer)
      paint(last)
    }
    const paint = (ms: number) => {
      const t = ms / 1000
      const c = climb.current
      c.now = calm() ? c.to : c.now + (c.to - c.now) * 0.07
      mouse.on *= 0.96
      data.fill(0)
      // A sun over the dunes, in the same dots. The land rises toward it, so the left stays calm for reading.
      const low = h < 90 // a strip of land rather than a whole view
      const sr = low ? Math.min(h * 0.36, w * 0.13) : Math.min(h * 0.3, w * 0.13)
      const [sx, sy] = [w * (low ? 0.87 : 0.8), h * ((low ? 0.44 : 0.36) + (1 - c.now) * (low ? 0.2 : 0.4)) + Math.sin(t * 0.12) * (low ? 1 : 2)]
      for (let x = 0; x < w; x++) {
        const a = Math.sin(x * 0.021 + t * 0.22) * 0.5 + Math.sin(x * 0.047 - t * 0.31) * 0.28 + 0.5
        const b = Math.sin(x * 0.014 - t * 0.17 + 2) * 0.6 + Math.sin(x * 0.061 + t * 0.2) * 0.16 + 0.5
        const rise = sun ? 0.35 + 0.95 * Math.min(1, x / w / 0.75) ** 1.6 : 1
        const [top, back] = [h * (0.98 - a * 0.3 * rise), h * ((sun ? 0.97 - 0.15 * rise : 0.82) - b * 0.3 * rise)]
        if (sun) {
          const land = Math.min(top, back)
          for (let y = 0; y < land; y++) {
            const d = Math.hypot(x - sx, y - sy)
            const v = d < sr ? 0.98 - 0.72 * ((y - sy + sr) / (2 * sr)) : d < sr * 1.9 ? 0.16 * (1 - (d - sr) / (sr * 0.9)) : 0
            if (v > BAYER[(y & 7) * 8 + (x & 7)]) data[y * w + x] = hot
          }
        }
        for (let y = Math.max(0, Math.floor(Math.min(top, back, mouse.y - 16))); y < h; y++) {
          let v = y > top ? 0.62 - (y - top) / (h * 0.5) : y > back ? 0.3 - (y - back) / (h * 0.9) : 0
          const r = mouse.on > 0.02 ? Math.hypot(x - mouse.x, y - mouse.y) : 99
          if (r < 16) v += (1 - r / 16) * 0.75 * mouse.on
          if (v > BAYER[(y & 7) * 8 + (x & 7)]) data[y * w + x] = r < 13 ? hot : ink
        }
      }
      g.putImageData(image, 0, 0)
    }
    // The wind lies down after a while, and picks up when someone moves.
    let until = performance.now() + REST
    const loop = (ms: number) => {
      frame = seen && ms < until ? requestAnimationFrame(loop) : 0
      if (ms - last < 40) return
      last = ms
      paint(ms)
    }
    const wake = () => {
      until = performance.now() + REST
      if (seen && !frame) frame = requestAnimationFrame(loop)
    }
    climb.current.wake = wake
    const move = (e: PointerEvent) => {
      wake()
      const b = el.getBoundingClientRect()
      if (e.clientY > b.bottom + 40) return
      Object.assign(mouse, { x: (e.clientX - b.left) / CELL, y: (e.clientY - b.top) / CELL, on: 1 })
    }
    climb.current.paint = () => paint(last)
    tint()
    size()
    const ro = new ResizeObserver(size)
    ro.observe(el)
    const recolor = () => (tint(), paint(last))
    const theme = new MutationObserver(recolor)
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    const dark = matchMedia('(prefers-color-scheme: dark)')
    dark.addEventListener('change', recolor)
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting && !calm()
      if (seen && !frame) frame = requestAnimationFrame(loop)
    })
    io.observe(el)
    if (!calm()) addEventListener('pointermove', move)
    return () => (cancelAnimationFrame(frame), (seen = false), ro.disconnect(), io.disconnect(), theme.disconnect(), dark.removeEventListener('change', recolor), removeEventListener('pointermove', move), probe.remove())
  }, [sun])
  return <canvas ref={ref} className={`dunes ${className}`} aria-hidden />
}

/** A running tide of dots along the top of the chat while the agent works. */
export function Wave() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = ref.current!
    const g = el.getContext('2d')!
    const [CELL, ROWS] = [3, 6]
    const w = (el.width = Math.ceil(el.clientWidth / CELL))
    el.height = ROWS
    g.fillStyle = getComputedStyle(el).color
    const paint = (t: number) => {
      g.clearRect(0, 0, w, ROWS)
      for (let x = 0; x < w; x++) {
        const v = 0.34 + 0.42 * Math.sin(x * 0.06 - t * 3.1) + 0.22 * Math.sin(x * 0.023 + t * 1.7)
        for (let y = 0; y < ROWS; y++) if (v * ((y + 1.5) / ROWS) > BAYER[(y & 7) * 8 + (x & 7)]) g.fillRect(x, y, 1, 1)
      }
    }
    paint(0)
    if (calm()) return
    const timer = setInterval(() => !document.hidden && paint(performance.now() / 1000), 50)
    return () => clearInterval(timer)
  }, [])
  return <canvas ref={ref} className="wave" aria-hidden />
}

/** A small woven pattern made from a name, so every project is easy to tell apart. */
export const Tile = memo(function Tile({ name }: { name: string }) {
  let n = 2166136261
  for (const c of name) n = Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0
  const pick = (k: number, of: number) => (n >>> (k * 5)) % of
  const [a, b, c, round] = [0.35 + pick(0, 5) * 0.22, (pick(1, 7) - 3) * 0.28, pick(2, 6), pick(3, 3) === 0]
  let d = ''
  for (let y = 0; y < 12; y++)
    for (let x = 0; x < 12; x++) {
      const v = 0.5 + 0.5 * Math.sin((round ? Math.hypot(x - 5.5, y - 5.5) * (a + 0.4) : x * a + y * b) + c)
      if (v * 0.92 > BAYER[(y & 7) * 8 + (x & 7)]) d += `M${x} ${y}h1v1h-1z`
    }
  return <svg className="tile" viewBox="0 0 12 12" shapeRendering="crispEdges" aria-hidden style={{ color: `var(--c-${['orange', 'blue', 'green', 'violet', 'teal', 'pink', 'red', 'yellow'][pick(4, 8)]})` }}><path d={d} fill="currentColor" /></svg>
})

type Sketch = { mini: Mini[]; lines: number[][]; r: Rect; w: number; h: number }
/** A canvas in miniature, printed in dots. */
export function Print({ mini, lines, r, w, h }: Sketch) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = ref.current!
    const g = el.getContext('2d')!
    const probe = document.createElement('i')
    el.after(probe)
    const seen = new Map<string, string>()
    const color = (name: string) => {
      if (!seen.has(name)) (probe.style.color = `var(--c-${name})`), seen.set(name, getComputedStyle(probe).color)
      return seen.get(name)!
    }
    const paint = () => {
      seen.clear()
      const [W, H, k] = [(el.width = w), (el.height = h), w / r.w]
      const at = (m: { x: number; y: number }) => [Math.round((m.x - r.x) * k), Math.round((m.y - r.y) * k)]
      const dots = (x: number, y: number, mw: number, mh: number, v: (t: number) => number) => {
        for (let j = Math.max(0, y); j < Math.min(H, y + mh); j++) for (let i = Math.max(0, x); i < Math.min(W, x + mw); i++) if (v((j - y) / mh) > BAYER[(j & 7) * 8 + (i & 7)]) g.fillRect(i, j, 1, 1)
      }
      for (const m of mini) if (m.t === 'section') {
        g.fillStyle = color(m.c ?? 'gray')
        const [x, y] = at(m)
        dots(x, y, Math.round(m.w * k), Math.round(m.h * k), () => 0.07)
      }
      g.fillStyle = color('gray')
      for (const [x1, y1, x2, y2] of lines) {
        const [[ax, ay], [bx, by]] = [at({ x: x1, y: y1 }), at({ x: x2, y: y2 })]
        const n = Math.max(Math.abs(bx - ax), Math.abs(by - ay))
        if (n < 4000) for (let i = 0; i <= n; i += 2) g.fillRect(Math.round(ax + ((bx - ax) * i) / n), Math.round(ay + ((by - ay) * i) / n), 1, 1)
      }
      for (const m of mini) {
        const [x, y] = at(m)
        const [mw, mh] = [Math.max(2, Math.round(m.w * k)), Math.max(2, Math.round(m.h * k))]
        if (m.t === 'section' || x > W || y > H || x + mw < 0 || y + mh < 0) continue
        g.fillStyle = color(m.c ?? (m.t === 'note' ? 'yellow' : 'ink'))
        if (m.t === 'text') {
          // Words, not a bar.
          const [th, top] = [Math.max(1, Math.round(mh * 0.5)), y + Math.round(mh * 0.25)]
          for (let i = 0, n = 0; i < mw; n++) { const word = Math.max(2, Math.round(th * (1.2 + ((n * 7) % 5) * 0.5))); g.fillRect(x + i, top, Math.min(word, mw - i), th); i += word + Math.max(1, Math.round(th * 0.4)) }
        } else if (m.t === 'ink') dots(x, y, mw, mh, () => 0.2)
        else if (mh < 5) g.fillRect(x, y, mw, mh)
        else {
          g.clearRect(x, y, mw, mh)
          const full = m.f === 'solid' ? 0.95 : m.f && m.f !== 'none' ? 0.55 : 0.3
          dots(x, y, mw, mh, (t) => full * (0.25 + 0.75 * t))
          g.fillRect(x + 1, y, mw - 2, 1), g.fillRect(x + 1, y + mh - 1, mw - 2, 1), g.fillRect(x, y + 1, 1, mh - 2), g.fillRect(x + mw - 1, y + 1, 1, mh - 2)
        }
      }
    }
    paint()
    const theme = new MutationObserver(paint)
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    const dark = matchMedia('(prefers-color-scheme: dark)')
    dark.addEventListener('change', paint)
    return () => (theme.disconnect(), dark.removeEventListener('change', paint), probe.remove())
  }, [mini, lines, r.x, r.y, r.w, w, h])
  return <canvas ref={ref} className="print" aria-hidden />
}

import { memo, useEffect, useRef } from 'react'
import { calm, type Camera } from './camera.ts'

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/** Runs `draw` at a low, steady frame rate. Pixel art looks right at 15fps and it stays cheap. */
function ticker(draw: (t: number) => void, fps = 15) {
  draw(2)
  if (calm()) return () => {}
  let frame = 0
  let last = 0
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop)
    if (now - last < 1000 / fps) return
    last = now
    draw(now / 1000)
  }
  frame = requestAnimationFrame(loop)
  return () => cancelAnimationFrame(frame)
}

/** Rolling halftone dots behind everything. They drift a little as you pan. */
export function Field({ cam, theme }: { cam: Camera; theme: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = ref.current!
    const g = el.getContext('2d')!
    const color = css('--field')
    const S = 26
    const size = () => {
      el.width = innerWidth
      el.height = innerHeight
    }
    size()
    addEventListener('resize', size)
    const stop = ticker((t) => {
      g.clearRect(0, 0, el.width, el.height)
      g.fillStyle = color
      const ox = cam.x * cam.k * 0.12
      const oy = cam.y * cam.k * 0.12
      const i0 = Math.floor(ox / S)
      const j0 = Math.floor(oy / S)
      for (let j = j0; j * S - oy < el.height + S; j++)
        for (let i = i0; i * S - ox < el.width + S; i++) {
          const v = Math.sin(i * 0.21 + t * 0.35) + Math.sin(j * 0.27 - t * 0.28) + Math.sin((i + j) * 0.13 + t * 0.2)
          const s = v > 1.7 ? 8 : v > 1.1 ? 6 : v > 0.4 ? 4 : 2
          g.globalAlpha = s === 2 ? 0.55 : 1
          g.fillRect(Math.round(i * S - ox - s / 2), Math.round(j * S - oy - s / 2), s, s)
        }
    })
    return () => (stop(), removeEventListener('resize', size))
  }, [cam, theme])
  return <canvas ref={ref} className="field" aria-hidden />
}

const BAYER = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21]

/** A torus shaded with ordered dithering, with one hot arc travelling around it. */
export const Ring = memo(function Ring({ theme }: { theme: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = ref.current!
    const g = el.getContext('2d')!
    const [w, h] = [el.width, el.height]
    const ink = css('--ink')
    const hot = css('--hot')
    const light = new Float32Array(w * h)
    const depth = new Float32Array(w * h)
    const arc = new Uint8Array(w * h)
    const U = 420
    const V = 110
    return ticker((t) => {
      light.fill(-1)
      depth.fill(-1e9)
      const tilt = 1.18 + Math.sin(t * 0.4) * 0.07
      const [ct, st] = [Math.cos(tilt), Math.sin(tilt)]
      const head = (t * 0.7) % (Math.PI * 2)
      for (let i = 0; i < U; i++) {
        const u = (i / U) * Math.PI * 2
        const [cu, su] = [Math.cos(u), Math.sin(u)]
        const lag = (head - u + Math.PI * 4) % (Math.PI * 2)
        for (let j = 0; j < V; j++) {
          const v = (j / V) * Math.PI * 2
          const [cv, sv] = [Math.cos(v), Math.sin(v)]
          const r = 1 + 0.32 * cv
          const [x, y0, z0] = [r * cu, r * su, 0.32 * sv]
          const y = y0 * ct - z0 * st
          const z = y0 * st + z0 * ct
          const p = 4.6 / (4.6 - z)
          const px = (w / 2 + x * p * w * 0.345) | 0
          const py = (h / 2 + y * p * w * 0.345) | 0
          if (px < 0 || py < 0 || px >= w || py >= h) continue
          const at = py * w + px
          if (z <= depth[at]) continue
          depth[at] = z
          const [nx, ny0, nz0] = [cv * cu, cv * su, sv]
          const ny = ny0 * ct - nz0 * st
          const nz = ny0 * st + nz0 * ct
          light[at] = Math.max(0.05, -ny * 0.62 + nz * 0.5 - nx * 0.38)
          arc[at] = lag < 0.75 ? 1 : 0
        }
      }
      g.clearRect(0, 0, w, h)
      for (const pass of [0, 1]) {
        g.fillStyle = pass ? hot : ink
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const at = y * w + x
            if (light[at] < 0 || arc[at] !== pass) continue
            if (light[at] + pass * 0.25 > (BAYER[(y % 8) * 8 + (x % 8)] + 0.5) / 64) g.fillRect(x, y, 1, 1)
          }
      }
    }, 12)
  }, [theme])
  return <canvas ref={ref} className="ring" width={250} height={134} aria-hidden />
})

/** A little creature grown from the section id. Same id, same creature. */
export const Sprite = memo(function Sprite({ seed }: { seed: string }) {
  let h = 2166136261
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) + 1), (h >>> 8) % 100)
  const cells: [number, number, boolean][] = []
  for (let y = 1; y < 7; y++)
    for (let x = 0; x < 4; x++) {
      const on = y === 3 || rnd() < 30 + x * 16
      if (!on || (y === 3 && x === 2)) continue // the gap is an eye
      const hot = y > 4 && rnd() < 14
      cells.push([x, y, hot])
      if (x < 3) cells.push([6 - x, y, hot])
    }
  return (
    <svg className="sprite" viewBox="0 0 7 7" aria-hidden shapeRendering="crispEdges">
      {cells.map(([x, y, hot]) => <rect key={`${x},${y}`} x={x} y={y} width={1} height={1} className={hot ? 'hot' : ''} />)}
    </svg>
  )
})

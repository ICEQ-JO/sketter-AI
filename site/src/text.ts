// The Apollo 11 canvas, written out as the text an agent would read, then folded into its map.
import { FULL, MAP, RGB } from './wall.ts'
import { BAYER } from '../../web/dither.tsx'

export function wall(el: HTMLCanvasElement, count: HTMLElement) {
  const g = el.getContext('2d')!
  const [W, H] = [256, 60]
  const bin = atob(RGB)
  const col: string[] = []
  for (let i = 0; i < W * H; i++) {
    const [r, q, b] = [0, 1, 2].map((k) => bin.charCodeAt(i * 3 + k))
    const m = Math.max(r, q, b)
    const k = m < 40 ? 2.1 : Math.min(2.4, (255 / m) * Math.min(1, 0.45 + m / 210))
    col.push(`rgb(${[r, q, b].map((v) => Math.round(Math.min(255, v * k + 14) / 12) * 12).join()})`)
  }
  const M: [string, number, number, number][] = []
  ;(MAP as string[]).forEach((l, y) => { for (let x = 0; x < l.length; x++) if (l[x] !== ' ') M.push([l[x], 20 + x * 7.9, 26 + y * 16.8, y]) })
  const keep = new Map<number, number>()
  M.forEach((_, i) => keep.set(Math.floor((i * FULL.length) / M.length), i))
  const mix = (a: number, b: number, k: number) => a + (b - a) * k
  const io = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2)
  const cl = (k: number) => Math.max(0, Math.min(1, k))
  let was = -1
  const draw = (t: number) => {
    if (t === was) return
    was = t
    g.clearRect(0, 0, 1920, 1080)
    g.textBaseline = 'top'
    g.font = '500 14.5px "Geist Mono Variable", monospace'
    const off = cl(t / 0.45)
    for (let i = 0; i < W * H; i++) {
      const c = FULL[i]
      if (!c || c === ' ' || (t > 0 && (keep.has(i) || off > BAYER[((i / W) & 7) * 8 + (i & 7)]))) continue
      g.fillStyle = col[i]
      g.fillText(c, (i % W) * 7.5, ((i / W) | 0) * 18 + 1)
    }
    if (t > 0) {
      g.font = '500 13.2px "Geist Mono Variable", monospace'
      for (const [i, n] of keep) {
        const m = M[n]
        const k = io(cl((t - 0.12 - (n % 97) * 0.0015 - m[3] * 0.003) / 0.5))
        g.fillStyle = k < 0.6 ? col[i] : m[3] === 0 || MAP[m[3]][0] === '#' ? '#ff6a47' : '#dfe3e5'
        g.fillText(k < 0.5 ? FULL[i] : m[0], mix((i % W) * 7.5, m[1], k), mix(((i / W) | 0) * 18, m[2], k) + Math.sin(k * Math.PI) * ((n % 7) - 3) * 22)
      }
    }
    count.textContent = Math.round(mix(15135, 4703, io(cl((t - 0.1) / 0.75)))).toLocaleString('en-US')
  }
  document.fonts?.ready.then(() => { const t = Math.max(0, was); was = -1; draw(t) })
  return { draw }
}

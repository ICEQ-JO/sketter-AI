// Where arrows meet things. Shared by the browser and the server.
import type { Arrow, End, Item, Side } from './types.ts'

export type Rect = { x: number; y: number; w: number; h: number }
export type P = { x: number; y: number }
export const SIDES: Side[] = ['top', 'right', 'bottom', 'left']
const DIR: Record<Side, P> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } }

export const sidePoint = (r: Rect, s: Side, gap = 0): P => ({ x: r.x + r.w / 2 + DIR[s].x * (r.w / 2 + gap), y: r.y + r.h / 2 + DIR[s].y * (r.h / 2 + gap) })
export const middle = (r: Rect): P => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

/** The two sides that face each other best. */
function facing(a: Rect, b: Rect): [Side, Side] {
  const gapX = Math.max(b.x - a.x - a.w, a.x - b.x - b.w)
  const gapY = Math.max(b.y - a.y - a.h, a.y - b.y - b.h)
  if (gapX >= gapY) return b.x + b.w / 2 >= a.x + a.w / 2 ? ['right', 'left'] : ['left', 'right']
  return b.y + b.h / 2 >= a.y + a.h / 2 ? ['bottom', 'top'] : ['top', 'bottom']
}

/** Where a line from the middle toward `to` leaves the outline. */
function edge(r: Rect, shape: string | undefined, to: P, gap: number): P {
  const c = middle(r)
  const [dx, dy] = [to.x - c.x, to.y - c.y]
  const len = Math.hypot(dx, dy) || 1
  const [a, b] = [r.w / 2, r.h / 2]
  const t =
    shape === 'ellipse' ? 1 / Math.hypot(dx / a, dy / b)
    : shape === 'diamond' ? 1 / (Math.abs(dx) / a + Math.abs(dy) / b)
    : Math.min(a / Math.abs(dx || 1e-9), b / Math.abs(dy || 1e-9))
  const k = t + gap / len
  return { x: c.x + dx * k, y: c.y + dy * k }
}

export type Route = { d: string; pts: P[]; a: P; b: P; mid: P; angleA: number; angleB: number }
const GAP = 7

export function route(arrow: Pick<Arrow, 'from' | 'to' | 'line' | 'fromSide' | 'toSide'>, get: (id: string) => Item | undefined): Route | null {
  const box = (e: End): { r: Rect; item?: Item } | null => {
    if (typeof e !== 'string') return { r: { ...e, w: 0, h: 0 } }
    const item = get(e)
    return item ? { r: item, item } : null
  }
  const [A, B] = [box(arrow.from), box(arrow.to)]
  if (!A || !B) return null
  const line = arrow.line ?? 'curve'
  const angle = (p: P, q: P) => Math.atan2(q.y - p.y, q.x - p.x)
  const [autoA, autoB] = facing(A.r, B.r)
  const [sa, sb] = [arrow.fromSide ?? autoA, arrow.toSide ?? autoB]
  const [ga, gb] = [A.item ? GAP : 0, B.item ? GAP : 0]

  if (line === 'straight') {
    const a = arrow.fromSide && A.item ? sidePoint(A.r, sa, ga) : A.item ? edge(A.r, A.item.shape, arrow.toSide ? sidePoint(B.r, sb) : middle(B.r), ga) : middle(A.r)
    const b = arrow.toSide && B.item ? sidePoint(B.r, sb, gb) : B.item ? edge(B.r, B.item.shape, a, gb) : middle(B.r)
    return { d: `M${n(a)}L${n(b)}`, pts: [a, b], a, b, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, angleA: angle(b, a), angleB: angle(a, b) }
  }

  const [a, b] = [sidePoint(A.r, sa, ga), sidePoint(B.r, sb, gb)]
  const [da, db] = [DIR[sa], DIR[sb]]
  if (line === 'curve') {
    const far = Math.hypot(b.x - a.x, b.y - a.y)
    const along = Math.abs(da.x ? b.x - a.x : b.y - a.y)
    const c = Math.min(Math.max(along / 2, Math.min(far / 2, 60)), 400)
    const [p, q] = [{ x: a.x + da.x * c, y: a.y + da.y * c }, { x: b.x + db.x * c, y: b.y + db.y * c }]
    const at = (t: number): P => {
      const u = 1 - t
      const f = (k: 'x' | 'y') => u ** 3 * a[k] + 3 * u * u * t * p[k] + 3 * u * t * t * q[k] + t ** 3 * b[k]
      return { x: f('x'), y: f('y') }
    }
    return { d: `M${n(a)}C${n(p)} ${n(q)} ${n(b)}`, pts: Array.from({ length: 17 }, (_, i) => at(i / 16)), a, b, mid: at(0.5), angleA: angle(at(0.06), a), angleB: angle(at(0.94), b) }
  }

  // Elbow: step out of each side, then join with right angles.
  const step = 22
  const [s, e] = [{ x: a.x + da.x * step, y: a.y + da.y * step }, { x: b.x + db.x * step, y: b.y + db.y * step }]
  const via: P[] = []
  if (da.x && db.x) {
    if (da.x !== db.x && (e.x - s.x) * da.x >= 0) via.push({ x: (s.x + e.x) / 2, y: s.y }, { x: (s.x + e.x) / 2, y: e.y })
    else if (da.x === db.x) {
      const x = da.x > 0 ? Math.max(s.x, e.x) : Math.min(s.x, e.x)
      via.push({ x, y: s.y }, { x, y: e.y })
    } else via.push({ x: s.x, y: (s.y + e.y) / 2 }, { x: e.x, y: (s.y + e.y) / 2 })
  } else if (da.y && db.y) {
    if (da.y !== db.y && (e.y - s.y) * da.y >= 0) via.push({ x: s.x, y: (s.y + e.y) / 2 }, { x: e.x, y: (s.y + e.y) / 2 })
    else if (da.y === db.y) {
      const y = da.y > 0 ? Math.max(s.y, e.y) : Math.min(s.y, e.y)
      via.push({ x: s.x, y }, { x: e.x, y })
    } else via.push({ x: (s.x + e.x) / 2, y: s.y }, { x: (s.x + e.x) / 2, y: e.y })
  } else via.push(da.x ? { x: e.x, y: s.y } : { x: s.x, y: e.y })
  const raw = [a, s, ...via, e, b]
  // Drop repeats and points on a straight run.
  const pts = raw.filter((p, i) => i === 0 || Math.hypot(p.x - raw[i - 1].x, p.y - raw[i - 1].y) > 0.5).filter((p, i, l) => i === 0 || i === l.length - 1 || Math.abs((p.x - l[i - 1].x) * (l[i + 1].y - p.y) - (p.y - l[i - 1].y) * (l[i + 1].x - p.x)) > 0.5)
  let d = `M${n(pts[0])}`
  for (let i = 1; i < pts.length - 1; i++) {
    const [p, c, q] = [pts[i - 1], pts[i], pts[i + 1]]
    const r = Math.min(14, Math.hypot(c.x - p.x, c.y - p.y) / 2, Math.hypot(q.x - c.x, q.y - c.y) / 2)
    const to = (z: P) => {
      const l = Math.hypot(z.x - c.x, z.y - c.y) || 1
      return { x: c.x + ((z.x - c.x) / l) * r, y: c.y + ((z.y - c.y) / l) * r }
    }
    d += `L${n(to(p))}Q${n(c)} ${n(to(q))}`
  }
  d += `L${n(pts.at(-1)!)}`
  // The label sits on the longest run.
  let mid = middle({ ...pts[0], w: 0, h: 0 })
  let best = -1
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
    if (l > best) (best = l), (mid = { x: (pts[i].x + pts[i - 1].x) / 2, y: (pts[i].y + pts[i - 1].y) / 2 })
  }
  return { d, pts, a, b, mid, angleA: angle(pts[1], a), angleB: angle(pts.at(-2)!, b) }
}
const n = (p: P) => `${Math.round(p.x * 10) / 10} ${Math.round(p.y * 10) / 10}`

export const inside = (o: Rect, r: Rect) => r.x >= o.x && r.y >= o.y && r.x + r.w <= o.x + o.w && r.y + r.h <= o.y + o.h

/** How long text is, counted in Latin letters. Chinese, Japanese, Korean and emoji take nearly twice the room, and marks take none. */
export const wide = (s: string) => [...s].reduce((n, c) => n + (/\p{Mn}/u.test(c) ? 0 : /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u.test(c) ? 1.8 : 1), 0)

export const bounds = (r: Rect[]): Rect | null => {
  if (!r.length) return null
  const x = Math.min(...r.map((b) => b.x))
  const y = Math.min(...r.map((b) => b.y))
  return { x, y, w: Math.max(...r.map((b) => b.x + b.w)) - x, h: Math.max(...r.map((b) => b.y + b.h)) - y }
}

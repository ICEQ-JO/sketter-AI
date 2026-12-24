// What a press on the canvas does while it is held: each tool, and what it shows before anything is saved.
import { useRef, useState, type RefObject } from 'react'
import { inside as holds, route, SIDES, sidePoint, type P } from '../src/geometry.ts'
import type { Arrow, Doc, End, Item, Op, ShapeKind, Side } from '../src/types.ts'
import { brush, only } from './brush.ts'
import { bounds, type Camera, type Rect } from './camera.ts'
import type { Look } from './panels.tsx'

export type Tool = 'select' | 'hand' | 'shape' | 'arrow' | 'line' | 'pen' | 'text' | 'note' | 'section' | 'eraser' | 'mark'
export type Wire = { from: End; to: End; id?: string; fromSide?: Side; toSide?: Side; line?: Arrow['line']; end?: Arrow['end'] }
export type Drag = { move?: (p: P, e: PointerEvent) => void; up?: (p: P, e: PointerEvent, moved: boolean) => void }

export const RATIO = new Set(['image', 'video', 'youtube', 'ink', 'text'])
export const hit = (i: Rect, p: P, pad = 0) => p.x >= i.x - pad && p.x <= i.x + i.w + pad && p.y >= i.y - pad && p.y <= i.y + i.h + pad
const pinned = (a: Pick2, get: (id: string) => Item | undefined) => {
  // Keep a side only when the automatic choice would differ, so lines stay sensible when things move.
  const auto = route({ from: a.from, to: a.to, line: a.line }, get)
  const held = route(a, get)
  const same = (p?: P, q?: P) => !!p && !!q && Math.hypot(p.x - q.x, p.y - q.y) < 2
  return { fromSide: a.fromSide && !same(auto?.a, held?.a) ? a.fromSide : undefined, toSide: a.toSide && !same(auto?.b, held?.b) ? a.toSide : undefined }
}
type Pick2 = { from: End; to: End; line?: Arrow['line']; fromSide?: Side; toSide?: Side }

/** The fingers on the canvas, and what is being dragged or drawn right now. None of it is saved. */
export function usePointer(cam: Camera, stage: RefObject<HTMLDivElement | null>, touched: RefObject<number>) {
  const [move, setMove] = useState<Record<string, Partial<Item>>>({}) // live drag, before it is saved
  const [moveArrow, setMoveArrow] = useState<Record<string, Partial<Arrow>>>({})
  const [guides, setGuides] = useState<Rect[]>([])
  const [box, setBox] = useState<(Rect & { tool?: Tool }) | null>(null)
  const [stroke, setStroke] = useState<number[] | null>(null)
  const [wire, setWire] = useState<Wire | null>(null)
  const [rubbed, setRubbed] = useState<string[]>([])
  const space = useRef(false)
  const fingers = useRef(new Map<number, P>())
  const pinched = useRef(false)

  /** Follow a press until it ends. click runs when it never moved. */
  const follow = (e: React.PointerEvent, g: Drag, click: () => void) => {
    const start = { x: e.clientX, y: e.clientY }
    fingers.current.set(e.pointerId, start)
    pinched.current = fingers.current.size > 1
    const el = stage.current!
    el.setPointerCapture(e.pointerId)
    let moved = false
    const onMove = (m: PointerEvent) => {
      const was = fingers.current.get(m.pointerId)
      if (!was) return
      const other = [...fingers.current].find(([k]) => k !== m.pointerId)?.[1]
      const now = { x: m.clientX, y: m.clientY }
      if (other) {
        // Two fingers move and zoom, whatever the tool.
        if (m.pointerId !== e.pointerId) return
        pinched.current = true
        cam.pan((now.x - was.x) / 2, (now.y - was.y) / 2)
        cam.zoomAt((now.x + other.x) / 2, (now.y + other.y) / 2, Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y)))
      } else if (m.pointerId === e.pointerId && !pinched.current) {
        if (Math.hypot(now.x - start.x, now.y - start.y) > 3) moved = true
        if (moved) g.move?.(cam.toWorld(now.x, now.y), m)
      }
      fingers.current.set(m.pointerId, now)
    }
    const onUp = (u: PointerEvent) => {
      if (u.pointerId !== e.pointerId) return
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
      fingers.current.delete(e.pointerId)
      touched.current = Date.now()
      if (pinched.current || u.type === 'pointercancel') {
        setBox(null), setStroke(null), setWire(null), setGuides([]), setMove({}), setMoveArrow({}), setRubbed([])
        if (!fingers.current.size) pinched.current = false
        return
      }
      g.up?.(cam.toWorld(u.clientX, u.clientY), u, moved)
      if (!moved) click()
    }
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
  }
  return { move, setMove, moveArrow, setMoveArrow, guides, setGuides, box, setBox, stroke, setStroke, wire, setWire, rubbed, setRubbed, space, follow }
}

/** What the tools need to know about the canvas, and how they change it. */
type Canvas = {
  doc: Doc | undefined
  all: Item[]
  tool: Tool
  kind: ShapeKind // what the shape tool draws
  find: (id: string) => Item | undefined
  itemAt: (p: P, pad?: number) => Item | undefined
  withGroup: (ids: string[]) => string[]
  fresh: (want: string) => string // a name that is not taken
  shapeItem: (r: Rect, look?: Look, k?: ShapeKind) => Item
  add: (item: Item, ...more: Op[]) => Promise<void>
  run: (...list: Op[]) => Promise<unknown>
  setSel: (ids: string[]) => void
  setTool: (t: Tool) => void
}

/** One drag for each tool. They keep the canvas as it was when the press began. */
export function drags(cam: Camera, { setMove, setMoveArrow, setGuides, setBox, setStroke, setWire, setRubbed }: ReturnType<typeof usePointer>, { doc, all, tool, kind, find, itemAt, withGroup, fresh, shapeItem, add, run, setSel, setTool }: Canvas) {
  const pan = (): Drag => {
    const way: (P & { t: number })[] = []
    return {
      move: (_, m) => {
        const last = way.at(-1)
        if (last) cam.pan(m.clientX - last.x, m.clientY - last.y)
        way.push({ x: m.clientX, y: m.clientY, t: m.timeStamp })
      },
      // Let go while moving and the canvas glides on at that speed. Stop first and it stays put.
      up: (_, u) => {
        const [first, last] = [way.find((p) => u.timeStamp - p.t < 90), way.at(-1)]
        if (!first || !last || last.t - first.t < 8) return
        const [vx, vy] = [(last.x - first.x) / (last.t - first.t), (last.y - first.y) / (last.t - first.t)]
        const slow = Math.min(1, 5 / Math.max(0.01, Math.hypot(vx, vy)))
        if (Math.hypot(vx, vy) > 0.25) cam.glide({ x: vx * slow * 200, y: vy * slow * 200 }, 200)
      },
    }
  }
  const drawBox = (w0: P): Drag => {
    let r: Rect | null = null
    const square = (p: P, even: boolean) => {
      let [dx, dy] = [p.x - w0.x, p.y - w0.y]
      if (even) (dx = Math.sign(dx || 1) * Math.max(Math.abs(dx), Math.abs(dy))), (dy = Math.sign(dy || 1) * Math.abs(dx))
      return { x: Math.min(w0.x, w0.x + dx), y: Math.min(w0.y, w0.y + dy), w: Math.abs(dx), h: Math.abs(dy) }
    }
    return {
      move: (p, m) => setBox({ ...(r = square(p, m.shiftKey)), tool }),
      up: () => {
        setBox(null)
        setTool('select')
        const tiny = !r || r.w < 12 || r.h < 12
        if (tool === 'section') {
          const b = tiny ? { x: w0.x, y: w0.y, w: 1000, h: 640 } : r!
          return add({ ...only(brush('section'), 'section'), type: 'section', id: fresh('section'), title: 'Section', x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) })
        }
        if (tool === 'note') return add({ ...only(brush('note'), 'note'), type: 'note', id: fresh('note'), title: '', text: '', auto: true, x: Math.round(tiny ? w0.x - 110 : r!.x), y: Math.round(tiny ? w0.y - 70 : r!.y), w: Math.round(tiny ? 220 : Math.max(120, r!.w)), h: 140 })
        const size = { ellipse: [180, 110], diamond: [200, 140], cylinder: [160, 120], triangle: [180, 140], cloud: [220, 140], person: [130, 170] }[kind as string] ?? [180, 90]
        add(shapeItem(tiny ? { x: w0.x - size[0] / 2, y: w0.y - size[1] / 2, w: size[0], h: size[1] } : r!))
      },
    }
  }
  const drawInk = (w0: P, e: React.PointerEvent): Drag => {
    const pts = [w0.x, w0.y, e.pressure || 0.5]
    return {
      move: (_, m) => {
        for (const c of m.getCoalescedEvents?.().length ? m.getCoalescedEvents() : [m]) {
          const p = cam.toWorld(c.clientX, c.clientY)
          if (Math.hypot(p.x - pts.at(-3)!, p.y - pts.at(-2)!) * cam.k > 1.5) pts.push(p.x, p.y, c.pointerType === 'mouse' ? 0.5 : c.pressure)
        }
        setStroke([...pts])
      },
      up: async () => {
        if (pts.length >= 9) {
          const b = bounds(Array.from({ length: pts.length / 3 }, (_, i) => ({ x: pts[i * 3], y: pts[i * 3 + 1], w: 0, h: 0 })))!
          await run({ op: 'add', item: { ...only(brush('ink'), 'ink'), type: 'ink', id: fresh('drawing'), x: Math.round(b.x), y: Math.round(b.y), w: Math.max(4, Math.round(b.w)), h: Math.max(4, Math.round(b.h)), pts: pts.map((v, i) => (i % 3 === 0 ? Math.round((v - b.x) * 10) / 10 : i % 3 === 1 ? Math.round((v - b.y) * 10) / 10 : Math.round(v * 100) / 100)) } })
        }
        setStroke(null)
      },
    }
  }
  const erase = (w0: P): Drag => {
    const got = new Set<string>()
    const rub = (m: { clientX: number; clientY: number }) => {
      for (const el of document.elementsFromPoint(m.clientX, m.clientY)) {
        const id = el.closest<HTMLElement>('[data-id]')?.dataset.id
        if (id && !got.has(id)) withGroup([id]).forEach((x) => got.add(x)), setRubbed([...got])
      }
    }
    const s = cam.toScreen(w0.x, w0.y)
    rub({ clientX: s.x, clientY: s.y })
    return { move: (_, m) => rub(m), up: async () => (got.size && (await run({ op: 'del', ids: [...got] })), setRubbed([])) }
  }
  /** Draw a line, or move one end of it. */
  const drawWire = (start: Wire, end: 'from' | 'to', id?: string): Drag => {
    let w = start
    const fixed = end === 'to' ? 'from' : 'to'
    return {
      move: (p, m) => {
        const over = m.altKey ? undefined : itemAt(p, 14)
        const to: End = over && over.id !== w[fixed] ? over.id : { x: Math.round(p.x), y: Math.round(p.y) }
        let side: Side | undefined
        if (over && typeof to === 'string') side = SIDES.find((s) => Math.hypot(sidePoint(over, s).x - p.x, sidePoint(over, s).y - p.y) * cam.k < 22)
        w = { ...w, [end]: to, [`${end}Side`]: side }
        setWire({ ...w, id })
      },
      up: async (p, _, moved) => {
        const { from, to } = w
        const pin = pinned(w, find)
        if (id) {
          if (moved) await run({ op: 'set-arrow', id, props: { [end]: w[end], [`${end}Side`]: pin[`${end}Side`] ?? (null as unknown as undefined) } })
        } else if (moved && typeof w.to !== 'string' && start.fromSide && typeof from === 'string') {
          // Pulled from a dot into open space: put a box there.
          setWire(null)
          const like = find(from)
          const k = like?.type === 'shape' && like.shape !== 'diamond' ? like.shape! : 'round'
          const item = shapeItem({ x: p.x - 90, y: p.y - 45, w: 180, h: 90 }, like?.type === 'shape' ? like : brush('shape'), k)
          return add(item, { op: 'arrow', arrow: { ...only(brush('arrow'), 'arrow'), from, to: item.id } })
        } else if (moved) {
          const aid = fresh('arrow')
          const line = tool === 'line'
          if (await run({ op: 'arrow', arrow: { ...only(brush('arrow'), 'arrow'), id: aid, from, to, ...pin, ...(line && { line: 'straight', end: 'none' }) } })) setSel([aid])
          setTool('select')
        }
        setWire(null)
      },
    }
  }
  const resize = (dir: string, w0: P, origin: Item[]): Drag => {
    const o = bounds(origin)!
    let list: Record<string, Partial<Item>> = {}
    return {
      move: (p, m) => {
        const [dx, dy] = [p.x - w0.x, p.y - w0.y]
        const [l, t] = [dir.includes('w'), dir.includes('n')]
        let w = Math.max(12, dir.includes('e') ? o.w + dx : l ? o.w - dx : o.w)
        let h = Math.max(12, dir.includes('s') ? o.h + dy : t ? o.h - dy : o.h)
        if (dir.length === 2 && (origin.length > 1 || RATIO.has(origin[0].type)) !== m.shiftKey) {
          const s = Math.max(w / o.w, h / o.h)
          ;[w, h] = [o.w * s, o.h * s]
        }
        const [sx, sy] = [w / o.w, h / o.h]
        const [x, y] = [l ? o.x + o.w - w : o.x, t ? o.y + o.h - h : o.y]
        list = Object.fromEntries(origin.map((i) => [i.id, {
          x: Math.round(x + (i.x - o.x) * sx), y: Math.round(y + (i.y - o.y) * sy), w: Math.round(i.w * sx), h: Math.round(i.h * sy),
          ...(i.type === 'text' && { size: Math.max(8, Math.round((i.size ?? 52) * sx)) }),
          ...(i.auto && i.type === 'html' && dir !== 'e' && dir !== 'w' && { auto: false }),
        }]))
        setMove(list)
      },
      up: () => commit(list),
    }
  }
  const commit = async (list: Record<string, Partial<Item>>, lines: Record<string, Partial<Arrow>> = {}) => {
    const ops = [...Object.entries(list).map(([id, props]): Op => ({ op: 'set', id, props })), ...Object.entries(lines).map(([id, props]): Op => ({ op: 'set-arrow', id, props }))]
    if (ops.length) await run(...ops)
    setMove({})
    setMoveArrow({})
  }
  const slide = (w0: P, ids: string[]): Drag => {
    const held = all.filter((i) => ids.includes(i.id))
    // A section takes along what is inside it.
    const origin = all.filter((i) => ids.includes(i.id) || held.some((s) => s.type === 'section' && s.id !== i.id && holds(s, i)))
    const mine = new Set(origin.map((i) => i.id))
    const lines = doc!.arrows.filter((a) => (ids.includes(a.id) || (typeof a.from !== 'string' && typeof a.to !== 'string' && held.some((s) => s.type === 'section' && hit(s, a.from as P) && hit(s, a.to as P)))) && (typeof a.from !== 'string' || typeof a.to !== 'string'))
    const b = bounds(origin)
    const rest = all.filter((i) => !mine.has(i.id) && i.type !== 'ink')
    let list: Record<string, Partial<Item>> = {}
    let ends: Record<string, Partial<Arrow>> = {}
    return {
      move: (p, m) => {
        let [dx, dy] = [p.x - w0.x, p.y - w0.y]
        if (m.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0)
        const found: Rect[] = []
        if (b && !m.altKey) {
          const at = { x: b.x + dx, y: b.y + dy, w: b.w, h: b.h }
          const v = cam.view()
          const snap = (a: 'x' | 'y', s: 'w' | 'h') => {
            let best = 7 / cam.k
            let by = 0
            let hitLine: { v: number; o: Item } | null = null
            for (const o of rest) {
              if (o.x > v.x + v.w || o.x + o.w < v.x || o.y > v.y + v.h || o.y + o.h < v.y) continue
              for (const l of [o[a], o[a] + o[s] / 2, o[a] + o[s]]) for (const e of [at[a], at[a] + at[s] / 2, at[a] + at[s]]) if (Math.abs(l - e) < best) (best = Math.abs(l - e)), (by = l - e), (hitLine = { v: l, o })
            }
            return { by, line: hitLine as { v: number; o: Item } | null }
          }
          const [sx, sy] = [snap('x', 'w'), snap('y', 'h')]
          dx += sx.by
          dy += sy.by
          at.x += sx.by
          at.y += sy.by
          if (sx.line) found.push({ x: sx.line.v, y: Math.min(at.y, sx.line.o.y), w: 0, h: Math.max(at.y + at.h, sx.line.o.y + sx.line.o.h) - Math.min(at.y, sx.line.o.y) })
          if (sy.line) found.push({ y: sy.line.v, x: Math.min(at.x, sy.line.o.x), h: 0, w: Math.max(at.x + at.w, sy.line.o.x + sy.line.o.w) - Math.min(at.x, sy.line.o.x) })
        }
        setGuides(found)
        list = Object.fromEntries(origin.map((o) => [o.id, { x: Math.round(o.x + dx), y: Math.round(o.y + dy) }]))
        const shift = (e: End): End => (typeof e === 'string' ? e : { x: Math.round(e.x + dx), y: Math.round(e.y + dy) })
        ends = Object.fromEntries(lines.map((a) => [a.id, { from: shift(a.from), to: shift(a.to) }]))
        setMove(list)
        setMoveArrow(ends)
      },
      up: () => (setGuides([]), commit(list, ends)),
    }
  }
  const marquee = (w0: P, keep: string[]): Drag => ({
    move: (p) => {
      const a = { x: Math.min(w0.x, p.x), y: Math.min(w0.y, p.y), w: Math.abs(p.x - w0.x), h: Math.abs(p.y - w0.y) }
      setBox(a)
      const some = all.filter((i) => (i.type === 'section' ? holds(a, i) : i.x < a.x + a.w && i.x + i.w > a.x && i.y < a.y + a.h && i.y + i.h > a.y)).map((i) => i.id)
      const lines = doc!.arrows.filter((l) => { const r = route(l, find); return r && hit(a, r.a) && hit(a, r.b) }).map((l) => l.id)
      setSel([...new Set([...keep, ...withGroup(some), ...lines])])
    },
    up: () => setBox(null),
  })

  return { pan, drawBox, drawInk, erase, drawWire, resize, slide, marquee }
}

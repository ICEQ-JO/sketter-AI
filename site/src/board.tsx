// A small Skitter board: the app's own shapes, arrows and layout, on a web page.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowView, Shape } from '../../web/shapes.tsx'
import { route } from '../../src/geometry.ts'
import { cardSize, layoutBoard, layoutGraph, parseDiagram, sizeFor } from '../../src/diagram.ts'
import { idOf } from '../../src/names.ts'
import type { Arrow, Doc, Item } from '../../src/types.ts'

/** Diagram text to a drawing, the same way the app does it. */
export function draw(text: string): Doc {
  const d = parseDiagram(text)
  const boxes = d.nodes.map((n) => ({ ...n, ...(n.style.card ? cardSize(n.text) : sizeFor(n.text, n.style.size, n.style.shape)) }))
  const linked = new Set(d.links.flatMap((l) => [l.from, l.to]))
  const flowing = new Set(d.groups.filter((g) => g.ids.some((i) => linked.has(i))).flatMap((g) => g.ids))
  const loose = boxes.filter((b) => !linked.has(b.id) && !flowing.has(b.id))
  const flow = boxes.filter((b) => !loose.includes(b))
  const pos = flow.length ? layoutGraph(flow, d.links, d.down, d.groups.map((g) => g.ids)) : new Map<string, { x: number; y: number }>()
  const sets = d.groups.map((g) => loose.filter((b) => g.ids.includes(b.id))).filter((s) => s.length)
  const alone = loose.filter((b) => !d.groups.some((g) => g.ids.includes(b.id)))
  if (alone.length) sets.push(alone)
  if (sets.length) {
    const under = flow.length ? Math.max(...flow.map((b) => pos.get(b.id)!.y + b.h)) + 90 : 0
    for (const [id, p] of layoutBoard(sets)) pos.set(id, { x: p.x, y: p.y + under })
  }
  const items: Item[] = []
  for (const g of d.groups) {
    const inside = boxes.filter((b) => g.ids.includes(b.id)).map((b) => ({ ...pos.get(b.id)!, w: b.w, h: b.h }))
    if (!inside.length) continue
    const [x, y] = [Math.min(...inside.map((i) => i.x)), Math.min(...inside.map((i) => i.y))]
    items.push({ id: `group-${idOf(g.title)}`, type: 'section', title: g.title, color: g.color, x: x - 30, y: y - 34, w: Math.max(...inside.map((i) => i.x + i.w)) - x + 60, h: Math.max(...inside.map((i) => i.y + i.h)) - y + 64 })
  }
  for (const b of boxes) items.push({ type: 'shape', shape: 'round', fill: b.style.color ? 'tint' : 'none', ...b.style, id: b.id, title: '', text: b.text, w: b.w, h: b.h, ...pos.get(b.id)! } as Item)
  return { items, arrows: d.links.map((l, n) => ({ line: 'curve' as const, ...l, id: `a${n}` })) as Arrow[] }
}

type Props = { doc: Doc; content?: Record<string, ReactNode>; onMove?: (i: Item) => void; onMark?: (i: Item) => void; marks?: Record<string, number>; max?: number; pad?: number; label: string }
export function Board({ doc, content = {}, onMove, onMark, marks = {}, max = 1.15, pad = 26, label }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<Record<string, { x: number; y: number }>>({})
  const [top, setTop] = useState<string[]>([])
  const [box, setBox] = useState({ w: 0, h: 0 })
  useEffect(() => setAt({}), [doc])
  useLayoutEffect(() => {
    const el = ref.current!
    const read = () => setBox({ w: el.clientWidth, h: el.clientHeight })
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const [x0, y0] = [Math.min(...doc.items.map((i) => i.x)), Math.min(...doc.items.map((i) => i.y))]
  const [w, h] = [Math.max(...doc.items.map((i) => i.x + i.w)) - x0, Math.max(...doc.items.map((i) => i.y + i.h)) - y0]
  const s = Math.max(0.05, Math.min(max, (box.w - pad * 2) / w, (box.h - pad * 2) / h))
  const items = doc.items.map((i) => ({ ...i, ...at[i.id] }))
  const get = (id: string) => items.find((i) => i.id === id)
  const grab = (e: React.PointerEvent, i: Item) => {
    if (e.button) return
    e.stopPropagation()
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    const [sx, sy, from] = [e.clientX, e.clientY, get(i.id)!]
    const [ix, iy] = [from.x, from.y]
    let moved = false
    setTop((t) => [...t.filter((x) => x !== i.id), i.id])
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return
      moved = true
      setAt((a) => ({ ...a, [i.id]: { x: ix + (ev.clientX - sx) / s, y: iy + (ev.clientY - sy) / s } }))
    }
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      if (!moved && ev.type === 'pointerup' && ev.pointerType !== 'mouse') return onMark?.(i)
      if (moved) onMove?.({ ...i, x: Math.round(ix + (ev.clientX - sx) / s), y: Math.round(iy + (ev.clientY - sy) / s) })
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }
  const nudge = (e: React.KeyboardEvent, i: Item) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (e.key === 'Enter' && onMark) return void (e.preventDefault(), onMark(i))
    if (!d) return
    e.preventDefault()
    const n = { ...get(i.id)! }
    ;(n.x = Math.round(n.x + d[0] * 20)), (n.y = Math.round(n.y + d[1] * 20))
    setAt((a) => ({ ...a, [i.id]: { x: n.x, y: n.y } }))
    onMove?.(n)
  }
  return (
    <div ref={ref} className="fit" role="group" aria-label={label}>
      <div className="plane" style={{ transform: `translate(${(box.w - w * s) / 2 - x0 * s}px,${(box.h - h * s) / 2 - y0 * s}px) scale(${s})` }}>
        {items.map((i) => (
          <div key={i.id} className={`item is-${i.type}`} style={{ left: i.x, top: i.y, width: i.w, height: i.h, fontSize: i.size ?? 22, zIndex: i.type === 'section' ? 0 : 2 + top.indexOf(i.id) + 1, '--c': `var(--c-${i.color || 'ink'})` } as React.CSSProperties}
            {...(i.type !== 'section' && { tabIndex: 0, onPointerDown: (e: React.PointerEvent) => grab(e, i), onDoubleClick: () => onMark?.(i), onKeyDown: (e: React.KeyboardEvent) => e.target === e.currentTarget && nudge(e, i), 'aria-label': `${(i.text || i.title).split('\n')[0]}. Arrow keys move it.` })}>
            {i.type === 'section' && <span className="tag">{i.title}</span>}
            {i.type === 'shape' && <><Shape i={i} /><div className={`words in-${i.shape ?? 'round'} ${i.fill === 'solid' ? 'on-solid' : ''}`}>{i.card ? <div className="label card"><b>{i.text!.split('\n')[0]}</b><span>{i.text!.split('\n').slice(1).join(' ')}</span></div> : <div className="label hand">{i.text}</div>}</div></>}
            {content[i.id]}
            {marks[i.id] && <span className="pin">{marks[i.id]}</span>}
          </div>
        ))}
        <svg className="arrows" aria-hidden>{doc.arrows.map((a) => { const r = route(a, get); return r && <ArrowView key={a.id} a={a} r={r} /> })}</svg>
      </div>
    </div>
  )
}

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { Item } from '../src/types.ts'
import { bounds, type Camera, type Rect } from './camera.ts'

const [W, H] = [172, 112]

/** Shows where you are, only when some of the canvas is out of sight. */
export function Minimap({ items, cam, refresh }: { items: Item[]; cam: Camera; refresh: React.RefObject<() => void> }) {
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLElement>(null)
  const b = useMemo(() => bounds(items), [items])
  const k = b ? Math.min((W - 24) / Math.max(1, b.w), (H - 24) / Math.max(1, b.h)) : 1
  const at = (r: Rect) => ({ x: (r.x - b!.x) * k + (W - b!.w * k) / 2, y: (r.y - b!.y) * k + (H - b!.h * k) / 2, w: r.w * k, h: r.h * k })
  const place = () => {
    if (!b || !box.current || !frame.current) return
    const v = cam.view()
    box.current.classList.toggle('away', b.x >= v.x - 2 && b.y >= v.y - 2 && b.x + b.w <= v.x + v.w + 2 && b.y + b.h <= v.y + v.h + 2)
    const r = at(v)
    const [x, y] = [Math.max(-2, Math.min(W - 6, r.x)), Math.max(-2, Math.min(H - 6, r.y))]
    Object.assign(frame.current.style, { transform: `translate(${x}px, ${y}px)`, width: `${Math.max(8, Math.min(W + 2, r.x + r.w) - x)}px`, height: `${Math.max(8, Math.min(H + 2, r.y + r.h) - y)}px` })
  }
  refresh.current = place
  useLayoutEffect(place)
  useEffect(() => () => void (refresh.current = () => {}), [refresh])
  const picture = useMemo(() => b && items.map((i) => {
    const r = at(i)
    return <rect key={i.id} x={r.x} y={r.y} width={Math.max(1.5, r.w)} height={Math.max(1.5, r.h)} fill={i.type === 'section' ? 'none' : i.type === 'html' ? 'var(--ink)' : `var(--c-${i.color || (i.type === 'note' ? 'yellow' : 'gray')})`} stroke={i.type === 'section' ? 'var(--soft)' : undefined} />
  }), [items, b, k])
  if (!b) return null
  const go = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    const v = cam.view()
    cam.pan(((v.x + v.w / 2) - ((e.clientX - r.left - (W - b.w * k) / 2) / k + b.x)) * cam.k, ((v.y + v.h / 2) - ((e.clientY - r.top - (H - b.h * k) / 2) / k + b.y)) * cam.k)
  }
  return (
    <div className="ui minimap" ref={box} aria-hidden onPointerDown={(e) => (e.currentTarget.setPointerCapture(e.pointerId), go(e))} onPointerMove={(e) => e.buttons && go(e)}>
      <svg width={W} height={H}>{picture}</svg><i ref={frame} />
    </div>
  )
}

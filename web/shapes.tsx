import { memo, useLayoutEffect, useMemo, useRef } from 'react'
import { getStroke } from 'perfect-freehand'
import rough from 'roughjs'
import { ditherPath } from './dither.tsx'
import { route, wide as long, type Route } from '../src/geometry.ts'
import type { Arrow, Item, ShapeKind, Tip } from '../src/types.ts'

const gen = rough.generator()
const seedOf = (s: string) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 1
export const WEIGHT = { 1: 1.6, 2: 2.6, 3: 4.6 }
const DASH = { solid: undefined, dashed: '10 8', dotted: '1.5 7' }

/** The outline of a shape as an SVG path. The second path, if any, is an inner line. */
export function outline(k: ShapeKind, w: number, h: number): string[] {
  switch (k) {
    case 'rect': return [`M0 0H${w}V${h}H0Z`]
    case 'round': {
      const r = Math.min(20, w / 4, h / 4)
      return [`M${r} 0H${w - r}Q${w} 0 ${w} ${r}V${h - r}Q${w} ${h} ${w - r} ${h}H${r}Q0 ${h} 0 ${h - r}V${r}Q0 0 ${r} 0Z`]
    }
    case 'ellipse': return [`M0 ${h / 2}A${w / 2} ${h / 2} 0 1 1 ${w} ${h / 2}A${w / 2} ${h / 2} 0 1 1 0 ${h / 2}Z`]
    case 'diamond': return [`M${w / 2} 0L${w} ${h / 2}L${w / 2} ${h}L0 ${h / 2}Z`]
    case 'triangle': return [`M${w / 2} 0L${w} ${h}L0 ${h}Z`]
    case 'hexagon': {
      const c = Math.min(w * 0.22, h * 0.5)
      return [`M${c} 0H${w - c}L${w} ${h / 2}L${w - c} ${h}H${c}L0 ${h / 2}Z`]
    }
    case 'cylinder': {
      const e = Math.min(16, h / 5)
      return [`M0 ${e}C0 ${-e / 3} ${w} ${-e / 3} ${w} ${e}V${h - e}C${w} ${h + e / 3} 0 ${h + e / 3} 0 ${h - e}Z`, `M0 ${e}C0 ${e * 2.33} ${w} ${e * 2.33} ${w} ${e}`]
    }
    case 'cloud': return [`M${w * 0.24} ${h * 0.94}C${w * -0.03} ${h * 0.98} ${w * -0.05} ${h * 0.5} ${w * 0.15} ${h * 0.46}C${w * 0.12} ${h * 0.12} ${w * 0.4} ${h * 0.02} ${w * 0.5} ${h * 0.2}C${w * 0.62} ${h * -0.02} ${w * 0.88} ${h * 0.1} ${w * 0.84} ${h * 0.42}C${w * 1.05} ${h * 0.46} ${w * 1.04} ${h * 0.98} ${w * 0.76} ${h * 0.94}Z`]
    case 'person': {
      const top = h - 44
      const r = Math.min(top * 0.27, w * 0.2)
      const c = w / 2
      const b = Math.min(w * 0.36, r * 1.9)
      return [`M${c - r} ${r}A${r} ${r} 0 1 1 ${c + r} ${r}A${r} ${r} 0 1 1 ${c - r} ${r}Z`, `M${c - b} ${top}C${c - b} ${r * 2.1} ${c + b} ${r * 2.1} ${c + b} ${top}Z`]
    }
  }
}

export const Shape = memo(function Shape({ i }: { i: Item }) {
  const k = i.shape ?? 'round'
  const sw = WEIGHT[i.weight ?? 1]
  const fill = i.fill ?? 'none'
  const dash = DASH[i.dash ?? 'solid']
  const paths = useMemo(() => {
    const list = outline(k, i.w, i.h)
    if (i.clean) return list.map((d, n) => ({ d, stroke: true, fill: fill !== 'none' && (n === 0 || k === 'person') }))
    return list.flatMap((d, n) => {
      const filled = fill !== 'none' && (n === 0 || k === 'person')
      const small = Math.min(i.w, i.h) < 60
      const drawn = gen.path(d, { roughness: small ? 0.6 : 1.15, bowing: 0.9, seed: seedOf(i.id) + n, strokeWidth: sw, preserveVertices: true, disableMultiStroke: i.dash !== undefined && i.dash !== 'solid', ...(filled && { fill: 'x', fillStyle: fill === 'hatch' ? 'hachure' : 'solid', hachureGap: 9, hachureAngle: -41, fillWeight: 1.4 }) })
      return gen.toPaths(drawn).map((p) => ({ d: p.d, stroke: p.fill === 'none' || !p.fill ? p.stroke !== 'none' : false, fill: p.fill === 'x', hatch: p.stroke === 'x' }))
    })
  }, [k, i.w, i.h, i.id, i.clean, i.dash, fill, sw])
  const dots = useMemo(() => (fill === 'dither' ? ditherPath(i.w, i.h) : ''), [fill, i.w, i.h])
  return (
    <svg className={`shape fill-${fill}`} aria-hidden>
      {dots && <><clipPath id={`clip-${i.id}`}>{outline(k, i.w, i.h).filter((_, n) => !n || k === 'person').map((d, n) => <path key={n} d={d} />)}</clipPath><path className="dots" d={dots} clipPath={`url(#clip-${i.id})`} /></>}
      {paths.map((p, n) =>
        'hatch' in p && p.hatch ? <path key={n} d={p.d} className="hatch" />
        : <path key={n} d={p.d} className={`${p.fill ? 'filled' : ''} ${p.stroke ? 'stroked' : ''}`} strokeWidth={sw} strokeDasharray={p.stroke ? dash : undefined} />)}
    </svg>
  )
}, (a, b) => ['w', 'h', 'shape', 'fill', 'dash', 'weight', 'clean', 'id'].every((k) => a.i[k as 'w'] === b.i[k as 'w']))

/** Pen strokes scale with their box, so they can be resized like anything else. */
export function inkPath(pts: number[], w: number, h: number, weight: 1 | 2 | 3 = 2, at = { x: 0, y: 0 }) {
  let [mx, my] = [1, 1]
  for (let k = 0; k < pts.length; k += 3) (mx = Math.max(mx, pts[k])), (my = Math.max(my, pts[k + 1]))
  const list: number[][] = []
  for (let k = 0; k < pts.length; k += 3) list.push([(pts[k] * w) / mx + at.x, (pts[k + 1] * h) / my + at.y, pts[k + 2]])
  const s = getStroke(list, { size: { 1: 5, 2: 9, 3: 18 }[weight], thinning: 0.55, smoothing: 0.6, streamline: 0.45, simulatePressure: pts[2] === 0.5 && pts[5] === 0.5 })
  if (!s.length) return ''
  return `M${s.map(([x, y], n) => { const q = s[(n + 1) % s.length]; return `${n ? '' : `${x.toFixed(1)} ${y.toFixed(1)}`}Q${x.toFixed(1)} ${y.toFixed(1)} ${((x + q[0]) / 2).toFixed(1)} ${((y + q[1]) / 2).toFixed(1)}` }).join('')}Z`
}
export const Ink = memo(function Ink({ i }: { i: Item }) {
  const d = useMemo(() => inkPath(i.pts ?? [], i.w, i.h, i.weight), [i.pts, i.w, i.h, i.weight])
  return <svg className="shape ink" aria-hidden><path d={d} /></svg>
})

function tip(kind: Tip, p: { x: number; y: number }, angle: number, clean: boolean, size: number) {
  if (kind === 'none') return null
  if (kind === 'dot') return <circle className="tip" cx={p.x} cy={p.y} r={size * 0.36} />
  const at = (a: number, l: number) => `${p.x - Math.cos(angle + a) * l} ${p.y - Math.sin(angle + a) * l}`
  return clean ? <path className="tip" d={`M${p.x} ${p.y}L${at(0.42, size)}L${at(-0.42, size)}Z`} /> : <path className="barb" d={`M${at(0.5, size * 1.1)}L${p.x} ${p.y}L${at(-0.46, size * 1.14)}`} />
}

type ArrowProps = { a: Arrow; r: Route; on?: boolean; flash?: boolean; editing?: boolean; fade?: boolean; born?: number; carries?: string; flowing?: boolean; onLabel?: (text: string) => void }
export const ArrowView = memo(function ArrowView({ a, r, on, flash, fade, born = -1, carries, flowing }: ArrowProps) {
  const sw = WEIGHT[a.weight ?? 1]
  const size = 11 + sw * 2.4
  const seed = seedOf(a.id)
  const d = useMemo(() => {
    if (a.clean) return [r.d]
    // A gentle wobble. Arrows have to stay readable.
    return gen.toPaths(gen.path(r.d, { roughness: 0.7, bowing: 0.6, seed, preserveVertices: true, disableMultiStroke: true })).map((p) => p.d)
  }, [r.d, a.clean, seed])
  return (
    <g className={`arrow ${on ? 'on' : ''} ${flash ? 'flash' : ''} ${fade ? 'rubbed' : ''} ${born >= 0 ? 'born' : ''} ${flowing && carries ? 'flowing' : ''}`} data-id={a.id} style={{ '--c': `var(--c-${a.color || 'ink'})`, '--n': Math.max(0, born) } as React.CSSProperties}>
      <path className="hit" d={r.d} />
      {d.map((p, n) => <path key={n} className="line" d={p} strokeWidth={sw} strokeDasharray={DASH[a.dash ?? 'solid']} />)}
      <g strokeWidth={sw}>
        {tip(a.start ?? 'none', r.a, r.angleA, !!a.clean, size)}
        {tip(a.end ?? 'arrow', r.b, r.angleB, !!a.clean, size)}
      </g>
    </g>
  )
}, (a, b) => a.r.d === b.r.d && a.on === b.on && a.flash === b.flash && a.fade === b.fade && a.born === b.born && a.carries === b.carries && a.flowing === b.flowing && (a.a === b.a || JSON.stringify(a.a) === JSON.stringify(b.a)))

/** The words on an arrow. They stand beside the lines, not in them: Chrome gives every bit of HTML inside a drawing its own layer, and a few hundred make moving around slow. */
export const ArrowLabel = memo(function ArrowLabel({ a, r, editing, fade, born = -1, carries, onLabel }: ArrowProps) {
  if (!a.label && !editing && !carries) return null
  const wide = Math.max(90, (long(a.label ?? '') + long(carries ?? '')) * 11 + 40)
  return (
    <div className={`arrow ${fade ? 'rubbed' : ''} ${born >= 0 ? 'born' : ''}`} data-id={a.id} style={{ left: r.mid.x - wide / 2, top: r.mid.y - 18, width: wide, '--n': Math.max(0, born) } as React.CSSProperties}>
      <Label key={`${a.label}${editing}`} text={a.label ?? ''} editing={!!editing} className={a.clean ? 'clean' : 'hand'} carries={carries} onDone={onLabel} />
    </div>
  )
}, (a, b) => a.r.mid.x === b.r.mid.x && a.r.mid.y === b.r.mid.y && a.editing === b.editing && a.fade === b.fade && a.born === b.born && a.carries === b.carries && a.a.label === b.a.label && a.a.clean === b.a.clean)

function Label({ text, editing, className, carries, onDone }: { text: string; editing: boolean; className: string; carries?: string; onDone?: (t: string) => void }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (!editing) return
    ref.current!.focus()
    getSelection()?.selectAllChildren(ref.current!)
  }, [editing])
  return (
    <div className="arrow-label">
      {(text || editing) && <span ref={ref} dir="auto" className={className} contentEditable={editing ? 'plaintext-only' : undefined} suppressContentEditableWarning role={editing ? 'textbox' : undefined} aria-label={editing ? 'Arrow label' : undefined}
        onBlur={() => editing && onDone?.(ref.current!.innerText.trim())}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter' || e.key === 'Escape') e.preventDefault(), e.currentTarget.blur()
        }}
      >{text}</span>}
      {carries && !editing && <span className="carries">{carries}</span>}
    </div>
  )
}

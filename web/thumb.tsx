// A canvas in small, for the home page and for cards that link to one.
import { framePage, PACK } from './sent.ts'
import { fileUrl } from './util.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AtSign, FileText, Globe, Link2, Music } from 'lucide-react'
import type { Mini, Sketch as Card } from '../src/types.ts'
import { bounds, type Rect } from './camera.ts'
import { Print } from './dither.tsx'

/** How much each kind of thing helps you recognise a canvas. */
const TELLS: Partial<Record<Mini['t'], number>> = { html: 6, image: 6, youtube: 5, video: 4, web: 2, pdf: 1.5, docx: 1.5 }

/** A rectangle with some air around it, in the shape of the picture. */
const around = (r: Rect, by: number, ratio: number): Rect => {
  const w = Math.max(r.w + by * 2, (r.h + by * 2) * ratio)
  return { x: r.x + r.w / 2 - w / 2, y: r.y + r.h / 2 - w / ratio / 2, w, h: w / ratio }
}

type Small = Omit<Card, 'at' | 'news' | 'last' | 'busy' | 'marks'>

/** What to show of a canvas: all of it, or on a big one the part you were in, or else the part that says the most. */
function frameOf(c: Small, ratio: number): Rect {
  const b = bounds(c.mini) ?? { x: 0, y: 0, w: 1600, h: 1000 }
  const pad = (r: Rect, by: number) => around(r, by, ratio)
  if (Math.max(b.w, b.h * ratio) < 3600 || (c.count <= 6 && Math.max(b.w, b.h * ratio) < 7000)) return pad(b, Math.max(40, b.w * 0.04))
  const v = JSON.parse(localStorage.getItem(`skitter-view:${c.project}/${c.name}`) ?? 'null') as { x: number; y: number; k: number } | null
  let was: Rect | null = null
  if (v && v.k > 0.14) {
    const w = Math.max(1500, Math.min(3600, innerWidth / v.k))
    const near = c.mini.filter((m) => m.x < v.x + w / 2 && m.x + m.w > v.x - w / 2 && m.y < v.y + w / ratio / 2 && m.y + m.h > v.y - w / ratio / 2)
    if (near.length > 2) was = { x: v.x - w / 2, y: v.y - w / ratio / 2, w, h: w / ratio }
  }
  // A crowd of boxes says no more than a handful, so boxes stop counting early.
  const says = (r: Rect) => {
    let [rich, plain] = [0, 0]
    for (const m of c.mini) if (m.x >= r.x && m.y >= r.y && m.x + m.w <= r.x + r.w && m.y + m.h <= r.y + r.h) TELLS[m.t] ? (rich += TELLS[m.t]! + (m.p ? 3 : 0)) : plain++
    return rich + Math.min(3, plain * 0.5)
  }
  const views = (c.parts.length ? c.parts : [b]).map((a) => pad({ x: a.x, y: a.y, w: Math.min(a.w, 2600), h: Math.min(a.h, 2600 / ratio) }, 90))
  // Where you were wins, unless another part is far easier to recognise.
  const best = views.reduce((a, r) => (says(r) > says(a) ? r : a))
  return was && says(was) + 4 >= says(best) ? was : best
}

const SIGN: Partial<Record<Mini['t'], typeof Globe>> = { x: AtSign, linkedin: AtSign, web: Globe, pdf: FileText, docx: FileText, file: FileText, audio: Music, embed: Link2 }

/** A canvas printed in dots, with whatever you would recognise it by on top: slides, pictures, pages, names. */
export function Thumb({ c, box: part, spot, few = 4 }: { c: Small; box?: Rect; spot?: Rect; few?: number }) {
  const [w, h] = [240, 150]
  // `part` is one thing on the canvas to look at, with a little around it. `spot` is an exact place.
  const r = useMemo(() => (spot ? around(spot, 0, w / h) : part ? around(part, Math.max(part.w, part.h) * 0.06, w / h) : frameOf(c, w / h)), [c.mini, spot])
  const at = (m: Mini) => ({ left: `${((m.x - r.x) / r.w) * 100}%`, top: `${((m.y - r.y) / r.h) * 100}%`, width: `${(m.w / r.w) * 100}%`, height: `${(m.h / r.h) * 100}%` })
  const el = useRef<HTMLSpanElement>(null)
  const [px, setPx] = useState(0)
  useEffect(() => {
    const ro = new ResizeObserver(() => setPx(el.current?.clientWidth ?? 0))
    ro.observe(el.current!)
    return () => ro.disconnect()
  }, [])
  const k = px / r.w
  const inView = c.mini.filter((m) => m.x < r.x + r.w && m.x + m.w > r.x && m.y < r.y + r.h && m.y + m.h > r.y)
  // Live frames cost something, so only a few, and only where they are big enough to recognise.
  const live = inView.filter((m) => m.t === 'html' && m.id && m.w / r.w > 0.1).slice(0, few)
  const file = (src: string) => fileUrl(c, src)
  const signs = inView.filter((m) => SIGN[m.t] && m.w * k > 26 && m.h * k > 18)
  // Headings stay readable however small the canvas gets, as long as nothing sits to their right.
  const heads = inView.filter((m) => m.t === 'text' && m.s && m.h >= 40 && m.x >= r.x && (m.y + m.h - r.y) * k > 11 && (r.y + r.h - m.y - m.h) * k > 14 && k > 0.08).flatMap((m) => {
    const next = Math.min(r.x + r.w, ...inView.filter((o) => o !== m && o.x > m.x && o.y < m.y + m.h && o.y + o.h > m.y).map((o) => o.x))
    const room = (next - m.x) * k - 6
    return room > 60 ? [{ m, room }] : []
  })
  const named = inView.filter((m) => (m.t === 'shape' || m.t === 'note') && m.s && m.w * k > 58 && m.h * k > 17)
  const drawn = new Set<Mini>([...live, ...signs, ...heads.map((x) => x.m)])
  return (
    <span className="thumb" ref={el} style={{ aspectRatio: `${w} / ${h}` }} aria-hidden>
      <Print mini={inView.filter((m) => !drawn.has(m) && !(m.t === 'text' && (r.y + r.h - m.y - m.h) * k < 14))} lines={c.lines} r={r} w={w} h={h} />
      {inView.map((m, n) => {
        if (m.t === 'video' && m.src) return <video key={n} src={`${file(m.src)}#t=1`} preload="metadata" muted style={at(m)} />
        const pic = m.v ? `https://i.ytimg.com/vi/${m.v}/mqdefault.jpg` : m.t === 'image' && m.src ? file(m.src) : ''
        return pic && <img key={n} src={pic} alt="" loading="lazy" style={at(m)} />
      })}
      {signs.map((m, n) => { const Icon = SIGN[m.t]!; return <span key={n} className="sign" style={at(m)}><Icon />{m.w * k > 56 && <b>{m.s!.replace(/^Post by /, '')}</b>}{m.p && <img src={file(m.p)} alt="" loading="lazy" onError={(e) => e.currentTarget.remove()} />}</span> })}
      {named.map((m, n) => <span key={n} className="named" style={at(m)}><b>{m.s}</b></span>)}
      {heads.map(({ m, room }, n) => <b key={n} className="head" style={{ left: (m.x - r.x) * k, bottom: `${(1 - (m.y + m.h - r.y) / r.h) * 100}%`, maxWidth: room, fontSize: Math.max(10.5, Math.min(22, m.h * k * 0.72)) }}>{m.s}</b>)}
      {!!px && live.map((m) => <span key={m.id} style={{ ...at(m), background: c.look.bg }}><iframe {...(PACK ? { srcDoc: framePage(c.name, m.id!) } : { src: `/frame/${c.project}/${c.name}/${m.id}` })} title="" tabIndex={-1} loading="lazy" sandbox="allow-scripts" style={{ width: m.w, height: m.h, transform: `scale(${k})` }} /></span>)}
    </span>
  )
}

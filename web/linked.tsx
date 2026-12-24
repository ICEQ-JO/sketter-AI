// Links read backwards: who points here and in which sentence, and a map of every canvas by its links.
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Link2, Waypoints, X } from 'lucide-react'
import type { Linked, linkMap, Said } from '../src/backlinks.ts'
import type { Ref } from '../src/wiki.ts'
import { post, type Where } from './api.ts'
import { calm } from './camera.ts'
import { pretty } from './util.ts'
import { Kind, placeOf } from './wl.tsx'

type From = Linked['back'][number]
type Props = { where: Where; id?: string; rev?: number; arrows: { key: string; name: string; label?: string; run: () => void }[]; onGo: (r: Ref) => void; onFollow: (target: string, from?: string) => void; onAll: () => void; onMap: () => void; onClose: () => void }

const Sentence = ({ s }: { s: Said }) => <q>{s.before}<mark>{s.link}</mark>{s.after}</q>

export function LinksPanel({ where, id, rev, arrows, onGo, onFollow, onAll, onMap, onClose }: Props) {
  const [data, setData] = useState<{ id?: string; is: Linked } | null>(null)
  const [again, setAgain] = useState(0)
  useEffect(() => {
    const off = new AbortController()
    // A drag or some typing is many changes. Wait for the last one.
    const t = setTimeout(() => fetch(`/api/linked?${new URLSearchParams({ ...where, ...(id && { id }) })}`, { signal: off.signal }).then((r) => (r.ok ? r.json() : null)).then((is) => is && setData({ id, is }), () => {}), data && data.id === id ? 250 : 0)
    return () => (clearTimeout(t), off.abort())
  }, [where, id, rev, again])
  const d = data?.id === id ? data?.is : undefined
  const row = (r: From, add?: boolean) => (
    <li key={`${r.project}/${r.canvas}/${r.id}`}>
      <button onClick={() => onGo(r)}>
        <b><Kind type={r.type} /><span>{r.name}</span><small>{placeOf(r, where)}</small></b>
        {r.said.map((s, n) => <Sentence key={n} s={s} />)}
      </button>
      {add && <button className="add" onClick={async () => (await post('link-mention', { project: r.project, canvas: r.canvas, id: r.id, to: { ...where, id } })) && setAgain(again + 1)}><Link2 />Link</button>}
    </li>
  )
  const nothing = d && !d.back.length && !d.mentions.length && !d.out.length && !arrows.length && !d.most.length && !d.missing.length && !d.away.length
  return (
    <aside className="ui popover side-panel links" aria-label="Links">
      <header>
        {id && <button className="icon" aria-label="Links to the whole canvas" title="Links to the whole canvas" onClick={onAll}><ArrowLeft /></button>}
        <h2>{id ? 'Links' : 'Canvas links'}</h2>
        <button className="icon" aria-label="Link map" title="Link map" onClick={onMap}><Waypoints /></button>
        <button className="icon" aria-label="Close" onClick={onClose}><X /></button>
      </header>
      {d && (
        <>
          <p className="of">{id ? d.name : pretty(where.canvas)}</p>
          {!!d.back.length && <section><h3>Linked from<i>{d.back.length}</i></h3><ul>{d.back.map((r) => row(r))}</ul></section>}
          {!!d.out.length && <section><h3>Links to<i>{d.out.length}</i></h3><ul>{d.out.map((o) => <li key={o.target}><button data-wl={o.target} onClick={(e) => (e.stopPropagation(), onFollow(o.target))}><b><Kind type={o.to ? (o.to.type ?? 'canvas') : 'new'} /><span>{o.to ? (o.to.id ? o.to.name : pretty(o.to.canvas)) : o.target}</span><small>{o.to ? placeOf(o.to, where) : 'Not made yet'}</small></b></button></li>)}</ul></section>}
          {!!arrows.length && <section><h3>Arrows<i>{arrows.length}</i></h3><ul>{arrows.map((a) => <li key={a.key}><button onClick={a.run}><b><span>{a.name}</span>{a.label && <small>{a.label}</small>}</b></button></li>)}</ul></section>}
          {!!d.missing.length && <section><h3>Not made yet<i>{d.missing.length}</i></h3><ul>{d.missing.map((m) => <li key={m.target}><button onClick={() => onFollow(m.target, m.from[0].id)}><b><Kind type="new" /><span>{m.target}</span><small>{m.from.length > 1 ? `${m.from.length} links` : 'Make it'}</small></b></button></li>)}</ul></section>}
          {!!d.away.length && <section><h3>Links to other canvases</h3><ul>{d.away.map((a) => <li key={`${a.project}/${a.canvas}`}><button onClick={() => onGo({ ...a, name: a.canvas })}><b><Kind type="canvas" /><span>{pretty(a.canvas)}</span><small>{a.project === where.project ? '' : `${pretty(a.project)}, `}{a.n}</small></b></button></li>)}</ul></section>}
          {!!d.most.length && <section><h3>Most linked here</h3><ul>{d.most.map((m) => <li key={m.id}><button onClick={() => onGo({ ...where, id: m.id, name: m.name })}><b><span>{m.name}</span><small>{m.n}</small></b></button></li>)}</ul></section>}
          {!!d.mentions.length && <section><h3>Mentioned, not linked<i>{d.mentions.length}</i></h3><ul>{d.mentions.map((r) => row(r, true))}</ul></section>}
          {nothing && <p>Nothing links here yet. Type <kbd>[[</kbd> in any note or box and pick {id ? 'this name' : 'a name'}. What links here then shows up in this list.</p>}
        </>
      )}
    </aside>
  )
}

// ---------- the link map ----------

type Raw = ReturnType<typeof linkMap>
type Dot = Raw['dots'][number] & { x: number; y: number; vx: number; vy: number; r: number }
type Data = { dots: Dot[]; lines: [Dot, Dot][]; ties: [Dot, Dot][]; alone: number }
type Scope = 'canvas' | 'project' | 'all'
const HUES = ['blue', 'orange', 'green', 'violet', 'pink', 'teal', 'yellow', 'red']
const [W, H] = [1200, 720]

/** This canvas with what it links to and what links to it, one project, or everything. */
function within(raw: Raw, scope: Scope, where: Where): Raw {
  if (scope === 'all') return raw
  const at = new Map(raw.dots.map((d) => [d.key, d]))
  const mine = (k: string) => { const d = at.get(k)!; return d.project === where.project && (scope === 'project' || d.canvas === where.canvas) }
  const lines = raw.lines.filter(([a, b]) => mine(a) || mine(b))
  const near = new Set(lines.flat())
  const homes = new Set([...near].map((k) => `${at.get(k)!.project}/${at.get(k)!.canvas}/`))
  return { lines, dots: raw.dots.filter((d) => near.has(d.key) || homes.has(d.key) || (!d.id && mine(d.key))) }
}

function lay({ dots, lines }: Raw, all: boolean): Data {
  const at = new Map(dots.map((d) => [d.key, d]))
  const homeKey = (k: string) => `${at.get(k)!.project}/${at.get(k)!.canvas}/`
  const used = new Set(lines.flat().map(homeKey))
  const alone = dots.filter((d) => !d.id && !used.has(d.key)).length
  const shown = dots.filter((d) => all || d.id || used.has(d.key))
  const items = shown.filter((d) => d.id).length <= 500
  const placed = new Map<string, Dot>()
  const homes = shown.filter((d) => !d.id)
  homes.forEach((d, n) => {
    const a = (n / homes.length) * Math.PI * 2
    placed.set(d.key, { ...d, x: Math.cos(a) * 320, y: Math.sin(a) * 200, vx: 0, vy: 0, r: 11 + Math.min(12, Math.sqrt(d.n) * 4) })
  })
  // Things start around their own canvas. Too many to tell apart, and only the canvases are drawn.
  if (items) shown.filter((d) => d.id).forEach((d, n) => {
    const h = placed.get(homeKey(d.key))!
    placed.set(d.key, { ...d, x: h.x + Math.cos(n * 2.4) * (30 + (n % 7) * 5), y: h.y + Math.sin(n * 2.4) * (30 + (n % 7) * 5), vx: 0, vy: 0, r: 4.5 + Math.min(8, Math.sqrt(d.n) * 2) })
  })
  const home = (k: string) => placed.get(homeKey(k))!
  const pairs = new Map(lines.map(([a, b]): [Dot, Dot] => [placed.get(a) ?? home(a), placed.get(b) ?? home(b)]).filter(([a, b]) => a !== b).map((p) => [`${p[0].key} ${p[1].key}`, p]))
  const list = [...placed.values()]
  return { dots: list, lines: [...pairs.values()], ties: list.filter((d) => d.id).map((d) => [home(d.key), d]), alone }
}

/** Dots push apart, links pull together, and all of it leans to the middle. */
function settle({ dots, lines, ties }: Data, heat: number) {
  for (let i = 0; i < dots.length; i++)
    for (let j = i + 1; j < dots.length; j++) {
      const [a, b] = [dots[i], dots[j]]
      const [dx, dy] = [a.x - b.x || 0.1, a.y - b.y || 0.1]
      const far = dx * dx + dy * dy
      const push = Math.min(12, ((a.id ? 1 : 5) * (b.id ? 1 : 5) * 260) / (far + 60))
      const d = Math.sqrt(far)
      a.vx += (dx / d) * push, (a.vy += (dy / d) * push), (b.vx -= (dx / d) * push), (b.vy -= (dy / d) * push)
    }
  const pull = ([a, b]: [Dot, Dot], long: number, k: number) => {
    const [dx, dy] = [b.x - a.x, b.y - a.y]
    const d = Math.hypot(dx, dy) || 1
    const f = ((d - long) / d) * k
    a.vx += dx * f, (a.vy += dy * f), (b.vx -= dx * f), (b.vy -= dy * f)
  }
  for (const t of ties) pull(t, 48, 0.09)
  // Two things on one canvas stay side by side, so the line between them does not run through its dot.
  for (const l of lines) l[0].project === l[1].project && l[0].canvas === l[1].canvas ? pull(l, 58, 0.08) : pull(l, 110, 0.025)
  for (const d of dots) {
    d.vx -= d.x * 0.0022, (d.vy -= d.y * 0.0075)
    d.x += d.vx * heat, (d.y += d.vy * heat)
    d.vx *= 0.6, (d.vy *= 0.6)
  }
}

export function LinkMap({ where, onGo, onClose }: { where: Where; onGo: (r: Ref) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [raw, setRaw] = useState<Raw | null>(null)
  const [scope, setScope] = useState<Scope>('all')
  const [cam, setCam] = useState({ x: 0, y: 0, k: 1 }) // moved and zoomed by hand
  const drag = useRef<{ x: number; y: number; far: boolean } | null>(null)
  const [all, setAll] = useState(false)
  const [on, setOn] = useState<string | null>(null)
  const [, draw] = useState(0)
  useEffect(() => {
    ref.current!.showModal()
    ref.current!.focus() // or the first button looks chosen
    fetch('/api/linkmap').then((r) => r.json()).then(setRaw, () => {})
  }, [])
  const data = useMemo(() => {
    if (!raw) return null
    setCam({ x: 0, y: 0, k: 1 })
    const d = lay(within(raw, scope, where), all)
    for (let i = 0; i < (calm() ? 320 : 140); i++) settle(d, 1 - i / 340)
    return d
  }, [raw, all, scope, where])
  // The last bit of settling is shown, so it is clear what belongs together.
  useEffect(() => {
    if (!data || calm()) return
    let [n, id] = [0, 0]
    const step = () => {
      settle(data, 0.55 * (1 - n / 90))
      draw((x) => x + 1)
      if (++n < 90) id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [data])
  const near = useMemo(() => {
    if (!data || !on) return null
    const s = new Set([on])
    for (const [a, b] of [...data.lines, ...data.ties]) a.key === on ? s.add(b.key) : b.key === on && s.add(a.key)
    return s
  }, [data, on])
  const projects = useMemo(() => [...new Set(raw?.dots.map((d) => d.project))], [raw])
  const hue = (p: string) => ({ '--c': `var(--c-${HUES[projects.indexOf(p) % HUES.length]})` }) as React.CSSProperties
  const box = useMemo(() => ({ x: 0, y: 0, w: W, h: H }), [data])
  if (data?.dots.length) {
    const [x, y] = [Math.min(...data.dots.map((d) => d.x - d.r)) - 70, Math.min(...data.dots.map((d) => d.y - d.r)) - 40]
    Object.assign(box, { x, y, w: Math.max(...data.dots.map((d) => d.x + d.r)) + 70 - x, h: Math.max(...data.dots.map((d) => d.y + d.r)) + 50 - y })
  }
  // Words stay one size on screen, however much there is to show.
  const [size, setSize] = useState({ w: W, h: H })
  const svg = useRef<SVGSVGElement>(null)
  useEffect(() => {
    if (!svg.current) return
    const o = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    o.observe(svg.current)
    return () => o.disconnect()
  }, [!!data])
  const u = Math.max(box.w / size.w, box.h / size.h, 0.55) / cam.k
  const [vw, vh] = [size.w * u, size.h * u]
  // A name that is not made yet leads to the thing that asks for it.
  const go = (d: Dot) => { const to = d.missing ? (data!.lines.find((l) => l[1] === d)?.[0] ?? d) : d; onClose(); onGo({ project: to.project, canvas: to.canvas, id: to.missing ? undefined : to.id, name: to.name }) }
  useEffect(() => {
    const el = svg.current
    if (!el) return
    const wheel = (e: WheelEvent) => (e.preventDefault(), setCam((c) => ({ ...c, k: Math.min(6, Math.max(0.5, c.k * Math.exp(-e.deltaY * 0.0016))) })))
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [!!data?.dots.length])
  const name = (d: Dot) => (d.id ? d.name : pretty(d.canvas))
  const words = (d: Dot) => { const n = name(d); return n.length > 30 ? `${n.slice(0, 29)}…` : n }
  // A name goes under its dot, or over it. One that would cover another name or dot waits until you point at it.
  const spots: { x: number; y: number; w: number }[] = []
  const drawn = (data?.dots ?? []).flatMap((d) => {
    const on_ = !d.id || !!near?.has(d.key)
    if (!on_ && (data!.dots.length > 40 || size.w < 700) && cam.k < 1.8) return []
    const w = words(d).length * (d.id ? 6.2 : 7.6) * u
    const free = (y: number) => !spots.some((o) => Math.abs(o.y - y) < 14 * u && Math.abs(o.x - d.x) < (o.w + w) / 2) && !data!.dots.some((o) => o !== d && Math.abs(o.x - d.x) < o.r + w / 2 && Math.abs(o.y - y + 4 * u) < o.r + 6 * u)
    const [under, over] = [d.y + d.r + (d.id ? 13 : 16) * u, d.y - d.r - 7 * u]
    const y = free(under) ? under : free(over) ? over : on_ ? under : null
    if (y === null) return []
    spots.push({ x: d.x, y, w })
    return [{ d, y }]
  })
  return (
    <dialog className="linkmap" tabIndex={-1} ref={ref} aria-label="Link map" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <header>
        <h2>Link map</h2>
        <p>{projects.length > 1 && projects.filter((p) => data?.dots.some((d) => d.project === p)).slice(0, 8).map((p) => <span key={p} style={hue(p)}>{pretty(p)}</span>)}</p>
        <div className="scope" role="group" aria-label="What to show">{([['canvas', 'This canvas'], ['project', 'This project'], ['all', 'Everything']] as const).map(([k, n]) => <button key={k} aria-pressed={scope === k} onClick={() => (setOn(null), setScope(k))}>{n}</button>)}</div>
        {!!data?.alone && <button onClick={() => setAll(!all)}>{all ? 'Hide' : 'Show'} {data.alone} without links</button>}
        <button className="icon" aria-label="Close" onClick={onClose}><X /></button>
      </header>
      {data && !data.dots.length && <p className="none">Nothing is linked here yet. Type <kbd>[[</kbd> in any note or box and pick a name. The map draws itself from there.</p>}
      {!!data?.dots.length && (
        <svg className={`web ${near ? 'some' : ''}`} ref={svg} viewBox={`${box.x + box.w / 2 - vw / 2 + cam.x} ${box.y + box.h / 2 - vh / 2 + cam.y} ${vw} ${vh}`} onPointerLeave={() => setOn(null)}
          onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, far: false } }}
          onPointerMove={(e) => {
            const g = drag.current
            if (!g || !e.buttons) return
            const [dx, dy] = [e.clientX - g.x, e.clientY - g.y]
            if (!g.far && Math.hypot(dx, dy) < 4) return
            if (!g.far) e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { x: e.clientX, y: e.clientY, far: true }
            setCam((c) => ({ ...c, x: c.x - dx * u, y: c.y - dy * u }))
          }}>
          {data.ties.map(([a, b]) => <line key={b.key} className={`tie ${near?.has(b.key) && near.has(a.key) ? 'on' : ''}`} style={hue(b.project)} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />)}
          {data.lines.map(([a, b]) => <line key={`${a.key} ${b.key}`} className={on && (a.key === on || b.key === on) ? 'on' : ''} x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={1.4 * u} />)}
          {data.dots.map((d) => (
            <g key={d.key} role="button" tabIndex={0} aria-label={`${name(d)}, ${d.missing ? 'not made yet' : `${d.n} links`}`} className={`${d.id ? 'thing' : 'place'} ${d.missing ? 'none' : ''} ${near?.has(d.key) ? 'on' : ''} ${!d.id && d.project === where.project && d.canvas === where.canvas ? 'here' : ''}`} style={hue(d.project)} onPointerEnter={() => setOn(d.key)} onFocus={() => setOn(d.key)} onBlur={() => setOn(null)} onClick={() => !drag.current?.far && go(d)} onKeyDown={(e) => e.key === 'Enter' && go(d)}>
              <circle className="reach" cx={d.x} cy={d.y} r={Math.max(d.r, 14 * u)} />
              <circle cx={d.x} cy={d.y} r={d.r} strokeWidth={2 * u} />
            </g>
          ))}
          {drawn.map(({ d, y }) => <text key={d.key} className={`${d.id ? 'thing' : 'place'} ${near?.has(d.key) ? 'on' : ''}`} x={d.x} y={y} fontSize={(d.id ? 11.5 : 13.5) * u} strokeWidth={4 * u}>{words(d)}</text>)}
        </svg>
      )}
    </dialog>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff, GripVertical, LayoutGrid, Play, X } from 'lucide-react'
import { mini } from '../src/areas.ts'
import type { At, Show, Stop } from '../src/deck.ts'
import type { Doc } from '../src/types.ts'
import { bounds } from './camera.ts'
import { Thumb } from './home.tsx'

/** Names often carry their own number, which would stand beside ours. */
const plain = (name: string) => name.replace(/^\d+\s*[.·:)/-]?\s+(?=\S)/, '')

export type Pictures = { project: string; canvas: string; doc: Doc; bg: string }
/** What a stop looks like, small. */
function Look({ s, from }: { s: Stop; from: Pictures }) {
  const card = useMemo(() => {
    const on = new Set(s.ids)
    const mid = new Map(from.doc.items.filter((i) => on.has(i.id)).map((i) => [i.id, [i.x + i.w / 2, i.y + i.h / 2]]))
    const lines = from.doc.arrows.flatMap((a) => (typeof a.from === 'string' && typeof a.to === 'string' && mid.has(a.from) && mid.has(a.to) ? [[...mid.get(a.from)!, ...mid.get(a.to)!]] : []))
    return { project: from.project, name: from.canvas, look: { bg: from.bg, fg: '', accent: '' }, mini: from.doc.items.filter((i) => on.has(i.id)).map(mini), lines, count: on.size, parts: [] }
  }, [s, from.doc, from.bg])
  const by = s.pad ? s.r.w * 0.05 : 0
  const spot = useMemo(() => ({ x: s.r.x - by, y: s.r.y - by, w: s.r.w + by * 2, h: s.r.h + by * 2 }), [s])
  return <Thumb c={card} spot={spot} />
}

const SWIPE = 60
export type Veil = 'black' | 'end' | null
type Props = { deck: Stop[]; at: At; from: Pictures; typed: string; veil: Veil; onKey: (key: string) => void; onGo: (n: number, m?: number) => void; onStop: () => void; list: boolean; setList: (on: boolean) => void; stir: React.RefObject<() => void> }

/** What is on top of the slide. The bar gets out of the way, and the pointer with it, until you move. */
export function Presenting({ deck, at, from, typed, veil, onKey, onGo, onStop, list, setList, stir }: Props) {
  const [idle, setIdle] = useState(false)
  const timer = useRef(0)
  const all = useRef<HTMLOListElement>(null)
  const s = deck[at.n]
  const more = s?.more ?? []
  const seen = more[at.m] ?? s
  stir.current = () => {
    setIdle(false)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setIdle(true), 2600)
  }
  useEffect(() => stir.current(), [at.n, at.m, typed])
  useEffect(() => {
    let touch: Touch | null = null
    const moved = () => stir.current()
    const down = (e: TouchEvent) => void (touch = e.touches.length === 1 && !(e.target as Element).closest('.ui') ? e.touches[0] : null)
    const up = (e: TouchEvent) => {
      const [dx, dy] = touch ? [e.changedTouches[0].clientX - touch.clientX, e.changedTouches[0].clientY - touch.clientY] : [0, 0]
      if (Math.max(Math.abs(dx), Math.abs(dy)) > SWIPE) onKeyRef.current(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'ArrowRight' : 'ArrowLeft') : dy < 0 ? 'ArrowDown' : 'ArrowUp')
    }
    addEventListener('pointermove', moved)
    addEventListener('touchstart', down)
    addEventListener('touchend', up)
    return () => (clearTimeout(timer.current), removeEventListener('pointermove', moved), removeEventListener('touchstart', down), removeEventListener('touchend', up))
  }, [])
  const onKeyRef = useRef(onKey)
  onKeyRef.current = onKey
  useEffect(() => void (list && all.current?.querySelector('.now')?.scrollIntoView({ block: 'nearest' })), [list, at.n])
  return (
    <>
      {headed(seen) && !veil && <div className="caption">{seen.topic && <small>{seen.topic}</small>}{seen.named && <b>{s.name}</b>}</div>}
      {veil && <div className="curtain" onClick={() => onKey('ArrowLeft')}>{veil === 'end' && <><b>The end</b><p>Esc goes back to the canvas</p></>}</div>}
      {list && (
        <ol className="ui overview" ref={all}>
          {deck.map((x, n) => (
            <li key={x.id}>
              {x.topic && x.topic !== deck[n - 1]?.topic && x.topic !== deck[n - 1]?.name && <small className="topic">{x.topic}</small>}
              <button className={n === at.n ? 'now' : ''} onClick={() => (onGo(n), setList(false))}><Look s={x} from={from} /><span><small>{n + 1}</small><b>{plain(x.name)}</b>{!!x.more.length && <small>+{x.more.length}</small>}</span></button>
            </li>
          ))}
        </ol>
      )}
      <div className={`ui deck ${idle && !list ? 'idle' : ''}`}>
        <button className="icon" aria-label="Previous" disabled={!at.n && at.m < 0} onClick={() => onKey('ArrowLeft')}><ChevronLeft /></button>
        <button className="count" aria-label="All slides" aria-expanded={list} data-tip="All slides" data-key="G" onClick={() => setList(!list)}><LayoutGrid /><span role="status">{typed ? `Go to ${typed} ↵` : `${at.n + 1} / ${deck.length}`}</span></button>
        <button className="icon" aria-label="Next" disabled={veil === 'end'} onClick={() => onKey('ArrowRight')}><ChevronRight /></button>
        {!!more.length && <button className="deeper" data-tip="Look closer" data-key="↓" disabled={at.m === more.length - 1} onClick={() => onGo(at.n, at.m + 1)}><ChevronDown /><span>{at.m >= 0 ? `${at.m + 1} of ${more.length}` : !s.slide ? `${more.length} close-ups` : `${more.length} beside it`}</span></button>}
        <button className="icon" aria-label="Stop presenting" onClick={onStop}><X /></button>
      </div>
    </>
  )
}
/** Is something written above this stop? */
export const headed = (s?: Stop) => !!s && (!!s.named || (!!s.topic && s.pad > 0))

/** The talk before it starts: what is in it, and in which order. */
export function TalkPanel({ stops, from, moved, onOrder, onKeep, onReset, onShow, onStart, onClose }: { stops: Stop[]; from: Pictures; moved: boolean; onOrder: (ids: string[]) => void; onKeep: (id: string, on: boolean) => void; onReset: () => void; onShow: (s: Stop) => void; onStart: (id?: string) => void; onClose: () => void }) {
  const list = useRef<HTMLOListElement>(null)
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null)
  const [on, off] = [stops.filter((s) => !s.out), stops.filter((s) => s.out)]
  const place = (id: string, to: number) => {
    const ids = on.map((s) => s.id)
    const was = ids.indexOf(id)
    ids.splice(was, 1)
    ids.splice(to > was ? to - 1 : to, 0, id)
    if (ids.some((x, n) => x !== on[n].id)) onOrder(ids)
  }
  const spot = (y: number) => [...list.current!.children].filter((li) => { const r = li.getBoundingClientRect(); return y > r.top + r.height / 2 }).length
  const row = (s: Stop, n: number) => (
    <li key={s.id} className={`${s.out ? 'out' : ''} ${drag?.id === s.id ? 'held' : ''} ${drag?.to === n ? 'before' : ''} ${drag && drag.to === on.length && n === on.length - 1 ? 'after' : ''}`}>
      {!s.out && <button className="icon mover" aria-label={`Move ${s.name}`} data-tip="Drag, or use ↑ and ↓"
        onPointerDown={(e) => (e.currentTarget.setPointerCapture(e.pointerId), setDrag({ id: s.id, to: n }))}
        onPointerMove={(e) => {
          if (!drag) return
          const box = list.current!.parentElement!
          const r = box.getBoundingClientRect()
          if (e.clientY > r.bottom - 40) box.scrollTop += 12
          else if (e.clientY < r.top + 40) box.scrollTop -= 12
          setDrag({ id: s.id, to: spot(e.clientY) })
        }}
        onPointerUp={() => (drag && place(s.id, drag.to), setDrag(null))} onPointerCancel={() => setDrag(null)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
          e.preventDefault(), e.stopPropagation()
          if (e.key === 'ArrowUp' ? n : n < on.length - 1) place(s.id, e.key === 'ArrowUp' ? n - 1 : n + 2)
        }}><GripVertical /></button>}
      <button className="show" onClick={() => onShow(s)}><Look s={s} from={from} /><span><b>{plain(s.name)}</b><small>{[!s.out && n + 1, s.topic, s.more.length && (!s.slide ? `${s.more.length} close-ups` : `${s.more.length} beside it`)].filter(Boolean).join(' · ')}</small></span></button>
      {!s.out && <button className="icon" aria-label={`Present from ${s.name}`} data-tip="Present from here" onClick={() => onStart(s.id)}><Play /></button>}
      <button className="icon" aria-label={`${s.out ? 'Put in' : 'Leave out'} ${s.name}`} data-tip={s.out ? 'Put it in the talk' : 'Leave it out'} onClick={() => onKeep(s.id, !!s.out)}>{s.out ? <EyeOff /> : <Eye />}</button>
    </li>
  )
  return (
    <div className="ui popover side-panel talk">
      <header><h2>The talk</h2><button className="icon" aria-label="Close" onClick={onClose}><X /></button></header>
      {!on.length && <p>Nothing is in the talk yet.</p>}
      <ol ref={list}>{on.map(row)}</ol>
      {!!off.length && <><h3>Not in the talk</h3><ol>{off.map((s) => row(s, -1))}</ol></>}
      <footer>
        <button className="solid" disabled={!on.length} onClick={() => onStart()}><Play />Present</button>
        {moved && <button className="link" onClick={onReset}>Back to the order on the canvas</button>}
      </footer>
    </div>
  )
}

/** The way through the canvas, drawn on a small picture of it. */
function Route({ stops, first, from }: { stops: Stop[]; first: number; from: Pictures }) {
  const card = useMemo(() => ({ project: from.project, name: from.canvas, look: { bg: from.bg, fg: '', accent: '' }, mini: from.doc.items.map(mini), lines: [], count: from.doc.items.length, parts: [] }), [from])
  const r = useMemo(() => {
    const b = bounds(from.doc.items)!
    const w = Math.max(b.w * 1.08, b.h * 1.08 * 1.6)
    return { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - w / 3.2, w, h: w / 1.6 }
  }, [from.doc.items])
  const at = stops.map((s) => ({ s, x: ((s.r.x + s.r.w / 2 - r.x) / r.w) * 640, y: ((s.r.y + s.r.h / 2 - r.y) / r.h) * 400 }))
  // Numbers only where there is room. The first and last always have one.
  const numbered: typeof at = []
  for (const p of [at[first], at.at(-1), ...at]) if (p && !numbered.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 24)) numbered.push(p)
  return (
    <div className="route">
      <Thumb c={card} spot={r} />
      <svg viewBox="0 0 640 400" key={at.map((p) => p.s.id).join() + first} aria-hidden>
        <polyline pathLength={1} points={at.slice(first).map((p) => `${p.x},${p.y}`).join(' ')} />
        {at.map((p, n) => n >= first && !numbered.includes(p) && <circle key={p.s.id} cx={p.x} cy={p.y} r={3.5}><title>{`${n + 1}. ${plain(p.s.name)}`}</title></circle>)}
        {at.map((p, n) => n >= first && numbered.includes(p) && <g key={p.s.id}><title>{`${n + 1}. ${plain(p.s.name)}`}</title><circle cx={p.x} cy={p.y} r={10} /><text x={p.x} y={p.y + 4}>{n + 1}</text></g>)}
      </svg>
    </div>
  )
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Before a talk: what to show, and the way it will go. */
export function Start({ options, stopsOf, from, spot, onStart, onArrange, onClose }: { options: Show[]; stopsOf: (o: Show) => Stop[]; from: Pictures; spot: string; onStart: (o: Show) => void; onArrange: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const last = localStorage.getItem(`skitter-present:${spot}`)
  const [what, setWhat] = useState(() => (/^(pick|here)$/.test(options[0].what) ? options[0] : (options.find((o) => o.what === last) ?? options[0])).what)
  useEffect(() => (ref.current!.showModal(), ref.current!.querySelector<HTMLElement>(options.length > 1 ? 'input:checked' : '.solid')!.focus()), [])
  const now = options.find((o) => o.what === what) ?? options[0]
  const stops = stopsOf(now)
  const first = now.what === 'here' ? Math.max(0, stops.findIndex((s) => now.ids!.some((id) => s.ids.includes(id) || s.more.some((m) => m.ids.includes(id))))) : 0
  const start = () => (/^(talk|all)$/.test(what) && options.length > 1 && localStorage.setItem(`skitter-present:${spot}`, what), onStart(now))
  const say = (o: Show): [string, string] => {
    const s = stopsOf(o)
    const left = stopsOf({ what: 'all' }).length - s.length
    if (o.what === 'pick') return ['Only what you selected', count(s.length, 'stop')]
    if (o.what === 'here') { const n = s.findIndex((x) => o.ids!.some((id) => x.ids.includes(id) || x.more.some((m) => m.ids.includes(id)))); return ['Start from what you selected', `Stop ${n + 1} of ${s.length}, then on to the end`] }
    if (o.what === 'talk' && left) return s.every((x) => x.slide) ? ['Slides only', count(s.length, 'slide')] : ['The talk', `${count(s.length, 'stop')}, ${left} left out`]
    return ['Everything', count(s.length, 'stop')]
  }
  return (
    <dialog className="start" ref={ref} aria-label="Present" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <form onSubmit={(e) => (e.preventDefault(), start())} onKeyDown={(e) => (e.key === 'Enter' && !(e.target as Element).closest('button')) || (e.shiftKey && e.key.toLowerCase() === 'p') ? (e.preventDefault(), start()) : undefined}>
        <header><h2>Present</h2><button type="button" className="icon" aria-label="Close" onClick={onClose}><X /></button></header>
        <Route stops={stops} first={first} from={from} />
        <div className="side">
          <fieldset>
            <legend>{options.length > 1 ? 'What do you want to show?' : 'This will show'}</legend>
            {options.map((o) => { const [name, more] = say(o); return <label key={o.what}><input type="radio" hidden={options.length < 2} name="what" checked={o.what === what} onChange={() => setWhat(o.what)} /><span><b>{name}</b><small>{more}</small></span></label> })}
          </fieldset>
          <p>{from.doc.items.some((i) => i.turn !== undefined) ? 'In the order you gave it.' : stops.some((s) => s.topic) ? 'One topic after the other. In each, left to right, then down.' : 'Left to right, then down.'} <button type="button" className="link" onClick={onArrange}>Change the order</button></p>
          <button className="solid"><Play />Present<kbd>Enter</kbd></button>
        </div>
      </form>
    </dialog>
  )
}

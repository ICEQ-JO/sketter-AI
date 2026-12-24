import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff, GripVertical, LayoutGrid, Play, X } from 'lucide-react'
import { mini } from '../src/areas.ts'
import type { At, Stop } from '../src/deck.ts'
import type { Doc } from '../src/types.ts'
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
export function TalkPanel({ stops, from, moved, onOrder, onKeep, onAll, onReset, onShow, onStart, onClose }: { stops: Stop[]; from: Pictures; moved: boolean; onOrder: (ids: string[]) => void; onKeep: (id: string, on: boolean) => void; onAll: (on: boolean) => void; onReset: () => void; onShow: (s: Stop) => void; onStart: (id?: string) => void; onClose: () => void }) {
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
      {stops.some((s) => s.slide) && stops.some((s) => !s.slide) && (
        <div className="which">
          <button aria-pressed={!on.some((s) => !s.slide)} onClick={() => onAll(false)}>Slides only</button>
          <button aria-pressed={!off.length} onClick={() => onAll(true)}>Everything</button>
        </div>
      )}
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

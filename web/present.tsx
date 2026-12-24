import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, LayoutGrid, Play, Plus, X } from 'lucide-react'
import { mini } from '../src/areas.ts'
import type { At, Show, Stop } from '../src/deck.ts'
import type { Doc } from '../src/types.ts'
import { calm } from './camera.ts'
import { Thumb } from './thumb.tsx'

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
type Props = { deck: Stop[]; at: At; from: Pictures; typed: string; lent: boolean; veil: Veil; onKey: (key: string) => void; onGo: (n: number, m?: number) => void; onStop: () => void; list: boolean; setList: (on: boolean) => void; stir: React.RefObject<() => void> }

/** What is on top of the slide. The bar gets out of the way, and the pointer with it, until you move. */
export function Presenting({ deck, at, from, typed, lent, veil, onKey, onGo, onStop, list, setList, stir }: Props) {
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
      <div className={`ui deck ${idle && !list && !lent ? 'idle' : ''}`}>
        <button className="icon" aria-label="Previous" disabled={!at.n && at.m < 0} onClick={() => onKey('ArrowLeft')}><ChevronLeft /></button>
        <button className="count" aria-label="All slides" aria-expanded={list} data-tip="All slides" data-key="G" onClick={() => setList(!list)}><LayoutGrid /><span role="status">{lent ? 'Move off the page to go on' : typed ? `Go to ${typed} ↵` : `${at.n + 1} / ${deck.length}`}</span></button>
        <button className="icon" aria-label="Next" disabled={veil === 'end'} onClick={() => onKey('ArrowRight')}><ChevronRight /></button>
        {!!more.length && <button className="deeper" data-tip="Look closer" data-key="↓" disabled={at.m === more.length - 1} onClick={() => onGo(at.n, at.m + 1)}><ChevronDown /><span>{at.m >= 0 ? `${at.m + 1} of ${more.length}` : !s.slide ? `${more.length} close-ups` : `${more.length} beside it`}</span></button>}
        <button className="icon" aria-label="Stop presenting" onClick={onStop}><X /></button>
      </div>
    </>
  )
}
/** Is something written above this stop? */
export const headed = (s?: Stop) => !!s && (!!s.named || (!!s.topic && s.pad > 0))

/** The heading a stop goes under. The first one of a topic often holds the heading itself. */
const topicOf = (s: Stop) => s.topic || s.name

/** The way through the talk, drawn on the canvas itself. */
export function Route({ deck, spare, first, k }: { deck: Stop[]; spare: Stop[]; first: number; k: number }) {
  const half = 11 / k
  const at = deck.map((s, n) => ({ s, n, x: s.r.x + half, y: s.r.y + half }))
  // Numbers only where there is room. The first and last always have one.
  const numbered: typeof at = []
  for (const p of [at[first], at.at(-1), ...at]) if (p && !numbered.some((o) => Math.hypot(o.x - p.x, o.y - p.y) * k < 25)) numbered.push(p)
  const way = (same: boolean) => at.slice(first + 1).flatMap((p) => (((topicOf(p.s) === topicOf(deck[p.n - 1])) === same) ? [`M${at[p.n - 1].x},${at[p.n - 1].y}L${p.x},${p.y}`] : [])).join('')
  const box = (s: Stop) => ({ left: s.r.x, top: s.r.y, width: s.r.w, height: s.r.h })
  return (
    <div className="route" aria-hidden>
      {spare.map((s) => <div key={s.id} className="spare" data-stop={s.id} style={box(s)} title={`Add ${plain(s.name)}`} />)}
      {deck.map((s, n) => <div key={s.id} className={n === first ? 'first' : n < first ? 'past' : ''} data-stop={s.id} style={box(s)} title={plain(s.name)} />)}
      {/* A plain line within a topic, a light one to the next. */}
      <svg key={deck.map((s) => s.id).join()}><path pathLength={1} d={way(true)} /><path className="leap" d={way(false)} /></svg>
      {at.map((p) => <b key={p.s.id} data-stop={p.s.id} className={`${p.n < first ? 'past' : ''} ${numbered.includes(p) ? '' : 'speck'}`} style={{ left: p.s.r.x, top: p.s.r.y }}>{p.n + 1}</b>)}
    </div>
  )
}

const NAMES = { talk: 'The talk', all: 'Everything', pick: 'Selected' }
const HOLD = 320 // ms a finger rests on a stop before it can be moved. A quicker one scrolls.
type Plan = { whole: Stop[]; deck: Stop[]; options: Show[]; show: Show; first: number; from: Pictures; moved: boolean; count: (o: Show) => number; onShow: (o: Show) => void; onFirst: (id: string) => void; onStart: (n?: number) => void; onKeep: (id: string, on: boolean) => void; onOrder: (id: string, before?: string) => void; onReset: () => void; onClose: () => void }

/** Before a talk: what is in it, in which order, and where it starts. The canvas behind shows the way. */
export function Planner({ whole, deck, options, show, first, from, moved, count, onShow, onFirst, onStart, onKeep, onOrder, onReset, onClose }: Plan) {
  const strip = useRef<HTMLOListElement>(null)
  const [drag, setDrag] = useState<{ id: string; to: number; by: number } | null>(null)
  const held = useRef<{ id: string; x: number; scroll: number; on: boolean; timer: number } | null>(null)
  const spare = whole.filter((s) => !deck.includes(s))
  const [more, setMore] = useState(!deck.length)
  const name = (o: Show) => (o.what === 'talk' && whole.every((s) => s.out || s.slide) ? 'Slides' : NAMES[o.what])

  // The same stop lights up here and on the canvas.
  useEffect(() => {
    let lit = ''
    const over = (e: PointerEvent) => {
      const el = (e.target as Element).closest?.<HTMLElement>('[data-stop]')
      const id = el?.dataset.stop ?? ''
      if (id === lit) return
      lit = id
      for (const x of document.querySelectorAll('[data-lit]')) x.removeAttribute('data-lit')
      for (const x of id ? document.querySelectorAll(`[data-stop="${CSS.escape(id)}"]`) : []) x.setAttribute('data-lit', '')
      if (el?.closest('.route')) reveal(`[data-stop="${CSS.escape(id)}"]`)
    }
    // A finger that holds a stop moves it instead of the list.
    const still = (e: TouchEvent) => held.current?.on && e.preventDefault()
    const el = strip.current!
    addEventListener('pointerover', over)
    el.addEventListener('touchmove', still, { passive: false })
    return () => (removeEventListener('pointerover', over), el.removeEventListener('touchmove', still))
  }, [])
  const reveal = (which: string) => {
    const [box, li] = [strip.current!, strip.current!.querySelector<HTMLElement>(`li${which}`)]
    if (li) box.scrollTo({ left: li.offsetLeft - box.clientWidth / 2 + li.offsetWidth / 2, behavior: calm() ? 'auto' : 'smooth' })
  }
  useEffect(() => reveal('.first'), [first, show.what])

  const spot = (x: number) => [...strip.current!.querySelectorAll('li.in')].filter((li) => { const r = li.getBoundingClientRect(); return x > r.left + r.width / 2 }).length
  const grab = (s: Stop) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button) return
      const el = e.currentTarget
      const h = (held.current = { id: s.id, x: e.clientX, scroll: strip.current!.scrollLeft, on: false as boolean, timer: 0 })
      if (e.pointerType === 'touch') h.timer = window.setTimeout(() => ((h.on = true), el.setPointerCapture(e.pointerId), setDrag({ id: s.id, to: deck.indexOf(s), by: 0 })), HOLD)
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const h = held.current
      if (!h || (!h.on && (e.pointerType === 'touch' || Math.abs(e.clientX - h.x) < 5))) return
      if (!h.on) (h.on = true), e.currentTarget.setPointerCapture(e.pointerId)
      const box = strip.current!
      const r = box.getBoundingClientRect()
      box.scrollLeft += e.clientX > r.right - 50 ? 14 : e.clientX < r.left + 50 ? -14 : 0
      setDrag({ id: s.id, to: spot(e.clientX), by: e.clientX - h.x + box.scrollLeft - h.scroll })
    },
    onPointerUp: () => {
      const h = held.current
      clearTimeout(h?.timer)
      if (!h?.on) held.current = null
      if (h?.on && drag && deck[drag.to] !== s && deck[drag.to - 1] !== s) onOrder(s.id, deck[drag.to]?.id)
      setDrag(null)
    },
    onPointerCancel: () => (clearTimeout(held.current?.timer), (held.current = null), setDrag(null)),
    // Letting go after a move is no click.
    onClick: () => (held.current?.on ? (held.current = null) : onFirst(s.id)),
    onDoubleClick: () => onStart(deck.indexOf(s)),
  })
  const opens = (n: number) => (!n || topicOf(deck[n]) !== topicOf(deck[n - 1])) && (!!deck[n].topic || deck[n + 1]?.topic === deck[n].name)
  const label = (s: Stop) => <span><b>{plain(s.name)}</b>{!!s.more.length && <small title={s.slide ? 'Beside it' : 'Up close'}>+{s.more.length}</small>}</span>
  return (
    <>
      <div className="ui plan-top">
        <h2>{options.length > 1 ? 'What do you want to show?' : 'The talk'}</h2>
        {options.length > 1 && <div role="radiogroup" aria-label="What to show">{options.map((o) => <button key={o.what} role="radio" aria-checked={o.what === show.what} onClick={() => onShow(o)}>{name(o)}<small>{count(o.what === show.what ? show : o)}</small></button>)}</div>}
      </div>
      <button className="ui plan-close icon" aria-label="Back to the canvas" onClick={onClose}><X /></button>
      <section className="ui plan" aria-label="The talk">
        <ol ref={strip} onWheel={(e) => Math.abs(e.deltaY) > Math.abs(e.deltaX) && (strip.current!.scrollLeft += e.deltaY)}>
          {deck.map((s, n) => (
            <li key={s.id} data-stop={s.id} className={`in ${n && opens(n) ? 'opens' : ''} ${n === first ? 'first' : n < first ? 'past' : ''} ${drag?.id === s.id ? 'held' : ''} ${drag?.to === n ? 'before' : ''} ${drag?.to === deck.length && n === deck.length - 1 ? 'after' : ''}`} style={drag?.id === s.id ? { translate: `${drag.by}px 0` } : undefined}>
              <small className="topic">{opens(n) && topicOf(s)}</small>
              <button className="show" aria-label={`Start from ${n + 1}, ${plain(s.name)}`} aria-current={n === first} {...grab(s)}><Look s={s} from={from} /><i>{n + 1}</i>{label(s)}</button>
              <button className="icon" aria-label={`Leave out ${s.name}`} title="Leave it out" onClick={() => onKeep(s.id, false)}><X /></button>
            </li>
          ))}
          {!!spare.length && <li className="rest"><button aria-expanded={more} onClick={() => setMore(!more)}><b>{spare.length}</b>left out</button></li>}
          {more && spare.map((s) => (
            <li key={s.id} data-stop={s.id} className="out"><small className="topic" /><button className="show" aria-label={`Put in ${s.name}`} onClick={() => onKeep(s.id, true)}><Look s={s} from={from} /><i><Plus /></i>{label(s)}</button></li>
          ))}
        </ol>
        <footer>
          <p>{moved ? <>In the order you gave it. <button className="link" onClick={onReset}>Use the order on the canvas</button></> : <>{deck.some((s) => s.topic) ? 'One topic after the other, left to right, then down.' : 'Left to right, then down.'} Drag a stop to move it.</>}</p>
          {first > 0 && <button onClick={() => onFirst('')}>From the start</button>}
          <button className="solid" disabled={!deck.length} onClick={() => onStart()}><Play />{first ? `Present from ${first + 1}` : 'Present'}<kbd>Enter</kbd></button>
        </footer>
      </section>
    </>
  )
}

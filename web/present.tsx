import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ListOrdered, X } from 'lucide-react'
import type { Stop } from '../src/deck.ts'

/** n: which stop. m: which part of it is up close, or -1 for the whole stop. id: so it stays put when stops come and go. */
export type At = { id: string; n: number; m: number }

/** Right and left go from slide to slide. Down goes into what stands beside this one, up comes back. */
export function walk(deck: Stop[], { n, m }: At, key: string): [number, number] | null {
  const last = deck.length - 1
  const deep = (deck[n]?.more.length ?? 0) - 1
  if (/^(ArrowRight|PageDown| |Enter)$/.test(key)) return n < last ? [n + 1, -1] : null
  if (/^(ArrowLeft|PageUp|Backspace)$/.test(key)) return m >= 0 ? [n, -1] : n ? [n - 1, -1] : null
  if (key === 'ArrowDown') return m < deep ? [n, m + 1] : n < last ? [n + 1, -1] : null
  if (key === 'ArrowUp') return m >= 0 ? [n, m - 1] : n ? [n - 1, -1] : null
  if (key === 'Home') return [0, -1]
  if (key === 'End') return [last, -1]
  return null
}

const SWIPE = 60
type Props = { deck: Stop[]; at: At; onKey: (key: string) => void; onGo: (n: number, m?: number) => void; onStop: () => void; list: boolean; setList: (on: boolean) => void; stir: React.RefObject<() => void> }

/** The bar while presenting. It gets out of the way, and the pointer with it, until you move. */
export function Presenting({ deck, at, onKey, onGo, onStop, list, setList, stir }: Props) {
  const [idle, setIdle] = useState(false)
  const timer = useRef(0)
  const bar = useRef<HTMLDivElement>(null)
  const more = deck[at.n]?.more ?? []
  stir.current = () => {
    setIdle(false)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setIdle(true), 2600)
  }
  useEffect(() => stir.current(), [at.n, at.m])
  useEffect(() => {
    let from: Touch | null = null
    const moved = () => stir.current()
    const down = (e: TouchEvent) => void (from = e.touches.length === 1 && !(e.target as Element).closest('.ui') ? e.touches[0] : null)
    const up = (e: TouchEvent) => {
      const [dx, dy] = from ? [e.changedTouches[0].clientX - from.clientX, e.changedTouches[0].clientY - from.clientY] : [0, 0]
      if (Math.max(Math.abs(dx), Math.abs(dy)) > SWIPE) onKeyRef.current(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'ArrowRight' : 'ArrowLeft') : dy < 0 ? 'ArrowDown' : 'ArrowUp')
    }
    addEventListener('pointermove', moved)
    addEventListener('touchstart', down)
    addEventListener('touchend', up)
    return () => (clearTimeout(timer.current), removeEventListener('pointermove', moved), removeEventListener('touchstart', down), removeEventListener('touchend', up))
  }, [])
  const onKeyRef = useRef(onKey)
  onKeyRef.current = onKey
  useEffect(() => void (list && bar.current?.querySelector('.now')?.scrollIntoView({ block: 'nearest' })), [list, at.n, at.m])
  return (
    <div className={`ui deck ${idle && !list ? 'idle' : ''}`} ref={bar}>
      {list && (
        <ol className="popover stops">
          {deck.map((s, n) => (
            <li key={s.id || n}>
              <button className={n === at.n && at.m < 0 ? 'now' : ''} onClick={() => (onGo(n), setList(false))}><small>{n + 1}</small><span>{s.name.replace(/^\d+\s*[.·:)/-]?\s+(?=\S)/, '')}</span></button>
              {n === at.n && s.more.map((x, m) => <button key={x.id} className={`in ${m === at.m ? 'now' : ''}`} onClick={() => (onGo(n, m), setList(false))}><span>{x.name}</span></button>)}
            </li>
          ))}
        </ol>
      )}
      <button className="icon" aria-label="Previous" disabled={!at.n && at.m < 0} onClick={() => onKey('ArrowLeft')}><ChevronLeft /></button>
      <button className="count" aria-label="All slides" aria-expanded={list} data-tip="All slides" data-key="G" onClick={() => setList(!list)}><ListOrdered /><span>{at.n + 1} / {deck.length}</span></button>
      <button className="icon" aria-label="Next" disabled={at.n === deck.length - 1} onClick={() => onKey('ArrowRight')}><ChevronRight /></button>
      {!!more.length && <button className="deeper" data-tip="Look closer" data-key="↓" disabled={at.m === more.length - 1} onClick={() => onGo(at.n, at.m + 1)}><ChevronDown /><span>{at.m < 0 ? `${more.length} more` : `${at.m + 1} of ${more.length}`}</span></button>}
      <button className="icon" aria-label="Stop presenting" onClick={onStop}><X /></button>
    </div>
  )
}

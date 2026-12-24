// Typing [[ lists what can be linked to, on this canvas and every other one.
import { useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { Pick } from '../src/backlinks.ts'
import type { Where } from './api.ts'
import { pretty } from './util.ts'
import { Kind, kind, placeOf } from './wl.tsx'

type Row = Pick | { type: 'new'; name: string; to: string; label?: string }
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export function Suggest({ field, keys, where, id }: { field: RefObject<HTMLDivElement | null>; keys: RefObject<((e: React.KeyboardEvent) => boolean) | null>; where: Where; id: string }) {
  const [found, setFound] = useState<Row[]>([])
  const [at, setAt] = useState(0)
  const [place, setPlace] = useState<React.CSSProperties>({})
  const list = useRef<HTMLDivElement>(null)
  /** The unfinished [[… just before the caret. */
  const open = () => {
    const s = getSelection()
    const node = s?.anchorNode
    if (!node || node.nodeType !== 3 || !field.current?.contains(node)) return null
    const m = node.textContent!.slice(0, s.anchorOffset).match(/\[\[([^[\]\n|]*)$/)
    return m && { node, from: s.anchorOffset - m[1].length, to: s.anchorOffset, words: m[1] }
  }
  const take = (r: Row) => {
    const o = open()
    if (!o) return
    const s = getSelection()!
    const range = document.createRange()
    range.setStart(o.node, o.from)
    // Brackets that were already closed are not closed twice.
    range.setEnd(o.node, o.to + (o.node.textContent!.slice(o.to).startsWith(']]') ? 2 : 0))
    s.removeAllRanges()
    s.addRange(range)
    document.execCommand('insertText', false, `${r.to}${r.label ? `|${r.label}` : ''}]]`)
    setFound([])
  }
  useEffect(() => {
    const el = field.current!
    let asked = 0
    const look = async () => {
      const o = open()
      const n = ++asked
      if (!o) return setFound([])
      const r: { picks: Pick[] } = await fetch(`/api/picks?${new URLSearchParams({ project: where.project, canvas: where.canvas, q: o.words, not: id })}`).then((x) => x.json(), () => ({ picks: [] }))
      const now = open()
      // Only the answer to the last letter typed counts.
      if (n !== asked || !now) return
      const name = o.words.trim()
      setFound([...r.picks, ...(name && !r.picks.some((p) => same(p.name, name)) ? [{ type: 'new' as const, name, to: name }] : [])])
      setAt(0)
      const range = document.createRange()
      range.setStart(now.node, Math.max(0, now.from - 2))
      range.setEnd(now.node, now.to)
      const b = range.getClientRects()[0] ?? el.getBoundingClientRect()
      setPlace({ left: Math.max(8, Math.min(b.left, innerWidth - Math.min(348, innerWidth - 16))), ...(b.bottom + 330 > innerHeight && b.top > innerHeight / 2 ? { bottom: innerHeight - b.top + 8 } : { top: b.bottom + 8 }) })
    }
    const go = () => void look()
    el.addEventListener('input', go)
    return () => ((asked = -1), el.removeEventListener('input', go))
  }, [where, id])
  // In newer browsers scrollIntoView returns a promise, and React would try to run it as the clean-up.
  useEffect(() => void list.current?.children[at]?.scrollIntoView({ block: 'nearest' }), [at])
  keys.current = (e) => {
    if (!found.length || !/^(Arrow(Up|Down)|Enter|Tab|Escape)$/.test(e.key)) return false
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') setFound([])
    else if (e.key.startsWith('Arrow')) setAt((at + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length)
    else take(found[at])
    return true
  }
  if (!found.length) return null
  return createPortal(
    <div className="ui suggest" role="listbox" aria-label="Link to" ref={list} style={place}>
      {found.map((r, i) => (
        <button key={`${r.type} ${r.to}`} role="option" aria-selected={i === at} title={kind(r.type)} onPointerMove={() => i !== at && setAt(i)} onPointerDown={(e) => (e.preventDefault(), e.stopPropagation(), take(r))}>
          <Kind type={r.type} color={'color' in r ? r.color : undefined} />
          <span>{'canvas' in r && !r.id ? pretty(r.canvas) : r.name}</span>
          <small>{'canvas' in r ? placeOf(r, where, r.area) : 'Not made yet'}</small>
        </button>
      ))}
    </div>, document.body)
}

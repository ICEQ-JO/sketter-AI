// Typing [[ lists what can be linked to, on this canvas and every other one.
import { useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { Pick, Picks } from '../src/backlinks.ts'
import type { Where } from './api.ts'
import { pretty } from './util.ts'
import { Kind, kind } from './wl.tsx'

type Row = Pick | { type: 'new'; name: string; to: string; label?: string }
type Found = { groups: Picks[]; fresh?: Row }
const NONE: Found = { groups: [] }
const rowsOf = (f: Found): Row[] => [...f.groups.flatMap((g) => [...(g.whole ? [g.whole] : []), ...g.picks]), ...(f.fresh ? [f.fresh] : [])]
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export function Suggest({ field, keys, where, id }: { field: RefObject<HTMLDivElement | null>; keys: RefObject<((e: React.KeyboardEvent) => boolean) | null>; where: Where; id: string }) {
  const [found, setFound] = useState<Found>(NONE)
  const rows = rowsOf(found)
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
    setFound(NONE)
  }
  useEffect(() => {
    const el = field.current!
    let asked = 0
    const look = async () => {
      const o = open()
      const n = ++asked
      if (!o) return setFound(NONE)
      const r: { groups: Picks[]; best?: string } = await fetch(`/api/picks?${new URLSearchParams({ project: where.project, canvas: where.canvas, q: o.words, not: id })}`).then((x) => x.json(), () => NONE)
      const now = open()
      // Only the answer to the last letter typed counts.
      if (n !== asked || !now) return
      const name = o.words.trim()
      const next: Found = { groups: r.groups }
      const list = rowsOf(next)
      if (name && !list.some((p) => same(p.type === 'canvas' ? pretty(p.name) : p.name, name))) next.fresh = { type: 'new', name, to: name }
      setFound(next)
      // The closest name is ready for Enter, whichever canvas it is on.
      setAt(Math.max(0, list.findIndex((p) => p.to === r.best)))
      const range = document.createRange()
      range.setStart(now.node, Math.max(0, now.from - 2))
      range.setEnd(now.node, now.to)
      const b = range.getClientRects()[0] ?? el.getBoundingClientRect()
      setPlace({ left: Math.max(8, Math.min(b.left, innerWidth - 8 - Math.min(380, innerWidth - 16))), ...(b.bottom + 330 > innerHeight && b.top > innerHeight / 2 ? { bottom: innerHeight - b.top + 8 } : { top: b.bottom + 8 }) })
    }
    const go = () => void look()
    el.addEventListener('input', go)
    return () => ((asked = -1), el.removeEventListener('input', go))
  }, [where, id])
  const now = rows[at]
  useEffect(() => {
    // In newer browsers scrollIntoView returns a promise, and React would try to run what an effect returns.
    // The first row shows its heading too.
    if (at === 0) list.current?.scrollTo({ top: 0 })
    else void list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
    // Something on this canvas lights up, so it is clear which one it is.
    const el = now && 'canvas' in now && now.id && now.project === where.project && now.canvas === where.canvas ? document.querySelector(`.board .item[data-id="${CSS.escape(now.id)}"]`) : null
    el?.setAttribute('data-aim', '')
    return () => el?.removeAttribute('data-aim')
  }, [at, now?.to])
  keys.current = (e) => {
    if (!rows.length || !/^(Arrow(Up|Down)|Enter|Tab|Escape)$/.test(e.key)) return false
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') setFound(NONE)
    else if (e.key.startsWith('Arrow')) setAt((at + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length)
    else take(rows[at])
    return true
  }
  if (!rows.length) return null
  const row = (r: Row, note: string) => {
    const i = rows.indexOf(r)
    return (
      <button key={`${r.type} ${r.to}`} role="option" aria-selected={i === at} onPointerMove={() => i !== at && setAt(i)} onPointerDown={(e) => (e.preventDefault(), e.stopPropagation(), take(r))}>
        <Kind type={r.type} color={'color' in r ? r.color : undefined} />
        <span>{r.type === 'canvas' ? 'The whole canvas' : r.name}</span>
        <small>{note}</small>
      </button>
    )
  }
  return createPortal(
    <div className="ui suggest" role="listbox" aria-label="Link to" ref={list} style={place}>
      {found.groups.map((g) => {
        const name = g.here ? 'On this canvas' : pretty(g.canvas)
        return (
          <div key={`${g.project}/${g.canvas}`} role="group" aria-label={name}>
            <h4>{!g.here && <Kind type="canvas" />}<span>{name}</span>{!g.here && <small>{g.project === where.project ? 'Another canvas' : `Another canvas, in ${pretty(g.project)}`}</small>}</h4>
            {g.whole && row(g.whole, '')}
            {g.picks.map((r) => row(r, r.area ? `in ${r.area}` : kind(r.type)))}
            {g.more > 0 && <p>{g.more} more. Type to find them.</p>}
          </div>
        )
      })}
      {found.fresh && <div role="group" aria-label="New"><h4><span>Not made yet</span></h4>{row(found.fresh, 'Make it later')}</div>}
    </div>, document.body)
}

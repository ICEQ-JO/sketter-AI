// Typing [[ lists what can be linked to.
import { useEffect, useState, type RefObject } from 'react'

/** The board says what there is to link to. */
let names: () => string[] = () => []
export const setNames = (f: () => string[]) => (names = f)

export function Suggest({ field, keys }: { field: RefObject<HTMLDivElement | null>; keys: RefObject<((e: React.KeyboardEvent) => boolean) | null> }) {
  const [found, setFound] = useState<string[]>([])
  const [at, setAt] = useState(0)
  /** The unfinished [[… just before the caret. */
  const open = () => {
    const s = getSelection()
    const node = s?.anchorNode
    if (!node || node.nodeType !== 3 || !field.current?.contains(node)) return null
    const m = node.textContent!.slice(0, s.anchorOffset).match(/\[\[([^[\]\n]*)$/)
    return m && { node, from: s.anchorOffset - m[1].length, to: s.anchorOffset, words: m[1].toLowerCase() }
  }
  const take = (name: string) => {
    const o = open()
    if (!o) return
    const r = document.createRange()
    r.setStart(o.node, o.from)
    r.setEnd(o.node, o.to)
    getSelection()!.removeAllRanges()
    getSelection()!.addRange(r)
    document.execCommand('insertText', false, `${name}]]`)
    setFound([])
  }
  useEffect(() => {
    const el = field.current!
    const look = () => {
      const o = open()
      setFound(o ? [...new Set(names())].filter((n) => n.toLowerCase().includes(o.words)).slice(0, 7) : [])
      setAt(0)
    }
    el.addEventListener('input', look)
    return () => el.removeEventListener('input', look)
  })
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
  return (
    <div className="ui suggest" role="listbox">
      {found.map((n, i) => <button key={n} role="option" aria-selected={i === at} onPointerDown={(e) => (e.preventDefault(), e.stopPropagation(), take(n))}>{n}</button>)}
    </div>
  )
}

import { useSyncExternalStore } from 'react'
import type { Op } from '../src/types.ts'
import { ops, type Where } from './api.ts'
import { pretty, type Say } from './util.ts'

/** Words that could not be saved. They stay, also after a reload, until they are saved or thrown away. */
type Kept = { id: number; where: Where; op: Op; text: string; why: string }
const KEY = 'skitter-unsaved'
const read = (): Kept[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]')
  } catch {
    return []
  }
}
let list = read()
const subs = new Set<() => void>()
const tell = () => subs.forEach((f) => f())
const change = (f: (l: Kept[]) => Kept[]) => {
  list = f(list)
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {} // A full store still leaves them on screen.
  tell()
}
addEventListener('storage', (e) => e.key === KEY && ((list = read()), tell()))
const watch = (f: () => void) => (subs.add(f), () => void subs.delete(f))

export const keepWords = (where: Where, op: Op, text: string, why: string) => change((l) => [...l, { id: Date.now() + Math.random(), where, op, text, why }])

export function Unsaved({ say }: { say: Say }) {
  const all = useSyncExternalStore(watch, () => list)
  const one = all[0]
  if (!one) return null
  const drop = () => change((l) => l.filter((x) => x.id !== one.id))
  return (
    <div className="ui unsaved" role="alert">
      <p><b>Your words on {pretty(one.where.canvas)} are not saved.</b> {one.why}{all.length > 1 && ` ${all.length - 1} more after this.`}</p>
      <textarea aria-label="Words not saved" readOnly rows={3} value={one.text} />
      <div>
        <button className="solid" onClick={async () => (await ops(one.where, [one.op], () => say('Still not saved. Copy the words to keep them.'))) && drop()}>Try again</button>
        <button onClick={() => navigator.clipboard.writeText(one.text).then(() => say('Copied.'), () => say('Could not copy. Select the words and copy them.'))}>Copy</button>
        <button onClick={drop}>Discard</button>
      </div>
    </div>
  )
}

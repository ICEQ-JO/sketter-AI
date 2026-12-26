// Several answers to one message, drawn side by side: a row for each in the thread, and a label on each drawing.
import { useMemo } from 'react'
import { Undo2 } from 'lucide-react'
import type { Doc, Item, Msg, State, Way } from '../../src/types.ts'
import { mini } from '../../src/areas.ts'
import { bounds } from '../camera.ts'
import { Thumb } from '../thumb.tsx'
import { readable, type Act } from './message.tsx'
import { looking, lookAt, useStore } from './store.ts'

const nameOf = (w: Way, n: number) => w.name ?? `Number ${n + 1}`
const drawing = (doc: Doc, w: Way): Item[] => doc.items.filter((i) => w.ids.includes(i.id))
const COUNT = ['no', 'one', 'two', 'three']

function Small({ way, state }: { way: Way; state: State }) {
  const items = drawing(state.doc, way)
  const c = useMemo(() => {
    const mid = new Map(items.map((i) => [i.id, [i.x + i.w / 2, i.y + i.h / 2]]))
    return {
      project: state.project, name: state.canvas, count: items.length, parts: [], look: { bg: '', fg: '', accent: '' }, mini: items.filter((i) => i.type !== 'text').map(mini),
      lines: state.doc.arrows.flatMap((a) => (mid.has(a.from as string) && mid.has(a.to as string) ? [[...mid.get(a.from as string)!, ...mid.get(a.to as string)!].map(Math.round)] : [])),
    }
  }, [items.map((i) => `${i.id}${i.x},${i.y},${i.w},${i.h}`).join()])
  return items.length ? <Thumb c={c} few={1} spot={bounds(c.mini) ?? undefined} /> : <span className="thumb" />
}

export function Ways({ m, act, state }: { m: Msg; act: Act; state: State }) {
  useStore()
  const ways = m.ways!
  if (m.kept) {
    const n = ways.findIndex((w) => w.chat === m.kept)
    const rest = ways.length - 1
    return <p className="kept"><span>You kept <b>{nameOf(ways[n], n)}</b>.</span>{m.back && <button type="button" onClick={() => act.back(m)}><Undo2 />Bring back the other{rest > 1 ? ` ${COUNT[rest]}` : ''}</button>}</p>
  }
  const done = ways.every((w) => !w.busy)
  return (
    <div className="ways">
      {done && <p>Here are {COUNT[ways.filter((w) => w.ids.length).length]}. Look at one, keep one, or ask for a mix.</p>}
      <ul>
        {ways.map((w, n) => (
          <li key={w.chat} className={looking.way === w.chat ? 'on' : ''}>
            <button type="button" className="see" disabled={!w.ids.length} aria-label={`Look at ${nameOf(w, n)}`} onClick={() => (lookAt(w.chat), act.see(w.ids))}>
              <Small way={w} state={state} />
              <span><b dir="auto">{nameOf(w, n)}</b><small>{w.busy ? w.status ?? 'Starting' : w.error ? readable(w.error) : w.ids.length ? '' : 'Drew nothing'}</small></span>
              {w.busy && <i className="live" />}
            </button>
            {!w.busy && !!w.ids.length && <button type="button" className="keep" aria-label={`Keep ${nameOf(w, n)}`} onClick={() => act.keep(w.chat)}>Keep</button>}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** On the canvas, above each drawing that can still be kept. */
/** Drawings to choose from carry their own label, so the names of places leave them alone. */
export const choosing = (state: State) => new Set(state.chats.flatMap((c) => c.msgs.flatMap((m) => (m.ways && !m.kept && m.ways.every((w) => !w.busy) ? m.ways.flatMap((w) => w.ids) : []))))

export function WayTags({ state, onKeep }: { state: State; onKeep: (chat: string, way: string) => void }) {
  useStore()
  return state.chats.flatMap((c) => c.msgs.filter((m) => m.ways && !m.kept && m.ways.every((w) => !w.busy)).flatMap((m) => m.ways!.map((w, n) => {
    const r = bounds(drawing(state.doc, w))
    if (!r) return null
    // As wide as it needs, up to the next one.
    const next = m.ways!.flatMap((o) => bounds(drawing(state.doc, o))?.x ?? []).filter((x) => x > r.x)
    const room = next.length ? Math.min(...next) - r.x : 1e5
    return (
      <div key={w.chat} className={`ui way-tag ${looking.way === w.chat ? 'on' : ''}`} style={{ left: r.x, top: r.y, '--w': `${room}px` } as React.CSSProperties}>
        <b dir="auto">{nameOf(w, n)}</b><button type="button" onClick={() => onKeep(c.id, w.chat)}>Keep</button>
      </div>
    )
  })))
}

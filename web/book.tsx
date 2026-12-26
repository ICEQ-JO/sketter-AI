import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Download, Pause, Play, Send, X } from 'lucide-react'
import type { Doc, Entry, Item, Sketch, Tree } from '../src/types.ts'
import { post, type Where } from './api.ts'
import { brainNow } from './brain.tsx'
import { PACK } from './sent.ts'
import { Thumb } from './thumb.tsx'
import { baseOf } from '../src/names.ts'
import { ago, pretty, type Say } from './util.ts'

type Facts = { things: number; canvases: number; net: number; bytes: number; big: { name: string; bytes: number }[] }
const mb = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(n > 1e7 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)
const many = (n: number, word: string) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`

/** What goes in the file, and what stays here, before it is saved. */
export function SendDialog({ project, canvas, book, onClose }: { project: string; canvas?: string; book: number; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [whole, setWhole] = useState(!canvas)
  const [facts, setFacts] = useState<Facts | null>(null)
  const [why, setWhy] = useState('')
  const q = new URLSearchParams({ project, ...(!whole && canvas && { canvas }) })
  useEffect(() => ref.current!.showModal(), [])
  useEffect(() => {
    let on = true // the answer about all canvases can come after you went back to one
    setFacts(null), setWhy('')
    void fetch(`/api/send?${q}&facts`).then((r) => r.json(), () => ({ error: 'Cannot reach Skitter.' })).then((r) => on && (r.error ? setWhy(r.error) : setFacts(r)))
    return () => void (on = false)
  }, [whole])
  return (
    <dialog className="send-out" ref={ref} aria-label="Send" onClose={onClose} onClick={(e) => e.target === ref.current && ref.current!.close()}>
      <header><h2>Send {whole ? pretty(project) : 'this canvas'}</h2><button className="icon" aria-label="Close" onClick={() => ref.current!.close()}><X /></button></header>
      {canvas && book > 1 && <div className="pair" role="radiogroup" aria-label="How much">{[false, true].map((w) => <button key={String(w)} role="radio" aria-checked={whole === w} onClick={() => setWhole(w)}><span>{w ? <>All {book} in <bdi>{pretty(project)}</bdi></> : 'This canvas'}</span></button>)}</div>}
      <p>One file that opens in any browser. No account, nothing to install.</p>
      <ul>
        <li><Check /><span>Everything on {whole ? 'the canvases' : 'the canvas'}<small>{facts ? `${many(facts.things, 'thing')}${facts.canvases > 1 ? ` on ${facts.canvases} canvases` : ''}, and the files it uses` : ' '}</small></span></li>
        <li><Check /><span>They can play with it<small>Controls and presenting work. Yours never changes.</small></span></li>
        <li><Check /><span>They can open it in Skitter<small>And get a copy of their own</small></span></li>
        <li className="not"><X /><span>Your chats, notes for agents and marks<small>Stay on this computer</small></span></li>
      </ul>
      {!!facts?.net && <p className="soft">{many(facts.net, 'video, post or website').replace(/video, post or websites/, 'videos, posts and websites')} {facts.net === 1 ? 'needs' : 'need'} the internet to show.</p>}
      {facts?.big.map((f) => <p className="soft" key={f.name}>{f.name} takes {mb(f.bytes)} of it.</p>)}
      {why && <p role="alert">{why}</p>}
      <footer><span className="soft">{facts ? `About ${mb(facts.bytes)}` : why ? '' : 'Looking…'}</span>{facts && <a className="solid" href={`/api/send?${q}`} download={`${whole ? project : baseOf(canvas!)}.html`} onClick={() => setTimeout(() => ref.current?.close(), 200)}><Download />Save file</a>}</footer>
    </dialog>
  )
}

/** A project as a book: its canvases in the order you give them, to present and send as one. */
export function Book({ t, say, onSend, refresh, more }: { t: Tree[number]; say?: Say; onSend?: () => void; refresh?: () => void; more?: (c: Sketch) => React.ReactNode }) {
  const [drag, setDrag] = useState<{ name: string; over: string } | null>(null)
  const full = t.canvases.filter((c) => c.count)
  const start = () => {
    if (!full.length) return
    sessionStorage.setItem('skitter-book', '1')
    void document.documentElement.requestFullscreen?.().catch(() => {})
    location.hash = `${t.project}/${full[0].name}`
  }
  const put = async (name: string, over: string) => {
    if (name === over) return
    const names = t.canvases.map((c) => c.name)
    const [from, to] = [names.indexOf(name), names.indexOf(over)]
    names.splice(to, 0, ...names.splice(from, 1))
    if (await post('order', { project: t.project, order: names })) refresh?.()
  }
  const things = t.canvases.reduce((n, c) => n + c.count, 0)
  return (
    <section className="book">
      <header>
        <div><h2>{pretty(t.project)}</h2><p>{many(t.canvases.length, 'canvas').replace('canvass', 'canvases')}, {many(things, 'thing')}{!PACK && t.canvases.length > 1 && (t.ordered ? '' : '. Drag them into an order, and they become chapters.')}</p></div>
        <button className="solid" disabled={!full.length} onClick={start}><Play />{full.length > 1 ? 'Present all' : 'Present'}</button>
        {onSend && <button disabled={!full.length} onClick={onSend}><Send />Send</button>}
      </header>
      <ol>
        {t.canvases.map((c, n) => {
          const card: Sketch = { ...c, project: t.project, look: t.look }
          return (
            <li key={c.name} className={drag?.over === c.name && drag.name !== c.name ? 'before' : drag?.name === c.name ? 'held' : ''} draggable={!PACK}
              onDragStart={(e) => (e.dataTransfer.setData('text/plain', c.name), (e.dataTransfer.effectAllowed = 'move'), setDrag({ name: c.name, over: c.name }))}
              onDragOver={(e) => drag && (e.preventDefault(), drag.over !== c.name && setDrag({ ...drag, over: c.name }))}
              onDrop={(e) => drag && (e.preventDefault(), e.stopPropagation(), void put(drag.name, c.name), setDrag(null))} onDragEnd={() => setDrag(null)}>
              <a href={`#${t.project}/${c.name}`} draggable={false} aria-label={`Open ${pretty(c.name)}`} onKeyDown={(e) => {
                const to = e.altKey && !PACK ? ({ ArrowLeft: n - 1, ArrowRight: n + 1 } as Record<string, number>)[e.key] : undefined
                if (to !== undefined && t.canvases[to]) e.preventDefault(), void put(c.name, t.canvases[to].name)
              }}><Thumb c={card} />{c.busy && <span className="working">Agent at work</span>}</a>
              <div>{(t.ordered || PACK) && <i>{n + 1}</i>}<b dir="auto">{pretty(c.name)}</b>{!PACK && <small>{fresh(card) ? 'New from an agent' : ago(c.at)}</small>}{more?.(card)}</div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** Where this canvas stands in its book. */
export function chapters(tree: Tree, w: Where) {
  const t = tree.find((t) => t.project === w.project)
  const list = t && (t.ordered || PACK) ? t.canvases.filter((c) => c.count || c.name === w.canvas).map((c) => c.name) : []
  const n = list.indexOf(w.canvas)
  return { list, n, last: list[n - 1] as string | undefined, next: n < 0 ? undefined : (list[n + 1] as string | undefined) }
}
export function Chapters({ where, at }: { where: Where; at: ReturnType<typeof chapters> }) {
  if (at.list.length < 2) return null
  const link = (name: string | undefined, label: string, icon: React.ReactNode) => <a className="icon" aria-label={name ? `${label}: ${pretty(name)}` : label} data-tip={name && pretty(name)} aria-disabled={!name || undefined} href={name && `#${where.project}/${name}`}>{icon}</a>
  return <div className="ui chapters">{link(at.last, 'Previous chapter', <ArrowLeft />)}<a href={PACK ? '#' : `#`} onClick={() => sessionStorage.setItem('skitter-project', where.project)}><i>{at.n + 1}</i><span dir="auto">{pretty(where.canvas)}</span><small>of {at.list.length}</small></a>{link(at.next, 'Next chapter', <ArrowRight />)}</div>
}

/** The bar in a file someone was sent. */
export function SentBar({ onPresent, onAll, onMade }: { onPresent: () => void; onAll: () => void; onMade: () => void }) {
  const [how, setHow] = useState(false)
  return (
    <>
      <div className="ui sent-bar"><button className="solid" onClick={onPresent}><Play />Present</button><button onClick={onAll}>Everything</button><button onClick={onMade}>Watch it being made</button></div>
      <div className="ui sent-bar right"><button aria-expanded={how} onClick={() => setHow(!how)}>Open in Skitter</button>
        {how && <div className="ui popover"><h3>Get your own copy</h3><ol><li>Get <a href="https://github.com/ICEQ-JO/skitter/releases/latest" target="_blank" rel="noreferrer">Skitter</a>. It is free.</li><li>Drop this file on its first page.</li></ol><p>Then you can change anything, by hand or with an agent.</p></div>}
      </div>
    </>
  )
}

const REAL = new Set<Item['type']>(['pdf', 'docx', 'file', 'youtube', 'web', 'image'])
const WANT = [
  ['Explain it', 'The ideas, with things to try', 'Read what is on this canvas and explain it here, beside it: the main ideas in order, for someone new to it. Where something can be tried, make it interactive with controls.'],
  ['Map it', 'What is in it, and where', 'Read what is on this canvas and draw a map of it here, beside it: its parts as sections with short cards, and arrows where one leads to another. Say where in the source each part comes from.'],
  ['Make a talk', 'Slides, ready to present', 'Read what is on this canvas and make a short slide deck from it here, below it: one idea per slide, about six slides, ready to present.'],
] as const
/** The first thing on a canvas is a file or a link: ask what to make of it. */
export function Beginning({ where, items, onAsked, onClose }: { where: Where; items: Item[]; onAsked: (chat: string) => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const ask = async (text: string) => {
    setBusy(true)
    const r = await post<{ chat: string }>('chat', { ...where, text, about: items.map((i) => i.id), ...brainNow() })
    setBusy(false)
    if (r) onAsked(r.chat)
  }
  return (
    <div className="ui beginning" role="group" aria-label="What do you want from this?">
      <h2>What do you want from this?</h2>
      <div>{WANT.map(([name, more, text]) => <button key={name} disabled={busy} onClick={() => void ask(text)}><b>{name}</b><small>{more}</small></button>)}</div>
      <button className="link" onClick={onClose}>Nothing, just keep it here</button>
    </div>
  )
}
export const begins = (items: Item[]) => items.length > 0 && items.length < 4 && items.every((i) => REAL.has(i.type))

const seenKey = (project: string, canvas: string) => `skitter-seen:${project}/${canvas}`
const fresh = (c: Sketch) => { const was = +(localStorage.getItem(seenKey(c.project, c.name)) ?? 0); return !!was && c.news > was }
/** Remembers when a canvas was last looked at, and gives what agents did since the time before. */
export function useAway(where: Where, log: Entry[] | undefined, items: Item[]) {
  const key = seenKey(where.project, where.canvas)
  const [was] = useState(() => +(localStorage.getItem(key) ?? 0))
  const [open, setOpen] = useState(true)
  useEffect(() => {
    if (PACK) return
    const now = () => { if (!document.hidden) localStorage.setItem(key, String(Date.now())) }
    const t = setInterval(now, 5000)
    now()
    return () => (clearInterval(t), now())
  }, [key])
  // Only what was there when it was opened. What comes later is seen as it happens.
  const first = useRef<Entry[]>(undefined)
  if (log && !first.current) first.current = was ? log.filter((l) => l.by === 'agent' && l.at > was && Date.now() - l.at > 0) : []
  const has = new Map(items.map((i) => [i.id, i]))
  const [made, changed] = [new Set<string>(), new Set<string>()]
  for (const l of first.current ?? []) if (has.has(l.id)) l.text.startsWith('+ ') ? made.add(l.id) : changed.add(l.id)
  for (const id of made) changed.delete(id)
  return { was, made: [...made], changed: [...changed], open: open && made.size + changed.size > 0, close: () => setOpen(false) }
}
export function Away({ news, items, onShow }: { news: ReturnType<typeof useAway>; items: Item[]; onShow: (ids: string[]) => void }) {
  const name = (id: string) => { const i = items.find((i) => i.id === id); return (i?.title || i?.text?.split('\n')[0] || id).slice(0, 40) }
  const row = (ids: string[], word: string) => !!ids.length && <li><button onClick={() => onShow(ids)}><span><b>{word} {many(ids.length, 'thing')}</b><small>{ids.slice(0, 3).map(name).join(', ')}{ids.length > 3 && ` and ${ids.length - 3} more`}</small></span><ArrowRight /></button></li>
  return (
    <div className="ui away" role="status">
      <header><h2>While you were away</h2><button className="icon" aria-label="Close" onClick={news.close}><X /></button></header>
      <p>Agents worked here since you last looked, {ago(news.was).toLowerCase()}.</p>
      <ul>{row(news.made, 'Added')}{row(news.changed, 'Changed')}</ul>
    </div>
  )
}

/** Things in the order they came to be. A section arrives with the first thing it holds. */
export function madeOrder(doc: Doc, log: Entry[] = []) {
  const at = new Map<string, number>()
  for (const l of log) if (l.text.startsWith('+ ')) at.set(l.id, l.at)
  const items = doc.items.filter((i) => i.type !== 'mark')
  const rest = items.filter((i) => i.type !== 'section')
  const first = at.size ? Math.min(...at.values()) : 0
  // What the log no longer remembers came before what it does.
  const when = new Map(rest.map((i, n) => [i.id, at.get(i.id) ?? first - 1e6 + n]))
  for (const s of items.filter((i) => i.type === 'section')) {
    const held = rest.filter((i) => i.x >= s.x - 5 && i.y >= s.y - 5 && i.x + i.w <= s.x + s.w + 5 && i.y + i.h <= s.y + s.h + 5).map((i) => when.get(i.id)!)
    when.set(s.id, held.length ? Math.min(...held) - 0.5 : (at.get(s.id) ?? first - 2e6))
  }
  return items.toSorted((a, b) => when.get(a.id)! - when.get(b.id)!).map((i) => i.id)
}
export function Rewind({ total, at, setAt, onClose }: { total: number; at: number; setAt: (n: number) => void; onClose: () => void }) {
  const [play, setPlay] = useState(true)
  const now = useRef(at)
  now.current = at
  // A small canvas takes its time, a big one is done in about twelve seconds.
  const pause = useMemo(() => Math.max(40, Math.min(450, 12_000 / Math.max(1, total))), [total])
  useEffect(() => {
    if (!play) return
    if (now.current >= total) setAt(0)
    const t = setInterval(() => (now.current >= total ? setPlay(false) : setAt(now.current + 1)), pause)
    return () => clearInterval(t)
  }, [play, total])
  return (
    <div className="ui rewind" role="group" aria-label="Watch it being made">
      <button className="icon" aria-label={play ? 'Pause' : 'Play'} onClick={() => setPlay(!play)}>{play ? <Pause /> : <Play />}</button>
      <input type="range" aria-label="How far" min={0} max={total} value={at} onChange={(e) => (setPlay(false), setAt(+e.target.value))} />
      <span>{at} of {total}</span>
      <button className="icon" aria-label="Close" onClick={onClose}><X /></button>
    </div>
  )
}

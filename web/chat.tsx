/** Asks from the middle of the canvas. Opens beside it when there is something to read. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, History, Plus, Undo2, X } from 'lucide-react'
import type { Chat, Msg, State } from '../src/types.ts'
import { post, type Where } from './api.ts'
import { brainNow } from './brain.tsx'
import { Wave } from './dither.tsx'
import { gist } from './md.tsx'
import { Composer, take, type Asking } from './chat/composer.tsx'
import { Flow } from './chat/flow.tsx'
import { Live, readable, type Act, type Again } from './chat/message.tsx'
import { Queue } from './chat/queue.tsx'
import { deleting, draftKey, draftOf, jump, look, meet, setDraft, unremove, unseen, useStore } from './chat/store.ts'
import { Threads } from './chat/threads.tsx'
import { goVersion } from './versions.tsx'
import type { Say } from './util.ts'

export const IDEAS = [
  'Draw how a web request travels from browser to database',
  'Explain binary search with something I can click through',
  'Make a 5 slide deck about why sleep matters',
  'Map a login flow, with what can go wrong at each step',
]
const NEXT = ['Summarize this canvas', 'What is missing here?', 'Connect the parts that belong together', 'Turn this into a short slide deck']
const CHOSEN = ['Explain how this works', 'What could go wrong here?', 'Turn this into a diagram', 'Make a slide about this']
/** On a phone the tools stand on top of the chat box, so they need to know how high it is right now. */
const tall = (el: HTMLElement | null) => {
  if (!el) return
  const root = document.documentElement.style
  const seen = new ResizeObserver(() => root.setProperty('--ask', `${el.offsetHeight}px`))
  seen.observe(el)
  return () => (seen.disconnect(), void root.removeProperty('--ask'))
}
const hushed = new Set<string>() // replies that were read and put away

type Props = Asking & {
  where: Where; state: State; say: Say; onVersion: (canvas: string, chat: string) => void; onSee: (ids: string[]) => void; chats: Chat[]; ready: boolean; blank: boolean
  docked: boolean; setDocked: (on: boolean) => void; width: number; setWidth: (w: number) => void; open: string | null; setOpen: (id: string | null) => void
  onGo: (id: string) => void; goName: (name: string) => (() => void) | undefined; onConnect: () => void
}

export function ChatPanel(p: Props) {
  const { where, ready, blank, docked, setDocked, open, setOpen } = p
  useStore()
  const chats = p.chats.filter((c) => !deleting.has(c.id))
  const chat = chats.find((c) => c.id === open)
  const [listing, setListing] = useState(false)
  const [editing, setEditing] = useState<string | null>(null) // a sent message, or one that waits
  const [sent, setSent] = useState(0)
  const [over, setOver] = useState(false) // files held above the chat
  const title = useRef<HTMLButtonElement>(null)
  const latest = useRef({ p, chat, chats })
  latest.current = { p, chat, chats }
  const busy = !!chat?.busy
  const last = chat?.msgs.at(-1)
  const others = chats.filter((c) => c.id !== chat?.id && (c.busy || c.held))

  // A reload comes back to the thread that was open, and so to what was being written in it.
  const [kept] = useState(() => `skitter-thread:${where.project}/${where.canvas}`)
  useEffect(() => {
    meet(where, p.chats)
    const id = localStorage.getItem(kept)
    if (!open && p.chats.some((c) => c.id === id)) setOpen(id)
  }, [])
  // Another version came in place of this canvas, with its own thread.
  useEffect(() => {
    const hear = (e: Event) => setOpen((e as CustomEvent<string>).detail)
    addEventListener('skitter-thread', hear)
    return () => removeEventListener('skitter-thread', hear)
  }, [])
  const opened = useRef(false)
  useEffect(() => {
    if (open) localStorage.setItem(kept, open)
    else if (opened.current) localStorage.removeItem(kept)
    opened.current = true
  }, [open])
  useEffect(() => { if (chat && !listing) look(where, chat) })
  // Another thread was asked for, so show it. Deleting the open one leaves the list where it is.
  useEffect(() => (setEditing(null), void (open && setListing(false))), [open])
  useEffect(() => { if (!docked) setListing(false) }, [docked])

  // Said once when the agent starts or finishes, never word by word.
  const [news, setNews] = useState('')
  const was = useRef({ id: chat?.id, busy })
  useEffect(() => {
    if (was.current.id === chat?.id && was.current.busy !== busy) setNews(busy ? 'The agent is working' : last?.error ? 'Something went wrong' : last?.stopped ? 'Stopped' : 'Reply ready')
    was.current = { id: chat?.id, busy }
  }, [chat?.id, busy])

  const show = () => {
    if (!chat && chats.length) setOpen(chats[0].id)
    setDocked(!docked)
    requestAnimationFrame(() => document.getElementById('ask')?.focus())
  }
  const toAsk = () => requestAnimationFrame(() => document.getElementById('ask')?.focus())
  const fresh = () => (setOpen(null), setListing(false), toAsk())
  const use = (say: string) => (setDraft(draftKey(where, chat?.id), { text: say }), toAsk())

  /** Another way is a copy of the canvas with its own thread. What it came from is never changed. */
  const forkAt = async (msg: Msg, more: object = {}) => {
    const { p, chat } = latest.current
    const r = await post<{ chat: string; canvas: string }>('chat-fork', { ...p.where, chat: chat!.id, msg: msg.id, ...more })
    if (r && r.canvas !== p.where.canvas) p.onVersion(r.canvas, r.chat)
    else if (r) p.setOpen(r.chat), setSent((n) => n + 1), toAsk()
    return r
  }
  const [act] = useState<Act>(() => ({
    go: (id) => latest.current.p.onGo(id),
    goName: (name) => latest.current.p.goName(name),
    fork: (m) => forkAt(m),
    edit: (m, text) => forkAt(m, { text, pics: m.pics, ...brainNow(latest.current.chat) }),
    again: (reply, how?: Again) => {
      const msgs = latest.current.chat!.msgs
      const asked = msgs.slice(0, msgs.findIndex((m) => m.id === reply.id)).findLast((m) => m.role === 'user' && !m.steered)
      return asked ? forkAt(asked, { text: asked.text, pics: asked.pics, ...(how ?? { brain: reply.brain, model: reply.model, effort: reply.effort }) }) : Promise.resolve()
    },
    undo: (m) => post('chat-undo', { ...latest.current.p.where, msg: m.id }),
    editing: (id) => setEditing(id),
    keep: (way) => post('chat-keep', { ...latest.current.p.where, chat: latest.current.chat!.id, way }),
    back: (m) => post('chat-back', { ...latest.current.p.where, chat: latest.current.chat!.id, msg: m.id }),
    see: (ids) => latest.current.p.onSee(ids),
  }))
  /** Arrow up goes back to what you said last: what still waits, or what was sent. */
  const editLast = () => {
    const id = chat?.queue?.at(-1)?.id ?? chat?.msgs.findLast((m) => m.role === 'user')?.id
    if (!id) return
    if (!docked && !chat!.queue?.length) setDocked(true)
    setEditing(id)
  }
  const drag = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const move = (m: PointerEvent) => p.setWidth(Math.max(320, Math.min(innerWidth * 0.6, innerWidth - m.clientX)))
    const el = e.currentTarget as HTMLElement
    el.addEventListener('pointermove', move)
    el.addEventListener('lostpointercapture', () => el.removeEventListener('pointermove', move), { once: true })
  }
  // Files dropped on the chat stay in the chat, and never also land on the canvas.
  const drops = {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(), e.stopPropagation(), setOver(true) },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) },
    onDrop: (e: React.DragEvent) => {
      setOver(false)
      const files = [...e.dataTransfer.files]
      if (files.length) e.preventDefault(), e.stopPropagation(), take({ where, chat, onFiles: p.onFiles }, files), toAsk()
    },
  }

  const gone = [...deleting].at(-1)
  const closed = useRef('') // the open thread, if it was the one deleted
  const below = (
    <>
      <p className="sr" role="status">{news}</p>
      {gone && <div className="undone" role="alert"><span>Deleted {gone[1].title}</span><button type="button" onClick={() => (unremove(gone[0]), closed.current === gone[0] && setOpen(gone[0]), toAsk())}><Undo2 />Undo</button></div>}
      {chat && !listing && <Queue key={chat.id} chat={chat} where={where} editing={chat.queue?.some((q) => q.id === editing) || !chat.msgs.some((m) => m.id === editing) ? editing : null} setEditing={setEditing} />}
    </>
  )
  const composer = (
    <Composer {...p} chat={chat} others={!!others.length || chats.some((c) => c.id !== chat?.id && unseen(where)(c))} openPanel={show} editLast={editLast} onFresh={fresh}
      onSent={(id) => (setOpen(id), setListing(false), setSent((n) => n + 1))} />
  )

  if (!docked)
    return <Bar p={p} chat={chat} show={show} use={use} drops={drops} over={over} below={below} composer={composer} />

  const about = p.about.length ? CHOSEN : blank ? IDEAS : NEXT
  const empty = (
    <div className="start">
      <h2>{p.about.length ? 'Ask about what you picked' : blank ? 'What are we making?' : 'Ask about this canvas'}</h2>
      {ready ? about.map((i) => <button type="button" key={i} onClick={() => use(i)}>{i}</button>)
        : <><p>To chat here, install Claude Code, Codex or OpenCode and sign in to it once, then reload.</p><button type="button" onClick={p.onConnect}>Connect another agent</button></>}
    </div>
  )
  return (
    <aside className={`ui chat dock ${over ? 'dropping' : ''}`} aria-label="Agent chat" style={{ width: p.width }} {...drops}>
      <i className="grip" onPointerDown={drag} onDoubleClick={() => p.setWidth(400)} title="Drag to resize" />
      <header>
        <button type="button" ref={title} className="title" aria-expanded={listing} disabled={!chats.length} onClick={() => setListing(!listing)} title="All threads">
          <History /><span dir="auto">{listing ? 'Threads' : chat?.title ?? 'New thread'}</span>{!!others.length && !listing && <i className="live" />}
        </button>
        <button type="button" className="icon" title="New thread" aria-label="New thread" onClick={fresh}><Plus /></button>
        <button type="button" className="icon" title="Close" aria-label="Close chat" onClick={() => (setDocked(false), toAsk())}><X /></button>
      </header>
      {listing ? (
        <Threads chats={chats} where={where} open={open} removed={(id) => id === open && ((closed.current = id), setOpen(null))} close={() => (setListing(false), title.current?.focus())}
          pick={(id) => (delete jump.msg, setOpen(id), setListing(false), toAsk())} />
      ) : (
        <>
          <Flow key={chat?.id ?? 'new'} chat={chat} state={p.state} say={p.say} where={where} act={act} editing={editing} sent={sent} empty={empty} />
        </>
      )}
      <div className="foot">
        {busy && <Wave />}
        {below}
        {composer}
      </div>
    </aside>
  )
}

/** The form at the bottom of the canvas: enough to ask and follow along without leaving it. */
function Bar({ p, chat, show, use, drops, over, below, composer }: { p: Props; chat?: Chat; show: () => void; use: (say: string) => void; drops: object; over: boolean; below: React.ReactNode; composer: React.ReactNode }) {
  const [, redraw] = useState(0)
  const last = chat?.msgs.findLast((m) => !m.steered)
  const key = `${chat?.id}${last?.id}`
  const short = last?.role === 'agent' ? (last.error ? readable(last.text) : gist(last.text)) : ''
  const more = !!last && last.text.replace(/\*\*|`/g, '').trim().length > short.length + 2
  // A reply that was already on screen beside the canvas has been read.
  useLayoutEffect(() => () => { hushed.add(key) }, [])
  const picking = !chat?.busy && last?.ways && !last.kept ? last : undefined
  const answer = !picking && !chat?.busy && last?.role === 'agent' && !hushed.has(key) && !chat?.held
  const working = [...p.chats].some((c) => c.busy)
  return (
    <section className={`ui chat bar-chat ${over ? 'dropping' : ''}`} aria-label="Agent chat" ref={tall} {...drops}>
      <div className="above">
        {chat?.busy && <button type="button" className="now" onClick={show} title="Open the chat"><Live chat={chat} />{!!last?.steps?.length && <small>step {last.steps.length}</small>}<ChevronRight /></button>}
        {picking && <button type="button" className="now" onClick={show}>{picking.ways!.filter((w) => w.ids.length).length} to choose from<small>Keep one on the canvas</small><ChevronRight /></button>}
        {answer && (
          <div className={`answer ${last.error ? 'bad' : ''}`}>
            <p dir="auto">{short || last.text.slice(0, 200) || (last.stopped ? 'Stopped' : 'Done')}</p>
            <button type="button" className="icon" aria-label="Put away" onClick={() => (hushed.add(key), redraw((n) => n + 1), document.getElementById('ask')?.focus())}><X /></button>
            <div>
              {last.made?.slice(0, 3).map((x) => <button type="button" className="go" key={x.id} onClick={() => p.onGo(x.id)}>{x.name}</button>)}
              {last.undo && <button type="button" onClick={() => post('chat-undo', { ...p.where, msg: last.id })}><Undo2 />Undo</button>}
              {(more || last.error) && <button type="button" className="read" onClick={show}>Read all<ChevronRight /></button>}
            </div>
          </div>
        )}
        {p.blank && !chat && p.ready && !draftOf(draftKey(p.where)).pics.length && <div className="ideas">{IDEAS.slice(0, 3).map((i) => <button type="button" key={i} onClick={() => use(i)}>{i}</button>)}</div>}
      </div>
      {working && <Wave />}
      {below}
      {composer}
    </section>
  )
}

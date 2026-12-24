import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, Check, ChevronRight, Copy, History, MapPin, PanelRight, Plus, Square, Trash2, Undo2, X } from 'lucide-react'
import type { Chat, Msg } from '../src/types.ts'
import { post, type Where } from './api.ts'
import { BrainPicker, byline, choose, brainNow } from './brain.tsx'
import { AddPicture, FROM_PICTURE, Pics, STYLE, type Pictures } from './pictures.tsx'
import { fileUrl } from './util.ts'
import { Wave } from './dither.tsx'
import { gist, Markdown } from './md.tsx'

export const IDEAS = [
  'Draw how a web request travels from browser to database',
  'Explain binary search with something I can click through',
  'Make a 5 slide deck about why sleep matters',
  'Map a login flow, with what can go wrong at each step',
]
const NEXT = ['Summarize this canvas', 'What is missing here?', 'Connect the parts that belong together', 'Turn this into a short slide deck']
const QUICK = [
  ['Variations', 'Make 3 clearly different variations of this.'],
  ['Simplify', 'Make this simpler and easier to understand.'],
  ['Go deeper', 'Expand on this with the next level of detail, beside it.'],
  ['Explain', 'Explain this to me in chat, in plain words. Do not change the canvas.'],
]
/** On a phone the tools stand on top of the chat box, so they need to know how high it is right now. */
const tall = (el: HTMLElement | null) => {
  if (!el) return
  const root = document.documentElement.style
  const seen = new ResizeObserver(() => root.setProperty('--ask', `${el.offsetHeight}px`))
  seen.observe(el)
  return () => (seen.disconnect(), void root.removeProperty('--ask'))
}

const k = (n: number) => (n < 1000 ? String(n) : `${n < 10_000 ? (n / 1000).toFixed(1) : Math.round(n / 1000)}k`)

type Props = {
  where: Where; chats: Chat[]; ready: boolean; about: { id: string; title: string; image?: boolean }[]; pics: Pictures; pick: { id: string; el: string; text: string } | null; marks: string[]; blank: boolean
  docked: boolean; setDocked: (on: boolean) => void; width: number; setWidth: (w: number) => void; open: string | null; setOpen: (id: string | null) => void
  onDrop: (id?: string) => void; onClearPick: () => void; onGo: (id: string) => void; goName: (name: string) => (() => void) | undefined; onConnect: () => void
}

/** What the agent made, how long it took, and a way back. */
function Foot({ m, where, onGo }: { m: Msg; where: Where; onGo: (id: string) => void }) {
  const [copied, setCopied] = useState(false)
  return (
    <>
      {!!m.made?.length && <div className="made">{m.made.map((x) => <button type="button" key={x.id} onClick={() => onGo(x.id)}>{x.name}</button>)}</div>}
      <div className="foot">
        {m.brain && <span>{byline(m.brain, m.model)}</span>}
        {m.secs !== undefined && <span title={m.tokens && `${m.tokens.fresh.toLocaleString()} new tokens read, ${m.tokens.cached.toLocaleString()} reread from cache at a tenth of the price, ${m.tokens.out.toLocaleString()} written`}>{m.secs < 60 ? `${m.secs} s` : `${Math.floor(m.secs / 60)} min ${m.secs % 60} s`}{m.tokens && `, ${k(m.tokens.fresh + m.tokens.out)} tokens`}</span>}
        {m.text && <button type="button" className="icon" title="Copy" aria-label="Copy reply" onClick={() => (navigator.clipboard?.writeText(m.text), setCopied(true), setTimeout(() => setCopied(false), 1200))}>{copied ? <Check /> : <Copy />}</button>}
        {m.undo && <button type="button" onClick={() => post('chat-undo', where)}><Undo2 />Undo all of this</button>}
      </div>
    </>
  )
}

/** Asks from the middle of the canvas. Opens beside it when there is something to read. */
export function ChatPanel(p: Props) {
  const { where, chats, ready, about, pics, pick, marks, blank, docked, setDocked, open, setOpen, onDrop, onClearPick, onGo, goName } = p
  const chat = chats.find((c) => c.id === open)
  const [text, setText] = useState('')
  const [without, setWithout] = useState(false) // leave the marks out of this message
  const [hushed, setHushed] = useState('') // a reply that was read and put away
  const [listing, setListing] = useState(false) // past threads
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const stick = useRef(true)
  const busy = !!chat?.busy
  const others = chats.filter((c) => c.busy && c.id !== chat?.id)
  const sending = without || busy ? [] : marks // sent ones are with the agent already
  const last = chat?.msgs.at(-1)
  const key = `${chat?.id}${chat?.msgs.length}`

  useLayoutEffect(() => {
    if (stick.current && list.current && chat && !listing) list.current.scrollTop = list.current.scrollHeight
  })
  useLayoutEffect(() => {
    const el = input.current!
    el.style.height = 'auto'
    el.style.height = `${Math.min(220, el.scrollHeight)}px`
  }, [text, docked, p.width])
  // A thread goes on with the agent it was with, until another is picked.
  useEffect(() => { if (chat?.brain) choose(chat.brain) }, [chat?.id])
  useEffect(() => { if (!marks.length) setWithout(false) }, [marks.length])
  useEffect(() => { if (docked) setHushed(key) }, [docked, key, busy])

  const send = async (say = text) => {
    if ((!say.trim() && !sending.length) || busy) return
    stick.current = true
    setListing(false)
    const pictures = await pics.send(where)
    if (!pictures) return
    const r = await post<{ chat: string }>('chat', { ...where, chat: chat?.id, text: say, pictures, marks: sending, about: about.map((i) => i.id), ...brainNow(), pick: pick ? `${pick.el} in ${pick.id}${pick.text ? `, "${pick.text}"` : ''}` : undefined })
    if (!r) return
    setOpen(r.chat)
    setText('')
    pics.clear()
  }
  const use = (say: string) => (setText(say), input.current?.focus())
  const show = () => {
    if (!chat && chats.length) setOpen(chats[0].id)
    setDocked(!docked)
  }
  const drag = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const move = (m: PointerEvent) => p.setWidth(Math.max(320, Math.min(innerWidth * 0.6, innerWidth - m.clientX)))
    const el = e.currentTarget as HTMLElement
    el.addEventListener('pointermove', move)
    el.addEventListener('lostpointercapture', () => el.removeEventListener('pointermove', move), { once: true })
  }
  const short = last?.role === 'agent' ? gist(last.text) : ''
  const more = !!last && last.text.replace(/\*\*|`/g, '').trim().length > short.length + 2

  const quick = pics.list.length ? FROM_PICTURE : about.length === 1 && about[0].image ? [STYLE, ...QUICK] : about.length ? QUICK : []
  const compose = (
    <form {...pics.box} onSubmit={(e) => (e.preventDefault(), send())}>
      <Pics p={pics} />
      {!!quick.length && !busy && <div className={`quick ${pics.list.length ? 'stay' : ''}`}>{quick.map(([n, say]) => <button type="button" key={n} onClick={() => send(say)}>{n}</button>)}</div>}
      {(!!about.length || pick || !!sending.length) && (
        <div className="chips">
          {!!sending.length && <span className="hot"><MapPin aria-hidden />{sending.length === 1 ? '1 mark' : `${sending.length} marks`}<button type="button" aria-label="Leave marks out" onClick={() => setWithout(true)}><X /></button></span>}
          {about.length > 3 ? <span>{about.length} things<button type="button" aria-label="Clear selection" onClick={() => onDrop()}><X /></button></span>
            : about.map((i) => <span key={i.id}>{i.title || i.id}<button type="button" aria-label={`Remove ${i.id}`} onClick={() => onDrop(i.id)}><X /></button></span>)}
          {pick?.el && <span className="hot">{pick.text.slice(0, 24) || pick.el}<button type="button" aria-label="Remove element" onClick={onClearPick}><X /></button></span>}
        </div>
      )}
      <div className="compose">
        <textarea
          id="ask" ref={input} rows={1} value={text} aria-label="Message"
          placeholder={!ready ? 'Chat needs Claude Code, Codex or OpenCode' : busy ? 'Working. You can write the next message' : sending.length ? 'Add a note, or just send the marks' : pics.list.length ? 'What is it for?' : about.length ? 'What should change?' : chat ? 'Reply' : 'Ask for a diagram, slides, anything'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) e.preventDefault(), send()
            if (e.key === 'Escape') e.stopPropagation(), e.currentTarget.blur()
          }}
        />
        <AddPicture p={pics} />
        <BrainPicker />
        {!docked && <button type="button" className="icon" title="Open the chat beside the canvas" aria-label="Open chat" onClick={show}><PanelRight />{!!others.length && <i className="live" />}</button>}
        {busy ? <button type="button" className="send" aria-label="Stop" onClick={() => post('chat-stop', { ...where, chat: chat!.id })}><Square fill="currentColor" /></button>
          : <button className={`send ${sending.length ? 'word' : ''}`} aria-label={sending.length ? `Send ${sending.length} marks` : 'Send'} disabled={!text.trim() && !sending.length}>{!!sending.length && `Send ${sending.length}`}<ArrowUp /></button>}
      </div>
    </form>
  )

  if (!docked)
    return (
      <section className="ui chat bar-chat" aria-label="Agent chat" ref={tall}>
        {busy && <button type="button" className="now" onClick={show} title="Open the chat"><span role="status">{chat!.status ?? 'Thinking'}</span>{!!last?.steps?.length && <small>step {last.steps.length + 1}</small>}<ChevronRight /></button>}
        {!busy && last?.role === 'agent' && hushed !== key && (
          <div className={`answer ${last.error ? 'bad' : ''}`} role="status">
            <p>{short || last.text.slice(0, 200)}</p>
            <button type="button" className="icon" aria-label="Put away" onClick={() => setHushed(key)}><X /></button>
            <div>
              {last.made?.slice(0, 3).map((x) => <button type="button" className="go" key={x.id} onClick={() => onGo(x.id)}>{x.name}</button>)}
              {last.undo && <button type="button" onClick={() => post('chat-undo', where)}><Undo2 />Undo</button>}
              {more && <button type="button" className="read" onClick={show}>Read all<ChevronRight /></button>}
            </div>
          </div>
        )}
        {blank && !chat && !text && !pics.list.length && ready && <div className="ideas">{IDEAS.slice(0, 3).map((i) => <button key={i} onClick={() => use(i)}>{i}</button>)}</div>}
        {(busy || !!others.length) && <Wave />}
        {compose}
      </section>
    )

  return (
    <aside className="ui chat dock" aria-label="Agent chat" style={{ width: p.width }}>
      <i className="grip" onPointerDown={drag} onDoubleClick={() => p.setWidth(400)} title="Drag to resize" />
      <header>
        <button type="button" className="title" aria-expanded={listing} disabled={!chats.length} onClick={() => setListing(!listing)} title="Past threads"><History /><span>{listing ? 'Threads' : chat?.title ?? 'New thread'}</span></button>
        <button type="button" className="icon" title="New thread" aria-label="New thread" onClick={() => (setOpen(null), setListing(false), input.current?.focus())}><Plus /></button>
        <button type="button" className="icon" title="Close" aria-label="Close chat" onClick={() => setDocked(false)}><X /></button>
      </header>
      {listing ? (
        <div className="threads">
          {chats.map((c) => (
            <div key={c.id} className={c.id === open ? 'on' : ''}>
              <button type="button" onClick={() => (setOpen(c.id), setListing(false), (stick.current = true))}><b>{c.title}</b><span>{c.busy ? c.status ?? 'Working' : gist(c.msgs.at(-1)?.text ?? '')}</span></button>
              <button type="button" className="icon" aria-label={`Delete ${c.title}`} title="Delete thread" onClick={() => (post('chat-delete', { ...where, chat: c.id }), c.id === open && setOpen(null))}><Trash2 /></button>
            </div>
          ))}
        </div>
      ) : (
        <div className="msgs" ref={list} onScroll={(e) => (stick.current = e.currentTarget.scrollHeight - e.currentTarget.scrollTop - e.currentTarget.clientHeight < 60)}>
          {!chat && (
            <div className="start">
              <h2>{blank ? 'What are we making?' : 'Ask about this canvas'}</h2>
              {ready ? (blank ? IDEAS : NEXT).map((i) => <button key={i} onClick={() => use(i)}>{i}</button>)
                : <><p>To chat here, install Claude Code, Codex or OpenCode and sign in to it once, then reload.</p><button onClick={p.onConnect}>Connect another agent</button></>}
            </div>
          )}
          {chat?.msgs.map((m, i) => {
            const now = busy && i === chat.msgs.length - 1
            return (
              <div key={i} className={`msg ${m.role} ${m.error ? 'bad' : ''}`}>
                {!!m.about?.length && <div className="chips">{m.about.slice(0, 6).map((a) => <button type="button" key={a} onClick={() => onGo(a)}>{a}</button>)}</div>}
                {!!m.pictures?.length && <div className="pics">{m.pictures.map((f) => <a key={f} href={fileUrl(where, f)} target="_blank" rel="noreferrer"><img src={fileUrl(where, f)} alt={f} /></a>)}</div>}
                {!!m.steps?.length && (
                  <details open={now || undefined}>
                    <summary>{now ? 'Working' : `${m.steps.length} ${m.steps.length === 1 ? 'step' : 'steps'}`}<ChevronRight /></summary>
                    <ul>{m.steps.map((s, j) => <li key={j}><Check aria-hidden /><span>{s.name}{s.detail && <i> {s.detail}</i>}</span></li>)}</ul>
                  </details>
                )}
                {m.text && (m.role === 'agent' ? <Markdown go={goName}>{m.text}</Markdown> : <p>{m.text}</p>)}
                {!!m.marks?.length && (m.marks.length > 1 || m.text !== m.marks[0].text) && <ol className="sent">{m.marks.map((x) => <li key={x.id}><b>{x.id.replace(/\D+/g, '') || 1}</b><span>{x.text}{x.on && <i> {x.on}</i>}</span></li>)}</ol>}
                {m.role === 'agent' && !now && <Foot m={m} where={where} onGo={onGo} />}
              </div>
            )
          })}
          {busy && <p className="busy" role="status">{chat!.status}</p>}
        </div>
      )}
      {busy && <Wave />}
      {compose}
    </aside>
  )
}

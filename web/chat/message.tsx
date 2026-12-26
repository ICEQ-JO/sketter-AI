// One message: what was asked, or what the agent did and said.
import { memo, useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, Copy, GitFork, Pencil, RotateCcw, Undo2 } from 'lucide-react'
import type { Brain, Chat, Effort, Msg, State } from '../../src/types.ts'
import type { Where } from '../api.ts'
import { brainsHere, byline } from '../brain.tsx'
import { copyText, Markdown } from '../md.tsx'
import { Pop } from './pop.tsx'
import { Ways } from './ways.tsx'
import { picUrl } from './pics.ts'
import { lasted, plural, since } from './store.ts'

export type Again = { brain?: Brain; model?: string; effort?: Effort }
/** What a message can ask for. One object for the whole list, so old messages do not draw again. */
export type Act = {
  go: (id: string) => void; goName: (name: string) => (() => void) | undefined
  fork: (m: Msg) => Promise<unknown>; edit: (m: Msg, text: string) => Promise<unknown>; again: (reply: Msg, how?: Again) => Promise<unknown>; undo: (m: Msg) => Promise<unknown>
  editing: (id: string | null) => void
  keep: (way: string) => Promise<unknown>; back: (m: Msg) => Promise<unknown>; see: (ids: string[]) => void
}
type Props = { m: Msg; state?: State; where: Where; act: Act; working?: Chat; last: boolean; editing: boolean }

const k = (n: number) => (n < 1000 ? String(n) : `${n < 10_000 ? (n / 1000).toFixed(1) : Math.round(n / 1000)}k`)

/** An error in words. Programs often hand back the raw reply of their service. */
export function readable(text: string) {
  const out = text.replace(/(?:API Error:?\s*)?(?:\d{3}\s*)?\{[\s\S]*\}/g, (json) => {
    const said = [...json.matchAll(/"(?:message|detail)"\s*:\s*"((?:\\.|[^"\\])*)"/g)].at(-1)?.[1]
    return said ? said.replace(/\\n/g, ' ').replace(/\\(.)/g, '$1') : 'The agent’s service sent back an error.'
  })
  return out.length > 700 ? `${out.slice(0, 700).trimEnd()}…` : out.trim()
}

/** The one line that says what is happening now, counting. */
export function Live({ chat }: { chat: Chat }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  return <><span className="doing">{chat.status ?? 'Thinking'}</span><span className="secs">{lasted(Math.max(0, Math.round((Date.now() - since(chat)) / 1000)))}</span></>
}

function Steps({ m, working, act }: { m: Msg; working?: Chat; act: Act }) {
  const n = m.steps?.length ?? 0
  const took = m.secs === undefined ? '' : lasted(m.secs)
  const spent = m.tokens && `${m.tokens.fresh.toLocaleString()} new tokens read, ${m.tokens.cached.toLocaleString()} reread from cache at a tenth of the price, ${m.tokens.out.toLocaleString()} written`
  const text = working ? <Live chat={working} /> : <span title={spent}>{[n && plural(n, 'step'), took, m.tokens && `${k(m.tokens.fresh + m.tokens.out)} tokens`].filter(Boolean).join(', ')}</span>
  if (!n) return working || took ? <p className={`trail ${working ? 'on' : ''}`}>{text}</p> : null
  return (
    <details className={`trail ${working ? 'on' : ''}`}>
      <summary>{text}<ChevronRight aria-hidden /></summary>
      <ul>
        {m.steps!.map((s, i) => {
          const inside = <><span>{s.name}</span>{s.detail && <i>{s.detail}</i>}</>
          return <li key={i}>{s.ids?.length ? <button type="button" title="Show on the canvas" onClick={() => act.go(s.ids![0])}>{inside}</button> : <div>{inside}</div>}</li>
        })}
      </ul>
    </details>
  )
}

function Edit({ m, act }: { m: Msg; act: Act }) {
  const [text, setText] = useState(m.text)
  const [sending, setSending] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    box.current!.focus()
    box.current!.setSelectionRange(1e6, 1e6)
    box.current!.scrollIntoView({ block: 'nearest' })
  }, [])
  const done = () => (act.editing(null), document.getElementById('ask')?.focus())
  const send = async () => {
    if (!text.trim() || sending) return
    setSending(true)
    if (await act.edit(m, text.trim())) done()
    else setSending(false)
  }
  return (
    <div className="edit">
      <textarea ref={box} dir="auto" value={text} rows={Math.min(8, text.split('\n').length + 1)} aria-label="Edit message" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => {
        if (e.key === 'Escape') e.stopPropagation(), done()
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) e.preventDefault(), send()
      }} />
      <div><small>Goes on in a copy of the canvas.</small><button type="button" onClick={done}>Cancel</button><button type="button" className="solid" disabled={!text.trim() || sending} onClick={send}>Send</button></div>
    </div>
  )
}

function Actions({ m, act, last }: { m: Msg; act: Act; last: boolean }) {
  const [copied, setCopied] = useState(false)
  const [undoing, setUndoing] = useState(false)
  if (m.role === 'user')
    return (
      <div className="acts">
        <button type="button" className="icon" title="Edit and send again" aria-label="Edit" onClick={() => act.editing(m.id)}><Pencil /></button>
      </div>
    )
  const others = () => brainsHere().filter((b) => b.brain !== m.brain || (b.model && b.model !== m.model))
  return (
    <div className="acts">
      {m.undo && <button type="button" className="undo" disabled={undoing} title="Takes back what this reply did to the canvas. Everything after it stays." onClick={async () => (setUndoing(true), await act.undo(m), setUndoing(false))}><Undo2 />Undo what this drew</button>}
      {m.text && <button type="button" className="icon" title="Copy" aria-label={copied ? 'Copied' : 'Copy reply'} onClick={async () => (await copyText(m.text)) && (setCopied(true), setTimeout(() => setCopied(false), 1200))}>{copied ? <Check /> : <Copy />}</button>}
      {!m.error && !m.ways && <Pop className="icon" label="Try again" button={<RotateCcw />}>
        {(close) => <>
          <p>Try again with</p>
          <button type="button" role="menuitem" onClick={() => (close(), act.again(m))}>Same agent<small>{byline(m.brain, m.model)}</small></button>
          {others().map((b) => <button type="button" role="menuitem" key={b.brain} onClick={() => (close(), act.again(m, { brain: b.brain, model: b.model, effort: b.effort }))}>{b.name}</button>)}
        </>}
      </Pop>}
      {!m.error && !last && <button type="button" className="icon" title="Try something else from here, in a copy of the canvas" aria-label="Try something else from here" onClick={() => act.fork(m)}><GitFork /></button>}
      {m.brain && <span className="who">{byline(m.brain, m.model)}</span>}
    </div>
  )
}

export const Message = memo(function Message({ m, state, where, act, working, last, editing }: Props) {
  const mine = m.role === 'user'
  const said = m.stopped ? m.text.replace(/\n*Stopped\.$/, '') : m.text
  return (
    <div className={`msg ${m.role} ${m.error ? 'bad' : ''} ${last ? 'last' : ''}`} data-msg={m.id}>
      {!!m.about?.length && <div className="chips">{m.about.slice(0, 6).map((a) => <button type="button" key={a} onClick={() => act.go(a)}>{a}</button>)}</div>}
      {!!m.pics?.length && <div className="pics">{m.pics.map((p) => <a key={p} href={picUrl(where, p)} target="_blank" rel="noreferrer"><img src={picUrl(where, p)} alt="Picture you sent" loading="lazy" /></a>)}</div>}
      {!mine && <Steps m={m} working={working} act={act} />}
      {editing ? <Edit m={m} act={act} />
        : mine ? m.text && <p className="said" dir="auto">{m.text}</p>
        : m.error ? <div className="oops"><p dir="auto">{readable(said) || 'Something went wrong.'}</p><button type="button" onClick={() => act.again(m)}><RotateCcw />Try again</button></div>
        : said && <Markdown go={act.goName} live={!!working}>{said}</Markdown>}
      {!!m.marks?.length && (m.marks.length > 1 || m.text !== m.marks[0].text) && <ol className="sent">{m.marks.map((x) => <li key={x.id}><b>{x.id.replace(/\D+/g, '') || 1}</b><span dir="auto">{x.text}{x.on && <i> {x.on}</i>}</span></li>)}</ol>}
      {m.stopped && <p className="aside">Stopped</p>}
      {m.steered && <p className="aside">Said while working</p>}
      {m.ways && state && <Ways m={m} act={act} state={state} />}
      {!!m.made?.length && !working && (!m.ways || m.kept) && <div className="made">{m.made.map((x) => <button type="button" key={x.id} title="Show on the canvas" onClick={() => act.go(x.id)}>{x.name}</button>)}</div>}
      {!working && !editing && <Actions m={m} act={act} last={last} />}
      {!mine && last && !working && !m.error && (!m.ways || m.kept) && <button type="button" className="other" title="Opens a copy of the canvas. This one stays as it is." onClick={() => act.fork(m)}><GitFork />Try something else from here</button>}
    </div>
  )
}, (a, b) => a.act === b.act && a.last === b.last && a.editing === b.editing && !a.working && !b.working && a.state?.doc === b.state?.doc && shape(a.m) === shape(b.m))

/** Everything that can change about a message. Each push brings new objects for the same ones. */
const shape = (m: Msg) => `${m.id}|${m.text}|${m.steps?.length}|${m.made?.length}|${m.secs}|${m.error}|${m.stopped}|${m.undo}|${m.steered}|${m.tokens?.out}|${m.kept}|${m.back}|${m.ways && JSON.stringify(m.ways)}`

// What is waiting for its turn, right above where you write.
import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Pencil, X, Zap } from 'lucide-react'
import type { Chat } from '../../src/types.ts'
import { post, type Where } from '../api.ts'
import { draftKey, draftOf, plural, setDraft } from './store.ts'

const focusAsk = () => document.getElementById('ask')?.focus()

/** One waiting message being changed. It starts with what it says, and tells the list what it holds now. */
function Change({ from, typed, save, done }: { from: string; typed: (text: string) => void; save: (text: string) => void; done: () => void }) {
  const [text, setText] = useState(from)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => (box.current!.focus(), box.current!.setSelectionRange(1e6, 1e6)), [])
  return (
    <li className="on">
      <textarea ref={box} dir="auto" rows={2} value={text} aria-label="Edit waiting message" onChange={(e) => (setText(e.target.value), typed(e.target.value))} onKeyDown={(e) => {
        if (e.key === 'Escape') e.preventDefault(), e.stopPropagation(), done()
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) e.preventDefault(), save(text)
      }} />
      <div><button type="button" onClick={done}>Cancel</button><button type="button" className="solid" disabled={!text.trim()} onClick={() => save(text)}>Save</button></div>
    </li>
  )
}

export function Queue({ chat, where, editing, setEditing }: { chat: Chat; where: Where; editing: string | null; setEditing: (id: string | null) => void }) {
  const queue = chat.queue ?? []
  const typed = useRef<string | null>(null)
  const say = (id: string, what: object) => post('chat-queue', { ...where, chat: chat.id, id, ...what })
  const now = queue.find((q) => q.id === editing)
  const gone = !!editing && !now
  if (now && typed.current === null) typed.current = now.text

  // Sent while it was being changed: the new words move to where you write, so they are not lost.
  useEffect(() => {
    if (!gone || typed.current === null) return
    const key = draftKey(where, chat.id)
    const d = draftOf(key).text
    setDraft(key, { text: d ? `${d}\n${typed.current}` : typed.current })
    typed.current = null
    setEditing(null)
  }, [gone])

  if (!queue.length) return null
  const done = () => ((typed.current = null), setEditing(null), focusAsk())
  const save = async (q: { id: string; text: string }, text: string) => {
    if (text.trim() && (text.trim() === q.text || (await say(q.id, { text: text.trim() })))) done()
  }
  return (
    <section className={`queue ${chat.held ? 'held' : ''}`} aria-label="Waiting messages">
      <header>
        <b>{chat.held ? 'Waiting for you' : queue.length === 1 ? 'Next' : `Next, ${plural(queue.length, 'message')}`}</b>
        {chat.held && <button type="button" className="solid" onClick={() => (post('chat-go', { ...where, chat: chat.id }), focusAsk())}>Send<ArrowUp /></button>}
      </header>
      <ol>
        {queue.map((q) => q.id === editing ? <Change key={q.id} from={q.text} typed={(t) => (typed.current = t)} save={(t) => save(q, t)} done={done} /> : (
          <li key={q.id}>
            <p dir="auto" onDoubleClick={() => ((typed.current = q.text), setEditing(q.id))}>{q.text || (q.pics?.length ? plural(q.pics.length, 'picture') : 'Marks')}</p>
            <button type="button" className="icon" title={chat.busy ? 'Say it now' : 'Send now'} aria-label="Send now" onClick={() => (say(q.id, { now: true }), focusAsk())}><Zap /></button>
            <button type="button" className="icon" title="Edit" aria-label="Edit waiting message" onClick={() => ((typed.current = q.text), setEditing(q.id))}><Pencil /></button>
            <button type="button" className="icon" title="Remove" aria-label="Remove waiting message" onClick={() => (say(q.id, { gone: true }), focusAsk())}><X /></button>
          </li>
        ))}
      </ol>
    </section>
  )
}

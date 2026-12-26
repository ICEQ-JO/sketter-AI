// Where you write, the same in the bar and in the panel.
import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, ImagePlus, MapPin, PanelRight, Split, Square, X } from 'lucide-react'
import type { Chat } from '../../src/types.ts'
import { post, type Where } from '../api.ts'
import { BrainPicker, brainNow, settle } from '../brain.tsx'
import { addPicture, drop, isPicture, picUrl, uploads } from './pics.ts'
import { Pop } from './pop.tsx'
import { draftKey, draftOf, plural, setDraft, useStore } from './store.ts'

const QUICK = [
  ['Variations', 'Make 3 clearly different variations of this.'],
  ['Simplify', 'Make this simpler and easier to understand.'],
  ['Go deeper', 'Expand on this with the next level of detail, beside it.'],
  ['Explain', 'Explain this to me in chat, in plain words. Do not change the canvas.'],
]
/** One tap, instead of finding words for a look. */
const STYLE = ['Use this style', 'Take the look of this project from this picture: its colors, type, shapes and mood. Put it in design.css first, then bring what is on the canvas in line with it. If the canvas is empty, show the look in one frame.']
const FROM_PICTURE = [STYLE, ['Rebuild it here', 'Rebuild what this picture shows here, as real things I can move and change.'], ['Explain it', 'Explain what this picture shows, on the canvas, beside what is there.']]

export type Asking = { about: { id: string; title: string; image?: boolean }[]; pick: { id: string; el: string; text: string } | null; marks: string[]; onDrop: (id?: string) => void; onClearPick: () => void; onFiles: (files: File[]) => Promise<string[]> }
type Props = Asking & {
  where: Where; chat?: Chat; ready: boolean; docked: boolean; width: number; others: boolean
  onSent: (chat: string) => void; openPanel: () => void; editLast: () => void; onFresh: () => void
}

/** Pictures go to the agent, everything else goes on the canvas and comes along as a selected thing. */
export function take(p: { where: Where; chat?: Chat; onFiles: Asking['onFiles'] }, files: File[]) {
  const key = draftKey(p.where, p.chat?.id)
  files.filter(isPicture).forEach((f) => addPicture(p.where, key, f))
  const rest = files.filter((f) => !isPicture(f))
  if (rest.length) p.onFiles(rest)
}

export function Composer(p: Props) {
  const { where, chat, ready, about, pick, marks, onDrop, onClearPick, docked } = p
  useStore()
  const key = draftKey(where, chat?.id)
  const { text, pics } = draftOf(key)
  const going = uploads.filter((u) => u.key === key)
  const busy = !!chat?.busy
  const [without, setWithout] = useState<string>('') // the marks that were left out
  const [n, setN] = useState(0) // ways to try side by side
  const [error, setError] = useState('')
  const sending = busy || without === marks.join() ? [] : marks // sent ones are with the agent already
  const sent = useRef(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const something = !!(text.trim() || pics.length || sending.length)
  const waiting = going.some((u) => !u.error)

  useLayoutEffect(() => {
    const el = input.current!
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [text, docked, p.width, key])

  const send = async (say?: string, now?: boolean) => {
    const words = say ?? text
    if ((!words.trim() && !pics.length && !sending.length) || sent.current || waiting) return
    sent.current = true
    setError('')
    const r = await post<{ chat: string }>('chat', {
      ...where, chat: chat?.id, text: words, marks: sending, about: about.map((i) => i.id), pics: pics.length ? pics : undefined, ...brainNow(chat),
      pick: pick ? `${pick.el} in ${pick.id}${pick.text ? `, "${pick.text}"` : ''}` : undefined, now: busy && now ? true : undefined, ways: n && !busy ? n : undefined,
    }, setError)
    sent.current = false
    if (!r) return
    if (chat) settle(chat.id)
    // Only what was sent goes. Anything written meanwhile stays.
    const d = draftOf(key)
    setDraft(key, { text: d.text === words ? '' : d.text, pics: d.pics.filter((x) => !pics.includes(x)) })
    setN(0)
    p.onSent(r.chat)
  }

  const keys = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter' && !e.shiftKey) e.preventDefault(), send(undefined, e.ctrlKey || e.metaKey)
    // Esc only leaves the box. Stopping the agent takes the button.
    if (e.key === 'Escape') e.stopPropagation(), e.currentTarget.blur()
    if (e.key === 'ArrowUp' && !text && !pics.length) e.preventDefault(), p.editLast()
  }
  const paste = (e: React.ClipboardEvent) => {
    const files = [...e.clipboardData.files]
    if (files.length) e.preventDefault(), take(p, files)
  }
  const full = chat?.full ?? 0
  const quick = pics.length ? FROM_PICTURE : about.length === 1 && about[0].image ? [STYLE, ...QUICK] : about.length ? QUICK : []

  return (
    <form className="composer" onSubmit={(e) => (e.preventDefault(), send())}>
      {!!quick.length && !busy && !waiting && <div className={`quick ${pics.length ? 'stay' : ''}`}>{quick.map(([name, say]) => <button type="button" key={name} onClick={() => send(say)}>{name}</button>)}</div>}
      {(!!about.length || pick || !!sending.length || !!n) && (
        <div className="chips">
          {!!n && !busy && <span className="hot ways-n">Try {[2, 3].map((x) => <button type="button" key={x} aria-pressed={n === x} aria-label={`${x} ways`} onClick={() => setN(x)}>{x}</button>)} ways<button type="button" aria-label="Just one way" onClick={() => (setN(0), input.current?.focus())}><X /></button></span>}
          {!!sending.length && <span className="hot"><MapPin aria-hidden />{plural(sending.length, 'mark')}<button type="button" aria-label="Leave marks out" onClick={() => (setWithout(marks.join()), input.current?.focus())}><X /></button></span>}
          {about.length > 3 ? <span>{about.length} things<button type="button" aria-label="Clear selection" onClick={() => (onDrop(), input.current?.focus())}><X /></button></span>
            : about.map((i) => <span key={i.id}><em>{i.title || i.id}</em><button type="button" aria-label={`Remove ${i.id}`} onClick={() => (onDrop(i.id), input.current?.focus())}><X /></button></span>)}
          {pick?.el && <span className="hot"><em>{pick.text.slice(0, 24) || pick.el}</em><button type="button" aria-label="Remove element" onClick={() => (onClearPick(), input.current?.focus())}><X /></button></span>}
        </div>
      )}
      {!!(pics.length || going.length) && (
        <ul className="thumbs" aria-label="Pictures to send">
          {pics.map((name) => <li key={name}><img src={picUrl(where, name)} alt="" /><button type="button" aria-label="Remove picture" onClick={() => (setDraft(key, { pics: pics.filter((x) => x !== name) }), input.current?.focus())}><X /></button></li>)}
          {going.map((u) => (
            <li key={u.id} className={u.error ? 'bad' : 'going'}>
              <img src={u.url} alt="" />
              {!u.error && <progress value={u.done} max={1} aria-label={`Adding ${u.name}`} />}
              <button type="button" aria-label="Remove picture" onClick={() => (drop(u), input.current?.focus())}><X /></button>
            </li>
          ))}
        </ul>
      )}
      {(error || going.some((u) => u.error)) && <p className="wrong" role="alert">{error || going.find((u) => u.error)!.error}</p>}
      <textarea
        id="ask" ref={input} rows={1} value={text} dir="auto" aria-label="Message" enterKeyHint="send"
        placeholder={!ready ? 'Chat needs Claude Code, Codex or OpenCode' : busy ? 'Working. Write what comes next' : sending.length ? 'Add a note, or just send the marks' : pics.length ? 'What is it for?' : about.length ? 'What should change?' : chat?.msgs.some((m) => m.ways && !m.kept) ? 'Ask for a mix, or keep one' : chat ? 'Reply' : 'Ask for a diagram, slides, anything'}
        onChange={(e) => (setError(''), setDraft(key, { text: e.target.value }))} onKeyDown={keys} onPaste={paste}
      />
      {busy && something && (
        <div className="hint-row">
          <span>Enter queues. Ctrl Enter says it now.</span>
          <button type="button" disabled={waiting} onClick={() => (send(), input.current?.focus())}>Queue</button>
          <button type="button" disabled={waiting} onClick={() => (send(undefined, true), input.current?.focus())}>Say now</button>
        </div>
      )}
      <div className="compose">
        <button type="button" className="icon" title="Add a picture or file" aria-label="Add a picture or file" onClick={() => file.current!.click()}><ImagePlus /></button>
        <input ref={file} type="file" multiple hidden onChange={(e) => (take(p, [...e.target.files!]), (e.target.value = ''), input.current?.focus())} />
        {!busy && <button type="button" className="icon" title="Get 3 different answers side by side" aria-label="Try 3 ways" aria-pressed={!!n} onClick={() => (setN(n ? 0 : 3), input.current?.focus())}><Split /></button>}
        <BrainPicker chat={chat} />
        <span className="gap" />
        {full > 0.6 && (
          <Pop role="dialog" className="icon full" label={`Memory ${Math.round(full * 100)}% full`} button={<svg viewBox="0 0 20 20" aria-hidden><circle cx="10" cy="10" r="7" /><circle cx="10" cy="10" r="7" pathLength="100" strokeDasharray={`${Math.min(100, full * 100)} 100`} /></svg>}>
            {(close) => <>
              <p>The agent’s memory of this thread is {Math.round(full * 100)}% full. It may start to forget how it began.</p>
              <button type="button" onClick={() => (close(), p.onFresh())}>Start fresh from here</button>
            </>}
          </Pop>
        )}
        {!docked && <button type="button" className="icon" title="Open the chat beside the canvas" aria-label="Open chat" onClick={p.openPanel}><PanelRight />{p.others && <i className="live" />}</button>}
        {busy && <button type="button" className="stop" aria-label="Stop" title="Stop" onClick={() => (post('chat-stop', { ...where, chat: chat!.id }), input.current?.focus())}><Square fill="currentColor" /></button>}
        {!busy && <button className={`send ${sending.length ? 'word' : ''}`} aria-label={sending.length ? `Send ${plural(sending.length, 'mark')}` : 'Send'} disabled={!something || waiting}>{!!sending.length && `Send ${sending.length}`}<ArrowUp /></button>}
      </div>
    </form>
  )
}

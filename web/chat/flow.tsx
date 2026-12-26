// The messages of one thread. Stays at the end only while you are there, and remembers where you were.
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ChevronLeft, ChevronRight, GitFork } from 'lucide-react'
import type { Chat } from '../../src/types.ts'
import type { Where } from '../api.ts'
import { Live, Message, type Act } from './message.tsx'
import { jump, places } from './store.ts'
import { splits } from './tree.ts'

type Props = { chat?: Chat; chats: Chat[]; where: Where; act: Act; editing: string | null; sent: number; open: (id: string) => void; empty: ReactNode }

export function Flow({ chat, chats, where, act, editing, sent, open, empty }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const lastTop = useRef(0)
  const [news, setNews] = useState(false)
  const id = chat?.id ?? ''
  const msgs = chat?.msgs ?? []
  const at = chat ? splits(chats, chat) : new Map<string, { ids: string[]; n: number }>()
  const parent = chat?.from && chats.find((c) => c.id === chat.from!.chat)
  const reply = msgs.findLast((m) => !m.steered)
  const writing = chat?.busy && reply?.role === 'agent' ? reply : undefined
  const tail = `${msgs.length}:${msgs.at(-1)?.text.length}:${reply?.steps?.length}`

  const down = () => {
    const el = box.current!
    stick.current = true
    el.scrollTop = el.scrollHeight
    places.delete(id)
    setNews(false)
  }
  const show = (msg: string, off = 0) => {
    const to = inner.current!.querySelector<HTMLElement>(`[data-msg="${CSS.escape(msg)}"]`)
    if (!to) return false
    // Messages out of sight are only estimated, so look once more after they are really there.
    const go = (left: number) => {
      if (!box.current) return
      const by = to.getBoundingClientRect().top - box.current.getBoundingClientRect().top + off
      box.current.scrollTop += by
      if (left) requestAnimationFrame(() => go(left - 1))
    }
    go(4)
    stick.current = false
    return true
  }
  useLayoutEffect(() => {
    const was = places.get(id)
    if (jump.msg && show(jump.msg, -12)) {
      inner.current!.querySelector(`[data-msg="${CSS.escape(jump.msg)}"]`)?.classList.add('found')
      delete jump.msg
    } else if (!was || !show(was.msg, was.off)) down()
    const seen = new ResizeObserver(() => { if (stick.current) box.current!.scrollTop = box.current!.scrollHeight })
    seen.observe(inner.current!)
    seen.observe(box.current!)
    return () => seen.disconnect()
  }, [])
  const began = useRef(sent)
  useLayoutEffect(() => { if (sent !== began.current) down() }, [sent])
  const was = useRef(tail)
  useEffect(() => {
    if (was.current !== tail && !stick.current) setNews(true)
    was.current = tail
  }, [tail])
  /** What is at the top now, unless this is the end. */
  const note = () => {
    if (stick.current) return void places.delete(id)
    const top = box.current!.getBoundingClientRect().top
    const rows = inner.current!.querySelectorAll<HTMLElement>('[data-msg]')
    let lo = 0
    let hi = rows.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (rows[mid].getBoundingClientRect().bottom > top) hi = mid
      else lo = mid + 1
    }
    const first = rows[lo]
    if (first) places.set(id, { msg: first.dataset.msg!, off: top - first.getBoundingClientRect().top })
  }
  // Taken again on the way out: the last scroll can come before the messages there have their real height.
  useLayoutEffect(() => () => note(), [])
  const scrolled = () => {
    const el = box.current!
    // Messages that are drawn late make the thread taller under us. Only going up means you left the end.
    const up = el.scrollTop < lastTop.current - 1
    lastTop.current = el.scrollTop
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 48) stick.current = true
    else if (up) stick.current = false
    if (stick.current) setNews(false)
    note()
  }

  /** The quiet line where a thread splits: where this one came from, and the other versions. */
  const split = (msg: string, from: boolean) => {
    const v = at.get(msg)
    if (!v && !from) return null
    const turn = (by: number) => {
      const next = v!.ids[v!.n + by]
      if (msg) jump.msg = msg
      open(next)
    }
    return (
      <div className="split">
        {from && parent ? <button type="button" className="from" onClick={() => ((jump.msg = chat!.from!.msg), open(parent.id))}><GitFork aria-hidden /><span>Forked from {parent.title}</span></button> : <i />}
        {v && (
          <span role="group" aria-label="Versions">
            <button type="button" className="icon" aria-label="Previous version" disabled={!v.n} onClick={() => turn(-1)}><ChevronLeft /></button>
            <b>{v.n + 1} of {v.ids.length}</b>
            <button type="button" className="icon" aria-label="Next version" disabled={v.n === v.ids.length - 1} onClick={() => turn(1)}><ChevronRight /></button>
          </span>
        )}
      </div>
    )
  }
  const forked = chat?.from && msgs.some((m) => m.id === chat.from!.msg) ? chat.from.msg : ''

  return (
    <div className="flow">
      <div className="msgs" ref={box} onScroll={scrolled} tabIndex={-1}>
        <div className="inner" ref={inner}>
          {!chat ? empty : split('', !!chat.from && !forked)}
          {msgs.map((m, i) => (
            <Fragment key={m.id ?? i}>
              <Message m={m} where={where} act={act} working={m === writing ? chat : undefined} last={i === msgs.length - 1} editing={editing === m.id} />
              {split(m.id, forked === m.id)}
            </Fragment>
          ))}
          {chat?.busy && !writing && <p className="trail on"><Live chat={chat} /></p>}
        </div>
      </div>
      {news && <button type="button" className="below" onClick={down}><ArrowDown />New below</button>}
    </div>
  )
}

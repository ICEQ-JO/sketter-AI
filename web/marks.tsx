import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, Check, Trash2 } from 'lucide-react'
import type { Item } from '../src/types.ts'
import type { Camera, Rect } from './camera.ts'

/** A mark being written. It has no id until it is saved. */
export type Draft = Rect & { id?: string; on?: string; el?: string; quote?: string; text: string }
export const isArea = (m: Rect) => m.w > 8 && m.h > 8
export const markNo = (id: string) => id.match(/\d+$/)?.[0] ?? '1'

/** Numbered pins on whatever they are about. */
export function Marks({ marks, open, doing, done, onOpen }: { marks: Item[]; onOpen: (m: Item) => void; open?: string; doing: boolean; done: Item[] }) {
  return (
    <>
      {marks.map((m) => (
        <div key={m.id} className={`pin ${isArea(m) ? 'area' : ''} ${open === m.id ? 'open' : ''} ${doing ? 'doing' : ''}`} data-mark={m.id} style={{ left: m.x, top: m.y, ...(isArea(m) && { width: m.w, height: m.h }) }}>
          <button aria-label={`Mark ${markNo(m.id)}: ${m.text}`} aria-expanded={open === m.id} onClick={(e) => e.detail === 0 && onOpen(m)}><b>{markNo(m.id)}</b></button>
          {open !== m.id && m.text && <span dir="auto">{m.text}</span>}
        </div>
      ))}
      {done.map((m) => <div key={m.id} className="pin done" style={{ left: m.x, top: m.y }}><button tabIndex={-1} aria-hidden><Check /></button></div>)}
    </>
  )
}

/** Where to write what should change. Opens beside the pin, on the side with room. */
export function MarkCard({ draft, cam, n, chat, onSave, onSend, onRemove, onClose }: { draft: Draft; cam: Camera; n: string; chat: boolean; onSave: (text: string) => void; onSend: (text: string) => void; onRemove: () => void; onClose: () => void }) {
  const [text, setText] = useState(draft.text)
  const [side] = useState(() => {
    const p = cam.toScreen(draft.x + (isArea(draft) ? draft.w : 0), draft.y)
    return `${p.x > innerWidth - 340 ? 'left' : ''} ${p.y > innerHeight - 250 ? 'up' : ''}`
  })
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    input.current!.focus({ preventScroll: true })
    input.current!.setSelectionRange(9999, 9999)
  }, [])
  useLayoutEffect(() => {
    const el = input.current!
    el.style.height = 'auto'
    el.style.height = `${Math.min(180, el.scrollHeight)}px`
  }, [text])
  return (
    <div className={`pin open ${isArea(draft) ? 'area' : ''}`} style={{ left: draft.x, top: draft.y, ...(isArea(draft) && { width: draft.w, height: draft.h }) }}>
      <button tabIndex={-1} aria-hidden><b>{n}</b></button>
      <form
        className={`ui mark-card ${side}`} onSubmit={(e) => (e.preventDefault(), text.trim() && onSave(text.trim()))}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') e.preventDefault(), onClose()
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.target === input.current) {
            e.preventDefault()
            if (text.trim()) (e.ctrlKey || e.metaKey) && chat ? onSend(text.trim()) : onSave(text.trim())
          }
        }}
      >
        {(draft.quote || draft.el) && <p>{draft.quote || draft.el}</p>}
        <textarea ref={input} dir="auto" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="What should change here?" aria-label={`Mark ${n}`} />
        <div>
          {draft.id && <button type="button" className="icon" title="Remove mark" aria-label="Remove mark" onClick={onRemove}><Trash2 /></button>}
          <button className="keep" disabled={!text.trim()}>{draft.id ? 'Save' : 'Add mark'}</button>
          {chat && <button type="button" className="solid" disabled={!text.trim()} title="Ctrl Enter" onClick={() => onSend(text.trim())}>Send now<ArrowUp /></button>}
        </div>
      </form>
    </div>
  )
}

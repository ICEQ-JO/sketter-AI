// Every thread: what is at work, what waits for you, then by day.
import { useEffect, useRef, useState } from 'react'
import { GitFork, Pencil, Search, Trash2 } from 'lucide-react'
import type { Chat } from '../../src/types.ts'
import { post, type Where } from '../api.ts'
import { gist } from '../md.tsx'
import { remove, unseen } from './store.ts'
import { families, group, GROUPS } from './tree.ts'

export function Threads({ chats, where, open, pick, close, removed }: { chats: Chat[]; where: Where; open: string | null; pick: (id: string) => void; close: () => void; removed: (id: string) => void }) {
  const [q, setQ] = useState('')
  const [naming, setNaming] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const fresh = unseen(where)
  // On a touch screen, starting in the search box would bring the keyboard over the list.
  useEffect(() => box.current?.querySelector<HTMLElement>(matchMedia('(pointer: coarse)').matches ? '.row.on > button, .row > button' : 'input, .row.on > button, .row > button')?.focus(), [])

  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const found = (c: Chat) => {
    const hay = `${c.title}\n${c.msgs.map((m) => m.text).join('\n')}`.toLowerCase()
    return words.every((w) => hay.includes(w))
  }
  const list = families(chats).map((f) => ({ ...f, rows: words.length ? f.rows.filter((r) => found(r.chat)) : f.rows })).filter((f) => f.rows.length)
  const sections = GROUPS.map((name) => ({ name, list: list.filter((f) => group(f, fresh, open) === name) })).filter((s) => s.list.length)

  const rename = async (c: Chat, title: string) => {
    setNaming(null)
    if (title.trim() && title.trim() !== c.title) await post('chat-rename', { ...where, chat: c.id, title: title.trim() })
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(c.id)}"] > button`)?.focus())
  }
  const erase = (c: Chat) => {
    const rows = [...box.current!.querySelectorAll<HTMLElement>('.row')]
    const i = rows.findIndex((r) => r.dataset.id === c.id)
    rows[i + 1 < rows.length ? i + 1 : i - 1]?.querySelector('button')?.focus()
    remove(where, c)
    removed(c.id)
  }
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') e.stopPropagation(), close()
    const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!by || naming) return
    e.preventDefault()
    const all = [...box.current!.querySelectorAll<HTMLElement>('input, .row > button:first-child')]
    all[Math.max(0, Math.min(all.length - 1, all.indexOf((document.activeElement as HTMLElement).closest('.row')?.querySelector('button') ?? (document.activeElement as HTMLElement)) + by))]?.focus()
  }
  const sub = (c: Chat) => (c.busy ? c.status ?? 'Working' : c.held ? 'Waiting for you' : gist(c.msgs.at(-1)?.text ?? '') || 'Nothing said yet')

  return (
    <div className="threads" ref={box} onKeyDown={keys}>
      {chats.length > 6 && <label className="seek"><Search aria-hidden /><input value={q} placeholder="Search threads" aria-label="Search threads" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && list[0] && pick(list[0].rows[0].chat.id)} /></label>}
      {sections.map((s) => (
        <section key={s.name}>
          <h3>{s.name}</h3>
          <ul>
            {s.list.map((f) => f.rows.map(({ chat: c, depth }) => (
              <li key={c.id} data-id={c.id} className={`row ${c.id === open ? 'on' : ''}`} style={{ '--depth': words.length ? 0 : depth } as React.CSSProperties}>
                {naming === c.id ? (
                  <input autoFocus defaultValue={c.title} aria-label="Thread name" onFocus={(e) => e.target.select()} onBlur={(e) => rename(c, e.target.value)} onKeyDown={(e) => {
                    if (e.key === 'Enter') e.preventDefault(), e.currentTarget.blur()
                    if (e.key === 'Escape') e.stopPropagation(), (e.currentTarget.value = c.title), e.currentTarget.blur()
                  }} />
                ) : (
                  <>
                    <button type="button" aria-current={c.id === open || undefined} onClick={() => pick(c.id)} onKeyDown={(e) => e.key === 'F2' && setNaming(c.id)}>
                      <b dir="auto">{c.from && !words.length && <GitFork aria-label="Fork" />}{c.way && <em>{c.way.n}</em>}<span>{c.title}</span>{(c.busy || c.held || (c.id !== open && fresh(c))) && <i className={c.busy ? 'live' : 'new'} />}</b>
                      <small dir="auto">{sub(c)}</small>
                    </button>
                    <button type="button" className="icon" aria-label={`Rename ${c.title}`} title="Rename" onClick={() => setNaming(c.id)}><Pencil /></button>
                    <button type="button" className="icon" aria-label={`Delete ${c.title}`} title="Delete" onClick={() => erase(c)}><Trash2 /></button>
                  </>
                )}
              </li>
            )))}
          </ul>
        </section>
      ))}
      {!list.length && <p>{q ? 'No thread says that.' : 'No threads yet.'}</p>}
    </div>
  )
}

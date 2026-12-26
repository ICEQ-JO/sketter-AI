// Ways tried side by side: see each one, and keep one.
import { useState } from 'react'
import { Check } from 'lucide-react'
import type { Chat } from '../../src/types.ts'
import { post, type Where } from '../api.ts'

const others = (all: Chat[], me: Chat) => {
  const n = all.filter((c) => c.id !== me.id).map((c) => c.way!.n)
  return n.length > 1 ? `ways ${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : `way ${n[0]}`
}
const drawn = (c: Chat) => c.msgs.findLast((m) => m.made?.length)?.made![0].id ?? c.msgs.flatMap((m) => m.steps ?? []).findLast((s) => s.ids?.length)?.ids![0]

export function Ways({ all, chat, where, open, onGo }: { all: Chat[]; chat: Chat; where: Where; open: (id: string) => void; onGo: (id: string) => void }) {
  const [sure, setSure] = useState('')
  if (all.length < 2) return null
  const see = (c: Chat) => {
    setSure('')
    open(c.id)
    const id = drawn(c)
    if (id) onGo(id)
  }
  const keep = async () => {
    if (await post('chat-keep', { ...where, chat: chat.id })) setSure(''), document.getElementById('ask')?.focus()
  }
  return (
    <section className="ways" aria-label="Ways tried side by side">
      <div role="tablist" onKeyDown={(e) => {
        const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
        if (!by) return
        const i = (all.findIndex((c) => c.id === chat.id) + by + all.length) % all.length
        see(all[i])
        ;(e.currentTarget.children[i] as HTMLElement).focus()
      }}>
        {all.map((c) => (
          <button type="button" role="tab" key={c.id} aria-selected={c.id === chat.id} tabIndex={c.id === chat.id ? 0 : -1} title={c.title} onClick={() => see(c)}>
            <b>{c.way!.n}</b>{c.busy ? <><i className="live" />Working</> : <><Check aria-hidden />{c.msgs.at(-1)?.error ? 'Failed' : 'Done'}</>}
          </button>
        ))}
      </div>
      {sure === chat.id ? (
        <p><span>Keeping way {chat.way!.n} removes {others(all, chat)}, and what was drawn there.</span><button type="button" autoFocus onClick={() => setSure('')}>Cancel</button><button type="button" className="solid" onClick={keep}>Keep way {chat.way!.n}</button></p>
      ) : (
        <p><span>Looking at way {chat.way!.n} of {all.length}</span><button type="button" className="keep" onClick={() => setSure(chat.id)}>Keep this one</button></p>
      )}
    </section>
  )
}

// Which agent answers in the chat, and with which model.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'
import { EFFORTS, type Brain, type Chat, type Effort, type Model } from '../src/types.ts'

export type BrainInfo = { id: Brain; name: string; here: boolean; install: string; signIn: string }
export const SHORT: Record<Brain, string> = { claude: 'Claude', codex: 'Codex', opencode: 'OpenCode' }
export const HARD: Record<Effort, string> = { low: 'Quick', medium: 'Normal', high: 'Thorough' }

let all: BrainInfo[] = []
const heard = new Set<() => void>()
const changed = () => heard.forEach((f) => f())
export const setBrains = (list: BrainInfo[]) => {
  if (JSON.stringify(list) !== JSON.stringify(all)) (all = list), changed()
}
const current = (): Brain | undefined => {
  const kept = localStorage.getItem('skitter-brain')
  return (all.find((b) => b.here && b.id === kept) ?? all.find((b) => b.here))?.id
}
const modelOf = (b?: Brain): Model | null => {
  try {
    return JSON.parse(localStorage.getItem(`skitter-model-${b}`) ?? 'null')
  } catch {
    return null
  }
}
const effortOf = (b?: Brain) => EFFORTS.find((e) => e === localStorage.getItem(`skitter-effort-${b}`))
export function choose(b: Brain, model?: Model | null, effort?: Effort | null) {
  localStorage.setItem('skitter-brain', b)
  if (model !== undefined) localStorage.setItem(`skitter-model-${b}`, JSON.stringify(model))
  if (effort !== undefined) localStorage.setItem(`skitter-effort-${b}`, effort ?? '')
  changed()
}
/** Threads where another agent was picked than the one they were with. */
const moved = new Set<string>()
export const settle = (chat: string) => void moved.delete(chat)
type Pick = { brain?: Brain; model?: string; name?: string; effort?: Effort }
/** A thread goes on with the agent it was with, until another is picked. */
function pickFor(chat?: Chat): Pick {
  if (chat?.brain && !moved.has(chat.id) && all.some((b) => b.here && b.id === chat.brain)) return { brain: chat.brain, model: chat.model, name: chat.model?.split('/').at(-1), effort: chat.effort }
  const brain = current()
  const model = modelOf(brain)
  return { brain, model: model?.id, name: model?.name, effort: effortOf(brain) }
}
/** Goes along with every message. */
export const brainNow = (chat?: Chat) => {
  const { brain, model, effort } = pickFor(chat)
  return { brain, model, effort }
}
/** The agents that are on this computer, each as it would be asked now. */
export const brainsHere = () => all.filter((b) => b.here).map((b) => ({ brain: b.id, model: modelOf(b.id)?.id, effort: effortOf(b.id), name: `${SHORT[b.id]}${modelOf(b.id) ? `, ${modelOf(b.id)!.name}` : ''}` }))
/** Who wrote a reply, for the line under it. */
export const byline = (b?: Brain, model?: string) => (b ? `${SHORT[b]}${model ? `, ${model.split('/').at(-1)}` : ''}` : '')

const lists = new Map<Brain, Model[]>()

export function BrainPicker({ chat }: { chat?: Chat }) {
  useSyncExternalStore((f) => (heard.add(f), () => void heard.delete(f)), () => `${current()} ${modelOf(current())?.id} ${effortOf(current())} ${all.length}`)
  const { brain: now, model, name, effort } = pickFor(chat)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<Brain | undefined>(now)
  const [q, setQ] = useState('')
  const [got, setGot] = useState<{ brain: Brain; models: Model[]; error?: string } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const info = all.find((b) => b.id === tab)
  // Above everything, on the side of the button with more room.
  useLayoutEffect(() => {
    if (!open) return
    const el = pop.current!
    el.showPopover()
    const place = () => {
      const r = box.current!.getBoundingClientRect()
      const up = r.top > innerHeight - r.bottom
      el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8))}px`
      el.style.top = up ? 'auto' : `${r.bottom + 8}px`
      el.style.bottom = up ? `${innerHeight - r.top + 8}px` : 'auto'
      el.style.setProperty('--room', `${(up ? r.top : innerHeight - r.bottom) - 24}px`)
    }
    place()
    addEventListener('resize', place)
    addEventListener('scroll', place, true)
    return () => (removeEventListener('resize', place), removeEventListener('scroll', place, true))
  }, [open])

  useEffect(() => {
    if (!open || !tab || !info?.here) return
    if (lists.has(tab)) return setGot({ brain: tab, models: lists.get(tab)! })
    let gone = false
    fetch(`/api/models?brain=${tab}`).then((r) => r.json(), () => ({ models: [], error: 'Skitter is not running.' })).then((r: { models: Model[]; error?: string }) => {
      if (!r.error) lists.set(tab, r.models)
      if (!gone) setGot({ brain: tab, ...r })
    })
    return () => void (gone = true)
  }, [open, tab, info?.here])
  useEffect(() => {
    if (!open) return
    const out = (e: PointerEvent) => box.current?.contains(e.target as Node) || setOpen(false)
    addEventListener('pointerdown', out, true)
    return () => removeEventListener('pointerdown', out, true)
  }, [open])

  if (!now) return null
  const list = got?.brain === tab ? got : null
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = (list?.models ?? []).filter((m) => words.every((w) => `${m.name} ${m.id} ${m.free ? 'free' : ''}`.toLowerCase().includes(w)))
  const first = shown.find((m) => !m.off)
  const mine = () => chat && moved.add(chat.id)
  const back = () => box.current?.querySelector('button')?.focus()
  const pick = (m: Model | null) => (mine(), choose(tab!, m), setOpen(false), setQ(''), back())
  const think = (e: Effort | null) => {
    // Keep the agent and model that are shown; only how hard it thinks changes.
    const kept = modelOf(now)?.id === model ? undefined : model ? { id: model, name: name! } : null
    mine()
    choose(now!, kept, e)
  }
  const on = (id?: string) => tab === now && model === id
  const why = <p>OpenCode’s own free models only work inside OpenCode. Pick another one.</p>
  const usual = list?.models.find((m) => m.usual)
  const row = (m: Model | null) => <button type="button" role="option" key={m?.id ?? ''} aria-selected={on(m?.id)} title={m?.id ?? usual?.id} disabled={(m ?? usual)?.off} onClick={() => pick(m)}><span>{m?.name ?? 'Default'}{!m && <small>{usual?.name ?? `What ${SHORT[tab!]} normally uses`}</small>}</span>{m?.free && !m.off && <small>Free</small>}{on(m?.id) && <Check />}</button>
  return (
    <div className="brain" ref={box} onKeyDown={(e) => { if (e.key === 'Escape' && open) e.stopPropagation(), e.preventDefault(), setOpen(false), back(); if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault(), first && pick(first) }}>
      <button type="button" className="brain-now" aria-haspopup="dialog" aria-expanded={open} aria-label={`Agent: ${SHORT[now]}, model: ${name ?? 'default'}${effort ? `, thinking: ${HARD[effort]}` : ''}`} title="Choose the agent, model and how hard it thinks" onClick={() => (setTab(now), setQ(''), setOpen(!open))}><b>{SHORT[now]}</b><span>{name ?? 'Default'}{effort && `, ${HARD[effort].toLowerCase()}`}</span><ChevronDown /></button>
      {open && (
        <div className="popover brain-pop" popover="manual" ref={pop} role="dialog" aria-label="Agent and model">
          <div className="tabs" role="tablist">{all.map((b) => <button type="button" role="tab" key={b.id} aria-selected={tab === b.id} className={b.here ? '' : 'away'} onClick={() => (setTab(b.id), setQ(''))}>{SHORT[b.id]}</button>)}</div>
          {info && !info.here ? <p>{info.name} is not on this computer. <a href={info.install} target="_blank" rel="noreferrer">Install it</a>, then run <code>{info.signIn}</code> once to sign in.</p>
            : !list ? <p role="status">Asking {SHORT[tab!]} for its models…</p> : (
              <>
                {list.models.length > 9 && <label><Search aria-hidden /><input autoFocus value={q} placeholder={`Search ${list.models.length} models`} aria-label="Search models" onChange={(e) => setQ(e.target.value)} /></label>}
                <div className="models" role="listbox" aria-label="Model">
                  {!words.length && row(null)}
                  {!words.length && usual?.off && why}
                  {shown.map((m, i) => [m.from && m.from !== shown[i - 1]?.from && <h4 key={`from ${m.from}`}>{m.from}</h4>, row(m)])}
                  {(words.length || !usual?.off) && shown.some((m) => m.off) && why}
                  {!!words.length && !shown.length && <p>No model called that.</p>}
                </div>
                {list.error && <p>Could not get the list of models. {list.error}</p>}
              </>
            )}
          {tab === now && (
            <div className="effort" role="radiogroup" aria-label="How hard it thinks">
              <h4>How hard it thinks</h4>
              <div>{[null, ...EFFORTS].map((e) => <button type="button" role="radio" key={e ?? ''} aria-checked={(effort ?? null) === e} onClick={() => think(e)}>{e ? HARD[e] : 'Default'}</button>)}</div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

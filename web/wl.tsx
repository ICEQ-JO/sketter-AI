// A [[link]] in text: how it looks, and what it leads to when you point at it.
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AppWindow, AudioLines, Clapperboard, FileText, Globe, Heading, Image, LayoutDashboard, Plus, Shapes, SquareDashed, StickyNote } from 'lucide-react'
import type { Peek } from '../src/backlinks.ts'
import type { Ref } from '../src/wiki.ts'
import { spotOf } from '../src/wiki.ts'
import type { Where } from './api.ts'
import { Thumb } from './thumb.tsx'
import { fileUrl, pretty } from './util.ts'

// ---------- where the links on this canvas lead ----------

type Leads = Record<string, Ref | null>
let leads: Leads = {}
const heard = new Set<() => void>()
export const setLeads = (l: Leads) => ((leads = l), heard.forEach((f) => f()))
const listen = (f: () => void) => (heard.add(f), () => void heard.delete(f))

/** The words a link shows. `biology#Cell` reads as its name, and a page or moment is said in words. */
function shown(to: string, lead?: Ref | null) {
  const at = spotOf(to.slice(to.lastIndexOf('#') + 1))
  const name = to.includes('#') && lead?.id ? lead.name : at ? to.slice(0, to.lastIndexOf('#')) : to
  return at ? `${name}, ${at.startsWith('p') ? `page ${at.slice(1)}` : at}` : name
}
export function Wl({ to, label }: { to: string; label?: string }) {
  const lead = useSyncExternalStore(listen, () => leads[to])
  return <span className={`wl ${lead === null ? 'none' : ''}`} role="link" data-wl={to}>{lead !== undefined && <Kind type={lead ? lead.type ?? 'canvas' : 'new'} />}{label ?? shown(to, lead)}</span>
}
/** Text with [[ ]] split out by the caller: "[[to|label]]" becomes a link. */
export const wl = (p: string, key: number): ReactNode => {
  const [to, label] = p.slice(2, -2).split('|')
  return <Wl key={key} to={to.trim()} label={label} />
}

// ---------- kinds ----------

const KINDS: Record<string, [typeof Globe, string]> = {
  canvas: [LayoutDashboard, 'Canvas'], section: [SquareDashed, 'Section'], note: [StickyNote, 'Note'], text: [Heading, 'Heading'], html: [AppWindow, 'Frame'], image: [Image, 'Picture'],
  video: [Clapperboard, 'Video'], youtube: [Clapperboard, 'Video'], audio: [AudioLines, 'Sound'], pdf: [FileText, 'PDF'], docx: [FileText, 'Document'], file: [FileText, 'File'], web: [Globe, 'Website'], embed: [Globe, 'Website'], new: [Plus, 'Not made yet'],
}
export const kind = (type = '') => KINDS[type]?.[1] ?? 'Shape'
export function Kind({ type = '', color }: { type?: string; color?: string }) {
  const Icon = KINDS[type]?.[0] ?? Shapes
  return <Icon aria-hidden className="kind" style={color ? { color: `var(--c-${color})` } : undefined} />
}
export const placeOf = (r: { project: string; canvas: string; id?: string }, where: Where, area?: string) =>
  r.project === where.project && r.canvas === where.canvas ? area || 'This canvas' : !r.id ? (r.project === where.project ? 'Canvas' : `Canvas in ${pretty(r.project)}`) : r.project === where.project ? pretty(r.canvas) : `${pretty(r.project)}, ${pretty(r.canvas)}`

// ---------- a look before you go ----------

/** What a link leads to: a picture of it, or its first words, with its name and where it is. */
function Glance({ is, to, where, big }: { is: Peek | null; to: string; where: Where; big?: boolean }) {
  return (
    <>
      <header><Kind type={is?.type ?? 'new'} color={is?.color} /><b>{is ? (is.id ? is.name : pretty(is.canvas)) : to}</b></header>
      {is?.src ? <img src={fileUrl(is, is.src)} alt="" draggable={false} /> : is?.sketch ? <Thumb key={is.sketch.at} c={is.sketch} box={is.box} few={2} /> : is?.text ? <p>{is.text}</p> : null}
      {!is?.sketch && !!is?.holds?.length && <ul>{is.holds.map((h) => <li key={h}>{h}</li>)}</ul>}
      <footer>
        <span>{!is ? 'Not made yet. Click to make it.' : is.id ? (is.project === where.project && is.canvas === where.canvas ? `${kind(is.type)} on this canvas` : `${kind(is.type)} on ${placeOf(is, where)}`) : `${placeOf(is, where)}, ${is.count === 1 ? '1 thing' : `${is.count} things`}`}</span>
        {!big && is && is.links > 0 && <span>{is.links === 1 ? '1 link here' : `${is.links} links here`}</span>}
      </footer>
    </>
  )
}
const ask = (where: Where, to: string): Promise<{ peek: Peek | null } | null> => fetch(`/api/peek?${new URLSearchParams({ project: where.project, canvas: where.canvas, to })}`).then((x) => x.json(), () => null)

/** A link that stands alone is a small picture of what it leads to. */
export function LinkCard({ to, where, h }: { to: string; where: Where; h?: number }) {
  const lead = useSyncExternalStore(listen, () => JSON.stringify(leads[to]))
  const [is, setIs] = useState<Peek | null | undefined>()
  useEffect(() => {
    let live = true
    const look = () => void ask(where, to).then((r) => live && r && setIs(r.peek))
    look()
    // What it shows may have changed while you were on the other canvas.
    addEventListener('focus', look)
    return () => ((live = false), removeEventListener('focus', look))
  }, [to, where, lead])
  return <div className={`linkcard ${is === null ? 'none' : ''}`} data-card={to} style={is === undefined ? { height: h } : undefined}>{is === undefined ? <header><b>{to}</b></header> : <Glance is={is} to={to} where={where} big />}</div>
}

/** Rest the pointer on a link and a card shows what is there. */
export function PeekCard({ where, off }: { where: Where; off: boolean }) {
  const [card, setCard] = useState<{ to: string; at: DOMRect; is: Peek | null } | null>(null)
  useEffect(() => {
    if (off) return setCard(null)
    let [on, t, live]: [Element | null, number, boolean] = [null, 0, true]
    const leave = () => (clearTimeout(t), (on = null), document.body.classList.remove('on-link'), setCard(null))
    const over = (e: PointerEvent) => {
      if (e.buttons || e.pointerType === 'touch') return
      // Things on the canvas lie under a shield until they are used, so look through it.
      const el = document.elementsFromPoint(e.clientX, e.clientY).slice(0, 4).find((x) => x.matches('[data-wl], [data-href]')) as HTMLElement | undefined
      if (el === (on ?? undefined)) return
      leave()
      document.body.classList.toggle('on-link', !!el)
      if (!el?.dataset.wl || el.closest('[contenteditable]')) return void (on = el ?? null)
      on = el
      t = window.setTimeout(async () => {
        const r = await ask(where, el.dataset.wl!)
        // The line of the link the pointer is on: a link can break over two.
        const at = [...el.getClientRects()].find((b) => e.clientY >= b.top - 2 && e.clientY <= b.bottom + 2) ?? el.getBoundingClientRect()
        if (live && on === el && r && el.isConnected) setCard({ to: el.dataset.wl!, at, is: r.peek })
      }, 320)
    }
    addEventListener('pointermove', over)
    addEventListener('pointerdown', leave, true)
    addEventListener('wheel', leave, { capture: true, passive: true })
    addEventListener('keydown', leave, true)
    return () => ((live = false), leave(), removeEventListener('pointermove', over), removeEventListener('pointerdown', leave, true), removeEventListener('wheel', leave, true), removeEventListener('keydown', leave, true))
  }, [where, off])
  if (!card) return null
  const { is, at } = card
  const up = at.bottom + 230 > innerHeight && at.top > 250
  return createPortal(
    <div className="ui popover peek" role="tooltip" style={{ left: Math.max(12, Math.min(at.left, innerWidth - 312)), ...(up ? { bottom: innerHeight - at.top + 8 } : { top: at.bottom + 8 }) }}>
      <Glance is={is} to={card.to} where={where} />
    </div>, document.body)
}

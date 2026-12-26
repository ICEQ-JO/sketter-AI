import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Bookmark, ChevronDown, ChevronUp, Map as MapIcon, Search, X } from 'lucide-react'
import { PACK } from './sent.ts'
import { nameOf, spotOf, type Area } from '../src/areas.ts'
import { inside } from '../src/geometry.ts'
import type { Item } from '../src/types.ts'
import type { Camera, Rect } from './camera.ts'
import type { Action } from './panels.tsx'
import type { Saved, View } from './places.tsx'

export type Stop = View & { name?: string }
/** A search that stays with you while you look around. */
export type Hunt = { q: string; ids: string[]; n: number }

export const seek = (items: Item[], q: string) => {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const rank = (i: Item) => (nameOf(i).toLowerCase().startsWith(words[0]) ? 0 : 1) + (i.type === 'section' || (i.type === 'text' && (i.size ?? 0) >= 36) ? 0 : 2)
  return items.filter((i) => { const t = `${i.title} ${i.text ?? ''} ${i.meta?.title ?? ''}`.toLowerCase(); return words.every((w) => t.includes(w)) }).sort((a, b) => rank(a) - rank(b)).slice(0, 80)
}

type Props = {
  parts: Area[]; items: Item[]; here: { area?: string; section?: string }; trail: Stop[]; at: number; canBack: boolean; canForward: boolean
  onBack: () => void; onForward: () => void; onStop: (n: number) => void; saved: Saved[]; onView: (v: View) => void; onSave: () => void
  open: boolean; setOpen: (on: boolean) => void; hunt: Hunt | null; setHunt: (h: Hunt | null) => void; onGo: (r: Rect) => void; onAll: () => void
  mapOn: boolean; setMap: (on: boolean) => void; elsewhere: (q: string) => Promise<Action[]>; inside: (q: string) => Promise<string[]>; cam: Camera; keyName: (k: string) => string
}

/** Back, forward, where you are, and where you could go. Works like the address bar of a browser. */
export function Navigator(p: Props) {
  const { parts, items, here, trail, open, setOpen, hunt, setHunt, onGo, cam } = p
  const [q, setQ] = useState('')
  const [n, setN] = useState(-1)
  const [more, setMore] = useState<Action[]>([])
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const from = useRef<View | null>(null) // where you were before looking around
  // Words in frames and files are on the server. They come after what is written on the canvas itself.
  const [deep, setDeep] = useState<{ q: string; ids: string[] }>({ q: '', ids: [] })
  const found = useMemo(() => {
    const near = seek(items, q)
    return deep.q === q ? [...near, ...items.filter((i) => deep.ids.includes(i.id) && !near.includes(i))].slice(0, 80) : near
  }, [q, items, deep])
  const sections = useMemo(() => items.filter((i) => i.type === 'section'), [items])
  const area = parts.find((a) => a.id === here.area && a.name)
  const section = sections.find((s) => s.id === here.section)
  const placeOf = (i: Item) => sections.find((s) => s !== i && inside(s, i))?.title || parts.find((a) => a.id !== i.id && inside(a, i))?.name

  useEffect(() => {
    if (!open) return
    from.current = { x: cam.x, y: cam.y, k: cam.k }
    setQ(hunt?.q ?? '')
    setN(-1)
    requestAnimationFrame(() => input.current?.select())
  }, [open])
  useEffect(() => {
    if (!open || q.trim().length < 2) return setMore([])
    let gone = false
    const t = setTimeout(() => (p.inside(q).then((ids) => !gone && setDeep({ q, ids })), p.elsewhere(q).then((r) => !gone && setMore(r.slice(0, 8)))), 140)
    return () => ((gone = true), clearTimeout(t))
  }, [q, open])
  useEffect(() => void list.current?.querySelector('.now')?.scrollIntoView({ block: 'nearest' }), [n])

  const hunting = (k: number) => setHunt({ q, ids: found.map((i) => i.id), n: k })
  /** Moving through the list moves the canvas too, so you see each one before you choose. */
  const peek = (k: number) => {
    if (!found.length) return
    const next = (k + found.length) % found.length
    setN(next)
    hunting(next)
    onGo(found[next])
  }
  const choose = (k: number) => (peek(k), setOpen(false), input.current?.blur())
  const cancel = () => {
    if (from.current && n >= 0) cam.to(from.current)
    setHunt(null)
    setOpen(false)
    input.current?.blur()
  }
  const go = (r: Rect) => (setHunt(null), onGo(r), setOpen(false), input.current?.blur())
  const been = trail.map((s, k) => ({ ...s, k })).filter((s, k, all) => s.name && k !== p.at && all.findLastIndex((x) => x.name === s.name) === k && s.name !== (section?.title ?? area?.name)).slice(-4).reverse()

  return (
    <div className={`ui navigator ${open ? 'open' : ''}`} role="search" onBlur={(e) => open && !e.currentTarget.contains(e.relatedTarget) && e.relatedTarget && setOpen(false)}>
      <button className="icon" data-tip="Back to where you were" data-key="Alt ←" aria-label="Back" disabled={!p.canBack} onClick={p.onBack}><ArrowLeft /></button>
      <button className="icon" data-tip="Forward" data-key="Alt →" aria-label="Forward" disabled={!p.canForward} onClick={p.onForward}><ArrowRight /></button>
      <div className="address">
        {open ? (
          <>
            <Search aria-hidden />
            <input ref={input} autoFocus value={q} placeholder="Find or go to" aria-label="Find or go to" onChange={(e) => (setQ(e.target.value), setN(-1), e.target.value || setHunt(null))}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'ArrowDown') e.preventDefault(), peek(n + 1)
                else if (e.key === 'ArrowUp') e.preventDefault(), peek(n < 0 ? -1 : n - 1)
                else if (e.key === 'Enter') e.preventDefault(), found.length ? choose(Math.max(0, n)) : more[0]?.run()
                else if (e.key === 'Escape') cancel()
                else if ((e.ctrlKey || e.metaKey) && /^[fk]$/i.test(e.key)) e.preventDefault(), input.current?.select()
              }} />
          </>
        ) : hunt?.ids.length ? (
          <button className="where" aria-label="Change the search" onClick={() => setOpen(true)}><Search aria-hidden /><b>{hunt.q}</b><small>{hunt.n + 1} of {hunt.ids.length}</small></button>
        ) : (
          <button className="where" aria-label="Where you are. Find or go to a place" onClick={() => setOpen(true)}>
            <Search aria-hidden />
            {area && section ? <><span>{area.name}</span><i>/</i></> : null}
            <b>{section?.title || area?.name || (items.length ? 'Whole canvas' : 'Empty canvas')}</b>
            <kbd>{p.keyName('Ctrl F')}</kbd>
          </button>
        )}
      </div>
      {!open && hunt?.ids.length ? (
        <>
          <button className="icon" aria-label="Previous match" data-tip="Previous match" data-key="Shift F3" onClick={() => step(hunt, -1, items, setHunt, onGo)}><ChevronUp /></button>
          <button className="icon" aria-label="Next match" data-tip="Next match" data-key="F3" onClick={() => step(hunt, 1, items, setHunt, onGo)}><ChevronDown /></button>
          <button className="icon" aria-label="Stop searching" onClick={() => setHunt(null)}><X /></button>
        </>
      ) : <button className="icon" data-tip="Map at the side" data-key="M" aria-label="Map of this canvas" aria-pressed={p.mapOn} onClick={() => (setOpen(false), p.setMap(!p.mapOn))}><MapIcon /></button>}
      {open && (
        <>
          <i className="veil" onPointerDown={cancel} />
          <div className="places" ref={list}>
            {q.trim() ? (
              <>
                {found.length ? <h3>On this canvas<small>{n >= 0 ? `${n + 1} of ` : ''}{found.length}{found.length === 80 ? '+' : ''}</small></h3> : <p>Nothing here says “{q}”.</p>}
                <ul>{found.slice(0, 40).map((i, k) => <li key={i.id}><button className={k === n ? 'now' : ''} onClick={() => choose(k)}><span>{nameOf(i)}</span><small>{placeOf(i)}</small></button></li>)}</ul>
                {!!more.length && <><h3>Other canvases</h3><ul>{more.map((a, k) => <li key={k}><button onClick={a.run}><span>{a.name}</span><small>{a.group}</small></button></li>)}</ul></>}
              </>
            ) : (
              <>
                {!!(been.length + p.saved.length) && (
                  <div className="been">
                    {p.saved.map((s, k) => <button key={`s${k}`} onClick={() => (p.onView(s), setOpen(false))}><Bookmark aria-hidden />{s.name}</button>)}
                    {been.map((s) => <button key={s.k} onClick={() => (p.onStop(s.k), setOpen(false))}><ArrowLeft aria-hidden />{s.name}</button>)}
                  </div>
                )}
                <button className="part" onClick={() => (p.onAll(), setOpen(false))}><b>Whole canvas</b><kbd>0</kbd></button>
                {parts.map((a, k) => (
                  <section key={a.id || 'other'}>
                    {a.name && <button className={`part ${here.area === a.id && !section ? 'now' : ''}`} onClick={() => go(spotOf(a))}><b>{a.name}</b>{k < 9 && <kbd>{k + 1}</kbd>}</button>}
                    {!!a.sections.length && <div>{a.sections.map((s) => <button key={s.id} className={here.section === s.id ? 'now' : ''} onClick={() => go(s)}>{s.title || 'Section'}</button>)}</div>}
                  </section>
                ))}
                {!parts.some((a) => a.name || a.sections.length) && <p>Big headings and sections show up here as places to go.</p>}
              </>
            )}
            <footer>{q.trim() ? <span><kbd>↑ ↓</kbd> look at each <kbd>Enter</kbd> stay <kbd>Esc</kbd> go back</span> : <button onClick={() => (p.onSave(), setOpen(false))}><Bookmark />Save this view</button>}</footer>
          </div>
        </>
      )}
    </div>
  )
}

export function step(h: Hunt, d: number, items: Item[], setHunt: (h: Hunt) => void, onGo: (r: Rect) => void) {
  const n = (h.n + d + h.ids.length) % h.ids.length
  const i = items.find((x) => x.id === h.ids[n])
  setHunt({ ...h, n })
  if (i) onGo(i)
}

const side = (a: Rect, c: { x: number; y: number }) => {
  // From the nearest point: a long row below is below, however far it runs to the right.
  const [dx, dy] = [Math.max(a.x, Math.min(c.x, a.x + a.w)) - c.x, Math.max(a.y, Math.min(c.y, a.y + a.h)) - c.y]
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up'
}

/** Places just out of sight, pointed at from the edge of the view. */
export function Edges({ parts, cam, chapters, refresh, onGo }: { parts: Area[]; cam: Camera; chapters: boolean; refresh: React.RefObject<() => void>; onGo: (r: Rect) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const named = useMemo(() => parts.filter((a) => a.name), [parts])
  const place = () => {
    const el = box.current
    if (!el || !cam.stage) return
    const v = cam.view()
    const near = cam.k >= 0.11 && named.length > 1
    const c = { x: v.x + v.w / 2, y: v.y + v.h / 2 }
    const out = named.map((a, n) => {
      const [dx, dy] = [Math.max(a.x - c.x, 0, c.x - a.x - a.w), Math.max(a.y - c.y, 0, c.y - a.y - a.h)]
      return { a, n, far: Math.hypot(dx, dy), gone: dx > v.w / 2 || dy > v.h / 2 }
    }).filter((o) => near && o.gone).sort((x, y) => x.far - y.far)
      // One per direction is a signpost. More would be a crowd.
      .filter((o, k, all) => all.findIndex((q) => side(q.a, c) === side(o.a, c)) === k)
    const [W, H, inset] = [cam.stage.clientWidth, cam.stage.clientHeight, cam.inset]
    const taken: Rect[] = chapters ? [{ x: W / 2 - 150, y: PACK ? 20 : H - 109, w: 300, h: 43 }] : []
    for (const [n, b] of [...el.children].entries()) if (!out.some((o) => o.n === n)) (b as HTMLElement).style.display = 'none'
    for (const { a, n } of out) {
      const b = el.children[n] as HTMLElement
      const w = Math.min(230, a.name.length * 7.3 + 40)
      const [l, t, r, d] = [inset.l + 12, inset.t + 8, W - inset.r - 12, H - inset.b - 12]
      const [mx, my] = [(l + r) / 2, (t + d) / 2]
      const s = cam.toScreen(Math.max(a.x, Math.min(c.x, a.x + a.w)), Math.max(a.y, Math.min(c.y, a.y + a.h)))
      const [dx, dy] = [s.x - mx, s.y - my]
      const f = Math.min(1, (r - l) / 2 / Math.max(1, Math.abs(dx)), (d - t) / 2 / Math.max(1, Math.abs(dy)))
      const at = { x: Math.max(l, Math.min(r - w, mx + dx * f - w / 2)), y: Math.max(t, Math.min(d - 28, my + dy * f - 14)), w, h: 28 }
      if (at.x + w > r - 180 && at.y + 28 > d - 92) at.y = d - 124 // clear of the small map
      while (taken.some((o) => o.x < at.x + w && at.x < o.x + o.w && Math.abs(o.y - at.y) < 32)) at.y += at.y > my ? -34 : 34
      taken.push(at)
      b.style.cssText = `width:${w}px;transform:translate(${Math.round(at.x)}px,${Math.round(at.y)}px);--turn:${Math.round((Math.atan2(dy, dx) * 180) / Math.PI)}deg`
    }
  }
  refresh.current = place
  useLayoutEffect(place)
  return <div className="edges" ref={box}>{named.map((a) => <button key={a.id} className="ui" tabIndex={-1} onClick={() => onGo(spotOf(a))}><i aria-hidden /><span>{a.name}</span></button>)}</div>
}

import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ExternalLink, FileText, Play } from 'lucide-react'
import type { Item } from '../src/types.ts'
import { measure, post, type Where } from './api.ts'
import { fill } from '../src/live.ts'
import { Ink, Shape } from './shapes.tsx'
import { framePage, PACK } from './sent.ts'
import { fileUrl, SHOT } from './util.ts'
import { lone, seconds } from '../src/wiki.ts'
import { hasLinks, Pdf, rich, TextFile, useSpot, Video } from './docs.tsx'
import { Suggest } from './suggest.tsx'
import { useTyping } from './typing.ts'
import { LinkCard } from './wl.tsx'


/** Loads the new version behind the old one, so edits never flash white. While someone types in it, the old one stays. */
function Frame({ item, where, v, held, away }: { item: Item; where: Where; v: string; held: boolean; away?: string }) {
  const last = `/frame/${where.project}/${where.canvas}/${item.id}?v=${v}`
  const [shown, setShown] = useState(last)
  const url = held ? shown : last
  const now = useRef(url)
  now.current = url
  // Taken out of memory, a picture stands in for it, and stays until the page is back.
  const [still, setStill] = useState(away)
  useEffect(() => void (away && setStill(away)), [away])
  const both = away ? [] : shown === url ? [url] : [shown, url]
  return [still && <img key="still" className="stand-in" src={still} alt="" draggable={false} />, ...both.map((u) => (
    <iframe
      key={u} {...(PACK ? { srcDoc: framePage(where.canvas, item.id) } : { src: u })} title={item.title || item.id} data-frame={item.id} data-current={u === url || undefined}
      sandbox="allow-scripts" allow="fullscreen" style={{ zIndex: u === shown ? 1 : 0 }}
      onLoad={() => u === url && (setTimeout(() => now.current === u && setShown(u), 120), still && setTimeout(() => setStill(undefined), 260))}
    />
  ))]
}

/** A frame while an agent writes it. The page inside swaps in what there is so far. */
export function Sketch({ item, html, code, where: { project, canvas } }: { item: Item; html: string; code: boolean; where: Where }) {
  const ref = useRef<HTMLIFrameElement>(null)
  const [on, setOn] = useState(false)
  useEffect(() => {
    const hear = (e: MessageEvent) => e.source === ref.current?.contentWindow && e.data?.sk === 'draft' && setOn(true)
    addEventListener('message', hear)
    return () => removeEventListener('message', hear)
  }, [])
  useEffect(() => void (on && ref.current?.contentWindow?.postMessage({ draft: html }, '*')), [on, html])
  return (
    <div className={`item is-html sketch ${html ? '' : 'blank'} ${code ? 'code' : ''}`} style={{ left: item.x, top: item.y, width: item.w, height: item.h }}>
      <div className="tag">{item.title || item.id}{code && ', making it work'}</div>
      <div className="body"><iframe ref={ref} src={`/draft/${project}/${canvas}`} title={item.title || 'Being drawn'} sandbox="allow-scripts" tabIndex={-1} /></div>
    </div>
  )
}

function Docx({ url, title }: { url: string; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    const on = async (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow || e.data?.sk !== 'viewer') return
      const docx = await fetch(url).then((r) => r.arrayBuffer())
      ref.current?.contentWindow?.postMessage({ docx }, '*', [docx])
    }
    addEventListener('message', on)
    return () => removeEventListener('message', on)
  }, [url])
  return <iframe ref={ref} src="/viewer.html" title={title} sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" />
}

/** The desktop app shows any website. A browser shows only those that allow it. */
export const APP = !!customElements.get('webview')
export const isPage = (i: Item) => i.type === 'web' && !!(i.meta?.live || i.meta?.page)
export const opens = (i: Item) => isPage(i) && (APP || !!i.meta?.frameable)
type Webview = HTMLElement & { goBack(): void; reload(): void; getURL(): string }
export const webview = (id: string) => document.querySelector<Webview>(`webview[data-site="${CSS.escape(id)}"]`)

/** Outside pages and players. Only the ones in use are loaded, so a canvas full of them stays light. */
export const sleeps = (i: Item) => i.type === 'youtube' || i.type === 'embed' || (i.type === 'web' && !!i.meta?.live)
/** A player keeps running once started. Pages go back to sleep when others are opened. */
export const plays = (i: Item) => i.type === 'youtube' || /(spotify|soundcloud|vimeo|loom|tiktok)\./.test(i.src ?? '')

const asked = new Set<string>()
/** Ask the server, once, for a picture of a page that has none. */
function useStill(item: Item, where: Where, wanted: boolean) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const key = `${where.project}/${where.canvas}/${item.id}`
    if (!wanted || SHOT || item.meta?.snap || asked.has(key)) return
    asked.add(key)
    post('still', { ...where, id: item.id }, true).then((r) => r || setFailed(true))
  }, [wanted, item.id, item.meta?.snap, where])
  return failed
}

/** A picture standing in for a page. In use, a tall one scrolls. */
function Still({ item, where, note }: { item: Item; where: Where; note: string }) {
  const failed = useStill(item, where, true)
  const snap = item.meta?.snap
  return (
    <div className="plain still">
      {snap ? <img src={fileUrl(where, snap)} alt={item.title} draggable={false} /> : <p className="quiet"><b>{item.meta?.title ?? item.title}</b><span>{failed ? 'No picture of this page. That needs Chrome or the desktop app.' : 'Taking a picture…'} {note}</span></p>}
    </div>
  )
}

/** The page itself, over its picture until it has something to show. */
function Site({ item, where }: { item: Item; where: Where }) {
  const ref = useRef<HTMLElement>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || !APP) return
    const ok = () => setReady(true)
    // -3 is a page that was left before it finished.
    const bad = (e: Event) => { const x = e as Event & { errorCode: number; isMainFrame: boolean }; if (x.isMainFrame && x.errorCode !== -3) setFailed(true) }
    const start = () => setFailed(false)
    el.addEventListener('dom-ready', ok)
    el.addEventListener('did-fail-load', bad)
    el.addEventListener('did-start-loading', start)
    return () => (el.removeEventListener('dom-ready', ok), el.removeEventListener('did-fail-load', bad), el.removeEventListener('did-start-loading', start))
  }, [])
  const cls = `site ${ready && !failed ? 'ready' : ''}`
  return (
    <>
      <Still item={item} where={where} note="" />
      {APP
        ? <webview ref={ref as never} className={cls} src={item.src} data-site={item.id} partition="persist:web" allowpopups={'true' as never} />
        : <iframe className={cls} src={item.src} title={item.title} onLoad={() => setReady(true)} sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerPolicy="no-referrer" />}
      {!ready && !failed && <p className="site-note">Loading…</p>}
      {failed && <p className="site-note">This page could not be loaded.</p>}
    </>
  )
}

function Web({ item, where, live }: { item: Item; where: Where; live: boolean }) {
  const m = item.meta ?? {}
  const [broken, setBroken] = useState(false)
  if (live && opens(item)) return <Site item={item} where={where} />
  if (isPage(item)) return <Still item={item} where={where} note={opens(item) ? 'Click to use it.' : ''} />
  return (
    <div className="web">
      {!item.meta ? <div className="initial loading" /> : m.image && !broken ? <img src={m.image} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} /> : <div className="initial">{(m.title ?? item.title)[0]?.toUpperCase()}</div>}
      <div>
        <b>{m.title ?? item.title}</b>
        {m.description && <p>{m.description}</p>}
        <a href={item.src} target="_blank" rel="noreferrer">{m.site ?? item.title}<ExternalLink size={13} aria-hidden /></a>
      </div>
    </div>
  )
}

const PAD: Partial<Record<string, number>> = { diamond: 0.5, triangle: 0.5, ellipse: 0.72, hexagon: 0.74, cloud: 0.7 }

/** Text you can edit in place: notes, headings, and labels inside shapes. */
function Words({ item, where, got, editing, onDone }: { item: Item; where: Where; got?: string; editing: boolean; onDone: Typed }) {
  const { ref, text, key } = useTyping<HTMLDivElement>(item.text ?? '', editing, onDone)
  const shape = item.type === 'shape'
  const grow = 1 / (PAD[item.shape ?? ''] ?? 1)
  const extra = item.shape === 'person' ? 110 : item.shape === 'cylinder' ? 44 : 20
  useEffect(() => {
    const el = ref.current!
    const ro = new ResizeObserver(() => {
      const [w, h] = [el.offsetWidth, el.offsetHeight]
      if (!w) return
      if (shape) {
        const need = Math.round(h * grow + extra)
        if (item.text !== undefined && h > 40 && need > item.h + 2) measure(where, { id: item.id, h: need })
      } else if (item.type === 'text' ? Math.abs(w - item.w) > 2 || Math.abs(h - item.h) > 2 : item.auto && Math.abs(h - item.h) > 3) measure(where, { id: item.id, h, ...(item.type === 'text' && { w }) })
    })
    ro.observe(el)
    return () => ro.disconnect()
    // `editing` too: starting to type puts a fresh element here, and the old one is no longer measured.
  }, [item.auto, item.h, item.w, item.id, item.text, item.type, shape, grow, extra, where, editing])
  const font = item.font ?? (shape ? (item.clean ? 'clean' : 'hand') : 'clean')
  const size = item.size ?? (shape ? (item.card ? 19 : 22) : item.type === 'note' ? 20 : 52)
  // While typing, links stay as written.
  const show = (raw?: string) => {
    if (editing || !raw) return raw
    const s = got ? fill(raw, JSON.parse(got)) : raw
    return hasLinks(s) ? rich(s) : s
  }
  const suggest = useRef<(e: React.KeyboardEvent) => boolean>(null)
  // Drawn as a card only when the item says so, so canvases from before look as they did.
  const to = item.card && !shape && !editing ? lone(item.text) : undefined
  const box = (
    <div
      // A fresh element per text keeps React and contentEditable from fighting. While typing it stays.
      key={key} ref={ref} dir="auto" className={`${shape ? 'label' : item.type} ${item.card && shape ? 'card' : ''} ${to ? 'links-to' : ''} ${font}`} style={{ fontSize: size }} role={editing ? 'textbox' : undefined} aria-label={editing ? 'Text' : undefined}
      contentEditable={editing ? 'plaintext-only' : undefined} suppressContentEditableWarning spellCheck={editing}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return // Enter and Escape belong to the keyboard that is still making a word
        if (editing && suggest.current?.(e)) return
        if (!editing || (e.key === 'Tab' && shape)) return // Tab goes on to the next box
        e.stopPropagation()
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) e.preventDefault(), e.currentTarget.blur()
      }}
    >
      {to ? <LinkCard to={to} where={where} h={item.type === 'text' ? item.h : item.h - 36} /> : item.card && shape && !editing && item.text?.includes('\n') ? <><b>{show(item.text.slice(0, item.text.indexOf('\n')))}</b><span>{show(item.text.slice(item.text.indexOf('\n') + 1))}</span></> : show(text)}
    </div>
  )
  const list = editing && <Suggest field={ref} keys={suggest} where={where} id={item.id} />
  return shape ? <><Shape i={item} /><div className={`words in-${item.shape ?? 'round'} ${item.fill === 'solid' ? 'on-solid' : ''}`}>{box}</div>{list}</> : <>{box}{list}</>
}

/** Its thumbnail until clicked. A link can ask for a moment, so the player starts there. */
function YouTube({ item, live, woken }: { item: Item; live: boolean; woken: boolean }) {
  const at = useSpot(item.id)
  const base = item.src!.split('?')[0]
  // YouTube does not play in a page that was opened from a disk.
  if (PACK && location.protocol === 'file:') return <a className="poster" href={`https://www.youtube.com/watch?v=${base.split('/').at(-1)}`} target="_blank" rel="noreferrer"><img src={`https://i.ytimg.com/vi/${base.split('/').at(-1)}/hqdefault.jpg`} alt={item.title} draggable={false} /><Play aria-hidden /><span className="goes">Watch on YouTube</span></a>
  if (!live) return <div className="poster"><img src={`https://i.ytimg.com/vi/${base.split('/').at(-1)}/hqdefault.jpg`} alt={item.title} draggable={false} referrerPolicy="no-referrer" /><Play aria-hidden /></div>
  const src = at ? `${base}?start=${seconds(at.at)}&autoplay=1` : woken ? `${item.src}${item.src!.includes('?') ? '&' : '?'}autoplay=1` : item.src
  return <iframe key={at?.n} src={src} title={item.title} allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" />
}

function Body({ item, where, v, held, away, got, editing, awake, onDone }: { item: Item; where: Where; v: string; held: boolean; away?: string; got?: string; editing: boolean; awake: Awake; onDone: Typed }) {
  const live = awake > 0
  const src = item.src ?? ''
  switch (item.type) {
    case 'html': return <Frame item={item} where={where} v={v} held={held} away={away} />
    case 'ink': return <Ink i={item} />
    case 'section': return null
    case 'shape':
    case 'note':
    case 'text': return <Words item={item} where={where} got={got} editing={editing} onDone={onDone} />
    case 'image': return <img className="media" src={fileUrl(where, src)} alt={item.title} draggable={false} referrerPolicy="no-referrer" />
    case 'video': return <Video id={item.id} src={fileUrl(where, src)} />
    case 'audio': return <Video id={item.id} src={fileUrl(where, src)} audio />
    case 'pdf': return <Pdf id={item.id} url={fileUrl(where, src)} width={item.w} />
    case 'docx': return PACK ? <a className="filecard" href={fileUrl(where, src)} download={item.title}><FileText aria-hidden /> {item.title}</a> : <Docx url={fileUrl(where, src)} title={item.title} />
    case 'web': return <Web item={item} where={where} live={live} />
    case 'file': return item.text ? <TextFile name={item.src || item.title} text={item.text} /> : <a className="filecard" href={fileUrl(where, src)} download><FileText aria-hidden /> {item.title}</a>
    case 'youtube': return <YouTube item={item} live={live} woken={awake === 2} />
    case 'embed': if (!live) return <Still item={item} where={where} note="Click to load it." />
    // falls through
    default: return <iframe src={src} title={item.title} data-embed={item.id} allow="fullscreen; encrypted-media" sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation" referrerPolicy="strict-origin-when-cross-origin" />
  }
}

function Tag({ item, editing, onDone }: { item: Item; editing: boolean; onDone: Typed }) {
  const { ref, text, key } = useTyping<HTMLDivElement>(item.title, editing, onDone)
  return (
    <div className="tag" dir={item.src ? undefined : 'auto'} key={key} ref={ref} contentEditable={editing ? 'plaintext-only' : undefined} suppressContentEditableWarning role={editing ? 'textbox' : undefined} aria-label={editing ? 'Section name' : undefined}
      onKeyDown={(e) => {
        if (!editing) return
        e.stopPropagation()
        if (!e.nativeEvent.isComposing && (e.key === 'Enter' || e.key === 'Escape')) e.preventDefault(), e.currentTarget.blur()
      }}
    >{text || (item.type === 'section' ? 'Section' : item.id)}</div>
  )
}

/** What someone typed, or null if they changed nothing, and what was there when they began. */
type Typed = (typed: string | null, was: string) => void

/** 0: a still. 1: loaded to be shown, as in a presentation. 2: the person opened it. */
export type Awake = 0 | 1 | 2

/** away: a picture of a frame that left memory. held: someone is typing in this frame, so it does not load again yet. got: the values its arrows bring, for {names} in its text. wired: part of a chain, so it runs even out of sight. holes: its controls, which work without opening it first. */
type Props = { item: Item; where: Where; v: string; held?: boolean; got?: string; wired?: boolean; holes?: string; cls: string; awake: Awake; away?: string; n?: number; inside: boolean; editing: boolean; onDone: (id: string, field: 'text' | 'title', typed: string | null, was: string) => void }

export const DRAWN = new Set(['shape', 'ink', 'note', 'text', 'section'])

export const ItemView = memo(function ItemView({ item, where, v, held = false, got, wired, holes, cls, awake, away, n = 0, inside, editing, onDone }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  // Heavy things load the first time they come near the screen.
  useEffect(() => {
    if (near) return
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: '500px' })
    io.observe(ref.current!)
    return () => io.disconnect()
  }, [near])
  const light = DRAWN.has(item.type)
  const color = item.color || (item.type === 'note' ? 'yellow' : item.type === 'section' ? 'gray' : 'ink')
  return (
    <div ref={ref} className={`item is-${item.type} ${cls} ${inside ? 'inside' : ''}`} data-id={item.id} style={{ left: item.x, top: item.y, width: item.w, height: item.h, '--c': `var(--c-${color})`, '--n': n } as React.CSSProperties}>
      {(!light || item.type === 'section') && <Tag item={item} editing={editing && item.type === 'section'} onDone={(t, was) => onDone(item.id, 'title', t, was)} />}
      {item.type === 'section' && ['t', 'r', 'b', 'l'].map((s) => <i key={s} className={`edge ${s}`} />)}
      <div className="body">{(near || light || wired) && <Body item={item} where={where} v={v} held={held} away={away} got={got} editing={editing} awake={awake} onDone={(t, was) => onDone(item.id, 'text', t, was)} />}</div>
      {!inside && !editing && item.type !== 'section' && <div className="shield" style={holes ? { clipPath: `path(evenodd, "M-9 -9H${item.w + 9}V${item.h + 9}H-9Z${holes}")` } : undefined} />}
    </div>
  )
}, (a, b) => a.v === b.v && a.held === b.held && a.got === b.got && a.wired === b.wired && a.holes === b.holes && a.cls === b.cls && a.awake === b.awake && a.away === b.away && a.inside === b.inside && a.editing === b.editing && a.onDone === b.onDone && a.n === b.n && (a.item === b.item || JSON.stringify(a.item) === JSON.stringify(b.item)))

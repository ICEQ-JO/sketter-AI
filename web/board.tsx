import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Waypoints, ArrowUpRight, ArrowLeft, ArrowRight, ChevronDown, Circle, Code, Copy, Diamond, Ellipsis, Eraser, Eye, Frame, Group, Hand, House, Keyboard, LayoutGrid, MapPin, MessageSquare, Minus, MousePointer2, Palette as PaletteIcon, Pencil, Play, Plus, Redo2, Slash, Shapes, SquareRoundCorner, StickyNote, Trash2, Type, Undo2, Ungroup, X, BookOpen, RotateCw, ExternalLink } from 'lucide-react'
import { flushSync } from 'react-dom'
import { areas, nameOf, spotOf } from '../src/areas.ts'
import { cast, choices, deck as stopsOf, holds as shows, walk, type At, type Show, type Stop as Shown } from '../src/deck.ts'
import { inside as holds, route, SIDES, sidePoint, type P } from '../src/geometry.ts'
import { linkName, linksIn, lone, type Ref } from '../src/wiki.ts'
import { goSpot } from './docs.tsx'
import { kind as kindOf, PeekCard, setLeads } from './wl.tsx'
import { arriving, carried } from '../src/live.ts'
import { useLive } from './live.ts'
import { listen } from './tabs.ts'
import { keepWords } from './unsaved.tsx'
import type { Arrow, Draft as Drawing, End, Item, Op, Push, ShapeKind, Side, State } from '../src/types.ts'
import type { Info } from './App.tsx'
import { brainNow } from './brain.tsx'
import { measure, ops as sendOps, post, upload, type Where } from './api.ts'
import { crossfade, bounds, Camera, type Rect } from './camera.ts'
import { ChatPanel } from './chat.tsx'
import { Cull } from './cull.ts'
import { Connect } from './connect.tsx'
import { Dunes } from './dither.tsx'
import { NewName } from './home.tsx'
import { isArea, MarkCard, markNo, Marks, type Draft } from './marks.tsx'
import { LinkMap, LinksPanel } from './linked.tsx'
import { Minimap } from './minimap.tsx'
import { DRAWN, ItemView, plays, Sketch, sleeps, APP, isPage, opens, webview } from './items.tsx'
import { Update } from './update.tsx'
import { CodePanel, NotesPanel, Help, InsertMenu, lookOf, LookPanel, Menu, Palette, SHAPE_ICONS, StyleBar, type Action, type Look } from './panels.tsx'
import { headed, Planner, Presenting, Route, type Veil } from './present.tsx'
import { MapPanel, placeAt, Signs, type Saved } from './places.tsx'
import { ArrowLabel, ArrowView, inkPath } from './shapes.tsx'
import { Edges, Navigator, step as stepHunt, type Hunt, type Stop } from './nav.tsx'
import { setWheelZooms, wheelTo, wheelZooms } from './wheel.ts'
import { cameFrom, flipTheme, keys, pretty, SHOT, type Say } from './util.ts'

type Tool = 'select' | 'hand' | 'shape' | 'arrow' | 'line' | 'pen' | 'text' | 'note' | 'section' | 'eraser' | 'mark'
type Pick = { id: string; el: string; text: string }
type Wire = { from: End; to: End; id?: string; fromSide?: Side; toSide?: Side; line?: Arrow['line']; end?: Arrow['end'] }
type Drag = { move?: (p: P, e: PointerEvent) => void; up?: (p: P, e: PointerEvent, moved: boolean) => void }
type Clip = { where: Where; items: Item[]; arrows: Arrow[]; html: Record<string, string>; text: string }
type Pop = 'insert' | 'notes' | 'shapes' | 'look' | 'rename' | 'canvas' | { code: string } | null

/** Which style settings each kind of thing understands. */
const KNOWS: Record<string, (keyof Look)[]> = {
  shape: ['color', 'fill', 'dash', 'weight', 'clean', 'font', 'size', 'shape'], ink: ['color', 'weight'], text: ['color', 'font', 'size'], note: ['color', 'font', 'size'], section: ['color'],
  arrow: ['color', 'dash', 'weight', 'clean', 'line', 'start', 'end'],
}
const NAMES: Partial<Record<string, string>> = { rect: 'box', round: 'box', diamond: 'decision', cylinder: 'database', ink: 'drawing' }
const RATIO = new Set(['image', 'video', 'youtube', 'ink', 'text'])
const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }
const HANDLES = ['nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w']
const EDITS = new Set(['html', 'shape', 'note', 'text', 'section'])
const goKey = 'skitter-goto'

let clip: Clip | null = null
const brushes: Record<string, Look> = (() => {
  try {
    return JSON.parse(localStorage.getItem('skitter-brush') ?? '{}')
  } catch {
    return {}
  }
})()

const only = (look: Look, kind: string) => Object.fromEntries(KNOWS[kind].filter((k) => look[k] !== undefined).map((k) => [k, look[k]])) as Look
const pinned = (a: Pick2, get: (id: string) => Item | undefined) => {
  // Keep a side only when the automatic choice would differ, so lines stay sensible when things move.
  const auto = route({ from: a.from, to: a.to, line: a.line }, get)
  const held = route(a, get)
  const same = (p?: P, q?: P) => !!p && !!q && Math.hypot(p.x - q.x, p.y - q.y) < 2
  return { fromSide: a.fromSide && !same(auto?.a, held?.a) ? a.fromSide : undefined, toSide: a.toSide && !same(auto?.b, held?.b) ? a.toSide : undefined }
}
type Pick2 = { from: End; to: End; line?: Arrow['line']; fromSide?: Side; toSide?: Side }

/** How wide something must be on screen, in pixels, before a click puts it to use. */
const USABLE = 200
const HINTED = new Set(['youtube', 'embed', 'x', 'linkedin', 'pdf', 'docx'])

export function Board({ where, info, open, refresh, say }: { where: Where; info: Info; open: (w: Where) => void; refresh: () => void; say: Say }) {
  const cam = useMemo(() => new Camera(), [])
  const stage = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const zoomText = useRef<HTMLButtonElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [state, setState] = useState<State | null>(null)
  const [gone, setGone] = useState(false)
  const [silent, setSilent] = useState(false)
  const [tool, setTool] = useState<Tool>('select')
  const [kind, setKind] = useState<ShapeKind>('round')
  const [sel, setSel] = useState<string[]>([])
  const [inside, setInside] = useState<{ id: string; mode: 'use' | 'edit' } | null>(null)
  const [pick, setPick] = useState<Pick | null>(null)
  const [typingIn, setTypingIn] = useState('') // the frame whose words are being typed
  const [move, setMove] = useState<Record<string, Partial<Item>>>({}) // live drag, before it is saved
  const [moveArrow, setMoveArrow] = useState<Record<string, Partial<Arrow>>>({})
  const [guides, setGuides] = useState<Rect[]>([])
  const [box, setBox] = useState<(Rect & { tool?: Tool }) | null>(null)
  const [stroke, setStroke] = useState<number[] | null>(null)
  const [wire, setWire] = useState<Wire | null>(null)
  const [rubbed, setRubbed] = useState<string[]>([])
  const [hover, setHover] = useState<string | null>(null)
  const [flash, setFlash] = useState<string[]>([])
  const [born, setBorn] = useState<string[]>([])
  const [drafts, setDrafts] = useState<Record<string, Drawing>>({}) // what each agent is writing right now
  const drafted = useRef<Record<string, Drawing>>({})
  const made = useRef(new Set<string>()) // everything agents touched since the last one finished
  const [follow, setFollow] = useState(true)
  const [pop, setPop] = useState<Pop>(null)
  const [menu, setMenu] = useState<{ at: P; actions: Action[] } | null>(null)
  const [part, setPart] = useState<string | null>(null) // which style popover is open
  const [dialog, setDialog] = useState<'help' | 'commands' | 'connect' | 'linkmap' | null>(null)
  const [chatOn, setChatOn] = useState(() => innerWidth > 900 && localStorage.getItem('skitter-dock') === '1') // the chat sits beside the canvas
  const [dockW, setDockW] = useState(() => +(localStorage.getItem('skitter-dock-w') ?? 400))
  const [mapOn, setMapOn] = useState(false)
  const [linksOn, setLinksOn] = useState(false) // the panel that says what links here
  const [seeking, setSeeking] = useState(false) // the address bar is open
  const [hunt, setHunt] = useState<Hunt | null>(null)
  const [lost, setLost] = useState(false) // nothing in view
  const [here, setHere] = useState<{ area?: string; section?: string; name?: string }>({})
  const spot = `${where.project}/${where.canvas}`
  const [saved, setSaved] = useState<Saved[]>(() => JSON.parse(localStorage.getItem(`skitter-saved:${spot}`) ?? '[]'))
  const [chat, setChat] = useState<string | null>(null)
  const [at, setAt] = useState<At | null>(null) // the slide being shown
  const step = at?.n ?? null
  const [stops, setStops] = useState(false) // the list of slides
  const [plan, setPlan] = useState<string | null>(null) // choosing what to present. Holds the stop to start from
  const stir = useRef(() => {})
  const [veil, setVeil] = useState<Veil>(null) // a dark screen, or the end of the talk
  const [lent, setLent] = useState(false) // a page on the slide has the keys
  const [typed, setTyped] = useState('') // the number of a slide, before Enter
  const [screen, setScreen] = useState({ w: innerWidth, h: innerHeight })
  const [grounds, setGrounds] = useState<Record<string, string>>({}) // the color behind each frame's own page
  const [busy, setBusy] = useState('')
  const [, redraw] = useState(0)
  const [draft, setDraft] = useState<Draft | null>(null) // the mark being written
  const [aim, setAim] = useState<(Rect & { id: string; el?: string; quote?: string }) | null>(null) // what a mark would land on
  const [ticked, setTicked] = useState<Item[]>([]) // marks the agent just finished
  const touched = useRef(0)
  const doc = state?.doc
  const planning = plan !== null
  const live = useRef({ state, sel, inside, follow, step, at, tool, planning })
  live.current = { state, sel, inside, follow, step, at, tool, planning }

  const save = useCallback((list: Op[], quiet?: (why: string) => void) => sendOps(where, list, quiet).then((r) => {
    // A rename takes its links along. Something new with a name in use leaves them where they were.
    if (r?.links) say(list.some((o) => o.op === 'set') ? `Renamed. ${r.links === 1 ? '1 link follows' : `${r.links} links follow`} the new name.` : `Something else has this name too. ${r.links === 1 ? '1 link still leads' : `${r.links} links still lead`} to the first one.`)
    return r
  }), [where, say])
  const run = useCallback((...list: Op[]) => save(list), [save])
  const rects = (ids?: string[]) => bounds((live.current.state?.doc.items ?? []).filter((i) => i.type !== 'mark' && (!ids || ids.includes(i.id))))
  const fit = useCallback((ids?: string[]) => {
    const r = rects(ids)
    if (r) cam.fly(r, 56, 1.25)
  }, [cam])
  const room = innerWidth - (chatOn && innerWidth > 760 ? dockW : 0) // the canvas is narrower beside an open chat
  const small = room <= 760
  const glow = hunt?.ids ?? []
  cam.inset = step !== null || SHOT ? { l: 0, t: 0, r: 0, b: 0 } : planning ? { l: 0, t: 136, r: 0, b: small ? 268 : 232 } : { l: small ? 0 : (mapOn ? 290 : 0) + 58, t: small ? 116 : 68, r: linksOn && !small ? 330 : 0, b: small ? 124 : chatOn ? 60 : 84 }

  useEffect(() => {
    const leave = () => settled.current()
    addEventListener('pagehide', leave)
    return () => removeEventListener('pagehide', leave)
  }, [])
  // Coming in while the agent works here, or right after asking from home, joins that conversation.
  const joined = useRef(false)
  useEffect(() => {
    if (!state || joined.current) return
    joined.current = true
    const id = sessionStorage.getItem('skitter-chat')
    sessionStorage.removeItem('skitter-chat')
    const c = state.chats.find((x) => x.id === id) ?? state.chats.find((x) => x.busy)
    if (c) setChat(c.id)
  }, [state])
  // Opening the map slides the canvas over, so nothing you were looking at ends up behind it.
  const slid = useRef(false)
  useEffect(() => {
    if (slid.current === mapOn || small) return
    slid.current = mapOn
    cam.to({ x: cam.x + ((mapOn ? -1 : 1) * 152) / cam.k, y: cam.y, k: cam.k })
  }, [mapOn])

  // ---------- values along the arrows ----------

  const wires = useRef<ReturnType<typeof useLive>>(null!)
  wires.current = useLive(where, doc, (id, text) => {
    seen.current.set(id, { ...seen.current.get(id), wire: text })
    report(id)
  })
  const { lives, holes, moving: flowing } = wires.current

  // ---------- live updates ----------

  useEffect(() => {
    let quiet: ReturnType<typeof setTimeout> | undefined
    const calm = () => (clearTimeout(quiet), (quiet = undefined), setSilent(false))
    const hear = (m: MessageEvent) => {
      const p: Push = JSON.parse(m.data)
      if ('lives' in p) return wires.current.adopt(p.lives, p.from)
      if ('draft' in p) {
        const { chat, items } = p.draft
        const old = drafted.current[chat]
        const known = new Set(old?.items.map((i) => i.id))
        // The one before stays until the real frame behind it has loaded.
        const kept = old?.items.filter((i) => i.type === 'html' && find(i.id) && !items.some((o) => o.id === i.id)) ?? []
        drafted.current = { ...drafted.current, [chat]: { ...p.draft, items: [...kept, ...items], html: { ...old?.html, ...p.draft.html } } }
        setDrafts(drafted.current)
        // Look at it from the first moment, unless the person is busy elsewhere.
        const r = bounds(items)
        const v = cam.view()
        const seen = r && r.x >= v.x && r.y >= v.y && r.x + r.w <= v.x + v.w && r.y + r.h <= v.y + v.h
        const l = live.current
        if (r && l.follow && !l.inside && l.step === null && !l.planning && (!seen || items.some((i) => i.type === 'html' && !known.has(i.id))) && Date.now() - touched.current > 2500) requestAnimationFrame(() => cam.fly(r, 56, 1.25))
        return
      }
      if ('chat' in p) {
        // Done: step back and show all of it, unless the person has gone to look at something.
        const was = live.current.state?.chats.find((c) => c.id === p.chat.id)?.busy
        if (was && !p.chat.busy && made.current.size) {
          const ids = [...made.current]
          made.current.clear()
          const l = live.current
          if (l.follow && !l.inside && l.step === null && !l.planning && Date.now() - touched.current > 2500) setTimeout(() => fit(ids), 800)
        }
      }
      if ('chat' in p) return setState((s) => s && { ...s, chats: s.chats.some((c) => c.id === p.chat.id) ? s.chats.map((c) => (c.id === p.chat.id ? p.chat : c)) : [p.chat, ...s.chats] })
      const { state: old, follow, inside, step } = live.current
      const d = p.state.doc
      const all = new Set([...d.items, ...d.arrows].map((i) => i.id))
      setGone(false)
      live.current.state = p.state
      setState(p.state)
      setMove({})
      setMoveArrow({})
      setSel((s) => (s.every((id) => all.has(id)) ? s : s.filter((id) => all.has(id))))
      if (p.by !== 'agent') return
      for (const id of p.touched) made.current.add(id)
      const had = new Set([...(old?.doc.items ?? []), ...(old?.doc.arrows ?? [])].map((i) => i.id))
      const finished = (old?.doc.items ?? []).filter((i) => i.type === 'mark' && !all.has(i.id))
      if (finished.length) setTicked(finished), setTimeout(() => setTicked([]), 1500)
      const shown = new Set(Object.values(drafted.current).flatMap((d) => d.items.filter((i) => i.type !== 'html').map((i) => i.id)))
      setBorn(p.touched.filter((id) => !had.has(id) && !shown.has(id)))
      // The real thing takes over. A frame needs a moment to load behind its sketch.
      const done = new Set(p.touched)
      const drop = (frames: boolean) => {
        drafted.current = Object.fromEntries(Object.entries(drafted.current).map(([k, d]) => [k, { ...d, arrows: [], items: d.items.filter((i) => !done.has(i.id) || (!frames && i.type === 'html')) }]))
        setDrafts(drafted.current)
      }
      drop(false)
      setTimeout(() => drop(true), 700)
      setFlash(p.touched.filter((id) => had.has(id)))
      const seen = p.touched.filter((id) => d.items.some((i) => i.id === id && i.type !== 'mark'))
      // Go to new things. Small edits only move the view when they are out of sight.
      const r = bounds(d.items.filter((i) => seen.includes(i.id)))
      const v = cam.view()
      const visible = r && r.x >= v.x && r.y >= v.y && r.x + r.w <= v.x + v.w && r.y + r.h <= v.y + v.h
      const fresh = seen.some((id) => !had.has(id))
      if (follow && !inside && step === null && !live.current.planning && r && (fresh || !visible) && Date.now() - touched.current > 2500) requestAnimationFrame(() => fit(fresh ? seen : undefined))
    }
    const stop = listen(`/api/events?${new URLSearchParams(where)}`, (es) => {
      es.onmessage = hear
      es.onopen = calm
      // Closed means Skitter answered that there is no such canvas. Otherwise nobody answered, and the browser keeps trying.
      es.onerror = () => {
        setGone(es.readyState === EventSource.CLOSED)
        if (es.readyState === EventSource.CLOSED) calm()
        else quiet ??= setTimeout(() => setSilent(true), 4000)
      }
    }, () => (calm(), setDrafts((drafted.current = {})))) // what was being drawn is old news by the time we are back
    return () => (calm(), stop())
  }, [where, fit])

  useEffect(() => {
    if (!flash.length && !born.length) return
    const t = setTimeout(() => (setFlash([]), setBorn([])), 2600)
    return () => clearTimeout(t)
  }, [flash, born])
  useEffect(() => void (document.title = `${pretty(where.canvas)} · Skitter`), [where])

  // ---------- messages from frames ----------

  const seen = useRef(new Map<string, { error?: string; fit?: string; wire?: string; sent?: string }>())
  const report = (id: string) => {
    const s = seen.current.get(id)!
    const text = [s.error, s.fit, s.wire].filter(Boolean).join('; ')
    if (text === (s.sent ?? '')) return
    s.sent = text
    post('problem', { ...where, id, text }, true)
  }
  // Whose frame may change its own words: the one being typed in, and for a moment after, while the last of them arrive.
  const writing = useRef({ id: '', until: 0 })
  if (inside?.mode === 'edit' && doc?.items.some((i) => i.id === inside.id && i.type === 'html')) writing.current = { id: inside.id, until: Infinity }
  else if (writing.current.until === Infinity) writing.current.until = Date.now() + 1000
  useEffect(() => {
    const on = (e: MessageEvent) => {
      // X posts say how tall they are.
      if (e.origin === 'https://platform.twitter.com') {
        const call = e.data?.['twttr.embed']
        const f = [...document.querySelectorAll<HTMLIFrameElement>('[data-embed]')].find((x) => x.contentWindow === e.source)
        if (call?.method === 'twttr.private.resize' && f) measure(where, { id: f.dataset.embed!, h: call.params?.[0]?.height })
        return
      }
      if (!e.data?.sk) return
      const f = [...document.querySelectorAll<HTMLIFrameElement>('[data-frame]')].find((x) => x.contentWindow === e.source)
      const id = f?.dataset.frame
      const item = live.current.state?.doc.items.find((i) => i.id === id)
      if (!f || !id || !item) return
      const d = e.data
      // These two also count from a frame whose next version is loading already. That one waits until the words are in.
      if (d.sk === 'typing') return setTypingIn(d.on === true && live.current.inside?.id === id && live.current.inside.mode === 'edit' ? id : '')
      if (!f.dataset.current && d.sk !== 'text') return
      // A frame's script can send any of these by itself, so each counts only when the person is really there.
      // It can call click() and take the focus, but it cannot make a real click or key press.
      const mode = live.current.inside?.id === id ? live.current.inside.mode : null
      const shown = !!f.closest('.showing') // on the slide being presented
      const real = navigator.userActivation?.isActive ?? true
      const clicked = (mode === 'use' || shown) && document.activeElement === f && real
      if (d.sk === 'size') {
        if (item.auto && Math.abs(d.h - item.h) > 3) measure(where, { id, h: d.h })
        const s = seen.current.get(id) ?? {}
        s.fit = d.wide > 6 ? `content is ${d.wide}px wider than the frame` : d.over > 6 && (!item.auto || Math.abs(d.h - item.h) <= 3) ? `content is ${d.over}px taller than the ${item.w}x${item.h} frame, so the bottom is cut off` : undefined
        seen.current.set(id, s)
        report(id)
        if (/^(rgba?|oklch|oklab|color|lab|lch)\([\w\d., /%-]+\)$/.test(d.bg)) setGrounds((g) => (g[id] === d.bg ? g : { ...g, [id]: d.bg }))
      } else if (d.sk === 'error') {
        seen.current.set(id, { ...seen.current.get(id), error: `script error: ${d.message}` })
        report(id)
      } else if (d.sk === 'live' || d.sk === 'hello' || d.sk === 'spots') {
        // Editing text reloads the frame; switch the fresh copy back to edit mode.
        if (d.sk === 'hello' && mode === 'edit') tell(id, true)
        wires.current.hear(id, d)
      }
      else if (d.sk === 'text') {
        if (writing.current.id === id && Date.now() < writing.current.until && [d.find, d.replace].every((s) => typeof s === 'string' && s.length <= 20_000)) run({ op: 'replace', id, find: d.find, replace: d.replace, nth: d.nth })
      } else if (d.sk === 'at') asked.current.get(d.n)?.(d)
      else if (d.sk === 'pick') mode === 'edit' && setPick(d.el ? { id, el: String(d.el).slice(0, 80), text: String(d.text ?? '').slice(0, 80) } : null)
      else if (d.sk === 'link' && typeof d.to === 'string') clicked && void links.current(d.to.slice(0, 200), undefined, true)
      else if (d.sk === 'open' && /^https?:/.test(d.url)) clicked && say(`Open ${new URL(d.url).hostname}?`, { name: 'Open', run: () => openWeb(d.url) })
      else if (d.sk === 'escape') live.current.step !== null ? shown && talk.current.escape() : (mode || document.activeElement === f) && leave()
      // A swipe turns the slide, and the browser does not count one as a click or a key.
      else if (d.sk === 'key') shown && (real || (navigator.maxTouchPoints > 0 && /^Arrow(Left|Right)$/.test(d.key))) && talk.current.stepKey(String(d.key))
      else if (d.sk === 'stir') stir.current()
    }
    addEventListener('message', on)
    return () => removeEventListener('message', on)
  })
  // A new version of a frame starts with a clean record.
  const versions = useRef<Record<string, string>>({})
  useEffect(() => {
    for (const [id, v] of Object.entries(state?.v ?? {})) {
      if (versions.current[id] && versions.current[id] !== v && seen.current.has(id)) {
        if (seen.current.get(id)!.sent) post('problem', { ...where, id, text: '' }, true)
        seen.current.delete(id)
      }
      versions.current[id] = v
    }
  }, [state?.v, where])

  // Ask a frame which element is at a point.
  const asked = useRef(new Map<number, (d: { el?: string; text?: string; x: number; y: number; w: number; h: number }) => void>())
  const askN = useRef(0)
  const aiming = useRef(0)
  /** What is under a point: an element in a frame, an item, an arrow, or nothing. */
  const aimAt = async (p: P, line?: string): Promise<(Rect & { id: string; el?: string; quote?: string }) | null> => {
    const i = itemAt(p)
    if (!i || i.type === 'section') return line ? { id: line, x: p.x, y: p.y, w: 0, h: 0 } : i ? { id: i.id, x: i.x, y: i.y, w: i.w, h: i.h } : null
    const whole = { id: i.id, x: i.x, y: i.y, w: i.w, h: i.h }
    const f = i.type === 'html' ? document.querySelector<HTMLIFrameElement>(`[data-frame="${i.id}"][data-current]`) : null
    if (!f) return whole
    const n = ++askN.current
    const d = await new Promise<{ el?: string; text?: string; x: number; y: number; w: number; h: number } | null>((yes) => {
      asked.current.set(n, yes)
      f.contentWindow?.postMessage({ sk: 'at', n, x: p.x - i.x, y: p.y - i.y }, '*')
      setTimeout(() => yes(null), 200)
    })
    asked.current.delete(n)
    if (typeof d?.el !== 'string' || ![d.x, d.y, d.w, d.h].every(Number.isFinite)) return whole
    // Never outline past the frame's own edge.
    const [x, y] = [Math.max(0, d.x), Math.max(0, d.y)]
    return { id: i.id, el: d.el.slice(0, 80), quote: String(d.text ?? '').slice(0, 80) || undefined, x: i.x + x, y: i.y + y, w: Math.max(4, Math.min(i.w, d.x + d.w) - x), h: Math.max(4, Math.min(i.h, d.y + d.h) - y) }
  }

  const tell = useCallback((id: string, on: boolean) => {
    for (const f of document.querySelectorAll<HTMLIFrameElement>(`[data-frame="${id}"]`)) f.contentWindow?.postMessage({ sk: 'edit', on }, '*')
  }, [])
  const leave = useCallback(() => {
    const i = live.current.inside
    // Taking the focus away saves whatever was being typed.
    stage.current?.focus({ preventScroll: true })
    if (i?.mode === 'edit') tell(i.id, false)
    setInside(null)
    setPick(null)
  }, [tell])
  // The last few pages stay loaded, so going back to one keeps your place. Players stay once started.
  const [awake, setAwake] = useState<string[]>([])
  const wake = useCallback((id: string) => setAwake((list) => {
    const next = [...list.filter((x) => x !== id), id]
    const pages = next.filter((x) => { const i = live.current.state?.doc.items.find((o) => o.id === x); return i && !plays(i) })
    return next.filter((x) => !pages.slice(0, -3).includes(x))
  }), [])
  const enter = useCallback((item: Item, mode: 'use' | 'edit') => {
    if (mode === 'use') wake(item.id)
    setSel([item.id])
    setInside({ id: item.id, mode })
    setTypingIn('')
    if (item.type === 'html' && mode === 'edit') tell(item.id, true)
  }, [tell])
  /** A page that was clicked has the keys. Take them back. Our own frames pass them on by themselves. */
  const release = (of?: (i: Item) => boolean) => {
    const el = document.activeElement as HTMLElement | null
    const i = /^(IFRAME|WEBVIEW)$/.test(el?.tagName ?? '') && find(el!.closest<HTMLElement>('[data-id]')?.dataset.id ?? '')
    if (i && i.type !== 'html' && (!of || of(i))) el!.blur(), window.focus(), setLent(false)
    else setLent(!!i && i.type !== 'html')
  }
  useEffect(() => {
    // Escape pressed inside an outside page, passed on by the desktop app.
    const on = () => (live.current.step !== null ? release() : live.current.inside?.mode === 'use' && leave())
    addEventListener('skitter:leave', on)
    return () => removeEventListener('skitter:leave', on)
  }, [leave])
  const openItem = (i: Item) => i.type !== 'ink' && enter(i, EDITS.has(i.type) && i.type !== 'html' ? 'edit' : 'use')
  // Something in use lets go as soon as the selection moves elsewhere.
  useEffect(() => {
    if (inside?.mode === 'use' && (sel.length !== 1 || sel[0] !== inside.id)) setInside(null)
  }, [sel, inside])

  // ---------- camera ----------

  const map = useRef(() => {})
  const signs = useRef(() => {})
  // Where you have been, so there is always a way back.
  const trail = useRef<{ list: Stop[]; at: number }>({ list: [], at: -1 })
  const edges = useRef(() => {})
  const cull = useMemo(() => new Cull(cam), [cam])
  const resting = useRef(0)
  const settled = useRef(() => {})
  const barAt = useRef<Rect | null>(null)
  const barSize = useRef<number[] | null>(null)
  const placeBar = useCallback((measure = true) => {
    const [el, r] = [bar.current, barAt.current]
    if (!el || !r || !stage.current) return
    if (measure || !barSize.current) barSize.current = [el.offsetWidth, el.offsetHeight, stage.current.clientWidth, stage.current.clientHeight]
    const [w, h, W, H] = barSize.current
    const a = cam.toScreen(r.x + r.w / 2, r.y)
    const end = cam.toScreen(0, r.y + r.h).y
    const [right, bottom] = [W - cam.inset.r - 8, H - cam.inset.b]
    let y = a.y - h - 32
    const above = y >= 68
    if (!above) y = end + 26
    y = Math.max(68, Math.min(y, bottom - h - 8))
    // Open away from the selection, so its new look stays in sight.
    el.dataset.open = above ? (y > 330 ? 'up' : 'down') : bottom - y > 380 ? 'down' : 'up'
    el.style.transform = `translate(${Math.round(Math.max(8, Math.min(a.x - w / 2, right - w)))}px, ${Math.round(y)}px)`
  }, [cam])
  const ready = !!state
  useLayoutEffect(() => {
    if (!ready) return
    cam.stage = stage.current
    cam.world = world.current
    cam.measure()
    cam.onChange = () => {
      if (zoomText.current) zoomText.current.textContent = `${Math.round(cam.k * 100)}%`
      placeBar(false)
      map.current()
      signs.current()
      edges.current()
      cull.check()
      clearTimeout(resting.current)
      resting.current = window.setTimeout(() => settled.current(), 450)
    }
    cam.apply()
    const r = rects(SHOT && SHOT !== 'all' ? SHOT.split(',') : undefined)
    const last = SHOT ? null : localStorage.getItem(`skitter-view:${spot}`)
    const goal = sessionStorage.getItem(goKey)
    const moment = sessionStorage.getItem('skitter-at')
    sessionStorage.removeItem(goKey)
    sessionStorage.removeItem('skitter-at')
    if (goal && moment) wake(goal), goSpot(goal, moment)
    if (goal && !SHOT && find(goal)) {
      const area = parts.find((a) => a.id === goal)
      cam.k = 0.4
      cam.fly(area ? spotOf(area) : find(goal)!, area ? 48 : 160, 1, true)
      if (!area) setSel([goal])
    }
    else if (last && r) cam.to(JSON.parse(last), true)
    else if (r) cam.fly(r, SHOT ? 24 : 56, SHOT ? 2 : 1, true)
    else (cam.x = 0), (cam.y = 0), (cam.k = 1), cam.apply()
    const el = stage.current!
    const ro = new ResizeObserver(() => (cam.measure(), cam.apply(), redraw((x) => x + 1)))
    ro.observe(el)
    const turn = wheelTo(cam)
    const wheel = (e: WheelEvent) => {
      const t = e.target as Element
      if (t.closest('.popover, .plan, .map, .mark-card, .menu, dialog')) return
      // A document in use keeps the wheel only while it has something to scroll. Pinching always zooms the canvas.
      const own = t.closest('.inside .pdf, .inside .plain')
      if (own && own.scrollHeight > own.clientHeight && !e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      // A slide stays put. Pinch to look closer; the next key brings it back.
      if (live.current.step !== null && !e.ctrlKey && !e.metaKey) return
      touched.current = Date.now()
      turn(e)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => (ro.disconnect(), el.removeEventListener('wheel', wheel), cam.stop())
  }, [cam, ready, placeBar])

  // ---------- finding things ----------


  const all = useMemo(() => (doc?.items ?? []).filter((i) => i.type !== 'mark'), [doc?.items])
  useLayoutEffect(() => {
    if (SHOT || !doc) return
    cull.set(all, doc.arrows, inside ? [...sel, inside.id] : sel)
  }, [cull, all, doc?.arrows, sel, inside, ready])
  useEffect(() => cull.stop, [cull])
  const marks = useMemo(() => (doc?.items ?? []).filter((i) => i.type === 'mark'), [doc?.items])
  const find = (id: string) => live.current.state?.doc.items.find((i) => i.id === id)
  const hit = (i: Rect, p: P, pad = 0) => p.x >= i.x - pad && p.x <= i.x + i.w + pad && p.y >= i.y - pad && p.y <= i.y + i.h + pad
  const itemAt = (p: P, pad = 0) => all.findLast((i) => i.type !== 'section' && i.type !== 'ink' && hit(i, p, pad / cam.k)) ?? all.findLast((i) => i.type === 'section' && hit(i, p))
  const withGroup = (ids: string[]) => {
    const groups = new Set(all.filter((i) => ids.includes(i.id) && i.group).map((i) => i.group))
    return groups.size ? [...new Set([...ids, ...all.filter((i) => i.group && groups.has(i.group)).map((i) => i.id)])] : ids
  }
  /** A name an agent can read, not taken yet. */
  const nameFor = (want: string, taken: Set<string>) => {
    let id = want
    for (let n = 2; taken.has(id) || id === 'design'; n++) id = `${want}-${n}`
    taken.add(id)
    return id
  }
  const taken = () => new Set([...(live.current.state?.doc.items ?? []), ...(live.current.state?.doc.arrows ?? [])].map((i) => i.id))
  const brush = (k: string): Look => brushes[k] ?? {}

  // ---------- making things ----------

  const shapeItem = (r: Rect, look: Look = brush('shape'), k = kind): Item => ({ ...only(look, 'shape'), type: 'shape', shape: k, title: '', text: '', id: nameFor(NAMES[k] ?? k, taken()), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) })
  // ---------- places ----------

  const parts = useMemo(() => areas(all), [all])
  const visit = (r: Rect) => cam.fly(r, r.w > 900 ? 40 : 120, 1.1)
  const jump = (n: number) => {
    const t = trail.current
    // Past the ends of this canvas, back and forward carry on to the canvas you came from.
    if (!t.list[t.at + n]) return void ((n > 0 || cameFrom()) && history.go(n))
    t.at += n
    cam.to(t.list[t.at])
    redraw((x) => x + 1)
  }
  settled.current = () => {
    if (planning) return redraw((x) => x + 1)
    if (step !== null || SHOT) return
    const p = placeAt(parts, cam.view())
    setLost(!!all.length && !all.some((i) => { const w = cam.view(); return i.x < w.x + w.w && i.x + i.w > w.x && i.y < w.y + w.h && i.y + i.h > w.y }))
    const now = { area: p.area?.id ?? undefined, section: p.section?.id, name: p.section?.title || p.area?.name }
    setHere((h) => (h.area === now.area && h.section === now.section && h.name === now.name ? h : now))
    const v: Stop = { x: cam.x, y: cam.y, k: cam.k, name: now.name ?? (all.length ? 'Whole canvas' : undefined) }
    if (all.length) localStorage.setItem(`skitter-view:${spot}`, JSON.stringify(v))
    const t = trail.current
    const was = t.list[t.at]
    const wide = innerWidth / Math.max(v.k, was?.k ?? v.k)
    if (was && Math.hypot(v.x - was.x, v.y - was.y) < wide * 0.45 && Math.abs(Math.log(v.k / was.k)) < 0.5) return
    t.list = [...t.list.slice(0, t.at + 1), v].slice(-50)
    t.at = t.list.length - 1
    redraw((x) => x + 1)
  }
  const keep = (list: Saved[]) => (setSaved(list), localStorage.setItem(`skitter-saved:${spot}`, JSON.stringify(list)))
  const saveView = () => {
    const p = placeAt(parts, cam.view())
    keep([...saved, { x: cam.x, y: cam.y, k: cam.k, name: p.section?.title || p.area?.name || `View ${saved.length + 1}` }])
    say('View saved. Find it in the bar at the top.')
  }
  /** The next or last part of the canvas, in reading order. */
  const turn = (d: number) => {
    const list = parts.filter((a) => a.name)
    if (!list.length) return
    const n = list.findIndex((a) => a.id === here.area)
    visit(spotOf(list[n < 0 ? (d > 0 ? 0 : list.length - 1) : (n + d + list.length) % list.length]))
  }
  /** Everything tied to this: arrows, [[links]] it makes and [[links]] made to it. */
  const tiesOf = (id: string, arrows = false) => {
    const out: { key: string; name: string; label?: string; run: () => void }[] = []
    const put = (key: string, name: string, run: () => void, label?: string) => out.some((t) => t.key === key) || out.push({ key, name, run, label })
    const go = (i: Item) => () => (setSel([i.id]), visit(i))
    for (const a of doc?.arrows ?? []) {
      const other = a.from === id ? a.to : a.to === id ? a.from : null
      const i = typeof other === 'string' ? find(other) : undefined
      if (i) put(i.id, `${a.from === id ? '→' : '←'} ${linkName(i).slice(0, 34)}`, go(i), a.label)
    }
    if (arrows) return out
    const me = find(id)
    for (const target of me ? linksIn(me) : []) {
      const to = leadsTo[target]
      const here = to?.id && to.project === where.project && to.canvas === where.canvas
      put(here ? to.id! : target, `→ ${(to?.id ? to.name : target).slice(0, 34)}`, () => void follow_(target, id), to === null ? 'not made yet' : here || !to ? 'link' : pretty(to.canvas))
    }
    for (const r of back[id] ?? []) {
      const here = r.project === where.project && r.canvas === where.canvas
      put(here ? r.id! : `${r.project}/${r.canvas}/${r.id}`, `← ${r.name.slice(0, 34)}`, () => openRef(r), here ? 'link' : pretty(r.canvas))
    }
    return out
  }
  /** Things on this canvas that link to this one or are linked from it, with no arrow between. */
  const kinOf = (id: string) => {
    const me = find(id)
    const mine = (r?: Ref | null) => (r?.id && r.id !== id && r.project === where.project && r.canvas === where.canvas ? [r.id] : [])
    const near = new Set([...(back[id] ?? []).flatMap(mine), ...(me ? Object.entries(leadsTo).flatMap(([t, r]) => (linksIn(me).includes(t) ? mine(r) : [])) : [])])
    for (const a of doc?.arrows ?? []) if (a.from === id || a.to === id) near.delete(String(a.from === id ? a.to : a.from))
    return [...near].filter(find).slice(0, 40)
  }
  const linkMenu = (id: string, at: P) => {
    const list = tiesOf(id)
    if (list.length === 1) return list[0].run()
    if (list.length) setMenu({ at, actions: list.map((t) => ({ name: t.name, keys: t.label?.slice(0, 18), run: t.run })) })
  }
  /** Bold names in a reply lead to the thing they name. */
  const goName = (name: string) => {
    const n = name.trim().toLowerCase().replace(/[.:]$/, '')
    const bare = (s: string) => s.toLowerCase().replace(/^\d+[.)]\s*/, '')
    const a = parts.find((x) => x.name.toLowerCase() === n)
    const starts = (s: string) => n.length > 3 && s.toLowerCase().startsWith(n) && !/[\p{L}\p{N}]/u.test(s[n.length] ?? '')
    const i = a ?? all.find((x) => x.type === 'section' && (x.title.toLowerCase() === n || bare(x.title) === n)) ?? all.find((x) => (x.title || x.text?.split('\n')[0] || '').toLowerCase() === n) ?? parts.find((x) => starts(x.name)) ?? all.find((x) => x.type === 'section' && (starts(x.title) || starts(bare(x.title))))
    return i && (() => visit(i))
  }
  const within = (q: string): Promise<string[]> => fetch(`/api/search?${new URLSearchParams({ q, project: where.project, canvas: where.canvas })}`).then((x) => x.json()).then((r) => r.found.map((f: { id: string }) => f.id), () => [])
  const elsewhere = async (q: string): Promise<Action[]> => {
    const r: { found: { project: string; canvas: string; id: string; text: string; area?: string }[] } = await fetch(`/api/search?q=${encodeURIComponent(q)}`).then((x) => x.json(), () => ({ found: [] }))
    return r.found.filter((f) => f.project !== where.project || f.canvas !== where.canvas).slice(0, 30).map((f) => ({ name: f.text, group: `${pretty(f.canvas)}${f.area ? `, ${f.area}` : ''}`, run: () => openRef({ ...f, name: f.text }) }))
  }

  // ---------- [[links]] ----------

  /** Go to what a link names, here or on another canvas, and to the page or moment it asks for. */
  const openRef = (r: Ref) => {
    if (r.project === where.project && r.canvas === where.canvas) {
      const part = parts.find((a) => a.id === r.id)
      const i = r.id ? (part ? spotOf(part) : find(r.id)) : undefined
      if (!i) return fit()
      if (find(r.id!)) setSel([r.id!])
      visit(i)
      if (r.at) wake(r.id!), goSpot(r.id!, r.at)
      return
    }
    if (r.id) sessionStorage.setItem(goKey, r.id)
    if (r.at) sessionStorage.setItem('skitter-at', r.at)
    location.hash = `${r.project}/${r.canvas}`
  }
  /** `from` is the thing the link is written in, so what does not exist yet is made beside it. With `ask`, only after a yes. */
  const follow_ = async (target: string, from?: string, ask?: boolean) => {
    leave()
    const resolve = (to: string) => fetch(`/api/resolve?${new URLSearchParams({ project: where.project, canvas: where.canvas, to })}`).then((x) => x.json(), () => null).then((r): Ref | null => r?.to ?? null)
    const to = await resolve(target)
    if (to) return openRef(to)
    if (ask) return say(`Nothing is called “${target.slice(0, 40)}” yet.`, { name: 'Make it', run: () => void follow_(target, from) })
    // canvas#Name is made on that canvas. Anything else here.
    const cut = target.lastIndexOf('#')
    const there = cut > 0 ? await resolve(target.slice(0, cut)) : null
    const [on, name] = there && !there.id ? [{ project: there.project, canvas: there.canvas }, target.slice(cut + 1).trim()] : [where, target]
    const away = on !== where && (on.project !== where.project || on.canvas !== where.canvas)
    const r = await sendOps(on, [{ op: 'add', item: { ...only(brush('note'), 'note'), type: 'note', id: 'note', text: name, auto: true, w: 260, h: 110 }, near: away ? undefined : from }])
    if (!r) return
    if (away) return openRef({ ...on, id: r.ids[0], name })
    say(`Made “${name}”`, { name: 'Undo', run: () => void post('undo', { ...where, rev: r.rev }) })
    setSel(r.ids.slice(0, 1))
    // Wait for it to arrive, then bring it into view if it is outside.
    setTimeout(() => { const i = find(r.ids[0]); const v = cam.view(); if (i && (i.x < v.x || i.y < v.y || i.x + i.w > v.x + v.w || i.y + i.h > v.y + v.h)) visit(i) }, 80)
  }
  const links = useRef(follow_)
  links.current = follow_
  const openWeb = (url: string) => void window.open(url, '_blank', 'noopener,noreferrer')
  useEffect(() => {
    // Links in something in use get their own clicks. The canvas handles the rest.
    const on = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.<HTMLElement>('[data-wl], [data-href]')
      if (!a || a.closest('[contenteditable]')) return
      a.dataset.wl ? void links.current(a.dataset.wl, a.closest<HTMLElement>('[data-id]')?.dataset.id) : openWeb(a.dataset.href!)
    }
    document.addEventListener('click', on)
    return () => document.removeEventListener('click', on)
  }, [])
  // Who links here, from any canvas.
  const [back, setBack] = useState<Record<string, Ref[]>>({})
  const [leadsTo, setLeadsTo] = useState<Record<string, Ref | null>>({}) // where each link here goes
  useEffect(() => {
    if (state && !SHOT) fetch(`/api/links?${new URLSearchParams(where)}`).then((x) => x.json()).then((r) => (setBack(r.back ?? {}), setLeadsTo(r.out ?? {}), setLeads(r.out ?? {})), () => {})
  }, [state?.rev, where])

  // ---------- marks: say what should change, right where it is ----------

  const markOn = (a: Awaited<ReturnType<typeof aimAt>>) => ({ on: a?.id, el: a?.el, quote: a?.quote })
  const markAt = (w0: P, line?: string): Drag => {
    let r: Rect | null = null
    return {
      move: (p) => setBox({ ...(r = { x: Math.min(w0.x, p.x), y: Math.min(w0.y, p.y), w: Math.abs(p.x - w0.x), h: Math.abs(p.y - w0.y) }), tool: 'mark' }),
      up: async (_, m) => {
        setBox(null)
        setAim(null)
        const area = r && r.w > 8 && r.h > 8 ? r : null
        const mid = area ? { x: area.x + area.w / 2, y: area.y + area.h / 2 } : w0
        const under = await aimAt(mid, area ? undefined : line)
        const host = under && find(under.id)
        // An area is about one thing only when it lies inside that thing.
        const on = area && !(host && host.type !== 'section' && holds(host, area)) ? null : under
        // A pin on words or a shape sits at its corner, so it never hides what it is about.
        const corner = !area && on && (on.el || (host && /^(shape|note|text)$/.test(host.type)))
        const spot = { x: corner ? on.x + on.w : w0.x, y: corner ? on.y : w0.y }
        while (marks.some((m) => !isArea(m) && Math.abs(m.x - spot.x) * cam.k < 24 && Math.abs(m.y - spot.y) * cam.k < 24)) spot.x += 34 / cam.k
        setDraft({ ...(area ?? { ...spot, w: 4, h: 4 }), ...markOn(on), text: '' })
        if (!m.shiftKey) setTool('select')
      },
    }
  }
  const moveMark = (m: Item, w0: P): Drag => ({
    move: (p) => setMove({ [m.id]: { x: Math.round(m.x + p.x - w0.x), y: Math.round(m.y + p.y - w0.y) } }),
    up: async (p, _, moved) => {
      if (!moved) return
      const to = { x: Math.round(m.x + p.x - w0.x), y: Math.round(m.y + p.y - w0.y) }
      const a = await aimAt(isArea(m) ? { x: to.x + m.w / 2, y: to.y + m.h / 2 } : to)
      await run({ op: 'set', id: m.id, props: { ...to, on: a?.id ?? none, el: a?.el ?? none, quote: a?.quote ?? none } })
      setMove({})
    },
  })
  const nextMark = () => `mark-${Math.max(0, ...marks.map((m) => +markNo(m.id))) + 1}`
  const saveMark = async (text: string) => {
    const d = draft!
    setDraft(null)
    if (d.id) return (await run({ op: 'set', id: d.id, props: { text } })) ? d.id : null
    const id = nextMark()
    const { text: _, ...at } = d
    return (await run({ op: 'add', item: { ...at, type: 'mark', id, title: '', text, x: Math.round(d.x), y: Math.round(d.y), w: Math.round(d.w), h: Math.round(d.h) } })) ? id : null
  }
  const sendMark = async (text: string) => {
    const id = await saveMark(text)
    const free = !state?.chats.some((c) => c.id === chat && c.busy)
    const r = id && (await post<{ chat: string }>('chat', { ...where, chat: free ? (chat ?? undefined) : undefined, text: '', marks: [id], ...brainNow() }))
    if (r) setChat(r.chat)
  }

  const add = async (item: Item, ...more: Op[]) => {
    const r = await run({ op: 'add', item }, ...more)
    if (!r) return
    setSel([item.id])
    if (EDITS.has(item.type)) setInside({ id: item.id, mode: 'edit' })
  }
  /** A connected box, one step further in a direction. */
  const next = (from: Item, side: Side) => {
    const like = from.type === 'shape' ? from : undefined
    const k = !like || like.shape === 'diamond' ? 'round' : like.shape!
    const [w, h] = like && like.shape !== 'diamond' ? [like.w, like.h] : [180, 90]
    const [gap, flat] = [100, side === 'left' || side === 'right']
    const c = sidePoint(from, side, gap + (flat ? w : h) / 2)
    const r = { x: c.x - w / 2, y: c.y - h / 2, w, h }
    // Fan out to either side when the place is taken.
    for (let n = 1; all.some((i) => i.type !== 'section' && i.type !== 'ink' && i.x < r.x + w + 16 && i.x + i.w + 16 > r.x && i.y < r.y + h + 16 && i.y + i.h + 16 > r.y) && n < 40; n++) {
      const d = Math.ceil(n / 2) * (n % 2 ? 1 : -1) * ((flat ? h : w) + 40)
      if (flat) r.y = c.y - h / 2 + d
      else r.x = c.x - w / 2 + d
    }
    const item = shapeItem(r, like ?? brush('shape'), k)
    const v = cam.view()
    if (r.x < v.x || r.y < v.y || r.x + w > v.x + v.w || r.y + h > v.y + v.h) cam.fly({ x: Math.min(r.x, from.x), y: Math.min(r.y, from.y), w: Math.max(r.x + w, from.x + from.w) - Math.min(r.x, from.x), h: Math.max(r.y + h, from.y + from.h) - Math.min(r.y, from.y) }, 120, cam.k)
    return add(item, { op: 'arrow', arrow: { ...only(brush('arrow'), 'arrow'), from: from.id, to: item.id } })
  }
  const middle = (size = { w: 600, h: 400 }) => {
    const v = cam.view()
    return { x: Math.round(v.x + v.w / 2 - size.w / 2), y: Math.round(v.y + v.h / 2 - size.h / 2) }
  }
  const addLink = async (url: string, p = middle({ w: 420, h: 330 })) => {
    setPop(null)
    setBusy('Adding the link…')
    const r = await post<{ ids: string[] }>('link', { ...where, url, at: p })
    setBusy('')
    if (!r) return
    setSel(r.ids)
    const i = await new Promise<Item | undefined>((f) => setTimeout(() => f(find(r.ids[0])), 60))
    const v = cam.view()
    if (i && (i.x < v.x || i.y < v.y || i.x + i.w > v.x + v.w || i.y + i.h > v.y + v.h)) fit(r.ids)
  }
  const addFiles = async (files: File[], p = middle()) => {
    setPop(null)
    const ids: string[] = []
    for (const f of files) {
      setBusy(`Adding ${f.name}…`)
      let size: { w: number; h: number } | undefined
      if (f.type.startsWith('image/')) {
        const img = await createImageBitmap(f).catch(() => null)
        if (img) size = { w: Math.min(900, img.width), h: Math.round((Math.min(900, img.width) * img.height) / img.width) }
      }
      ids.push(...(await upload(where, f, p, size)))
      p = { x: p.x + (size?.w ?? 760) + 60, y: p.y }
    }
    setBusy('')
    if (!ids.length) return
    setSel(ids)
    setTimeout(() => fit(ids), 80)
  }
  const addFrame = async (w: number, h: number, title: string) => {
    setPop(null)
    const html = `<style>\n  main { height: 100vh; display: grid; place-content: center; padding: 6%; }\n  h1 { font-size: ${Math.round(Math.min(w, h) / 9)}px; }\n</style>\n<main>\n  <h1>${title}</h1>\n</main>`
    const r = await run({ op: 'add', item: { type: 'html', title, w, h, ...middle({ w, h }) }, html, free: true })
    if (r) setSel(r.ids), setTimeout(() => fit(r.ids), 60)
  }

  // ---------- copy and paste ----------

  const gather = (ids: string[]): Clip => {
    const items = all.filter((i) => ids.includes(i.id))
    const has = (e: End) => typeof e !== 'string' || ids.includes(e)
    return { where, items, arrows: doc!.arrows.filter((a) => has(a.from) && has(a.to) && (ids.includes(a.id) || (typeof a.from === 'string' && typeof a.to === 'string'))), html: {}, text: items.map((i) => i.text || i.src || i.title).filter(Boolean).join('\n') }
  }
  const sources = async (c: Clip) => {
    await Promise.all(c.items.filter((i) => i.type === 'html' && c.html[i.id] === undefined).map(async (i) => (c.html[i.id] = (await post<{ html: string }>('source', { ...c.where, id: i.id }, true))?.html ?? '')))
    return c
  }
  const insert = async (c: Clip, shift: P) => {
    await sources(c)
    const used = taken()
    const ids = new Map<string, string>()
    const groups = new Map<string, string>()
    const list: Op[] = []
    for (const i of c.items) {
      const place = { x: i.x + shift.x, y: i.y + shift.y }
      if (i.src && !/^https?:/.test(i.src) && c.where.project !== where.project) {
        // The file lives in another project, so it has to come along.
        const blob = await fetch(`/files/${c.where.project}/${encodeURIComponent(i.src)}`).then((r) => r.blob())
        const [id] = await upload(where, new File([blob], i.src), place, { w: i.w, h: i.h })
        if (id) ids.set(i.id, id), used.add(id)
        continue
      }
      const id = nameFor(i.id.replace(/-\d+$/, ''), used)
      ids.set(i.id, id)
      if (i.group && !groups.has(i.group)) groups.set(i.group, `g${Date.now().toString(36)}${groups.size}`)
      list.push({ op: 'add', item: { ...i, ...place, id, group: i.group && groups.get(i.group) }, html: c.html[i.id] })
    }
    const end = (e: End): End => (typeof e === 'string' ? ids.get(e)! : { x: e.x + shift.x, y: e.y + shift.y })
    const lines: string[] = []
    for (const { id: _, ...a } of c.arrows) lines.push(nameFor('arrow', used)), list.push({ op: 'arrow', arrow: { ...a, id: lines.at(-1), from: end(a.from), to: end(a.to) } })
    if (list.length && !(await run(...list))) return
    setSel([...ids.values(), ...(ids.size ? [] : lines)])
  }
  const duplicate = (ids = sel) => {
    const c = gather(ids)
    const b = bounds(c.items)
    return insert(c, b && c.items.some((i) => !DRAWN.has(i.type)) ? { x: b.w + 60, y: 0 } : { x: 32, y: 32 })
  }
  const pasteClip = (at?: P) => {
    if (!clip) return
    const b = bounds(clip.items)
    if (!b) return void insert(clip, { x: 32, y: 32 })
    const v = cam.view()
    const near = clip.where.project === where.project && clip.where.canvas === where.canvas && b.x < v.x + v.w && b.x + b.w > v.x && b.y < v.y + v.h && b.y + b.h > v.y
    const to = at ?? (near ? null : middle(b))
    const shift = to ? { x: Math.round(to.x - b.x), y: Math.round(to.y - b.y) } : { x: 32, y: 32 }
    insert(clip, shift)
    clip = { ...clip, where, items: clip.items.map((i) => ({ ...i, x: i.x + shift.x, y: i.y + shift.y })) }
  }
  const copy = (cut = false) => {
    if (!sel.length) return
    clip = gather(sel)
    const ids = sel
    sources(clip).then(() => { if (cut) run({ op: 'del', ids }) })
  }
  const clipRef = useRef((_: ClipboardEvent) => {})
  clipRef.current = (e) => {
    if ((e.target as Element).closest?.('input, textarea, [contenteditable]') || step !== null || planning || dialog) return
    if (e.type !== 'paste') {
      if (!sel.length || getSelection()?.toString()) return
      copy(e.type === 'cut')
      e.preventDefault()
      e.clipboardData?.setData('text/plain', clip!.text || ' ')
      return e.clipboardData?.setData('application/x-skitter', '1')
    }
    const files = [...(e.clipboardData?.files ?? [])]
    if (files.length) return e.preventDefault(), void addFiles(files)
    const text = e.clipboardData?.getData('text/plain').trim()
    if (clip && (e.clipboardData?.types.includes('application/x-skitter') || (text && text === clip.text.trim()))) return e.preventDefault(), pasteClip()
    if (!text) return
    e.preventDefault()
    if (/^https?:\/\/\S+$/i.test(text) || /^<iframe[^>]+src=/i.test(text)) addLink(text)
    else run({ op: 'add', item: { ...only(brush('note'), 'note'), type: 'note', text, auto: true, w: text.length > 12000 ? 1200 : text.length > 4000 ? 800 : text.length > 300 ? 480 : 260, ...middle({ w: 260, h: 180 }) } })
  }
  useEffect(() => {
    const on = (e: ClipboardEvent) => clipRef.current(e)
    for (const t of ['copy', 'cut', 'paste'] as const) addEventListener(t, on)
    return () => (['copy', 'cut', 'paste'] as const).forEach((t) => removeEventListener(t, on))
  }, [])

  // ---------- changing things ----------

  const remove = async (ids = sel) => {
    if (!ids.length) return
    // Links from things that go too are not worth a word.
    const lost = ids.flatMap((id) => (back[id] ?? []).filter((r) => !(r.project === where.project && r.canvas === where.canvas && ids.includes(r.id!)))).length
    const r = await run({ op: 'del', ids })
    if (r && lost) say(`Deleted. ${lost === 1 ? '1 link leads' : `${lost} links lead`} nowhere now.`, { name: 'Undo', run: () => void post('undo', { ...where, rev: r.rev }) })
  }
  const group = () => run(...sel.filter(find).map((id): Op => ({ op: 'set', id, props: { group: `g${Date.now().toString(36)}` } })))
  const ungroup = () => run(...all.filter((i) => sel.includes(i.id) && i.group).map((i): Op => ({ op: 'set', id: i.id, props: { group: null as unknown as undefined } })))
  const linked = () => doc!.arrows.some((a) => sel.includes(a.from as string) && sel.includes(a.to as string))
  const tidy = () => {
    const list = all.filter((i) => sel.includes(i.id)).toSorted((a, b) => a.y - b.y || a.x - b.x)
    const b = bounds(list)!
    run({ op: 'arrange', ids: list.map((i) => i.id), as: linked() ? (b.w >= b.h ? 'flow-right' : 'flow-down') : 'grid' })
  }
  const align = (f: (i: Item, b: Rect) => Partial<Item>) => {
    const list = all.filter((i) => sel.includes(i.id))
    const b = bounds(list)!
    run(...list.map((i): Op => ({ op: 'set', id: i.id, props: f(i, b) })))
  }
  const setLook = (p: Look) => {
    const kinds = sel.length ? chosenKinds : new Set([toolKind ?? 'shape'])
    for (const k of kinds) if (KNOWS[k]) brushes[k] = { ...brushes[k], ...only(p, k) }
    localStorage.setItem('skitter-brush', JSON.stringify(brushes))
    if (p.shape && !sel.length) setKind(p.shape)
    const list: Op[] = []
    for (const i of all) if (sel.includes(i.id) && KNOWS[i.type] && Object.keys(only(p, i.type)).length) list.push({ op: 'set', id: i.id, props: only(p, i.type) })
    for (const a of doc!.arrows) if (sel.includes(a.id) && Object.keys(only(p, 'arrow')).length) list.push({ op: 'set-arrow', id: a.id, props: only(p, 'arrow') })
    if (list.length) run(...list)
    redraw((n) => n + 1)
  }

  // ---------- pointer ----------

  const space = useRef(false)
  const fingers = useRef(new Map<number, P>())
  const pinched = useRef(false)

  const pan = (): Drag => {
    const way: (P & { t: number })[] = []
    return {
      move: (_, m) => {
        const last = way.at(-1)
        if (last) cam.pan(m.clientX - last.x, m.clientY - last.y)
        way.push({ x: m.clientX, y: m.clientY, t: m.timeStamp })
      },
      // Let go while moving and the canvas glides on at that speed. Stop first and it stays put.
      up: (_, u) => {
        const [first, last] = [way.find((p) => u.timeStamp - p.t < 90), way.at(-1)]
        if (!first || !last || last.t - first.t < 8) return
        const [vx, vy] = [(last.x - first.x) / (last.t - first.t), (last.y - first.y) / (last.t - first.t)]
        const slow = Math.min(1, 5 / Math.max(0.01, Math.hypot(vx, vy)))
        if (Math.hypot(vx, vy) > 0.25) cam.glide({ x: vx * slow * 200, y: vy * slow * 200 }, 200)
      },
    }
  }
  const drawBox = (w0: P): Drag => {
    let r: Rect | null = null
    const square = (p: P, even: boolean) => {
      let [dx, dy] = [p.x - w0.x, p.y - w0.y]
      if (even) (dx = Math.sign(dx || 1) * Math.max(Math.abs(dx), Math.abs(dy))), (dy = Math.sign(dy || 1) * Math.abs(dx))
      return { x: Math.min(w0.x, w0.x + dx), y: Math.min(w0.y, w0.y + dy), w: Math.abs(dx), h: Math.abs(dy) }
    }
    return {
      move: (p, m) => setBox({ ...(r = square(p, m.shiftKey)), tool }),
      up: () => {
        setBox(null)
        setTool('select')
        const tiny = !r || r.w < 12 || r.h < 12
        if (tool === 'section') {
          const b = tiny ? { x: w0.x, y: w0.y, w: 1000, h: 640 } : r!
          return add({ ...only(brush('section'), 'section'), type: 'section', id: nameFor('section', taken()), title: 'Section', x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) })
        }
        if (tool === 'note') return add({ ...only(brush('note'), 'note'), type: 'note', id: nameFor('note', taken()), title: '', text: '', auto: true, x: Math.round(tiny ? w0.x - 110 : r!.x), y: Math.round(tiny ? w0.y - 70 : r!.y), w: Math.round(tiny ? 220 : Math.max(120, r!.w)), h: 140 })
        const size = { ellipse: [180, 110], diamond: [200, 140], cylinder: [160, 120], triangle: [180, 140], cloud: [220, 140], person: [130, 170] }[kind as string] ?? [180, 90]
        add(shapeItem(tiny ? { x: w0.x - size[0] / 2, y: w0.y - size[1] / 2, w: size[0], h: size[1] } : r!))
      },
    }
  }
  const drawInk = (w0: P, e: React.PointerEvent): Drag => {
    const pts = [w0.x, w0.y, e.pressure || 0.5]
    return {
      move: (_, m) => {
        for (const c of m.getCoalescedEvents?.().length ? m.getCoalescedEvents() : [m]) {
          const p = cam.toWorld(c.clientX, c.clientY)
          if (Math.hypot(p.x - pts.at(-3)!, p.y - pts.at(-2)!) * cam.k > 1.5) pts.push(p.x, p.y, c.pointerType === 'mouse' ? 0.5 : c.pressure)
        }
        setStroke([...pts])
      },
      up: async () => {
        if (pts.length >= 9) {
          const b = bounds(Array.from({ length: pts.length / 3 }, (_, i) => ({ x: pts[i * 3], y: pts[i * 3 + 1], w: 0, h: 0 })))!
          await run({ op: 'add', item: { ...only(brush('ink'), 'ink'), type: 'ink', id: nameFor('drawing', taken()), x: Math.round(b.x), y: Math.round(b.y), w: Math.max(4, Math.round(b.w)), h: Math.max(4, Math.round(b.h)), pts: pts.map((v, i) => (i % 3 === 0 ? Math.round((v - b.x) * 10) / 10 : i % 3 === 1 ? Math.round((v - b.y) * 10) / 10 : Math.round(v * 100) / 100)) } })
        }
        setStroke(null)
      },
    }
  }
  const erase = (w0: P): Drag => {
    const got = new Set<string>()
    const rub = (m: { clientX: number; clientY: number }) => {
      for (const el of document.elementsFromPoint(m.clientX, m.clientY)) {
        const id = el.closest<HTMLElement>('[data-id]')?.dataset.id
        if (id && !got.has(id)) withGroup([id]).forEach((x) => got.add(x)), setRubbed([...got])
      }
    }
    const s = cam.toScreen(w0.x, w0.y)
    rub({ clientX: s.x, clientY: s.y })
    return { move: (_, m) => rub(m), up: async () => (got.size && (await run({ op: 'del', ids: [...got] })), setRubbed([])) }
  }
  /** Draw a line, or move one end of it. */
  const drawWire = (start: Wire, end: 'from' | 'to', id?: string): Drag => {
    let w = start
    const fixed = end === 'to' ? 'from' : 'to'
    return {
      move: (p, m) => {
        const over = m.altKey ? undefined : itemAt(p, 14)
        const to: End = over && over.id !== w[fixed] ? over.id : { x: Math.round(p.x), y: Math.round(p.y) }
        let side: Side | undefined
        if (over && typeof to === 'string') side = SIDES.find((s) => Math.hypot(sidePoint(over, s).x - p.x, sidePoint(over, s).y - p.y) * cam.k < 22)
        w = { ...w, [end]: to, [`${end}Side`]: side }
        setWire({ ...w, id })
      },
      up: async (p, _, moved) => {
        const { from, to } = w
        const pin = pinned(w, find)
        if (id) {
          if (moved) await run({ op: 'set-arrow', id, props: { [end]: w[end], [`${end}Side`]: pin[`${end}Side`] ?? (null as unknown as undefined) } })
        } else if (moved && typeof w.to !== 'string' && start.fromSide && typeof from === 'string') {
          // Pulled from a dot into open space: put a box there.
          setWire(null)
          const like = find(from)
          const k = like?.type === 'shape' && like.shape !== 'diamond' ? like.shape! : 'round'
          const item = shapeItem({ x: p.x - 90, y: p.y - 45, w: 180, h: 90 }, like?.type === 'shape' ? like : brush('shape'), k)
          return add(item, { op: 'arrow', arrow: { ...only(brush('arrow'), 'arrow'), from, to: item.id } })
        } else if (moved) {
          const aid = nameFor('arrow', taken())
          const line = tool === 'line'
          if (await run({ op: 'arrow', arrow: { ...only(brush('arrow'), 'arrow'), id: aid, from, to, ...pin, ...(line && { line: 'straight', end: 'none' }) } })) setSel([aid])
          setTool('select')
        }
        setWire(null)
      },
    }
  }
  const resize = (dir: string, w0: P, origin: Item[]): Drag => {
    const o = bounds(origin)!
    let list: Record<string, Partial<Item>> = {}
    return {
      move: (p, m) => {
        const [dx, dy] = [p.x - w0.x, p.y - w0.y]
        const [l, t] = [dir.includes('w'), dir.includes('n')]
        let w = Math.max(12, dir.includes('e') ? o.w + dx : l ? o.w - dx : o.w)
        let h = Math.max(12, dir.includes('s') ? o.h + dy : t ? o.h - dy : o.h)
        if (dir.length === 2 && (origin.length > 1 || RATIO.has(origin[0].type)) !== m.shiftKey) {
          const s = Math.max(w / o.w, h / o.h)
          ;[w, h] = [o.w * s, o.h * s]
        }
        const [sx, sy] = [w / o.w, h / o.h]
        const [x, y] = [l ? o.x + o.w - w : o.x, t ? o.y + o.h - h : o.y]
        list = Object.fromEntries(origin.map((i) => [i.id, {
          x: Math.round(x + (i.x - o.x) * sx), y: Math.round(y + (i.y - o.y) * sy), w: Math.round(i.w * sx), h: Math.round(i.h * sy),
          ...(i.type === 'text' && { size: Math.max(8, Math.round((i.size ?? 52) * sx)) }),
          ...(i.auto && i.type === 'html' && dir !== 'e' && dir !== 'w' && { auto: false }),
        }]))
        setMove(list)
      },
      up: () => commit(list),
    }
  }
  const commit = async (list: Record<string, Partial<Item>>, lines: Record<string, Partial<Arrow>> = {}) => {
    const ops = [...Object.entries(list).map(([id, props]): Op => ({ op: 'set', id, props })), ...Object.entries(lines).map(([id, props]): Op => ({ op: 'set-arrow', id, props }))]
    if (ops.length) await run(...ops)
    setMove({})
    setMoveArrow({})
  }
  const slide = (w0: P, ids: string[]): Drag => {
    const held = all.filter((i) => ids.includes(i.id))
    // A section takes along what is inside it.
    const origin = all.filter((i) => ids.includes(i.id) || held.some((s) => s.type === 'section' && s.id !== i.id && holds(s, i)))
    const mine = new Set(origin.map((i) => i.id))
    const lines = doc!.arrows.filter((a) => (ids.includes(a.id) || (typeof a.from !== 'string' && typeof a.to !== 'string' && held.some((s) => s.type === 'section' && hit(s, a.from as P) && hit(s, a.to as P)))) && (typeof a.from !== 'string' || typeof a.to !== 'string'))
    const b = bounds(origin)
    const rest = all.filter((i) => !mine.has(i.id) && i.type !== 'ink')
    let list: Record<string, Partial<Item>> = {}
    let ends: Record<string, Partial<Arrow>> = {}
    return {
      move: (p, m) => {
        let [dx, dy] = [p.x - w0.x, p.y - w0.y]
        if (m.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0)
        const found: Rect[] = []
        if (b && !m.altKey) {
          const at = { x: b.x + dx, y: b.y + dy, w: b.w, h: b.h }
          const v = cam.view()
          const snap = (a: 'x' | 'y', s: 'w' | 'h') => {
            let best = 7 / cam.k
            let by = 0
            let hitLine: { v: number; o: Item } | null = null
            for (const o of rest) {
              if (o.x > v.x + v.w || o.x + o.w < v.x || o.y > v.y + v.h || o.y + o.h < v.y) continue
              for (const l of [o[a], o[a] + o[s] / 2, o[a] + o[s]]) for (const e of [at[a], at[a] + at[s] / 2, at[a] + at[s]]) if (Math.abs(l - e) < best) (best = Math.abs(l - e)), (by = l - e), (hitLine = { v: l, o })
            }
            return { by, line: hitLine as { v: number; o: Item } | null }
          }
          const [sx, sy] = [snap('x', 'w'), snap('y', 'h')]
          dx += sx.by
          dy += sy.by
          at.x += sx.by
          at.y += sy.by
          if (sx.line) found.push({ x: sx.line.v, y: Math.min(at.y, sx.line.o.y), w: 0, h: Math.max(at.y + at.h, sx.line.o.y + sx.line.o.h) - Math.min(at.y, sx.line.o.y) })
          if (sy.line) found.push({ y: sy.line.v, x: Math.min(at.x, sy.line.o.x), h: 0, w: Math.max(at.x + at.w, sy.line.o.x + sy.line.o.w) - Math.min(at.x, sy.line.o.x) })
        }
        setGuides(found)
        list = Object.fromEntries(origin.map((o) => [o.id, { x: Math.round(o.x + dx), y: Math.round(o.y + dy) }]))
        const shift = (e: End): End => (typeof e === 'string' ? e : { x: Math.round(e.x + dx), y: Math.round(e.y + dy) })
        ends = Object.fromEntries(lines.map((a) => [a.id, { from: shift(a.from), to: shift(a.to) }]))
        setMove(list)
        setMoveArrow(ends)
      },
      up: () => (setGuides([]), commit(list, ends)),
    }
  }
  const marquee = (w0: P, keep: string[]): Drag => ({
    move: (p) => {
      const a = { x: Math.min(w0.x, p.x), y: Math.min(w0.y, p.y), w: Math.abs(p.x - w0.x), h: Math.abs(p.y - w0.y) }
      setBox(a)
      const some = all.filter((i) => (i.type === 'section' ? holds(a, i) : i.x < a.x + a.w && i.x + i.w > a.x && i.y < a.y + a.h && i.y + i.h > a.y)).map((i) => i.id)
      const lines = doc!.arrows.filter((l) => { const r = route(l, find); return r && hit(a, r.a) && hit(a, r.b) }).map((l) => l.id)
      setSel([...new Set([...keep, ...withGroup(some), ...lines])])
    },
    up: () => setBox(null),
  })

  const down = (e: React.PointerEvent) => {
    const target = e.target as Element
    // Something in use takes its own clicks. Its name still drags it.
    const name = target.closest('.tag:not([contenteditable])')
    if (e.button === 2 || target.closest('.ui, [contenteditable]') || (target.closest('.inside') && !(name && inside?.mode === 'use')) || step !== null) return
    cam.stop()
    if (inside) leave()
    setDraft(null)
    const mark = marks.find((m) => m.id === target.closest<HTMLElement>('[data-mark]')?.dataset.mark)
    setPop(null)
    setPart(null)
    touched.current = Date.now()
    const start = { x: e.clientX, y: e.clientY }
    const w0 = cam.toWorld(start.x, start.y)
    fingers.current.set(e.pointerId, start)
    pinched.current = fingers.current.size > 1
    const id = target.closest<HTMLElement>('[data-id]')?.dataset.id
    const handle = target.closest<HTMLElement>('[data-handle]')?.dataset.handle
    const dot = target.closest<HTMLElement>('[data-dot]')?.dataset
    const tip = target.closest<HTMLElement>('[data-tip-of]')?.dataset
    let click = () => {}
    let g: Drag
    if (planning) {
      const stop = target.closest<HTMLElement>('[data-stop]')?.dataset.stop
      g = pan()
      click = () => stop && (deck.some((s) => s.id === stop) ? setPlan(stop) : include(stop, true))
    } else if (tool === 'hand' || space.current || e.button === 1) g = pan()
    else if (mark) {
      g = moveMark(mark, w0)
      click = () => setDraft({ ...mark, text: mark.text ?? '' })
    } else if (tool === 'mark') g = markAt(w0, id && !find(id) ? id : undefined)
    else if (dot) {
      const from = find(dot.of!)!
      const side = dot.dot as Side
      const line = brush('arrow').line
      g = drawWire({ from: from.id, to: w0, fromSide: side, line }, 'to')
      click = () => void next(from, side)
    } else if (tip) {
      const a = doc!.arrows.find((x) => x.id === tip.tipOf)!
      g = drawWire({ ...a }, tip.end as 'from' | 'to', a.id)
    } else if (handle) g = resize(handle, w0, all.filter((i) => sel.includes(i.id)))
    else if (tool === 'pen') g = drawInk(w0, e)
    else if (tool === 'eraser') g = erase(w0)
    else if (tool === 'arrow' || tool === 'line') {
      const from = e.altKey ? undefined : itemAt(w0, 10)
      g = drawWire({ from: from?.id ?? { x: Math.round(w0.x), y: Math.round(w0.y) }, to: w0, line: tool === 'line' ? 'straight' : brush('arrow').line, end: tool === 'line' ? 'none' : brush('arrow').end }, 'to')
    } else if (tool === 'text') g = { up: (p) => (setTool('select'), void addText(p)) }
    else if (tool !== 'select') g = drawBox(w0)
    else if (id) {
      const family = withGroup([id])
      const has = sel.includes(id)
      const now = e.shiftKey ? (has ? sel.filter((s) => !family.includes(s)) : [...sel, ...family]) : has ? sel : family
      setSel(now)
      g = slide(w0, now)
      // One click on a page, video or document puts it to use, once it is big enough on screen to work with.
      const item = find(id)
      const link = !e.shiftKey && document.elementsFromPoint(start.x, start.y).find((x) => x.matches('[data-wl], [data-href]') && x.closest('[data-id]')?.getAttribute('data-id') === id) as HTMLElement | undefined
      const use = !name && !e.shiftKey && family.length === 1 && item && !DRAWN.has(item.type) && item.type !== 'image'
      const alone = has && sel.length === 1
      // Too small to work with: the first click selects it, the next goes closer.
      if (!e.shiftKey && (use || has)) click = () => (use && item.w * cam.k >= USABLE ? enter(item, 'use') : use && alone ? (cam.fly(item, 84, 3), enter(item, 'use')) : setSel(family))
      // A card is picked first, like a page. The next click goes where it leads.
      const cardTo = item?.card && item.type !== 'shape' ? lone(item.text) : undefined
      if (cardTo && alone && !e.shiftKey) click = () => void follow_(cardTo, id)
      if (link) click = () => (link.dataset.wl ? void follow_(link.dataset.wl, id) : openWeb(link.dataset.href!))
    } else {
      g = marquee(w0, e.shiftKey ? sel : [])
      if (!e.shiftKey) setSel([])
    }

    const el = stage.current!
    el.setPointerCapture(e.pointerId)
    let moved = false
    const onMove = (m: PointerEvent) => {
      const was = fingers.current.get(m.pointerId)
      if (!was) return
      const other = [...fingers.current].find(([k]) => k !== m.pointerId)?.[1]
      const now = { x: m.clientX, y: m.clientY }
      if (other) {
        // Two fingers move and zoom, whatever the tool.
        if (m.pointerId !== e.pointerId) return
        pinched.current = true
        cam.pan((now.x - was.x) / 2, (now.y - was.y) / 2)
        cam.zoomAt((now.x + other.x) / 2, (now.y + other.y) / 2, Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y)))
      } else if (m.pointerId === e.pointerId && !pinched.current) {
        if (Math.hypot(now.x - start.x, now.y - start.y) > 3) moved = true
        if (moved) g.move?.(cam.toWorld(now.x, now.y), m)
      }
      fingers.current.set(m.pointerId, now)
    }
    const onUp = (u: PointerEvent) => {
      if (u.pointerId !== e.pointerId) return
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
      fingers.current.delete(e.pointerId)
      touched.current = Date.now()
      if (pinched.current || u.type === 'pointercancel') {
        setBox(null), setStroke(null), setWire(null), setGuides([]), setMove({}), setMoveArrow({}), setRubbed([])
        if (!fingers.current.size) pinched.current = false
        return
      }
      g.up?.(cam.toWorld(u.clientX, u.clientY), u, moved)
      if (!moved) click()
    }
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
  }
  const addText = (p: P) => {
    const look = only(brush('text'), 'text')
    const size = look.size ?? 32
    return add({ ...look, size, type: 'text', id: nameFor('text', taken()), title: '', text: '', x: Math.round(p.x), y: Math.round(p.y - size * 0.6), w: 40, h: Math.round(size * 1.2) })
  }

  const double = (e: React.MouseEvent) => {
    // The pointer was captured by the stage, so look up what is really there.
    const t = document.elementFromPoint(e.clientX, e.clientY) ?? (e.target as Element)
    if (t.closest('.ui, .inside, .pin, [data-dot], [contenteditable]') || step !== null || planning || tool !== 'select') return
    const id = t.closest<HTMLElement>('[data-id]')?.dataset.id
    if (!id) return void addText(cam.toWorld(e.clientX, e.clientY))
    const item = find(id)
    if (item?.card && item.type !== 'shape' && lone(item.text)) return // its second click followed the link
    if (item) openItem(item)
    else setSel([id]), setInside({ id, mode: 'edit' })
  }

  // ---------- presenting ----------

  const whole = useMemo(() => stopsOf(all, doc?.arrows ?? [], screen), [all, doc?.arrows, screen])
  const [show, setShow] = useState<Show>({ what: 'talk' })
  const dropped = (id: string) => find(id)?.skip === true
  const deck = useMemo(() => cast(whole, show, dropped), [whole, show])
  const stopAt = (a: At | null) => (a ? (a.m < 0 ? deck[a.n] : (deck[a.n]?.more[a.m] ?? deck[a.n])) : undefined)
  // Where the talk is heading. Keys can come faster than the page draws.
  const goal = useRef<At | null>(null)
  const land = (s: Shown, now: boolean) => {
    cam.measure()
    cam.inset = { l: 0, t: headed(s) ? 64 : 0, r: 0, b: 0 }
    cam.fly(s.r, Math.min(s.pad, innerWidth * 0.05), s.max, now)
  }
  const go = (n: number, m = -1) => {
    if (!deck.length) return
    n = Math.max(0, Math.min(deck.length - 1, n))
    const next = { id: deck[n].id, n, m }
    // From the overview it flies in, so people see which part of the canvas this is.
    const near = goal.current?.n === n || (!goal.current && planning)
    goal.current = next
    const s = stopAt(next)!
    const show = () => (setInside(null), setSel([]), setVeil(null), setPlan(null), setAt(next))
    // Closer looks travel, so people see where they are. Another stop takes over from this one at once, with no empty canvas in between.
    if (near) return show(), void requestAnimationFrame(() => goal.current === next && land(s, false))
    crossfade(() => {
      if (goal.current !== next) return
      flushSync(show)
      land(s, true)
    })
  }
  const quit = async () => {
    const last = stopAt(live.current.at)
    goal.current = null
    setInside(null)
    setAt(null)
    setStops(false)
    setVeil(null)
    setShow({ what: 'talk' })
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
    // Back to work where you stopped, not at the far overview.
    requestAnimationFrame(() => (cam.measure(), last ? cam.fly(last.r, 72, 1.25) : fit()))
  }
  const stepKey = (key: string) => {
    const a = goal.current
    if (!a) return
    if (/^\d$/.test(key)) return setTyped((t) => (t + key).slice(-3))
    setTyped('')
    if (/^[b.]$/i.test(key)) return setVeil((v) => (v ? null : 'black'))
    if (key.toLowerCase() === 'g') return setStops((on) => !on)
    if (key === 'Enter' && typed) return go(+typed - 1)
    if (key === 'Enter' && stops) return setStops(false)
    const to = walk(deck, a, key)
    // The first key after a dark screen brings the slide back.
    if (veil && (veil === 'black' || to !== 'end')) return setVeil(null)
    if (to === 'end') setVeil('end'), setStops(false)
    else if (to) go(...to)
  }
  /** The canvas itself becomes the plan: what is in the talk, and the way through it. The second press starts. */
  const [fitted, setFitted] = useState(0)
  const before = useRef<{ x: number; y: number; k: number } | null>(null)
  const offer = useRef(choices([], [], () => false))
  const present = () => {
    if (!whole.length) return
    leave()
    setPop(null), setDraft(null), setSeeking(false), setLinksOn(false), setTool('select')
    offer.current = choices(whole, sel, dropped, localStorage.getItem(`skitter-present:${spot}`))
    before.current = { x: cam.x, y: cam.y, k: cam.k }
    setShow(offer.current.now)
    const first = cast(whole, offer.current.now, dropped).find((s) => shows(s, sel))
    setPlan(first && offer.current.now.what !== 'pick' && sel.length === 1 ? first.id : '')
  }
  const cancel = () => (setPlan(null), setShow({ what: 'talk' }), requestAnimationFrame(() => before.current && cam.to(before.current)))
  const from = Math.max(0, deck.findIndex((s) => s.id === plan))
  const begin = async (n = from) => {
    if (!deck.length) return
    if (show.what !== 'pick') localStorage.setItem(`skitter-present:${spot}`, show.what)
    // What was selected may be a part that is looked at up close.
    const m = sel.length === 1 && deck[n].id === plan && !deck[n].ids.includes(sel[0]) ? deck[n].more.findIndex((d) => d.ids.includes(sel[0])) : -1
    await document.documentElement.requestFullscreen?.().catch(() => {})
    setScreen({ w: innerWidth, h: innerHeight })
    requestAnimationFrame(() => goRef.current(n, m))
  }
  const goRef = useRef(go)
  goRef.current = go
  useEffect(() => {
    if (!planning) return
    const all = () => { const r = bounds((deck.length ? deck : whole).map((s) => s.r)); if (r) cam.measure(), cam.fly(r, small ? 20 : 44, 1) }
    const id = requestAnimationFrame(all)
    addEventListener('resize', all)
    return () => (cancelAnimationFrame(id), removeEventListener('resize', all))
  }, [planning, show.what, fitted])
  // A stop that was put in should be seen.
  useEffect(() => {
    if (planning && !deck.every((s) => holds(cam.view(), s.r))) setFitted((n) => n + 1)
  }, [deck.length])
  const none = null as unknown as undefined
  /** In or out of the talk. What was only picked for now stays only for now. */
  const include = (id: string, on: boolean) => {
    const s = whole.find((x) => x.id === id)!
    if (show.what !== 'pick') return void run({ op: 'set', id, props: { skip: !on || (show.what === 'talk' ? false : none) } })
    setShow({ what: 'pick', ids: on ? [...show.ids!, id] : show.ids!.filter((x) => !shows(s, [x])) })
  }
  /** Before another stop, or to the end. */
  const reorder = (id: string, before?: string) => {
    const ids = whole.map((s) => s.id).filter((x) => x !== id)
    const last = deck.findLast((s) => s.id !== id)
    ids.splice(before ? ids.indexOf(before) : last ? ids.indexOf(last.id) + 1 : 0, 0, id)
    if (ids.some((x, n) => x !== whole[n].id)) run(...ids.map((id, n): Op => ({ op: 'set', id, props: { turn: n + 1 } })))
  }
  const planKey = (e: KeyboardEvent) => {
    const el = (e.target as Element).closest?.('button')
    if (e.key === 'Enter' && !el?.matches('.icon, .link')) return e.preventDefault(), void begin()
    if (e.shiftKey && e.code === 'KeyP') return e.preventDefault(), void begin()
    const n = ({ ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: deck.length - 1 } as Record<string, number>)[e.key]
    if (n !== undefined) {
      e.preventDefault()
      if (!deck[n]) return
      if (e.shiftKey && Math.abs(n - from) === 1) return setPlan(deck[from].id), reorder(deck[from].id, deck[n > from ? n + 1 : n]?.id)
      return setPlan(deck[n].id)
    }
    if (/^(Delete|Backspace)$/.test(e.key) && deck[from]) e.preventDefault(), setPlan(deck[from + 1]?.id ?? ''), include(deck[from].id, false)
  }
  const talk = useRef({ stepKey, escape: () => {}, refit: () => {}, full: () => {} })
  talk.current = {
    stepKey,
    escape: () => (stops ? setStops(false) : veil === 'black' ? setVeil(null) : void quit()),
    refit: () => (setScreen({ w: innerWidth, h: innerHeight }), requestAnimationFrame(() => { const s = stopAt(live.current.at); if (s) land(s, true) })),
    // Esc closes the list first. The browser has left full screen by then, but the talk goes on.
    full: () => !document.fullscreenElement && (stops ? setStops(false) : void quit()),
  }
  useEffect(() => {
    if (step === null) return
    const [refit, full] = [() => talk.current.refit(), () => talk.current.full()]
    addEventListener('resize', refit)
    document.addEventListener('fullscreenchange', full)
    // Without the keys a clicker does nothing. Players, posts and documents give them back at once, a page when the pointer leaves it, so you can type in it.
    const taken = () => void setTimeout(() => release((i) => plays(i) || /^(x|linkedin|docx)$/.test(i.type)))
    const left = (e: PointerEvent) => document.activeElement !== document.body && document.activeElement !== e.target && release()
    addEventListener('blur', taken)
    addEventListener('pointermove', left)
    // The screen does not go to sleep in the middle of a talk.
    let lock: { release: () => void } | undefined
    const wake = () => void navigator.wakeLock?.request('screen').then((l) => (lock = l), () => {})
    const back = () => document.hidden || wake()
    wake()
    document.addEventListener('visibilitychange', back)
    return () => (lock?.release(), removeEventListener('blur', taken), removeEventListener('pointermove', left), removeEventListener('resize', refit), document.removeEventListener('fullscreenchange', full), document.removeEventListener('visibilitychange', back))
  }, [step === null])
  // An agent may add, move or remove slides during the talk. Stay on the one being shown.
  const framed = JSON.stringify(stopAt(at)?.r)
  const was = useRef(framed)
  useEffect(() => {
    if (!at) return
    const n = deck.findIndex((s) => s.id === at.id)
    if (!deck.length) void quit()
    else if (n !== at.n || at.m >= deck[n].more.length) go(n < 0 ? at.n : n, n < 0 ? -1 : Math.min(at.m, deck[n].more.length - 1))
    else if (was.current !== framed) go(at.n, at.m)
  }, [deck])
  was.current = framed
  const placed = all.filter((i) => i.turn !== undefined)
  const pictures = useMemo(() => ({ project: where.project, canvas: where.canvas, doc: { items: all, arrows: doc?.arrows ?? [] }, bg: state?.design.match(/--bg:\s*([^;]+);/)?.[1] ?? '' }), [where, all, doc?.arrows, state?.design])

  // ---------- every action, for keys, menus and search ----------

  const one = sel.length === 1 ? find(sel[0]) : undefined
  const ask = () => void setTimeout(() => document.getElementById('ask')?.focus(), 30)
  const choose = (t: Tool, k?: ShapeKind) => {
    if (inside) leave()
    if (k) setKind(k)
    setTool(t)
    setDraft(null)
    setAim(null)
    setPop(null)
    setPart(null)
    if (t !== 'select' && t !== 'hand') setSel([])
  }
  /** Have the agent rebuild one big frame as separate pieces. */
  const split = async (i: Item) => {
    setChatOn(true)
    const r = await post<{ chat: string }>('chat', { ...where, text: 'Split this into separate pieces I can move and connect: cards in groups, one idea each. Keep all of the content. Put them beside the original and leave the original in place.', about: [i.id], ...brainNow() })
    if (r) setChat(r.chat)
  }
  const undo = () => post('undo', where)
  const redo = () => post('redo', where)
  const selection: Action[] = [
    { name: 'Edit text', keys: one?.type === 'html' ? undefined : 'Enter', off: !one || !EDITS.has(one.type), run: () => one && enter(one, 'edit') },
    { name: 'Ask the agent about this', keys: '/', run: ask },
    { name: 'Copy as [[link]]', off: !one, run: () => one && void fetch(`/api/address?${new URLSearchParams({ project: where.project, canvas: where.canvas, id: one.id })}`).then((r) => r.json()).then((r) => r.link && navigator.clipboard.writeText(r.link)).then(() => say('Copied. Paste it in any note or box.'), () => say('Could not copy the link.')) },
    { name: 'What links to this', keys: 'B', off: !one, run: () => setLinksOn(true) },
    { name: 'Mark this', keys: 'C', off: !one, run: () => one && setDraft({ x: one.x + one.w, y: one.y, w: 4, h: 4, on: one.id, text: '' }) },
    { name: 'Cut', keys: keys('Ctrl X'), line: true, run: () => copy(true) },
    { name: 'Copy', keys: keys('Ctrl C'), run: () => copy() },
    { name: 'Duplicate', keys: keys('Ctrl D'), run: () => duplicate() },
    { name: 'Bring to front', keys: ']', line: true, run: () => run({ op: 'order', ids: sel, to: 'front' }) },
    { name: 'Send to back', keys: '[', run: () => run({ op: 'order', ids: sel, to: 'back' }) },
    ...(sel.length > 1 ? [
      { name: 'Group', keys: keys('Ctrl G'), line: true, run: group },
      { name: 'Tidy up', run: tidy },
      { name: 'Align left', run: () => align((_, b) => ({ x: b.x })) },
      { name: 'Align middle', run: () => align((i, b) => ({ y: Math.round(b.y + (b.h - i.h) / 2) })) },
      { name: 'Align center', run: () => align((i, b) => ({ x: Math.round(b.x + (b.w - i.w) / 2) })) },
      { name: 'Align top', run: () => align((_, b) => ({ y: b.y })) },
    ] : []),
    ...(all.some((i) => i.group && sel.includes(i.id)) ? [{ name: 'Ungroup', keys: keys('Ctrl Shift G'), run: ungroup }] : []),
    { name: 'Delete', keys: 'Del', line: true, run: () => remove() },
  ]
  const wheelAction: Action = { name: wheelZooms() ? 'Make the mouse wheel move the canvas' : 'Make the mouse wheel zoom', run: () => (setWheelZooms(!wheelZooms()), say(wheelZooms() ? 'The mouse wheel zooms now. A touchpad still moves the canvas.' : 'The mouse wheel moves the canvas now. Hold Ctrl to zoom.'), redraw((x) => x + 1)) }
  const views: Action[] = [
    { name: 'Show everything', keys: 'Shift 1', run: () => fit() },
    { name: 'Go back to where you were', keys: 'Alt ←', off: trail.current.at < 1 && !cameFrom(), run: () => jump(-1) },
    { name: 'Find or go to a place', keys: keys('Ctrl F'), run: () => setSeeking(true) },
    { name: 'Next part', keys: 'PgDn', off: parts.length < 2, run: () => turn(1) },
    { name: 'Previous part', keys: 'PgUp', off: parts.length < 2, run: () => turn(-1) },
    { name: 'Map at the side', keys: 'M', run: () => setMapOn(!mapOn) },
    { name: 'Links to this canvas', keys: 'B', run: () => setLinksOn(true) },
    { name: 'Link map: how canvases connect', keys: 'Shift B', run: () => setDialog('linkmap') },
    { name: 'Save this view', run: saveView },
    wheelAction,
    { name: 'Zoom to selection', keys: 'Shift 2', off: !sel.length, run: () => fit(sel) },
    { name: 'Actual size', keys: 'Shift 0', run: () => cam.zoom(1 / cam.k) },
    { name: 'Present', keys: 'Shift P', off: !whole.length, run: present },
  ]
  const tools: [Tool, string, string, ReactNode, ShapeKind?][] = [
    ['select', 'Select', 'V', <MousePointer2 />], ['hand', 'Pan', 'H', <Hand />],
    ['shape', 'Rounded box', 'R', <SquareRoundCorner />, 'round'], ['shape', 'Decision', 'D', <Diamond />, 'diamond'], ['shape', 'Ellipse', 'O', <Circle />, 'ellipse'],
    ['arrow', 'Arrow', 'A', <ArrowUpRight />], ['line', 'Line', 'L', <Slash />], ['pen', 'Pen', 'P', <Pencil />],
    ['text', 'Text', 'T', <Type />], ['note', 'Note', 'N', <StickyNote />], ['section', 'Section', 'S', <Frame />], ['eraser', 'Eraser', 'E', <Eraser />],
    ['mark', 'Mark something for the agent', 'C', <MapPin />],
  ]
  const boardMenu = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    const others = info.tree.find((t) => t.project === where.project)?.canvases ?? []
    setMenu({ at: { x: r.left, y: r.bottom + 6 }, actions: [
      ...others.filter((c) => c.name !== where.canvas).slice(0, 12).map((c): Action => ({ name: pretty(c.name), run: () => (location.hash = `${where.project}/${c.name}`) })),
      { name: 'New canvas', line: others.length > 1, run: () => setPop('canvas') },
      { name: 'Rename this canvas', run: () => setPop('rename') },
      { name: follow ? 'Stop following the agent' : 'Follow the agent as it works', line: true, run: () => setFollow(!follow) },
      { name: 'What agents remember', run: () => setPop('notes') },
      { name: 'Link map', keys: 'Shift B', run: () => setDialog('linkmap') },
      wheelAction,
      { name: 'Light or dark', run: flipTheme },
      { name: 'Connect an agent', run: () => setDialog('connect') },
      { name: 'Keyboard shortcuts', keys: '?', run: () => setDialog('help') },
    ] })
  }
  const context = (e: React.MouseEvent) => {
    if ((e.target as Element).closest('.ui, .inside, [contenteditable]') || step !== null || planning) return
    e.preventDefault()
    const p = cam.toWorld(e.clientX, e.clientY)
    const at = { x: e.clientX, y: e.clientY }
    const id = (e.target as Element).closest<HTMLElement>('[data-id]')?.dataset.id
    if (id && !sel.includes(id)) return setSel(withGroup([id])), setTimeout(() => menuRef.current(at), 0)
    if (id) return menuRef.current(at)
    setMenu({ at, actions: [
      { name: 'Paste', keys: keys('Ctrl V'), off: !clip, run: () => pasteClip(p) },
      { name: 'Add text here', run: () => addText(p) },
      { name: 'Add note here', run: () => add({ ...only(brush('note'), 'note'), type: 'note', id: nameFor('note', taken()), title: '', text: '', auto: true, x: Math.round(p.x), y: Math.round(p.y), w: 220, h: 140 }) },
      { name: 'Select all', keys: keys('Ctrl A'), line: true, off: !all.length, run: () => setSel([...all, ...doc!.arrows].map((i) => i.id)) },
      ...views.filter((v) => v.name !== 'Zoom to selection'),
    ] })
  }
  const menuRef = useRef((_: P) => {})
  menuRef.current = (at) => setMenu({ at, actions: selection })

  const jumpRef = useRef((_: number) => {})
  jumpRef.current = jump
  const keyRef = useRef((_: KeyboardEvent) => {})
  keyRef.current = (e) => {
    const typing = (e.target as Element).closest?.('input, textarea, select, [contenteditable]')
    if (dialog || menu) return
    if (e.key === 'Tab' && inside?.mode === 'edit' && find(inside.id)?.type === 'shape') {
      // Keep typing: Tab makes the next box and links it.
      e.preventDefault()
      const from = find(inside.id)!
      leave()
      return void next(from, e.shiftKey ? 'bottom' : 'right')
    }
    if (e.key === 'Escape') {
      if (step !== null) talk.current.escape()
      else if (planning) cancel()
      else if (inside) leave()
      else if (draft) setDraft(null)
      else if (part) setPart(null)
      else if (pop) setPop(null)
      else if (tool !== 'select') setTool('select'), setAim(null)
      else if (hunt) setHunt(null)
      else if (sel.length) setSel([])
      else setMapOn(false)
      return
    }
    const mod = e.ctrlKey || e.metaKey
    const k = e.key.toLowerCase()
    const stop = () => e.preventDefault()
    if (planning) return mod ? void (/^[zy]$/.test(k) && (stop(), k === 'y' || e.shiftKey ? redo() : undo())) : planKey(e)
    if (mod && k === 'k' && step === null) return stop(), setDialog('commands')
    if (mod && k === 'f' && step === null) return stop(), seeking ? document.querySelector<HTMLElement>('.address input')?.focus() : setSeeking(true)
    if (e.key === 'F3' && hunt?.ids.length && step === null) return stop(), stepHunt(hunt, e.shiftKey ? -1 : 1, all, setHunt, visit)
    if (typing || !doc) return
    if (step !== null) {
      if (mod || e.altKey || (/^( |Enter)$/.test(e.key) && (e.target as Element).closest?.('button'))) return
      return stop(), stepKey(e.key)
    }
    // Buttons keep their own keys.
    if ((e.target as Element).closest?.('button') && (e.key === ' ' || e.key === 'Enter' || e.key === 'Tab')) return
    if (e.key === ' ') return stop(), (space.current = true), void stage.current?.classList.add('panning')
    if (mod) {
      const side = ({ arrowup: 'top', arrowright: 'right', arrowdown: 'bottom', arrowleft: 'left' } as const)[k]
      if (side && one && one.type !== 'ink') return stop(), void next(one, side)
      const map: Record<string, () => unknown> = { z: e.shiftKey ? redo : undo, y: redo, d: () => sel.length && duplicate(), a: () => setSel([...all, ...doc.arrows].map((i) => i.id)), g: e.shiftKey ? ungroup : () => sel.length > 1 && group(), '=': () => cam.zoom(1.25), '-': () => cam.zoom(0.8), 0: () => cam.zoom(1 / cam.k) }
      if (map[k]) stop(), map[k]()
      return
    }
    if (e.altKey) return void (/^arrow(left|right)$/.test(k) && (stop(), jump(k === 'arrowleft' ? -1 : 1)))
    if (e.shiftKey && /^(Digit[012]|KeyP)$/.test(e.code)) return stop(), void ({ Digit1: () => fit(), Digit2: () => sel.length && fit(sel), Digit0: () => cam.zoom(1 / cam.k), KeyP: present } as Record<string, () => void>)[e.code]()
    if ((k === 'delete' || k === 'backspace') && sel.length) return stop(), void remove()
    if (k.startsWith('arrow')) {
      stop()
      const d = e.shiftKey ? 50 : 10
      const [dx, dy] = [k === 'arrowleft' ? -d : k === 'arrowright' ? d : 0, k === 'arrowup' ? -d : k === 'arrowdown' ? d : 0]
      if (!sel.length) return cam.pan(-dx * 8, -dy * 8)
      const list = all.filter((i) => sel.includes(i.id))
      return void (list.length && run(...list.map((i): Op => ({ op: 'set', id: i.id, props: { x: i.x + dx, y: i.y + dy } }))))
    }
    if (k === 'enter' && sel.length === 1) return stop(), one ? openItem(one) : setInside({ id: sel[0], mode: 'edit' })
    if (/^page(up|down)$/.test(k)) return stop(), turn(k === 'pagedown' ? 1 : -1)
    if (k === 'f') {
      stop()
      if (one) { const r = cam.toScreen(one.x + one.w, one.y); return linkMenu(one.id, { x: Math.min(innerWidth - 260, r.x + 8), y: Math.max(80, r.y) }) }
      // On an arrow, go to the end you are not at.
      const l = lines[0]
      const ends = l && [l.from, l.to].flatMap((e) => (typeof e === 'string' && find(e) ? [find(e)!] : []))
      if (ends?.length) { const v = cam.view(); const off = (i: Item) => Math.hypot(i.x + i.w / 2 - v.x - v.w / 2, i.y + i.h / 2 - v.y - v.h / 2); visit(ends.toSorted((a, b) => off(b) - off(a))[0]) }
      return
    }
    if (k === 'b') return stop(), e.shiftKey ? setDialog('linkmap') : setLinksOn(!linksOn)
    const t = tools.find((x) => x[2].toLowerCase() === k)
    if (t) return stop(), choose(t[0], t[4])
    if (/^[1-9]$/.test(k) && parts[+k - 1]?.name) return stop(), visit(spotOf(parts[+k - 1]))
    const map: Record<string, () => void> = { 0: () => fit(), m: () => setMapOn(!mapOn), '/': ask, '?': () => setDialog('help'), '+': () => cam.zoom(1.25), '=': () => cam.zoom(1.25), '-': () => cam.zoom(0.8), ']': () => sel.length && run({ op: 'order', ids: sel, to: 'front' }), '[': () => sel.length && run({ op: 'order', ids: sel, to: 'back' }), i: () => setPop('insert') }
    if (map[k]) stop(), map[k]()
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => keyRef.current(e)
    const up = (e?: Event) => {
      if (!e || !(e instanceof KeyboardEvent) || e.key === ' ') (space.current = false), stage.current?.classList.remove('panning')
    }
    // The side buttons of a mouse go back and forward here, not away from the canvas.
    const side = (e: MouseEvent) => { if (e.button === 3 || e.button === 4) e.preventDefault(), e.type === 'mouseup' && jumpRef.current(e.button === 3 ? -1 : 1) }
    addEventListener('mousedown', side)
    addEventListener('mouseup', side)
    addEventListener('keydown', on)
    addEventListener('keyup', up)
    addEventListener('blur', up)
    return () => (removeEventListener('mousedown', side), removeEventListener('mouseup', side), removeEventListener('keydown', on), removeEventListener('keyup', up), removeEventListener('blur', up))
  }, [])

  const done = useCallback((id: string, field: 'text' | 'title' | 'label', text: string | null, was: string) => {
    setInside((i) => (i?.id === id ? null : i))
    const doc = live.current.state?.doc
    const item = doc?.items.find((i) => i.id === id)
    const arrow = doc?.arrows.find((a) => a.id === id)
    // Something new that was left empty goes away again. Their own words, if they typed none, change nothing.
    if (text === null) return void (field === 'text' && !was && item && !item.text && item.type !== 'shape' && save([{ op: 'del', ids: [id] }]))
    if (!text && field === 'title') return
    if (!text && field === 'text' && item && item.type !== 'shape') return void save([{ op: 'del', ids: [id] }])
    const now = field === 'label' ? arrow && (arrow.label ?? '') : item && (item[field] ?? '')
    if (now === text) return
    // A link on its own becomes a card, unless it was one already and was turned back into words.
    const card = field === 'text' && (item?.type === 'text' || item?.type === 'note') && !!lone(text) !== !!lone(item.text) ? { card: (lone(text) ? true : null) as true } : {}
    const op: Op = field === 'label' ? { op: 'set-arrow', id, props: { label: text } } : { op: 'set', id, props: { [field]: text, ...card } }
    // If it cannot be saved, the words stay on screen.
    void save([op], (why) => (text ? keepWords(where, op, text, now === undefined ? 'It was deleted while you typed.' : why) : say(why))).then((r) => {
      if (r && now !== undefined && now !== was) say('This changed while you typed. Yours was kept.', { name: 'Undo', run: () => void post('undo', { ...where, rev: r.rev }) })
    })
  }, [save, where, say])

  // ---------- drawing it all ----------

  const typing = inside?.mode === 'edit' // using something leaves the handles and toolbar in reach
  const chosen = all.filter((i) => sel.includes(i.id)).map((i) => ({ ...i, ...move[i.id] }))
  const lines = (doc?.arrows ?? []).filter((a) => sel.includes(a.id))
  const items = all.map((i) => (move[i.id] ? { ...i, ...move[i.id] } : i))
  const sketches = Object.values(drafts)
  const byId = new Map([...sketches.flatMap((d) => d.items), ...items].map((i) => [i.id, i]))
  const get = (id: string) => byId.get(id)
  const around = bounds(chosen)
  const arrowMid = !around && lines.length === 1 ? route(lines[0], get)?.mid : undefined
  barAt.current = around ?? (arrowMid ? { ...arrowMid, w: 0, h: 0 } : null)
  useLayoutEffect(() => placeBar())

  const broken = info.tree.find((t) => t.project === where.project)?.canvases.find((c) => c.name === where.canvas)?.broken
  if (gone && !state && broken)
    return <main className="nothing"><h1>This canvas needs repair</h1><p>{broken}</p><a className="solid" href="#">All projects</a></main>
  if (gone && !state)
    return <main className="nothing"><h1>No canvas called “{pretty(where.canvas)}”</h1><p>It may have been renamed or moved to the trash.</p><a className="solid" href="#">All projects</a></main>
  if (!state || !doc) return <main className="nothing" />

  const toolKind = ({ shape: 'shape', arrow: 'arrow', line: 'arrow', pen: 'ink', text: 'text', note: 'note', section: 'section' } as Partial<Record<Tool, string>>)[tool]
  const chosenKinds = new Set([...chosen.map((i) => i.type as string), ...lines.map(() => 'arrow')].filter((k) => KNOWS[k]))
  const kinds = sel.length ? chosenKinds : new Set(toolKind ? [toolKind] : [])
  const shown = stopAt(at)
  const showing = shown ? new Set(shown.ids) : null
  const onStage = (p: P) => !!shown && p.x > shown.r.x - shown.pad && p.x < shown.r.x + shown.r.w + shown.pad && p.y > shown.r.y - shown.pad && p.y < shown.r.y + shown.r.h + shown.pad
  // The edges of the screen take the slide's own color.
  const ground = shown && !shown.pad ? (grounds[shown.id] ?? (/^(video|youtube)$/.test(find(shown.id)?.type ?? '') ? '#000' : undefined)) : undefined
  // The next and the last one load before they are asked for.
  const soon = new Set(step === null ? [] : [deck[step - 1], deck[step], deck[step + 1]].flatMap((s) => (s ? [...s.ids, ...s.more.flatMap((x) => x.ids)] : [])))
  const working = state.chats.some((c) => c.busy)
  const moving = !!Object.keys(move).length || !!Object.keys(moveArrow).length
  // Every stop has its own number and name in the plan, so only the topics are written on the canvas.
  const topics = parts.filter((a) => !a.slide).map((a) => ({ ...a, sections: [] }))
  const quiet = step !== null || planning || !!SHOT
  const cased = planning ? new Set(deck.flatMap((s) => [...s.ids, ...s.more.flatMap((m) => m.ids)])) : null
  /** Marks ride along while what they are pinned to is dragged. */
  const ride = (m: Item): Partial<Item> => {
    if (move[m.id]) return move[m.id]
    const [was, now] = [m.on && move[m.on] ? find(m.on) : undefined, m.on ? get(m.on) : undefined]
    return was && now ? { x: now.x + (m.x - was.x) * (now.w / was.w), y: now.y + (m.y - was.y) * (now.h / was.h) } : {}
  }
  const dotted = wire ? (typeof wire.to === 'string' ? wire.to : null) : moving || box || stroke ? null : tool === 'arrow' || tool === 'line' ? hover : tool === 'select' && !typing ? (one?.id ?? hover) : null
  const tiny = (i?: Item) => !i || Math.max(i.w, i.h) * cam.k < 44
  const dots = dotted && !quiet && !tiny(get(dotted)) ? get(dotted) : undefined
  const over = hover && tool === 'select' && !quiet && !moving && !box && !wire && !stroke && inside?.id !== hover ? get(hover) : undefined
  const hint = !over || over.group || !(HINTED.has(over.type) || isPage(over) || (over.type === 'file' && over.text)) ? '' : over.w * cam.k >= USABLE ? (plays(over) ? 'Click to play' : 'Click to use') : sel.length === 1 && sel[0] === over.id && !tiny(over) ? 'Click again to zoom in' : ''
  const drawn = !!one && DRAWN.has(one.type)

  const drawArrow = (a: Arrow): [ReactNode, ReactNode] => {
    if (wire?.id === a.id || (showing && ![a.from, a.to].every((e) => (typeof e === 'string' ? showing.has(e) : onStage(e))))) return [null, null]
    const live = moveArrow[a.id] ? { ...a, ...moveArrow[a.id] } : a
    const r = route(live, get)
    if (!r) return [null, null]
    const carries = carried(live, lives)
    const all = { a: live, r, editing: inside?.id === a.id, fade: rubbed.includes(a.id), born: born.indexOf(a.id), carries }
    return [
      <ArrowView key={a.id} {...all} on={sel.includes(a.id) && !quiet} flash={flash.includes(a.id)} flowing={flowing.includes(a.from as string)} />,
      <ArrowLabel key={a.id} {...all} onLabel={(label, was) => done(a.id, 'label', label, was)} />,
    ]
  }
  const tied = (a: Arrow) => typeof a.from === 'string' && typeof a.to === 'string'
  const [under, above] = [doc.arrows.filter(tied).map(drawArrow), doc.arrows.filter((a) => !tied(a)).map(drawArrow)]
  const wired = wire && route({ ...wire, ...(wire.id && { ...doc.arrows.find((a) => a.id === wire.id), ...wire }) }, get)
  const view = (i: Item) => (
    <ItemView key={i.id} item={i} where={where} v={state.v[i.id] ?? ''} held={typingIn === i.id && inside?.id === i.id} onDone={done} n={Math.max(0, born.indexOf(i.id))}
      got={i.type !== 'html' && i.text?.includes('{') ? JSON.stringify(arriving(doc, lives, i.id)) : undefined} holes={tool === 'select' && !moving && !wire && !box ? holes[i.id] : undefined} wired={soon.has(i.id) || !!lives[i.id] || (i.type === 'html' && !!Object.keys(arriving(doc, lives, i.id)).length)}
      cls={`${sel.includes(i.id) && !quiet ? 'on' : ''} ${flash.includes(i.id) ? 'flash' : ''} ${born.includes(i.id) && !SHOT ? 'born' : ''} ${showing?.has(i.id) ? 'showing' : ''} ${cased && !cased.has(i.id) ? 'spare' : ''} ${wire?.to === i.id || wire?.from === i.id ? 'target' : ''} ${rubbed.includes(i.id) ? 'rubbed' : ''} ${glow.length ? (glow.includes(i.id) ? 'glow' : 'dim') : ''}`}
      inside={(inside?.id === i.id || !!showing?.has(i.id)) && !DRAWN.has(i.type)} editing={inside?.id === i.id && inside.mode === 'edit'} awake={awake.includes(i.id) ? 2 : step !== null && (sleeps(i) || (showing?.has(i.id) && opens(i))) ? 1 : 0} />
  )

  return (
    <main style={{ '--dock': `${dockW}px` } as React.CSSProperties} className={`board tool-${tool} ${chatOn && !quiet ? 'docked' : ''} ${mapOn && !quiet ? 'mapped' : ''} ${step !== null ? 'presenting' : ''} ${planning ? 'planning' : ''} ${shown && !shown.pad ? 'filled' : ''} ${shown && !shown.named ? 'signed' : ''}`}>
      <div
        className="stage" ref={stage} tabIndex={-1} style={{ backgroundColor: ground }} onPointerDown={down}
        onClick={(e) => step !== null && !(e.target as Element).closest('.ui, .item.inside, .curtain, a, button') && stepKey('ArrowRight')} onDoubleClick={double} onContextMenu={context}
        onPointerMove={(e) => {
          if (e.buttons) return
          const t = e.target as Element
          if (tool === 'mark') {
            const n = ++aiming.current
            const line = t.closest<HTMLElement>('.arrow')?.dataset.id
            if (t.closest('.ui, .pin')) return setAim(null)
            return void aimAt(cam.toWorld(e.clientX, e.clientY), line).then((a) => n === aiming.current && live.current.tool === 'mark' && setAim((b) => (JSON.stringify(a) === JSON.stringify(b) ? b : a)))
          }
          const id = t.closest<HTMLElement>('[data-dot]')?.dataset.of ?? t.closest<HTMLElement>('.item')?.dataset.id ?? null
          const h = id && find(id)?.type !== 'ink' ? id : null
          if (h !== hover) setHover(h)
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const p = cam.toWorld(e.clientX, e.clientY)
          const at = { x: Math.round(p.x), y: Math.round(p.y) }
          const files = [...e.dataTransfer.files]
          const url = e.dataTransfer.getData('text/uri-list').split('\n')[0]
          if (files.length) addFiles(files, at)
          else if (url) addLink(url, at)
        }}
      >
        {(!quiet || planning) && <Signs list={planning ? topics : parts} cam={cam} refresh={signs} onGo={planning ? (r) => setPlan(deck.find((s) => holds(r, s.r))?.id ?? plan) : visit} />}
        {!quiet && !small && <Edges parts={parts} cam={cam} refresh={edges} onGo={visit} />}
        <div className="world" ref={world}>
          {items.filter((i) => i.type === 'section').map(view)}
          <svg className="lines">{under.map((x) => x[0])}</svg>
          <div className="labels">{under.map((x) => x[1])}</div>
          {items.filter((i) => i.type !== 'section').map(view)}
          {!SHOT && step === null && sketches.map((d) => (
            <div key={d.chat} className="sketches">
              {d.items.filter((i) => i.type === 'section').map(view)}
              <svg className="lines">{d.arrows.map((a) => { const r = route(a, get); return r && <ArrowView key={a.id} a={a} r={r} /> })}</svg>
              <div className="labels">{d.arrows.map((a) => { const r = route(a, get); return r && <ArrowLabel key={a.id} a={a} r={r} /> })}</div>
              {d.items.filter((i) => i.type !== 'section').map((i) => (i.type === 'html' ? <Sketch key={i.id} item={i} html={d.html[i.id] ?? ''} code={!!d.code?.includes(i.id)} project={where.project} /> : !items.some((o) => o.id === i.id) && view(i)))}
            </div>
          ))}
          <svg className="lines">
            {above.map((x) => x[0])}
            {wired && <ArrowView a={{ ...only(brush('arrow'), 'arrow'), ...(wire!.id && doc.arrows.find((a) => a.id === wire!.id)), ...wire!, id: 'draft' }} r={wired} />}
            {stroke && <path className="live-ink" style={{ '--c': `var(--c-${brush('ink').color ?? 'ink'})` } as React.CSSProperties} d={livePath(stroke, brush('ink').weight)} />}
          </svg>
          <div className="labels">{above.map((x) => x[1])}</div>
          {/* What the selected thing is linked with on this canvas. An arrow says it already where there is one. */}
          {one && !moving && !quiet && step === null && <svg className="lines kin">{kinOf(one.id).map((id) => { const r = route({ from: one.id, to: id, line: 'curve' }, get); return r && <path key={id} d={r.d} /> })}</svg>}

          <div className="over">
            {step === null && !planning && <Marks marks={marks.map((m) => ({ ...m, ...ride(m) }))} open={draft?.id} doing={working && !SHOT} done={ticked} onOpen={(m) => setDraft({ ...m, text: m.text ?? '' })} />}
            {planning && <Route deck={deck} spare={whole.filter((s) => !deck.includes(s))} first={from} k={cam.k} />}
            {!quiet && (<>
              {aim && tool === 'mark' && !box && <div className="aim" style={{ left: aim.x, top: aim.y, width: aim.w, height: aim.h }}>{aim.el && <span>{aim.quote || aim.el}</span>}</div>}
              {draft && <MarkCard key={draft.id ?? `${draft.x},${draft.y}`} draft={draft} cam={cam} n={markNo(draft.id ?? nextMark())} chat={info.chat} onSave={saveMark} onSend={sendMark} onRemove={() => (setDraft(null), run({ op: 'del', ids: [draft.id!] }))} onClose={() => setDraft(null)} />}
              {guides.map((g, n) => <i key={n} className="guide" style={{ left: g.x, top: g.y, width: g.w || undefined, height: g.h || undefined }} data-v={g.w === 0 || undefined} />)}
              {box && <div className={`marquee ${box.tool ?? ''} ${box.tool === 'shape' ? kind : ''}`} style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
              {around && !typing && tool === 'select' && !wire && (
                <div className={`frame ${chosen.length > 1 ? 'many' : ''}`} style={{ left: around.x, top: around.y, width: around.w, height: around.h }}>
                  {!moving && HANDLES.filter((h) => h.length === 2 || (chosen.length === 1 && !RATIO.has(chosen[0].type))).map((h) => <i key={h} data-handle={h} className={h.length === 2 ? 'corner' : 'side'} />)}
                </div>
              )}
              {hint && <span className="hint" style={{ left: over!.x + over!.w / 2, top: over!.y + over!.h }}>{hint}</span>}
              {dots && SIDES.map((s) => { const p = sidePoint(dots, s); return <i key={s} className={`dot at-${s} ${sel.includes(dots.id) ? 'strong' : ''} ${wire?.toSide === s ? 'on' : ''}`} data-dot={s} data-of={dots.id} style={{ left: p.x, top: p.y }} title={wire ? undefined : 'Click for a linked box, or drag to connect'} /> })}
              {lines.length === 1 && !wire && !typing && tool === 'select' && !moving && (() => {
                const r = route(lines[0], get)
                return r && (['from', 'to'] as const).map((e) => { const p = e === 'from' ? r.a : r.b; return <i key={e} className="tip-handle" data-tip-of={lines[0].id} data-end={e} style={{ left: p.x, top: p.y }} /> })
              })()}
            </>)}
          </div>
        </div>

        {!all.length && !sketches.some((d) => d.items.length) && !SHOT && step === null && !box && !wire && !stroke && tool === 'select' && <Welcome />}

        {!quiet && (
          <>
            {!sel.length && toolKind && !box && !wire && !stroke && !pop && (
              <div className="ui bar for-tool" data-open="down" role="toolbar" aria-label="Style">
                <StyleBar kinds={kinds} open={part} setOpen={setPart} set={setLook} look={{ ...(tool === 'text' ? { size: 32 } : {}), ...brush(toolKind), ...(tool === 'shape' ? { shape: kind } : {}), ...(tool === 'line' ? { line: 'straight', end: 'none' } : {}) }} />
              </div>
            )}
            {!!sel.length && !moving && !wire && !box && (
              <div className="ui bar" ref={bar} role="toolbar" aria-label="Selection">
                {typing && one && !drawn ? (
                  <><span>Click any text to change it</span><button onClick={leave}>Done</button></>
                ) : (
                  <>
                    {!!kinds.size && <><StyleBar kinds={kinds} look={lookOf(chosen.filter((i) => KNOWS[i.type]), lines)} set={setLook} open={part} setOpen={setPart} /><hr /></>}
                    {one?.type === 'html' && <><button onClick={() => enter(one, 'edit')}><Pencil />Edit text</button><button className="icon" title="Code" aria-label="Code" onClick={() => setPop({ code: one.id })}><Code /></button>{info.chat && <button title="Turn this into separate pieces" onClick={() => split(one)}><Ungroup />Split up</button>}</>}
                    {one && inside?.mode === 'use' && APP && isPage(one) && <><button className="icon" title="Back" aria-label="Back" onClick={() => webview(one.id)?.goBack()}><ArrowLeft /></button><button className="icon" title="Reload" aria-label="Reload" onClick={() => webview(one.id)?.reload()}><RotateCw /></button></>}
                    {one && isPage(one) && <button className="icon" title="Open in your browser" aria-label="Open in your browser" onClick={() => openWeb(webview(one.id)?.getURL() || one.src!)}><ExternalLink /></button>}
                    {(one?.type === 'text' || one?.type === 'note') && lone(one.text) && <><button onClick={() => void follow_(lone(one.text)!, one.id)}><ArrowRight />Open</button><button onClick={() => run({ op: 'set', id: one.id, props: { card: (one.card ? null : true) as true } })}><Eye />{one.card ? 'Words' : 'Card'}</button></>}
                    {one?.type === 'web' && one.meta && <button onClick={() => { const page = !isPage(one); if (page) wake(one.id); else leave(); run({ op: 'set', id: one.id, props: { meta: { ...one.meta, live: false, page }, ...(page ? { w: 1200, h: 760 } : { w: 420, h: 330 }) } }) }}><Eye />{isPage(one) ? 'Card' : opens({ ...one, meta: { ...one.meta, page: true } }) ? 'Live page' : 'Whole page'}</button>}
                    {one?.type === 'web' && <button onClick={async () => { setBusy('Reading the page…'); const r = await post<{ ids: string[] }>('reader', { ...where, id: one.id }); setBusy(''); if (r) setSel(r.ids) }}><BookOpen />Reader</button>}
                    {!one && lines.length === 1 && sel.length === 1 && <button onClick={() => setInside({ id: sel[0], mode: 'edit' })}><Type />Label</button>}
                    {chosen.length > 1 && <><button onClick={tidy}><LayoutGrid />Tidy up</button><button className="icon" title="Group" aria-label="Group" onClick={group}><Group /></button></>}
                    {one && !!tiesOf(one.id).length && <button data-tip="Links" data-key="B" aria-label="Links" aria-pressed={linksOn} onClick={() => setLinksOn(!linksOn)}><Waypoints />{tiesOf(one.id).length}</button>}
                    {!!chosen.length && <button onClick={ask}><MessageSquare />Ask</button>}
                    {!!chosen.length && <button className="icon" title="Duplicate" aria-label="Duplicate" onClick={() => duplicate()}><Copy /></button>}
                    <button className="icon" title="Delete" aria-label="Delete" onClick={() => remove()}><Trash2 /></button>
                    <button className="icon" title="More" aria-label="More" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ at: { x: r.left, y: r.bottom + 6 }, actions: selection }) }}><Ellipsis /></button>
                  </>
                )}
              </div>
            )}

            <div className="ui top left">
              <a className="icon" href="#" title="All projects" aria-label="All projects"><House /></a>
              <button onClick={boardMenu} aria-haspopup="menu"><span>{pretty(where.project)}</span><b>{pretty(where.canvas)}</b><ChevronDown /></button>
            </div>
            <Navigator parts={parts} items={all} here={here} trail={trail.current.list} at={trail.current.at} canBack={trail.current.at > 0 || cameFrom()} canForward={trail.current.at < trail.current.list.length - 1} onBack={() => jump(-1)} onForward={() => jump(1)} onStop={(n) => jump(n - trail.current.at)}
              saved={saved} onView={(v) => cam.to(v)} onSave={saveView} open={seeking} setOpen={setSeeking} hunt={hunt} setHunt={setHunt} onGo={visit} onAll={() => fit()} mapOn={mapOn} setMap={setMapOn} elsewhere={elsewhere} inside={within} cam={cam} keyName={keys} />
            {lost && !sketches.length && <button className="ui lost" onClick={() => (setLost(false), trail.current.at > 0 ? jump(-1) : fit())}><ArrowLeft />Nothing here. Back to your work</button>}
            {mapOn && <MapPanel list={parts} items={all} saved={saved} at={{ area: here.area ?? undefined, section: here.section }} onGo={visit} onView={(v) => cam.to(v)} onSave={saveView} onForget={(n) => keep(saved.filter((_, i) => i !== n))} onClose={() => setMapOn(false)} />}
            {(pop === 'rename' || pop === 'canvas') && (
              <div className="ui popover name-pop">
                {pop === 'canvas' ? <NewName label="Canvas name" onCancel={() => setPop(null)} onName={(n) => open({ project: where.project, canvas: n })} />
                  : <NewName label="Canvas name" value={pretty(where.canvas)} button="Rename" onCancel={() => setPop(null)} onName={async (n) => {
                    if (n === where.canvas) return setPop(null)
                    if (await post('rename', { ...where, to: n })) location.hash = `${where.project}/${n}`, refresh()
                  }} />}
              </div>
            )}
            <div className="ui top right">
              <Update short />
              <button aria-pressed={pop === 'look'} onClick={() => setPop(pop === 'look' ? null : 'look')}><PaletteIcon /><span>Look</span></button>
              <button onClick={present} disabled={!whole.length}><Play /><span>Present</span></button>
            </div>

            <div className="ui tools" role="toolbar" aria-label="Tools">
              {tools.map(([t, label, key, icon, k]) => (
                <button key={label} className={`icon ${label === 'Rounded box' || label === 'Arrow' || label === 'Text' || label === 'Eraser' || t === 'mark' ? 'gap' : ''}`} data-tip={label} data-key={key} aria-label={label} aria-pressed={tool === t && (!k || k === kind)} onClick={() => choose(t, k)}>{icon}</button>
              )).toSpliced(5, 0, <button key="more" className="icon" data-tip="More shapes" aria-label="More shapes" aria-expanded={pop === 'shapes'} aria-pressed={tool === 'shape' && !['round', 'diamond', 'ellipse'].includes(kind)} onClick={() => setPop(pop === 'shapes' ? null : 'shapes')}>{['round', 'diamond', 'ellipse'].includes(kind) ? <Shapes /> : SHAPE_ICONS.find((s) => s[0] === kind)![2]}</button>)}
              <button className="insert-button" aria-expanded={pop === 'insert'} onClick={() => setPop(pop === 'insert' ? null : 'insert')}><Plus />Insert</button>
              {pop === 'shapes' && <div className="ui popover shapes">{SHAPE_ICONS.map(([k, label, icon]) => <button key={k} className="icon" data-tip={label} aria-label={label} aria-pressed={tool === 'shape' && kind === k} onClick={() => choose('shape', k)}>{icon}</button>)}</div>}
              {pop === 'insert' && <InsertMenu onLink={addLink} onFiles={() => fileInput.current!.click()} onFrame={addFrame} onSection={() => choose('section')} />}
            </div>

            <div className="ui zoom">
              <button className="icon" data-tip="Undo" data-key={keys('Ctrl Z')} aria-label="Undo" disabled={!state.canUndo} onClick={undo}><Undo2 /></button>
              <button className="icon" data-tip="Redo" data-key={keys('Ctrl Shift Z')} aria-label="Redo" disabled={!state.canRedo} onClick={redo}><Redo2 /></button>
              <button className="icon gap" data-tip="Zoom out" data-key="-" aria-label="Zoom out" onClick={() => cam.zoom(0.8)}><Minus /></button>
              <button ref={zoomText} className="pct" data-tip="Show everything" data-key="Shift 1" onClick={() => fit()}>{Math.round(cam.k * 100)}%</button>
              <button className="icon" data-tip="Zoom in" data-key="+" aria-label="Zoom in" onClick={() => cam.zoom(1.25)}><Plus /></button>
            </div>
            <button className="ui help-button icon" data-tip="Shortcuts" data-key="?" aria-label="Keyboard shortcuts" onClick={() => setDialog('help')}><Keyboard /></button>

            {!small && <Minimap items={all} cam={cam} refresh={map} />}

            {linksOn && !(pop === 'notes' || pop === 'look' || (pop && typeof pop === 'object')) && <LinksPanel where={where} id={one?.id} rev={state.rev} arrows={one ? tiesOf(one.id, true) : []} onGo={openRef} onFollow={(t, from) => void follow_(t, from ?? one?.id)} onAll={() => setSel([])} onMap={() => setDialog('linkmap')} onClose={() => setLinksOn(false)} />}
            {pop === 'notes' && <NotesPanel project={where.project} notes={state.notes} onSave={async (text) => !!(await post('notes', { ...where, text }))} onClose={() => setPop(null)} />}
            {pop === 'look' && <LookPanel key={state.design} css={state.design} presets={info.presets} onSave={(css) => run({ op: 'design', css })} onClose={() => setPop(null)} />}
            {pop && typeof pop === 'object' && <CodePanel key={pop.code} id={pop.code} where={where} onSave={(html) => run({ op: 'html', id: pop.code, html })} onClose={() => setPop(null)} />}
          </>
        )}
        {planning && (
          <Planner whole={whole} deck={deck} options={offer.current.options} show={show} first={from} from={pictures} moved={!!placed.length} count={(o) => cast(whole, o, dropped).length} onShow={(o) => (setPlan(''), setShow(o))} onFirst={setPlan} onStart={(n) => void begin(n)} onKeep={include} onOrder={reorder} onReset={() => run(...placed.map((i): Op => ({ op: 'set', id: i.id, props: { turn: none } })))} onClose={cancel} />
        )}
        {step !== null && (
          <Presenting deck={deck} at={at!} from={pictures} typed={typed} lent={lent} veil={veil} onKey={stepKey} onGo={go} onStop={() => void quit()} list={stops} setList={setStops} stir={stir} />
        )}
        {(busy || gone || silent) && !SHOT && <div className="toast" role="status">{gone ? 'This canvas was renamed or moved to the trash. Changes here are not saved.' : silent ? 'Lost the connection to Skitter. Is it still running?' : busy}</div>}
      </div>
      <input ref={fileInput} type="file" multiple hidden onChange={(e) => (addFiles([...e.target.files!]), (e.target.value = ''))} />
      {!quiet && (
        <ChatPanel where={where} chats={state.chats} ready={info.chat} docked={chatOn} setDocked={(v) => (setChatOn(v), localStorage.setItem('skitter-dock', v ? '1' : '0'))} width={dockW} setWidth={(w) => (setDockW(Math.round(w)), localStorage.setItem('skitter-dock-w', String(Math.round(w))))} goName={goName} onConnect={() => setDialog('connect')} marks={marks.map((m) => m.id)} blank={!all.length && !sketches.some((d) => d.items.length)} about={chosen.map((i) => ({ id: i.id, title: linkName(i) === i.id ? kindOf(i.type) : linkName(i).slice(0, 40) }))} pick={pick} open={chat} setOpen={setChat}
          onDrop={(id) => (leave(), setSel(id ? sel.filter((s) => s !== id) : []))} onClearPick={() => setPick(null)} onGo={(id) => { const a = parts.find((x) => x.id === id) ?? find(id); if (a) visit(a) }} />
      )}
      {!SHOT && <PeekCard where={where} off={!!inside || moving || step !== null} />}
      {menu && <Menu {...menu} onClose={() => setMenu(null)} />}
      {dialog === 'connect' && <Connect mcp={info.mcp} env={info.mcpEnv} dir={info.dir} brains={info.brains} onClose={() => setDialog(null)} />}
      {dialog === 'linkmap' && <LinkMap where={where} onGo={openRef} onClose={() => setDialog(null)} />}
      {dialog === 'help' && <Help onClose={() => setDialog(null)} />}
      {dialog === 'commands' && (
        <Palette onClose={() => setDialog(null)} more={elsewhere} actions={[
          ...(sel.length ? selection.map((a) => ({ ...a, group: 'Selection' })) : []),
          ...tools.map(([t, name, k, , sh]) => ({ name, keys: k, group: 'Draw', run: () => choose(t, sh) })),
          ...SHAPE_ICONS.filter(([k]) => !['round', 'diamond', 'ellipse'].includes(k)).map(([k, name]) => ({ name, group: 'Draw', run: () => choose('shape', k) })),
          { name: 'Insert a link or file', keys: 'I', group: 'Draw', run: () => setPop('insert') },
          ...views.map((a) => ({ ...a, group: 'View' })),
          { name: 'Undo', keys: keys('Ctrl Z'), group: 'Edit', off: !state.canUndo, run: undo }, { name: 'Redo', keys: keys('Ctrl Shift Z'), group: 'Edit', off: !state.canRedo, run: redo },
          { name: 'Change the project look', group: 'View', run: () => setPop('look') }, { name: 'Light or dark', group: 'View', run: flipTheme },
          { name: 'Ask the agent', keys: '/', group: 'Chat', run: ask }, { name: 'Connect another agent (MCP)', group: 'Chat', run: () => setDialog('connect') },
          ...parts.filter((a) => a.name).flatMap((a) => [{ name: a.name, group: 'Places', run: () => visit(a) }, ...a.sections.map((s) => ({ name: s.title || 'Section', group: `Places, ${a.name}`, run: () => visit(s) }))]),
          { name: 'New canvas', group: pretty(where.project), run: () => setPop('canvas') }, { name: 'All projects', group: 'Go to', run: () => (location.hash = '') },
          ...all.filter((i) => i.text || i.title).map((i) => ({ name: (i.text || i.title).slice(0, 70), group: `${NAMES[i.shape ?? ''] ?? i.type} on this canvas`, run: () => (setSel([i.id]), cam.fly(i, 160, 1.1)) })),
          ...info.tree.flatMap((t) => t.canvases.map((c) => ({ name: pretty(c.name), group: pretty(t.project), off: t.project === where.project && c.name === where.canvas, run: () => (location.hash = `${t.project}/${c.name}`) }))),
        ]} />
      )}
    </main>
  )
}

function livePath(pts: number[], weight?: 1 | 2 | 3) {
  let [x, y, X, Y] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let k = 0; k < pts.length; k += 3) (x = Math.min(x, pts[k])), (y = Math.min(y, pts[k + 1])), (X = Math.max(X, pts[k])), (Y = Math.max(Y, pts[k + 1]))
  return inkPath(pts.map((v, i) => (i % 3 === 0 ? v - x : i % 3 === 1 ? v - y : v)), Math.max(1, X - x), Math.max(1, Y - y), weight, { x, y })
}

/** Shown on an empty canvas, pointing at the things to try first. */
function Welcome() {
  return (
    <div className="hello">
      <Dunes className="at-board" />
      <div className="hint"><svg viewBox="0 0 60 70" aria-hidden><path d="M12 66C40 60 46 36 34 8M22 20L34 7L45 22" /></svg><span>Pick a shape and drag</span></div>
      <h1>Draw it, drop it in, or ask for it</h1>
      <p>Double-click anywhere to type. Paste a link, a picture or a file. It all goes on the canvas.</p>
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { arriving, clean, targets, type Live, type Lives } from '../src/live.ts'
import type { Doc } from '../src/types.ts'
import type { Where } from './api.ts'

const ME = Math.random().toString(36).slice(2)
const ROUNDS = 24 // steps one change may travel. More means the arrows go round in a loop.
const frames = (id: string) => document.querySelectorAll<HTMLIFrameElement>(`[data-frame="${id}"]`)
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Carries values between frames, right here in the page so a slider feels immediate, and saves them a moment later. */
export function useLive(where: Where, doc: Doc | undefined, problem: (id: string, text?: string) => void) {
  const all = useRef<Lives>({})
  const last = useRef<Doc>(undefined)
  last.current = doc
  const tell = useRef(problem)
  tell.current = problem
  const [lives, show] = useState<Lives>({})
  const [holes, setHoles] = useState<Record<string, string>>({}) // where a frame's controls are
  const [moving, setMoving] = useState<string[]>([])
  const unsaved = useRef(new Set<string>())
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const drawing = useRef(0)
  const sent = useRef(new Map<string, string>())
  const were = useRef(new Set<string>()) // frames that got something
  const still = useRef<ReturnType<typeof setTimeout>>(undefined)

  const draw = useCallback(() => {
    drawing.current ||= requestAnimationFrame(() => ((drawing.current = 0), show({ ...all.current })))
  }, [])
  const save = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = undefined
    if (!unsaved.current.size) return
    const lives = Object.fromEntries([...unsaved.current].map((id) => [id, all.current[id]]))
    unsaved.current.clear()
    // keepalive: also when the page is closing.
    void fetch('/api/live', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', 'x-skitter': '1' }, body: JSON.stringify({ ...where, lives, from: ME }) }).catch(() => {})
  }, [where])

  const send = useCallback((id: string, hop = 0, quiet = false, mine = false, always = false) => {
    if (!last.current) return
    const got = arriving(last.current, all.current, id)
    const key = JSON.stringify(got)
    if (!always && sent.current.get(id) === key) return
    sent.current.set(id, key)
    if (key !== '{}') were.current.add(id)
    for (const f of frames(id)) f.contentWindow?.postMessage({ sk: 'live', got, hop, quiet, ...(mine && all.current[id] && { mine: all.current[id] }) }, '*')
  }, [])

  /** A message from a frame. quiet means another page caused it and has saved it. */
  const hear = useCallback((id: string, d: { sk: string; list?: unknown; need?: unknown; hop?: unknown; quiet?: unknown }) => {
    if (d.sk === 'spots') {
      const list = (Array.isArray(d.list) ? d.list : []).slice(0, 60).filter((r) => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite)) as number[][]
      return setHoles((h) => ({ ...h, [id]: list.map(([x, y, w, h]) => `M${x} ${y}h${w}v${h}h${-w}Z`).join('') }))
    }
    if (d.sk === 'hello') return send(id, 0, true, true, true)
    const now: Live | null = clean(d)
    if (!now) return tell.current(id, 'its values are too big to send. Send only what other frames need')
    const hop = Number(d.hop) || 0
    const need = (Array.isArray(d.need) ? d.need : []).slice(0, 8).map((n) => `"${String(n).slice(0, 40)}"`)
    if (hop > ROUNDS) return tell.current(id, 'its values go round in a loop that never settles, so they were stopped')
    tell.current(id, need.length ? `no arrow brings ${need.join(', ')} to it` : undefined)
    if (same(all.current[id], now)) return
    const spread = !same(all.current[id]?.out, now.out)
    all.current[id] = now
    draw()
    if (!d.quiet) unsaved.current.add(id), (timer.current ??= setTimeout(save, 400))
    if (!spread || !last.current) return
    setMoving((m) => (m.includes(id) ? m : [...m, id]))
    clearTimeout(still.current)
    still.current = setTimeout(() => setMoving([]), 700)
    for (const to of targets(last.current, id)) send(to, hop, !!d.quiet)
  }, [draw, save, send])

  /** Values from the server: everything on opening, then what other pages changed. */
  const adopt = useCallback((lives: Lives, from: string) => {
    if (from === ME) return
    for (const [id, v] of Object.entries(lives)) {
      if (unsaved.current.has(id) || same(all.current[id], v)) continue
      all.current[id] = v
      send(id, 0, true, true, true)
      if (last.current) for (const to of targets(last.current, id)) send(to, 0, true)
    }
    draw()
  }, [draw, send])

  // Rewiring takes effect at once.
  const wires = doc?.arrows
  useEffect(() => {
    if (!doc) return
    const now = new Set(doc.items.filter((i) => i.type === 'html' && Object.keys(arriving(doc, all.current, i.id)).length).map((i) => i.id))
    for (const id of new Set([...now, ...were.current])) send(id)
    were.current = now
  }, [wires, doc, send])

  useEffect(() => {
    addEventListener('pagehide', save)
    return () => (removeEventListener('pagehide', save), save())
  }, [save])

  return { lives, holes, moving, hear, adopt }
}

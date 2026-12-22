import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CHARTS, find, GAP_X, GAP_Y, H, HERO_H, KINDS, layout, quote, W, type Block, type Kind, type Pos } from '../src/core.ts'
import type { Push, State } from '../src/store.ts'
import { SectionView, Rich } from './blocks.tsx'
import { Camera, type Rect } from './camera.ts'
import { Field, Ring } from './pixels.tsx'

type Tool = 'select' | 'note' | 'pen'
type Panel = { type: 'edit' | 'ask'; addr: string } | { type: 'activity' } | null

const STARTER: Record<Kind, string> = {
  stat: 'stat "42" "what this number means"',
  flow: 'flow "How it works"\n    Start > *Middle* > End',
  chart: 'chart bar "What this shows"\n    A: 3, B: 5, C: 8*',
  code: 'code new-code ts "example.ts"\n    const hello = "world"',
  list: 'list "Key points"\n    First: explain it\n    Second: explain it',
  note: 'note "The *one thing* to remember."',
}

const ago = (t: number) => {
  const s = (Date.now() - t) / 1000
  return s < 60 ? 'now' : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`
}

function useName() {
  const read = () => decodeURIComponent(location.hash.slice(1))
  const [name, set] = useState(read)
  useEffect(() => {
    const on = () => set(read())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return name
}

export function App() {
  const name = useName()
  const [names, setNames] = useState<string[]>([])
  const refresh = useCallback(() => fetch('/api/canvases').then((r) => r.json()).then((l: string[]) => (setNames(l), l)), [])
  useEffect(() => {
    refresh().then((l) => {
      if (!location.hash) location.hash = l[0] ?? 'untitled'
    })
  }, [name, refresh])
  return name ? <Board key={name} name={name} names={names} /> : null
}

function Board({ name, names }: { name: string; names: string[] }) {
  const cam = useMemo(() => new Camera(), [])
  const world = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<State | null>(null)
  const [missing, setMissing] = useState(false)
  const [online, setOnline] = useState(true)
  const [tool, setTool] = useState<Tool>('select')
  const [sel, setSel] = useState<string | null>(null)
  const [panel, setPanel] = useState<Panel>(null)
  const [flash, setFlash] = useState<string[]>([])
  const [follow, setFollow] = useState(true)
  const [step, setStep] = useState<number | null>(null) // null: editing. -1: overview slide.
  const [drag, setDrag] = useState<({ id: string } & Pos) | null>(null)
  const [stroke, setStroke] = useState<number[] | null>(null)
  const [toast, setToast] = useState('')
  const zoomLabel = useRef<HTMLButtonElement>(null)
  const lastTouch = useRef(0)
  const fits = useRef(new Map<string, number>())
  const doc = state?.doc
  const live = useRef({ state, follow, sel, step, panel })
  live.current = { state, follow, sel, step, panel }

  const post = useCallback(
    async (action: string, data: object = {}) => {
      const r = await fetch(`/api/c/${name}/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }).catch(() => null)
      if (r?.ok) return true
      setToast(r ? (await r.json()).error : 'Could not reach the Skitter server.')
      return false
    },
    [name],
  )
  const edit = useCallback((text: string) => post('edit', { text }), [post])

  // ---------- places ----------

  const places = useMemo(() => (doc ? layout(doc) : new Map<string, Pos>()), [doc])
  const rectOf = useCallback(
    (id: string): Rect | null => {
      const d = live.current.state?.doc
      if (!d) return null
      const p = layout(d).get(id.split('.')[0])
      if (p) return { x: p.x, y: p.y, w: W, h: H }
      const n = d.notes.find((x) => x.id === id)
      return n?.pos ? { x: n.pos.x - 200, y: n.pos.y - 120, w: 720, h: 460 } : null
    },
    [],
  )
  const heroW = doc ? Math.max(2, Math.min(doc.cols, doc.sections.length || 1)) * (W + GAP_X) - GAP_X : W
  const everything = useCallback((): Rect => {
    const d = live.current.state!.doc
    const w = Math.max(2, Math.min(d.cols, d.sections.length || 1)) * (W + GAP_X) - GAP_X
    const boxes: Rect[] = [{ x: 0, y: -HERO_H, w, h: HERO_H }]
    for (const p of layout(d).values()) boxes.push({ ...p, w: W, h: H })
    for (const n of d.notes) if (n.pos) boxes.push({ ...n.pos, w: 320, h: 200 })
    const x = Math.min(...boxes.map((b) => b.x))
    const y = Math.min(...boxes.map((b) => b.y))
    return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y }
  }, [])
  const flyTo = useCallback(
    (id: string | null, wide = false) => {
      const r = id ? rectOf(id) : live.current.state && everything()
      if (r) cam.fly(r, wide ? { x: 48, y: 56 } : undefined)
    },
    [cam, everything, rectOf],
  )

  // ---------- live updates ----------

  useEffect(() => {
    const es = new EventSource(`/api/c/${name}/events`)
    let first = true
    es.onopen = () => setOnline(true)
    es.onmessage = (m) => {
      const p: Push = JSON.parse(m.data)
      setMissing(false)
      setState(p.state)
      live.current.state = p.state
      if (first) return void (first = false)
      if (p.by !== 'agent') return
      setFlash(p.touched)
      const idle = Date.now() - lastTouch.current > 3000
      if (live.current.follow && idle && live.current.step === null && !live.current.panel) {
        const spots = [...new Set(p.touched.map((t) => t.split('.')[0]))].filter((t) => rectOf(t))
        if (spots.length === 1) flyTo(spots[0])
        else if (spots.length) flyTo(null)
      }
    }
    es.onerror = () => {
      setOnline(false)
      if (es.readyState === EventSource.CLOSED) setMissing(true)
    }
    return () => es.close()
  }, [name, cam, everything, flyTo, rectOf])

  useEffect(() => {
    if (!flash.length) return
    const t = setTimeout(() => setFlash([]), 2200)
    return () => clearTimeout(t)
  }, [flash])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 5000)
    return () => clearTimeout(t)
  }, [toast])

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = doc?.theme ?? 'dither'
    document.title = doc ? `${doc.title} · Skitter` : 'Skitter'
  }, [doc?.theme, doc?.title])

  const onFit = useCallback((id: string, scale: number) => void fits.current.set(id, scale), [])
  useEffect(() => {
    if (!state) return
    const tight = Object.fromEntries([...fits.current].filter(([id, s]) => s < 0.75 && state.doc.sections.some((x) => x.id === id)))
    fetch(`/api/c/${name}/fit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rev: state.rev, tight }) }).catch(() => {})
  }, [state, name])

  // ---------- camera and pointer ----------

  const ready = !!state
  useLayoutEffect(() => {
    cam.world = world.current
    cam.onChange = () => {
      if (zoomLabel.current) zoomLabel.current.textContent = `${Math.round(cam.k * 100)}%`
    }
    cam.apply()
    if (ready) cam.fly(everything())
    const resize = () => cam.apply()
    addEventListener('resize', resize)
    return () => (removeEventListener('resize', resize), cam.stop())
  }, [cam, ready, everything])

  const stage = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      lastTouch.current = Date.now()
      if (e.ctrlKey || e.metaKey) cam.zoomAt(e.clientX, e.clientY, Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.01))
      else cam.pan(-(e.shiftKey ? e.deltaY : e.deltaX), e.shiftKey ? 0 : -e.deltaY)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [cam, ready])

  const addrAt = (el: Element | null) => el?.closest<HTMLElement>('[data-addr]')?.dataset.addr ?? null
  const fingers = useRef(new Map<number, Pos>())

  const down = (e: React.PointerEvent) => {
    if ((e.target as Element).closest('button, .ui')) return
    lastTouch.current = Date.now()
    if (step !== null) return go(step + 1)
    const target = e.target as Element
    const start = { x: e.clientX, y: e.clientY }
    fingers.current.set(e.pointerId, start)
    const el = stage.current!
    el.setPointerCapture(e.pointerId)
    let prev = start
    let moved = false
    const pan = e.button === 1 || e.shiftKey
    const id = tool === 'select' && !pan ? target.closest<HTMLElement>('[data-drag]')?.dataset.drag : undefined
    const from = id && doc ? (places.get(id) ?? doc.notes.find((n) => n.id === id)?.pos) : undefined
    let to: Pos | undefined
    const pts: number[] = []
    const addPoint = (x: number, y: number) => {
      const p = cam.toWorld(x, y)
      const far = Math.hypot(p.x - (pts.at(-2) ?? 1e9), p.y - (pts.at(-1) ?? 1e9)) * cam.k
      if (far > 3) pts.push(Math.round(p.x), Math.round(p.y))
      setStroke([...pts])
    }
    if (tool === 'pen' && !pan) addPoint(e.clientX, e.clientY)

    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return
      const other = [...fingers.current].find(([k]) => k !== m.pointerId)?.[1]
      if (Math.hypot(m.clientX - start.x, m.clientY - start.y) > 4) moved = true
      if (other) {
        // Two fingers: pinch around the finger that is not moving.
        cam.zoomAt(other.x, other.y, Math.hypot(m.clientX - other.x, m.clientY - other.y) / Math.max(1, Math.hypot(prev.x - other.x, prev.y - other.y)))
      } else if (tool === 'pen' && !pan) addPoint(m.clientX, m.clientY)
      else if (moved && from && id) {
        to = { x: Math.round((from.x + (m.clientX - start.x) / cam.k) / 10) * 10, y: Math.round((from.y + (m.clientY - start.y) / cam.k) / 10) * 10 }
        setDrag({ id, ...to })
      } else if (moved) cam.pan(m.clientX - prev.x, m.clientY - prev.y)
      prev = { x: m.clientX, y: m.clientY }
      fingers.current.set(m.pointerId, prev)
    }
    const up = async (u: PointerEvent) => {
      if (u.pointerId !== e.pointerId) return
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      fingers.current.delete(e.pointerId)
      lastTouch.current = Date.now()
      if (tool === 'pen' && !pan) {
        if (pts.length > 3) {
          const xs = pts.filter((_, i) => i % 2 === 0)
          const ys = pts.filter((_, i) => i % 2)
          const [cx, cy] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]
          const hit = document.elementsFromPoint((cx - cam.x) * cam.k + innerWidth / 2, (cy - cam.y) * cam.k + innerHeight / 2).find((x) => x.closest('[data-addr]') && !x.closest('.ink'))
          await post('ink', { pts, near: addrAt(hit ?? null) ?? 'empty space' })
        }
        setStroke(null)
      } else if (to && id) {
        await edit(`move ${id} @${to.x},${to.y}`)
        setDrag(null)
      } else if (!moved && tool === 'note') {
        const p = cam.toWorld(u.clientX, u.clientY)
        let i = 1
        while (doc!.notes.some((n) => n.id === `idea${i}`)) i++
        setTool('select')
        if (await edit(`note idea${i} "New note" @${Math.round(p.x)},${Math.round(p.y)}`)) {
          setSel(`idea${i}`)
          setPanel({ type: 'edit', addr: `idea${i}` })
        }
      } else if (!moved) {
        const next = addrAt(target)
        setSel(next)
        setPanel((p) => (p?.type === 'activity' ? p : null))
      }
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  const double = (e: React.MouseEvent) => {
    if (step !== null || tool !== 'select' || (e.target as Element).closest('button, .ui')) return
    // Pointer capture retargets the event, so look up what is under the cursor.
    const a = addrAt(document.elementFromPoint(e.clientX, e.clientY))
    if (!a) return
    if (cam.world?.dataset.lod === 'far' && places.has(a.split('.')[0])) flyTo(a)
    else if (!a.startsWith('ink')) setPanel({ type: 'edit', addr: a })
  }

  // ---------- actions ----------

  const go = useCallback(
    (to: number | null) => {
      const s = live.current.state?.doc.sections ?? []
      if (to !== null) to = Math.max(-1, Math.min(s.length - 1, to))
      setStep(to)
      if (to !== null) setSel(null)
      flyTo(to === null || to < 0 ? null : s[to].id, to !== null)
    },
    [flyTo],
  )
  const present = () => {
    setPanel(null)
    setTool('select')
    const at = doc!.sections.findIndex((s) => s.id === sel?.split('.')[0])
    go(at)
  }
  const addSection = async () => {
    let i = doc!.sections.length + 1
    while (find(doc!, `s${i}`)) i++
    if (await edit(`section s${i} "New section"`)) {
      setSel(`s${i}`)
      setPanel({ type: 'edit', addr: `s${i}` })
      setTimeout(() => flyTo(`s${i}`), 60)
    }
  }
  const addBlock = (kind: Kind) => {
    const s = doc!.sections.find((x) => x.id === sel)!
    let i = 1
    while (s.blocks.some((b) => b.id === `${kind}${i}`)) i++
    edit(`section ${s.id}\n  ${STARTER[kind].replace('new-code', `code${i}`)}`)
  }
  const remove = (addr: string) => {
    setSel(null)
    setPanel((p) => (p && 'addr' in p ? null : p))
    edit(`del ${addr}`)
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as Element).closest('input, textarea, select')
      if (e.key === 'Escape') {
        if (step !== null) go(null)
        else if (panel) setPanel(null)
        else if (tool !== 'select') setTool('select')
        else setSel(null)
        return
      }
      if (typing || !doc) return
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'z') return e.preventDefault(), void post('undo')
      if (mod || e.altKey) return
      const fwd = ['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key) || (step !== null && e.key === ' ')
      const back = ['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)
      if (fwd || back) {
        e.preventDefault()
        if (step !== null) return go(step + (fwd ? 1 : -1))
        const at = doc.sections.findIndex((s) => s.id === sel?.split('.')[0])
        const next = doc.sections[Math.max(0, Math.min(doc.sections.length - 1, at + (fwd ? 1 : -1)))]
        if (next) setSel(next.id), flyTo(next.id)
        return
      }
      if (step !== null) return
      const editable = sel && !sel.startsWith('ink')
      const run: Record<string, () => void> = {
        v: () => setTool('select'), n: () => setTool('note'), d: () => setTool('pen'), s: addSection, p: present,
        0: () => flyTo(null), f: () => flyTo(sel), t: () => setPanel((p) => (p?.type === 'activity' ? null : { type: 'activity' })),
        '=': () => cam.zoomAt(innerWidth / 2, innerHeight / 2, 1.25), '+': () => cam.zoomAt(innerWidth / 2, innerHeight / 2, 1.25), '-': () => cam.zoomAt(innerWidth / 2, innerHeight / 2, 0.8),
        ...(editable && { e: () => setPanel({ type: 'edit', addr: sel }), a: () => setPanel({ type: 'ask', addr: sel }) }),
        ...(sel && { Delete: () => remove(sel), Backspace: () => remove(sel) }),
      }
      const action = run[e.key.length === 1 ? e.key.toLowerCase() : e.key]
      if (action) e.preventDefault(), action()
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })

  // ---------- render ----------

  if (missing && !state)
    return (
      <div className="missing">
        <h1>No canvas called “{name}”</h1>
        <p>Create it here, or ask your agent to draw on it.</p>
        <button onClick={async () => (await edit(`title ${quote(name)}`)) && location.reload()}>Create it</button>
        {names.map((n) => <a key={n} href={`#${n}`}>Open {n}</a>)}
      </div>
    )
  if (!state || !doc) return null

  const place = (id: string, p: Pos) => (drag?.id === id ? drag : p)
  const marks = [...flash.map((a) => `${a}:flash`), ...(sel ? [`${sel}:sel`] : [])]
  const marksFor = (id: string) => marks.filter((m) => m.startsWith(`${id}:`) || m.startsWith(`${id}.`)).join(' ')
  const pins = Object.entries(Object.groupBy(state.asks, (a) => a.addr.split('.')[0]))
  const selSection = doc.sections.find((s) => s.id === sel?.split('.')[0])
  const openAsks = state.asks.filter((a) => a.open).length
  const lastAgent = state.log.findLast((l) => l.by === 'agent')

  return (
    <div className={`app tool-${tool} ${step !== null ? 'presenting' : ''}`}>
      <Field cam={cam} theme={doc.theme} />
      <div className="stage" ref={stage} onPointerDown={down} onDoubleClick={double}>
        <div className="world" ref={world}>
          <div className="hero" style={{ width: heroW, height: HERO_H, top: -HERO_H }}>
            <div>
              <h1 style={{ fontSize: Math.min(330, (heroW * 1.25) / Math.max(8, Math.ceil(doc.title.length / 2))) }}><Rich>{doc.title}</Rich></h1>
              {doc.sub && <p><Rich>{doc.sub}</Rich></p>}
            </div>
            <Ring theme={doc.theme} />
          </div>
          <Trail points={doc.sections.map((s) => place(s.id, places.get(s.id)!))} />
          {doc.sections.map((s, i) => (
            <SectionView key={s.id} s={s} n={i + 1} pos={place(s.id, places.get(s.id)!)} marks={marksFor(s.id)} theme={doc.theme} onFit={onFit} />
          ))}
          {doc.notes.map((n) => {
            const p = place(n.id, n.pos!)
            return (
              <div key={n.id} className={`sticky ${marksFor(n.id).split(' ').map((m) => m.split(':')[1]).join(' ')}`} data-addr={n.id} data-drag={n.id} style={{ left: p.x, top: p.y }}>
                <Rich>{n.text}</Rich>
              </div>
            )
          })}
          <svg className="ink" aria-hidden>
            {state.ink.map((k) => <polyline key={k.id} data-addr={k.id} className={sel === k.id ? 'sel' : ''} points={k.pts.join(' ')} />)}
            {stroke && <polyline points={stroke.join(' ')} />}
          </svg>
          {step === null && pins.map(([id, asks]) => {
            const s = places.get(id)
            const n = doc.notes.find((x) => x.id === id)
            const p = s ? place(id, s) : n && place(id, n.pos!)
            if (!p) return null
            const open = asks!.some((a) => a.open)
            return (
              <button key={id} className={`pin ${open ? 'open' : ''}`} style={{ left: p.x + (s ? W : 320), top: p.y }} aria-label={`${asks!.length} threads on ${id}`} onClick={() => setPanel({ type: 'activity' })}>
                {open ? asks!.filter((a) => a.open).length : '✓'}
              </button>
            )
          })}
        </div>
      </div>

      {step === null ? (
        <>
          <div className="ui top">
            <div className="group">
              <b className="brand">Skitter</b>
              <select aria-label="Canvas" value={name} onChange={(e) => {
                if (e.target.value !== '+') return void (location.hash = e.target.value)
                const n = prompt('Name the new canvas (letters, numbers, dashes)')?.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
                if (n) location.hash = n
              }}>
                {[...new Set([name, ...names])].map((n) => <option key={n}>{n}</option>)}
                <option value="+">New canvas…</option>
              </select>
            </div>
            <div className="group">
              {!online && <span className="offline">Reconnecting…</span>}
              {lastAgent && <span className={flash.length ? 'agent busy' : 'agent'}>agent {ago(lastAgent.at)}</span>}
              <button aria-pressed={follow} title="Fly to whatever the agent changes" onClick={() => setFollow(!follow)}>Follow agent</button>
              <button onClick={() => edit(`theme ${doc.theme === 'dither' ? 'paper' : 'dither'}`)}>{doc.theme === 'dither' ? 'Paper' : 'Dither'} theme</button>
              <button aria-pressed={panel?.type === 'activity'} title="T" onClick={() => setPanel(panel?.type === 'activity' ? null : { type: 'activity' })}>Threads{openAsks ? ` ${openAsks}` : ''}</button>
              <button className="primary" title="P" onClick={present}>Present</button>
            </div>
          </div>
          {sel && (find(doc, sel) || state.ink.some((k) => k.id === sel)) && (
            <div className="ui bar">
              <span className="addr">{sel}</span>
              {find(doc, sel) && <button title="A" onClick={() => setPanel({ type: 'ask', addr: sel })}>Ask agent</button>}
              {find(doc, sel) && <button title="E" onClick={() => setPanel({ type: 'edit', addr: sel })}>Edit</button>}
              {selSection && sel === selSection.id && (
                <select aria-label="Add a block" value="" onChange={(e) => addBlock(e.target.value as Kind)}>
                  <option value="" disabled>Add block</option>
                  {KINDS.map((k) => <option key={k}>{k}</option>)}
                </select>
              )}
              {selSection?.pos && sel === selSection.id && <button onClick={() => edit(`move ${sel} auto`)}>Back to grid</button>}
              <button onClick={() => remove(sel)}>Delete</button>
            </div>
          )}
          <div className="ui tools group">
            <button aria-pressed={tool === 'select'} title="V" onClick={() => setTool('select')}>Select</button>
            <button aria-pressed={tool === 'pen'} title="D" onClick={() => setTool('pen')}>Draw</button>
            <button aria-pressed={tool === 'note'} title="N" onClick={() => setTool('note')}>Note</button>
            <button title="S" onClick={addSection}>Section</button>
            <button title="Ctrl+Z" disabled={!state.canUndo} onClick={() => post('undo')}>Undo</button>
          </div>
          <div className="ui zoom group">
            <button aria-label="Zoom out" onClick={() => cam.zoomAt(innerWidth / 2, innerHeight / 2, 0.8)}>−</button>
            <button ref={zoomLabel} title="Show everything (0)" onClick={() => flyTo(null)}>{Math.round(cam.k * 100)}%</button>
            <button aria-label="Zoom in" onClick={() => cam.zoomAt(innerWidth / 2, innerHeight / 2, 1.25)}>+</button>
          </div>
        </>
      ) : (
        <div className="ui steps">
          {[-1, ...doc.sections.keys()].map((i) => <button key={i} aria-label={i < 0 ? 'Overview' : doc.sections[i].title} aria-current={i === step} onClick={() => go(i)} />)}
        </div>
      )}

      {panel && (
        <aside className="ui panel" key={panel.type + ('addr' in panel ? panel.addr : '')}>
          {panel.type === 'activity' ? (
            <Activity state={state} post={post} onGo={(a) => flyTo(a)} />
          ) : panel.type === 'ask' ? (
            <Ask addr={panel.addr} onSend={async (text) => (await post('ask', { addr: panel.addr, text })) && setPanel({ type: 'activity' })} />
          ) : (
            <Editor state={state} addr={panel.addr} onSave={async (text) => (!text || (await edit(text))) && setPanel(null)} />
          )}
          <button className="close" aria-label="Close" onClick={() => setPanel(null)}>×</button>
        </aside>
      )}
      {toast && <div className="ui toast" role="alert">{toast}</div>}
    </div>
  )
}

/** The dotted path that links sections in reading order. */
function Trail({ points }: { points: Pos[] }) {
  return (
    <svg className="trail" aria-hidden>
      {points.slice(1).map((b, i) => {
        const a = points[i]
        const beside = b.x >= a.x + W && Math.abs(a.y - b.y) < H
        const d = beside
          ? `M${a.x + W + 14} ${a.y + H / 2}H${(a.x + W + b.x) / 2}V${b.y + H / 2}H${b.x - 14}`
          : `M${a.x + W / 2} ${a.y + H + 14}V${a.y + H + GAP_Y * 0.25}H${b.x + W / 2}V${b.y - 14}`
        return (
          <g key={i}>
            <path d={d} />
            <rect x={-7} y={-7} width={14} height={14}><animateMotion dur={beside ? '2.4s' : '6s'} repeatCount="indefinite" path={d} /></rect>
          </g>
        )
      })}
    </svg>
  )
}

const submitKey = (run: () => void) => (e: React.KeyboardEvent) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.preventDefault(), run()
}

function Ask({ addr, onSend }: { addr: string; onSend: (text: string) => void }) {
  const [text, setText] = useState('')
  const send = () => text.trim() && onSend(text.trim())
  return (
    <form onSubmit={(e) => (e.preventDefault(), send())}>
      <h3>Ask about {addr}</h3>
      <textarea autoFocus rows={5} value={text} placeholder="Make this clearer for beginners" aria-label="Message" onChange={(e) => setText(e.target.value)} onKeyDown={submitKey(send)} />
      <p className="hint">Your agent sees this the next time it looks at the canvas.</p>
      <button className="primary" disabled={!text.trim()}>Send</button>
    </form>
  )
}

const BODY_HINT: Partial<Record<Kind, string>> = {
  flow: 'One path per line: A > *B* >label> C',
  chart: 'label: number, separated by commas. End with * to highlight.',
  list: 'One per line. Term: explanation',
}

function Editor({ state, addr, onSave }: { state: State; addr: string; onSave: (text: string) => void }) {
  const t = find(state.doc, addr)
  const start = useMemo<Record<string, string>>(() => {
    if (!t) return {} as Record<string, string>
    if (!t.block) return { title: t.section!.title, sub: t.section!.sub ?? '' } as Record<string, string>
    const b: Block = t.block
    return {
      text: b.text,
      ...(b.kind === 'stat' && { label: b.label ?? '' }),
      ...((b.kind === 'chart' || b.kind === 'code') && { variant: b.variant ?? '' }),
      ...(b.kind in BODY_HINT || b.kind === 'code' ? { body: b.body.join('\n') } : {}),
    } as Record<string, string>
    // Only read once: the form keeps your draft if the agent edits meanwhile.
  }, [])
  const [form, setForm] = useState(start)
  if (!t) return <p>This was deleted.</p>
  const kind = t.block?.kind
  const save = () => onSave(Object.keys(form).filter((k) => form[k] !== start[k]).map((k) => `set ${addr}.${k} ${quote(form[k])}`).join('\n'))
  const names: Record<string, string> = { title: 'Title', sub: 'Line under it', text: kind === 'stat' ? 'Number' : kind === 'note' ? 'Text' : 'Caption', label: 'What it means', variant: kind === 'chart' ? 'Chart type' : 'Language', body: 'Content' }
  return (
    <form onSubmit={(e) => (e.preventDefault(), save())} onKeyDown={submitKey(save)}>
      <h3>Edit {addr}</h3>
      {Object.keys(form).map((k, i) => {
        const props = { value: form[k], autoFocus: i === 0, onFocus: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => i === 0 && e.target.select(), onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) }
        return (
          <label key={k}>
            {names[k]}
            {k === 'body' ? <textarea rows={10} spellCheck={false} {...props} /> : k === 'text' && kind === 'note' ? <textarea rows={4} {...props} /> : k === 'variant' && kind === 'chart' ? (
              <select value={form[k]} onChange={props.onChange}>{CHARTS.map((c) => <option key={c}>{c}</option>)}</select>
            ) : <input {...props} />}
            {k === 'body' && kind && BODY_HINT[kind] && <span className="hint">{BODY_HINT[kind]}</span>}
          </label>
        )
      })}
      <button className="primary">Save</button>
    </form>
  )
}

function Activity({ state, post, onGo }: { state: State; post: (a: string, d?: object) => Promise<boolean>; onGo: (addr: string) => void }) {
  return (
    <>
      <h3>Threads</h3>
      {!state.asks.length && <p className="hint">Select anything on the canvas and choose “Ask agent” to start one.</p>}
      {state.asks.toReversed().map((a) => (
        <div key={a.id} className={`thread ${a.open ? 'open' : ''}`}>
          <button className="where" onClick={() => onGo(a.addr)}>#{a.id} {a.addr}</button>
          {a.msgs.map((m, i) => <p key={i} className={m.by}><b>{m.by === 'agent' ? 'agent' : 'you'}</b> {m.text}</p>)}
          <form onSubmit={async (e) => {
            e.preventDefault()
            const input = e.currentTarget.elements.namedItem('text') as HTMLInputElement
            if (input.value.trim() && (await post('follow-up', { id: a.id, text: input.value.trim() }))) input.value = ''
          }}>
            <input name="text" placeholder={a.open ? 'Waiting for agent. Add more…' : 'Reply…'} aria-label="Reply" />
            <button type="button" onClick={() => post('resolve', { id: a.id })}>Close</button>
          </form>
        </div>
      ))}
      <h3>History</h3>
      <ol className="log">
        {state.log.toReversed().map((l, i) => (
          <li key={state.log.length - i} className={l.by}>
            <button onClick={() => onGo(l.addr)}><b>{l.by === 'agent' ? 'agent' : 'you'}</b> {l.text}</button>
            <time>{ago(l.at)}</time>
          </li>
        ))}
      </ol>
    </>
  )
}

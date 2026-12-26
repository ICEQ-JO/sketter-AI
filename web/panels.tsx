import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Circle, Cloud, CornerDownRight, Cylinder, Diamond, FileUp, Frame, Hexagon, Link, Monitor, Presentation, Slash, Smartphone, Spline, Square, SquareRoundCorner, Triangle, UserRound, X } from 'lucide-react'
import { COLORS, FILLS, type Arrow, type ArrowStyle, type Item, type ShapeKind } from '../src/types.ts'
import { AddPicture } from './pictures.tsx'
import { post, type Where } from './api.ts'

export const SHAPE_ICONS: [ShapeKind, string, ReactNode][] = [
  ['round', 'Rounded box', <SquareRoundCorner />], ['rect', 'Box', <Square />], ['ellipse', 'Ellipse', <Circle />], ['diamond', 'Decision', <Diamond />],
  ['cylinder', 'Database', <Cylinder />], ['hexagon', 'Hexagon', <Hexagon />], ['triangle', 'Triangle', <Triangle />], ['cloud', 'Cloud', <Cloud />], ['person', 'Person', <UserRound />],
]

export type Look = Pick<Item, 'color' | 'fill' | 'dash' | 'weight' | 'clean' | 'font' | 'size' | 'shape'> & Pick<ArrowStyle, 'line' | 'start' | 'end'>

function Row({ name, children }: { name: string; children: ReactNode }) {
  return <div className="row" role="group" aria-label={name}><h3>{name}</h3><div>{children}</div></div>
}
const Opt = ({ on, label, onClick, children }: { on: boolean; label: string; onClick: () => void; children: ReactNode }) => (
  <button className="opt" aria-pressed={on} title={label} aria-label={label} onClick={onClick}>{children}</button>
)
const Stroke = ({ w = 2, d }: { w?: number; d?: string }) => <svg viewBox="0 0 24 24"><path d="M4 12H20" stroke="currentColor" strokeWidth={w} strokeDasharray={d} strokeLinecap="round" /></svg>

/** What can be changed depends on what is selected, or on what is about to be drawn. */
export function StyleBar({ kinds, look, set, open, setOpen }: { kinds: Set<string>; look: Look; set: (p: Look) => void; open: string | null; setOpen: (s: string | null) => void }) {
  const any = (...k: string[]) => k.some((x) => kinds.has(x))
  const lines = any('shape', 'arrow')
  const color = look.color ?? (any('note') && kinds.size === 1 ? 'yellow' : any('section') && kinds.size === 1 ? 'gray' : 'ink')
  const weight = look.weight ?? (any('ink') && !lines ? 2 : 1)
  const dashes = { solid: undefined, dashed: '5 5', dotted: '0.1 4.5' }
  const part = (id: string, label: string, icon: ReactNode, body: ReactNode) => (
    <div className="part">
      <button className="icon" title={label} aria-label={label} aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>{icon}</button>
      {open === id && <div className={`popover part-pop p-${id}`}>{body}</div>}
    </div>
  )
  return (
    <>
      {part('color', any('shape') ? 'Color and fill' : 'Color', <span className={`swatch ${any('shape') ? `fill-${look.fill ?? 'none'}` : 'fill-solid'}`} style={{ '--c': `var(--c-${color})` } as React.CSSProperties} />, <>
        <Row name="Color">{COLORS.map((c) => <button key={c} className="dot-color" aria-pressed={color === c} title={c} aria-label={c} style={{ '--c': `var(--c-${c})` } as React.CSSProperties} onClick={() => set({ color: c })} />)}</Row>
        {any('shape') && <Row name="Fill">{FILLS.map((f) => <Opt key={f} on={(look.fill ?? 'none') === f} label={{ none: 'No fill', tint: 'Light fill', hatch: 'Hatched', dither: 'Dithered', solid: 'Solid' }[f]} onClick={() => set({ fill: f })}><i className={`fill-${f}`} /></Opt>)}</Row>}
      </>)}
      {any('shape') && part('shape', 'Shape', SHAPE_ICONS.find((s) => s[0] === (look.shape ?? 'round'))![2], <div className="shape-grid">{SHAPE_ICONS.map(([s, label, icon]) => <Opt key={s} on={(look.shape ?? 'round') === s} label={label} onClick={() => set({ shape: s })}>{icon}</Opt>)}</div>)}
      {any('shape', 'arrow', 'ink') && part('line', 'Line', <Stroke w={weight * 1.6} d={dashes[look.dash ?? 'solid']} />, <>
        <Row name="Width">{([1, 2, 3] as const).map((w) => <Opt key={w} on={weight === w} label={['Thin', 'Medium', 'Thick'][w - 1]} onClick={() => set({ weight: w })}><Stroke w={w * 1.6} /></Opt>)}</Row>
        {lines && <Row name="Dashes">{(['solid', 'dashed', 'dotted'] as const).map((k) => <Opt key={k} on={(look.dash ?? 'solid') === k} label={k.replace(/^./, (c) => c.toUpperCase())} onClick={() => set({ dash: k })}><Stroke d={dashes[k]} /></Opt>)}</Row>}
        {any('arrow') && (
          <Row name="Path">
            <Opt on={(look.line ?? 'curve') === 'curve'} label="Curved" onClick={() => set({ line: 'curve' })}><Spline /></Opt>
            <Opt on={look.line === 'elbow'} label="Right angles" onClick={() => set({ line: 'elbow' })}><CornerDownRight /></Opt>
            <Opt on={look.line === 'straight'} label="Straight" onClick={() => set({ line: 'straight' })}><Slash /></Opt>
          </Row>
        )}
        {any('arrow') && (
          <Row name="Arrowheads">
            <Opt on={(look.start ?? 'none') !== 'none'} label="At the start" onClick={() => set({ start: (look.start ?? 'none') === 'none' ? 'arrow' : 'none' })}><ArrowRight style={{ rotate: '180deg' }} /></Opt>
            <Opt on={(look.end ?? 'arrow') !== 'none'} label="At the end" onClick={() => set({ end: (look.end ?? 'arrow') === 'none' ? 'arrow' : 'none' })}><ArrowRight /></Opt>
          </Row>
        )}
        {lines && (
          <Row name="Drawn">
            <button className="opt word hand" aria-pressed={!look.clean} onClick={() => set({ clean: false, font: 'hand' })}>By hand</button>
            <button className="opt word" aria-pressed={!!look.clean} onClick={() => set({ clean: true, font: 'clean' })}>Clean</button>
          </Row>
        )}
      </>)}
      {any('shape', 'text', 'note') && part('text', 'Text', <span className={`aa ${look.font ?? (any('shape') && !look.clean ? 'hand' : 'clean')}`}>Aa</span>, <>
        <Row name="Size">{([[16, 'S'], [22, 'M'], [32, 'L'], [52, 'XL']] as const).map(([n, l]) => <Opt key={n} on={(look.size ?? (any('text') && kinds.size === 1 ? 52 : any('shape') ? 22 : 20)) === n} label={`${{ S: 'Small', M: 'Medium', L: 'Large', XL: 'Extra large' }[l]} text`} onClick={() => set({ size: n })}>{l}</Opt>)}</Row>
        <Row name="Font">{(['hand', 'clean', 'mono', 'pixel'] as const).map((f) => <button key={f} className={`opt ${f}`} aria-pressed={(look.font ?? (any('shape') && !look.clean ? 'hand' : 'clean')) === f} title={{ hand: 'Handwritten', clean: 'Clean', mono: 'Code', pixel: 'Pixel' }[f]} aria-label={{ hand: 'Handwritten', clean: 'Clean', mono: 'Code', pixel: 'Pixel' }[f]} onClick={() => set({ font: f })}>Aa</button>)}</Row>
      </>)}
    </>
  )
}

export function InsertMenu({ onLink, onFiles, onFrame, onSection }: { onLink: (url: string) => void; onFiles: () => void; onFrame: (w: number, h: number, t: string) => void; onSection: () => void }) {
  const [bad, setBad] = useState(false)
  return (
    <div className="ui popover insert">
      <form onSubmit={(e) => {
        e.preventDefault()
        const v = (new FormData(e.currentTarget).get('url') as string).trim()
        if (/^(https?:\/\/\S+|<iframe.+|[\w-]+(\.[\w-]+)+(\/\S*)?)$/is.test(v)) onLink(v)
        else setBad(true)
      }}>
        <Link aria-hidden /><input name="url" autoFocus placeholder="Paste a link" aria-label="Link" aria-invalid={bad} onChange={() => setBad(false)} /><button className="solid">Add</button>
      </form>
      <p className={bad ? 'bad' : ''}>{bad ? 'That is not a web address. It should look like youtube.com/watch…' : 'YouTube, X, LinkedIn posts, Figma, Spotify, Google Docs, or any page'}</p>
      <button onClick={onFiles}><FileUp />Upload files<span>PDF, Word, slides, images, video</span></button>
      <hr />
      <button onClick={onSection}><Frame />Section<span>Groups things and becomes a slide</span></button>
      <button onClick={() => onFrame(1280, 720, 'New slide')}><Presentation />Slide<span>1280 × 720</span></button>
      <button onClick={() => onFrame(390, 844, 'New screen')}><Smartphone />Phone screen<span>390 × 844</span></button>
      <button onClick={() => onFrame(1440, 900, 'New page')}><Monitor />Desktop page<span>1440 × 900</span></button>
    </div>
  )
}

export type Action = { name: string; keys?: string; run: () => void; off?: boolean; line?: boolean; group?: string }

export function Menu({ at, actions, onClose }: { at: { x: number; y: number }; actions: Action[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current!
    const r = el.getBoundingClientRect()
    el.style.left = `${Math.max(8, Math.min(at.x, innerWidth - r.width - 8))}px`
    el.style.top = `${Math.max(8, Math.min(at.y, innerHeight - r.height - 8))}px`
    el.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true })
    const away = (e: Event) => !el.contains(e.target as Node) && onClose()
    addEventListener('pointerdown', away, true)
    addEventListener('wheel', onClose, { once: true })
    return () => (removeEventListener('pointerdown', away, true), removeEventListener('wheel', onClose))
  }, [])
  return (
    <div className="ui menu" role="menu" ref={ref} style={{ left: at.x, top: at.y }} onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        const all = [...ref.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
        const n = all.indexOf(document.activeElement as HTMLButtonElement)
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') all[(n + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus()
        else if (e.key === 'Escape') onClose()
        else return
        e.preventDefault()
        e.stopPropagation()
      }}>
      {actions.map((a) => <button key={a.name} role="menuitem" className={a.line ? 'line' : ''} disabled={a.off} onClick={() => (onClose(), a.run())}>{a.name}{a.keys && <kbd>{a.keys}</kbd>}</button>)}
    </div>
  )
}

/** Ctrl+K: find anything by typing. */
export function Palette({ actions, more, onClose }: { actions: Action[]; more?: (q: string) => Promise<Action[]>; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [n, setN] = useState(0)
  const ref = useRef<HTMLDialogElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => void ref.current!.showModal(), [])
  const [extra, setExtra] = useState<Action[]>([])
  useEffect(() => {
    if (q.trim().length < 2 || !more) return setExtra([])
    let gone = false
    const t = setTimeout(() => more(q).then((r) => !gone && setExtra(r)), 120)
    return () => ((gone = true), clearTimeout(t))
  }, [q])
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const found = actions.filter((a) => !a.off && words.every((w) => `${a.group ?? ''} ${a.name}`.toLowerCase().includes(w))).slice(0, 40).concat(extra)
  const pick = (a?: Action) => a && (onClose(), a.run())
  useEffect(() => void list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }), [n, q])
  return (
    <dialog className="palette" ref={ref} aria-label="Commands" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <input autoFocus value={q} placeholder="Find anything: a tool, a canvas, something you drew" aria-label="Search" onChange={(e) => (setQ(e.target.value), setN(0))}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'ArrowDown') e.preventDefault(), setN(Math.min(found.length - 1, n + 1))
          else if (e.key === 'ArrowUp') e.preventDefault(), setN(Math.max(0, n - 1))
          else if (e.key === 'Enter') e.preventDefault(), pick(found[n])
          else if (e.key === 'Escape') onClose()
        }} />
      <div role="listbox" ref={list}>
        {found.map((a, i) => <button key={i} role="option" aria-selected={i === n} onPointerMove={() => setN(i)} onClick={() => pick(a)}>{a.name}<span>{a.group}</span>{a.keys && <kbd>{a.keys}</kbd>}</button>)}
        {!found.length && <p>Nothing matches “{q}”.</p>}
      </div>
    </dialog>
  )
}

const KEYS: [string, [string, string][]][] = [
  ['Draw', [['Select', 'V'], ['Pan', 'H or Space'], ['Rounded box', 'R'], ['Decision', 'D'], ['Ellipse', 'O'], ['Arrow', 'A'], ['Line', 'L'], ['Pen', 'P'], ['Text', 'T'], ['Note', 'N'], ['Section', 'S'], ['Eraser', 'E'], ['Mark for the agent', 'C']]],
  ['Connect', [['Next box, with an arrow', 'Ctrl + arrow key'], ['Arrow to anything', 'Drag a side dot'], ['Edit text', 'Enter or double-click'], ['Link by name', 'Type [['], ['Use a page, video or file', 'Click it'], ['Move it while in use', 'Drag its name']]],
  ['Edit', [['Undo', 'Ctrl Z'], ['Redo', 'Ctrl Shift Z'], ['Copy, paste', 'Ctrl C, Ctrl V'], ['Duplicate', 'Ctrl D'], ['Group', 'Ctrl G'], ['Ungroup', 'Ctrl Shift G'], ['Move without snapping', 'Hold Alt']]],
  ['Get around', [['Find or go to a place', 'Ctrl F'], ['Next, previous match', 'F3, Shift F3'], ['Next, previous part', 'PgDn, PgUp'], ['Follow a link or arrow', 'F'], ['What links here', 'B'], ['Link map', 'Shift B'], ['Map at the side', 'M'], ['Find anything, anywhere', 'Ctrl K'], ['Back, forward', 'Alt ←, Alt →'], ['Jump to a part', '1 to 9'], ['Everything', '0'], ['Selection', 'Shift 2'], ['Actual size', 'Shift 0'], ['Present', 'Shift P'], ['Next slide, look closer', '→, ↓'], ['All slides, dark screen', 'G, B'], ['Chat', '/']]],
]
export function Help({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => void ref.current!.showModal(), [])
  return (
    <dialog className="help" ref={ref} aria-label="Keyboard shortcuts" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <header><h2>Keyboard shortcuts</h2><button className="icon" aria-label="Close" onClick={onClose}><X /></button></header>
      <div>{KEYS.map(([t, rows]) => <section key={t}><h3>{t}</h3><dl>{rows.map(([n, k]) => <div key={n}><dt>{n}</dt><dd><kbd>{k}</kbd></dd></div>)}</dl></section>)}</div>
    </dialog>
  )
}

const read = (css: string, k: string) => css.match(new RegExp(`--${k}:\\s*([^;]+);`))?.[1].trim() ?? ''

export function LookPanel({ css, presets, onPictures, onSave, onClose }: { css: string; onPictures?: (files: File[]) => void; presets: Record<string, string>; onSave: (css: string) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(css)
  const [raw, setRaw] = useState(false)
  return (
    <div className="ui popover side-panel">
      <header><h2>Project look</h2><button className="icon" aria-label="Close" onClick={onClose}><X /></button></header>
      <p>Slides and designs in this project follow these. You can also ask the agent for a new look.</p>
      {onPictures && <AddPicture add={onPictures}>Take it from a picture</AddPicture>}
      <div className="presets">
        {Object.entries(presets).map(([n, p]) => (
          <button key={n} aria-pressed={p === css} style={{ background: read(p, 'bg'), color: read(p, 'fg'), borderRadius: `min(${read(p, 'radius')}, 12px)` }} onClick={() => onSave(p)}><i style={{ background: read(p, 'accent') }} />{n}</button>
        ))}
      </div>
      <div className="colors">
        {[['bg', 'Background'], ['surface', 'Surface'], ['fg', 'Text'], ['accent', 'Accent']].map(([k, label]) => /^#[\da-f]{6}$/i.test(read(draft, k)) && (
          <label key={k}><input type="color" value={read(draft, k)} onChange={(e) => setDraft(draft.replace(new RegExp(`(--${k}:\\s*)[^;]+`), `$1${e.target.value}`))} />{label}</label>
        ))}
      </div>
      <button className="link" onClick={() => setRaw(!raw)}>{raw ? 'Hide' : 'Edit'} design.css</button>
      {raw && <textarea spellCheck={false} aria-label="design.css" value={draft} onChange={(e) => setDraft(e.target.value)} />}
      {draft !== css && <button className="solid" onClick={() => onSave(draft)}>Save look</button>}
    </div>
  )
}

/** Agents read this much of the notes. See memory() in src/agent.ts. */
const MEMORY = 8000

/** What agents carry from one conversation to the next. In plain sight, and yours to change. */
export function NotesPanel({ project, notes, onSave, onClose }: { project: string; notes: string; onSave: (text: string) => Promise<boolean>; onClose: () => void }) {
  // What is not saved yet outlives the panel and the page. `from` is what it was written over.
  const key = `skitter-notes:${project}`
  const [draft, setDraft] = useState<{ text: string; from: string } | null>(() => JSON.parse(localStorage.getItem(key) ?? 'null'))
  const keep = (d: typeof draft) => (setDraft(d), d ? localStorage.setItem(key, JSON.stringify(d)) : localStorage.removeItem(key))
  const changed = !!draft && draft.text.trim() !== notes
  const over = (draft?.text ?? notes).trim().length - MEMORY
  const save = async () => {
    const sent = draft!.text
    if (await onSave(sent)) localStorage.removeItem(key), setDraft((d) => (d?.text === sent ? null : d && { ...d, from: sent.trim() }))
  }
  return (
    <div className="ui popover side-panel">
      <header><h2>Agent memory</h2><button className="icon" aria-label="Close" onClick={onClose}><X /></button></header>
      <p>Every agent reads this first. They add lasting decisions here, and you can write your own. It is the file notes.md in this project.</p>
      <textarea aria-label="Agent memory" value={draft?.text ?? notes} placeholder="- Slides are for first-year students&#10;- Use green for storage" onChange={(e) => keep(e.target.value === notes ? null : { text: e.target.value, from: draft?.from ?? notes })} />
      {over > 0 && <p className="bad">Agents read the first {MEMORY.toLocaleString()} characters. The last {over.toLocaleString()} {over === 1 ? 'is' : 'are'} kept, but not read.</p>}
      {changed && draft.from !== notes && <p className="bad">This changed while you typed. Saving puts your words in its place.</p>}
      {changed && <button className="solid" onClick={save}>Save</button>}
      {changed && <button className="link" onClick={() => keep(null)}>Discard my changes</button>}
    </div>
  )
}

export function CodePanel({ id, where, onSave, onClose }: { id: string; where: Where; onSave: (html: string) => void; onClose: () => void }) {
  const [src, setSrc] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  useEffect(() => {
    post<{ html: string }>('source', { ...where, id }).then((r) => r && (setSrc(r.html), setDraft(r.html)))
  }, [id, where])
  const save = () => (onSave(draft), setSrc(draft))
  return (
    <div className="ui popover side-panel wide">
      <header><h2>{id}.html</h2><button className="icon" aria-label="Close" onClick={onClose}><X /></button></header>
      <textarea spellCheck={false} aria-label="Frame code" disabled={src === null} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === 's' && (e.preventDefault(), save())} />
      <button className="solid" disabled={draft === src} onClick={save}>Save code</button>
    </div>
  )
}

export const lookOf = (items: Item[], arrows: Arrow[]): Look => {
  const all = [...items, ...arrows] as Look[]
  const out: Record<string, unknown> = {}
  for (const k of ['color', 'fill', 'dash', 'weight', 'clean', 'font', 'size', 'shape', 'line', 'start', 'end'] as const) {
    const first = all.find((i) => i[k] !== undefined)
    if (first) out[k] = first[k]
  }
  return out as Look
}

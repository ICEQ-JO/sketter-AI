import '@fontsource-variable/onest'
import '@fontsource-variable/geist-mono'
import '@fontsource-variable/shantell-sans'
import './style.css'
import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import { LayoutDashboard, StickyNote } from 'lucide-react'
import type { Doc, Item } from '../../src/types.ts'
import { Board, draw } from './board.tsx'
import { fly } from './fly.ts'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const SAMPLES: Record<string, string> = {
  'A web request': `direction down
you: You (person)
app: App server (green, tint)
hit: In cache? (diamond, orange, dither)
db: Postgres (cylinder, blue)
page: Your page (violet, hatch)
group Your servers (gray): app, hit, db
you > app: asks
app > hit
hit > page: yes (green)
hit > db: no (dashed red)`,
  Photosynthesis: `direction down
sun: Sunlight (ellipse, yellow, dither)
water: Water (round, blue)
light: Light reactions (hexagon, green)
calvin: Calvin cycle (round, green, hatch)
sugar: Sugar (round, orange, solid)
air: Carbon dioxide (cloud)
sun > light
water > light
light > calvin: ATP, NADPH
air > calvin
calvin > sugar`,
  'Ship it': `direction down
idea: Idea (cloud)
build: Build it
ok: Does it work? (diamond, violet, dither)
ship: Ship it (green, solid)
idea > build > ok
ok > ship: yes (green)
ok > build: no (dashed red)`,
}

function Writer() {
  const [text, setText] = useState(SAMPLES['A web request'])
  const [last, setLast] = useState<Doc>(() => draw(text))
  const [error, setError] = useState('')
  const put = (t: string) => {
    setText(t)
    try {
      const d = draw(t)
      if (!d.items.length) return setError('Nothing to draw yet')
      setLast(d)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <>
      <div className="picks" role="group" aria-label="Examples">{Object.keys(SAMPLES).map((k) => <button key={k} type="button" aria-pressed={text === SAMPLES[k]} onClick={() => put(SAMPLES[k])}>{k}</button>)}</div>
      <textarea value={text} onChange={(e) => put(e.target.value)} spellCheck={false} aria-label="Diagram text" aria-describedby="said" />
      <p id="said" className={error ? 'bad' : ''} role="status">{error || `${text.length} characters is all your agent writes`}</p>
      {createPortal(<Board doc={last} label="The drawing" />, $('drawn'))}
    </>
  )
}

const box = (id: string, title: string, x: number, y: number, w: number, h: number): Item => ({ id, type: 'image', title, x, y, w, h })
const HEAP: Doc = {
  items: [
    box('film', 'Launch film', 0, 40, 480, 270),
    box('kit', 'Press kit, PDF', 560, 0, 240, 310),
    box('tides', 'Tide machine, a live page', 880, 30, 560, 350),
    box('photo', 'Photo', 60, 400, 260, 256),
    { id: 'why', type: 'shape', title: '', text: 'Why did the alarm go off?', shape: 'diamond', fill: 'dither', color: 'orange', x: 400, y: 410, w: 300, h: 220 },
    { id: 'todo', type: 'note', title: '', text: 'Ask for the guidance listing next', x: 780, y: 460, w: 200, h: 150 },
    box('earth', 'Photo', 1060, 440, 230, 230),
    { id: 'end', type: 'shape', title: '', text: 'Home', shape: 'ellipse', fill: 'solid', color: 'green', x: 1350, y: 510, w: 130, h: 90 },
  ],
  arrows: [
    { id: 'h1', from: 'film', to: 'kit', line: 'curve' },
    { id: 'h2', from: 'film', to: 'photo', line: 'curve' },
    { id: 'h3', from: 'photo', to: 'why', line: 'curve' },
    { id: 'h4', from: 'why', to: 'todo', line: 'curve', label: 'check', color: 'red', dash: 'dashed' },
    { id: 'h5', from: 'kit', to: 'tides', line: 'curve' },
    { id: 'h6', from: 'tides', to: 'earth', line: 'curve' },
    { id: 'h7', from: 'earth', to: 'end', line: 'curve' },
  ],
}
const Named = ({ t, children }: { t: string; children: React.ReactNode }) => <><span className="tag">{t}</span><div className="body">{children}</div></>
// The same things, stacked for a phone.
const TALL: Record<string, [number, number]> = { film: [0, 0], kit: [540, 0], tides: [0, 370], photo: [600, 390], why: [0, 800], todo: [360, 830], earth: [610, 740], end: [650, 1020] }
const narrow = matchMedia('(max-width: 760px)')
function Heap() {
  const [thin, setThin] = useState(narrow.matches)
  useEffect(() => { const f = () => setThin(narrow.matches); narrow.addEventListener('change', f); return () => narrow.removeEventListener('change', f) }, [])
  const doc = useMemo(() => (thin ? { ...HEAP, items: HEAP.items.map((i) => ({ ...i, x: TALL[i.id][0], y: TALL[i.id][1] })) } : HEAP), [thin])
  return createPortal(
    <Board doc={doc} label="Things on a canvas" content={{
      film: <Named t="Launch film"><video src="launch.mp4" muted loop playsInline preload="none" data-near /></Named>,
      kit: <Named t="Press kit, PDF"><img src="presskit.webp" alt="Cover of the Apollo 11 press kit" loading="lazy" draggable={false} /></Named>,
      tides: <Named t="Tide machine, a live page"><iframe data-src="tides.html" title="Tide machine" sandbox="allow-scripts" tabIndex={-1} /></Named>,
      photo: <Named t="Photo"><img src="aldrin.webp" alt="An astronaut standing on the Moon" loading="lazy" draggable={false} /></Named>,
      earth: <Named t="Photo"><img src="earth.webp" alt="Earth from space" loading="lazy" draggable={false} /></Named>,
      todo: <p className="note">Ask for the guidance listing next</p>,
    }} />, $('heap'))
}

function Pointing() {
  const doc = useMemo(() => draw(`direction down
moon: The Moon pulls (hexagon, violet)
near: Water bulges (blue, dither)
spin: Earth turns
high: High tide (round, blue, solid)
low: Low tide (round, orange)
moon > near > spin
spin > high: 12 h 25 min
spin > low`), [])
  const [moved, setMoved] = useState<Record<string, string>>({})
  const [marks, setMarks] = useState<{ on: string; text: string }[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const lines = [...Object.values(moved), ...marks.map((m, n) => `  + mark-${n + 1} on ${m.on}: "${m.text}"`)]
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    if (draft.trim() && open) setMarks([...marks, { on: open, text: draft.trim() }])
    setOpen(null)
    setDraft('')
  }
  return (
    <>
      <pre className="hears" aria-live="polite">{lines.length ? `The user changed:\n${lines.join('\n')}` : 'Nothing changed yet.'}</pre>
      {open ? <form className="ask" onSubmit={save}><label htmlFor="mark">What should change on “{open}”?</label><div><input id="mark" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={60} placeholder="Make this one bigger" /><button className="solid" type="submit">Mark it</button></div></form>
        : <p className="fine">{lines.length} {lines.length === 1 ? 'change' : 'changes'}, {lines.join('\n').length} characters. No need to read the canvas again.</p>}
      {createPortal(<Board doc={doc} label="A diagram to edit" marks={Object.fromEntries(marks.map((m, n) => [m.on, n + 1]))} onMark={(i) => setOpen(i.id)} onMove={(i) => setMoved((m) => ({ ...m, [i.id]: `  ~ ${i.id}: moved to ${i.x},${i.y}` }))} />, $('marks'))}
    </>
  )
}

const LINKED: Doc = {
  items: [
    { id: 'plants', type: 'section', title: 'Plants, a canvas', color: 'green', x: 0, y: 0, w: 400, h: 560 },
    { id: 'animals', type: 'section', title: 'Animals, another canvas', color: 'blue', x: 480, y: 0, w: 400, h: 560 },
    { id: 'food', type: 'note', title: '', text: '', x: 40, y: 40, w: 320, h: 150 },
    { id: 'card', type: 'note', title: 'Link to the Animals canvas', text: '', x: 40, y: 240, w: 320, h: 280 },
    { id: 'it', type: 'note', title: '', text: '', x: 520, y: 40, w: 320, h: 180 },
    { id: 'zoo', type: 'note', title: '', text: '', x: 520, y: 290, w: 320, h: 150 },
  ],
  arrows: [],
}
/** Renaming one note, and what links to it. */
function Renaming() {
  const [name, setName] = useState('Cell')
  const said = name.trim() || 'Cell'
  const link = <span className="wl"><StickyNote aria-hidden />{said}</span>
  return (
    <>
      <div className="ask"><label htmlFor="name">Name of the note</label><div><input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={22} autoComplete="off" spellCheck={false} /></div></div>
      <div className="picks" role="group" aria-label="Names to try">{['Cell', 'Tiny factory', 'Building block'].map((n) => <button key={n} type="button" aria-pressed={name === n} onClick={() => setName(n)}>{n}</button>)}</div>
      <p className="fine">Each link says the new name, on both canvases. A link on its own becomes a small picture of where it leads. Your agent reads and writes the same links.</p>
      {createPortal(<Board doc={LINKED} label="Two canvases with links between them" content={{
        food: <p className="note">Plants make food inside every {link}</p>,
        zoo: <p className="note">Start the zoo tour with one {link}</p>,
        it: <div className="note it"><b>{said}</b>The smallest part of anything alive</div>,
        card: <div className="linkcard"><b><LayoutDashboard aria-hidden />Animals</b><div className="mini"><i>{said}</i><i>Zoo tour</i></div><small>Canvas, 2 things</small></div>,
      }} />, $('linked'))}
    </>
  )
}

// What Claude made from "Attention Is All You Need" with Explain it, in the order it came.
const PIECES = ['slow', 'weights', 'scale', 'heads', 'position', 'rate', 'results']
const SPOTS = ['pdf', ...PIECES].map((id, n) => ({ ...box(id, '', (n > 2 && n < 6 ? 5 - n : n % 3) * 420, Math.floor(n / 3) * 350, 360, 290), title: id === 'pdf' ? 'The paper' : `Piece ${n}` }))
const AWAY = box('away', 'While you were away', 840, 700, 360, 290)
/** One line to drag, from the paper alone to all that came out of it. */
function Replay() {
  const [n, setN] = useState(PIECES.length + 1)
  const doc = useMemo<Doc>(() => ({ items: [...SPOTS, AWAY], arrows: SPOTS.slice(1, n + 1).map((s, i) => ({ id: `p${i}`, from: SPOTS[i].id, to: s.id, line: 'curve' })) }), [n])
  const content = Object.fromEntries(SPOTS.map((s, i) => [s.id, <div className={`body piece ${i > n ? 'later' : ''}`} key={s.id}>{i ? <img src={`paper-${s.id}.webp`} alt="" loading="lazy" draggable={false} /> : <div className="sheet"><b>Attention Is All You Need</b><i /><i /><i /><i /><i /><small>PDF, 15 pages</small></div>}</div>]))
  return (
    <>
      <input type="range" min={0} max={PIECES.length + 1} value={n} onChange={(e) => setN(+e.target.value)} aria-label="Watch it being made" aria-valuetext={n > PIECES.length ? 'All of it' : `${n} of ${PIECES.length} pieces`} />
      <p className="fine">{n ? `${Math.min(n, PIECES.length)} of ${PIECES.length} pieces` : 'Only the paper'}. In Skitter each one is live: sliders move and choices answer.</p>
      {createPortal(<Board doc={doc} label="What came out of the paper" content={{ ...content, away: <div className={`news piece ${n > PIECES.length ? '' : 'later'}`}><b>While you were away</b><p>Come back later and Skitter shows what your agent added.</p><span>Added {PIECES.length} things</span></div> }} />, $('pieces'))}
    </>
  )
}

const STYLES = [['swiss', 'A garden poster'], ['deco', 'A railway poster'], ['riso', 'A flower print']]
/** The same request with three pictures. */
function Styles() {
  const [on, setOn] = useState('deco')
  return (
    <>
      <div className="posters" role="group" aria-label="Pictures">{STYLES.map(([id, name]) => <button key={id} type="button" aria-pressed={on === id} aria-label={name} onClick={() => setOn(id)}><img src={`style-${id}.webp`} alt="" loading="lazy" /></button>)}</div>
      <p className="fine">The same request each time: one slide about how bees find flowers. Claude made all three.</p>
      {createPortal(STYLES.map(([id, name]) => <img key={id} className={on === id ? 'on' : ''} src={`slide-${id}.webp`} alt={on === id ? `The slide in the style of ${name.toLowerCase()}` : ''} aria-hidden={on !== id} loading="lazy" />), $('styled'))}
    </>
  )
}

const JSON_CMD = '{ "mcpServers": { "skitter": { "command": "node", "args": ["/full/path/skitter/src/mcp.ts"] } } }'
const AGENTS: [string, string, string, string][] = [
  ['claude', 'Claude Code', 'Run this in the skitter folder', 'claude mcp add --scope user skitter -- node "$PWD/src/mcp.ts"'],
  ['codex', 'Codex', 'Run this in the skitter folder', 'codex mcp add skitter -- node "$PWD/src/mcp.ts"'],
  ['gemini', 'Gemini CLI', 'Run this in the skitter folder', 'gemini mcp add -s user skitter node "$PWD/src/mcp.ts"'],
  ['open', 'OpenCode', 'Run this in the skitter folder', 'opencode mcp add skitter --global -- node "$PWD/src/mcp.ts"'],
  ['cursor', 'Cursor', 'Put this in ~/.cursor/mcp.json', JSON_CMD],
  ['other', 'Any other', "Put this in the agent's MCP settings", JSON_CMD],
]
/** Agents on both sides of Skitter, so no arrow crosses a box. */
function around(doc: Doc): Doc {
  const at = (id: string): [number, number] => {
    const n = AGENTS.findIndex((a) => a[0] === id)
    return n < 0 ? [0, id === 'sk' ? 0 : 150] : [n < 3 ? -290 : 290, ((n % 3) - 1) * 110]
  }
  return { ...doc, items: doc.items.map((i) => ({ ...i, x: at(i.id)[0] - i.w / 2, y: at(i.id)[1] - i.h / 2 })) }
}
/** The same connection by hand, one agent at a time. */
function Agents() {
  const [on, setOn] = useState('claude')
  const [, name, where, cmd] = AGENTS.find((a) => a[0] === on)!
  const doc = useMemo(() => around(draw(`direction down
${AGENTS.map(([id, n]) => `${id}: ${n} (round${id === on ? ', orange, dither' : ''})`).join('\n')}
sk: Skitter (hexagon, green, solid)
you: You (person)
${AGENTS.map(([id]) => `${id} > sk${id === on ? ' (orange thick)' : ' (gray dashed)'}`).join('\n')}
sk > you`)), [on])
  return (
    <>
      <p>Or connect one yourself</p>
      <div className="picks" role="group" aria-label="Your agent">{AGENTS.map(([id, n]) => <button key={id} type="button" aria-pressed={id === on} onClick={() => setOn(id)}>{n}</button>)}</div>
      <p className="fine">{where}</p>
      <div className="code"><pre id="c3">{cmd}</pre><button type="button" data-copy="c3" aria-label={`Copy for ${name}`}>Copy</button></div>
      {createPortal(<Board doc={doc} label="Agents connected to Skitter" />, $('joined'))}
    </>
  )
}

createRoot($('editor')).render(<Writer />)
createRoot($('agents')).render(<Agents />)
createRoot($('renamer')).render(<Renaming />)
createRoot($('replay')).render(<Replay />)
createRoot($('styles')).render(<Styles />)
createRoot($('hears')).render(<Pointing />)
createRoot(document.createElement('div')).render(<Heap />)

document.querySelectorAll<HTMLElement>('#rows i').forEach((el) => (el.innerHTML = '<s></s>'.repeat(+el.dataset.n!)))
document.addEventListener('click', async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-copy]')
  if (!b) return
  const label = (b.dataset.label ??= b.textContent!)
  try {
    await navigator.clipboard.writeText($(b.dataset.copy!).innerText)
    b.textContent = 'Copied'
  } catch {
    getSelection()!.selectAllChildren($(b.dataset.copy!))
    b.textContent = 'Press Ctrl+C'
  }
  setTimeout(() => (b.textContent = label), 1800)
})
// Download starts the right file and flies to the steps for it. A Mac does not say which chip it has, so there you choose.
const ua = navigator.userAgent
const os = /Android|iPhone|iPad/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1) ? '' : /Windows/.test(ua) ? 'win' : /Mac/.test(ua) ? 'mac' : /Linux/.test(ua) ? 'linux' : ''
const mine = os && document.querySelector<HTMLElement>(`#gets [data-os="${os}"]`)
if (mine) {
  mine.parentElement!.prepend(mine)
  mine.querySelector('a')!.className = 'solid'
  document.querySelectorAll<HTMLElement>('[data-get]').forEach((a) => {
    a.textContent = `Download for ${mine.querySelector('b')!.textContent}`
    if (os !== 'mac') a.addEventListener('click', () => (location.href = mine.querySelector('a')!.href))
  })
}
const reel = $<HTMLVideoElement>('reel')
const play = () => ($('play').hidden = true, (reel.controls = true), reel.play().catch(() => ($('play').hidden = false)))
$('play').onclick = play
reel.onplay = () => ($('play').hidden = true)
reel.onended = () => (($('play').hidden = false), (reel.controls = false))
fly(play)

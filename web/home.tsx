import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, AtSign, ChevronDown, FileText, Globe, Link2, MapPin, MousePointerClick, Music, Presentation, Route, Workflow, MoreHorizontal, Moon, Plug, Plus, Search, X } from 'lucide-react'
import type { Mini, Tree } from '../src/types.ts'
import type { Info } from './App.tsx'
import { BrainPicker, brainNow } from './brain.tsx'
import { post, type Where } from './api.ts'
import { bounds, calm, type Rect } from './camera.ts'
import { Connect } from './connect.tsx'
import { AppMenu, Update } from './update.tsx'
import { SUN } from './mark.ts'
import { Print, Tile } from './dither.tsx'
import { Examples, Scene } from './scene.tsx'
import { Menu, type Action } from './panels.tsx'
import { ago, flipTheme, keys, pretty, slug, type Say } from './util.ts'

export function NewName({ label, value, button = 'Create', onName, onCancel }: { label: string; value?: string; button?: string; onName: (n: string) => void; onCancel?: () => void }) {
  return (
    <form className="newname" onSubmit={(e) => {
      e.preventDefault()
      const v = new FormData(e.currentTarget).get('name') as string
      if (slug(v)) onName(slug(v))
    }}>
      <input name="name" autoFocus defaultValue={value} maxLength={40} placeholder={label} aria-label={label} onFocus={(e) => e.target.select()} onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') onCancel?.()
      }} onBlur={(e) => !e.target.value && onCancel?.()} />
      <button className="solid">{button}</button>
    </form>
  )
}

/** How much each kind of thing helps you recognise a canvas. */
const TELLS: Partial<Record<Mini['t'], number>> = { html: 6, image: 6, youtube: 5, video: 4, web: 2, pdf: 1.5, docx: 1.5 }

/** A rectangle with some air around it, in the shape of the picture. */
const around = (r: Rect, by: number, ratio: number): Rect => {
  const w = Math.max(r.w + by * 2, (r.h + by * 2) * ratio)
  return { x: r.x + r.w / 2 - w / 2, y: r.y + r.h / 2 - w / ratio / 2, w, h: w / ratio }
}

/** What to show of a canvas: all of it, or on a big one the part you were in, or else the part that says the most. */
function frameOf(c: Pick<Card, 'project' | 'name' | 'mini' | 'count' | 'parts'>, ratio: number): Rect {
  const b = bounds(c.mini) ?? { x: 0, y: 0, w: 1600, h: 1000 }
  const pad = (r: Rect, by: number) => around(r, by, ratio)
  if (Math.max(b.w, b.h * ratio) < 3600 || (c.count <= 6 && Math.max(b.w, b.h * ratio) < 7000)) return pad(b, Math.max(40, b.w * 0.04))
  const v = JSON.parse(localStorage.getItem(`skitter-view:${c.project}/${c.name}`) ?? 'null') as { x: number; y: number; k: number } | null
  let was: Rect | null = null
  if (v && v.k > 0.14) {
    const w = Math.max(1500, Math.min(3600, innerWidth / v.k))
    const near = c.mini.filter((m) => m.x < v.x + w / 2 && m.x + m.w > v.x - w / 2 && m.y < v.y + w / ratio / 2 && m.y + m.h > v.y - w / ratio / 2)
    if (near.length > 2) was = { x: v.x - w / 2, y: v.y - w / ratio / 2, w, h: w / ratio }
  }
  // A crowd of boxes says no more than a handful, so boxes stop counting early.
  const says = (r: Rect) => {
    let [rich, plain] = [0, 0]
    for (const m of c.mini) if (m.x >= r.x && m.y >= r.y && m.x + m.w <= r.x + r.w && m.y + m.h <= r.y + r.h) TELLS[m.t] ? (rich += TELLS[m.t]! + (m.p ? 3 : 0)) : plain++
    return rich + Math.min(3, plain * 0.5)
  }
  const views = (c.parts.length ? c.parts : [b]).map((a) => pad({ x: a.x, y: a.y, w: Math.min(a.w, 2600), h: Math.min(a.h, 2600 / ratio) }, 90))
  // Where you were wins, unless another part is far easier to recognise.
  const best = views.reduce((a, r) => (says(r) > says(a) ? r : a))
  return was && says(was) + 4 >= says(best) ? was : best
}

const SIGN: Partial<Record<Mini['t'], typeof Globe>> = { x: AtSign, linkedin: AtSign, web: Globe, pdf: FileText, docx: FileText, file: FileText, audio: Music, embed: Link2 }

/** A canvas, or the part of it at `spot`, printed in dots, with whatever you would recognise it by on top: slides, pictures, pages, names. */
export function Thumb({ c, spot }: { c: Omit<Card, 'at' | 'last' | 'busy' | 'marks'>; spot?: Rect }) {
  const [w, h] = [240, 150]
  const r = useMemo(() => (spot ? around(spot, 0, w / h) : frameOf(c, w / h)), [c.mini, spot])
  const at = (m: Mini) => ({ left: `${((m.x - r.x) / r.w) * 100}%`, top: `${((m.y - r.y) / r.h) * 100}%`, width: `${(m.w / r.w) * 100}%`, height: `${(m.h / r.h) * 100}%` })
  const box = useRef<HTMLSpanElement>(null)
  const [px, setPx] = useState(0)
  useEffect(() => {
    const ro = new ResizeObserver(() => setPx(box.current?.clientWidth ?? 0))
    ro.observe(box.current!)
    return () => ro.disconnect()
  }, [])
  const k = px / r.w
  const inView = c.mini.filter((m) => m.x < r.x + r.w && m.x + m.w > r.x && m.y < r.y + r.h && m.y + m.h > r.y)
  // Live frames cost something, so only a few, and only where they are big enough to recognise.
  const live = inView.filter((m) => m.t === 'html' && m.id && m.w / r.w > 0.1).slice(0, 4)
  const file = (src: string) => (/^https?:/.test(src) ? src : `/files/${c.project}/${encodeURIComponent(src)}`)
  const signs = inView.filter((m) => SIGN[m.t] && m.w * k > 26 && m.h * k > 18)
  // Headings stay readable however small the canvas gets, as long as nothing sits to their right.
  const heads = inView.filter((m) => m.t === 'text' && m.s && m.h >= 40 && m.x >= r.x && (m.y + m.h - r.y) * k > 11 && (r.y + r.h - m.y - m.h) * k > 14 && k > 0.08).flatMap((m) => {
    const next = Math.min(r.x + r.w, ...inView.filter((o) => o !== m && o.x > m.x && o.y < m.y + m.h && o.y + o.h > m.y).map((o) => o.x))
    const room = (next - m.x) * k - 6
    return room > 60 ? [{ m, room }] : []
  })
  const named = inView.filter((m) => (m.t === 'shape' || m.t === 'note') && m.s && m.w * k > 58 && m.h * k > 17)
  const drawn = new Set<Mini>([...live, ...signs, ...heads.map((x) => x.m)])
  return (
    <span className="thumb" ref={box} style={{ aspectRatio: `${w} / ${h}` }} aria-hidden>
      <Print mini={inView.filter((m) => !drawn.has(m) && !(m.t === 'text' && (r.y + r.h - m.y - m.h) * k < 14))} lines={c.lines} r={r} w={w} h={h} />
      {inView.map((m, n) => {
        if (m.t === 'video' && m.src) return <video key={n} src={`${file(m.src)}#t=1`} preload="metadata" muted style={at(m)} />
        const pic = m.v ? `https://i.ytimg.com/vi/${m.v}/mqdefault.jpg` : m.t === 'image' && m.src ? file(m.src) : ''
        return pic && <img key={n} src={pic} alt="" loading="lazy" style={at(m)} />
      })}
      {signs.map((m, n) => { const Icon = SIGN[m.t]!; return <span key={n} className="sign" style={at(m)}><Icon />{m.w * k > 56 && <b>{m.s!.replace(/^Post by /, '')}</b>}{m.p && <img src={file(m.p)} alt="" loading="lazy" onError={(e) => e.currentTarget.remove()} />}</span> })}
      {named.map((m, n) => <span key={n} className="named" style={at(m)}><b>{m.s}</b></span>)}
      {heads.map(({ m, room }, n) => <b key={n} className="head" style={{ left: (m.x - r.x) * k, bottom: `${(1 - (m.y + m.h - r.y) / r.h) * 100}%`, maxWidth: room, fontSize: Math.max(10.5, Math.min(22, m.h * k * 0.72)) }}>{m.s}</b>)}
      {!!px && live.map((m) => <span key={m.id} style={{ ...at(m), background: c.look.bg }}><iframe src={`/frame/${c.project}/${c.name}/${m.id}`} title="" tabIndex={-1} loading="lazy" sandbox="allow-scripts" style={{ width: m.w, height: m.h, transform: `scale(${k})` }} /></span>)}
    </span>
  )
}

type Card = Tree[number]['canvases'][number] & { project: string; look: Tree[number]['look'] }
type Found = { project: string; canvas: string; id: string; text: string; type: string; area?: string }

/** What to make. Picking one shapes the request, so nobody has to know how to ask. */
const MAKE = [
  ['Diagram', 'How a web request travels from browser to database', 'Make it a diagram.', Workflow],
  ['Slides', 'Five slides on why sleep matters', 'Make it a slide deck, one idea per slide.', Presentation],
  ['Explainer', 'Binary search, with something I can click through', 'Make it an interactive explainer I can play with.', MousePointerClick],
  ['Study map', 'How photosynthesis works, for a first-year class', 'Make it a study map: one flow that ties it together, then the parts as cards in sections.', Route],
] as const

export function Home({ info, refresh, open, say }: { info: Info; refresh: () => void; open: (w: Where) => void; say: Say }) {
  const { tree } = info
  const [only, setOnly] = useState<string | null>(() => sessionStorage.getItem('skitter-project')) // one project, or all
  const [adding, setAdding] = useState(false)
  const [naming, setNaming] = useState<string | null>(null) // project, or project/canvas
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; actions: Action[] } | null>(null)
  const [connect, setConnect] = useState(false)
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Found[] | null>(null)
  const [idea, setIdea] = useState('')
  const [starting, setStarting] = useState(false)
  const [make, setMake] = useState<number | null>(null)
  const find = useRef<HTMLInputElement>(null)
  const say2 = useRef<HTMLTextAreaElement>(null)

  const projects = tree.toSorted((a, b) => Math.max(0, ...b.canvases.map((c) => c.at)) - Math.max(0, ...a.canvases.map((c) => c.at)))
  const shown = only && tree.some((t) => t.project === only) ? only : null
  const cards: Card[] = projects.filter((t) => !shown || t.project === shown).flatMap((t) => t.canvases.map((c) => ({ ...c, project: t.project, look: t.look }))).sort((a, b) => b.at - a.at)
  const [target, setTarget] = useState('')
  const into = shown ?? (target || projects[0]?.project || 'my-canvases')
  const show = (p: string | null) => (setOnly(p), setQ(''), p ? sessionStorage.setItem('skitter-project', p) : sessionStorage.removeItem('skitter-project'))

  useEffect(() => {
    if (q.trim().length < 2) return setFound(null)
    let gone = false
    const t = setTimeout(() => fetch(`/api/search?q=${encodeURIComponent(q)}`).then((r) => r.json()).then((r) => !gone && setFound(r.found), () => {}), 120)
    return () => ((gone = true), clearTimeout(t))
  }, [q])
  // Work goes on while you are here, so the page stays true.
  useEffect(() => {
    const t = setInterval(() => !document.hidden && refresh(), 5000)
    const on = (e: KeyboardEvent) => {
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !(e.target as Element).closest('input, textarea, select'))) e.preventDefault(), find.current?.focus()
    }
    addEventListener('keydown', on)
    return () => (clearInterval(t), removeEventListener('keydown', on))
  }, [refresh])

  const free = (project: string, want: string) => {
    const taken = new Set(tree.find((t) => t.project === project)?.canvases.map((c) => c.name))
    let name = want
    for (let n = 2; taken.has(name); n++) name = `${want}-${n}`
    return name
  }
  const blank = (project: string) => open({ project, canvas: free(project, 'untitled') })
  /** Say what you want, and land on a canvas where it is already being made. */
  const start = async () => {
    const text = idea.trim()
    if (!text || starting) return
    setStarting(true)
    const words = slug(text.replace(/^(please\s+)?(draw|make|create|explain|map|show|build|design|help me)\s+(me\s+)?(a|an|the|how|with)?\s*/i, '')).split('-').slice(0, 5).join('-')
    const w = { project: into, canvas: free(into, words || 'untitled') }
    const flight = new Promise((done) => setTimeout(done, calm() ? 0 : 900))
    if (await post('create', w)) {
      const r = await post<{ chat: string }>('chat', { ...w, text: make === null ? text : `${text}\n\n${MAKE[make][2]}`, ...brainNow() })
      if (r) sessionStorage.setItem('skitter-chat', r.chat)
      await flight
      location.hash = `${w.project}/${w.canvas}`
    }
    setStarting(false)
  }
  const trash = async (project: string, canvas?: string) => {
    const r = await post<{ token: string }>('trash', { project, canvas: canvas ?? tree.find((t) => t.project === project)?.canvases[0]?.name, whole: !canvas })
    if (!r) return
    refresh()
    say(`${pretty(canvas ?? project)} moved to the trash`, { name: 'Undo', run: async () => (await post('restore', { token: r.token, project, canvas })) && refresh() })
  }
  const rename = async (project: string, canvas: string | undefined, to: string) => {
    setNaming(null)
    if (to === (canvas ?? project) || !(await post('rename', { project, canvas, to }))) return
    if (!canvas && only === project) show(to)
    refresh()
  }
  const more = (e: React.MouseEvent, project: string, canvas?: string) => {
    const r = e.currentTarget.getBoundingClientRect()
    setMenu({ at: { x: r.left, y: r.bottom + 4 }, actions: [
      { name: 'Rename', run: () => setNaming(canvas ? `${project}/${canvas}` : project) },
      { name: canvas ? 'Delete canvas' : 'Delete project', off: !canvas && !tree.find((t) => t.project === project)?.canvases.length, line: true, run: () => trash(project, canvas) },
    ] })
  }
  const goto = (id: string) => () => sessionStorage.setItem('skitter-goto', id)
  const facts = (c: Card) => <>{!shown && <><Tile name={c.project} />{pretty(c.project)}, </>}{!c.count ? (shown ? 'Empty' : 'empty') : shown ? ago(c.at).replace(/^./, (x) => x.toUpperCase()) : ago(c.at).toLowerCase()}{!!c.marks && <em title="Marks waiting for the agent"><MapPin />{c.marks}</em>}</>
  const renaming = (c: Card) => <NewName label="Canvas name" value={pretty(c.name)} button="Rename" onCancel={() => setNaming(null)} onName={(n) => rename(c.project, c.name, n)} />
  const card = (c: Card) => {
    const id = `${c.project}/${c.name}`
    return (
      <li key={id}>
        <a href={`#${id}`} aria-label={`Open ${pretty(c.name)}`}><Thumb c={c} />{c.busy && <span className="working">Agent at work</span>}</a>
        {naming === id ? renaming(c) : (
          <div>
            <p><b>{pretty(c.name)}</b><span>{facts(c)}</span></p>
            <button className="icon" aria-label={`More for ${pretty(c.name)}`} onClick={(e) => more(e, c.project, c.name)}><MoreHorizontal /></button>
          </div>
        )}
      </li>
    )
  }
  const groups = found && Object.entries(Object.groupBy(found, (f) => `${f.project}/${f.canvas}`)) as [string, Found[]][] | null
  const [typing, setTyping] = useState(false)

  return (
    <main className={`home ${starting ? 'going' : ''}`}>
      <i className="grab" aria-hidden />
      <header className="head-bar">
        <h1><Mark />Skitter</h1>
        <label className="find"><Search aria-hidden /><input ref={find} value={q} placeholder="Search" aria-label="Search everything" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => {
          if (e.key === 'Escape') setQ(''), e.currentTarget.blur()
          if (e.key === 'Enter') document.querySelector<HTMLElement>('.results li a')?.click()
        }} />{q ? <button className="icon" aria-label="Clear search" onClick={() => setQ('')}><X /></button> : <kbd>{keys('Ctrl K')}</kbd>}</label>
        <Update short />
        <button aria-label="Connect an agent" onClick={() => setConnect(true)}><Plug /><span>Connect an agent</span></button>
        <button className="icon" title="Light or dark" aria-label="Light or dark" onClick={flipTheme}><Moon /></button>
        <AppMenu />
      </header>

      {groups ? (
        <section className="results">
          <h2>{found!.length ? `“${q}”` : `Nothing says “${q}”`}</h2>
          {groups.map(([id, list]) => (
            <div key={id}>
              <h3><a href={`#${id}`}>{pretty(id.split('/')[1])}</a><span>{pretty(id.split('/')[0])}</span></h3>
              <ul>{list.map((f) => <li key={f.id}><a href={`#${id}`} onClick={() => sessionStorage.setItem('skitter-goto', f.id)}><span>{f.text}</span>{f.area && <small>{f.area}</small>}</a></li>)}</ul>
            </div>
          ))}
        </section>
      ) : (
        <>
          <section className={`hero ${cards.length ? '' : 'alone'}`}>
            <Scene up={typing || !!idea} go={starting} />
            <h2>What are we making?</h2>
            <p>{info.chat ? 'Describe it, and watch it get drawn on a canvas.' : 'Install Claude Code, Codex or OpenCode to make things by asking.'}</p>
            {info.chat && (
              <form onSubmit={(e) => (e.preventDefault(), start())} onFocus={() => setTyping(true)} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setTyping(false)}>
                <div className="ask">
                  {!idea && <Examples list={make === null ? MAKE.map((m) => m[1]) : [MAKE[make][1]]} />}
                  <textarea ref={say2} rows={1} value={idea} disabled={starting} aria-label="What to make" onChange={(e) => setIdea(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && (e.preventDefault(), start())} />
                </div>
                <div className="how">
                  {!shown && projects.length > 1 && <label className="into" title="The project it goes in"><Tile name={into} /><select aria-label="Project" value={into} onChange={(e) => setTarget(e.target.value)}>{projects.map((t) => <option key={t.project} value={t.project}>{pretty(t.project)}</option>)}</select><ChevronDown aria-hidden /></label>}
                  <BrainPicker />
                  <button className="send word" disabled={!idea.trim() || starting}>{starting ? 'On the way' : 'Make it'}<ArrowUp /></button>
                </div>
              </form>
            )}
            <div className="make" role="group" aria-label="Ways to start">
              {info.chat && MAKE.map(([n, , , Icon], k) => <button type="button" key={n} aria-pressed={make === k} onClick={() => (setMake(make === k ? null : k), say2.current?.focus())}><Icon />{n}</button>)}
              <button type="button" onClick={() => blank(into)}><Plus />Blank canvas</button>
            </div>
          </section>

          {!!tree.length && (
            <section className="shelf">
              <header>
                <h2>Your canvases</h2>
                <nav aria-label="Projects">
                  <button aria-current={!shown || undefined} onClick={() => show(null)}>All</button>
                  {projects.map((t) => naming === t.project ? <NewName key={t.project} label="Project name" value={pretty(t.project)} button="Rename" onCancel={() => setNaming(null)} onName={(n) => rename(t.project, undefined, n)} /> : (
                    <span key={t.project}>
                      <button aria-current={shown === t.project || undefined} onClick={() => show(t.project)}><Tile name={t.project} />{pretty(t.project)}</button>
                      {shown === t.project && <button className="icon" aria-label={`More for ${pretty(t.project)}`} onClick={(e) => more(e, t.project)}><MoreHorizontal /></button>}
                    </span>
                  ))}
                  {adding ? <NewName label="Project name" onCancel={() => setAdding(false)} onName={(n) => (setAdding(false), open({ project: n, canvas: 'main' }))} /> : <button className="icon" title="New project" aria-label="New project" onClick={() => setAdding(true)}><Plus /></button>}
                </nav>
              </header>
              <ul className="cards">{cards.map(card)}</ul>
            </section>
          )}
        </>
      )}
      {menu && <Menu {...menu} onClose={() => setMenu(null)} />}
      {connect && <Connect mcp={info.mcp} env={info.mcpEnv} dir={info.dir} brains={info.brains} onClose={() => setConnect(false)} />}
    </main>
  )
}

export const Mark = () => <svg className="mark" viewBox="0 0 32 32" shapeRendering="crispEdges" aria-hidden><path d={SUN} /></svg>

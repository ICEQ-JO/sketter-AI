import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, MapPin, MoreHorizontal, Moon, Plug, Plus, Search, X, ChevronRight, ArrowRight } from 'lucide-react'
import type { Mini, Tree } from '../src/types.ts'
import type { Info } from './App.tsx'
import { BrainPicker, brainNow } from './brain.tsx'
import { post, type Where } from './api.ts'
import { bounds, type Rect } from './camera.ts'
import { Connect } from './connect.tsx'
import { AppMenu, Update } from './update.tsx'
import { Dunes, Haze, Print, Tile } from './dither.tsx'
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

/** What to show of a canvas: all of it, or on a big one the part you were in. */
function frameOf(c: Card, ratio: number): Rect {
  const b = bounds(c.mini) ?? { x: 0, y: 0, w: 1600, h: 1000 }
  const pad = (r: Rect, by: number): Rect => {
    const w = Math.max(r.w + by * 2, (r.h + by * 2) * ratio)
    return { x: r.x + r.w / 2 - w / 2, y: r.y + r.h / 2 - w / ratio / 2, w, h: w / ratio }
  }
  if (Math.max(b.w, b.h * ratio) < 3600) return pad(b, Math.max(40, b.w * 0.04))
  const v = JSON.parse(localStorage.getItem(`skitter-view:${c.project}/${c.name}`) ?? 'null') as { x: number; y: number; k: number } | null
  if (v && v.k > 0.14) {
    const w = Math.max(1500, Math.min(3600, innerWidth / v.k))
    const near = c.mini.filter((m) => m.x < v.x + w / 2 && m.x + m.w > v.x - w / 2 && m.y < v.y + w / ratio / 2 && m.y + m.h > v.y - w / ratio / 2)
    if (near.length > 2) return { x: v.x - w / 2, y: v.y - w / ratio / 2, w, h: w / ratio }
  }
  const a = c.parts[0] ?? b
  return pad({ x: a.x, y: a.y, w: Math.min(a.w, 3400), h: Math.min(a.h, 3400 / ratio) }, 80)
}

/** A canvas printed in dots, with its real slides, pictures and video covers on top. */
function Thumb({ c, wide = false }: { c: Card; wide?: boolean }) {
  const [w, h] = wide ? [360, 216] : [240, 150]
  const r = useMemo(() => frameOf(c, w / h), [c.mini, wide])
  const at = (m: Mini) => ({ left: `${((m.x - r.x) / r.w) * 100}%`, top: `${((m.y - r.y) / r.h) * 100}%`, width: `${(m.w / r.w) * 100}%`, height: `${(m.h / r.h) * 100}%` })
  const inView = c.mini.filter((m) => m.x < r.x + r.w && m.x + m.w > r.x && m.y < r.y + r.h && m.y + m.h > r.y)
  // Live frames cost something, so only a few, and only where they are big enough to recognise.
  const live = inView.filter((m) => m.t === 'html' && m.id && m.w / r.w > 0.1).slice(0, 4)
  const box = useRef<HTMLSpanElement>(null)
  const [px, setPx] = useState(0)
  useEffect(() => {
    const ro = new ResizeObserver(() => setPx(box.current?.clientWidth ?? 0))
    ro.observe(box.current!)
    return () => ro.disconnect()
  }, [])
  return (
    <span className="thumb" ref={box} style={{ aspectRatio: `${w} / ${h}` }} aria-hidden>
      <Print mini={inView.filter((m) => !live.includes(m))} lines={c.lines} r={r} w={w} h={h} />
      {inView.map((m, n) => {
        const pic = m.v ? `https://i.ytimg.com/vi/${m.v}/mqdefault.jpg` : m.src ? (/^https?:/.test(m.src) ? m.src : `/files/${c.project}/${encodeURIComponent(m.src)}`) : ''
        return pic && <img key={n} src={pic} alt="" loading="lazy" style={at(m)} />
      })}
      {!!px && live.map((m) => <span key={m.id} style={{ ...at(m), background: c.look.bg }}><iframe src={`/frame/${c.project}/${c.name}/${m.id}`} title="" tabIndex={-1} loading="lazy" sandbox="allow-scripts" style={{ width: m.w, height: m.h, transform: `scale(${px / r.w})` }} /></span>)}
    </span>
  )
}

type Card = Tree[number]['canvases'][number] & { project: string; look: Tree[number]['look'] }
type Found = { project: string; canvas: string; id: string; text: string; type: string; area?: string }

/** What to make. Picking one shapes the request, so nobody has to know how to ask. */
const MAKE = [
  ['Diagram', 'How a web request travels from browser to database', 'Make it a diagram.'],
  ['Slides', 'Five slides on why sleep matters', 'Make it a slide deck, one idea per slide.'],
  ['Explainer', 'Binary search, with something I can click through', 'Make it an interactive explainer I can play with.'],
  ['Study map', 'How photosynthesis works, for a first-year class', 'Make it a study map: one flow that ties it together, then the parts as cards in sections.'],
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
    if (await post('create', w)) {
      const r = await post<{ chat: string }>('chat', { ...w, text: make === null ? text : `${text}\n\n${MAKE[make][2]}`, ...brainNow() })
      if (r) sessionStorage.setItem('skitter-chat', r.chat)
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
  const size = tree.reduce((n, t) => n + t.canvases.length, 0)
  const [folds, setFolds] = useState<Record<string, boolean>>(() => JSON.parse(localStorage.getItem('skitter-folds') ?? '{}'))
  const isOpen = (p: string) => folds[p] ?? (size <= 16 || p === shown || p === projects[0]?.project)
  const fold = (p: string) => { const f = { ...folds, [p]: !isOpen(p) }; setFolds(f); localStorage.setItem('skitter-folds', JSON.stringify(f)) }
  const goto = (id: string) => () => sessionStorage.setItem('skitter-goto', id)
  const facts = (c: Card) => <>{!shown && <><Tile name={c.project} />{pretty(c.project)}, </>}{c.count ? ago(c.at).toLowerCase() : 'empty'}{!!c.marks && <em title="Marks waiting for the agent"><MapPin />{c.marks}</em>}</>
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
  const [first, ...rest] = cards
  const lead = !!first?.count && cards.length > 1 && !shown
  const groups = found && Object.entries(Object.groupBy(found, (f) => `${f.project}/${f.canvas}`)) as [string, Found[]][] | null

  return (
    <main className="home">
      <nav className="rail" aria-label="Projects">
        <header><h1><Mark />Skitter</h1><button className="icon" title="Light or dark" aria-label="Light or dark" onClick={flipTheme}><Moon /></button><AppMenu /></header>
        <button className="solid" onClick={() => blank(into)}><Plus />New canvas</button>
        <label className="find"><Search aria-hidden /><input ref={find} value={q} placeholder="Search everything" aria-label="Search everything" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => {
          if (e.key === 'Escape') setQ(''), e.currentTarget.blur()
          if (e.key === 'Enter') document.querySelector<HTMLElement>('.results li a')?.click()
        }} />{q ? <button className="icon" aria-label="Clear search" onClick={() => setQ('')}><X /></button> : <kbd>{keys('Ctrl K')}</kbd>}</label>
        <div className="tree">
          <button className="all" aria-current={!shown && !q ? true : undefined} onClick={() => show(null)}>Home</button>
          {projects.map((t) => (
            <section key={t.project}>
              <h2 aria-current={shown === t.project || undefined}>
                <button className="fold" aria-label={`${isOpen(t.project) ? 'Fold' : 'Unfold'} ${pretty(t.project)}`} aria-expanded={isOpen(t.project)} onClick={() => fold(t.project)}><Tile name={t.project} /><ChevronRight /></button>
                <button onClick={() => show(t.project)}><span>{pretty(t.project)}</span></button>
                <button className="icon" title={`New canvas in ${pretty(t.project)}`} aria-label={`New canvas in ${pretty(t.project)}`} onClick={() => blank(t.project)}><Plus /></button>
              </h2>
              {isOpen(t.project) && <ul>{t.canvases.toSorted((a, b) => b.at - a.at).map((c) => <li key={c.name}><a href={`#${t.project}/${c.name}`}><span>{pretty(c.name)}</span>{c.busy ? <i className="live" title="Agent at work" /> : !!c.marks && <em title="Marks waiting for the agent"><MapPin />{c.marks}</em>}</a></li>)}</ul>}
            </section>
          ))}
          {adding ? <NewName label="Project name" onCancel={() => setAdding(false)} onName={(n) => (setAdding(false), open({ project: n, canvas: 'main' }))} /> : <button className="add" onClick={() => setAdding(true)}><Plus />New project</button>}
        </div>
        <Haze />
        <footer><Update /><button onClick={() => setConnect(true)}><Plug /><span>Connect an agent</span></button></footer>
      </nav>

      <div className="desk">
        <i className="grab" aria-hidden />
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
            <section className={`begin ${shown ? 'in-project' : ''}`}>
              <Dunes className="at-home" sun />
              {shown ? (
                <div className="project">
                  <Tile name={shown} />
                  {naming === shown ? <NewName label="Project name" value={pretty(shown)} button="Rename" onCancel={() => setNaming(null)} onName={(n) => rename(shown, undefined, n)} />
                    : <><h2>{pretty(shown)}</h2><button className="icon" aria-label={`More for ${pretty(shown)}`} onClick={(e) => more(e, shown)}><MoreHorizontal /></button></>}
                </div>
              ) : <h2>What are we making?</h2>}
              <form onSubmit={(e) => (e.preventDefault(), start())}>
                <textarea ref={say2} rows={2} value={idea} disabled={!info.chat || starting} aria-label="What to make" placeholder={info.chat ? MAKE[make ?? 3][1] : 'To start with a prompt, install Claude Code, Codex or OpenCode and sign in. You can still draw by hand.'}
                  onChange={(e) => setIdea(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && (e.preventDefault(), start())} />
                <div>
                  {info.chat && <div className="make" role="group" aria-label="Kind">{MAKE.map(([n], k) => <button type="button" key={n} aria-pressed={make === k} onClick={() => (setMake(make === k ? null : k), say2.current?.focus())}>{n}</button>)}</div>}
                  <BrainPicker />
                  <button className="send word" disabled={!idea.trim() || starting}>{starting ? 'Starting' : 'Start'}<ArrowUp /></button>
                </div>
              </form>
              {!shown && projects.length > 1 && <label className="into">Goes in <select aria-label="Project" value={into} onChange={(e) => setTarget(e.target.value)}>{projects.map((t) => <option key={t.project} value={t.project}>{pretty(t.project)}</option>)}</select></label>}
            </section>
            {lead && (
              <section className="lead">
                <a href={`#${first.project}/${first.name}`} aria-label={`Open ${pretty(first.name)}`}><Thumb c={first} wide />{first.busy && <span className="working">Agent at work</span>}</a>
                <div>
                  {naming === `${first.project}/${first.name}` ? renaming(first) : <header><h2>{pretty(first.name)}</h2><button className="icon" aria-label={`More for ${pretty(first.name)}`} onClick={(e) => more(e, first.project, first.name)}><MoreHorizontal /></button></header>}
                  <p>{facts(first)}</p>
                  {!!first.parts.length && <ol>{first.parts.slice(0, 7).map((x) => <li key={x.id}><a href={`#${first.project}/${first.name}`} onClick={goto(x.id)}>{x.name}<ArrowRight /></a></li>)}</ol>}
                  {first.last && <blockquote><b>You last asked</b>{first.last}</blockquote>}
                </div>
              </section>
            )}
            {!!(lead ? rest : cards).length && (
              <section>
                <h2 className="ruled">{shown ? 'Canvases' : lead ? 'Earlier' : 'Your canvases'}</h2>
                <ul className="cards">{(lead ? rest : cards).map(card)}</ul>
              </section>
            )}
          </>
        )}
      </div>
      {menu && <Menu {...menu} onClose={() => setMenu(null)} />}
      {connect && <Connect mcp={info.mcp} env={info.mcpEnv} dir={info.dir} brains={info.brains} onClose={() => setConnect(false)} />}
    </main>
  )
}

export const Mark = () => <svg className="mark" viewBox="0 0 28 20" aria-hidden><path d="M2 14.5C5 6 7.5 2.5 9 4.5s-1.500 10 1 11 4.500-10 6.500-9.500-.5 7.500 2 8S23 8 26 5" /></svg>

import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, ChevronDown, FileUp, MapPin, MousePointerClick, Presentation, Route, Workflow, MoreHorizontal, Moon, Plug, Plus, Search, X } from 'lucide-react'
import type { Sketch, Tree } from '../src/types.ts'
import type { Info } from './App.tsx'
import { BrainPicker, brainNow } from './brain.tsx'
import { slug } from '../src/names.ts'
import { AddPicture, Pics, usePictures } from './pictures.tsx'
import { openSent, post, upload, type Where } from './api.ts'
import { Book, SendDialog } from './book.tsx'
import { calm } from './camera.ts'
import { Connect } from './connect.tsx'
import { AppMenu, Update } from './update.tsx'
import { SUN } from './mark.ts'
import { Tile } from './dither.tsx'
import { Thumb } from './thumb.tsx'
import { Examples, Scene } from './scene.tsx'
import { Menu, type Action } from './panels.tsx'
import { ago, flipTheme, keys, pretty, type Say } from './util.ts'

export function NewName({ label, value, button = 'Create', onName, onCancel }: { label: string; value?: string; button?: string; onName: (n: string) => void; onCancel?: () => void }) {
  return (
    <form className="newname" onSubmit={(e) => {
      e.preventDefault()
      const v = new FormData(e.currentTarget).get('name') as string
      if (slug(v)) return onName(slug(v))
      const input = e.currentTarget.elements.namedItem('name') as HTMLInputElement
      input.setCustomValidity('Use at least one letter or number.')
      input.reportValidity()
    }}>
      <input name="name" dir="auto" onInput={(e) => e.currentTarget.setCustomValidity('')} autoFocus defaultValue={value} maxLength={40} placeholder={label} aria-label={label} onFocus={(e) => e.target.select()} onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') onCancel?.()
      }} onBlur={(e) => !e.target.value && onCancel?.()} />
      <button className="solid">{button}</button>
    </form>
  )
}

type Card = Sketch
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
  const pics = usePictures()
  const [starting, setStarting] = useState(false)
  const [make, setMake] = useState<number | null>(null)
  const [sending, setSending] = useState(false)
  const [over, setOver] = useState(false) // a file is held over the page
  const fileIn = useRef<HTMLInputElement>(null)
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
    const given = (await post('create', w)) && (await pics.send(w))
    if (given) {
      const r = await post<{ chat: string }>('chat', { ...w, text: make === null ? text : `${text}\n\n${MAKE[make][2]}`, pics: given, ...brainNow() })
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
  /** A sent canvas opens as it is. Anything else starts a new canvas, which asks what to make of it. */
  const take = async (all: File[]) => {
    const { sent, rest: files } = await openSent(all)
    if (sent) refresh()
    if (!files.length) return void (sent && (location.hash = `${sent.project}/${sent.canvas}`))
    const w = { project: into, canvas: free(into, slug(files[0].name.replace(/\.[^.]+$/, '')).slice(0, 40) || 'untitled') }
    if (!(await post('create', w))) return
    for (const [n, f] of files.entries()) await upload(w, f, { x: n * 760, y: 0 })
    location.hash = `${w.project}/${w.canvas}`
  }
  const goto = (id: string) => () => sessionStorage.setItem('skitter-goto', id)
  const facts = (c: Card) => <>{!shown && <><Tile name={c.project} />{pretty(c.project)}, </>}{c.broken ? <em title={c.broken}>needs repair</em> : !c.count ? (shown ? 'Empty' : 'empty') : shown ? ago(c.at).replace(/^./, (x) => x.toUpperCase()) : ago(c.at).toLowerCase()}{!!c.marks && <em title="Marks waiting for the agent"><MapPin />{c.marks}</em>}</>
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
    <main className={`home ${starting ? 'going' : ''} ${over ? 'waiting' : ''}`} onDragOver={(e) => e.dataTransfer.types.includes('Files') && (e.preventDefault(), setOver(true))} onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)} onDrop={(e) => e.dataTransfer.files.length && (e.preventDefault(), setOver(false), void take([...e.dataTransfer.files]))}>
      <input ref={fileIn} type="file" multiple hidden onChange={(e) => (void take([...e.target.files!]), (e.target.value = ''))} />
      {over && <div className="drop-here"><h2>Drop it to start</h2><p>A PDF, a document, pictures, or a canvas someone sent you</p></div>}
      <i className="grab" aria-hidden />
      <header className="head-bar">
        <h1><Mark />Skitter</h1>
        <label className="find"><Search aria-hidden /><input ref={find} dir="auto" value={q} placeholder="Search" aria-label="Search everything" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => {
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
              <ul>{list.map((f) => <li key={f.id}><a href={`#${id}`} onClick={() => sessionStorage.setItem('skitter-goto', f.id)}><span dir="auto">{f.text}</span>{f.area && <small>{f.area}</small>}</a></li>)}</ul>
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
              <form {...pics.box} onSubmit={(e) => (e.preventDefault(), start())} onFocus={() => setTyping(true)} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setTyping(false)}>
                <div className="ask">
                  {!idea && <Examples list={pics.list.length ? ['A landing page in this style', 'Slides that look like this', 'Rebuild this, so I can change it'] : make === null ? MAKE.map((m) => m[1]) : [MAKE[make][1]]} />}
                  <textarea ref={say2} dir="auto" rows={1} value={idea} disabled={starting} aria-label="What to make" onChange={(e) => setIdea(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && (e.preventDefault(), start())} />
                </div>
                <Pics p={pics} />
                <div className="how">
                  <AddPicture add={pics.add} />
                  {!shown && projects.length > 1 && <label className="into" title="The project it goes in"><Tile name={into} /><select aria-label="Project" value={into} onChange={(e) => setTarget(e.target.value)}>{projects.map((t) => <option key={t.project} value={t.project}>{pretty(t.project)}</option>)}</select><ChevronDown aria-hidden /></label>}
                  <BrainPicker />
                  <button className="send word" disabled={!idea.trim() || starting}>{starting ? 'On the way' : 'Make it'}<ArrowUp /></button>
                </div>
              </form>
            )}
            <div className="make" role="group" aria-label="Ways to start">
              {info.chat && MAKE.map(([n, , , Icon], k) => <button type="button" key={n} aria-pressed={make === k} onClick={() => (setMake(make === k ? null : k), say2.current?.focus())}><Icon />{n}</button>)}
              <button type="button" onClick={() => blank(into)}><Plus />Blank canvas</button>
              <button type="button" onClick={() => fileIn.current!.click()}><FileUp />Open a file</button>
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
              {shown ? <Book key={shown} t={tree.find((t) => t.project === shown)!} say={say} refresh={refresh} onSend={() => setSending(true)} more={(c) => naming === `${c.project}/${c.name}` ? renaming(c) : <button className="icon" aria-label={`More for ${pretty(c.name)}`} onClick={(e) => more(e, c.project, c.name)}><MoreHorizontal /></button>} /> : <ul className="cards">{cards.map(card)}</ul>}
            </section>
          )}
        </>
      )}
      {menu && <Menu {...menu} onClose={() => setMenu(null)} />}
      {sending && shown && <SendDialog project={shown} book={1} onClose={() => setSending(false)} />}
      {connect && <Connect mcp={info.mcp} env={info.mcpEnv} dir={info.dir} brains={info.brains} onClose={() => setConnect(false)} />}
    </main>
  )
}

export const Mark = () => <svg className="mark" viewBox="0 0 32 32" shapeRendering="crispEdges" aria-hidden><path d={SUN} /></svg>

import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ExternalLink, FileText } from 'lucide-react'
import type { Item } from '../src/types.ts'
import { post, type Where } from './api.ts'
import { Ink, Shape } from './shapes.tsx'

const fileUrl = (w: Where, src: string) => (/^https?:/.test(src) ? src : `/files/${w.project}/${encodeURIComponent(src)}`)

/** Loads the new version behind the old one, so edits never flash white. */
function Frame({ item, where, v }: { item: Item; where: Where; v: string }) {
  const url = `/frame/${where.project}/${where.canvas}/${item.id}?v=${v}`
  const [shown, setShown] = useState(url)
  const both = shown === url ? [url] : [shown, url]
  return both.map((u) => (
    <iframe
      key={u} src={u} title={item.title || item.id} data-frame={item.id} data-current={u === url || undefined}
      sandbox="allow-scripts" allow="fullscreen" style={{ zIndex: u === shown ? 1 : 0 }}
      onLoad={() => u === url && setTimeout(() => setShown(url), 120)}
    />
  ))
}

function Pdf({ url, width }: { url: string; width: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let gone = false
    let close = () => {}
    ;(async () => {
      const lib = await import('pdfjs-dist')
      lib.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
      const task = lib.getDocument({ url })
      close = () => void task.destroy()
      const pdf = await task.promise
      if (gone || !box.current) return close()
      box.current.replaceChildren()
      const seen = new IntersectionObserver((es) => {
        for (const e of es) {
          if (!e.isIntersecting) continue
          seen.unobserve(e.target)
          const canvas = e.target as HTMLCanvasElement
          pdf.getPage(+canvas.dataset.page!).then((page) => {
            const scale = (width / page.getViewport({ scale: 1 }).width) * Math.min(2, devicePixelRatio * 1.5)
            const viewport = page.getViewport({ scale })
            canvas.width = viewport.width
            canvas.height = viewport.height
            return page.render({ canvas, viewport }).promise
          }).catch(() => {})
        }
      }, { rootMargin: '400px' })
      const first = (await pdf.getPage(1)).getViewport({ scale: 1 })
      for (let n = 1; n <= pdf.numPages; n++) {
        const c = document.createElement('canvas')
        c.dataset.page = String(n)
        c.style.aspectRatio = `${first.width} / ${first.height}`
        c.setAttribute('aria-label', `Page ${n} of ${pdf.numPages}`)
        box.current.append(c)
        seen.observe(c)
      }
    })().catch(() => !gone && setError(true))
    return () => ((gone = true), close())
  }, [url, width])
  return error ? <p className="quiet">This PDF could not be opened.</p> : <div className="pdf" ref={box}><p className="quiet">Opening the PDF…</p></div>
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
  return <iframe ref={ref} src="/viewer.html" title={title} sandbox="allow-scripts allow-popups" />
}

function Web({ item }: { item: Item }) {
  const m = item.meta ?? {}
  const [broken, setBroken] = useState(false)
  if (m.live) return <iframe src={item.src} title={item.title} sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerPolicy="no-referrer" />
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
function Words({ item, where, editing, onDone }: { item: Item; where: Where; editing: boolean; onDone: (text: string | null) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const shape = item.type === 'shape'
  const grow = 1 / (PAD[item.shape ?? ''] ?? 1)
  const extra = item.shape === 'person' ? 110 : item.shape === 'cylinder' ? 44 : 20
  useLayoutEffect(() => {
    if (!editing) return
    ref.current!.focus()
    getSelection()?.selectAllChildren(ref.current!)
  }, [editing])
  useEffect(() => {
    const el = ref.current!
    const ro = new ResizeObserver(() => {
      const [w, h] = [el.offsetWidth, el.offsetHeight]
      if (!w) return
      if (shape) {
        const need = Math.round(h * grow + extra)
        if (item.text !== undefined && h > 40 && need > item.h + 2) post('measure', { ...where, id: item.id, h: need }, true)
      } else if (item.type === 'text' ? Math.abs(w - item.w) > 2 || Math.abs(h - item.h) > 2 : item.auto && Math.abs(h - item.h) > 3) post('measure', { ...where, id: item.id, h, ...(item.type === 'text' && { w }) }, true)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [item.auto, item.h, item.w, item.id, item.text, item.type, shape, grow, extra, where])
  const font = item.font ?? (shape ? (item.clean ? 'clean' : 'hand') : 'clean')
  const size = item.size ?? (item.card ? 19 : shape ? 22 : item.type === 'note' ? 20 : 52)
  const box = (
    <div
      // A fresh element per text keeps React and contentEditable from fighting.
      key={`${item.text}${editing}`} ref={ref} className={`${shape ? 'label' : item.type} ${item.card ? 'card' : ''} ${font}`} style={{ fontSize: size }} role={editing ? 'textbox' : undefined} aria-label={editing ? 'Text' : undefined}
      contentEditable={editing ? 'plaintext-only' : undefined} suppressContentEditableWarning spellCheck={editing}
      onBlur={() => editing && onDone(ref.current!.innerText.replace(/\n$/, '').trim())}
      onKeyDown={(e) => {
        if (!editing || (e.key === 'Tab' && shape)) return // Tab goes on to the next box
        e.stopPropagation()
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) e.preventDefault(), e.currentTarget.blur()
      }}
    >
      {item.card && !editing && item.text?.includes('\n') ? <><b>{item.text.slice(0, item.text.indexOf('\n'))}</b><span>{item.text.slice(item.text.indexOf('\n') + 1)}</span></> : item.text}
    </div>
  )
  return shape ? <><Shape i={item} /><div className={`words in-${item.shape ?? 'round'} ${item.fill === 'solid' ? 'on-solid' : ''}`}>{box}</div></> : box
}

function Body({ item, where, v, editing, onDone }: { item: Item; where: Where; v: string; editing: boolean; onDone: (t: string | null) => void }) {
  const src = item.src ?? ''
  switch (item.type) {
    case 'html': return <Frame item={item} where={where} v={v} />
    case 'ink': return <Ink i={item} />
    case 'section': return null
    case 'shape':
    case 'note':
    case 'text': return <Words item={item} where={where} editing={editing} onDone={onDone} />
    case 'image': return <img className="media" src={fileUrl(where, src)} alt={item.title} draggable={false} referrerPolicy="no-referrer" />
    case 'video': return <video className="media" src={fileUrl(where, src)} controls preload="metadata" />
    case 'audio': return <audio className="media" src={fileUrl(where, src)} controls preload="metadata" />
    case 'pdf': return <Pdf url={fileUrl(where, src)} width={item.w} />
    case 'docx': return <Docx url={fileUrl(where, src)} title={item.title} />
    case 'web': return <Web item={item} />
    case 'file': return item.text ? <pre className="plain">{item.text}</pre> : <a className="filecard" href={fileUrl(where, src)} download><FileText aria-hidden /> {item.title}</a>
    case 'youtube': return <iframe src={src} title={item.title} allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" />
    default: return <iframe src={src} title={item.title} data-embed={item.id} allow="fullscreen; encrypted-media" sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation" referrerPolicy="strict-origin-when-cross-origin" />
  }
}

function Tag({ item, editing, onDone }: { item: Item; editing: boolean; onDone: (t: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!editing) return
    ref.current!.focus()
    getSelection()?.selectAllChildren(ref.current!)
  }, [editing])
  return (
    <div className="tag" key={`${item.title}${editing}`} ref={ref} contentEditable={editing ? 'plaintext-only' : undefined} suppressContentEditableWarning role={editing ? 'textbox' : undefined} aria-label={editing ? 'Section name' : undefined}
      onBlur={() => editing && onDone(ref.current!.innerText.trim())}
      onKeyDown={(e) => {
        if (!editing) return
        e.stopPropagation()
        if (e.key === 'Enter' || e.key === 'Escape') e.preventDefault(), e.currentTarget.blur()
      }}
    >{item.title || (item.type === 'section' ? 'Section' : item.id)}</div>
  )
}

type Props = { item: Item; where: Where; v: string; cls: string; n?: number; inside: boolean; editing: boolean; onDone: (id: string, text: string | null) => void }

export const DRAWN = new Set(['shape', 'ink', 'note', 'text', 'section'])

export const ItemView = memo(function ItemView({ item, where, v, cls, n = 0, inside, editing, onDone }: Props) {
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
      {(!light || item.type === 'section') && <Tag item={item} editing={editing && item.type === 'section'} onDone={(t) => onDone(item.id, t)} />}
      {item.type === 'section' && ['t', 'r', 'b', 'l'].map((s) => <i key={s} className={`edge ${s}`} />)}
      <div className="body">{(near || light) && <Body item={item} where={where} v={v} editing={editing} onDone={(t) => onDone(item.id, t)} />}</div>
      {!inside && !editing && item.type !== 'section' && <div className="shield" />}
    </div>
  )
}, (a, b) => a.v === b.v && a.cls === b.cls && a.inside === b.inside && a.editing === b.editing && a.onDone === b.onDone && a.n === b.n && (a.item === b.item || JSON.stringify(a.item) === JSON.stringify(b.item)))

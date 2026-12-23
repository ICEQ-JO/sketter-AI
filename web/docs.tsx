// What uploaded files look like on the canvas: Markdown, tables, code and PDF pages.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { seconds, WIKI } from '../src/wiki.ts'
import { Markdown } from './md.tsx'

/** Words with their [[links]] and web addresses made followable. */
export function rich(text: string): ReactNode[] {
  return text.split(/(\[\[[^[\]\n]+\]\]|https?:\/\/[^\s<>"')\]]*[^\s<>"')\].,;:!?])/).map((p, i) => {
    if (i % 2 === 0) return p
    if (p.startsWith('[[')) {
      const [to, label] = p.slice(2, -2).split('|')
      return <span key={i} className="wl" role="link" data-wl={to.trim()}>{label ?? to}</span>
    }
    return <span key={i} className="wl" role="link" data-href={p}>{p.replace(/^https?:\/\/(www\.)?/, '')}</span>
  })
}
export const hasLinks = (s: string) => new RegExp(WIKI.source).test(s) || /https?:\/\//.test(s)

function rows(text: string, sep: string): string[][] {
  const out: string[][] = [[]]
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) c === '"' ? (text[i + 1] === '"' ? ((cell += '"'), i++) : (quoted = false)) : (cell += c)
    else if (c === '"' && !cell) quoted = true
    else if (c === sep || c === '\n') out.at(-1)!.push(cell), (cell = ''), c === '\n' && out.push([])
    else if (c !== '\r') cell += c
  }
  out.at(-1)!.push(cell)
  return out.filter((r) => r.some((x) => x.trim()))
}

const WORDS = 'abstract and as async await bool break case catch char class const continue def default defer delete do double elif else enum except export extends false final finally float fn for from func function go if impl implements import in int interface is lambda let long match mod mut new nil none not null or package pass pub public private raise return self static struct super switch this throw trait true try type typeof undefined use var void while with yield SELECT FROM WHERE INSERT UPDATE DELETE CREATE TABLE JOIN ORDER GROUP BY LIMIT AND OR NOT NULL'
const KEY = new Set(WORDS.split(' '))

/** Just enough colour to read by: comments, strings, numbers and keywords. */
function code(text: string, hash: boolean): ReactNode[] {
  const comment = hash ? '#[^\\n]*' : '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/|--\\s[^\\n]*'
  return text.split(new RegExp(`(${comment}|"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`|\\b\\d[\\d_.]*\\b|\\b[A-Za-z_]\\w*\\b)`)).map((p, i) => {
    if (i % 2 === 0) return p
    const kind = /^["'`]/.test(p) ? 's' : /^\d/.test(p) ? 'n' : /^[A-Za-z_]/.test(p) ? (KEY.has(p) ? 'k' : '') : 'c'
    return kind ? <i key={i} className={`hl-${kind}`}>{p}</i> : p
  })
}

export function TextFile({ name, text }: { name: string; text: string }) {
  const ext = name.split('.').pop()!.toLowerCase()
  if (ext === 'md' || ext === 'markdown') return <div className="plain read"><Markdown>{text}</Markdown></div>
  if (ext === 'csv' || ext === 'tsv') {
    const [head = [], ...body] = rows(text, ext === 'tsv' ? '\t' : ',')
    return <div className="plain sheet"><table><thead><tr>{head.map((c, i) => <th key={i}>{c}</th>)}</tr></thead><tbody>{body.slice(0, 2000).map((r, k) => <tr key={k}>{r.map((c, i) => <td key={i}>{rich(c)}</td>)}</tr>)}</tbody></table></div>
  }
  if (ext === 'txt' || ext === 'log') return <pre className="plain">{rich(text)}</pre>
  return <pre className="plain">{code(text, /^(py|rb|sh|ya?ml|toml)$/.test(ext))}</pre>
}

/** Scroll or seek to the page or moment a link pointed at. */
export type Spot = { id: string; at: string; n: number }
let spot: Spot | null = null
const waiting = new Set<(s: Spot) => void>()
export const goSpot = (id: string, at: string) => {
  spot = { id, at, n: Date.now() }
  waiting.forEach((f) => f(spot!))
}
export function useSpot(id: string) {
  const [s, set] = useState(spot?.id === id && Date.now() - spot.n < 5000 ? spot : null)
  useEffect(() => {
    const on = (x: Spot) => x.id === id && set(x)
    waiting.add(on)
    return () => void waiting.delete(on)
  }, [id])
  return s
}

export function Video({ id, src, audio }: { id: string; src: string; audio?: boolean }) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null)
  const at = useSpot(id)
  useEffect(() => {
    if (at && ref.current) ref.current.currentTime = seconds(at.at)
  }, [at])
  const Tag = audio ? 'audio' : 'video'
  return <Tag ref={ref} className="media" src={src} controls preload="metadata" />
}

export function Pdf({ id, url, width }: { id: string; url: string; width: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [error, setError] = useState(false)
  const [pages, setPages] = useState(0)
  const at = useSpot(id)
  useEffect(() => {
    let gone = false
    let close = () => {}
    ;(async () => {
      const lib = await import('pdfjs-dist')
      lib.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
      const task = lib.getDocument({ url })
      close = () => void task.destroy()
      const pdf: PDFDocumentProxy = await task.promise
      if (gone || !box.current) return close()
      box.current.replaceChildren()
      const show = (n: number) => box.current?.children[n - 1]?.scrollIntoView({ block: 'nearest' })
      const draw = async (holder: HTMLElement) => {
        const page = await pdf.getPage(+holder.dataset.page!)
        const fit = width / page.getViewport({ scale: 1 }).width
        const canvas = document.createElement('canvas')
        const sharp = page.getViewport({ scale: fit * Math.min(2, devicePixelRatio * 1.5) })
        canvas.width = sharp.width
        canvas.height = sharp.height
        const viewport = page.getViewport({ scale: fit })
        holder.style.aspectRatio = `${viewport.width} / ${viewport.height}`
        holder.style.setProperty('--total-scale-factor', String(fit))
        holder.style.setProperty('--scale-factor', String(fit))
        const words = document.createElement('div')
        words.className = 'textLayer'
        holder.replaceChildren(canvas, words)
        await page.render({ canvas, viewport: sharp }).promise
        await new lib.TextLayer({ textContentSource: page.streamTextContent(), container: words, viewport }).render()
        for (const a of await page.getAnnotations()) {
          if (a.subtype !== 'Link' || !(a.url || a.dest)) continue
          const [[x1, y1], [x2, y2]] = [viewport.convertToViewportPoint(a.rect[0], a.rect[1]), viewport.convertToViewportPoint(a.rect[2], a.rect[3])]
          const link = document.createElement('a')
          link.className = 'pdf-link'
          Object.assign(link.style, { left: `${(Math.min(x1, x2) / viewport.width) * 100}%`, top: `${(Math.min(y1, y2) / viewport.height) * 100}%`, width: `${(Math.abs(x2 - x1) / viewport.width) * 100}%`, height: `${(Math.abs(y2 - y1) / viewport.height) * 100}%` })
          if (a.url && /^(https?|mailto):/i.test(a.url)) Object.assign(link, { href: a.url, target: '_blank', rel: 'noreferrer' })
          else if (a.dest) {
            link.href = '#'
            link.onclick = async (e) => {
              e.preventDefault()
              const dest = typeof a.dest === 'string' ? await pdf.getDestination(a.dest) : a.dest
              if (dest) show((await pdf.getPageIndex(dest[0])) + 1)
            }
          } else continue
          holder.append(link)
        }
      }
      const seen = new IntersectionObserver((es) => {
        for (const e of es) {
          if (!e.isIntersecting) continue
          seen.unobserve(e.target)
          draw(e.target as HTMLElement).catch(() => {})
        }
      }, { rootMargin: '400px' })
      const first = (await pdf.getPage(1)).getViewport({ scale: 1 })
      for (let n = 1; n <= pdf.numPages; n++) {
        const holder = document.createElement('div')
        holder.className = 'page'
        holder.dataset.page = String(n)
        holder.style.aspectRatio = `${first.width} / ${first.height}`
        holder.setAttribute('aria-label', `Page ${n} of ${pdf.numPages}`)
        box.current.append(holder)
        seen.observe(holder)
      }
      setPages(pdf.numPages)
    })().catch(() => !gone && setError(true))
    return () => ((gone = true), close())
  }, [url, width])
  useEffect(() => {
    const page = at && box.current?.querySelector<HTMLElement>(`[data-page="${at.at.slice(1)}"]`)
    if (page) box.current!.scrollTop = page.offsetTop - box.current!.offsetTop
  }, [at, pages])
  return error ? <p className="quiet">This PDF could not be opened.</p> : <div className="pdf" ref={box}><p className="quiet">Opening the PDF…</p></div>
}

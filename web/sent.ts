// A canvas inside a file. Everything the app would ask the server is answered from the page itself, and nothing is saved.
import { arriving } from '../src/live.ts'
import { FRAME_CSP, page } from '../src/page.ts'
import type { Pack } from '../src/send.ts'
import type { Push, State } from '../src/types.ts'

const text = document.getElementById('skitter-pack')?.textContent
export const PACK: Pack | null = text ? JSON.parse(text) : null

const urls = new Map<string, string>()
export function packed(src: string) {
  const f = PACK?.files[src]
  if (!f) return ''
  if (!urls.has(src)) urls.set(src, URL.createObjectURL(new Blob([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], { type: f.type })))
  return urls.get(src)!
}
const sheet = (canvas: string) => PACK!.sheets.find((s) => s.name === canvas)
/** The page of a frame. The server would send the same one, with the same limits. */
export function framePage(canvas: string, id: string) {
  const s = sheet(canvas)
  if (!s) return ''
  return page(s.html[id] ?? '', { ...PACK!.frame, design: PACK!.design, began: { ...s.lives[id], got: arriving(s, s.lives, id) }, head: `<meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}">` })
}

if (PACK) {
  const state = (canvas: string): State => {
    const { items, arrows, html } = sheet(canvas)!
    return { project: PACK.project, canvas, rev: 1, doc: { items, arrows }, v: Object.fromEntries(Object.keys(html).map((id) => [id, '1'])), design: PACK.design, notes: '', canUndo: false, canRedo: false, log: [], chats: [], versions: [] }
  }
  const answer = (action: string, q: URLSearchParams): unknown => {
    const s = sheet(q.get('canvas') ?? '')
    if (action === 'tree') return { tree: [PACK.tree], chat: false, brains: [], presets: {}, mcp: [], mcpEnv: {}, dir: '' }
    if (action === 'links') return { back: {}, out: s?.leads ?? {} }
    if (action === 'resolve') return { to: s?.leads[q.get('to') ?? ''] ?? null }
    if (action === 'search') return { found: [] }
    return { ok: true, ids: [], peek: null, link: null }
  }
  const real = window.fetch
  window.fetch = (input, init) => {
    const [path, q] = String(input).split('?')
    return path.startsWith('/api/') ? Promise.resolve(Response.json(answer(path.slice(5), new URLSearchParams(q)))) : real(input, init)
  }
  window.EventSource = class {
    static CLOSED = 2
    readyState = 1
    onmessage: ((e: { data: string }) => void) | null = null
    constructor(url: string) {
      const canvas = new URLSearchParams(url.split('?')[1]).get('canvas') ?? ''
      const say = (p: Push) => this.onmessage?.({ data: JSON.stringify(p) })
      setTimeout(() => sheet(canvas) && (say({ lives: sheet(canvas)!.lives, from: '' }), say({ state: state(canvas), by: 'user', touched: [] })))
    }
    close() { this.onmessage = null }
    addEventListener() {}
  } as unknown as typeof EventSource
}

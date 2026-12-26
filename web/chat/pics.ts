// Pictures for the agent: made small in the browser, sent with progress, kept as names in the draft.
import type { Where } from '../api.ts'
import { changed, draftOf, setDraft } from './store.ts'

export const isPicture = (f: File) => /^image\/(png|jpe?g|webp|gif|bmp|avif)$/.test(f.type)
export const picUrl = (w: Where, name: string) => `/pics/${encodeURIComponent(w.project)}/${encodeURIComponent(w.canvas)}/${encodeURIComponent(name)}`
const LONG = 1568
const MAX = 10 * 1024 * 1024

export async function shrink(f: File): Promise<Blob> {
  if (f.type === 'image/gif') return f // drawing it again would stop it moving
  const img = await createImageBitmap(f).catch(() => null)
  if (!img) throw new Error('This picture cannot be read.')
  const k = Math.min(1, LONG / Math.max(img.width, img.height))
  if (k === 1 && /png|jpeg|webp/.test(f.type) && f.size < 1.5e6) return f
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.width * k))
  c.height = Math.max(1, Math.round(img.height * k))
  const g = c.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, 0, 0, c.width, c.height)
  const as = (type: string, q?: number) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This picture cannot be read.'))), type, q))
  // Screenshots of text stay sharp as png. Photos would be far bigger that way.
  if (f.type === 'image/png') {
    const png = await as('image/png')
    if (png.size < 1.5e6) return png
  }
  g.globalCompositeOperation = 'destination-over'
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  return as('image/jpeg', 0.88)
}

/** Keeps it with the canvas, for the chat only. Its name there. */
export const put = (w: Where, body: Blob, moved?: (part: number) => void) => new Promise<string>((ok, no) => {
  if (body.size > MAX) throw new Error('This picture is over 10 MB.')
  const x = new XMLHttpRequest()
  x.open('POST', `/api/chat-picture?${new URLSearchParams(w)}`)
  x.setRequestHeader('content-type', body.type)
  x.setRequestHeader('x-skitter', '1')
  x.upload.onprogress = (e) => e.lengthComputable && moved?.(e.loaded / e.total)
  x.onload = () => {
    let j: { name?: string; error?: string } = {}
    try {
      j = JSON.parse(x.responseText)
    } catch {}
    x.status === 200 && j.name ? ok(j.name) : no(new Error(j.error ?? 'Could not add the picture.'))
  }
  x.onerror = () => no(new Error('Cannot reach Skitter.'))
  x.send(body)
})

export type Upload = { id: number; key: string; name: string; url: string; done: number; error?: string }
export const uploads: Upload[] = []
let n = 0
export function drop(u: Upload) {
  const i = uploads.indexOf(u)
  if (i < 0) return
  uploads.splice(i, 1)
  URL.revokeObjectURL(u.url)
  changed()
}

export async function addPicture(w: Where, key: string, f: File) {
  const u: Upload = { id: ++n, key, name: f.name || 'picture', url: URL.createObjectURL(f), done: 0 }
  uploads.push(u)
  changed()
  try {
    const name = await put(w, await shrink(f), (part) => ((u.done = part), changed()))
    if (!uploads.includes(u)) return // taken out while it was on its way
    setDraft(key, { pics: [...draftOf(key).pics, name] })
    drop(u)
  } catch (e) {
    u.error = (e as Error).message
    changed()
  }
}

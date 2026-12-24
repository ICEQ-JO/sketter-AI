import { useRef, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { attach, onError, type Where } from './api.ts'

type Pic = { file: File; url: string }
const MOST = 6
const SIDE = 1600 // more than any agent looks at, and it costs tokens

/** One tap, instead of finding words for a look. */
export const STYLE = ['Use this style', 'Take the look of this project from this picture: its colors, type, shapes and mood. Put it in design.css first, then bring what is on the canvas in line with it. If the canvas is empty, show the look in one frame.']
export const FROM_PICTURE = [STYLE, ['Rebuild it here', 'Rebuild what this picture shows here, as real things I can move and change.'], ['Explain it', 'Explain what this picture shows, on the canvas, beside what is there.']]

/** Any picture the browser can open, small enough to look at, in a format every agent reads. */
async function ready(f: File): Promise<File> {
  const img = new Image()
  const url = URL.createObjectURL(f)
  try {
    img.src = url
    await img.decode()
    const [w, h] = [img.naturalWidth || SIDE, img.naturalHeight || SIDE]
    const k = Math.min(1, SIDE / Math.max(w, h))
    if (k === 1 && f.size < 2e6 && /^image\/(png|jpeg|webp)$/.test(f.type)) return f
    const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) })
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    const blob = await new Promise<Blob | null>((yes) => c.toBlob(yes, 'image/webp', 0.9))
    return new File([blob!], `${f.name.replace(/\.[^.]*$/, '') || 'picture'}.${blob!.type.split('/')[1]}`, { type: blob!.type })
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Pictures that go with the next message. They reach the project only when it is sent. */
export function usePictures() {
  const [list, setList] = useState<Pic[]>([])
  const add = async (files: File[]) => {
    const got: Pic[] = []
    for (const f of files) {
      if (!f.type.startsWith('image/')) { onError('Only pictures go with a message. Put other files on the canvas.'); continue }
      const file = await ready(f).catch(() => onError(`Could not open ${f.name}. Try a PNG or JPEG.`))
      if (file) got.push({ file, url: URL.createObjectURL(file) })
    }
    setList((l) => {
      if (l.length + got.length > MOST) onError(`${MOST} pictures fit in one message.`)
      return [...l, ...got].slice(0, MOST)
    })
  }
  const drop = (p: Pic) => (URL.revokeObjectURL(p.url), setList((l) => l.filter((x) => x !== p)))
  /** Their names in the project, or null when one did not arrive. */
  const send = async (w: Where) => {
    const names = await Promise.all(list.map((p) => attach(w, p.file)))
    return names.every((n) => n !== null) ? (names as string[]) : null
  }
  /** For the box they are pasted into or dropped on. */
  const box = {
    onPaste: (e: React.ClipboardEvent) => { const f = [...e.clipboardData.files]; if (f.length) e.preventDefault(), void add(f) },
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(), e.stopPropagation() },
    onDrop: (e: React.DragEvent) => { if (e.dataTransfer.files.length) e.preventDefault(), e.stopPropagation(), void add([...e.dataTransfer.files]) },
  }
  return { list, add, drop, send, box, clear: () => (list.forEach((p) => URL.revokeObjectURL(p.url)), setList([])) }
}
export type Pictures = ReturnType<typeof usePictures>

export const Pics = ({ p }: { p: Pictures }) => !!p.list.length && (
  <div className="pics">{p.list.map((x, n) => <span key={x.url}><img src={x.url} alt={x.file.name} /><button type="button" className="icon" aria-label={`Remove picture ${n + 1}`} onClick={() => p.drop(x)}><X /></button></span>)}</div>
)

export function AddPicture({ p, children }: { p: Pictures; children?: React.ReactNode }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" className={children ? '' : 'icon'} title="Add a picture: a style to follow, or something to work from" aria-label="Add a picture" onClick={() => input.current!.click()}><ImagePlus />{children}</button>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => (void p.add([...e.target.files!]), (e.target.value = ''))} />
    </>
  )
}

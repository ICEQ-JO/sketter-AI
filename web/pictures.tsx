// Pictures on the first page, where there is no canvas yet to keep them with.
import { useRef, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { onError, type Where } from './api.ts'
import { isPicture, put, shrink } from './chat/pics.ts'

type Pic = { body: Blob; name: string; url: string }
const MOST = 6

/** They reach the project only when the message is sent. */
export function usePictures() {
  const [list, setList] = useState<Pic[]>([])
  const add = async (files: File[]) => {
    const got: Pic[] = []
    for (const f of files) {
      if (!isPicture(f)) { onError('Only pictures go with a message. Put other files on the canvas.'); continue }
      const body = await shrink(f).catch(() => onError(`Could not open ${f.name}. Try a PNG or JPEG.`))
      if (body) got.push({ body, name: f.name, url: URL.createObjectURL(body) })
    }
    setList((l) => {
      if (l.length + got.length > MOST) onError(`${MOST} pictures fit in one message.`)
      return [...l, ...got].slice(0, MOST)
    })
  }
  const drop = (p: Pic) => (URL.revokeObjectURL(p.url), setList((l) => l.filter((x) => x !== p)))
  /** Their names with the canvas, or null when one did not arrive. */
  const send = (w: Where) => Promise.all(list.map((p) => put(w, p.body))).catch((e) => (onError(e.message), null))
  /** For the box they are pasted into or dropped on. */
  const box = {
    onPaste: (e: React.ClipboardEvent) => { const f = [...e.clipboardData.files]; if (f.length) e.preventDefault(), void add(f) },
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(), e.stopPropagation() },
    onDrop: (e: React.DragEvent) => { if (e.dataTransfer.files.length) e.preventDefault(), e.stopPropagation(), void add([...e.dataTransfer.files]) },
  }
  return { list, add, drop, send, box }
}

export const Pics = ({ p }: { p: ReturnType<typeof usePictures> }) => !!p.list.length && (
  <div className="pics">{p.list.map((x, n) => <span key={x.url}><img src={x.url} alt={x.name} /><button type="button" className="icon" aria-label={`Remove picture ${n + 1}`} onClick={() => p.drop(x)}><X /></button></span>)}</div>
)

export function AddPicture({ add, children }: { add: (files: File[]) => void; children?: React.ReactNode }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" className={children ? '' : 'icon'} title="Add a picture: a style to follow, or something to work from" aria-label="Add a picture" onClick={() => input.current!.click()}><ImagePlus />{children}</button>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => (add([...e.target.files!]), (e.target.value = ''))} />
    </>
  )
}

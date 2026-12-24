// What an agent is writing right now, shown on the canvas before it is finished.
import { drawing, frameOf } from './agent.ts'
import type { Board } from './store.ts'
import type { Arrow, Draft, Item } from './types.ts'

/** Reads JSON that stops in the middle: closes what is open and drops what cannot be read yet. */
export function partial(s: string): any {
  let [str, esc] = [false, false]
  const open: string[] = []
  for (const c of s) {
    if (str) esc ? (esc = false) : c === '\\' ? (esc = true) : c === '"' && (str = false)
    else if (c === '"') str = true
    else if (c === '{' || c === '[') open.push(c === '{' ? '}' : ']')
    else if (c === '}' || c === ']') open.pop()
  }
  if (str) s = `${s.replace(esc ? /\\$/ : /\\u[\da-f]{0,3}$/i, '')}"`
  const end = open.reverse().join('')
  for (let n = 0; n < 6; n++) {
    try {
      return JSON.parse(s + end)
    } catch {
      const less = s.replace(/(,\s*|:\s*|(?<=[{,]\s*)"(?:[^"\\]|\\.)*"|[\w.+-]+)\s*$/, '')
      if (less === s) return
      s = less
    }
  }
}

const ready = (html: string) => {
  // Scripts wait until the whole frame is there, and so does a tag that is half written.
  const cut = html.replace(/<script[\s\S]*$/i, '').replace(/<[^>]*$/, '')
  return /<style/i.test(cut) && !/<\/style>/i.test(cut) ? '' : cut
}

/** The items a tool call will make, as far as it has been written. Places are the ones they will really get. */
export function draft(b: Board, tool: string, json: string): Omit<Draft, 'chat'> | null {
  const d = partial(json)
  if (!d || typeof d !== 'object' || (d.canvas && d.canvas !== b.name)) return null
  try {
    if (tool === 'diagram' && typeof d.text === 'string') {
      const whole = d.text.slice(0, d.text.lastIndexOf('\n') + 1)
      if (!whole.trim()) return null
      const ops = drawing(b, whole.replace(/\{[^{}]*$/, '$&\n}'), d)
      return {
        items: ops.flatMap((o) => (o.op === 'add' ? [{ title: '', ...o.item } as Item] : [])), html: {},
        arrows: ops.flatMap((o, n) => (o.op === 'arrow' ? [{ ...o.arrow, id: `draft-${n}` } as Arrow] : [])),
      }
    }
    if (tool === 'write' && Array.isArray(d.items)) {
      const items: Item[] = []
      const html: Record<string, string> = {}
      for (const i of d.items) {
        if (!i || (typeof i.html !== 'string' && typeof i.text !== 'string')) continue
        const item = frameOf(b, i, items)
        items.push(item)
        if (typeof i.html === 'string') html[item.id] = ready(i.html)
      }
      const code = d.items.filter((i: any) => /<script/i.test(i?.html ?? '')).map((i: any) => i.id ?? '')
      return items.length ? { items, html, arrows: [], code } : null
    }
  } catch { /* not enough of it yet */ }
  return null
}

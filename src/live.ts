// Arrows carry values. A frame saves what the person set in it and sends values out; arrows bring them to other frames, and to {name} in notes.
import type { Arrow, Doc } from './types.ts'

export type Vals = Record<string, unknown>
/** set: what the person chose in its controls. kept: what its script saved. out: everything it sends along its arrows. */
export type Live = { set: Vals; kept: Vals; out: Vals }
export type Lives = Record<string, Live>

const NAME = /^\p{L}[\p{L}\p{M}\p{N}_-]{0,39}$/u
const MOST = 20_000 // characters, for one frame

/** Frames run code nobody checked, so only plain, small values with plain names get out. */
export function clean(raw: unknown): Live | null {
  const part = (v: unknown): Vals => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k, x]) => NAME.test(k) && x !== null && x !== undefined)) : {})
  const r = (raw ?? {}) as Partial<Live>
  const text = JSON.stringify({ set: part(r.set), kept: part(r.kept), out: part(r.out) })
  return text.length > MOST ? null : JSON.parse(text)
}

/** Most frames have nothing to say. Those are not kept. */
export const empty = (v: Live) => [v.set, v.kept, v.out].every((p) => !Object.keys(p).length)

/** A plain line has no direction, so it carries nothing. An arrow with two heads carries both ways. */
const pairs = (a: Arrow): [string, string][] =>
  typeof a.from !== 'string' || typeof a.to !== 'string' ? [] : [...((a.end ?? 'arrow') === 'arrow' ? [[a.from, a.to] as [string, string]] : []), ...(a.start === 'arrow' ? [[a.to, a.from] as [string, string]] : [])]

export const targets = (doc: Doc, id: string) => [...new Set(doc.arrows.flatMap(pairs).filter(([from]) => from === id).map(([, to]) => to))]

/** What the arrows bring to an item. A label can rename a single value, so any control can drive any input. */
export function arriving(doc: Doc, lives: Lives, id: string): Vals {
  const got: Vals = {}
  for (const a of doc.arrows)
    for (const [from, to] of pairs(a)) {
      const out = to === id && Object.hasOwn(lives, from) ? lives[from].out : {}
      const names = Object.keys(out)
      Object.assign(got, out)
      if (names.length === 1 && a.label && NAME.test(a.label)) got[a.label] = out[names[0]]
    }
  return got
}

export const short = (v: unknown): string =>
  typeof v === 'number' ? String(Math.abs(v) >= 100 ? Math.round(v) : +v.toFixed(2)) : typeof v === 'boolean' ? (v ? 'yes' : 'no') : typeof v === 'string' ? v : JSON.stringify(v)

/** Put arriving values into a note. A name nothing brings stays as it was written. */
export const fill = (text: string, got: Vals) => text.replace(/\{(\p{L}[\p{L}\p{M}\p{N}_-]*)\}/gu, (m, k) => (Object.hasOwn(got, k) ? short(got[k]) : m))

/** A few words for the middle of an arrow. */
export function carried(a: Arrow, lives: Lives) {
  const from = pairs(a)[0]?.[0]
  const out = from !== undefined && Object.hasOwn(lives, from) ? Object.entries(lives[from].out).filter(([, v]) => typeof v !== 'object') : []
  if (!out.length) return ''
  if (out.length > 1) return `${out.length} values`
  const [k, v] = out[0]
  return `${k === a.label ? '' : `${k} `}${short(v).slice(0, 18)}`
}

/** The values as one line for an agent. */
export function tellValues(doc: Doc, lives: Lives, ids?: string[], most = 900) {
  const list = doc.items.filter((i) => i.type === 'html' && Object.hasOwn(lives, i.id) && (!ids || ids.includes(i.id))).flatMap(({ id }) => {
    const { set, kept, out } = lives[id]
    const all = Object.entries(out).map(([k, v]) => {
      const s = JSON.stringify(typeof v === 'number' ? +v.toFixed(3) : v)
      return `${k}${Object.hasOwn(set, k) || Object.hasOwn(kept, k) ? '*' : ''}=${s.length > 80 ? `${s.slice(0, 80)}…` : s}`
    })
    return all.length ? [`${id} ${all.join(' ')}`] : []
  })
  const text = list.join('; ')
  return text && `values now (* set in the frame): ${text.length > most ? `${text.slice(0, most)}… read a frame by id for the rest` : text}`
}

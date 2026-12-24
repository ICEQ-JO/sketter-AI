// Links read backwards: what points at a thing, in which sentence, and how links keep up when names change.
import { decode, eachText, encode, wordsOf } from './html.ts'
import type { Board, Snap } from './store.ts'
import type { Doc, Item } from './types.ts'
import { bare, finder, linkName, linksIn, plain, resolver, spotOf, WIKI, type Go, type Place, type Ref } from './wiki.ts'

/** One link: the item it is written in, the words between the brackets, and where it leads. */
export type Link = Place & { id: string; name: string; target: string; to: Ref | null }
export type Links = { go: Go; all: Link[]; back: Map<string, Map<string, Link[]>> }
export type Renamed = { board: Board; id: string; was: string }
/** Old words between the brackets, and the new ones. `label` is what to show when the new words are only an id. */
export type Relink = Map<string, { to: string; label?: string; was?: string; now?: string }>
export type Said = { before: string; link: string; after: string }

/** Reads each canvas once and keeps what it found until that canvas changes. */
export class Web {
  private kept = new Map<string, { snap: Snap; print: string; place: Place; book: ReturnType<typeof finder>; links: Omit<Link, 'to'>[] }>()
  private links: Links | null = null

  read(boards: Board[]): Links {
    const here = new Set(boards.map((b) => b.name))
    for (const k of this.kept.keys()) if (!here.has(k)) this.kept.delete(k), (this.links = null)
    for (const b of boards) {
      const was = this.kept.get(b.name)
      if (was?.snap === b.snap) continue
      const place = { project: b.project, canvas: b.canvas }
      const { doc, html } = b.snap
      const names = doc.items.map((i) => (i.type === 'mark' || i.type === 'ink' ? '' : linkName(i)))
      const links = doc.items.flatMap((i, n) => linksIn(i, html[i.id]).map((target) => ({ ...place, id: i.id, name: names[n], target })))
      // Moving and coloring things changes no name and no link, so everything below still holds.
      const print = JSON.stringify([doc.items.map((i, n) => [i.id, names[n]]), links.map((l) => [l.id, l.target])])
      if (was?.print === print) {
        was.snap = b.snap
        continue
      }
      this.kept.set(b.name, { snap: b.snap, print, place, book: finder(doc.items), links })
      this.links = null
    }
    return (this.links ??= this.tie())
  }

  private tie(): Links {
    const kept = [...this.kept].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, k]) => k)
    const go = resolver(kept.map((k) => ({ ...k.place, items: () => [], book: k.book })))
    const all = kept.flatMap((k) => k.links.map((l) => ({ ...l, to: go(l.target, k.place) })))
    const back: Links['back'] = new Map()
    for (const l of all) {
      if (!l.to || (l.to.id === l.id && l.to.project === l.project && l.to.canvas === l.canvas)) continue
      const key = `${l.to.project}/${l.to.canvas}`
      // A canvas that names itself is not linked from anywhere.
      if (!l.to.id && key === `${l.project}/${l.canvas}`) continue
      const on = back.get(key) ?? back.set(key, new Map()).get(key)!
      const list = on.get(l.to.id ?? '') ?? on.set(l.to.id ?? '', []).get(l.to.id ?? '')!
      list.push(l)
    }
    return { go, all, back }
  }
}

// ---------- names that change ----------

/** What is called something else than before. */
export function renames(board: Board, before: Doc, after: Doc): Renamed[] {
  if (before === after) return []
  const old = new Map(before.items.map((i) => [i.id, i]))
  return after.items.flatMap((i) => {
    const o = old.get(i.id)
    if (!o || i.type === 'mark' || i.type === 'ink' || (o.title === i.title && o.text === i.text)) return []
    const was = linkName(o)
    return was === linkName(i) ? [] : [{ board, id: i.id, was }]
  })
}

const leads = (r: Ref | null, to: Place & { id?: string }) => !!r && r.project === to.project && r.canvas === to.canvas && r.id === to.id
const fits = (s: string) => !!s.trim() && !/[[\]|\n#]/.test(s)

/** The words that lead to a thing, as short as they can be. */
function words(to: Place & { id: string }, name: string, here: Place, go: Go, tries: string[] = [], at = '') {
  const { project, canvas, id } = to
  const by = (n: string) => [n, `${canvas}#${n}`, `${project}/${canvas}#${n}`]
  const named = [...tries, ...(fits(name) ? by(name) : [])].find((t) => leads(go(t + at, here), to))
  if (named) return { to: named + at }
  const plainId = by(id).find((t) => leads(go(t + at, here), to))
  return plainId ? { to: plainId + at, label: fits(name) ? name : undefined } : null
}

/** A thing was renamed. The new words for a link that called it by the old name, or null if it used something else, like its id. */
export function renamedLink(target: string, was: string, now: string, to: Place & { id: string }, here: Place, go: Go) {
  const cut = target.lastIndexOf('#')
  const at = cut > 0 && spotOf(target.slice(cut + 1).trim()) ? target.slice(cut) : ''
  const rest = at ? target.slice(0, cut) : target
  const hash = rest.lastIndexOf('#')
  const [place, name] = hash > 0 && plain(rest) !== plain(was) ? [rest.slice(0, hash + 1), rest.slice(hash + 1)] : ['', rest]
  const [full, short] = [plain(name) === plain(was), plain(name) === plain(bare(was))]
  // Links that fell back to an id keep it, and still show the name.
  if (!full && !short) return plain(name) === to.id ? { to: target, was, now } : null
  const next = words(to, now, here, go, fits(now) ? [...(full ? [] : [place + bare(now)]), place + now] : [], at)
  return next && { ...next, was, now }
}

/** A canvas or project was renamed. New words for a link that no longer gets there. */
export function movedLink(target: string, to: Ref, here: Place, go: Go) {
  if (leads(go(target, here), to)) return null
  const at = to.at ? `#${to.at}` : ''
  if (to.id) return words({ ...to, id: to.id }, to.name, here, go, [], at)
  const full = `${to.project}/${to.canvas}`
  const next = (target.includes('/') ? [full] : [to.canvas, full]).find((t) => leads(go(t, here), to))
  return next ? { to: next } : null
}

const swap = (map: Relink, change: (s: string) => string = (s) => s) => (all: string, target: string, label?: string) => {
  const next = map.get(decode(target).trim())
  if (!next) return all
  const shown = label !== undefined && next.was && plain(decode(label)) === plain(next.was) ? next.now : label === undefined ? next.label : decode(label)
  return `[[${change(next.to)}${shown !== undefined && fits(shown) && shown !== next.to ? `|${change(shown)}` : ''}]]`
}

/** The same canvas with new words in its links, and the items that changed. */
export function relinked(snap: Snap, map: Relink, only?: Set<string>): [Snap, string[]] {
  const ids: string[] = []
  const html = { ...snap.html }
  const items = snap.doc.items.map((i) => {
    if (i.type === 'mark' || (only && !only.has(i.id))) return i
    const text = i.text?.includes('[[') ? i.text.replace(WIKI, swap(map)) : i.text
    const src = html[i.id]
    if (src && /\[\[|data-link/.test(src))
      html[i.id] = src.split(/(<(?:script|style)\b[\s\S]*?<\/(?:script|style)\s*>)/i).map((s, n) => (n % 2 ? s : s.replace(WIKI, swap(map, encode)).replace(/(\bdata-link\s*=\s*")([^"]+)"/g, (all, a, t) => { const next = map.get(decode(t).trim()); return next ? `${a}${encode(next.to).replace(/"/g, '&quot;')}"` : all }))).join('')
    if (text === i.text && html[i.id] === src) return i
    ids.push(i.id)
    return text === i.text ? i : { ...i, text }
  })
  return ids.length ? [{ doc: { ...snap.doc, items }, html }, ids] : [snap, ids]
}

// ---------- the sentence around a link ----------

const flat = (s: string) => s.replace(WIKI, (_, t, l) => l ?? t).replace(/[*_`]{1,3}|^\s*(#+|[-*>]|\d+[.)])\s+/g, '').replace(/\s+/g, ' ')

/** The sentence something is written in, cut to a readable length around it. */
function said(text: string, at: number, length: number, link: string): Said {
  const start = Math.max(text.lastIndexOf('\n', at - 1) + 1, ...[...text.slice(0, at).matchAll(/[.!?]\s+(?=[\p{Lu}\d[])/gu)].slice(-1).map((m) => m.index + m[0].length))
  const rest = text.slice(at + length)
  const end = rest.search(/\n|[.!?](?=\s|$)/)
  const [before, after] = [flat(text.slice(start, at)).trimStart(), flat(end < 0 ? rest : rest.slice(0, rest[end] === '\n' ? end : end + 1)).trimEnd()]
  const [a, b] = [before.length > 90 ? `…${before.slice(-90).replace(/^\S*\s/, '')}` : before, after.length > 110 ? `${after.slice(0, 110).replace(/\s\S*$/, '')}…` : after]
  return { before: a, link, after: b }
}

const textOf = (i: Item, html?: string) => (html === undefined ? (i.text ?? '') : wordsOf(html))

/** Where an item writes a link, in its own words. A button in a frame has none. */
function sentences(i: Item, html: string | undefined, target: string) {
  const text = textOf(i, html)
  return [...text.matchAll(WIKI)].filter((m) => m[1].trim() === target).slice(0, 3).map((m) => said(text, m.index, m[0].length, (m[2] ?? m[1]).trim()))
}

// Links, web addresses and code keep their words to themselves.
const TAKEN = /\[\[[^[\]\n]*\]\]|\]\([^)\n]*\)|https?:\/\/\S+|```[\s\S]*?```|`[^`\n]+`/g
const naming = (name: string) => new RegExp(`(?<![\\p{L}\\p{N}_])${name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}_])`, 'iu')
function mention(text: string, name: RegExp) {
  const m = name.exec(text.replace(TAKEN, (t) => ' '.repeat(t.length)))
  return m && { at: m.index, words: text.slice(m.index, m.index + m[0].length) }
}

type From = Place & { id: string; name: string; type: string; said: Said[] }
export type Linked = {
  name: string
  back: From[]
  mentions: From[]
  out: { target: string; to: Ref | null }[]
  /** For a whole canvas: what on it is linked to most. */
  most: { id: string; name: string; n: number }[]
}

/** Everything about one thing's links, or a whole canvas's when there is no id. */
export function linked(board: Board, id: string | undefined, boards: Board[], links: Links): Linked {
  const item = id ? board.need(board.snap.doc, id) : undefined
  const name = item ? linkName(item) : board.canvas.replace(/-/g, ' ')
  const into = links.back.get(board.name)
  const at = new Map(boards.map((b) => [b.name, b]))
  const [back, seen] = [new Map<string, From>(), new Set<string>()]
  for (const l of into?.get(id ?? '') ?? []) {
    const b = at.get(`${l.project}/${l.canvas}`)!
    const i = b.snap.doc.items.find((x) => x.id === l.id)!
    const key = `${b.name}/${l.id}`
    seen.add(key)
    const row = back.get(key) ?? back.set(key, { project: l.project, canvas: l.canvas, id: l.id, name: l.name, type: i.shape ?? i.type, said: [] }).get(key)!
    row.said.push(...sentences(i, b.snap.html[l.id], l.target))
  }
  const mentions: From[] = []
  // One or two letters, or a name nobody chose, would be found everywhere.
  const chosen = name.length > 2 && /\p{L}/u.test(name) && (!item || name !== item.id || !/^(note|text|shape|section|frame|box|item|decision|database)(-\d+)?$/.test(name))
  if (chosen) {
    const find = naming(name)
    const first = [board, ...boards.filter((b) => b !== board && b.project === board.project), ...boards.filter((b) => b.project !== board.project)]
    for (const b of first)
      for (const i of b.snap.doc.items) {
        if (mentions.length >= 30) break
        if (i.type === 'mark' || (b === board && (!id || i.id === id)) || seen.has(`${b.name}/${i.id}`) || (!i.text && !b.snap.html[i.id]) || plain(linkName(i)) === plain(name)) continue
        const text = textOf(i, b.snap.html[i.id])
        const m = mention(text, find)
        if (m) mentions.push({ project: b.project, canvas: b.canvas, id: i.id, name: linkName(i), type: i.shape ?? i.type, said: [said(text, m.at, m.words.length, m.words)] })
      }
  }
  const out = links.all.filter((l) => l.project === board.project && l.canvas === board.canvas && l.id === id).map(({ target, to }) => ({ target, to }))
  const most = id ? [] : [...(into ?? [])].filter(([k]) => k).map(([k, l]) => ({ id: k, name: linkName(board.need(board.snap.doc, k)), n: new Set(l.map((x) => `${x.project}/${x.canvas}/${x.id}`)).size })).sort((a, b) => b.n - a.n).slice(0, 12)
  return { name, back: [...back.values()], mentions, out, most }
}

/** Turn the first plain mention of a thing into a link. */
export function linkMention(from: Board, id: string, to: Board, target: string | undefined, go: Go) {
  const i = from.need(from.snap.doc, id)
  const goal = target ? to.need(to.snap.doc, target) : undefined
  const name = goal ? linkName(goal) : to.canvas.replace(/-/g, ' ')
  let done = false
  const link = (text: string) => {
    const m = done ? null : mention(text, naming(name))
    if (!m) return null
    const next = leads(go(m.words, from), { project: to.project, canvas: to.canvas, id: target }) ? { to: m.words } : goal ? words({ project: to.project, canvas: to.canvas, id: goal.id }, name, from, go) : { to: to.name }
    if (!next) return null
    done = true
    return `${text.slice(0, m.at)}[[${next.to}${next.to === m.words ? '' : `|${m.words}`}]]${text.slice(m.at + m.words.length)}`
  }
  const html = from.snap.html[id]
  if (html !== undefined) {
    const next = eachText(html, link)
    if (done) from.apply([{ op: 'html', id, html: next }], 'user')
  } else {
    const text = link(i.text ?? '')
    if (done) from.apply([{ op: 'set', id, props: { text: text! } }], 'user')
  }
  return done
}

/** Every canvas, the items on them that link or are linked to, and the lines between. For the link map. */
export function linkMap(boards: Board[], links: Links) {
  const dots = new Map<string, { project: string; canvas: string; id?: string; name: string; n: number }>()
  const dot = (p: Place, id?: string, name = '') => {
    const key = `${p.project}/${p.canvas}/${id ?? ''}`
    return [key, dots.get(key) ?? dots.set(key, { project: p.project, canvas: p.canvas, id, name, n: 0 }).get(key)!] as const
  }
  for (const b of boards) dot(b, undefined, b.canvas)
  const lines = new Map<string, [string, string]>()
  for (const l of links.all) {
    if (!l.to || (l.to.project === l.project && l.to.canvas === l.canvas && (l.to.id === l.id || !l.to.id))) continue
    const [a] = dot(l, l.id, l.name)
    const [b, to] = dot(l.to, l.to.id, l.to.name)
    if (lines.has(`${a} ${b}`)) continue
    to.n++
    lines.set(`${a} ${b}`, [a, b])
  }
  return { dots: [...dots].map(([key, d]) => ({ key, ...d })), lines: [...lines.values()] }
}

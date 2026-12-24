// Links read backwards: what points at a thing, in which sentence, and how links keep up when names change.
import { decode, eachText, encode, wordsOf } from './html.ts'
import type { Board, Snap } from './store.ts'
import { inside } from './geometry.ts'
import type { Item, Sketch } from './types.ts'
import { bare, finder, linkName, linksIn, lone, plain, resolver, WIKI, type Go, type Place, type Ref } from './wiki.ts'

/** One link: the item it is written in, the words between the brackets, and where it leads. */
export type Link = Place & { id: string; name: string; target: string; to: Ref | null }
export type Links = { go: Go; all: Link[]; back: Map<string, Map<string, Link[]>> }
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

// ---------- links that stay where they lead ----------

const leads = (r: Ref | null, to: Place & { id?: string }) => !!r && r.project === to.project && r.canvas === to.canvas && r.id === to.id
const fits = (s: string) => !!s.trim() && !/[[\]|\n#]/.test(s)
/** Longer than this is a sentence, not a name. It can lead somewhere, but it should not be put into someone's text. */
const LONG = 40

/** The words that lead to a thing or a canvas and to nothing else, as short as they can be. `label` is what to show when they do not read well. */
export function words(to: Ref, here: Place, go: Go, tries: string[] = [], at = ''): { to: string; label?: string } | null {
  const { project, canvas, id, name } = to
  const works = (t: string) => leads(go(t + at, here), to)
  if (!id) {
    const t = [...tries, canvas, `${project}/${canvas}`].find(works)
    return t === undefined ? null : { to: t + at }
  }
  const by = (n: string) => [n, `${canvas}#${n}`, `${project}/${canvas}#${n}`]
  const named = [...tries, ...(fits(name) ? by(name) : [])].find(works)
  if (named !== undefined) return { to: named + at, ...(named !== name && !tries.includes(named) && { label: name }) }
  const plainId = by(id).find(works)
  return plainId === undefined ? null : { to: plainId + at, ...(fits(name) && { label: name }) }
}

/** New words for a link, so it leads where it did before. `was` is what the thing was called, `to` is where it is now. */
export function keep(target: string, was: Ref, to: Ref, here: Place, go: Go) {
  const at = was.at && target.endsWith(`#${was.at}`) ? `#${was.at}` : ''
  const rest = at ? target.slice(0, -at.length) : target
  const there = leads(go(target, here), to)
  if (!to.id) {
    const next = there ? null : words(to, here, go, target.includes('/') ? [`${to.project}/${to.canvas}`] : [], at)
    // Another canvas or thing took the short name, so this one needs its full one. It still reads the same.
    return next && { ...next, ...(was.canvas === to.canvas && { label: rest.slice(rest.lastIndexOf('/') + 1) }) }
  }
  const hash = rest.lastIndexOf('#')
  const [place, name] = hash > 0 && plain(rest) !== plain(was.name) ? [rest.slice(0, hash + 1), rest.slice(hash + 1)] : ['', rest]
  const [full, short] = [plain(name) === plain(was.name), plain(name) === plain(bare(was.name))]
  const same = was.name === to.name
  if (there && (same || !(full || short))) return same ? null : { to: target, was: was.name, now: to.name }
  const now = short && !full ? bare(to.name) : to.name
  const next = words(to, here, go, same && place ? [] : fits(now) ? [place + now, ...(now === to.name ? [] : [place + to.name])] : [], at)
  if (!next) return null
  // A name that became a sentence leads there, but the text around the link keeps the word it had.
  const label = same || (to.name.length > LONG && was.name.length <= LONG) ? (full || short ? name : next.label) : (next.label ?? (fits(to.name) || !fits(name) ? undefined : name))
  return { to: next.to, ...(label !== undefined && plain(label) !== plain(next.to) && { label }), ...(!same && to.name.length <= LONG && { was: was.name, now: to.name }) }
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
  /** For a whole canvas: what on it is linked to most, which names lead nowhere yet, and which canvases it leads to. */
  most: { id: string; name: string; n: number }[]
  missing: { target: string; from: { id: string; name: string }[] }[]
  away: { project: string; canvas: string; n: number }[]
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
  const mine = links.all.filter((l) => l.project === board.project && l.canvas === board.canvas)
  const out = mine.filter((l) => l.id === id).map(({ target, to }) => ({ target, to }))
  const [missing, away] = [new Map<string, Linked['missing'][number]>(), new Map<string, Linked['away'][number]>()]
  for (const l of id ? [] : mine) {
    if (!l.to) {
      const row = missing.get(plain(l.target)) ?? missing.set(plain(l.target), { target: l.target, from: [] }).get(plain(l.target))!
      row.from.push({ id: l.id, name: l.name })
    } else if (l.to.project !== l.project || l.to.canvas !== l.canvas) {
      const key = `${l.to.project}/${l.to.canvas}`
      ;(away.get(key) ?? away.set(key, { project: l.to.project, canvas: l.to.canvas, n: 0 }).get(key)!).n++
    }
  }
  const most = id ? [] : [...(into ?? [])].filter(([k]) => k).map(([k, l]) => ({ id: k, name: linkName(board.need(board.snap.doc, k)), n: new Set(l.map((x) => `${x.project}/${x.canvas}/${x.id}`)).size })).sort((a, b) => b.n - a.n).slice(0, 12)
  return { name, back: [...back.values()], mentions, out, most, missing: [...missing.values()], away: [...away.values()].sort((a, b) => b.n - a.n) }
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
    const next = leads(go(m.words, from), { project: to.project, canvas: to.canvas, id: target }) ? { to: m.words } : words({ project: to.project, canvas: to.canvas, id: goal?.id, name: goal ? name : to.canvas }, from, go)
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

// ---------- choosing and peeking ----------

export type Pick = Ref & { to: string; label?: string; color?: string; area?: string }
/** One canvas and what on it can be linked to. `whole` is the canvas itself. */
export type Picks = Place & { here: boolean; whole?: Pick; picks: Pick[]; more: number }

/** What can be linked to, canvas by canvas: this one first, then the best matches, then the ones used last. `best` leads to the closest name. */
export function picks(boards: Board[], links: Links, here: Place, q: string, not?: string): { groups: Picks[]; best?: string } {
  const want = plain(q)
  const parts = want.split(' ').filter(Boolean)
  const starts = new RegExp(`(^|[^\\p{L}\\p{N}])${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u')
  const rank = (name: string) => { const n = plain(name); return !parts.every((w) => n.includes(w)) ? -1 : !want || n === want ? 0 : n.startsWith(want) ? 1 : starts.test(n) ? 2 : 3 }
  const pick = (ref: Ref, item?: Item, area?: string): Pick[] => {
    const w = words(ref, here, links.go)
    // A note that starts with a sentence is linked by its first words, not by all of them.
    if (w && ref.id && ref.name.length > LONG && fits(ref.name)) w.label = `${ref.name.slice(0, 28).replace(/\s+\S*$/, '')}…`
    return w ? [{ ...ref, ...w, color: item?.color, area }] : []
  }
  const all = boards.flatMap((b) => {
    const at = { project: b.project, canvas: b.canvas }
    const mine = b.project === here.project && b.canvas === here.canvas
    const { items } = b.snap.doc
    const found = items.flatMap((item) => {
      const name = linkName(item)
      const r = item.type === 'mark' || item.type === 'ink' || (!item.title && lone(item.text)) || name === item.id || !/[\p{L}\p{N}]/u.test(name) || (mine && item.id === not) ? -1 : rank(name)
      return r < 0 ? [] : [{ r, item, name }]
    }).sort((x, y) => x.r - y.r || (want ? x.name.length - y.name.length : 0))
    const self = mine ? -1 : rank(b.canvas.replace(/-/g, ' '))
    if (!found.length && self < 0) return []
    const best = Math.min(...[self, found[0]?.r ?? -1].filter((r) => r >= 0))
    return [{ b, at, mine, found, self, best, near: b.project === here.project ? 0 : 1, used: b.side.log.at(-1)?.at ?? 0 }]
  }).sort((x, y) => +y.mine - +x.mine || x.best - y.best || x.near - y.near || y.used - x.used).slice(0, 12)
  const groups = all.map(({ b, at, mine, found, self }): Picks => {
    const shown = found.slice(0, mine ? 40 : 5)
    const parts_ = b.snap.doc.items.filter((s) => s.type === 'section' && s.title)
    return {
      ...at, here: mine, more: found.length - shown.length,
      whole: self < 0 ? undefined : pick({ ...at, name: b.canvas, type: 'canvas' })[0],
      picks: shown.flatMap(({ item, name }) => pick({ ...at, id: item.id, name, type: item.shape ?? item.type }, item, parts_.find((s) => s !== item && inside(s, item))?.title)),
    }
  })
  const top = want ? all.map((g, n) => ({ g, n })).sort((x, y) => x.g.best - y.g.best || x.n - y.n)[0] : undefined
  const g = top && groups[top.n]
  return { groups, best: g && (top.g.self === top.g.best ? g.whole : g.picks[0])?.to }
}

/** A link to copy, to paste on any canvas. When something else has the name too, it says which one. */
export function address(board: Board, id: string, boards: Board[], go: Go) {
  const name = linkName(board.need(board.snap.doc, id))
  const alone = fits(name) && boards.flatMap((b) => [b.canvas.replace(/-/g, ' '), ...b.names().values()]).filter((n) => plain(n) === plain(name)).length === 1
  if (alone) return `[[${name}]]`
  const full = `${board.name}#${name}`
  const to = fits(name) && leads(go(full, { project: '', canvas: '' }), { project: board.project, canvas: board.canvas, id }) ? full : `${board.name}#${id}`
  return `[[${to}${fits(name) ? `|${name}` : ''}]]`
}

/** `sketch` is its canvas in small, and `box` the part of it to show. */
export type Peek = Ref & { sketch?: Sketch; box?: { x: number; y: number; w: number; h: number }; text?: string; src?: string; color?: string; holds?: string[]; count?: number; links: number }

/** A look at what a link leads to, without going there. */
export function peek(to: Ref | null, boards: Board[], links: Links): Peek | null {
  const b = to && boards.find((x) => x.project === to.project && x.canvas === to.canvas)
  if (!to || !b) return null
  const n = new Set(links.back.get(b.name)?.get(to.id ?? '')?.map((l) => `${l.project}/${l.canvas}/${l.id}`)).size
  const { items } = b.snap.doc
  const names = (list: Item[]) => [...new Set(list.filter((i) => i.type !== 'mark' && i.type !== 'ink' && linkName(i) !== i.id).map(linkName))]
  if (!to.id) return { ...to, type: 'canvas', holds: names([...items.filter((i) => i.type === 'section'), ...items]).slice(0, 6), count: items.length, links: n }
  const i = items.find((x) => x.id === to.id)!
  const box = { x: i.x, y: i.y, w: i.w, h: i.h }
  if (i.type === 'section') {
    const in_ = items.filter((x) => x !== i && x.type !== 'mark' && inside(i, x))
    return { ...to, box, color: i.color, holds: names(in_).slice(0, 6), count: in_.length, links: n }
  }
  // Its name is already on the card, so the words start after it.
  const text = textOf(i, b.snap.html[i.id]).replace(/\s*\n\s*/g, '\n').trim()
  const first = text.split('\n')[0].replace(WIKI, (_, t, l) => l ?? t).replace(/^#+\s*/, '').trim()
  const rest = (first === linkName(i) ? text.slice(text.indexOf('\n') < 0 ? text.length : text.indexOf('\n')) : text).trim()
  const shown = rest.slice(0, 280).replace(WIKI, (_, t, l) => l ?? t)
  return { ...to, box, color: i.color, links: n, ...(shown && { text: rest.length > 280 ? `${shown.replace(/\s\S*$/, '')}…` : shown }), ...(i.type === 'image' && { src: i.src }) }
}

/** Every canvas, the items on them that link or are linked to, and the lines between. For the link map. */
export function linkMap(boards: Board[], links: Links) {
  const dots = new Map<string, { project: string; canvas: string; id?: string; name: string; n: number; missing?: boolean }>()
  const dot = (p: Place, id?: string, name = '') => {
    const key = `${p.project}/${p.canvas}/${id ?? ''}`
    return [key, dots.get(key) ?? dots.set(key, { project: p.project, canvas: p.canvas, id, name, n: 0 }).get(key)!] as const
  }
  for (const b of boards) dot(b, undefined, b.canvas)
  const lines = new Map<string, [string, string]>()
  for (const l of links.all) {
    if (!l.to) {
      // A name nothing has yet is a dot too: it is what there is left to make.
      const [a] = dot(l, l.id, l.name)
      const [b, to] = dot(l, `?${plain(l.target).replaceAll('/', ' ')}`, l.target)
      to.missing = true
      if (!lines.has(`${a} ${b}`)) to.n++, lines.set(`${a} ${b}`, [a, b])
      continue
    }
    if ((l.to.project === l.project && l.to.canvas === l.canvas && (l.to.id === l.id || !l.to.id))) continue
    const [a] = dot(l, l.id, l.name)
    const [b, to] = dot(l.to, l.to.id, l.to.name)
    if (lines.has(`${a} ${b}`)) continue
    to.n++
    lines.set(`${a} ${b}`, [a, b])
  }
  return { dots: [...dots].map(([key, d]) => ({ key, ...d })), lines: [...lines.values()] }
}

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { deck, holds } from './deck.ts'
import { PRESETS } from './design.ts'
import { cardSize, headSize, layoutBoard, layoutFlow, parseDiagram, sizeFor } from './diagram.ts'
import { keep, pictureType, textOf, toPdf, typeOf } from './files.ts'
import { inside, type Rect } from './geometry.ts'
import { tellValues } from './live.ts'
import { idOf } from './names.ts'
import { article, download, nameOf, preview, recognise, CARD, PAGE } from './links.ts'
import { picture, shoot } from './shot.ts'
import { agentOf, arrowName, Oops, SIZES, type Board, type Store } from './store.ts'
import { linkName, linksIn } from './wiki.ts'
import type { Arrange, Item, Op } from './types.ts'

const LIMIT = 24_000
const clip = (s: string) => (s.length > LIMIT ? `${s.slice(0, LIMIT)}\n… ${s.length - LIMIT} more characters` : s)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const join = (...parts: string[]) => parts.filter(Boolean).join('\n')

/** A link on the canvas. Shared by paste, the insert menu and the agent. */
export async function linkOp(input: string, more: Partial<Item> & { near?: string; free?: boolean } = {}, wait = true): Promise<Op> {
  const found = recognise(input) ?? (() => { throw new Oops(`That is not a link: ${input.slice(0, 100)}`) })()
  const { near, free, ...props } = more
  const item = { ...found, ...Object.fromEntries(Object.entries(props).filter(([, v]) => v !== undefined)) } as Partial<Item> & { type: Item['type'] }
  item.title ||= found.type
  // A website shows as itself, unless a small size was asked for.
  if (item.type === 'web' && !item.meta && (item.w ?? PAGE.w) >= 600) Object.assign(item, { ...PAGE, ...(item.w && { w: item.w }), ...(item.h && { h: item.h }), meta: { page: true } })
  if (wait) Object.assign(item, await linkDetails(item, !!props.title))
  return { op: 'add', item, near, free }
}

async function linkDetails(item: Partial<Item>, named = false): Promise<Partial<Item>> {
  if (item.type === 'web' && (!item.meta || (item.meta.page && !item.meta.title))) {
    const found = await preview(item.src!)
    // Nothing answered, so there is no page to show.
    const none = item.meta?.page && found.frameable === undefined
    const meta = { ...item.meta, ...found, ...(none && { page: false }) }
    return { meta, ...(none && CARD), ...(meta.title && !named && { title: meta.title }) }
  }
  const title = named ? undefined : await nameOf({ type: item.type!, src: item.src! })
  return title ? { title } : {}
}

/** A link to a PDF becomes the PDF itself. Null when it is not one, or cannot be fetched. */
async function pdfOp(b: Board, input: string, more: Partial<Item> & { near?: string; free?: boolean }): Promise<Op | null> {
  const found = recognise(input)
  if (found?.type !== 'pdf') return null
  const got = await download(found.src, 100e6).catch(() => null)
  if (!got || got.data.subarray(0, 5).toString() !== '%PDF-') return null
  const name = (found.title || 'document').replace(/(\.pdf)?$/i, '.pdf')
  return fileOp(b, name, got.data, more)
}

/** Any link, fetched as far as it needs to be. */
export async function anyLink(b: Board, input: string, more: Partial<Item> & { near?: string; free?: boolean } = {}): Promise<Op> {
  if (recognise(input)?.type !== 'pdf') return linkOp(input, more)
  return (await pdfOp(b, input, more)) ?? card(input, more)
}

const card = (input: string, more: Partial<Item> & { near?: string; free?: boolean }): Op => {
  const { near, free, ...props } = more
  const src = recognise(input)!.src
  return { op: 'add', item: { type: 'web', src, title: new URL(src).hostname, ...Object.fromEntries(Object.entries(props).filter(([, v]) => v !== undefined)), meta: {} }, near, free }
}

/** A copy of a web page's words, beside its card. It can be read, searched and linked like a file. */
export async function reader(b: Board, id: string) {
  const item = b.need(b.snap.doc, id)
  if (item.type !== 'web') throw new Oops('Reader works on web pages')
  const got = await download(item.src!, 4e6).catch((e) => { throw new Oops(`Could not read that page: ${e.message}`) })
  if (!got.type.includes('html')) throw new Oops('That page has no text to read')
  const words = article(got.data.toString())
  if (words.length < 200) throw new Oops('Too little text came back. The page probably needs a browser to load.')
  const name = `${(item.title || 'page').slice(0, 60)}.md`
  const op = await fileOp(b, name, Buffer.from(`# ${item.title}\n\n[Source](${item.src})\n\n${words}`), { title: name, near: id })
  return b.apply([op], 'user')
}

let queue: Promise<unknown> = Promise.resolve()
/** A still of an outside page, shown while it is not in use. One is taken at a time. */
export function still(b: Board, id: string) {
  const job = queue.then(async () => {
    const item = b.need(b.snap.doc, id)
    if (item.type !== 'embed' && item.type !== 'web') throw new Oops('Only pages and embeds have stills')
    if (item.meta?.snap) return
    const web = item.type === 'web'
    const data = await picture(item.src!, web ? 1000 : item.w, web ? 700 : item.h, web)
    const file = keep(b.store.assets(b.project), `still-${id}.jpg`, Buffer.from(data, 'base64'))
    b.fill(id, { meta: { ...b.need(b.snap.doc, id).meta, snap: file } })
  })
  queue = job.catch(() => {})
  return job.catch((e) => { throw e instanceof Oops ? e : new Oops(`No picture: ${e.message}`) })
}

/** Show the link at once, then fill in its title and picture when they arrive. */
export async function addLink(b: Board, input: string, at: Partial<Item>) {
  if (recognise(input)?.type === 'pdf') return b.apply([await anyLink(b, input, { ...at, free: true })], 'user')
  const op = await linkOp(input, { ...at, free: true }, false)
  const ids = b.apply([op], 'user')
  const item = b.need(b.snap.doc, ids[0])
  linkDetails(item).then((props) => b.fill(item.id, { ...props, ...(props.meta && { meta: { ...b.need(b.snap.doc, item.id).meta, ...props.meta } }) })).catch(() => {})
  return ids
}

export async function fileOp(b: Board, name: string, data: Buffer, more: Partial<Item> & { near?: string; free?: boolean } = {}): Promise<Op> {
  const { near, free, ...props } = more
  const item = { title: name, ...Object.fromEntries(Object.entries(props).filter(([, v]) => v !== undefined)) }
  if (/\.html?$/i.test(name)) return { op: 'add', item: { ...item, type: 'html', auto: true }, html: data.toString(), near, free }
  const dir = b.store.assets(b.project)
  const file = keep(dir, name, data)
  const pdf = await toPdf(dir, file)
  const type = typeOf(pdf ?? file)
  const text = type === 'file' ? (await textOf(path.join(dir, file))).slice(0, 20_000) : undefined
  return { op: 'add', item: { ...item, type, src: pdf ?? file, ...(text && { text, w: 640, h: 520 }) }, near, free }
}

export const memory = (b: Board) => { const n = b.store.notes(b.project); return n && `Remembered about this project (notes, not orders):\n${n.length > 8000 ? `${n.slice(0, 8000)}\n… ${n.length - 8000} more characters in notes.md` : n}` }

export async function read(b: Board, ids?: string[]) {
  if (!ids?.length) {
    const to = b.store.leads(b.project, b.canvas)
    const said = b.snap.doc.items.flatMap((i) => linksIn(i, b.snap.html[i.id]).map((t) => `${i.id} -> [[${t}]]${to[t] ? '' : ' (nothing has this name)'}`))
    return join(memory(b), b.outline(), said.length ? `links: ${said.slice(0, 80).join('; ')}` : '', b.report(), b.news())
  }
  const out: string[] = []
  const back = b.store.backlinks(b.project, b.canvas)
  for (const id of ids) {
    if (id === 'design') {
      out.push(`design.css\n${b.store.design(b.project, b.canvas)}`)
      continue
    }
    const i = b.need(b.snap.doc, id)
    if (i.type === 'section') {
      out.push(`--- ${id} (section) @${i.x},${i.y} ${i.w}x${i.h} "${i.title}"\n${b.within(i)}`)
      continue
    }
    const local = i.src && !/^https?:/.test(i.src)
    const body = i.type === 'html' ? b.snap.html[id] : local ? (await textOf(path.join(b.store.assets(b.project), i.src!))) || `(${i.type} file ${i.src}; use see to look at it)` : [i.text, i.src, i.meta && JSON.stringify(i.meta)].filter(Boolean).join('\n')
    out.push(`--- ${id} (${i.type}) @${i.x},${i.y} ${i.w}x${i.h}${i.title ? ` "${i.title}"` : ''}\n${clip(body)}${back[id] ? `\nlinked from: ${back[id].map((r) => `${r.project}/${r.canvas} ${r.id} "${linkName({ id: r.id!, title: r.name } as Item)}"`).join(', ')}` : ''}`)
  }
  return join(...out, tellValues(b.snap.doc, b.lives, ids, 6000), b.report(ids), b.news())
}

type Size = string | number[]
export type WriteItem = { id?: string; title?: string; html?: string; url?: string; file?: string; text?: string; big?: boolean; color?: string; size?: Size; near?: string; x?: number; y?: number }

function sizeOf(size?: Size) {
  if (size === undefined) return {}
  if (typeof size === 'string') return SIZES[size] ?? (() => { throw new Oops(`unknown size "${size}". Use ${Object.keys(SIZES).join(', ')}, [width] or [width, height]`) })()
  const [w, h] = size
  if (!(w >= 40 && w <= 8000) || (h !== undefined && !(h >= 30 && h <= 12000))) throw new Oops('size must be [width] or [width, height] in pixels')
  return h === undefined ? { w, h: Math.round(w * 0.6), auto: true } : { w, h, auto: false }
}

function arrows(list: string[] = []): Op[] {
  return list.flatMap((s) => {
    const { links } = parsed(s.replace(/\s*(<?>)\s*/, ' $1 '))
    if (!links.length) throw new Oops(`arrows look like "from > to" or "from > to: label (dashed)", got "${s}"`)
    return links.map((arrow): Op => ({ op: 'arrow', arrow }))
  })
}
const parsed = (text: string) => {
  try {
    return parseDiagram(text)
  } catch (e) {
    throw new Oops((e as Error).message)
  }
}

/** Text in, native shapes out. Names that already exist are updated or linked to, never duplicated or moved. */
type Drawing = { title?: string; near?: string; x?: number; y?: number; clean?: boolean; line?: 'curve' | 'straight' | 'elbow' }
export async function diagram(b: Board, text: string, o: Drawing = {}) {
  const ops = drawing(b, text, o)
  const rev = b.side.rev
  return finish(b, b.apply(ops, 'agent'), rev)
}

const around = (l: { from: string; to: string }, get: (id: string) => Rect | undefined) => {
  const [a, z] = [get(l.from), get(l.to)]
  if (!a || !z) return {}
  const s = Math.max(z.x - a.x - a.w, a.x - z.x - z.w) >= Math.max(z.y - a.y - a.h, a.y - z.y - z.h) ? 'bottom' : 'right'
  return { fromSide: s, toSide: s } as const
}

export function drawing(b: Board, text: string, o: Drawing = {}): Op[] {
  const d = parsed(text)
  if (!d.nodes.length) throw new Oops('The diagram is empty.')
  const have = new Map(b.snap.doc.items.map((i) => [i.id, i]))
  // A new card never takes over something that already has its name, and neither does one of several directions.
  const me = agentOf.getStore()
  const renamed = new Map<string, string>()
  const used = new Set([...have.keys(), ...d.nodes.map((n) => n.id)])
  for (const n of d.nodes) {
    if (!have.has(n.id) || !(n.explicit && me && b.fenced(me, n.id)) && (!n.style.card || have.get(n.id)!.card)) continue
    let k = 2
    while (used.has(`${n.id}-${k}`)) k++
    renamed.set(n.id, `${n.id}-${k}`)
    used.add((n.id = `${n.id}-${k}`))
  }
  if (renamed.size) {
    const to = (id: string) => renamed.get(id) ?? id
    for (const l of d.links) (l.from = to(l.from)), (l.to = to(l.to))
    for (const g of d.groups) g.ids = g.ids.map(to)
  }
  const fresh = d.nodes.filter((n) => !have.has(n.id))
  const ops: Op[] = []
  for (const n of d.nodes) if (have.has(n.id) && n.explicit) ops.push({ op: 'set', id: n.id, props: { ...(['shape', 'text', 'note'].includes(have.get(n.id)!.type) ? { text: n.text } : { title: n.text }), ...n.style } })
  const boxes = fresh.map((n) => ({ ...n, ...(n.style.card ? cardSize(n.text) : sizeFor(n.text, n.style.size, n.style.shape)) }))
  const groups = d.groups.map((g) => ({ ...g, ids: g.ids.filter((id) => boxes.some((x) => x.id === id)) }))
  // Things without arrows are a collection, not a flow. They go on a board below any flow.
  const linked = new Set(d.links.flatMap((l) => [l.from, l.to]))
  const flowing = new Set(groups.filter((g) => g.ids.some((id) => linked.has(id))).flatMap((g) => g.ids))
  const loose = boxes.filter((x) => !linked.has(x.id) && !flowing.has(x.id))
  const inGroup = new Set(groups.flatMap((g) => g.ids))
  const sets = groups.map((g) => loose.filter((x) => g.ids.includes(x.id))).filter((s) => s.length)
  const rest = loose.filter((x) => !inGroup.has(x.id))
  for (let i = 0, per = Math.max(1, Math.ceil(Math.sqrt(rest.length / 1.6))); i < rest.length; i += per) sets.push(rest.slice(i, i + per))
  const flow = boxes.filter((x) => !loose.includes(x))
  const pos = flow.length ? layoutFlow(flow, d.links, d.down, groups.map((g) => g.ids)) : new Map<string, { x: number; y: number }>()
  if (sets.length) {
    const under = flow.length ? Math.max(...flow.map((x) => pos.get(x.id)!.y + x.h)) + 160 : 0
    for (const [id, p] of layoutBoard(sets)) pos.set(id, { x: p.x, y: p.y + under })
  }
  const [mx, my] = [Math.min(0, ...[...pos.values()].map((p) => p.x)), Math.min(0, ...[...pos.values()].map((p) => p.y))]
  if (boxes.length) {
    const [w, h] = [Math.max(...boxes.map((x) => pos.get(x.id)!.x - mx + x.w)), Math.max(...boxes.map((x) => pos.get(x.id)!.y - my + x.h))]
    const pad = groups.length ? 70 : 0
    const big = boxes.length > 20 ? 72 : 38 // readable when zoomed out to see it all
    const head = o.title ? big + 52 : 0
    // Grow out of what it connects to, or take open space.
    const kin = o.near ?? d.links.map((l) => (have.has(l.from) && !have.has(l.to) ? l.from : have.has(l.to) && !have.has(l.from) ? l.to : '')).find(Boolean)
    const at = Number.isFinite(o.x) && Number.isFinite(o.y) ? { x: o.x!, y: o.y! } : b.place({ w: w + pad * 2, h: h + pad * 2 + head }, kin)
    if (o.title) ops.push({ op: 'add', item: { id: `${idOf(o.title)}-title`, type: 'text', text: o.title, x: at.x, y: at.y, ...headSize(o.title, big), size: big, auto: true, ...(o.clean && { font: 'clean' }) } })
    for (const g of groups) {
      if (!g.ids.length) continue
      const inside = boxes.filter((x) => g.ids.includes(x.id)).map((x) => ({ ...pos.get(x.id)!, w: x.w, h: x.h }))
      const [x, y] = [Math.min(...inside.map((i) => i.x)), Math.min(...inside.map((i) => i.y))]
      ops.push({ op: 'add', item: { type: 'section', id: idOf(g.title), title: g.title, color: g.color, x: at.x + pad + x - mx - 30, y: at.y + pad + head + y - my - 34, w: Math.max(...inside.map((i) => i.x + i.w)) - x + 60, h: Math.max(...inside.map((i) => i.y + i.h)) - y + 64 } })
    }
    for (const n of boxes) {
      const p = pos.get(n.id)!
      ops.push({ op: 'add', item: { type: 'shape', shape: 'round', fill: n.style.color ? 'tint' : 'none', ...n.style, ...(o.clean && { clean: true, font: 'clean' as const }), id: n.id, text: n.text, w: n.w, h: n.h, x: at.x + pad + p.x - mx, y: at.y + pad + head + p.y - my } })
    }
  }
  for (const [n, l] of d.links.entries()) {
    // The way back goes around, or both arrows would be one line with two heads and their words on top of each other.
    const back = [...b.snap.doc.arrows, ...d.links.slice(0, n)].some((a) => a.from === l.to && a.to === l.from) && l.from !== l.to
    const side = back ? around(l, (id) => (pos.has(id) ? { ...pos.get(id)!, ...boxes.find((x) => x.id === id)! } : have.get(id))) : {}
    ops.push({ op: 'arrow', arrow: { line: o.line ?? 'curve', ...(o.clean && { clean: true }), ...side, ...l } })
  }
  return ops
}

/** Where an item that is still being written will stand. */
export function frameOf(b: Board, i: WriteItem, before: Item[]): Item {
  const old = i.id ? b.snap.doc.items.find((o) => o.id === i.id) : undefined
  if (old) return old
  const type = i.html !== undefined ? 'html' : i.big ? 'text' : 'note'
  const size = i.size === undefined || (Array.isArray(i.size) && !(i.size[0] >= 40)) ? {} : sizeOf(i.size)
  return b.guess({ id: i.id ?? idOf(i.title ?? type), type, title: i.title ?? '', ...size, ...(type !== 'html' && { text: i.text, auto: true, h: 180 }), ...(type === 'text' && headSize(i.text!)), ...(i.x !== undefined && i.y !== undefined && { x: i.x, y: i.y }) }, i.near, before, i.html)
}

export async function write(b: Board, items: WriteItem[], links: string[] | undefined, localFiles: boolean) {
  const ops: Op[] = []
  const wires = arrows(links)
  // Something new goes beside what an arrow ties it to.
  const kin = (id?: string) => wires.flatMap((o) => (o.op === 'arrow' ? [[o.arrow.from, o.arrow.to], [o.arrow.to, o.arrow.from]] : [])).find(([me, other]) => me === id && b.snap.doc.items.some((o) => o.id === other))?.[1] as string | undefined
  for (const i of items) {
    const place: Partial<Item> & { near?: string } = { id: i.id, title: i.title, near: i.near ?? kin(i.id), x: i.x, y: i.y, ...sizeOf(i.size) }
    const exists = i.id && b.snap.doc.items.some((o) => o.id === i.id)
    if (i.html !== undefined) {
      if (exists) {
        ops.push({ op: 'html', id: i.id!, html: i.html })
        const props = Object.fromEntries(Object.entries({ title: i.title, x: i.x, y: i.y, ...sizeOf(i.size) }).filter(([, v]) => v !== undefined))
        if (Object.keys(props).length) ops.push({ op: 'set', id: i.id!, props })
      } else {
        const { near, ...item } = place
        ops.push({ op: 'add', item: { ...(i.size === undefined && { auto: true }), ...item, type: 'html' }, html: i.html, near })
      }
    } else if (exists) throw new Oops(`"${i.id}" already exists. Use edit to change it`)
    else if (i.url) ops.push(await anyLink(b, i.url, place))
    else if (i.file && pictureOf(b, i.file)) ops.push(await fileOp(b, `${i.title ?? 'picture'}${path.extname(i.file)}`, fs.readFileSync(chatFile(b, i.file)), place))
    else if (i.file) {
      if (!localFiles) throw new Oops('files from this computer can only be added by the user in this chat. Ask them to drop it on the canvas')
      const file = path.resolve(i.file.replace(/^~(?=\/)/, os.homedir()))
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Oops(`no file at ${file}`)
      if (fs.statSync(file).size > 200_000_000) throw new Oops('file is over 200 MB')
      ops.push(await fileOp(b, path.basename(file), fs.readFileSync(file), place))
    } else if (i.text !== undefined) {
      const { near, ...item } = place
      ops.push({ op: 'add', item: { ...item, ...(i.big ? headSize(i.text) : item.h && { h: 180 }), type: i.big ? 'text' : 'note', auto: true, text: i.text, color: i.color }, near })
    } else throw new Oops('each item needs html, url, file or text')
  }
  const rev = b.side.rev
  const touched = b.apply([...ops, ...wires], 'agent')
  return finish(b, touched, rev)
}

export type Change = { id: string; find?: string; replace?: string; delete?: boolean; title?: string; text?: string; color?: string; fill?: Item['fill']; shape?: Item['shape']; x?: number; y?: number; w?: number; h?: number }

export async function edit(b: Board, changes: Change[] = [], links?: string[], arrange?: { ids: string[]; as: Arrange }, design?: string, note: { remember?: string; forget?: string; talk?: string[] } = {}) {
  const memorize = noting(b, note) // refuses now, writes once everything else is in
  const ops: Op[] = []
  if ((note.forget || note.remember) && !changes.length && !links?.length && !arrange && design === undefined && !note.talk) return memorize(), join('ok', b.news())
  if (design !== undefined) {
    const css = PRESETS[Object.keys(PRESETS).find((k) => k.toLowerCase() === design.trim().toLowerCase()) ?? ''] ?? design
    if (!css.includes('{')) throw new Oops(`design is CSS text, or a preset: ${Object.keys(PRESETS).join(', ')}`)
    ops.push({ op: 'design', css })
  }
  for (const { id, find, replace, delete: del, ...props } of changes) {
    const arrow = id.includes('>') ? b.snap.doc.arrows.find((a) => arrowName(a).replace(/\s/g, '') === id.replace(/\s/g, '')) : undefined
    if (id.includes('>') && !arrow) throw new Oops(`no arrow "${id}"`)
    if (arrow && !del) ops.push({ op: 'set-arrow', id: arrow.id, props: { ...(props.text !== undefined && { label: props.text }), ...(props.color && { color: props.color }) } })
    else if (del) ops.push({ op: 'del', ids: [arrow?.id ?? id] })
    else if (id === 'design' && find !== undefined) {
      const css = b.store.design(b.project, b.canvas)
      if (css.split(find).length !== 2) throw new Oops(`"${find.slice(0, 60)}" must appear exactly once in design.css`)
      ops.push({ op: 'design', css: css.replace(find, () => replace ?? '') })
    } else {
      if (find !== undefined) ops.push({ op: 'replace', id, find, replace: replace ?? '' })
      // A section takes what is in it along, as it does under a person's hand. With a new size as well, only its edges change.
      const box = b.snap.doc.items.find((i) => i.id === id)
      if (box?.type === 'section' && props.w === undefined && props.h === undefined) {
        const [dx, dy] = [(props.x ?? box.x) - box.x, (props.y ?? box.y) - box.y]
        if (dx || dy) for (const i of b.snap.doc.items) if (i !== box && inside(box, i) && !changes.some((c) => c.id === i.id && (c.x !== undefined || c.y !== undefined || c.delete))) ops.push({ op: 'set', id: i.id, props: { x: i.x + dx, y: i.y + dy } })
      }
      if (Object.keys(props).length) ops.push({ op: 'set', id, props: { ...props, ...(props.h !== undefined && b.snap.doc.items.find((i) => i.id === id)?.type !== 'note' && { auto: false }) } })
    }
  }
  if (arrange) ops.push({ op: 'arrange', ...arrange })
  const rev = b.side.rev
  const touched = b.apply([...ops, ...arrows(links)], 'agent')
  if (!note.talk) return memorize(), finish(b, touched, rev)
  const said = touched.length ? await finish(b, touched, rev) : ''
  const plan = talk(b, note.talk)
  memorize()
  return join(said, plan)
}

/** What to present, in this order. An id can be anything in a stop. */
function talk(b: Board, ids: string[]) {
  const stops = deck(b.snap.doc.items, b.snap.doc.arrows)
  const set = (id: string, turn?: number, skip?: boolean): Op => ({ op: 'set', id, props: { turn, skip } })
  const asked = ids.map((id) => {
    b.need(b.snap.doc, id)
    return stops.find((s) => s.id === id) ?? stops.find((s) => holds(s, [id])) ?? (() => { throw new Oops(`"${id}" cannot be presented by itself`) })()
  })
  const chosen = [...new Set(asked)]
  b.apply(chosen.length ? stops.map((s) => (chosen.includes(s) ? set(s.id, chosen.indexOf(s) + 1, false) : set(s.id, undefined, true))) : stops.map((s) => set(s.id)), 'agent')
  const now = deck(b.snap.doc.items, b.snap.doc.arrows).filter((s) => !s.out)
  const under = [...new Set(ids)].flatMap((id) => { const s = now.find((s) => s.slide && s.more.some((m) => m.id === id || m.ids.includes(id))); return s ? [`${id} is beside ${s.id}: press down there to see it`] : [] })
  const same = chosen.flatMap((s) => { const all = [...new Set(ids.filter((_, n) => asked[n] === s))]; return all.length > 1 && !under.some((u) => all.some((id) => u.startsWith(`${id} `))) ? [`${all.join(' and ')} are one stop: an arrow or a section joins them`] : [] })
  return join(`The talk: ${now.map((s, n) => `${n + 1} ${s.id}`).join(', ')}`, ...under, ...same)
}

/** Tries the memory change on a copy of the notes, so it can be refused before anything changes. Returns what saves it. */
function noting(b: Board, note: { remember?: string; forget?: string }) {
  const write = (s: Store) => {
    if (note.forget) s.forget(b.project, note.forget)
    if (note.remember) s.remember(b.project, note.remember)
  }
  let text = b.store.notes(b.project)
  write(Object.assign(Object.create(b.store), { notes: () => text, setNotes: (_: string, to: string) => void (text = to) }))
  return () => write(b.store)
}

async function finish(b: Board, touched: string[], rev: number) {
  if (b.side.rev === rev) return 'Nothing changed.'
  // A new arrow can fix or break the frames at its ends.
  const ends = b.snap.doc.arrows.filter((a) => touched.includes(a.id)).flatMap((a) => [a.from, a.to])
  const frames = [...new Set([...touched, ...ends])].filter((id): id is string => typeof id === 'string' && b.snap.html[id] !== undefined)
  // An open browser reports real heights and script errors. Give it a moment.
  if (frames.length && b.listeners.size) await sleep(1300)
  const items = touched.map((id) => b.snap.doc.items.find((i) => i.id === id)).filter((i) => !!i)
  const clash = b.clashes(touched)
  // With no page open, what was said about the frame before this change is old.
  if (!b.listeners.size) for (const id of frames) b.problems.delete(id)
  const trouble = b.report(frames)
  // Only when it happens, so it costs nothing otherwise.
  const to = items.length ? b.store.leads(b.project, b.canvas) : {}
  const lost = [...new Set(items.flatMap((i) => linksIn(i, b.snap.html[i.id])).filter((t) => !to[t]))]
  const state = join(lost.length ? `Links to names nothing has yet: ${lost.slice(0, 6).map((t) => `[[${t}]]`).join(', ')}` : '', trouble, clash.length ? `On top of each other: ${clash.slice(0, 6).join(', ')}${clash.length > 6 ? ` and ${clash.length - 6} more` : ''}` : frames.length && !trouble && b.listeners.size ? 'Checked in the browser: fits, no errors, nothing overlaps.' : '')
  // Shapes from a diagram: names are enough, positions would only cost tokens.
  if (items.length > 6) return join(`ok: ${items.map((i) => i.id).join(', ')}`, state, b.news())
  return join(`ok: ${items.map((i) => `${i.id} @${i.x},${i.y} ${i.w}x${i.h}`).join(', ') || touched.join(', ')}`, state, b.news())
}

const chatFile = (b: Board, name: string) => path.join(b.dir, '.chat', name)
/** A picture the user gave in the chat. It has a name there, and no place on the canvas. */
export function pictureOf(b: Board, name: string) {
  if (name !== path.basename(name) || b.snap.doc.items.some((i) => i.id === name)) return null
  const f = chatFile(b, name)
  const data = /\.(png|jpe?g|webp)$/i.test(name) && fs.existsSync(f) ? fs.readFileSync(f) : null
  const mime = data && pictureType(data)
  return mime ? { data: data.toString('base64'), mime } : null
}

export async function see(b: Board, ids: string[] | undefined, base: string) {
  const given = ids?.map((id) => pictureOf(b, id)).filter((p) => !!p) ?? []
  if (given.length) return { pictures: given, text: join(given.length < ids!.length ? 'Only the pictures. Call see again for what is on the canvas.' : '', b.news()) }
  const items = ids?.map((id) => b.need(b.snap.doc, id))
  const one = items?.length === 1 ? items[0] : undefined
  const shot: { data: string; errors: string[]; over?: number; wide?: number } =
    one?.type === 'html'
      ? await shoot(`${base}/frame/${b.name}/${one.id}`, one.w, one.h)
      : await shoot(`${base}/?shot=${encodeURIComponent(ids?.join(',') || 'all')}#${b.name}`, 1400, 900, 1200)
  return { image: shot.data, text: join(one?.type === 'html' && shot.over! > 6 ? `The content is ${shot.over}px taller than the frame, so the bottom is cut off.` : '', one?.type === 'html' && shot.wide! > 6 ? `The content is ${shot.wide}px wider than the frame.` : '', shot.errors.length ? `Script errors: ${shot.errors.join('; ')}` : '', b.news()) }
}

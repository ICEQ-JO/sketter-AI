// The .skit format: parse, serialize, edit, diff, layout.
// Pure functions only. Both the server and the browser import this file.

export const KINDS = ['stat', 'flow', 'chart', 'code', 'list', 'note'] as const
export type Kind = (typeof KINDS)[number]
export const CHARTS = ['bar', 'line', 'stairs']
export const THEMES = ['dither', 'paper']

export type Pos = { x: number; y: number }
export type Block = {
  id: string
  kind: Kind
  variant?: string // chart type, or code language
  text: string
  label?: string
  body: string[]
  pos?: Pos // only for loose notes on the canvas
}
export type Section = { id: string; title: string; sub?: string; pos?: Pos; blocks: Block[] }
export type Doc = {
  title: string
  sub?: string
  theme: string
  cols: number
  sections: Section[]
  notes: Block[]
}

export class SkitError extends Error {}

export const emptyDoc = (title = 'Untitled'): Doc => ({ title, theme: 'dither', cols: 3, sections: [], notes: [] })

// ---------- lines ----------

type Line = { n: number; indent: number; raw: string; bare: string[]; strings: string[]; pos?: Pos }

const TOKEN = /"((?:[^"\\]|\\.)*)"|@(-?\d+),(-?\d+)|([^\s"]+)/g
const ID = /^[a-zA-Z][\w-]*$/

const fail = (n: number, msg: string): never => {
  throw new SkitError(`line ${n}: ${msg}`)
}

function tokenize(raw: string, n: number): Line {
  const line: Line = { n, indent: raw.length - raw.trimStart().length, raw, bare: [], strings: [] }
  raw = raw.replace(/^((?:[^"]|"(?:[^"\\]|\\.)*")*?)\s\/\/.*$/, '$1') // trailing comment
  if ((raw.replace(/\\./g, '').match(/"/g) ?? []).length % 2) fail(n, 'unclosed quote')
  for (const m of raw.matchAll(TOKEN)) {
    if (m[1] !== undefined) line.strings.push(m[1].replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c)))
    else if (m[2] !== undefined) line.pos = { x: +m[2], y: +m[3] }
    else line.bare.push(m[4])
  }
  return line
}

export const quote = (s: string) =>
  `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n')}"`

const isKind = (s: string): s is Kind => (KINDS as readonly string[]).includes(s)

function dedent(lines: string[]) {
  while (lines.length && !lines.at(-1)!.trim()) lines.pop()
  const pad = Math.min(...lines.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length))
  return lines.map((l) => l.slice(pad).trimEnd())
}

function readBlock(line: Line, body: string[], taken: Set<string>): Block {
  const kind = line.bare[0] as Kind
  let rest = line.bare.slice(1)
  let variant: string | undefined
  if (kind === 'chart') {
    variant = rest.find((t) => CHARTS.includes(t)) ?? 'bar'
    rest = rest.filter((t) => t !== variant)
  } else if (kind === 'code') {
    // `code id lang` or `code id`
    variant = rest[1]
    rest = rest.slice(0, 1)
  }
  if (rest.length > 1) fail(line.n, `unexpected "${rest[1]}" (put text in quotes)`)
  let id = rest[0]
  if (id && !ID.test(id)) fail(line.n, `bad id "${id}"`)
  if (!id) {
    let i = 1
    while (taken.has(kind + i)) i++
    id = kind + i
  }
  taken.add(id)
  const b: Block = { id, kind, text: line.strings[0] ?? '', body: dedent(body) }
  if (variant) b.variant = variant
  if (line.strings[1]) b.label = line.strings[1]
  if (line.pos) b.pos = line.pos
  return b
}

// ---------- edit ----------

export type EditResult = { doc: Doc; replies: { ask: number; text: string }[] }

/** Apply .skit text to a doc. Existing ids are updated, new ids are added. All or nothing. */
export function applyEdit(before: Doc, text: string): EditResult {
  const doc = structuredClone(before)
  const replies: EditResult['replies'] = []
  const src = text.replace(/\t/g, '  ').split(/\r?\n/)
  let section: Section | undefined
  let i = 0

  const takeBody = (indent: number) => {
    const body: string[] = []
    while (i < src.length) {
      const l = src[i]
      if (l.trim() && l.length - l.trimStart().length <= indent) break
      body.push(l)
      i++
    }
    return body
  }

  while (i < src.length) {
    const raw = src[i++]
    if (!raw.trim() || raw.trimStart().startsWith('//')) continue
    const line = tokenize(raw, i)
    const [cmd, arg] = line.bare
    const str = line.strings[0]
    if (line.indent === 0) section = undefined

    if (section) {
      if (cmd === 'sub') section.sub = str || undefined
      else if (isKind(cmd)) {
        const s = section
        const b = readBlock(line, takeBody(line.indent), new Set(s.blocks.map((x) => x.id)))
        const at = s.blocks.findIndex((x) => x.id === b.id)
        if (at < 0) s.blocks.push(b)
        else s.blocks[at] = b
      } else fail(line.n, `unknown block "${cmd}". Use: ${KINDS.join(', ')}`)
      continue
    }

    switch (cmd) {
      case 'title': doc.title = str ?? ''; break
      case 'sub': doc.sub = str || undefined; break
      case 'theme':
        if (!THEMES.includes(arg)) fail(line.n, `unknown theme "${arg}". Use: ${THEMES.join(', ')}`)
        doc.theme = arg
        break
      case 'cols':
        if (!(+arg >= 1 && +arg <= 12)) fail(line.n, 'cols must be 1 to 12')
        doc.cols = Math.round(+arg)
        break
      case 'section': {
        if (!arg || !ID.test(arg)) fail(line.n, 'section needs an id: section intro "Title"')
        section = doc.sections.find((s) => s.id === arg)
        if (!section) {
          if (str === undefined) fail(line.n, `no section "${arg}". To add it, give it a title`)
          section = { id: arg, title: str!, blocks: [] }
          doc.sections.push(section)
        } else if (str !== undefined) section.title = str
        if (line.pos) section.pos = line.pos
        break
      }
      case 'note': {
        const b = readBlock(line, takeBody(0), new Set(doc.notes.map((x) => x.id)))
        const at = doc.notes.findIndex((x) => x.id === b.id)
        b.pos ??= doc.notes[at]?.pos ?? { x: 0, y: -220 }
        if (at < 0) doc.notes.push(b)
        else doc.notes[at] = b
        break
      }
      case 'del': {
        const t = find(doc, arg) ?? fail(line.n, `nothing called "${arg}"`)
        t.list.splice(t.index, 1)
        break
      }
      case 'move': {
        const t = find(doc, arg) ?? fail(line.n, `nothing called "${arg}"`)
        if (line.pos) {
          if (t.section && t.block) fail(line.n, 'blocks flow inside their section. Use: move a.b after c')
          t.item.pos = line.pos
        } else if (line.bare[2] === 'auto') delete t.item.pos
        else {
          const [where, ref] = line.bare.slice(2)
          const [item] = t.list.splice(t.index, 1)
          const at = t.list.findIndex((x) => x.id === ref?.split('.').at(-1))
          if (at < 0 || !['before', 'after'].includes(where))
            fail(line.n, 'use: move x after y, move x before y, move x @100,200, move x auto')
          t.list.splice(where === 'after' ? at + 1 : at, 0, item as never)
        }
        break
      }
      case 'set': {
        const path = arg?.split('.') ?? []
        const field = path.pop()!
        const t = find(doc, path.join('.')) ?? fail(line.n, `nothing called "${path.join('.')}"`)
        const fields = t.block ? ['text', 'label', 'variant', 'body'] : ['title', 'sub']
        if (!fields.includes(field)) fail(line.n, `no field "${field}". Use: ${fields.join(', ')}`)
        if (str === undefined) fail(line.n, 'set needs a quoted value')
        if (field === 'variant' && t.block?.kind === 'chart' && !CHARTS.includes(str!))
          fail(line.n, `chart type must be ${CHARTS.join(', ')}`)
        const item = t.item as unknown as Record<string, unknown>
        if (field === 'body') item.body = str ? str.split('\n') : []
        else if (str || field === 'text' || field === 'title') item[field] = str
        else delete item[field]
        break
      }
      case 'reply':
        if (!(+arg > 0) || !str) fail(line.n, 'use: reply 3 "what you did"')
        replies.push({ ask: +arg, text: str! })
        break
      default:
        fail(line.n, isKind(cmd) ? `"${cmd}" must be indented under a section` : `unknown command "${cmd}"`)
    }
  }
  return { doc, replies }
}

export const parse = (text: string): Doc => applyEdit(emptyDoc(), text).doc

type Found = {
  list: { id: string }[]
  index: number
  item: { id: string; pos?: Pos }
  section?: Section
  block?: Block
}

/** Find `section`, `section.block` or a loose note by address. */
export function find(doc: Doc, addr = ''): Found | undefined {
  const [a, b] = addr.split('.')
  const si = doc.sections.findIndex((s) => s.id === a)
  if (si >= 0) {
    const section = doc.sections[si]
    if (b === undefined) return { list: doc.sections, index: si, item: section, section }
    const bi = section.blocks.findIndex((x) => x.id === b)
    return bi < 0 ? undefined : { list: section.blocks, index: bi, item: section.blocks[bi], section, block: section.blocks[bi] }
  }
  const ni = doc.notes.findIndex((x) => x.id === a)
  return ni < 0 || b !== undefined ? undefined : { list: doc.notes, index: ni, item: doc.notes[ni], block: doc.notes[ni] }
}

// ---------- serialize ----------

const at = (p?: Pos) => (p ? ` @${p.x},${p.y}` : '')

function blockText(b: Block, pad = '') {
  const head = [b.kind, b.id, b.variant, quote(b.text), b.label && quote(b.label)].filter(Boolean).join(' ')
  return [pad + head + at(b.pos), ...b.body.map((l) => (l ? `${pad}  ${l}` : ''))].join('\n')
}

export function sectionText(s: Section) {
  return [
    `section ${s.id} ${quote(s.title)}${at(s.pos)}`,
    ...(s.sub ? [`  sub ${quote(s.sub)}`] : []),
    ...s.blocks.map((b) => blockText(b, '  ')),
  ].join('\n')
}

export function serialize(doc: Doc) {
  const head = [`title ${quote(doc.title)}`]
  if (doc.sub) head.push(`sub ${quote(doc.sub)}`)
  head.push(`theme ${doc.theme}`, `cols ${doc.cols}`)
  return [head.join('\n'), ...doc.sections.map(sectionText), ...(doc.notes.length ? [doc.notes.map((b) => blockText(b)).join('\n')] : [])].join('\n\n') + '\n'
}

/** One line per section: enough to know what exists, without the contents. */
export function outline(doc: Doc) {
  return [
    `title ${quote(doc.title)} · theme ${doc.theme} · cols ${doc.cols}`,
    ...doc.sections.map((s) => `${s.id} ${quote(s.title)}${at(s.pos)}: ${s.blocks.map((b) => b.id).join(' ') || '(empty)'}`),
    ...doc.notes.map((b) => blockText(b)),
  ].join('\n')
}

export function readAt(doc: Doc, addr: string) {
  const t = find(doc, addr)
  if (!t) return undefined
  return t.block ? blockText(t.block) : sectionText(t.section!)
}

// ---------- diff ----------

export type Change = { addr: string; text: string }

/** Describe what changed, one short line per thing. */
export function diff(a: Doc, b: Doc): Change[] {
  const out: Change[] = []
  for (const k of ['title', 'sub', 'theme', 'cols'] as const)
    if (a[k] !== b[k]) out.push({ addr: k, text: `${k} = ${typeof b[k] === 'string' ? quote(b[k]) : b[k] ?? 'none'}` })

  const blocks = (x: Block[], y: Block[], prefix: string) => {
    for (const o of x) if (!y.some((n) => n.id === o.id)) out.push({ addr: prefix + o.id, text: `- ${prefix}${o.id}` })
    for (const n of y) {
      const addr = prefix + n.id
      const o = x.find((v) => v.id === n.id)
      if (!o) out.push({ addr, text: `+ ${addr} (${n.kind})` })
      else {
        const parts: string[] = []
        if (o.kind !== n.kind) parts.push(`kind ${n.kind}`)
        for (const f of ['text', 'label', 'variant'] as const) if (o[f] !== n[f]) parts.push(`${f} = ${quote(n[f] ?? '')}`)
        if (o.body.join('\n') !== n.body.join('\n')) parts.push('body')
        if (at(o.pos) !== at(n.pos)) parts.push(`moved${at(n.pos)}`)
        if (parts.length) out.push({ addr, text: `~ ${addr}: ${parts.join(', ')}` })
      }
    }
  }

  for (const o of a.sections) if (!b.sections.some((n) => n.id === o.id)) out.push({ addr: o.id, text: `- section ${o.id}` })
  for (const n of b.sections) {
    const o = a.sections.find((s) => s.id === n.id)
    if (!o) {
      out.push({ addr: n.id, text: `+ section ${n.id}: ${n.blocks.map((x) => x.id).join(' ') || '(empty)'}` })
      continue
    }
    const parts: string[] = []
    if (o.title !== n.title) parts.push(`title = ${quote(n.title)}`)
    if (o.sub !== n.sub) parts.push(`sub = ${quote(n.sub ?? '')}`)
    if (at(o.pos) !== at(n.pos)) parts.push(n.pos ? `moved${at(n.pos)}` : 'back to grid')
    if (parts.length) out.push({ addr: n.id, text: `~ ${n.id}: ${parts.join(', ')}` })
    blocks(o.blocks, n.blocks, `${n.id}.`)
    const order = (x: Section, y: Section) => x.blocks.filter((v) => y.blocks.some((w) => w.id === v.id)).map((v) => v.id).join()
    if (order(o, n) !== order(n, o)) out.push({ addr: n.id, text: `~ ${n.id}: order ${n.blocks.map((x) => x.id).join(' ')}` })
  }
  const order = (x: Doc, y: Doc) => x.sections.filter((v) => y.sections.some((w) => w.id === v.id)).map((v) => v.id).join()
  if (order(a, b) !== order(b, a)) out.push({ addr: 'order', text: `order ${b.sections.map((s) => s.id).join(' ')}` })
  blocks(a.notes, b.notes, '')
  return out
}

// ---------- layout ----------

export const W = 960
export const H = 540
export const GAP_X = 120
export const GAP_Y = 170
export const HERO_H = 640

/** Every section is a 16:9 frame on a grid, unless someone moved it. */
export function layout(doc: Doc): Map<string, Pos> {
  return new Map(
    doc.sections.map((s, i) => [
      s.id,
      s.pos ?? { x: (i % doc.cols) * (W + GAP_X), y: Math.floor(i / doc.cols) * (H + GAP_Y) },
    ]),
  )
}

// ---------- block bodies ----------

export type Graph = { nodes: { id: string; hot: boolean; col: number; row: number }[]; edges: { from: string; to: string; label?: string; back: boolean }[]; cols: number; rows: number }

/** `A > B >yes> C` per line. Wrap a name in *stars* to highlight it. */
export function parseFlow(lines: string[]): Graph {
  const hot = new Set<string>()
  const names: string[] = []
  const edges: Graph['edges'] = []
  const name = (raw: string) => {
    const n = raw.trim().replace(/^\*(.*)\*$/, '$1')
    if (raw.trim() !== n) hot.add(n)
    if (n && !names.includes(n)) names.push(n)
    return n
  }
  for (const line of lines) {
    const parts = line.split(/\s*>(?:([^\s>][^>]*)>)?\s+/)
    let prev = name(parts[0])
    for (let i = 1; i < parts.length; i += 2) {
      const next = name(parts[i + 1])
      if (prev && next) edges.push({ from: prev, to: next, label: parts[i]?.trim(), back: false })
      prev = next
    }
  }
  // An edge that reaches a node still being walked closes a loop.
  const state = new Map<string, 1 | 2>()
  const walk = (n: string) => {
    state.set(n, 1)
    for (const e of edges) {
      if (e.from !== n) continue
      if (state.get(e.to) === 1) e.back = true
      else if (!state.has(e.to)) walk(e.to)
    }
    state.set(n, 2)
  }
  names.forEach((n) => state.has(n) || walk(n))
  const col = new Map(names.map((n) => [n, 0]))
  for (let pass = 0; pass < names.length; pass++)
    for (const e of edges) if (!e.back) col.set(e.to, Math.max(col.get(e.to)!, col.get(e.from)! + 1))
  const fill: number[] = []
  const nodes = names.map((id) => {
    const c = col.get(id)!
    fill[c] = (fill[c] ?? 0) + 1
    return { id, hot: hot.has(id), col: c, row: fill[c] - 1 }
  })
  return { nodes, edges, cols: Math.max(1, fill.length), rows: Math.max(1, ...fill) }
}

/** `label: 12` or plain `12`, one per line or split by commas. */
export function parseData(lines: string[]) {
  return lines
    .flatMap((l) => l.split(/,\s*/))
    .filter((s) => s.trim())
    .map((s) => {
      const m = s.match(/^(?:(.*?):)?\s*(-?[\d.]+)\s*(\*)?$/)
      return m ? { label: m[1]?.trim() ?? '', value: +m[2] || 0, hot: !!m[3] } : { label: s.trim(), value: 0, hot: false }
    })
}

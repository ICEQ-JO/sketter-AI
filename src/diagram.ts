// A few words of text become real shapes and arrows, laid out automatically.
import dagre from '@dagrejs/dagre'
import { wide } from './geometry.ts'
import { idOf } from './names.ts'
import { COLORS, FILLS, SHAPES, type Arrange, type ArrowStyle, type Doc, type Item } from './types.ts'

export type Node = { id: string; text: string; style: Partial<Item>; explicit: boolean }
export type Link = { from: string; to: string } & ArrowStyle
export type Parsed = { nodes: Node[]; links: Link[]; groups: { title: string; ids: string[]; color?: string }[]; down: boolean }

const has = <T extends string>(l: readonly T[], w: string): w is T => (l as readonly string[]).includes(w)
const LINES = ['curve', 'straight', 'elbow'] as const

/** Trailing "(cylinder, blue)" is style, but only if every word is one we know. */
function options(s: string, forLink: boolean): { rest: string; style: Record<string, unknown> } {
  const m = s.match(/^(.*?)\s*\(([^()]*)\)\s*$/)
  if (!m) return { rest: s.trim(), style: {} }
  const style: Record<string, unknown> = {}
  for (const w of m[2].toLowerCase().split(/[\s,،、，]+/).filter(Boolean)) {
    if (has(COLORS, w)) style.color = w
    else if (w === 'dashed' || w === 'dotted') style.dash = w
    else if (w === 'thick') style.weight = 3
    else if (w === 'clean') style.clean = true
    else if (forLink && has(LINES, w)) style.line = w
    else if (!forLink && has(SHAPES, w)) style.shape = w
    else if (!forLink && has(FILLS, w)) style.fill = w
    else if (!forLink && w === 'big') style.size = 32
    else if (!forLink && w === 'small') style.size = 16
    else return { rest: s.trim(), style: {} } // ordinary words in brackets
  }
  return { rest: m[1].trim(), style }
}

export function parseDiagram(text: string): Parsed {
  const nodes = new Map<string, Node>()
  const out: Parsed = { nodes: [], links: [], groups: [], down: false }
  const node = (raw: string) => {
    const id = idOf(raw) || fail(`"${raw}" is not a usable name`)
    if (!nodes.has(id)) nodes.set(id, { id, text: raw.trim(), style: {}, explicit: false })
    return id
  }
  let block: string[] | null = null // inside "group Name {"
  const fail = (m: string): never => {
    throw new Error(m)
  }
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim()
    if (!line || line.startsWith('//') || line.startsWith('#')) return
    const dir = line.match(/^direction:?\s+(right|down)$/i)
    if (dir) return void (out.down = dir[1].toLowerCase() === 'down')
    if (line === '}') return void (block = null)
    const open = line.match(/^group\s+(.+?)\s*[:：]?\s*\{$/i)
    if (open) {
      const { rest, style } = options(open[1], false)
      out.groups.push({ title: rest, ids: (block = []), color: style.color as string })
      return
    }
    // "Name | what it means" is a card.
    const bar = line.indexOf(' | ')
    if (bar > 0) {
      const m = line.slice(0, bar).match(/^([\p{L}\p{N}\p{M}_ -]+)[:：]\s*(.+)$/u)
      const { rest, style } = options(line.slice(bar + 3), false)
      const name = m ? m[2] : line.slice(0, bar)
      let id = node(m ? m[1] : name)
      // The same name in two groups is two cards.
      const first = id
      for (let k = 2; !m && nodes.get(id)!.explicit; k++) nodes.has((id = `${first}-${k}`)) || nodes.set(id, { id, text: name, style: {}, explicit: false })
      nodes.set(id, { id, text: `${name.trim()}\n${rest}`, style: { card: true, ...style }, explicit: true })
      block?.push(id)
      return
    }
    const group = line.match(/^group\s+(.+?)[:：]\s*(.+)$/i)
    if (group) {
      const { rest, style } = options(group[1], false)
      return void out.groups.push({ title: rest, ids: group[2].split(/[,،、，]/).map(node), color: style.color as string })
    }
    // "a > b > c: label (dashed)". A colon before the first arrow means it is a node label.
    const arrow = line.search(/\s<?>\s/)
    const colons = line.replace(/：/g, ':') // the full-width one, as typed in Chinese and Japanese
    const colon = colons.indexOf(':')
    if (arrow >= 0 && (colon < 0 || arrow < colon)) {
      const at = colons.indexOf(':', arrow)
      const { rest, style } = options(at < 0 ? line : line.slice(at + 1), true)
      const path = (at < 0 ? rest : line.slice(0, at)).split(/\s(<?>)\s/)
      if (path.some((p) => !p.trim())) fail(`line ${i + 1}: an arrow needs a name on both sides`)
      for (let k = 2; k < path.length; k += 2) out.links.push({ from: node(path[k - 2]), to: node(path[k]), ...(path[k - 1] === '<>' && { start: 'arrow' as const }), ...(at >= 0 && rest && k === path.length - 1 ? { label: rest } : {}), ...style })
      return
    }
    const m = line.match(/^([^:：]+)[:：]\s*(.+)$/)
    const { rest, style } = options(m ? m[2] : line, false)
    const id = node(m ? m[1] : rest)
    nodes.set(id, { id, text: rest || nodes.get(id)!.text, style, explicit: true })
    block?.push(id)
  })
  out.nodes = [...nodes.values()]
  return out
}

/** Room for the text, in the hand-drawn font. */
export function sizeFor(text: string, size = 22, shape = 'round') {
  const words = text.split('\n').map((l) => wide(l) * size * 0.56)
  const w = Math.min(300, Math.max(...words))
  const lines = words.reduce((a, l) => a + Math.max(1, Math.ceil(l / 270)), 0)
  const roomy = shape === 'diamond' || shape === 'triangle' ? 1.7 : shape === 'ellipse' || shape === 'hexagon' || shape === 'cloud' ? 1.35 : 1
  const head = shape === 'cylinder' ? 26 : 0
  if (shape === 'person') return { w: Math.max(110, Math.round((w + 20) / 10) * 10), h: 150 }
  return { w: Math.max(130, Math.round(((w + 48) * roomy) / 10) * 10), h: Math.max(70, Math.round(((lines * size * 1.3 + 34) * roomy + head) / 10) * 10) }
}

/** Room for a heading. The page measures the real words later; until then nothing should land on them. */
export function headSize(text: string, size = 52) {
  const lines = text.split('\n').map((l) => wide(l) * 0.52)
  return { w: Math.round(Math.min(26, Math.max(1, ...lines)) * size), h: Math.round(lines.reduce((n, l) => n + Math.max(1, Math.ceil(l / 25)), 0) * size * 1.16) }
}

export const CARD = 270
export function cardSize(text: string) {
  const [name, ...rest] = text.split('\n')
  const lines = (s: string, px: number) => Math.max(1, Math.ceil((wide(s) * px) / (CARD - 40)))
  return { w: CARD, h: 30 + lines(name, 11.2) * 26 + (rest.length ? lines(rest.join(' '), 8.4) * 21 : 0) }
}

/** Sets of things with no arrows: each set is a stack, and the stacks fill a wide board. */
export function layoutBoard(sets: Box[][]) {
  const [gap, padX, padY, between] = [16, 30, 34, 70]
  const stacks = sets.map((s) => ({ s, w: Math.max(...s.map((b) => b.w)) + padX * 2, h: s.reduce((a, b) => a + b.h + gap, -gap) + padY * 2 }))
  const colW = Math.max(...stacks.map((k) => k.w)) + between
  const pack = (n: number) => {
    const tall = Array<number>(n).fill(0)
    const at = stacks.map((k) => {
      const c = tall.indexOf(Math.min(...tall))
      const y = tall[c]
      tall[c] += k.h + between + 20
      return { x: c * colW, y }
    })
    return { at, ratio: (n * colW) / Math.max(...tall) }
  }
  const tries = stacks.map((_, i) => pack(i + 1))
  const best = tries.reduce((a, b) => (Math.abs(Math.log(b.ratio / 1.7)) < Math.abs(Math.log(a.ratio / 1.7)) ? b : a))
  const out = new Map<string, { x: number; y: number }>()
  stacks.forEach((k, i) => {
    let y = best.at[i].y + padY
    for (const b of k.s) out.set(b.id, { x: best.at[i].x + padX, y }), (y += b.h + gap)
  })
  return out
}

type Box = { id: string; w: number; h: number }
type Wire = { from: string; to: string; label?: string }
type Spots = Map<string, { x: number; y: number }>

const extent = (boxes: Box[], at: Spots) => {
  const [x, y] = [Math.min(...boxes.map((b) => at.get(b.id)!.x)), Math.min(...boxes.map((b) => at.get(b.id)!.y))]
  return { x, y, w: Math.max(...boxes.map((b) => at.get(b.id)!.x + b.w)) - x, h: Math.max(...boxes.map((b) => at.get(b.id)!.y + b.h)) - y }
}
const off = (e: { w: number; h: number }) => Math.abs(Math.log(e.w / e.h / 1.7))

/** One flow, unless that makes a strip too long to look at. Then every group is laid out by itself and the groups are packed like a page. */
export function layoutFlow(boxes: Box[], links: Wire[], down: boolean, groups: string[][] = []): Spots {
  const plain = layoutGraph(boxes, links, down, groups)
  const sets = groups.map((ids) => boxes.filter((b) => ids.includes(b.id))).filter((s) => s.length)
  if (boxes.length <= 12 || sets.length < 2 || off(extent(boxes, plain)) < 0.75) return plain
  const grouped = new Set(sets.flat().map((b) => b.id))
  for (const b of boxes) if (!grouped.has(b.id)) sets.push([b])
  const home = new Map(sets.flatMap((s, i) => s.map((b) => [b.id, i] as const)))
  const pad = 30
  const blocks = sets.map((s, i) => {
    const own = links.filter((l) => home.get(l.from) === i && home.get(l.to) === i)
    const [at, e] = [false, true].map((d) => layoutGraph(s, own, d)).map((at) => [at, extent(s, at)] as const).reduce((a, b) => (off(b[1]) < off(a[1]) ? b : a))
    return { id: String(i), s, at, e, w: e.w + pad * 2, h: e.h + pad * 2 }
  })
  const across = links.filter((l) => home.has(l.from) && home.has(l.to) && home.get(l.from) !== home.get(l.to)).map((l) => ({ from: String(home.get(l.from)), to: String(home.get(l.to)) }))
  // Read the groups in the order things flow through them.
  const order = layoutGraph(blocks, across, false)
  const line = [...blocks].sort((a, b) => order.get(a.id)!.x + a.w / 2 - order.get(b.id)!.x - b.w / 2)
  const rows = (width: number) => {
    const at: Spots = new Map()
    let [x, y, tall] = [0, 0, 0]
    for (const b of line) {
      if (x && x + b.w > width) (y += tall + 130), (x = 0), (tall = 0)
      at.set(b.id, { x, y })
      x += b.w + 130
      tall = Math.max(tall, b.h)
    }
    return at
  }
  const reach = (at: Spots) => {
    const mid = (id: string) => ({ x: at.get(id)!.x + blocks[+id].w / 2, y: at.get(id)!.y + blocks[+id].h / 2 })
    const e = extent(blocks, at)
    return across.reduce((n, l) => n + Math.hypot(mid(l.from).x - mid(l.to).x, mid(l.from).y - mid(l.to).y), 0) / Math.max(1, across.length) / Math.hypot(e.w, e.h)
  }
  const tries = [order, layoutGraph(blocks, across, true), ...line.map((_, i) => rows(line.slice(0, i + 1).reduce((n, b) => n + b.w + 130, 0)))]
  const cost = (at: Spots) => off(extent(blocks, at)) + reach(at)
  const best = tries.reduce((a, b) => (cost(b) < cost(a) ? b : a))
  return new Map(blocks.flatMap((k) => k.s.map((b) => [b.id, { x: Math.round(best.get(k.id)!.x + pad + k.at.get(b.id)!.x - k.e.x), y: Math.round(best.get(k.id)!.y + pad + k.at.get(b.id)!.y - k.e.y) }] as const)))
}

export function layoutGraph(boxes: Box[], links: Wire[], down: boolean, groups: string[][] = []) {
  const g = new dagre.graphlib.Graph({ compound: true, multigraph: true })
  g.setGraph({ rankdir: down ? 'TB' : 'LR', nodesep: 50, ranksep: 90, marginx: 0, marginy: 0 })
  g.setDefaultEdgeLabel(() => ({}))
  for (const b of boxes) g.setNode(b.id, { width: b.w, height: b.h })
  groups.forEach((ids, i) => {
    g.setNode(`group:${i}`, {})
    for (const id of ids) if (g.hasNode(id)) g.setParent(id, `group:${i}`)
  })
  links.forEach((l, i) => {
    if (l.from !== l.to && g.hasNode(l.from) && g.hasNode(l.to)) g.setEdge(l.from, l.to, l.label ? { width: wide(l.label) * 10 + 16, height: 26, labelpos: 'c' } : {}, String(i))
  })
  dagre.layout(g)
  return new Map(boxes.map((b) => {
    const p = g.node(b.id)
    return [b.id, { x: Math.round(p.x - b.w / 2), y: Math.round(p.y - b.h / 2) }]
  }))
}

/** New places for some items, keeping the top left corner where it was. */
export function arrange(doc: Doc, ids: string[], as: Arrange, gap = 80): Map<string, { x: number; y: number }> {
  const list = doc.items.filter((i) => ids.includes(i.id)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
  const [x0, y0] = [Math.min(...list.map((i) => i.x)), Math.min(...list.map((i) => i.y))]
  if (as === 'flow-right' || as === 'flow-down') {
    const links = doc.arrows.flatMap((a) => (typeof a.from === 'string' && typeof a.to === 'string' && ids.includes(a.from) && ids.includes(a.to) ? [{ from: a.from, to: a.to, label: a.label }] : []))
    const pos = layoutGraph(list, links, as === 'flow-down')
    const [mx, my] = [Math.min(...[...pos.values()].map((p) => p.x)), Math.min(...[...pos.values()].map((p) => p.y))]
    return new Map([...pos].map(([id, p]) => [id, { x: p.x - mx + x0, y: p.y - my + y0 }]))
  }
  const cols = as === 'row' ? Infinity : as === 'column' ? 1 : Math.ceil(Math.sqrt(list.length))
  const out = new Map<string, { x: number; y: number }>()
  let [x, y, tall] = [x0, y0, 0]
  list.forEach((i, k) => {
    if (k && k % cols === 0) (x = x0), (y += tall + gap), (tall = 0)
    out.set(i.id, { x, y })
    x += i.w + gap
    tall = Math.max(tall, i.h)
  })
  return out
}

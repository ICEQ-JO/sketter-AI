// A project, or one canvas of it, in a single file that opens in any browser, and the way back.
import fs from 'node:fs'
import path from 'node:path'
import { keep, MIME } from './files.ts'
import type { Lives } from './live.ts'
import { apart, baseOf, slug } from './names.ts'
import { Oops, Store } from './store.ts'
import { COLORS, FILLS, SHAPES, TYPES, type Arrow, type Item, type Op, type Tree } from './types.ts'
import type { Ref } from './wiki.ts'

type Sheet = { name: string; items: Item[]; arrows: Arrow[]; html: Record<string, string>; lives: Lives; leads: Record<string, Ref | null> }
export type Pack = { skitter: 1; project: string; tree: Tree[number]; design: string; sheets: Sheet[]; files: Record<string, { type: string; data: string }>; frame: { css: string; js: string } }

const OPEN = '<script type="application/json" id="skitter-pack">'
const local = (src?: string) => (src && !/^https?:/.test(src) ? [src] : [])
const NET = new Set(['youtube', 'x', 'linkedin', 'embed', 'web'])

const ROOM = 280e6 // of files. They grow by a third on the way, and what is sent has to open again
/** A file with far more than anyone draws would keep Skitter busy for minutes. */
function fits(sheets: Sheet[]) {
  if (sheets.length > 500 || sheets.reduce((n, s) => n + s.items.length + s.arrows.length, 0) > 50_000) throw new Oops('That is too much for one file. 500 canvases, and 50,000 things and arrows, fit.')
}

/** What goes in. Chats, notes for agents and marks stay here. */
export function pack(store: Store, project: string, canvas: string | undefined, frame: Pack['frame']): Pack {
  const tree = store.tree().find((t) => t.project === project)
  if (!tree) throw new Oops(`no project "${project}"`)
  // A version goes as a canvas of its own, under the name of the one it was copied from.
  const names = (canvas ? [canvas] : tree.canvases.filter((c) => c.count && !c.broken).map((c) => c.name))
  if (!names.length) throw new Oops('There is nothing to send yet.')
  const inside = (r: Ref | null) => (r && r.project === project && names.includes(r.canvas) ? { ...r, canvas: baseOf(r.canvas) } : null)
  const sheets = names.map((name): Sheet => {
    const b = store.get(project, name)
    const items = b.snap.doc.items.filter((i) => i.type !== 'mark')
    return { name: baseOf(name), items, arrows: b.snap.doc.arrows, html: b.snap.html, lives: Object.fromEntries(Object.entries(b.lives).filter(([id]) => b.snap.html[id] !== undefined)), leads: Object.fromEntries(Object.entries(store.leads(project, name)).map(([k, r]) => [k, inside(r)])) }
  })
  fits(sheets)
  const files: Pack['files'] = {}
  const used = [...new Set(sheets.flatMap((s) => s.items.flatMap((i) => [...local(i.src), ...local(i.meta?.snap)])))].map((src) => ({ src, f: path.join(store.assets(project), path.basename(src)) })).filter(({ f }) => fs.existsSync(f)).map((x) => ({ ...x, size: fs.statSync(x.f).size }))
  const all = used.reduce((n, u) => n + u.size, 0)
  if (all > ROOM) {
    const big = used.toSorted((a, b) => b.size - a.size)[0]
    throw new Oops(`This is too big for one file. Its pictures, videos and documents are ${Math.round(all / 1e6)} MB, and ${ROOM / 1e6} MB fit. The biggest is ${big.src}, ${Math.round(big.size / 1e6)} MB. ${names.length > 1 ? 'Send fewer canvases, or' : 'You can'} put big videos online and add their link instead.`)
  }
  for (const { src, f } of used) files[src] = { type: MIME[path.extname(f).toLowerCase()] ?? 'application/octet-stream', data: fs.readFileSync(f).toString('base64') }
  // What was last said to an agent is not for others.
  const cards = canvas && canvas !== baseOf(canvas) ? [{ ...store.sketch(project, canvas), name: baseOf(canvas) }] : tree.canvases.filter((c) => names.includes(c.name))
  const canvases = cards.map((c) => ({ ...c, last: '', busy: false, marks: 0 }))
  return { skitter: 1, project, tree: { ...tree, canvases }, design: store.design(project, canvas), sheets, files, frame }
}

/** The viewer with a pack in it. */
export const wrap = (viewer: string, p: Pack) => viewer.replace(`${OPEN}</script>`, () => `${OPEN}${JSON.stringify(p).replace(/</g, '\\u003c')}</script>`)

/** What to say before it is saved. */
export function facts(p: Pack, viewer: number) {
  const items = p.sheets.flatMap((s) => s.items)
  return { things: items.length, canvases: p.sheets.length, net: items.filter((i) => NET.has(i.type)).length, bytes: viewer + JSON.stringify(p).length, big: Object.entries(p.files).map(([name, f]) => ({ name, bytes: f.data.length })).sort((a, b) => b.bytes - a.bytes).slice(0, 3).filter((f) => f.bytes > 5e6) }
}

const word = (v: unknown) => typeof v === 'string'
const yes = (v: unknown) => typeof v === 'boolean'
const from = (least: number, most: number) => (v: unknown) => typeof v === 'number' && v >= least && v <= most
const of = (...list: readonly unknown[]) => (v: unknown) => list.includes(v)
const FAR = from(-1e7, 1e7)
const LINE = { color: of(...COLORS), dash: of('solid', 'dashed', 'dotted'), weight: of(1, 2, 3), clean: yes }
const ITEM = { ...LINE, id: word, type: of(...TYPES), title: word, text: word, src: word, group: word, x: FAR, y: FAR, w: from(1, 1e6), h: from(1, 1e6), auto: yes, shape: of(...SHAPES), fill: of(...FILLS), font: of('hand', 'clean', 'mono', 'pixel'), size: from(1, 1e5), pts: (v: unknown) => Array.isArray(v) && v.every(Number.isFinite), card: yes, turn: FAR, skip: yes }
const META = { title: word, description: word, image: word, site: word, snap: word, frameable: yes, live: yes, page: yes }
const SIDE = of('top', 'right', 'bottom', 'left')
const TIP = of('none', 'arrow', 'dot')
const END = (v: unknown) => word(v) || (FAR((v as { x?: number })?.x) && FAR((v as { y?: number })?.y))
const ARROW = { ...LINE, id: word, from: END, to: END, label: word, line: of('curve', 'straight', 'elbow'), start: TIP, end: TIP, fromSide: SIDE, toSide: SIDE }
/** Only what a thing can have, and only when it is of the right kind. One wrong value can keep a whole canvas from showing. */
const only = <T extends object>(o: T, can: Record<string, (v: unknown) => boolean>) => Object.fromEntries(Object.entries(o ?? {}).filter(([k, v]) => Object.hasOwn(can, k) && can[k](v))) as T
const NEEDS = /^(image|video|audio|pdf|docx|youtube|x|linkedin|embed|web)$/

/** A file can come from anyone. Its web addresses go straight into the app's page, so only real ones pass. */
const HOSTS: Partial<Record<Item['type'], RegExp>> = { youtube: /^www\.youtube(-nocookie)?\.com$/, x: /^platform\.twitter\.com$/, linkedin: /^www\.linkedin\.com$/ }
export function safe(i: Item, files: Map<string, string>): Item | null {
  const { src, meta: about, ...rest } = only(i, { ...ITEM, meta: (v) => !!v && typeof v === 'object' })
  if (!rest.id || !rest.type) return null
  const meta = about && only(about, META)
  const image = meta?.image && /^https:\/\//.test(meta.image) ? meta.image : undefined
  const more = meta && { meta: { ...meta, image, snap: meta.snap && files.get(meta.snap) } }
  if (src === undefined) return NEEDS.test(i.type) ? null : ({ ...rest, ...more } as Item)
  if (files.has(src)) return NET.has(i.type) ? null : ({ ...rest, ...more, src: files.get(src) } as Item)
  const url = URL.canParse(src) ? new URL(src) : null
  if (!url || !/^https?:$/.test(url.protocol) || /^(\[|\d+\.\d+\.\d+\.\d+$)|\.(local|localhost|internal|lan)$|^[^.]+$/.test(url.hostname.replace(/\.$/, '')) || (HOSTS[i.type] && !HOSTS[i.type]!.test(url.hostname))) return null
  return { ...rest, ...more, src } as Item
}

/** Opens a sent file as a project of its own. Nothing that is here is touched. */
export function unpack(store: Store, text: string): { project: string; canvas: string } {
  const at = text.indexOf(OPEN)
  let p: Pack
  try {
    p = JSON.parse(text.slice(at + OPEN.length, text.indexOf('</script>', at)))
  } catch {
    throw new Oops('That is not a canvas sent from Skitter.')
  }
  if (at < 0 || p?.skitter !== 1 || !Array.isArray(p.sheets) || !p.sheets.length) throw new Oops('That is not a canvas sent from Skitter.')
  if (p.sheets.every((s) => Array.isArray(s?.items) && Array.isArray(s.arrows))) fits(p.sheets)
  // It is made out of sight and moved in when it is whole. So a stop halfway leaves nothing, its links cannot lead to things that are here, and there is no step to undo.
  const dir = fs.mkdtempSync(path.join(store.dir, '.opening-'))
  try {
    const aside = new Store(dir)
    const project = apart(slug(String(p.project))) || 'from-a-file'
    const canvas = lay(aside, project, p)
    return { project: store.adopt(aside, project), canvas }
  } catch (e) {
    // A full disk says so itself.
    throw e instanceof Oops || (e as NodeJS.ErrnoException).code ? e : new Oops('That file is damaged. Nothing was opened.')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

/** Puts what is in a file on canvases, and returns the name of the first. */
function lay(store: Store, project: string, p: Pack) {
  const names: string[] = []
  const files = new Map<string, string>()
  for (const s of p.sheets) {
    const base = apart(slug(String(s.name))) || 'canvas'
    let name = base
    for (let n = 2; names.includes(name) || name === 'assets'; n++) name = `${base}-${n}`
    const b = store.get(project, name, true)
    if (!names.length) {
      for (const [f, { data }] of Object.entries(p.files ?? {})) files.set(f, keep(store.assets(project), path.basename(f), Buffer.from(String(data), 'base64')))
      if (typeof p.design === 'string') b.apply([{ op: 'design', css: p.design }], 'user')
    }
    names.push(name)
    const items = s.items.filter((i) => i?.type !== 'mark').flatMap((i) => safe(i, files) ?? [])
    // Each section goes behind what is there, so the last one is added first.
    const order = [...items.filter((i) => i.type === 'section').reverse(), ...items.filter((i) => i.type !== 'section')]
    const got = b.apply(order.map((item): Op => ({ op: 'add', item: { ...item, id: apart(item.id) }, ...(item.type === 'html' && { html: String(s.html?.[item.id] ?? '') }) })), 'user')
    // An id can come out different, such as a long one that ends in a number.
    const ids = new Map(order.map((i, n) => [i.id, got[n]]))
    const end = (e: Arrow['from']) => (typeof e === 'string' ? ids.get(e) : e)
    b.apply(s.arrows.map((a) => only(a, ARROW)).flatMap((a): Op[] => { const [from, to] = [end(a.from), end(a.to)]; return from && to && from !== to ? [{ op: 'arrow', arrow: { ...a, from, to } }] : [] }), 'user')
    if (s.lives) b.hearLive(Object.fromEntries(Object.entries(s.lives).flatMap(([id, v]) => (ids.has(id) ? [[ids.get(id)!, v]] : []))), 'file')
  }
  if (names.length > 1) store.setOrder(project, names)
  return names[0]
}

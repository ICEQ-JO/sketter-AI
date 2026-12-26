import { memory } from './agent.ts'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { LINK } from './desktop.ts'
import { brains, pickBrain } from './brains.ts'
import { heading, nameOf } from './areas.ts'
import { draft } from './draft.ts'
import { agentOf, Oops, type Board, type Snap } from './store.ts'
import { open, type Heard, type Say, type Start, type Talk } from './talk.ts'
import { baseOf } from './names.ts'
import { EFFORTS, type Brain, type Chat, type Effort, type Msg, type Said } from './types.ts'
import { carryFiles, moment, nameFor, snapAt } from './versions.ts'
import { bounds, type Rect } from './geometry.ts'

export const available = () => brains().some((b) => b.here)

const WORDS: Record<string, string> = { list: 'Looking around', read: 'Reading the canvas', write: 'Designing', diagram: 'Drawing a diagram', edit: 'Editing', see: 'Checking how it looks', changes: 'Checking your changes', WebSearch: 'Searching the web', WebFetch: 'Reading a page' }

type Pick = { brain?: string; model?: string; effort?: string }
export type Ask = Pick & { chat?: string; text?: string; about?: string[]; pick?: string; marks?: string[]; pics?: string[]; now?: boolean; ways?: number }
type Waiting = Said & { id: string }

/** One turn: from what was said until the agent is done. */
type Turn = { board: Board; chat: Chat; reply: Msg; had: Set<string>; rev: number; seen: number; t0: number; tool: string; written: string; sketched: number; stopped: boolean; end(): void }
/** An agent that is open. It stays so for a while after a turn, because starting it again takes time. */
type Live = { talk: Talk; how: string; at: number; idle?: NodeJS.Timeout; steering: Map<string, Waiting> }

const live = new Map<string, Live>()
const turns = new Map<string, Turn>()
const REST = 4 * 60_000
const RESTING = 3 // each takes a few hundred MB
const UNDOS = 8 // every change on the canvas is also made in each of these

const find = (b: Board, id: unknown) => b.side.chats.find((c) => c.id === id) ?? fail('That thread is gone.')
const fail = (why: string): never => { throw new Oops(why) }
const show = (b: Board, c: Chat) => (c.way && mirror(b, c), b.saveSide(), b.pushChat(c))

// ---------- saying something ----------

export function ask(b: Board, a: Ask, port: number) {
  if (!available()) throw new Oops('The chat needs Claude Code, Codex or OpenCode on this computer. Install one and sign in, then try again. You can also connect any agent through MCP.')
  const said = hear(b, a)
  const chat = a.chat ? b.side.chats.find((c) => c.id === a.chat) ?? begin(b, said.text) : begin(b, said.text)
  if (chat.busy) {
    a.now ? steer(b, chat, said, port) : ((chat.queue ??= []).push(said), show(b, chat))
    return { chat: chat.id }
  }
  choose(chat, a)
  if (chat.unnamed) named(b, chat, said.text)
  const ways = Math.min(3, Math.floor(Number(a.ways) || 1))
  ways > 1 ? split(b, chat, said, ways, port) : run(b, chat, said, port)
  return { chat: chat.id }
}

/** A copy is called after the first thing that is different in it. */
function named(b: Board, chat: Chat, text: string) {
  delete chat.unnamed
  chat.title = text.slice(0, 48)
  if (b.side.try) (b.side.try.name = nameFor(text)), b.store.tell(b)
}

function hear(b: Board, a: Ask): Waiting {
  const marks = b.snap.doc.items.filter((i) => i.type === 'mark' && a.marks?.includes(i.id))
  const pics = (a.pics ?? []).filter((n) => fs.existsSync(picture(b, n)))
  // Marks and pictures can speak for themselves.
  const text = String(a.text ?? '').trim() || (marks.length === 1 ? marks[0].text ?? '' : marks.length ? `Do my ${marks.length} marks` : pics.length ? 'Look at this' : '')
  if (!text) throw new Oops('Write a message first.')
  const about = (a.about ?? []).filter((id) => b.snap.doc.items.some((i) => i.id === id))
  return { id: randomUUID(), text, ...(about.length && { about }), ...(pics.length && { pics }), ...(a.pick && { pick: String(a.pick).slice(0, 400) }), ...(marks.length && { marks: marks.map((m) => ({ id: m.id, text: m.text ?? '', on: m.quote || m.el || m.on })) }) }
}

function begin(b: Board, title: string) {
  const chat: Chat = { id: randomUUID(), title: title.slice(0, 48), msgs: [], at: Date.now() }
  b.side.chats.unshift(chat)
  return chat
}

function choose(chat: Chat, a: Pick) {
  const was = chat.brain ?? 'claude'
  const brain = pickBrain(a.brain, was)!
  // Another agent has not heard any of this yet.
  if (was !== brain) delete chat.session, delete chat.fork, delete chat.full
  Object.assign(chat, { brain, model: a.model || undefined, effort: EFFORTS.includes(a.effort as Effort) ? a.effort : undefined })
}

/** The words that go to the agent, with what it needs to know around them. */
function words(b: Board, chat: Chat, said: Said, first: boolean) {
  const known = first || chat.fork
  const context = [
    `Canvas: ${b.name}`,
    said.about?.length && `Selected by the user: ${said.about.join(', ')}`,
    said.pics?.length && `Pictures with this message: ${said.pics.map((p) => `"${p}"`).join(', ')}. When one is there for its style, take its colors, type, spacing, shapes and mood, not its words or subject. They are not on the canvas. To put one there: write with file.`,
    said.pick && `Pointing at: ${said.pick}`,
    chat.fork && !chat.way && 'This conversation is a copy that goes its own way from here, on its own copy of the canvas. The name above is for your tools only, the user just sees a copy. It is now:',
    unpicked(b, chat),
    first ? `${memory(b)}\n\n${b.outline()}\n\ndesign.css:\n${b.store.design(b.project, b.canvas)}` : chat.fork ? b.outline() : agentOf.run(chat.id, () => b.news()),
    said.marks?.length && !first && b.marks(said.marks.map((m) => m.id)),
    chat.way && `You are one of ${chat.way.of} agents that each draw their own answer to this at the same moment. They stand side by side, and the user keeps one. Yours is number ${chat.way.n}: take the ${['most obvious and clearest', 'boldest and least expected', 'simplest, with the fewest parts'][chat.way.n - 1]} approach, so they really differ. Give it one heading: the subject, a colon, and two to four plain words that say what is different about yours, like "Login flow: who does what". End every id with "-${chat.way.n}". Add new things only: what was there before cannot be changed. Reply with one short sentence.`,
    first && chat.msgs.length > 0 && `Earlier in this conversation:\n${recap(chat)}`,
  ].filter(Boolean)
  if (known) agentOf.run(chat.id, () => b.news()) // the outline already covers it
  return `<context>\n${context.join('\n')}\n</context>\n\n${said.text}`
}

/** The end of a conversation, short enough to pass on. */
const recap = (c: Chat) => c.msgs.map((m) => `${m.role === 'user' ? 'User' : 'Agent'}: ${m.pics?.length ? `(with pictures ${m.pics.join(', ')}) ` : ''}${m.text.slice(0, 1500)}`).join('\n').slice(-8000)

// ---------- a turn ----------

function run(b: Board, chat: Chat, said: Waiting, port: number) {
  const reply: Msg = { id: randomUUID(), role: 'agent', text: '', steps: [], at: Date.now(), brain: chat.brain, ...(chat.model && { model: chat.model }), ...(chat.effort && { effort: chat.effort }) }
  const prompt = (first: boolean): Say => ({ id: said.id, text: words(b, chat, said, first), ...(said.pics && { pics: said.pics.map((n) => ({ mime: MIME[path.extname(n)], data: fs.readFileSync(picture(b, n)).toString('base64') })) }) })
  const mine = { ...said, role: 'user' as const, at: Date.now() }
  const turn: Turn = { board: b, chat, reply, had: new Set(b.snap.doc.items.map((i) => i.id)), rev: b.side.rev, seen: b.side.rev, t0: Date.now(), tool: '', written: '', sketched: 0, stopped: false, end: () => {} }
  turns.set(chat.id, turn)
  if (!chat.way) moment(b, said.id)
  b.shadow(reply.id, chat.id)
  Object.assign(chat, { busy: true, status: 'Thinking', at: Date.now() })
  if (!chat.way) b.store.tell(b)
  const start = async () => {
    const fresh = !chat.session && !chat.fork
    let say: Say
    try {
      say = prompt(fresh) // before the message itself joins the conversation, so it is not in the recap too
    } finally {
      chat.msgs.push(mine, reply)
      show(b, chat)
    }
    let l: Live
    try {
      l = await opened(turn, port)
    } catch (e) {
      if (fresh || turn.stopped) throw e
      // The agent forgot this conversation, or cannot copy it. It gets told what was said instead.
      delete chat.session, delete chat.fork, delete chat.full
      const msgs = chat.msgs
      chat.msgs = msgs.slice(0, -2)
      try { say = prompt(true) } finally { chat.msgs = msgs }
      l = await opened(turn, port)
    }
    if (turns.get(chat.id) !== turn) return
    if (turn.stopped) return finish(turn, port)
    delete chat.fork
    l.talk.send(say)
  }
  start().catch((e) => {
    if (turns.get(chat.id) !== turn) return
    Object.assign(turn.reply, { error: !turn.stopped, text: turn.stopped ? turn.reply.text : String(e.message) })
    finish(turn, port)
  })
}

async function opened(turn: Turn, port: number): Promise<Live> {
  const { chat } = turn
  const how = [chat.brain, chat.model, chat.effort].join(' ')
  const was = live.get(chat.id)
  if (was?.how === how && !chat.fork) return clearTimeout(was.idle), was
  shut(chat.id)
  const mcp = LINK ?? { command: process.execPath, args: [path.join(import.meta.dirname, import.meta.filename.endsWith('.js') ? 'mcp.js' : 'mcp.ts')], env: {} }
  const start: Start = {
    link: { ...mcp, env: { ...mcp.env, SKITTER_PORT: String(port), SKITTER_CHAT: '1', SKITTER_AGENT: chat.id } },
    model: chat.model, effort: chat.effort, session: chat.fork?.session ?? chat.session,
    ...(chat.fork && { fork: { after: chat.fork.after, before: chat.fork.before } }),
    on: (h) => { const t = turns.get(chat.id); if (t) on(t, h, port); else if (h.session) chat.session = h.session },
    gone: (why) => {
      const l = live.get(chat.id)
      if (!l || l.talk !== talk) return
      clearTimeout(l.idle)
      live.delete(chat.id)
      const t = turns.get(chat.id)
      if (t) t.stopped || Object.assign(t.reply, { error: true, text: `${t.reply.text}\n\n${why || 'The agent stopped by itself.'}`.trim() }), finish(t, port)
    },
  }
  const talk: Talk = await open(chat.brain as Brain, start)
  // Stopped or deleted while it was starting.
  if (turns.get(chat.id) !== turn) return talk.close(), fail('Stopped.')
  const l: Live = { talk, how, at: Date.now(), steering: new Map() }
  live.set(chat.id, l)
  return l
}

function on(t: Turn, h: Heard, port: number) {
  const { board: b, chat } = t
  if (h.session) chat.session = h.session
  if (h.steered) heardSteer(t, h.steered)
  const { reply } = t
  if (h.status) chat.status = h.status
  if (h.think) chat.status = 'Thinking'
  if (h.tool) (t.tool = h.tool), (t.written = ''), (chat.status = WORDS[h.tool] ?? h.tool)
  if (h.writing) {
    t.written += h.writing
    sketch(t)
  }
  if (h.text !== undefined) reply.text += (reply.text && !reply.text.endsWith('\n\n') ? '\n\n' : '') + h.text
  if (h.more) reply.text += h.more
  if (h.step) {
    placed(t)
    const { input, name } = h.step
    const items = (input.items ?? input.changes) as { id?: string; title?: string; url?: string }[] | undefined
    const what = Array.isArray(items) ? [...new Set(items.map((i) => i?.title ?? i?.id ?? i?.url).filter(Boolean))].join(', ') : ((input.query ?? input.url ?? (Array.isArray(input.ids) ? input.ids.join(', ') : undefined) ?? input.title ?? (input.design ? 'design' : '')) as string)
    reply.steps!.push({ name: WORDS[name] ?? name, detail: String(what ?? '').slice(0, 120) })
  }
  if (h.tokens) {
    const n = reply.tokens ?? { fresh: 0, cached: 0, out: 0 }
    reply.tokens = { fresh: n.fresh + h.tokens.fresh, cached: n.cached + h.tokens.cached, out: n.out + h.tokens.out }
  }
  if (h.full !== undefined) chat.full = h.full
  if (h.point) reply.point = h.point
  if (h.result) reply.text ||= h.result
  if (h.error && !t.stopped) (reply.error = true), reply.text.includes(h.error) || (reply.text = `${reply.text}\n\n${h.error}`.trim())
  h.done ? finish(t, port) : soon(t)
}

/** Many small pieces arrive each second. The page hears about them together. */
const later = new Map<string, NodeJS.Timeout>()
function soon({ board, chat }: Turn) {
  if (!later.has(chat.id)) later.set(chat.id, setTimeout(() => (later.delete(chat.id), chat.way ? mirror(board, chat) : board.pushChat(chat)), 70))
}

/** Show the frame or diagram while it is being written. */
function sketch(t: Turn) {
  if (!t.board.listeners.size || Date.now() - t.sketched < 120) return
  t.sketched = Date.now()
  const d = agentOf.run(t.chat.id, () => draft(t.board, t.tool, t.written))
  if (d) t.board.pushDraft({ chat: t.chat.id, ...d })
}

/** What the last step did to the canvas is known once the next thing happens. */
function placed(t: Turn) {
  const step = t.reply.steps?.at(-1)
  const ids = [...new Set(t.board.side.log.filter((e) => e.who === t.chat.id && e.rev > t.seen).map((e) => e.id))].filter((id) => t.board.snap.doc.items.some((i) => i.id === id))
  if (step && ids.length) step.ids = ids.slice(0, 12)
  t.seen = t.board.side.rev
}

function finish(t: Turn, port: number) {
  const { board: b, chat, reply } = t
  if (turns.get(chat.id) !== t) return
  turns.delete(chat.id)
  clearTimeout(later.get(chat.id))
  later.delete(chat.id)
  placed(t)
  // People know a version by its tab, not by what the tools call it.
  if (b.base !== b.canvas) reply.text = reply.text.replace(/`?([\w\p{L}-]+\/[\w\p{L}-]+~\d+)`?/gu, (all, name) => (name === b.name ? 'this canvas' : all))
  chat.busy = false
  chat.at = Date.now()
  delete chat.status
  if (t.stopped) reply.stopped = true
  else if (!reply.text && !reply.error && !reply.steps?.length) Object.assign(reply, { error: true, text: 'The agent ended without an answer. Try again.' })
  // It no longer has this conversation. Next time it is told what was said.
  if (reply.error && !reply.point && /no (conversation|rollout|session|thread)\b.*found|(session|thread) not found/i.test(reply.text)) delete chat.session
  reply.secs = Math.round((Date.now() - t.t0) / 1000)
  // What came out of this turn, so people can jump to it or take it back.
  const mine = b.side.log.filter((e) => e.who === chat.id && e.rev > t.rev)
  const things = b.snap.doc.items.filter((i) => mine.some((e) => e.id === i.id))
  const fresh = things.filter((i) => !t.had.has(i.id))
  const pool = fresh.length ? fresh : things
  const named = [...new Set([...pool.filter(heading), ...pool.filter((i) => i.type === 'section'), ...pool.filter((i) => !['text', 'section', 'shape', 'ink'].includes(i.type))])]
  const big = named.length ? named : pool.filter((i) => i.type === 'shape')
  if (big.length) reply.made = big.slice(0, 5).map((i) => ({ id: i.id, name: nameOf(i).slice(0, 48) }))
  if (mine.length) reply.undo = true
  b.settle(reply.id, mine.length > 0, UNDOS)
  const l = live.get(chat.id)
  if (chat.queue?.length && (t.stopped || reply.error)) chat.held = true
  if (l) rest(chat.id, l)
  show(b, chat)
  b.pushDraft({ chat: chat.id, items: [], arrows: [], html: {} })
  if (chat.way) return gathered(b, chat.way.in, port)
  b.store.tell(b)
  next(b, chat, port)
}

/** Whoever waits is next, unless a turn was stopped or failed: then the person decides. */
function next(b: Board, chat: Chat, port: number) {
  if (chat.busy || chat.held || !chat.queue?.length || !b.side.chats.includes(chat)) return
  if (live.get(chat.id)?.steering.has(chat.queue[0].id)) return // the agent may still have heard it
  const said = chat.queue.shift()!
  if (!chat.queue.length) delete chat.queue
  run(b, chat, said, port)
}

function rest(id: string, l: Live) {
  l.at = Date.now()
  clearTimeout(l.idle)
  l.idle = setTimeout(() => shut(id), REST)
  l.idle.unref()
  const idle = [...live].filter(([k]) => !turns.has(k)).sort((x, y) => x[1].at - y[1].at)
  for (const [k] of idle.slice(0, Math.max(0, idle.length - RESTING))) shut(k)
}
function shut(id: string) {
  const l = live.get(id)
  if (!l) return
  clearTimeout(l.idle)
  live.delete(id)
  l.talk.close()
}
export const stopAll = () => { for (const id of [...live.keys()]) shut(id) }

// ---------- while it works ----------

/** Say it in the middle of the turn. It waits at the front of the queue until the agent has read it, so it is never lost. */
function steer(b: Board, chat: Chat, said: Waiting, port: number) {
  chat.queue = [said, ...(chat.queue ?? []).filter((q) => q.id !== said.id)]
  show(b, chat)
  const l = live.get(chat.id)
  if (!l || !turns.has(chat.id) || said.pics?.length && said.pics.length > 8) return
  l.steering.set(said.id, said)
  const text = [said.about?.length && `Selected by the user: ${said.about.join(', ')}`, said.pick && `Pointing at: ${said.pick}`, said.marks?.length && b.marks(said.marks.map((m) => m.id))].filter(Boolean).join('\n')
  const say: Say = { id: said.id, text: `${text && `<context>\n${text}\n</context>\n\n`}${said.text}`, ...(said.pics && { pics: said.pics.map((n) => ({ mime: MIME[path.extname(n)], data: fs.readFileSync(picture(b, n)).toString('base64') })) }) }
  l.talk.steer(say).catch(() => false).then((heard) => {
    const t = turns.get(chat.id)
    if (heard && t) heardSteer(t, said.id)
    else if (heard && chat.queue?.some((q) => q.id === said.id)) {
      // It was read just before the turn ended.
      chat.msgs.splice(-1, 0, { ...said, role: 'user', steered: true, at: Date.now() })
      drop(chat, said.id)
    }
    l.steering.delete(said.id)
    show(b, chat)
    next(b, chat, port)
  })
}

const drop = (chat: Chat, id: string) => {
  chat.queue = chat.queue?.filter((q) => q.id !== id)
  if (!chat.queue?.length) delete chat.queue, delete chat.held
}

/** From here on the reply is an answer to what was just said, so it starts a new message below it. */
function heardSteer(t: Turn, id: string) {
  const { chat, board: b, reply } = t
  const said = chat.queue?.find((q) => q.id === id)
  if (!said) return
  drop(chat, id)
  placed(t)
  moment(b, said.id)
  const now: Msg = { ...said, role: 'user', steered: true, at: Date.now() }
  if (!reply.text && !reply.steps?.length) return void chat.msgs.splice(chat.msgs.indexOf(reply), 0, now)
  const { tokens, ...rest } = reply
  t.reply = { ...rest, id: randomUUID(), text: '', steps: [], at: Date.now(), ...(tokens && { tokens }) }
  delete reply.tokens
  b.renameShadow(reply.id, t.reply.id)
  chat.msgs.push(now, t.reply)
}

export function waiting(b: Board, d: { chat: string; id: string; text?: string; gone?: boolean; now?: boolean }, port: number) {
  const chat = find(b, d.chat)
  const said = chat.queue?.find((q) => q.id === d.id)
  if (!said) throw new Oops('That message was already sent.')
  if (d.gone) drop(chat, d.id)
  else if (typeof d.text === 'string' && d.text.trim()) said.text = d.text.trim()
  if (d.now && !d.gone) {
    if (chat.busy) return steer(b, chat, said, port)
    drop(chat, d.id)
    return run(b, chat, said, port)
  }
  show(b, chat)
}

export function goOn(b: Board, id: string, port: number) {
  const chat = find(b, id)
  delete chat.held
  show(b, chat)
  next(b, chat, port)
}

export function stop(b: Board, id: string, port: number) {
  const chat = b.side.chats.find((c) => c.id === id)
  for (const w of chat ? waysOf(b, id) : []) stop(b, w.id, port)
  const t = chat && turns.get(id)
  if (!t || t.stopped) return
  t.stopped = true
  chat.status = 'Stopping'
  if (chat.queue?.length) chat.held = true
  const l = live.get(id)
  l?.talk.stop()
  b.pushChat(chat)
  // One that does not listen is ended.
  setTimeout(() => turns.get(id) === t && (shut(id), finish(t, port)), l ? 5000 : 0).unref()
}

// ---------- going another way ----------

/** Go on from a message in a copy of the canvas, as it was then. The thread and the canvas it came from are never changed. */
export function fork(b: Board, d: Ask & { chat: string; msg: string }, port: number) {
  const old = find(b, d.chat)
  const at = old.msgs.findIndex((m) => m.id === d.msg)
  if (at < 0) throw new Oops('That message is gone.')
  const m = old.msgs[at]
  const keep = old.msgs.slice(0, m.role === 'agent' ? at + 1 : at)
  if (old.busy && keep.some((x) => x === turns.get(old.id)?.reply || x.ways?.some((w) => w.busy))) throw new Oops('Wait until the agent is done with this reply, or stop it first.')
  const said = d.text !== undefined ? hear(b, { ...d, about: d.about ?? m.about, pics: d.pics ?? m.pics }) : undefined
  // Nothing came of it, so there is nothing to keep: it is said again in the same place.
  const rest = old.msgs.slice(at)
  if (said && !old.busy && m.role === 'user' && rest.every((x) => x === m || (x.role === 'agent' && x.error && !x.undo && !x.made?.length))) {
    old.msgs = keep
    from(old, old, keep, rest)
    choose(old, { brain: d.brain ?? old.brain, model: d.brain ? d.model : old.model, effort: d.brain ? d.effort : old.effort })
    run(b, old, said, port)
    return { chat: old.id, canvas: b.canvas }
  }
  const v = b.store.branch(b, snapAt(b, old, at), said ? nameFor(said.text) : 'New version')
  const chat = begin(v, said?.text ?? old.title)
  Object.assign(chat, { brain: old.brain, model: old.model, effort: old.effort, from: { chat: old.id, msg: keep.at(-1)?.id ?? m.id }, ...(!said && { unnamed: true }) })
  chat.msgs = keep.map(({ undo, back, ways, kept, ...x }) => structuredClone(x))
  from(old, chat, keep, old.msgs.slice(keep.length))
  carryFiles(b, v, [chat, ...(said ? [{ ...chat, msgs: [{ ...said, role: 'user' as const }] }] : [])])
  if (d.brain || said) choose(chat, { brain: d.brain ?? old.brain, model: d.brain ? d.model : old.model, effort: d.brain ? d.effort : old.effort })
  if (said) run(v, chat, said, port)
  else v.saveSide()
  b.push('user', [])
  b.store.tell(b)
  return { chat: chat.id, canvas: v.canvas }
}

/** Where the agent's own copy starts. Only a place the agent itself knows can be copied from. Otherwise it is told what was said. */
function from(old: Chat, chat: Chat, keep: Msg[], after: Msg[]) {
  const last = keep.findLast((m) => m.role === 'agent')
  const following = after.find((x) => x.point && x.brain === old.brain)
  const fork = old.session && last?.point && last.brain === old.brain ? { session: old.session, after: last.point, ...(following && { before: following.point }) } : undefined
  delete chat.session
  delete chat.full
  fork ? (chat.fork = fork) : delete chat.fork
}

// ---------- several ways at once ----------

const waysOf = (b: Board, id: string) => b.side.chats.filter((c) => c.way?.in === id)
/** Ways that went, for as long as Skitter runs, so they can be brought back. */
const gone = new Map<string, { board: Board; had: Snap; without: Snap; msg: Msg; ways: Chat[]; was: Pick_ }>()
type Pick_ = Partial<{ session: Chat['session']; fork: Chat['fork']; full: Chat['full'] }>
const memoryOf = ({ session, fork, full }: Chat): Pick_ => ({ session, fork, full })

/** Several agents answer the same message, each beside the others. In the thread they are one reply. */
function split(b: Board, chat: Chat, said: Waiting, of: number, port: number) {
  const last = chat.msgs.findLast((m) => m.role === 'agent')
  const copy = chat.fork ?? (chat.session && last?.point && last.brain === chat.brain ? { session: chat.session, after: last.point } : undefined)
  const ways = Array.from({ length: of }, (_, k): Chat => ({
    id: randomUUID(), title: '', at: Date.now(), brain: chat.brain, model: chat.model, effort: chat.effort, way: { in: chat.id, n: k + 1, of },
    msgs: chat.msgs.map(({ undo, back, ways, kept, ...m }) => structuredClone(m)), ...(copy && { fork: { ...copy } }),
  }))
  const reply: Msg = { id: randomUUID(), role: 'agent', text: '', at: Date.now(), brain: chat.brain, ...(chat.model && { model: chat.model }), ...(chat.effort && { effort: chat.effort }), ways: ways.map((w) => ({ chat: w.id, busy: true, ids: [] })) }
  moment(b, said.id)
  chat.msgs.push({ ...said, role: 'user', at: Date.now() }, reply)
  Object.assign(chat, { busy: true, status: 'Drawing side by side', at: Date.now() })
  b.side.chats.push(...ways)
  for (const w of ways) b.fence(w.id)
  show(b, chat)
  for (const w of ways) run(b, w, { ...said, id: randomUUID() }, port)
}

/** The thread shows how each way is doing. */
function mirror(b: Board, w: Chat) {
  const chat = b.side.chats.find((c) => c.id === w.way!.in)
  const row = chat?.msgs.flatMap((m) => m.ways ?? []).find((x) => x.chat === w.id)
  const reply = w.msgs.at(-1)
  if (!chat || !row) return
  const here = new Set([...b.snap.doc.items, ...b.snap.doc.arrows].map((i) => i.id))
  const made = b.made.get(w.id)
  if (made) row.ids = [...made].filter((id) => here.has(id))
  if (reply?.role === 'agent') {
    const head = b.snap.doc.items.find((i) => row.ids.includes(i.id) && heading(i))
    const name = head ? nameOf(head) : reply.made?.[0]?.name
    if (name) row.name = (name.split(/:\s+/).slice(1).join(': ') || name).replace(/^\p{Ll}/u, (c) => c.toUpperCase()).slice(0, 48)
    if (reply.error) row.error = reply.text
  }
  if (w.busy) row.status = w.status
  else delete row.busy, delete row.status
  b.pushChat(chat)
}

/** All of them are done. They are put in a row, so they can be compared. */
function gathered(b: Board, id: string, port: number) {
  const chat = b.side.chats.find((c) => c.id === id)
  const msg = chat?.msgs.findLast((m) => m.ways)
  const ways = waysOf(b, id)
  if (!chat?.busy || !msg || turns.has(id) || ways.some((w) => w.busy)) return
  row(b, ways.map((w) => ({ id: w.id, ids: new Set(msg.ways!.find((x) => x.chat === w.id)?.ids) })))
  // They cannot see each other, so two may pick the same name.
  const names = msg.ways!.map((x) => x.name)
  msg.ways!.forEach((x, n) => { if (names.indexOf(x.name) !== n && x.name) x.name += ` (${names.slice(0, n + 1).filter((m) => m === x.name).length})` })
  const replies = ways.map((w) => w.msgs.at(-1)!)
  chat.busy = false
  chat.at = Date.now()
  delete chat.status
  msg.secs = Math.max(0, ...replies.map((r) => r.secs ?? 0))
  const spent = replies.flatMap((r) => r.tokens ?? [])
  if (spent.length) msg.tokens = { fresh: spent.reduce((n, t) => n + t.fresh, 0), cached: spent.reduce((n, t) => n + t.cached, 0), out: spent.reduce((n, t) => n + t.out, 0) }
  if (replies.every((r) => r.stopped)) msg.stopped = true
  if (!msg.ways!.some((w) => w.ids.length)) {
    // Nobody drew anything, so there is nothing to choose. Say why, or give the first answer.
    const r = replies.find((x) => x.text && !x.error) ?? replies.find((x) => x.text) ?? replies[0]
    Object.assign(msg, { text: r.text, ...(r.error && { error: true }) })
    delete msg.ways
    for (const w of ways) lose(b, w)
  }
  if (chat.queue?.length && (msg.stopped || msg.error)) chat.held = true
  show(b, chat)
  b.store.tell(b)
  next(b, chat, port)
}

function row(b: Board, ways: { id: string; ids: Set<string> }[]) {
  const { items, arrows } = b.snap.doc
  const sets = ways.map((w) => ({ ...w, items: items.filter((i) => w.ids.has(i.id)) })).filter((w) => w.items.length)
  // Someone already moved or changed them, so they stay where they are.
  if (sets.length < 2 || b.side.log.some((e) => e.by === 'user' && sets.some((w) => w.ids.has(e.id)))) return
  const others = bounds(items.filter((i) => i.type !== 'mark' && !sets.some((w) => w.ids.has(i.id))))
  let x = others?.x ?? 0
  const y = others ? others.y + others.h + 240 : 0
  for (const w of sets) {
    const r = bounds(w.items) as Rect
    const [dx, dy] = [Math.round(x - r.x), Math.round(y - r.y)]
    x += r.w + 320
    if (!dx && !dy) continue
    const end = (e: string | { x: number; y: number }) => (typeof e === 'string' ? e : { x: e.x + dx, y: e.y + dy })
    agentOf.run(w.id, () => b.apply([
      ...w.items.map((i) => ({ op: 'set' as const, id: i.id, props: { x: i.x + dx, y: i.y + dy } })),
      ...arrows.filter((a) => w.ids.has(a.id) && (typeof a.from !== 'string' || typeof a.to !== 'string')).map((a) => ({ op: 'set-arrow' as const, id: a.id, props: { from: end(a.from), to: end(a.to) } })),
    ], 'agent'))
  }
}

const choice = (b: Board, id: string) => {
  const chat = find(b, id)
  return { chat, msg: chat.msgs.findLast((m) => m.ways) }
}
/** What the agent of the thread has to know about drawings that others made. */
function unpicked(b: Board, chat: Chat) {
  const open = chat.way ? undefined : chat.msgs.findLast((m) => m.ways && !m.kept)
  if (!open) return
  const lines = open.ways!.filter((w) => w.ids.length).map((w, n) => `  ${n + 1}. ${w.name ?? 'No name'}: ${w.ids.slice(0, 40).join(', ')}${w.ids.length > 40 ? ` and ${w.ids.length - 40} more` : ''}`)
  return `Other agents drew ${lines.length} answers to the last question side by side. The user has not kept one yet:\n${lines.join('\n')}`
}

function lose(b: Board, w: Chat) {
  shut(w.id)
  b.unfence(w.id)
  b.side.chats = b.side.chats.filter((c) => c !== w)
}

/** Keep one of them. What the others drew goes, and the thread goes on from the one that was kept. */
export function keep(b: Board, d: { chat: string; way: string }, port: number) {
  const { chat, msg } = choice(b, d.chat)
  const mine = msg?.ways?.find((w) => w.chat === d.way)
  if (!msg || !mine || msg.kept) throw new Oops('There is nothing to choose between any more.')
  if (mine.busy) throw new Oops('This one is still being drawn. Wait until it is done.')
  const ways = waysOf(b, chat.id)
  for (const w of ways) if (w.id !== d.way && turns.has(w.id)) shut(w.id), (turns.get(w.id)!.stopped = true), finish(turns.get(w.id)!, port)
  const [had, before] = [b.snap, structuredClone(msg)]
  const not = new Set(msg.ways!.filter((w) => w !== mine).flatMap((w) => w.ids))
  const items = had.doc.items.filter((i) => not.has(i.id)).map((i) => i.id)
  const tied = new Set(items)
  const arrows = had.doc.arrows.filter((a) => not.has(a.id) && !tied.has(a.from as string) && !tied.has(a.to as string)).map((a) => a.id)
  if (items.length + arrows.length) b.apply([{ op: 'del', ids: [...items, ...arrows] }], 'user')
  const kept = ways.find((w) => w.id === d.way)
  const reply = kept?.msgs.at(-1)
  if (reply) {
    const { text, steps, made, error, stopped, point } = reply
    Object.assign(msg, { text, ...(steps && { steps }), ...(made && { made }), ...(error && { error }), ...(stopped && { stopped }), ...(point && { point }) })
  }
  gone.set(msg.id, { board: b, had, without: b.snap, msg: before, ways, was: memoryOf(chat) })
  // Its agent knows what it drew, so it goes on with the thread. If something else was said since, the thread's own agent does.
  if (kept && chat.msgs.at(-1) === msg && !chat.busy) Object.assign(chat, { session: undefined, fork: undefined, full: undefined }, memoryOf(kept))
  if (reply && b.shadows.has(reply.id)) b.renameShadow(reply.id, msg.id), b.settle(msg.id, true, UNDOS), (msg.undo = true)
  Object.assign(msg, { kept: d.way, back: true })
  for (const w of ways) lose(b, w)
  b.saveSide()
  b.push('user', [])
}

/** Bring back the ways that went, beside everything that was done since. */
export function back(b: Board, d: { chat: string; msg: string }) {
  const chat = find(b, d.chat)
  const n = chat.msgs.findIndex((m) => m.id === d.msg)
  const g = gone.get(d.msg)
  if (n < 0 || !g || g.board !== b) throw new Oops('They cannot be brought back any more. Use undo at the bottom left.')
  gone.delete(d.msg)
  b.regain(g.without, g.had, 'The user brought back the other answers')
  b.shadows.delete(d.msg)
  chat.msgs[n] = g.msg
  if (n === chat.msgs.length - 1 && !chat.busy) Object.assign(chat, g.was)
  b.side.chats.push(...g.ways)
  b.saveSide()
  b.push('user', [])
}

/** Take back what one reply did. What you and others did since stays. */
export function takeBack(b: Board, id: string) {
  const without = b.shadows.get(id)
  const chat = b.side.chats.find((c) => c.msgs.some((m) => m.id === id))
  if (!without || !chat || turns.get(chat.id)?.reply.id === id) throw new Oops('This one cannot be taken back any more. Use undo for single steps.')
  delete chat.msgs.find((m) => m.id === id)!.undo
  b.shadows.delete(id)
  b.revert(without, 'The user took back everything an agent did in one of its turns')
}

export function rename(b: Board, id: string, title: unknown) {
  const chat = find(b, id)
  chat.title = String(title ?? '').trim().slice(0, 80) || chat.title
  show(b, chat)
}

export function remove(b: Board, id: string, port: number) {
  const chat = b.side.chats.find((c) => c.id === id)
  if (!chat) return
  const t = turns.get(id)
  if (t) (t.stopped = true), delete chat.queue
  shut(id)
  if (t) finish(t, port)
  for (const w of waysOf(b, id)) {
    const t = turns.get(w.id)
    if (t) (t.stopped = true), turns.delete(w.id)
    lose(b, w)
  }
  b.side.chats = b.side.chats.filter((c) => c !== chat)
  for (const m of chat.msgs) b.shadows.delete(m.id), gone.delete(m.id)
  b.unfence(id)
  const used = new Set(b.side.chats.flatMap((c) => [...c.msgs, ...(c.queue ?? [])].flatMap((m) => m.pics ?? [])))
  for (const n of [...chat.msgs, ...(chat.queue ?? [])].flatMap((m) => m.pics ?? [])) if (!used.has(n)) fs.rmSync(picture(b, n), { force: true })
  b.saveSide()
  b.push('user', [])
}

/** An agent may still call its canvas by the name it had before a copy was made, or before the copy took its place. Its own canvas is the one it works on. */
export function homeOf(agent: string, project: string, canvas: string) {
  const b = turns.get(agent)?.board
  return b && b.project === project && b.base === baseOf(canvas) ? b : undefined
}

// ---------- pictures ----------

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }
export const picture = (b: { dir: string }, name: string) => path.join(b.dir, '.chat', path.basename(String(name)))
export function addPicture(b: Board, type: string, data: Buffer) {
  const ext = Object.keys(MIME).find((e) => MIME[e] === type)
  if (!ext || !data.length) throw new Oops('The chat takes PNG, JPEG, WebP and GIF pictures. Put other files on the canvas.')
  fs.mkdirSync(path.join(b.dir, '.chat'), { recursive: true })
  const name = `${randomUUID()}${ext}`
  fs.writeFileSync(picture(b, name), data)
  return name
}

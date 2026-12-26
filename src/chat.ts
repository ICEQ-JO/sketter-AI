import { memory } from './agent.ts'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { LINK } from './desktop.ts'
import { brains, pickBrain } from './brains.ts'
import { heading, nameOf } from './areas.ts'
import { draft } from './draft.ts'
import { agentOf, Oops, type Board } from './store.ts'
import { open, type Heard, type Say, type Start, type Talk } from './talk.ts'
import { EFFORTS, type Brain, type Chat, type Effort, type Msg, type Said } from './types.ts'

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
const show = (b: Board, c: Chat) => (b.saveSide(), b.pushChat(c))

// ---------- saying something ----------

export function ask(b: Board, a: Ask, port: number) {
  if (!available()) throw new Oops('The chat needs Claude Code, Codex or OpenCode on this computer. Install one and sign in, then try again. You can also connect any agent through MCP.')
  const said = hear(b, a)
  const ways = Math.min(3, Math.floor(Number(a.ways) || 1))
  if (ways > 1) {
    const group = randomUUID()
    const chats = Array.from({ length: ways }, (_, k) => {
      const c = begin(b, `${said.text.slice(0, 44)} (${k + 1})`)
      c.way = { group, n: k + 1, of: ways }
      b.fence(c.id)
      choose(c, a)
      return c
    })
    b.saveSide()
    for (const c of chats) run(b, c, { ...said, id: randomUUID() }, port)
    return { chat: chats[0].id, chats: chats.map((c) => c.id) }
  }
  const chat = a.chat ? b.side.chats.find((c) => c.id === a.chat) ?? begin(b, said.text) : begin(b, said.text)
  if (chat.busy) {
    a.now ? steer(b, chat, said, port) : ((chat.queue ??= []).push(said), show(b, chat))
    return { chat: chat.id }
  }
  choose(chat, a)
  run(b, chat, said, port)
  return { chat: chat.id }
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
    chat.fork && 'This conversation is a copy that goes its own way from here. The canvas may have changed since. It is now:',
    first ? `${memory(b)}\n\n${b.outline()}\n\ndesign.css:\n${b.store.design(b.project)}` : chat.fork ? b.outline() : agentOf.run(chat.id, () => b.news()),
    said.marks?.length && !first && b.marks(said.marks.map((m) => m.id)),
    chat.way && `You are trying direction ${chat.way.n} of ${chat.way.of}. Other agents try the others at the same moment, and the user keeps one. Take the ${['most obvious and clearest', 'boldest and least expected', 'simplest, with the fewest parts'][chat.way.n - 1]} approach, so they really differ. Give what you make a big heading that ends with "${chat.way.n}", and every id an ending of "-${chat.way.n}". Add new things only: what was there before cannot be changed.`,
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
  b.shadow(reply.id, chat.id)
  Object.assign(chat, { busy: true, status: 'Thinking', at: Date.now() })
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
  if (!later.has(chat.id)) later.set(chat.id, setTimeout(() => (later.delete(chat.id), board.pushChat(chat)), 70))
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

export function fork(b: Board, d: Ask & { chat: string; msg: string }, port: number) {
  const old = find(b, d.chat)
  const at = old.msgs.findIndex((m) => m.id === d.msg)
  if (at < 0) throw new Oops('That message is gone.')
  const m = old.msgs[at]
  const keep = old.msgs.slice(0, m.role === 'agent' ? at + 1 : at)
  if (old.busy && keep.some((x) => x === turns.get(old.id)?.reply)) throw new Oops('Wait until the agent is done with this reply, or stop it first.')
  const said = d.text !== undefined ? hear(b, { ...d, about: d.about ?? m.about, pics: d.pics ?? m.pics }) : undefined
  const chat = begin(b, d.text && !at ? d.text : old.title)
  Object.assign(chat, { brain: old.brain, model: old.model, effort: old.effort, from: { chat: old.id, msg: keep.at(-1)?.id ?? m.id } })
  chat.msgs = keep.map(({ undo, ...x }) => structuredClone(x))
  const last = keep.at(-1)
  const following = old.msgs.slice(keep.length).find((x) => x.point && x.brain === old.brain)
  // Only a place the agent itself knows can be copied from. Otherwise it is told what was said.
  if (old.session && last?.point && last.brain === old.brain) chat.fork = { session: old.session, after: last.point, ...(following && { before: following.point }) }
  if (d.brain || said) choose(chat, { brain: d.brain ?? old.brain, model: d.brain ? d.model : old.model, effort: d.brain ? d.effort : old.effort })
  if (said) run(b, chat, said, port)
  else b.saveSide(), b.push('user', [])
  return { chat: chat.id }
}

/** Keep one of several directions. What the others drew goes, and so do their threads. */
export function keep(b: Board, id: string, port: number) {
  const chat = find(b, id)
  const group = chat.way?.group ?? fail('There is nothing to choose between any more.')
  for (const c of b.side.chats.filter((c) => c.way?.group === group && c !== chat)) {
    const t = turns.get(c.id)
    shut(c.id)
    if (t) (t.stopped = true), delete c.queue, finish(t, port)
    const without = b.shadows.get(`way ${c.id}`)
    if (without) b.revert(without, `The user kept direction ${chat.way!.n} and took back direction ${c.way!.n}`)
    remove(b, c.id, port)
  }
  b.unfence(chat.id)
  delete chat.way
  chat.title = chat.title.replace(/ \(\d\)$/, '')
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
  b.side.chats = b.side.chats.filter((c) => c !== chat)
  for (const m of chat.msgs) b.shadows.delete(m.id)
  b.unfence(id)
  const used = new Set(b.side.chats.flatMap((c) => [...c.msgs, ...(c.queue ?? [])].flatMap((m) => m.pics ?? [])))
  for (const n of [...chat.msgs, ...(chat.queue ?? [])].flatMap((m) => m.pics ?? [])) if (!used.has(n)) fs.rmSync(picture(b, n), { force: true })
  b.saveSide()
  b.push('user', [])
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

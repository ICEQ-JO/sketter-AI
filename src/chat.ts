import { memory, pictureOf } from './agent.ts'
import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { LINK } from './desktop.ts'
import { brains, command, desk, kind, pickBrain, type Heard } from './brains.ts'
import { heading, nameOf } from './areas.ts'
import { draft } from './draft.ts'
import { agentOf, Oops, type Board } from './store.ts'
import type { Brain, Chat, Msg } from './types.ts'

export const available = () => brains().some((b) => b.here)

const running = new Map<string, ChildProcess>()
const WORDS: Record<string, string> = { list: 'Looking around', read: 'Reading the canvas', write: 'Designing', diagram: 'Drawing a diagram', edit: 'Editing', see: 'Checking how it looks', changes: 'Checking your changes', WebSearch: 'Searching the web', WebFetch: 'Reading a page' }

export type Ask = { chat?: string; text: string; about?: string[]; pick?: string; brain?: string; model?: string; marks?: string[]; pictures?: string[] }

export function ask(b: Board, a: Ask, port: number) {
  if (!available()) throw new Oops('The chat needs Claude Code, Codex or OpenCode on this computer. Install one and sign in, then try again. You can also connect any agent through MCP.')
  const marks = b.snap.doc.items.filter((i) => i.type === 'mark' && a.marks?.includes(i.id))
  // Marks can speak for themselves.
  const text = a.text.trim() || (marks.length === 1 ? marks[0].text ?? '' : marks.length ? `Do my ${marks.length} marks` : '')
  if (!text) throw new Oops('Write a message first.')
  let chat = b.side.chats.find((c) => c.id === a.chat)
  if (!chat) {
    chat = { id: randomUUID(), title: (a.text.trim() || marks[0]?.text || text).slice(0, 48), msgs: [] }
    b.side.chats.unshift(chat)
  }
  if (chat.busy) throw new Oops('The agent is still working in this thread. Stop it or start a new one.')
  const brain = pickBrain(a.brain, chat.brain ?? 'claude')!
  // Another agent has not heard any of this yet.
  const said = (chat.brain ?? 'claude') !== brain && chat.msgs.length ? recap(chat) : ''
  if (said) delete chat.session, delete chat.spent
  chat.brain = brain
  const pictures = (a.pictures ?? []).filter((p) => pictureOf(b, p)).slice(0, 6)
  const about = (a.about ?? []).filter((id) => b.snap.doc.items.some((i) => i.id === id))
  chat.msgs.push({ role: 'user', text, ...(about.length && { about }), ...(pictures.length && { pictures }), ...(marks.length && { marks: marks.map((m) => ({ id: m.id, text: m.text ?? '', on: m.quote || m.el || m.on })) }) })

  const context = [
    `Canvas: ${b.name}`,
    about.length && `Selected by the user: ${about.join(', ')}`,
    pictures.length && `Pictures with this message: ${pictures.map((p) => `"${p}"`).join(', ')}. They are not on the canvas. Look at them first: see(${JSON.stringify(pictures)}). When one is there for its style, take its colors, type, spacing, shapes and mood, not its words or subject. To put one on the canvas: write with file.`,
    a.pick && `Pointing at: ${a.pick}`,
    !chat.session ? `${memory(b)}\n\n${b.outline()}\n\ndesign.css:\n${b.store.design(b.project)}` : agentOf.run(chat.id, () => b.news()),
  ].filter(Boolean)
  if (marks.length && chat.session) context.push(b.marks(marks.map((m) => m.id)))
  if (said) context.push(`Earlier in this conversation, with another agent:\n${said}`)
  if (!chat.session) agentOf.run(chat.id, () => b.news()) // the outline already covers it
  start(b, chat, brain, `<context>\n${context.join('\n')}\n</context>\n\n${text}`, port, a.model).catch((e) => {
    Object.assign(chat.msgs.at(-1)!, { error: true, text: String(e.message) })
    chat.busy = false
    delete chat.status
    b.pushChat(chat)
  })
  return chat.id
}

/** The end of a conversation, short enough to pass on. */
const recap = (c: Chat) => c.msgs.map((m) => `${m.role === 'user' ? 'User' : 'Agent'}: ${m.pictures?.length ? `(with pictures ${m.pictures.join(', ')}) ` : ''}${m.text.slice(0, 1500)}`).join('\n').slice(-8000)

const turns = new Map<string, { chat: string; board: Board; rev: number }>()
/** Take back the agent's last turn in one go. What you and others did meanwhile stays. */
export function takeBack(b: Board) {
  const t = turns.get(b.name)
  const without = t?.board === b ? b.shadows.get(t.chat) : undefined
  if (!t || !without) throw new Oops('That was before Skitter restarted. Use undo for single steps.')
  if (b.side.log.some((e) => e.rev > t.rev)) throw new Oops('The canvas changed since then. Use undo to step back.')
  turns.delete(b.name)
  for (const c of b.side.chats) for (const m of c.msgs) delete m.undo
  b.shadows.delete(t.chat)
  b.revert(without)
}

const stopped = new Set<string>()
export function stop(b: Board, id: string) {
  if (b.side.chats.find((c) => c.id === id)?.busy) stopped.add(id)
  running.get(id)?.kill('SIGTERM')
}
export const stopAll = () => running.forEach((p) => p.kill('SIGTERM'))

async function start(b: Board, chat: Chat, brain: Brain, prompt: string, port: number, model?: string) {
  const mcp = LINK ?? { command: process.execPath, args: [path.join(import.meta.dirname, import.meta.filename.endsWith('.js') ? 'mcp.js' : 'mcp.ts')], env: {} }
  const link = { ...mcp, env: { ...mcp.env, SKITTER_PORT: String(port), SKITTER_CHAT: '1', SKITTER_AGENT: chat.id } }

  const reply: Msg = { role: 'agent', text: '', steps: [], brain, ...(model && { model }) }
  const [t0, rev0, before] = [Date.now(), b.side.rev, b.snap]
  chat.msgs.push(reply)
  b.shadows.set(chat.id, before)
  chat.busy = true
  chat.status = 'Thinking'
  let last = 0
  let later: NodeJS.Timeout | undefined
  const push = (now = false) => {
    clearTimeout(later)
    const wait = 90 - (Date.now() - last)
    if (!now && wait > 0) return void (later = setTimeout(() => push(true), wait))
    last = Date.now()
    b.pushChat(chat)
  }
  push(true)

  let written = ''
  let tool = ''
  let sketched = 0
  /** Show the frame or diagram while it is being written. */
  const sketch = () => {
    if (!b.listeners.size || Date.now() - sketched < 120) return
    sketched = Date.now()
    const d = draft(b, tool, written)
    if (d) b.pushDraft({ chat: chat.id, ...d })
  }
  let ended = false
  const step = (name: string, input: Record<string, unknown>) => {
    const items = (input.items ?? input.changes) as { id?: string; title?: string; url?: string }[] | undefined
    const what = Array.isArray(items) ? [...new Set(items.map((i) => i.title ?? i.id ?? i.url).filter(Boolean))].join(', ') : ((input.query ?? input.url ?? (input.ids as string[] | undefined)?.join(', ') ?? input.title ?? (input.design ? 'design' : '')) as string)
    reply.steps!.push({ name: WORDS[name] ?? name, detail: String(what ?? '').slice(0, 120) })
  }
  const on = (h: Heard) => {
    if (h.session) chat.session = h.session
    if (h.status) chat.status = h.status
    if (h.think) chat.status = 'Thinking'
    if (h.tool) (tool = h.tool), (written = ''), (chat.status = WORDS[tool] ?? tool)
    if (h.writing) {
      written += h.writing
      if (written.length > 400) chat.status = `${WORDS[tool] ?? tool} · ${(written.length / 1000).toFixed(1)}k characters`
      sketch()
    }
    if (h.text !== undefined) reply.text += (reply.text ? '\n\n' : '') + h.text
    if (h.more) reply.text += h.more
    if (h.step) step(h.step.name, h.step.input)
    if (h.tokens) {
      const t = reply.tokens ?? { fresh: 0, cached: 0, out: 0 }
      reply.tokens = { fresh: t.fresh + h.tokens.fresh, cached: t.cached + h.tokens.cached, out: t.out + h.tokens.out }
    }
    if (h.result) reply.text ||= h.result
    if (h.soFar) {
      // Codex counts the whole thread each time.
      const was = chat.spent ?? { fresh: 0, cached: 0, out: 0 }
      const less = (a: number, b: number) => Math.max(0, a - b)
      reply.tokens = { fresh: less(h.soFar.fresh, was.fresh), cached: less(h.soFar.cached, was.cached), out: less(h.soFar.out, was.out) }
      chat.spent = h.soFar
    }
    if (h.error) (reply.error = true), reply.text.includes(h.error) || (reply.text = `${reply.text}\n\n${h.error}`.trim())
    if (h.done || h.error) ended = true
    push()
  }

  const c = await command(brain, link, chat.session, model)
  const p = spawn(c.command, c.args, { cwd: desk(), env: c.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  running.set(chat.id, p)
  if (stopped.has(chat.id)) p.kill('SIGTERM')
  p.stdin.on('error', () => {})
  p.stdin.end(prompt)

  let rest = ''
  p.stdout.setEncoding('utf8').on('data', (d: string) => {
    const lines = (rest + d).split('\n')
    rest = lines.pop()!
    for (const l of lines)
      if (l.trim())
        try {
          kind(brain).hear(JSON.parse(l)).forEach(on)
        } catch (e) {
          if (!(e instanceof SyntaxError)) console.error(e)
        }
  })
  let err = ''
  p.stderr.setEncoding('utf8').on('data', (d: string) => (err = (err + d).slice(-2000)))
  p.on('error', (e) => (err = e.message))
  p.on('close', (code, signal) => {
    clearTimeout(later)
    running.delete(chat.id)
    chat.busy = false
    delete chat.status
    if (stopped.delete(chat.id)) reply.text = `${reply.text}\n\nStopped.`.trim()
    else if (!ended && (code || signal || !reply.text)) {
      if (signal || code === 143) reply.text = `${reply.text}\n\nStopped.`.trim()
      else {
        reply.error = true
        reply.text = `${reply.text}\n\n${err.trim() || `The agent exited (code ${code}).`}`.trim()
      }
    }
    reply.secs = Math.round((Date.now() - t0) / 1000)
    // What came out of this turn, so people can jump to it or take it back.
    const mine = b.side.log.filter((e) => e.by === 'agent' && e.rev > rev0)
    const had = new Set(before.doc.items.map((i) => i.id))
    const things = b.snap.doc.items.filter((i) => mine.some((e) => e.id === i.id))
    const fresh = things.filter((i) => !had.has(i.id))
    const pool = fresh.length ? fresh : things
    const big = [...pool.filter(heading), ...pool.filter((i) => i.type === 'section'), ...pool.filter((i) => !['text', 'section', 'shape', 'ink'].includes(i.type)), ...pool.filter((i) => i.type === 'shape')]
    if (big.length) reply.made = big.slice(0, 5).map((i) => ({ id: i.id, name: nameOf(i).slice(0, 48) }))
    for (const c of b.side.chats) for (const x of c.msgs) delete x.undo
    if (mine.length) (reply.undo = true), turns.set(b.name, { chat: chat.id, board: b, rev: b.side.rev })
    // Only the last turn can be taken back, so the others need no copy.
    for (const id of b.shadows.keys()) if (!running.has(id) && !(mine.length && id === chat.id)) b.shadows.delete(id)
    b.saveSide()
    b.pushChat(chat)
    b.pushDraft({ chat: chat.id, items: [], arrows: [], html: {} })
  })
}

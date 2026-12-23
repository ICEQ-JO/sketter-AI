import { memory } from './agent.ts'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LINK } from './desktop.ts'
import { persona } from './guide.ts'
import { nameOf } from './areas.ts'
import { agentOf, Oops, type Board, type Snap } from './store.ts'
import type { Chat, Msg } from './types.ts'

// The chat runs the user's own, unmodified `claude` program. It signs in by itself:
// Skitter never sees, stores or asks for an account or key.
const BIN = process.env.SKITTER_CLAUDE ?? 'claude'
let found: boolean | undefined
export const available = () => (found ??= spawnSync(BIN, ['--version'], { timeout: 8000 }).status === 0)

const running = new Map<string, ChildProcess>()
const WORDS: Record<string, string> = { list: 'Looking around', read: 'Reading the canvas', write: 'Designing', diagram: 'Drawing a diagram', edit: 'Editing', see: 'Checking how it looks', changes: 'Checking your changes', WebSearch: 'Searching the web', WebFetch: 'Reading a page' }

export type Ask = { chat?: string; text: string; about?: string[]; pick?: string; model?: string; marks?: string[] }

export function ask(b: Board, a: Ask, port: number) {
  if (!available()) throw new Oops('The chat needs Claude Code on this computer. Install it, run "claude" once to sign in, then try again. You can also connect any agent through MCP.')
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
  const about = (a.about ?? []).filter((id) => b.snap.doc.items.some((i) => i.id === id))
  chat.msgs.push({ role: 'user', text, ...(about.length && { about }), ...(marks.length && { marks: marks.map((m) => ({ id: m.id, text: m.text ?? '', on: m.quote || m.el || m.on })) }) })

  const context = [
    `Canvas: ${b.name}`,
    about.length && `Selected by the user: ${about.join(', ')}`,
    a.pick && `Pointing at: ${a.pick}`,
    !chat.session ? `${memory(b)}\n\n${b.outline()}\n\ndesign.css:\n${b.store.design(b.project)}` : agentOf.run(chat.id, () => b.news()),
  ].filter(Boolean)
  if (marks.length && chat.session) context.push(b.marks(marks.map((m) => m.id)))
  if (!chat.session) agentOf.run(chat.id, () => b.news()) // the outline already covers it
  start(b, chat, `<context>\n${context.join('\n')}\n</context>\n\n${text}`, port, a.model)
  return chat.id
}

const turns = new Map<string, { chat: string; before: Snap; rev: number }>()
/** Take back the agent's last turn in one go. */
export function takeBack(b: Board) {
  const t = turns.get(b.name)
  if (!t) throw new Oops('That was before Skitter restarted. Use undo for single steps.')
  if (b.side.log.some((e) => e.rev > t.rev)) throw new Oops('The canvas changed since then. Use undo to step back.')
  turns.delete(b.name)
  for (const c of b.side.chats) for (const m of c.msgs) delete m.undo
  b.revert(t.before)
}

export function stop(b: Board, id: string) {
  running.get(id)?.kill('SIGTERM')
}
export const stopAll = () => running.forEach((p) => p.kill('SIGTERM'))

function start(b: Board, chat: Chat, prompt: string, port: number, model?: string) {
  const mcp = LINK ?? { command: process.execPath, args: [path.join(import.meta.dirname, import.meta.filename.endsWith('.js') ? 'mcp.js' : 'mcp.ts')], env: {} }
  const server = { ...mcp, env: { ...mcp.env, SKITTER_PORT: String(port), SKITTER_CHAT: '1', SKITTER_AGENT: chat.id } }
  const args = [
    '-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--restricted', '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: { skitter: server } }),
    '--tools', 'WebSearch,WebFetch', '--allowedTools', 'mcp__skitter,WebSearch,WebFetch',
    '--disable-slash-commands', '--system-prompt', persona,
    ...(chat.session ? ['--resume', chat.session] : []),
    ...(model && /^[\w.-]+$/.test(model) ? ['--model', model] : []),
  ]
  // If Skitter itself was started from Claude Code, don't look like a nested session.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'CLAUDECODE' && !/^CLAUDE_CODE_(ENTRYPOINT|SSE_PORT|SESSION|CHILD|EXECPATH)/.test(k)))
  // An empty folder: the agent works through the canvas, not on files.
  const cwd = path.join(os.tmpdir(), 'skitter-agent')
  fs.mkdirSync(cwd, { recursive: true })
  const p = spawn(BIN, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
  running.set(chat.id, p)
  p.stdin.on('error', () => {})
  p.stdin.end(prompt)

  const reply: Msg = { role: 'agent', text: '', steps: [] }
  const [t0, rev0, before] = [Date.now(), b.side.rev, b.snap]
  chat.msgs.push(reply)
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

  let size = 0
  let tool = ''
  let ended = false
  const step = (name: string, input: Record<string, unknown>) => {
    const items = (input.items ?? input.changes) as { id?: string; title?: string; url?: string }[] | undefined
    const what = Array.isArray(items) ? [...new Set(items.map((i) => i.title ?? i.id ?? i.url).filter(Boolean))].join(', ') : ((input.query ?? input.url ?? (input.ids as string[] | undefined)?.join(', ') ?? input.title ?? (input.design ? 'design' : '')) as string)
    reply.steps!.push({ name: WORDS[name] ?? name, detail: String(what ?? '').slice(0, 120) })
  }
  const on = (m: any) => {
    if (m.session_id && !m.parent_tool_use_id) chat.session = m.session_id
    if (m.type === 'stream_event') {
      const e = m.event
      if (e.type === 'content_block_start') {
        if (e.content_block.type === 'tool_use') {
          tool = e.content_block.name.replace('mcp__skitter__', '')
          size = 0
          chat.status = WORDS[tool] ?? tool
        } else if (e.content_block.type === 'text' && reply.text) reply.text += '\n\n'
        else if (e.content_block.type === 'thinking') chat.status = 'Thinking'
      } else if (e.type === 'content_block_delta') {
        if (e.delta.type === 'text_delta') reply.text += e.delta.text
        else if (e.delta.type === 'input_json_delta') {
          size += e.delta.partial_json.length
          if (size > 400) chat.status = `${WORDS[tool] ?? tool} · ${(size / 1000).toFixed(1)}k characters`
        } else return
      } else return
      push()
    } else if (m.type === 'assistant') {
      for (const c of m.message.content) if (c.type === 'tool_use') step(c.name.replace('mcp__skitter__', ''), c.input)
      push()
    } else if (m.type === 'result') {
      ended = true
      const u = m.usage
      if (u) reply.tokens = { fresh: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), cached: u.cache_read_input_tokens ?? 0, out: u.output_tokens ?? 0 }
      if (m.is_error) {
        reply.error = true
        reply.text ||= String(m.result ?? m.errors?.join('\n') ?? 'The agent stopped with an error.')
      } else reply.text ||= String(m.result ?? '')
    }
  }

  let rest = ''
  p.stdout.setEncoding('utf8').on('data', (d: string) => {
    const lines = (rest + d).split('\n')
    rest = lines.pop()!
    for (const l of lines)
      if (l.trim())
        try {
          on(JSON.parse(l))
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
    if (!ended) {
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
    const big = [...pool.filter((i) => i.type === 'text' && (i.size ?? 52) >= 36), ...pool.filter((i) => i.type === 'section'), ...pool.filter((i) => !['text', 'section', 'shape', 'ink'].includes(i.type)), ...pool.filter((i) => i.type === 'shape')]
    if (big.length) reply.made = big.slice(0, 5).map((i) => ({ id: i.id, name: nameOf(i).slice(0, 48) }))
    for (const c of b.side.chats) for (const x of c.msgs) delete x.undo
    if (mine.length) (reply.undo = true), turns.set(b.name, { chat: chat.id, before, rev: b.side.rev })
    b.saveSide()
    b.pushChat(chat)
  })
}

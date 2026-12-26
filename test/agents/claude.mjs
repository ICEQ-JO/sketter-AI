// A stand-in for Claude Code, speaking its stream-json protocol. See play.mjs for the words it acts on.
import readline from 'node:readline'
import { keep, load, note, play, sleep, TICK, uuid } from './play.mjs'

const argv = process.argv.slice(2)
if (argv.includes('--version')) console.log('2.1.358 (Claude Code)'), process.exit(0)
const flag = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined)
const mcp = JSON.parse(flag('--mcp-config') ?? '{}').mcpServers?.skitter?.env ?? {}
const live = flag('--input-format') === 'stream-json'
note('claude')

let session = { id: uuid(), turns: [] }
const resume = flag('--resume')
if (resume) {
  const old = load('claude', resume)
  if (!old) {
    process.stderr.write(`No conversation found with session ID: ${resume}\n`)
    process.stdout.write(JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: resume, errors: [`No conversation found with session ID: ${resume}`] }) + '\n')
    process.exit(1)
  }
  session = old
  if (argv.includes('--fork-session')) {
    const at = flag('--resume-session-at')
    const i = old.turns.findIndex((x) => x.point === at)
    session = { id: uuid(), turns: at ? old.turns.slice(0, i + 1) : old.turns }
    keep('claude', session)
  }
}

const out = (m) => process.stdout.write(JSON.stringify({ ...m, session_id: session.id }) + '\n')
const event = (e) => out({ type: 'stream_event', event: e, parent_tool_use_id: null, uuid: uuid() })
const queue = []
let running = false
let stopping = false
const life = (id, state) => out({ type: 'command_lifecycle', command_uuid: id, state })
const usage = { input_tokens: 2, cache_creation_input_tokens: 10, cache_read_input_tokens: 1000, output_tokens: 20 }

async function turn(first) {
  running = true
  stopping = false
  let asked = first.text
  life(first.uuid, 'started')
  out({ type: 'system', subtype: 'init', model: 'claude-fake' })
  await sleep(TICK)
  // Like the real one: an interrupt that comes before this is not heard.
  stopping = false
  if (live) out({ type: 'user', message: first.message, uuid: first.uuid, isReplay: true, parent_tool_use_id: null })
  let block = null
  let text = ''
  let point = ''
  const close = () => {
    if (block !== 'text') return
    block = null
    event({ type: 'content_block_stop' })
    point = uuid()
    out({ type: 'assistant', uuid: point, message: { model: 'claude-fake', content: [{ type: 'text', text }], usage }, parent_tool_use_id: null })
    text = ''
  }
  const t = {
    text: asked, turns: session.turns, mcp, pics: first.message.content.filter?.((c) => c.type === 'image').length,
    stopped: () => stopping,
    say(w) {
      if (block !== 'text') (block = 'text'), event({ type: 'message_start', message: { usage } }), event({ type: 'content_block_start', content_block: { type: 'text' } })
      text += w
      event({ type: 'content_block_delta', delta: { type: 'text_delta', text: w } })
    },
    async tool(name, input, run) {
      close()
      const id = `toolu_${uuid().slice(0, 8)}`
      event({ type: 'content_block_start', content_block: { type: 'tool_use', name: `mcp__skitter__${name}`, id } })
      event({ type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } })
      point = uuid()
      out({ type: 'assistant', uuid: point, message: { model: 'claude-fake', content: [{ type: 'tool_use', id, name: `mcp__skitter__${name}`, input }], usage }, parent_tool_use_id: null })
      const result = await run().catch((e) => e.message)
      out({ type: 'user', uuid: uuid(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: result }] }, parent_tool_use_id: null })
    },
    read() {
      return queue.splice(0).map((m) => {
        asked += ` + ${m.text}`
        life(m.uuid, 'started')
        out({ type: 'user', message: m.message, uuid: m.uuid, isReplay: true, parent_tool_use_id: null })
        life(m.uuid, 'completed')
        return m.text
      })
    },
  }
  let reply = ''
  let error
  try { reply = await play(t) } catch (e) { error = e.message }
  close()
  session.turns.push({ user: asked, reply, point })
  keep('claude', session)
  // "greedy" takes up a waiting message as the turn ends, so it can no longer be cancelled.
  const next = /\bgreedy\b/.test(first.text) ? queue.shift() : undefined
  const end = { type: 'result', usage, modelUsage: { 'claude-fake': { contextWindow: 200_000 } } }
  if (stopping) out({ ...end, subtype: 'error_during_execution', is_error: true, errors: [] })
  else if (error) out({ ...end, subtype: 'success', is_error: true, result: error })
  else out({ ...end, subtype: 'success', is_error: false, result: reply })
  life(first.uuid, 'completed')
  running = false
  // The real one takes up a waiting message at once, before a cancel can reach it, unless it is slow to.
  const then = next ?? queue.shift()
  if (then) {
    if (next) await sleep(TICK * 3)
    await turn(then)
  }
}

if (live) {
  const lines = readline.createInterface({ input: process.stdin })
  lines.on('line', async (l) => {
    const m = JSON.parse(l)
    if (m.type === 'control_request') {
      const ok = (response) => out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response } })
      const { subtype, message_uuid } = m.request
      if (subtype === 'interrupt') (stopping = running), ok({ still_queued: queue.map((x) => x.uuid) })
      else if (subtype === 'cancel_async_message') {
        const i = queue.findIndex((x) => x.uuid === message_uuid)
        if (i >= 0) queue.splice(i, 1), life(message_uuid, 'cancelled')
        ok({ cancelled: i >= 0, message_uuid })
      } else ok({ commands: [] })
    } else if (m.type === 'user') {
      const c = m.message.content
      const msg = { uuid: m.uuid ?? uuid(), message: m.message, text: typeof c === 'string' ? c : c.filter((x) => x.type === 'text').map((x) => x.text).join('\n') }
      life(msg.uuid, 'queued')
      if (running) queue.push(msg)
      else await turn(msg)
    }
  })
  // The real one ends when nobody is there to talk to.
  lines.on('close', () => process.exit(0))
} else {
  let all = ''
  for await (const d of process.stdin) all += d
  process.on('SIGTERM', () => process.exit(143))
  await turn({ uuid: uuid(), text: all, message: { role: 'user', content: all } })
  process.exit(0)
}

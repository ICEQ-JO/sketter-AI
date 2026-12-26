// Claude Code stays open with messages going in as they come. Its walls are the flags of the one-shot way.
import { randomUUID } from 'node:crypto'
import { command, kind } from './brains.ts'
import { beat, child, steers, turns, Unable } from './talk-proc.ts'
import type { Say, Start, Talk } from './talk.ts'

const content = (s: Say) => [...(s.pics ?? []).map((p) => ({ type: 'image', source: { type: 'base64', media_type: p.mime, data: p.data } })), { type: 'text', text: s.text }]

export async function claude(s: Start): Promise<Talk> {
  if (s.fork && !s.fork.after && s.fork.before) throw new Unable('Claude Code can only copy a conversation up to a reply.')
  const c = await command('claude', s.link, s.session, s.model, { effort: s.effort, fork: s.fork && { at: s.fork.after } })
  const turn = turns(s.on)
  const steer = steers(turn.tell)
  const asked = new Map<string, (r: any) => void>()
  let ready: (ok: boolean) => void
  let session = ''
  let closed = false
  let open = false
  let stopping = false
  let asking = ''
  let ending = false
  let more = false
  let point = ''
  let used = 0
  let model = ''
  let failed = ''
  let gone = ''
  let stuck: NodeJS.Timeout | undefined

  const control = (request: object) => new Promise<any>((yes) => {
    const request_id = randomUUID()
    asked.set(request_id, yes)
    p.write({ type: 'control_request', request_id, request })
  })
  /** Take back a message it has not read. If it is too late for that, it will be answered. */
  const cancel = async (uuid: string) => {
    const r = await control({ subtype: 'cancel_async_message', message_uuid: uuid })
    if (!steer.waiting.has(uuid)) return
    steer.settle(uuid, !r?.cancelled)
    if (!r?.cancelled) more = true
  }

  async function result(m: any) {
    clearTimeout(stuck)
    const window = (m.modelUsage?.[model] ?? Object.values(m.modelUsage ?? {})[0]) as { contextWindow?: number } | undefined
    for (const h of kind('claude').hear(m)) if (h.tokens) turn.tell({ tokens: h.tokens })
    if (used && window?.contextWindow) turn.tell({ full: Math.min(1, used / window.contextWindow) })
    if (point) turn.tell({ point })
    ending = true
    await Promise.all([...steer.waiting.keys()].map(cancel))
    ending = false
    // A message it had already taken up is answered next, as part of this turn.
    if (more && !stopping) return void (more = false)
    more = false
    await beat()
    if (m.is_error && !stopping) turn.done({ error: String(m.result || m.errors?.join('\n') || 'The agent stopped with an error.') })
    else turn.done(m.result && !stopping ? { result: String(m.result) } : {})
  }

  const p = child({ ...c, args: [...c.args, '--input-format', 'stream-json', '--replay-user-messages'] }, {
    line(m) {
      if (m.type === 'control_response') {
        if (m.response.request_id === 'init') return ready(m.response.subtype === 'success')
        asked.get(m.response.request_id)?.(m.response.response)
        return void asked.delete(m.response.request_id)
      }
      if (m.type === 'control_request') return p.write({ type: 'control_response', response: { subtype: 'error', request_id: m.request_id, error: 'Not allowed here.' } })
      if (m.type === 'result' && m.errors) failed = m.errors.join(' ')
      if (!turn.open) return
      if (m.session_id && !m.parent_tool_use_id && m.session_id !== session) turn.tell({ session: (session = m.session_id) })
      if (m.type === 'user' && m.isReplay && steer.settle(m.uuid, true)) {
        if (ending) more = true
        return
      }
      // An interrupt that came before it had begun on the message is not heard.
      if (m.type === 'user' && m.uuid === asking && stopping) void control({ subtype: 'interrupt' })
      if (m.parent_tool_use_id) return
      if (m.type === 'system' && m.subtype === 'init') model = m.model
      const u = m.type === 'assistant' ? m.message.usage : m.event?.type === 'message_start' ? m.event.message?.usage : m.event?.usage
      if (u?.input_tokens !== undefined) used = u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.output_tokens ?? 0)
      if (m.type === 'assistant') point = m.uuid ?? point
      if (m.type === 'result') return void result(m)
      if (m.type === 'stream_event' || m.type === 'assistant') for (const h of kind('claude').hear(m)) if (!h.session) turn.tell(h)
    },
    exit(why) {
      clearTimeout(stuck)
      ready(false)
      gone = why
      failed ||= why
      asked.forEach((r) => r(undefined))
      steer.drop()
      if (closed) return
      turn.done(stopping ? {} : { error: why })
      if (open) s.gone(why)
    },
  })

  const ok = await new Promise<boolean>((yes) => {
    const slow = setTimeout(() => yes(false), 30_000)
    ready = (v) => (clearTimeout(slow), yes(v))
    p.write({ type: 'control_request', request_id: 'init', request: { subtype: 'initialize' } })
  })
  if (!ok) {
    closed = true
    p.close(0)
    if (/No (conversation|message) found/i.test(failed)) throw new Unable('That conversation is gone.')
    throw new Error(failed || 'Claude Code did not answer.')
  }
  // From here on, a program that ends is worth telling.
  open = true

  return {
    send(say) {
      turn.begin()
      stopping = false
      more = false
      point = ''
      used = 0
      if (gone) return turn.done({ error: gone })
      p.write({ type: 'user', uuid: (asking = randomUUID()), message: { role: 'user', content: content(say) }, parent_tool_use_id: null })
    },
    steer(say) {
      if (!turn.open || ending || stopping) return Promise.resolve(false)
      const uuid = randomUUID()
      const read = steer.add(uuid, say.id)
      p.write({ type: 'user', uuid, message: { role: 'user', content: content(say) }, parent_tool_use_id: null })
      return read
    },
    stop() {
      if (!turn.open || stopping) return
      stopping = true
      for (const uuid of steer.waiting.keys()) void cancel(uuid)
      void control({ subtype: 'interrupt' })
      // One that does not listen is ended.
      stuck = setTimeout(() => p.kill(), 8000)
    },
    close() {
      closed = true
      steer.drop()
      // Mid-reply it would finish the reply first.
      p.close(turn.open ? 100 : 1500)
      turn.done()
    },
  }
}

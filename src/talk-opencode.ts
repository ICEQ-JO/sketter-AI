// OpenCode 2 stays open as its own local server, one for each conversation, with a password made for it.
// It listens on 127.0.0.1 only, and ends when its input closes, so it never outlives Skitter.
import { randomBytes } from 'node:crypto'
import { command, desk, modelName, plainError, programOf, skitterTool } from './brains.ts'
import { beat, child, steers, turns, Unable } from './talk-proc.ts'
import type { Say, Start, Talk } from './talk.ts'

const body = (s: Say) => ({ text: s.text, ...(s.pics?.length && { files: s.pics.map((p, i) => ({ uri: `data:${p.mime};base64,${p.data}`, name: `picture-${i + 1}.${p.mime.split('/')[1]}` })) }) })
const TOOL: Record<string, string> = { webfetch: 'WebFetch', websearch: 'WebSearch' }
const toolName = (n: string) => TOOL[n] ?? skitterTool(n)

export async function opencode(s: Start): Promise<Talk> {
  const c = await command('opencode', s.link)
  const password = randomBytes(24).toString('hex')
  const turn = turns(s.on)
  const steer = steers(turn.tell)
  const events = new AbortController()
  let url = ''
  let session = ''
  let closed = false
  let open = false
  let stopping = false
  let started = false
  let window = 0
  let sent: Promise<unknown> = Promise.resolve()
  let posting: Promise<unknown>[] = []
  let failed: string | undefined
  let stuck: NodeJS.Timeout | undefined
  /** What became of each waiting message, as the events tell it. */
  const fate = new Map<string, boolean>()
  const decided = new Map<string, () => void>()
  const decide = (id: string, read: boolean) => (fate.set(id, read), decided.get(id)?.(), steer.settle(id, read))
  let ready: (v: boolean) => void
  const listening = new Promise<boolean>((yes) => {
    const slow = setTimeout(() => yes(false), 30_000)
    ready = (v) => (clearTimeout(slow), yes(v))
  })

  const p = child({ command: c.command, args: [...programOf('opencode')!.before, 'serve', '--hostname', '127.0.0.1', '--port', '0', '--stdio'], env: { ...c.env, OPENCODE_SERVER_PASSWORD: password } }, {
    line(m) {
      if (m.url) (url = m.url), ready(true)
    },
    exit(why) {
      clearTimeout(stuck)
      ready(false)
      failed = why
      events.abort()
      steer.drop()
      if (closed) return
      turn.done(stopping ? {} : { error: why })
      if (open) s.gone(why)
    },
  })
  const auth = { authorization: 'Basic ' + Buffer.from(`opencode:${password}`).toString('base64') }
  async function api(method: string, path: string, data?: object): Promise<any> {
    const r = await fetch(`${url}/api${path}`, { method, headers: { ...auth, 'content-type': 'application/json' }, body: data && JSON.stringify(data), signal: AbortSignal.timeout(30_000) })
    const text = await r.text()
    if (!r.ok) {
      let why = text.slice(0, 300)
      try { why = JSON.parse(text).message ?? why } catch {}
      throw Object.assign(new Error(why || `OpenCode answered ${r.status}`), { status: r.status })
    }
    return text ? JSON.parse(text) : {}
  }
  const at = () => `/session/${session}`
  /** Take a waiting message out. True when it had not been read. The reply to this is the same either way. */
  async function unqueue(id: string) {
    await api('DELETE', `${at()}/inbox/${id}`).catch(() => {})
    if (!fate.has(id)) await new Promise<void>((yes) => (decided.set(id, yes), setTimeout(yes, 2000).unref()))
    return !fate.get(id)
  }

  async function ended(error?: string) {
    // A message still waiting would start a turn of its own, so take it out. Too late for that: its turn is part of this one.
    await Promise.allSettled([sent, ...posting])
    let more = false
    for (const id of [...steer.waiting.keys()]) {
      const gone = await unqueue(id)
      steer.settle(id, !gone)
      more ||= !gone
    }
    if (more && !stopping) return
    clearTimeout(stuck)
    const n = await turnStarts().then((x) => x.length, () => 0)
    if (n) turn.tell({ point: `u${n}` })
    await beat()
    turn.done(error && !stopping ? { error } : {})
  }

  function note(type: string, d: any) {
    // Nobody is there to say yes, and the answer would be no.
    if (type === 'permission.asked') return void api('POST', `/session/${d.sessionID}/permission/${d.id}/reply`, { decision: 'reject' }).catch(() => {})
    if (type === 'form.created') return void api('DELETE', `/session/${d.form.sessionID}/form/${d.form.id}`).catch(() => {})
    if (d?.sessionID !== session || !turn.open) return
    if (type === 'session.execution.started') started = true
    else if (type === 'session.text.started') turn.tell({ text: '' })
    else if (type === 'session.text.delta') turn.tell({ more: d.delta })
    else if (type === 'session.reasoning.started') turn.tell({ think: true })
    else if (type === 'session.tool.input.started') turn.tell({ tool: toolName(d.name) }), names.set(d.id, toolName(d.name))
    else if (type === 'session.tool.input.delta') turn.tell({ writing: d.delta })
    else if (type === 'session.tool.called') turn.tell({ step: { name: names.get(d.id) ?? 'tool', input: d.input ?? {} } })
    else if (type === 'session.tool.success' || type === 'session.tool.failed') turn.tell({ think: true })
    else if (type === 'session.retry.scheduled') turn.tell({ status: 'The model is busy, trying again' })
    else if (type === 'session.inbox.delivered') decide(d.inboxID, true)
    else if (type === 'session.inbox.cancelled') decide(d.inboxID, false)
    else if (type === 'session.step.ended' && d.tokens) {
      const t = d.tokens
      turn.tell({ tokens: { fresh: t.input + (t.cache?.write ?? 0), cached: t.cache?.read ?? 0, out: t.output + (t.reasoning ?? 0) } })
      if (window) turn.tell({ full: Math.min(1, (t.input + (t.cache?.write ?? 0) + (t.cache?.read ?? 0) + t.output + (t.reasoning ?? 0)) / window) })
    } else if (started && /^session\.execution\.(succeeded|failed|interrupted)$/.test(type)) {
      started = false
      void ended(type.endsWith('failed') ? plainError(d.error?.message) : undefined)
    }
  }
  const names = new Map<string, string>()

  async function listen() {
    const r = await fetch(`${url}/api/event`, { headers: auth, signal: events.signal })
    if (!r.ok || !r.body) throw new Error(`OpenCode answered ${r.status}`)
    let first!: () => void
    const connected = new Promise<void>((yes, no) => ((first = yes), setTimeout(() => no(new Error('OpenCode sent no events')), 15_000).unref()))
    void (async () => {
      let rest = ''
      for await (const chunk of r.body!.pipeThrough(new TextDecoderStream())) {
        const blocks = (rest + chunk).split(/\r?\n\r?\n/)
        rest = blocks.pop()!
        for (const b of blocks) {
          const data = b.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('')
          if (!data) continue
          first()
          try {
            const m = JSON.parse(data)
            note(m.type, m.data ?? m.properties)
          } catch (e) { console.error(e) }
        }
      }
    })().catch(() => {}).finally(() => !closed && p.kill())
    await connected
  }

  /** The message that began each turn. What was said in the middle of a turn belongs to it. */
  async function turnStarts() {
    const all: { id: string; type: string; metadata?: { steer?: boolean } }[] = []
    let cursor: string | undefined
    do {
      const page = await api('GET', `${at()}/message?${cursor ? `cursor=${encodeURIComponent(cursor)}` : 'order=asc&limit=200'}`)
      all.push(...page.data)
      cursor = page.data.length ? (page.cursor?.next ?? undefined) : undefined
    } while (cursor)
    return all.filter((m) => m.type === 'user' && !m.metadata?.steer).map((m) => m.id)
  }
  // A copy of a conversation gets new message ids, so a point is the number of the turn, which stays.
  async function leftOut({ after, before }: NonNullable<Start['fork']>) {
    const n = Number((after ?? before)?.slice(1))
    if (!after && !before) return undefined
    const starts = await turnStarts()
    if (!(n >= 1 && n <= starts.length)) throw new Unable('That message is gone.')
    return starts[after ? n : n - 1]
  }

  try {
    if (!(await listening)) throw new Error(failed ?? 'OpenCode did not start its server.')
    await listen()
    // The walls are the agent's rules. Without them this would be an agent with a shell and files.
    const here = `?location[directory]=${encodeURIComponent(desk())}`
    const name = modelName(s.model)
    const ref = name?.includes('/') ? { providerID: name.slice(0, name.indexOf('/')), id: name.slice(name.indexOf('/') + 1).split('#')[0] } : undefined
    let rules: { action: string; resource: string; effect: string }[] | undefined
    for (let tries = 0; !rules && tries < 20; tries++) {
      rules = (await api('GET', `/agent${here}`)).data.find((a: any) => a.id === 'skitter')?.permissions
      if (!rules) await new Promise((r) => setTimeout(r, 100))
    }
    const shut = (rules ?? []).map((r) => `${r.action} ${r.resource} ${r.effect}`).lastIndexOf('* * deny')
    if (shut < 0 || rules!.slice(shut).some((r) => r.effect !== 'deny' && !/^(skitter_\*|webfetch|websearch)$/.test(r.action))) throw new Error('OpenCode did not take the limits it was given')
    // How much it can remember, and which ways of thinking the model has.
    const info = await (ref ? api('GET', `/model${here}`).then((r) => r.data.find((m: any) => m.id === ref.id && m.providerID === ref.providerID)) : api('GET', `/model/default${here}`).then((r) => r.data)).catch(() => undefined)
    window = info?.limit?.context ?? 0
    const model = ref && { ...ref, ...(s.effort && info?.variants?.some((v: any) => v.id === s.effort) && { variant: s.effort }) }
    if (!s.session) session = (await api('POST', '/session', { agent: 'skitter', ...(model && { model }), location: { directory: desk() } })).data.id
    else {
      session = s.session
      await api('GET', at()).catch((e) => { throw e.status === 404 || e.status === 400 ? new Unable('That conversation is gone.') : e })
      if (s.fork) {
        const before = await leftOut(s.fork)
        session = (await api('POST', `${at()}/fork`, before ? { before } : {}).catch((e) => { throw new Unable(`That conversation cannot be copied. ${e.message}`) })).data.id
      }
      // The walls are the agent's, so an older conversation gets it again.
      await api('POST', `${at()}/agent`, { agent: 'skitter' })
      if (model) await api('POST', `${at()}/model`, { model })
    }
    open = true
  } catch (e) {
    closed = true
    events.abort()
    p.close(0)
    throw e
  }

  return {
    send(say) {
      turn.begin()
      stopping = started = false
      posting = []
      fate.clear()
      turn.tell({ session })
      if (failed) return turn.done({ error: failed })
      sent = api('POST', `${at()}/prompt`, body(say)).catch((e) => turn.done(stopping ? {} : { error: plainError(e.message) }))
    },
    async steer(say) {
      if (!turn.open || stopping) return false
      let read: Promise<boolean> | undefined
      const post = sent.then(() => api('POST', `${at()}/prompt`, { ...body(say), delivery: 'steer', metadata: { steer: true } })).then((r) => {
        read = steer.add(r.data.id, say.id)
        if (fate.has(r.data.id)) steer.settle(r.data.id, fate.get(r.data.id)!)
      })
      posting.push(post.catch(() => {}))
      try { await post } catch { return false }
      // The turn may have ended while it was on its way.
      if (!turn.open) {
        const id = [...steer.waiting.entries()].find(([, w]) => w.id === say.id)?.[0]
        if (id) void unqueue(id).then((gone) => steer.settle(id, !gone))
      }
      return read!
    },
    stop() {
      if (!turn.open || stopping) return
      stopping = true
      void sent.then(async () => {
        for (const id of [...steer.waiting.keys()]) if (await unqueue(id)) steer.settle(id, false)
        if (turn.open) await api('POST', `${at()}/interrupt`)
      }).catch(() => p.kill())
      // Nothing to interrupt yet means no word about it either.
      stuck = setTimeout(() => void ended(), 5000)
    },
    close() {
      closed = true
      clearTimeout(stuck)
      events.abort()
      steer.drop()
      p.close()
      turn.done()
    },
  }
}

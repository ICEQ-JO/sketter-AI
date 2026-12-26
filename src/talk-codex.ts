// Codex stays open as `codex app-server`. It has no flag to leave the user's settings out, so every wall is set
// again here, checked before the first message, and if anything does not hold, the one-shot way is used instead.
import { command, desk, modelName, NO_CODE, plainError, programOf, rulesFile, say, toml, usualModel, cleanEnv } from './brains.ts'
import { persona } from './guide.ts'
import { beat, child, steers, turns, Unable } from './talk-proc.ts'
import type { Say, Start, Talk } from './talk.ts'

const input = (s: Say) => [...(s.pics ?? []).map((p) => ({ type: 'image', url: `data:${p.mime};base64,${p.data}` })), { type: 'text', text: s.text, text_elements: [] }]
/** The only answers to anything it asks leave to do. */
const NO: Record<string, object> = {
  'item/commandExecution/requestApproval': { decision: 'decline' }, 'item/fileChange/requestApproval': { decision: 'decline' },
  'mcpServer/elicitation/request': { action: 'decline' }, 'item/permissions/requestApproval': { permissions: {}, scope: 'turn' },
  'item/tool/requestUserInput': { answers: {} }, 'item/tool/call': { success: false, contentItems: [] },
  applyPatchApproval: { decision: 'denied' }, execCommandApproval: { decision: 'denied' },
}

/** The command line that shuts out what the user's settings would let in. */
async function walls(link: Start['link']) {
  const off = Object.keys(NO_CODE).flatMap((k) => ['-c', `features.${k}=false`])
  // With plugins off this names exactly the servers from the settings file.
  const servers = JSON.parse(await say(programOf('codex')!, [...off, 'mcp', 'list', '--json'])) as { name: string; enabled?: boolean }[]
  const others = servers.filter((x) => x.name !== 'skitter' && x.enabled !== false).map((x) => x.name)
  // A dot would be read as a level in the setting's name, and nothing can quote it.
  const odd = others.find((n) => /[.="']/.test(n))
  if (odd) throw new Error(`cannot turn off the MCP server "${odd}" from the command line`)
  const set = {
    sandbox_mode: 'read-only', approval_policy: 'never', model_provider: 'openai', web_search: 'cached', notify: [], instructions: '', developer_instructions: '',
    model_instructions_file: rulesFile(), 'mcp_servers.skitter': { ...link, enabled: true, default_tools_approval_mode: 'approve' },
  }
  return ['app-server', ...others.flatMap((n) => ['-c', `mcp_servers.${n}.enabled=false`]), ...off, ...Object.entries(set).flatMap(([k, v]) => ['-c', `${k}=${toml(v)}`])]
}

export async function codex(s: Start): Promise<Talk> {
  const p0 = programOf('codex')!
  const args = await walls(s.link)
  const turn = turns(s.on)
  const steer = steers(turn.tell)
  const calls = new Map<number, { yes(v: any): void; no(e: Error): void }>()
  let n = 0
  let thread = ''
  let running: Promise<string> | undefined
  let closed = false
  let open = false
  let stopping = false
  let broken = ''
  let dead = ''
  let began: (() => void) | undefined
  let total = -1
  const streamed = new Set<string>()

  const call = (method: string, params: object = {}) => new Promise<any>((yes, no) => {
    if (dead) return no(new Error(dead))
    const id = ++n
    const slow = setTimeout(() => (calls.delete(id), no(new Error(`${method}: no answer`))), 30_000)
    calls.set(id, { yes: (v) => (clearTimeout(slow), yes(v)), no: (e) => (clearTimeout(slow), no(e)) })
    p.write({ id, method, params })
  })
  /** Something got through the walls. */
  const breach = (what: string) => {
    broken = `Codex tried to use ${what}, which the chat does not allow, so it was stopped.`
    p.kill('SIGKILL')
  }

  async function ended(t: { id: string; status: string; error?: { message?: string } }) {
    await beat()
    turn.tell({ point: t.id })
    // Accepted and still unread: the turn was cut short.
    steer.drop()
    await beat()
    turn.done(t.status === 'failed' && !stopping ? { error: plainError(t.error?.message) } : {})
  }

  function note(method: string, m: any) {
    if (method === 'mcpServer/startupStatus/updated' && m.name !== 'skitter' && m.status !== 'disabled' && m.status !== 'cancelled') return breach(`the MCP server ${m.name}`)
    if (!turn.open || (m.threadId && m.threadId !== thread)) return
    if (method === 'turn/started') began?.()
    const i = m.item
    if (i) {
      if (/^(commandExecution|fileChange|dynamicToolCall)$/.test(i.type)) return breach('a shell or files')
      if (i.type === 'mcpToolCall' && i.server !== 'skitter') return breach(`the MCP server ${i.server}`)
      const started = method === 'item/started'
      if (i.type === 'userMessage') steer.settle(i.clientId, true)
      else if (i.type === 'reasoning' && started) turn.tell({ think: true })
      else if (i.type === 'agentMessage') {
        if (started) turn.tell({ text: '' })
        else if (!streamed.has(i.id)) turn.tell({ more: i.text })
      } else if (i.type === 'mcpToolCall') {
        if (started) turn.tell({ tool: i.tool }), turn.tell({ writing: JSON.stringify(i.arguments ?? {}) })
        else turn.tell({ step: { name: i.tool, input: i.arguments ?? {} } }), turn.tell({ think: true })
      } else if (i.type === 'webSearch') {
        if (started) turn.tell({ tool: 'WebSearch' })
        else turn.tell({ step: { name: 'WebSearch', input: { query: i.query } } }), turn.tell({ think: true })
      }
    } else if (method === 'item/agentMessage/delta') {
      streamed.add(m.itemId)
      turn.tell({ more: m.delta })
    } else if (method === 'thread/tokenUsage/updated') {
      const { last, total: all, modelContextWindow } = m.tokenUsage
      // last is one request to the model, so these add up. The same one can be told twice.
      if (all.totalTokens !== total) turn.tell({ tokens: { fresh: Math.max(0, last.inputTokens - last.cachedInputTokens), cached: last.cachedInputTokens, out: last.outputTokens } })
      total = all.totalTokens
      if (modelContextWindow) turn.tell({ full: Math.min(1, last.totalTokens / modelContextWindow) })
    } else if (method === 'error' && m.willRetry) turn.tell({ status: 'The model is busy, trying again' })
    else if (method === 'turn/completed') void ended(m.turn)
  }

  const p = child({ command: p0.command, args: [...p0.before, ...args], env: cleanEnv() }, {
    line(m) {
      if (m.method && m.id !== undefined) p.write(NO[m.method] ? { id: m.id, result: NO[m.method] } : { id: m.id, error: { code: -32601, message: 'Not allowed here.' } })
      else if (m.method) note(m.method, m.params ?? {})
      else {
        const c = calls.get(m.id)
        calls.delete(m.id)
        if (m.error) c?.no(new Error(m.error.message))
        else c?.yes(m.result)
      }
    },
    exit(why) {
      why = dead = broken || why
      calls.forEach((c) => c.no(new Error(why)))
      calls.clear()
      steer.drop()
      if (closed) return
      turn.done(stopping ? {} : { error: why })
      if (open) s.gone(why)
    },
  })

  let model = ''
  let effort: string | undefined = s.effort
  try {
    await call('initialize', { clientInfo: { name: 'skitter', title: 'Skitter', version: '1' }, capabilities: { experimentalApi: true } })
    p.write({ method: 'initialized' })
    // A changed address cannot be set back from here, and the one-shot way never reads it.
    const { config } = await call('config/read')
    if (config.openai_base_url || (config.chatgpt_base_url && !/^https:\/\/chatgpt\.com\//.test(config.chatgpt_base_url)) || config.model_catalog_json) throw new Error('the settings send Codex to another address')
    const list = (await call('model/list')).data as { id: string; model?: string; isDefault?: boolean; defaultReasoningEffort?: string }[]
    model = modelName(s.model) ?? usualModel() ?? list.find((x) => x.isDefault)?.model ?? list[0]?.model ?? ''
    effort ??= list.find((x) => x.model === model || x.id === model)?.defaultReasoningEffort
    const settings = { model, modelProvider: 'openai', cwd: desk(), sandbox: 'read-only', approvalPolicy: 'never', baseInstructions: persona, developerInstructions: '', ...(effort && { config: { model_reasoning_effort: effort } }) }
    const how = !s.session ? call('thread/start', settings)
      : (s.fork ? call('thread/fork', { threadId: s.session, ...settings, ...(s.fork.after ? { lastTurnId: s.fork.after } : s.fork.before ? { beforeTurnId: s.fork.before } : {}) }) : call('thread/resume', { threadId: s.session, ...settings }))
        .catch((e) => { throw new Unable(`That conversation is gone. ${e.message}`) })
    const t = await how
    thread = t.thread.id
    if (t.approvalPolicy !== 'never' || t.sandbox?.type !== 'readOnly' || t.sandbox.networkAccess || t.modelProvider !== 'openai') throw new Error('Codex did not take the limits it was given')
    let cursor: string | undefined
    do {
      const page = await call('mcpServerStatus/list', { threadId: thread, ...(cursor && { cursor }) })
      const loose = page.data.find((x: any) => x.name !== 'skitter' && x.runtimeStatus !== 'disabled')
      if (loose) throw new Error(`the MCP server "${loose.name}" could not be turned off`)
      cursor = page.nextCursor ?? undefined
    } while (cursor)
    if (broken) throw new Error(broken)
    open = true
  } catch (e) {
    closed = true
    p.close(0)
    throw e
  }

  return {
    send(said) {
      turn.begin()
      stopping = false
      streamed.clear()
      turn.tell({ session: thread })
      running = call('turn/start', { threadId: thread, input: input(said), clientUserMessageId: said.id, model, ...(effort && { effort }) }).then((r) => r.turn.id as string)
      running.catch((e) => turn.done(stopping ? {} : { error: plainError(e.message) }))
    },
    async steer(said) {
      if (!turn.open || stopping) return false
      const read = steer.add(said.id, said.id)
      try {
        await call('turn/steer', { threadId: thread, expectedTurnId: await running, clientUserMessageId: said.id, input: input(said) })
      } catch {
        steer.settle(said.id, false)
      }
      return read
    },
    stop() {
      if (!turn.open || stopping) return
      stopping = true
      void running?.then(async (turnId) => {
        // Right after it was asked, there is not yet a turn to interrupt.
        for (let tries = 0; turn.open && tries < 20; tries++) {
          const next = new Promise<void>((yes) => ((began = yes), setTimeout(yes, 250)))
          if (await call('turn/interrupt', { threadId: thread, turnId }).then(() => true, () => false)) return
          await next
        }
        if (turn.open) p.kill()
      }).catch(() => {})
    },
    close() {
      closed = true
      steer.drop()
      p.close(turn.open ? 100 : 1500)
      turn.done()
    },
  }
}

import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { persona } from './guide.ts'
import { listed } from './opencode.ts'
import type { Heard as Said } from './talk.ts'
import type { Brain, Effort, Model, Tokens } from './types.ts'

// The agents the chat can run. Each is the user's own, unmodified program. It signs in by itself:
// Skitter never sees, stores or asks for an account or key.

export type Link = { command: string; args: string[]; env: Record<string, string> }
export type Program = { command: string; before: string[] }
/** One-shot Codex only counts the whole thread so far. */
export type Heard = Said & { soFar?: Tokens }
/** fork: go on with a copy of the session, up to and with the message called at. */
type Run = { session?: string; model?: string; effort?: Effort; fork?: { at?: string } }
type Kind = {
  name: string; bins: string[]; env: string; install: string; signIn: string
  run(o: Run & { link: Link; major: number }): { args: string[]; env?: Record<string, string> }
  hear(m: any): Heard[]
  models(p: Program, major: number): Promise<Model[]>
  /** Commands that add Skitter to the agent's own settings. The first may fail. */
  join(l: Link): string[][]
  /** What its settings say about Skitter now. */
  joined(): string | undefined
}

const WINDOWS = process.platform === 'win32'
const home = (...p: string[]) => path.join(os.homedir(), ...p)
const text = (f: string) => { try { return fs.readFileSync(f, 'utf8') } catch { return '' } }

/** npm puts a .cmd file on Windows, which cannot be started directly. This finds what it starts. */
export function behind(cmd: string): Program | null {
  const target = [...text(cmd).matchAll(/"%(?:~dp0|dp0%)\\([^"]+)"/gi)].map((m) => m[1]).find((x) => !/^node(\.exe)?$/i.test(x))
  if (!target) return null
  const file = path.join(path.dirname(cmd), ...target.split('\\'))
  return /\.exe$/i.test(file) ? { command: file, before: [] } : { command: 'node', before: [file] }
}
function locate(names: string[]): Program | null {
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)
  for (const n of names) {
    // A script named directly runs with this Node on every system. The tests use it for their fake agents.
    if (path.isAbsolute(n) && /\.m?js$/.test(n) && fs.existsSync(n)) return { command: process.execPath, before: [n] }
    for (const d of path.isAbsolute(n) ? [''] : dirs)
      for (const end of WINDOWS && !path.extname(n) ? ['.exe', '.cmd'] : ['']) {
        const f = path.join(d, n + end)
        try {
          if (!fs.statSync(f).isFile()) continue
          if (!WINDOWS) fs.accessSync(f, fs.constants.X_OK)
        } catch { continue }
        if (!/\.cmd$/i.test(f)) return { command: f, before: [] }
        const p = behind(f)
        if (p) return p
      }
  }
  return null
}

/** If Skitter itself was started from an agent, don't look like a session inside that one. */
export const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDECODE|OPENCODE_(SESSION_ID|SERVER_PASSWORD|CONFIG_CONTENT)|CODEX_(THREAD_ID|SANDBOX.*)|CLAUDE_CODE_(ENTRYPOINT|SSE_PORT|SESSION.*|CHILD.*|EXECPATH.*))$/.test(k))) as Record<string, string>

/** An empty folder: the agent works through the canvas, not on files. */
export const desk = () => {
  const d = path.join(os.tmpdir(), 'skitter-agent')
  fs.mkdirSync(d, { recursive: true })
  return d
}
export const say = (p: Program, args: string[], timeout = 25_000) => new Promise<string>((yes, no) => {
  const c = execFile(p.command, [...p.before, ...args], { cwd: desk(), env: cleanEnv(), timeout, maxBuffer: 2e7, windowsHide: true }, (e, out, err) => (e ? no(new Error((err || out || e.message).trim().split('\n').slice(-3).join(' ').slice(0, 300))) : yes(out)))
  c.stdin?.end()
})

export const toml = (v: unknown): string => (Array.isArray(v) ? `[${v.map(toml).join(',')}]` : v && typeof v === 'object' ? `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}=${toml(x)}`).join(',')}}` : JSON.stringify(v))
const envFlags = (flag: string, env: Record<string, string>) => Object.entries(env).flatMap(([k, v]) => [flag, `${k}=${v}`])
export const skitterTool = (n: string) => n.replace(/^(mcp__skitter__|skitter_)/, '')

const claude: Kind = {
  name: 'Claude Code', bins: ['claude'], env: 'SKITTER_CLAUDE', install: 'https://claude.com/claude-code', signIn: 'claude',
  run: ({ link, session, model, effort, fork }) => ({
    args: [
      '-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--restricted', '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: { skitter: link } }),
      '--tools', 'WebSearch,WebFetch', '--allowedTools', 'mcp__skitter,WebSearch,WebFetch',
      '--disable-slash-commands', '--system-prompt', persona,
      ...(session ? ['--resume', session] : []), ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : []),
      ...(fork ? ['--fork-session', ...(fork.at ? ['--resume-session-at', fork.at] : [])] : []),
    ],
  }),
  hear(m) {
    const out: Heard[] = m.session_id && !m.parent_tool_use_id ? [{ session: m.session_id }] : []
    if (m.type === 'stream_event') {
      const { type, content_block: block, delta } = m.event
      if (type === 'content_block_start') out.push(block.type === 'tool_use' ? { tool: skitterTool(block.name) } : block.type === 'text' ? { text: '' } : { think: true })
      else if (type === 'content_block_delta' && delta.type === 'text_delta') out.push({ more: delta.text })
      else if (type === 'content_block_delta' && delta.type === 'input_json_delta') out.push({ writing: delta.partial_json })
    } else if (m.type === 'assistant') {
      for (const c of m.message.content) if (c.type === 'tool_use') out.push({ step: { name: skitterTool(c.name), input: c.input } })
    } else if (m.type === 'result') {
      const u = m.usage
      if (u) out.push({ tokens: { fresh: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), cached: u.cache_read_input_tokens ?? 0, out: u.output_tokens ?? 0 } })
      out.push(m.is_error ? { error: String(m.result ?? m.errors?.join('\n') ?? 'The agent stopped with an error.'), done: true } : { result: String(m.result ?? ''), done: true })
    }
    return out
  },
  // Claude Code has no list to ask for. These names always mean the newest of each.
  models: async () => [{ id: 'fable', name: 'Fable' }, { id: 'opus', name: 'Opus' }, { id: 'sonnet', name: 'Sonnet' }, { id: 'haiku', name: 'Haiku' }],
  join: (l) => [['mcp', 'remove', '--scope', 'user', 'skitter'], ['mcp', 'add', '--scope', 'user', 'skitter', ...envFlags('-e', l.env), '--', l.command, ...l.args]],
  joined() {
    try {
      const s = JSON.parse(text(process.env.CLAUDE_CONFIG_DIR ? path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json') : home('.claude.json'))).mcpServers?.skitter
      return s && JSON.stringify(s)
    } catch { return undefined }
  },
}

// Codex keeps its own tools for code. None of them are needed to draw. Older versions skip names they do not know.
export const NO_CODE = Object.fromEntries(['shell_tool', 'unified_exec', 'plugins', 'apps', 'hooks', 'multi_agent', 'goals', 'image_generation', 'browser_use', 'computer_use', 'view_image'].map((k) => [k, false]))
const codexHome = (...p: string[]) => path.join(process.env.CODEX_HOME || home('.codex'), ...p)
export const rulesFile = () => {
  const f = path.join(desk(), 'persona.md')
  fs.writeFileSync(f, persona)
  return f
}
/** Codex runs without its settings file, with the servers and hooks in it, but the model chosen there still counts. */
export function usualModel() {
  const own = text(codexHome('config.toml')).split(/^\s*\[/m)[0]
  return /^\s*model_provider\s*=/m.test(own) ? undefined : own.match(/^\s*model\s*=\s*["']([\w.:/-]+)["']/m)?.[1]
}
const codex: Kind = {
  name: 'Codex', bins: ['codex'], env: 'SKITTER_CODEX', install: 'https://developers.openai.com/codex/cli', signIn: 'codex login',
  run({ link, session, model, effort, fork }) {
    const usual = usualModel()
    const set = { sandbox_mode: 'read-only', approval_policy: 'never', model_instructions_file: rulesFile(), features: NO_CODE, 'mcp_servers.skitter': { ...link, default_tools_approval_mode: 'approve' }, ...(effort && { model_reasoning_effort: effort }) }
    return { args: ['exec', ...(session ? [fork ? 'fork' : 'resume'] : []), '--json', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', ...((model ?? usual) ? ['-m', (model ?? usual)!] : []), ...Object.entries(set).flatMap(([k, v]) => ['-c', `${k}=${toml(v)}`]), ...(session ? [session] : []), '-'] }
  },
  hear(m) {
    const i = m.item
    if (m.type === 'thread.started') return [{ session: m.thread_id }]
    if (m.type === 'item.started' && i.type === 'mcp_tool_call') return [{ tool: i.tool }]
    if (m.type === 'item.started' && i.type === 'web_search') return [{ tool: 'WebSearch' }]
    if (m.type === 'item.completed' && i.type === 'mcp_tool_call') return [{ step: { name: i.tool, input: i.arguments ?? {} } }, { think: true }]
    if (m.type === 'item.completed' && i.type === 'web_search') return [{ step: { name: 'WebSearch', input: { query: i.query } } }, { think: true }]
    if (m.type === 'item.completed' && i.type === 'agent_message') return [{ text: i.text }]
    if (m.type === 'turn.completed') return [{ soFar: { fresh: m.usage.input_tokens - (m.usage.cached_input_tokens ?? 0), cached: m.usage.cached_input_tokens ?? 0, out: m.usage.output_tokens }, done: true }]
    if (m.type === 'turn.failed') return [{ error: plainError(m.error?.message), done: true }]
    return []
  },
  async models(p) {
    const list = JSON.parse(await say(p, ['debug', 'models'])).models as { slug: string; display_name?: string; visibility?: string; priority?: number }[]
    return list.filter((m) => m.visibility === 'list').sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99)).map((m) => ({ id: m.slug, name: m.display_name ?? m.slug }))
  },
  join: (l) => [['mcp', 'remove', 'skitter'], ['mcp', 'add', 'skitter', ...envFlags('--env', l.env), '--', l.command, ...l.args]],
  joined: () => text(codexHome('config.toml')).match(/^\[mcp_servers\.(?:skitter|"skitter")\]\n(?:(?!\[(?!mcp_servers\.skitter)).*\n?)*/m)?.[0],
}

const openHome = (f: string) => path.join(process.env.XDG_CONFIG_HOME || home('.config'), 'opencode', f)
const opencode: Kind = {
  name: 'OpenCode', bins: ['opencode2', 'opencode'], env: 'SKITTER_OPENCODE', install: 'https://opencode.ai', signIn: 'opencode auth login',
  run({ link, session, model, effort, fork, major }) {
    const server = { type: 'local', command: [link.command, ...link.args], environment: link.env }
    // Version 2 renamed most settings.
    const config = major >= 2
      ? { mcp: { servers: { skitter: { ...server, codemode: false } } }, agents: { skitter: { mode: 'primary', system: persona, permissions: [['*', 'deny'], ['skitter_*', 'allow'], ['webfetch', 'allow'], ['websearch', 'allow']].map(([action, effect]) => ({ action, resource: '*', effect })) } } }
      : { mcp: { skitter: { ...server, enabled: true } }, agent: { skitter: { mode: 'primary', prompt: persona, permission: { '*': 'deny', 'skitter_*': 'allow', webfetch: 'allow', websearch: 'allow' } } } }
    return { args: ['run', ...(major >= 2 ? ['--standalone'] : []), '--format', 'json', '--agent', 'skitter', ...(session ? ['--session', session] : []), ...(fork ? ['--fork'] : []), ...(model ? ['--model', effort && major >= 2 ? `${model.split('#')[0]}#${effort}` : model] : [])], env: { OPENCODE_CONFIG_CONTENT: JSON.stringify(config) } }
  },
  hear(m) {
    const p = m.part
    const out: Heard[] = m.sessionID ? [{ session: m.sessionID }] : []
    if (m.type === 'tool_use') out.push({ step: { name: ({ webfetch: 'WebFetch', websearch: 'WebSearch' } as Record<string, string>)[p.tool] ?? skitterTool(p.tool), input: p.state?.input ?? {} } }, { think: true })
    else if (m.type === 'text') out.push({ text: p.text })
    else if (m.type === 'retry') out.push({ status: 'The model is busy, trying again' })
    else if (m.type === 'step_finish' && p.tokens) out.push({ tokens: { fresh: p.tokens.input + (p.tokens.cache?.write ?? 0), cached: p.tokens.cache?.read ?? 0, out: p.tokens.output + (p.tokens.reasoning ?? 0) } })
    else if (m.type === 'error') out.push({ error: plainError(m.error?.data?.message ?? m.error?.message ?? m.error?.name) })
    return out
  },
  async models(p, major) {
    // Its server knows which models can draw. The plain list of names is the way back.
    if (major >= 2) {
      const list = await listed(p).catch(() => [])
      if (list.length) return list
    }
    const ids = (await say(p, ['models', ...(major >= 2 ? ['--standalone'] : [])])).split('\n').map((l) => l.trim()).filter((l) => /^[\w.-]+\/\S+$/.test(l))
    return ids.map((id) => ({ id, name: id.slice(id.indexOf('/') + 1).replace(/^~/, ''), from: id.slice(0, id.indexOf('/')) }))
  },
  join: (l) => [['mcp', 'add', 'skitter', '--global', ...envFlags('--env', l.env), '--', l.command, ...l.args]],
  joined: () => ['opencode.json', 'opencode.jsonc', 'config.json'].map((f) => text(openHome(f)).match(/"skitter"\s*:\s*\{[\s\S]{0,800}/)?.[0]).find(Boolean),
}

/** Some wrap the reason in JSON. */
export function plainError(s: unknown) {
  let t = String(s ?? 'The agent stopped with an error.')
  try { const j = JSON.parse(t); t = String(j.error?.message ?? j.detail ?? j.message ?? t) } catch {}
  // OpenCode keeps its free models for itself, and calls that a used up limit.
  if (/^Free usage limit reached|free tier can only be used/i.test(t)) return 'OpenCode’s free models only work inside OpenCode, not in this chat. Pick another model below.'
  if (/^Provider returned error\.?$/.test(t)) return 'The service that runs this model had a problem. Try again, or pick another model below.'
  return t
}

const KINDS: Record<Brain, Kind> = { claude, codex, opencode }
export const BRAINS = Object.keys(KINDS) as Brain[]
const isBrain = (b: unknown): b is Brain => BRAINS.includes(b as Brain)
export const kind = (b: Brain) => KINDS[b]

let seen: { at: number; programs: Partial<Record<Brain, Program>> } | undefined
/** Looked up again now and then, so installing one does not need a restart. */
function programs() {
  if (!seen || Date.now() - seen.at > 5000) seen = { at: Date.now(), programs: Object.fromEntries(BRAINS.map((b) => [b, locate(process.env[KINDS[b].env] ? [process.env[KINDS[b].env]!] : KINDS[b].bins)]).filter(([, p]) => p)) }
  return seen.programs
}
export const brains = () => BRAINS.map((id) => ({ id, name: KINDS[id].name, here: !!programs()[id], install: KINDS[id].install, signIn: KINDS[id].signIn }))
export const pickBrain = (want: unknown, before?: Brain): Brain | undefined => (isBrain(want) && programs()[want] ? want : before && programs()[before] ? before : BRAINS.find((b) => programs()[b]))

export const programOf = (b: Brain) => programs()[b]
const majors = new Map<string, Promise<number>>()
export const majorOf = (b: Brain, p: Program) => {
  if (b !== 'opencode') return Promise.resolve(0)
  const key = [p.command, ...p.before].join(' ')
  if (!majors.has(key)) majors.set(key, say(p, ['--version'], 10_000).then((v) => Number(v.match(/(\d+)\.\d+\.\d+/)?.[1] ?? 1), () => (majors.delete(key), 1)))
  return majors.get(key)!
}

/** A model name goes on a command line, so only the usual shapes pass. */
export const modelName = (m?: string) => (m && /^[\w~][\w.:/~#@+-]*$/.test(m) ? m : undefined)
export async function command(b: Brain, link: Link, session?: string, model?: string, more?: Pick<Run, 'effort' | 'fork'>) {
  const p = programs()[b]
  if (!p) throw new Error('That agent is not on this computer.')
  const r = KINDS[b].run({ link, session, model: modelName(model), ...more, major: await majorOf(b, p) })
  return { command: p.command, args: [...p.before, ...r.args], env: { ...cleanEnv(), ...r.env } }
}

const lists = new Map<Brain, { at: number; list: Promise<Model[]> }>()
export async function models(b: unknown): Promise<Model[]> {
  const p = isBrain(b) && programs()[b]
  if (!p || !isBrain(b)) return []
  const kept = lists.get(b)
  if (kept && Date.now() - kept.at < 10 * 60_000) return kept.list
  const list = majorOf(b, p).then((v) => KINDS[b].models(p, v))
  lists.set(b, { at: Date.now(), list })
  list.catch(() => lists.delete(b))
  return list
}

/** Whether each agent's own settings lead to this Skitter, another copy, or none. */
export const joined = (l: Link) => Object.fromEntries(BRAINS.map((b) => {
  const s = KINDS[b].joined()
  const last = l.args.find((a) => /[\\/]/.test(a)) ?? l.args.at(-1) ?? l.command
  return [b, !s ? 'no' : [l.command, last].every((x) => s.includes(JSON.stringify(x)) || s.includes(`'${x}'`)) ? 'yes' : 'other']
}))
export async function join(b: unknown, l: Link) {
  const p = isBrain(b) && programs()[b]
  if (!p || !isBrain(b)) throw new Error('That agent is not on this computer.')
  const list = KINDS[b].join(l)
  for (const [n, args] of list.entries()) await say(p, args).catch((e) => { if (n === list.length - 1) throw e })
}

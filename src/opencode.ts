// OpenCode 2 as a local server: how it is started and asked, and which of its models can draw here.
// It listens on 127.0.0.1 only, with a password made for it, and ends when its input closes.
import { randomBytes } from 'node:crypto'
import { cleanEnv, desk, type Program } from './brains.ts'
import { child } from './talk-proc.ts'
import type { Model } from './types.ts'

const wait = (ms: number) => new Promise<void>((yes) => setTimeout(yes, ms))
export const here = () => `?location[directory]=${encodeURIComponent(desk())}`

export function serve(program: Program, env: Record<string, string>, exit: (why: string) => void) {
  const password = randomBytes(24).toString('hex')
  const auth = { authorization: 'Basic ' + Buffer.from(`opencode:${password}`).toString('base64') }
  let url = ''
  let failed: string | undefined
  let ready: (v: boolean) => void
  const listening = new Promise<boolean>((yes) => {
    const slow = setTimeout(() => yes(false), 30_000)
    ready = (v) => (clearTimeout(slow), yes(v))
  })
  const p = child({ command: program.command, args: [...program.before, 'serve', '--hostname', '127.0.0.1', '--port', '0', '--stdio'], env: { ...env, OPENCODE_SERVER_PASSWORD: password } }, {
    line(m) {
      if (m.url) (url = m.url), ready(true)
    },
    exit(why) {
      failed = why
      ready(false)
      exit(why)
    },
  })
  return {
    p,
    async up() {
      if (!(await listening)) throw new Error(failed ?? 'OpenCode did not start its server.')
    },
    events: (signal: AbortSignal) => fetch(`${url}/api/event`, { headers: auth, signal }),
    async api(method: string, path: string, data?: object): Promise<any> {
      const r = await fetch(`${url}/api${path}`, { method, headers: { ...auth, 'content-type': 'application/json' }, body: data && JSON.stringify(data), signal: AbortSignal.timeout(30_000) })
      const text = await r.text()
      if (!r.ok) {
        let why = text.slice(0, 300)
        try { why = JSON.parse(text).message ?? why } catch {}
        throw Object.assign(new Error(why || `OpenCode answered ${r.status}`), { status: r.status })
      }
      return text ? JSON.parse(text) : {}
    },
  }
}

type Known = { id: string; providerID: string; enabled?: boolean; capabilities?: { tools?: boolean; output?: string[] }; cost?: { input: number; output: number }[] }
const costsNothing = (m: Known) => !!m.cost?.length && m.cost.every((c) => !c.input && !c.output)
/** Its own free models answer only inside OpenCode: https://opencode.ai/docs/zen */
const onlyThere = (m: Known) => m.providerID === 'opencode' && costsNothing(m)

/** Models that cannot use tools cannot draw, so they are left out. */
export function sorted(all: Known[], usual?: Known): Model[] {
  const list = all.filter((m) => m.enabled !== false && m.capabilities?.tools !== false && (m.capabilities?.output?.includes('text') ?? true)).map((m): Model => ({
    id: `${m.providerID}/${m.id}`, name: m.id.replace(/^~/, ''), from: m.providerID,
    // A plan you pay for each month also costs nothing per message, so the name has to say it too.
    ...(costsNothing(m) && /\bfree$/.test(m.id) && { free: true }),
    ...(onlyThere(m) && { off: true }),
    ...(m.id === usual?.id && m.providerID === usual.providerID && { usual: true }),
  }))
  const works = new Set(list.filter((m) => !m.off).map((m) => m.from))
  const groups = [...new Set(list.map((m) => m.from))].sort((a, b) => Number(works.has(b)) - Number(works.has(a)))
  const rank = (m: Model) => (m.off ? 2 : m.free ? 0 : 1)
  return groups.flatMap((g) => list.filter((m) => m.from === g).sort((a, b) => rank(a) - rank(b)))
}

export async function listed(program: Program): Promise<Model[]> {
  const s = serve(program, cleanEnv(), () => {})
  try {
    await s.up()
    // It adds its models bit by bit after it starts, and names another default until the last are in.
    let before = ''
    let same = Date.now()
    for (const end = Date.now() + 10_000; ; await wait(150)) {
      const all: Known[] = (await s.api('GET', `/model${here()}`)).data ?? []
      const usual: Known | undefined = (await s.api('GET', `/model/default${here()}`).catch(() => undefined))?.data
      const now = `${all.map((m) => `${m.providerID}/${m.id}`)} ${usual?.providerID}/${usual?.id}`
      if (now !== before) (before = now), (same = Date.now())
      if ((all.length && Date.now() - same > 900) || Date.now() > end) return sorted(all, usual)
    }
  } finally {
    s.p.close(500)
  }
}

/** What it knows about one model, or about its usual one. */
export async function about(api: ReturnType<typeof serve>['api'], ref?: { id: string; providerID: string }) {
  if (!ref) return (await api('GET', `/model/default${here()}`)).data
  for (const end = Date.now() + 3000; ; await wait(150)) {
    const m = (await api('GET', `/model${here()}`)).data.find((x: Known) => x.id === ref.id && x.providerID === ref.providerID)
    if (m || Date.now() > end) return m
  }
}

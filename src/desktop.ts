// The desktop app runs the server as its helper. These are the few things they say to each other.
type Port = { postMessage(m: object): void; on(e: 'message', f: (m: { data: any }) => void): void }
type Shot = { data: string; errors: string[] }

const port = (process as unknown as { parentPort?: Port }).parentPort
export const inApp = !!port

/** How an agent reaches this Skitter. Set by the desktop app. */
export const LINK: { command: string; args: string[]; env: Record<string, string> } | null = process.env.SKITTER_MCP ? JSON.parse(process.env.SKITTER_MCP) : null

let told = 0
/** Someone is using Skitter, so the app should stay open. */
export function active() {
  if (!port || Date.now() - told < 10_000) return
  told = Date.now()
  port.postMessage({ type: 'active' })
}

let n = 0
const waiting = new Map<number, { yes: (s: Shot) => void; no: (e: Error) => void }>()
port?.on('message', ({ data: m }) => {
  const w = waiting.get(m.id)
  if (m.type !== 'shot' || !w) return
  waiting.delete(m.id)
  if (m.error) w.no(new Error(m.error))
  else w.yes(m)
})
export const shootInApp = (url: string, w: number, h: number, max: number, more?: { outside: boolean; tall: boolean }) =>
  new Promise<Shot>((yes, no) => {
    waiting.set(++n, { yes, no })
    port!.postMessage({ type: 'shoot', id: n, url, w, h, max, ...more })
  })

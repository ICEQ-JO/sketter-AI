// What the live agents share: a child process that never outlives Skitter, and turns that end exactly once.
import { spawn, spawnSync } from 'node:child_process'
import { desk } from './brains.ts'
import type { Heard, Start } from './talk.ts'

/** Something the caller has to know about: the conversation is gone, or cannot be copied from there. */
export class Unable extends Error {}

const WINDOWS = process.platform === 'win32'
const running = new Set<number>()
/** The program and everything it started. */
function killTree(pid: number, signal: NodeJS.Signals) {
  try {
    if (WINDOWS) spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true, stdio: 'ignore' })
    else process.kill(-pid, signal)
  } catch { /* already gone */ }
}
process.on('exit', () => running.forEach((pid) => killTree(pid, 'SIGKILL')))

// When Skitter is killed, closing their input is not enough: Claude Code finishes its reply first, spending
// tokens with nobody listening. One small process outlives Skitter just long enough to end them.
const WATCH = `const all = new Set()
let rest = ''
process.stdin.on('data', (d) => {
  const lines = (rest + d).split('\\n')
  rest = lines.pop()
  for (const l of lines) l[0] === '+' ? all.add(+l.slice(1)) : all.delete(+l.slice(1))
})
const end = (signal) => all.forEach((pid) => {
  try {
    if (process.platform === 'win32') require('node:child_process').spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true })
    else process.kill(-pid, signal)
  } catch {}
})
process.stdin.on('end', () => all.size && setTimeout(() => { end('SIGTERM'); setTimeout(() => end('SIGKILL'), 1500) }, 500))`
let watch: ReturnType<typeof spawn> | undefined
function watched(line: string) {
  if (!watch) {
    // Inside the desktop app this program is Electron, which has to be told to act as Node.
    watch = spawn(process.execPath, ['-e', WATCH], { stdio: ['pipe', 'ignore', 'ignore'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, detached: true, windowsHide: true })
    watch.on('error', () => {})
    watch.stdin!.on('error', () => {})
    watch.unref()
    ;(watch.stdin as unknown as { unref(): void }).unref()
  }
  watch.stdin!.write(line + '\n')
}

export type Child = ReturnType<typeof child>
export function child(c: { command: string; args: string[]; env: Record<string, string> }, o: { line(m: any): void; exit(why: string): void }) {
  // Its own group, so all of it can be ended at once. Windows would open a window for that.
  const p = spawn(c.command, c.args, { cwd: desk(), env: c.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: !WINDOWS })
  if (p.pid) running.add(p.pid), watched(`+${p.pid}`)
  let err = ''
  let rest = ''
  let over = false
  const timers: NodeJS.Timeout[] = []
  p.stdin.on('error', () => {})
  p.stderr.setEncoding('utf8').on('data', (d: string) => (err = (err + d).slice(-2000)))
  p.stdout.setEncoding('utf8').on('data', (d: string) => {
    const lines = (rest + d).split('\n')
    rest = lines.pop()!
    for (const l of lines)
      try {
        if (l.trim()) o.line(JSON.parse(l))
      } catch (e) {
        if (!(e instanceof SyntaxError)) console.error(e)
      }
  })
  const end = (why: string) => {
    if (over) return
    over = true
    timers.forEach(clearTimeout)
    o.exit(why)
  }
  // What it started may still hold the pipes open, and would keep 'close' from coming.
  p.on('exit', () => p.pid && (WINDOWS || killTree(p.pid, 'SIGKILL'), running.delete(p.pid), watched(`-${p.pid}`)))
  p.on('error', (e) => end(e.message))
  // Its last few lines, without the colours a terminal would get.
  p.on('close', (code, signal) => end(err.replace(/\x1b\[[\d;]*m/g, '').trim().split('\n').slice(-3).join('\n').slice(-400) || `The agent exited (${signal ?? `code ${code}`}).`))
  return {
    write: (m: object) => void (over || p.stdin.write(JSON.stringify(m) + '\n')),
    end: (input?: string) => void p.stdin.end(input),
    kill: (signal: NodeJS.Signals = 'SIGTERM') => void (over || (p.pid && killTree(p.pid, signal))),
    /** Closing its input is enough for all of them. The rest is for one that does not listen. */
    close(patience = 1500) {
      if (over) return
      p.stdin.end()
      timers.push(setTimeout(() => this.kill(), patience), setTimeout(() => this.kill('SIGKILL'), patience + 2000))
    },
  }
}

/** done is said once for every send, whatever happens. */
export function turns(on: Start['on']) {
  let open = false
  const tell = (h: Heard) => {
    try { on(h) } catch (e) { console.error(e) }
  }
  return {
    tell,
    get open() { return open },
    begin() {
      if (open) throw new Error('A turn is already running.')
      open = true
    },
    done(h: Heard = {}) {
      if (!open) return
      open = false
      tell({ ...h, done: true })
    },
  }
}

/** Steering messages that have been sent and not yet read. */
export function steers(tell: (h: Heard) => void) {
  const waiting = new Map<string, { id: string; settle(read: boolean): void }>()
  return {
    waiting,
    add: (key: string, id: string) => new Promise<boolean>((settle) => waiting.set(key, { id, settle })),
    /** It was read, or it never will be. */
    settle(key: string, read: boolean) {
      const w = waiting.get(key)
      if (!w) return false
      waiting.delete(key)
      if (read) tell({ steered: w.id })
      w.settle(read)
      return true
    },
    drop() { for (const key of [...waiting.keys()]) this.settle(key, false) },
  }
}

/** Long enough for whoever was told false to act on it, before the turn ends. */
export const beat = () => new Promise<void>((yes) => setImmediate(yes))

#!/usr/bin/env node
import { spawn } from 'node:child_process'

const PORT = Number(process.env.SKITTER_PORT ?? 4747)
const url = `http://localhost:${PORT}`
const cmd = process.argv[2]

function open() {
  if (process.argv.includes('--no-open')) return
  const [bin, ...args] = process.platform === 'darwin' ? ['open', url] : process.platform === 'win32' ? ['cmd', '/c', 'start', '', url] : ['xdg-open', url]
  spawn(bin, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref()
}

if (cmd === 'mcp') await import('./mcp.ts')
else if (!cmd || cmd.startsWith('--no-open')) {
  const running = await fetch(`http://127.0.0.1:${PORT}/api/health`).then((r) => r.json() as Promise<{ skitter?: number }>, () => null)
  if (running?.skitter) console.log(`Skitter is already at ${url}`)
  else await import('./server.ts')
  setTimeout(open, 300)
} else {
  console.log(`skitter-canvas            start, and open ${url}
skitter-canvas --no-open  start without a browser
skitter-canvas mcp        connect an agent (it runs this for you)

Your work is in ~/Skitter. Set SKITTER_DIR to keep it elsewhere, SKITTER_PORT for another port.`)
  process.exit(cmd === 'help' || cmd === '--help' || cmd === '-h' ? 0 : 1)
}

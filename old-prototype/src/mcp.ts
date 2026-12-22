import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

const ROOT = path.join(import.meta.dirname, '..')
const PORT = Number(process.env.SKITTER_PORT ?? 4747)
const BASE = `http://127.0.0.1:${PORT}`

const up = () => fetch(`${BASE}/api/health`).then((r) => r.ok, () => false)

/** The canvas server outlives the agent session, so the browser tab stays connected. */
async function ensureServer() {
  if (await up()) return
  if (!fs.existsSync(path.join(ROOT, 'dist/index.html')))
    spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'build'], { cwd: ROOT, stdio: 'ignore' })
  spawn(process.execPath, [path.join(ROOT, 'src/server.ts')], { cwd: ROOT, detached: true, stdio: 'ignore' }).unref()
  for (let i = 0; i < 50; i++) {
    if (await up()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`could not start the canvas server on port ${PORT}`)
}

async function call(url: string, data?: unknown) {
  try {
    await ensureServer()
    const r = await fetch(BASE + url, data ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) } : undefined)
    const j = await r.json()
    if (!r.ok) return { isError: true, content: [{ type: 'text' as const, text: j.error as string }] }
    return { content: [{ type: 'text' as const, text: Array.isArray(j) ? j.join('\n') || 'none yet' : (j.text as string) }] }
  } catch (e) {
    return { isError: true, content: [{ type: 'text' as const, text: (e as Error).message }] }
  }
}

const GUIDE = `Skitter is a zoomable canvas the user watches live at http://localhost:${PORT}/#<canvas>. You write content; the app does layout and style. Never think about coordinates.

FORMAT (indentation matters)
title "Big title"
sub "One line under it"
theme dither            // or paper
section loop "What is an agent?"      // one 16:9 frame, reads as one slide
  sub "a model in a loop"
  flow f1 "caption"
    Goal > *Think* > Act >ok> Done     // *highlight*, >label> labels an arrow
    Act > Think                        // loops are fine
  stat s1 "1.9M" "tokens sent"
  chart c1 stairs "caption"            // bar, line, stairs
    Turn 1: 2, Turn 2: 4, Turn 3: 9*   // trailing * highlights
  code k1 ts "caption"
    const x = 1
  list l1 "caption"
    Term: short explanation
  note n1 "Takeaway line at the bottom"
note idea "Loose sticky note" @0,-200

EDITS (same tool, mix freely)
set loop.s1.text "2M"      // fields: text, label, variant, body; sections: title, sub
section loop               // no title: add or replace blocks inside it
  stat s2 "50" "turns"
del loop.s1
move loop.f1 after s1 | move loop before intro | move loop auto
reply 3 "Split it in two"  // answers and closes the user's thread #3

STYLE: 1 to 4 blocks per section, one idea each. Short words. *stars* for the one thing that matters.
Every reply includes what the user changed since you last looked, so you rarely need to re-read.`

const server = new McpServer({ name: 'skitter', version: '0.1.0' }, { instructions: GUIDE })
const canvas = z.string().describe('canvas name, e.g. "shipping"')
const at = (c: string) => `/api/c/${encodeURIComponent(c)}`

server.registerTool('list', { description: 'List canvases.', annotations: { readOnlyHint: true } }, () => call('/api/canvases'))

server.registerTool(
  'read',
  {
    description: 'Read a canvas. Default is a short outline with ids and open user threads. Pass `at` for full content of just the parts you need.',
    inputSchema: { canvas, at: z.string().optional().describe('"loop", "loop.s1", "loop, intro", or "all"') },
    annotations: { readOnlyHint: true },
  },
  (a) => call(`${at(a.canvas)}/read?at=${encodeURIComponent(a.at ?? '')}`),
)

server.registerTool(
  'edit',
  {
    description: 'Create or change a canvas with .skit text (format in server instructions). Existing ids update, new ids are added, all or nothing. A new canvas name creates it.',
    inputSchema: { canvas, text: z.string() },
  },
  (a) => call(`${at(a.canvas)}/agent-edit`, { text: a.text }),
)

server.registerTool(
  'changes',
  {
    description: 'What the user changed, drew or asked since you last looked. Set `wait` to pause until they do something.',
    inputSchema: { canvas, wait: z.number().min(0).max(55).optional().describe('seconds') },
    annotations: { readOnlyHint: true },
  },
  (a) => call(`${at(a.canvas)}/changes?wait=${a.wait ?? 0}`),
)

await server.connect(new StdioServerTransport())

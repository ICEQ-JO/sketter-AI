import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import about from '../package.json' with { type: 'json' } // built in: the desktop app copies this file out alone
import { guide } from './guide.ts'
import { ARRANGE, COLORS, FILLS, SHAPES } from './types.ts'

const ROOT = path.join(import.meta.dirname, '..')
const PORT = Number(process.env.SKITTER_PORT ?? 4747)
const BASE = `http://localhost:${PORT}`
const API = `http://127.0.0.1:${PORT}/api`

// Two agents on one canvas each get their own news.
const ME = process.env.SKITTER_AGENT ?? randomUUID()

const up = () => fetch(`${API}/health`).then((r) => r.ok, () => false)

/** The canvas server outlives the agent session, so open browser tabs stay connected. */
async function ensure() {
  if (await up()) return
  if (process.versions.electron) {
    // This copy came with the desktop app, so open that, without a window.
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env
    spawn(process.env.APPIMAGE ?? process.execPath, ['--background'], { detached: true, stdio: 'ignore', env }).on('error', () => {}).unref()
  } else if (!fs.existsSync(path.join(ROOT, 'dist/index.html'))) spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'build'], { cwd: ROOT, stdio: 'ignore' })
  if (!process.versions.electron) spawn(process.execPath, [path.join(import.meta.dirname, import.meta.filename.endsWith('.js') ? 'server.js' : 'server.ts')], { cwd: ROOT, detached: true, stdio: 'ignore' }).unref()
  for (let i = 0; i < 200; i++) {
    if (await up()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`could not start Skitter on port ${PORT}`)
}

async function call(name: string, data: object = {}) {
  try {
    await ensure()
    const r = await fetch(`${API}/agent/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-skitter': '1', 'x-agent': ME }, body: JSON.stringify(data) })
    const j = (await r.json()) as { text?: string; image?: string; pictures?: { data: string; mime: string }[]; error?: string }
    if (!r.ok) return { isError: true, content: [{ type: 'text' as const, text: j.error! }] }
    return { content: [...(j.pictures ?? []).map((p) => ({ type: 'image' as const, data: p.data, mimeType: p.mime })), ...(j.image ? [{ type: 'image' as const, data: j.image, mimeType: 'image/jpeg' }] : []), ...(j.text ? [{ type: 'text' as const, text: j.text }] : [])] }
  } catch (e) {
    return { isError: true, content: [{ type: 'text' as const, text: (e as Error).message }] }
  }
}

const server = new McpServer({ name: 'skitter', version: about.version }, { instructions: guide(BASE) })
const canvas = z.string().describe('"project/canvas"')
const ids = z.array(z.string()).optional()
const look = { readOnlyHint: true }
const arrows = z.array(z.string()).optional().describe('"from > to" or "from > to: label (dashed red)", by id')

server.registerTool('list', { description: 'List projects and their canvases.', annotations: look }, () => call('list'))
server.registerTool('read', { description: 'Without ids: a short outline, or a map if the canvas is big. With ids: what is in a section, the full HTML of a frame, or the text of a PDF or document. id "design" is the project design.css.', inputSchema: { canvas, ids }, annotations: look }, (a) => call('read', a))
server.registerTool(
  'write',
  {
    description: 'Add items, or replace a frame by reusing its id. Each item has one of: html, url, file, text.',
    inputSchema: {
      canvas,
      items: z.array(
        z.object({
          id: z.string().optional().describe('short name, like "hero"'),
          title: z.string().optional(),
          url: z.string().optional().describe('video, post, image or page. size [420,330] makes a page a small card'),
          file: z.string().optional().describe('path to a local image, PDF, DOCX, PPTX, video...'),
          size: z.union([z.string(), z.array(z.number())]).optional().describe('slide (1280x720), phone, square, desktop, page, card, [w] or [w,h]. Fixed sizes do not scroll'),
          near: z.string().optional().describe('id to place it beside'),
          html: z.string().optional().describe('body content only: <style>, markup, <script>'),
          big: z.boolean().optional().describe('text as a canvas heading, not a note'),
          text: z.string().optional().describe('sticky note'),
          x: z.number().optional(),
          y: z.number().optional(),
        }),
      ),
      arrows,
    },
  },
  (a) => call('write', { ...a, localFiles: process.env.SKITTER_CHAT !== '1' }),
)
server.registerTool(
  'diagram',
  {
    description: 'Draw a diagram as native shapes the user can move, edit and rewire. Laid out for you. Reuse names of items already on the canvas to link to or restyle them.',
    inputSchema: {
      canvas,
      text: z.string().describe(`one node, arrow or group per line. Style goes in "(…)". Shapes: ${SHAPES.join(' ')}. Colors: ${COLORS.join(' ')}. Fills: ${FILLS.join(' ')}. Lines: dashed dotted thick curve straight elbow`),
      title: z.string().optional(),
      near: z.string().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      clean: z.boolean().optional().describe('straight lines instead of hand-drawn'),
      line: z.enum(['curve', 'straight', 'elbow']).optional(),
    },
  },
  (a) => call('diagram', a),
)
server.registerTool(
  'edit',
  {
    description: 'Change things in place. find must match the frame source exactly once. An arrow is addressed as "a > b".',
    inputSchema: {
      canvas,
      changes: z
        .array(z.object({ id: z.string(), find: z.string().optional(), replace: z.string().optional(), delete: z.boolean().optional(), title: z.string().optional(), text: z.string().optional(), color: z.enum(COLORS).optional(), fill: z.enum(FILLS).optional(), shape: z.enum(SHAPES).optional(), x: z.number().optional(), y: z.number().optional(), w: z.number().optional(), h: z.number().optional() }))
        .optional(),
      arrows,
      arrange: z.object({ ids: z.array(z.string()), as: z.enum(ARRANGE) }).optional(),
      talk: z.array(z.string()).optional().describe('ids to present, in order. The rest is left out. [] goes back to the usual order'),
      remember: z.string().optional().describe('one lasting decision or preference for this project'),
      forget: z.string().optional().describe('words from a remembered line that no longer holds'),
      design: z.string().optional().describe('new design.css, or a preset name. It styles every frame on every canvas of the project, so no sizes or positions'),
    },
  },
  (a) => call('edit', a),
)
server.registerTool('see', { description: 'Screenshot of one item, several, or the whole canvas (no ids). Also shows pictures the user gave in the chat, by file name.', inputSchema: { canvas, ids }, annotations: look }, (a) => call('see', a))
server.registerTool('changes', { description: 'What the user changed since you last looked. Set wait to pause until they do something.', inputSchema: { canvas, wait: z.number().min(0).max(55).optional().describe('seconds') }, annotations: look }, (a) => call('changes', a))

await server.connect(new StdioServerTransport())

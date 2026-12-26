// What the three fake agents have in common: the words they act on, and the conversations they keep.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const TICK = Number(process.env.SKITTER_FAKE_MS ?? 30)
export const DIR = process.env.SKITTER_FAKE_DIR || path.join(os.tmpdir(), 'skitter-fake')
fs.mkdirSync(DIR, { recursive: true })
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const uuid = randomUUID
/** Tests read this to see how each program was started, and that none is left. */
export const note = (brain, more) => fs.appendFileSync(path.join(DIR, 'procs.jsonl'), JSON.stringify({ brain, pid: process.pid, argv: process.argv.slice(2), ...more }) + '\n')

const file = (brain, id) => path.join(DIR, `${brain}-${String(id).replace(/[^\w-]/g, '')}.json`)
export const load = (brain, id) => { try { return JSON.parse(fs.readFileSync(file(brain, id), 'utf8')) } catch { return null } }
export const keep = (brain, s) => fs.writeFileSync(file(brain, s.id), JSON.stringify(s))

/** What the person wrote, without what Skitter puts in front. */
export const words = (t) => String(t).split('</context>').at(-1).trim()

/**
 * One reply. t: { text, turns (earlier ones), say(chunk), tool(name, input, run), read() -> steering texts not yet read,
 * stopped() -> boolean, mcp: env for Skitter, pics: number }
 */
export async function play(t) {
  const q = words(t.text)
  let reply = ''
  const say = async (s) => {
    for (const w of s.match(/\S+\s*/g) ?? []) {
      if (t.stopped()) return
      reply += w
      t.say(w)
      await sleep(TICK)
    }
  }
  await sleep(TICK)
  if (/\bcrash\b/.test(q)) {
    await say('Working on')
    process.stderr.write('fake: crashed on purpose\n')
    await sleep(TICK)
    process.exit(3)
  }
  if (/\bfail\b/.test(q)) {
    if (/\bslow\b/.test(q)) await say('one two three four five six')
    throw new Error('fake: the model said no')
  }
  const draw = q.match(/\bdraw\s+([\p{L}\p{N}_-]+)/u)?.[1]
  if (draw) {
    const canvas = t.text.match(/^Canvas: (.+)$/m)?.[1] ?? 'fake/canvas'
    const input = { canvas, text: `${draw}: ${draw}` }
    await t.tool('diagram', input, async () => {
      const r = await fetch(`http://127.0.0.1:${t.mcp.SKITTER_PORT}/api/agent/diagram`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-skitter': '1', 'x-agent': t.mcp.SKITTER_AGENT ?? 'fake' }, body: JSON.stringify(input) })
      const j = await r.json()
      return j.text ?? j.error
    })
    await say(`Drew ${draw}.`)
  } else if (/\btools\b/.test(q)) {
    const read = []
    for (let i = 0; i < 3 && !t.stopped(); i++) {
      await sleep(TICK * 4)
      await t.tool('list', {}, async () => 'No projects yet.')
      await sleep(TICK * 2)
      read.push(...t.read())
    }
    await say(read.length ? `Changed course: ${read.map(words).join(' ')}` : 'Done with tools.')
  } else if (/\bslow\b/.test(q)) await say(Array.from({ length: Number(process.env.SKITTER_FAKE_WORDS ?? 60) }, (_, i) => `word${i + 1}`).join(' '))
  else if (/\brecall\b/.test(q)) await say(`You said: ${t.turns.map((x) => words(x.user)).join(' | ') || 'nothing'}`)
  else await say(`ok: ${q}${t.pics ? ` (${t.pics} pictures)` : ''}`)
  return reply
}

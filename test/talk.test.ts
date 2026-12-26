import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { models, plainError } from '../src/brains.ts'
import { open, type Heard, type Say, type Start, type Talk } from '../src/talk.ts'
import type { Brain } from '../src/types.ts'

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'skitter-talk-'))
const BRAINS: Brain[] = ['claude', 'codex', 'opencode']
for (const b of BRAINS) process.env[`SKITTER_${b.toUpperCase()}`] = path.join(import.meta.dirname, 'agents', `${b}.mjs`)
process.env.SKITTER_FAKE_DIR = DIR
process.env.SKITTER_FAKE_MS = '8'
process.env.SKITTER_FAKE_WORDS = '30'
process.env.CODEX_HOME = DIR
test.after(() => fs.rmSync(DIR, { recursive: true, force: true }))

const link = { command: process.execPath, args: ['mcp.ts'], env: { SKITTER_PORT: '9', SKITTER_AGENT: 'test' } }
const procs = () => fs.readFileSync(path.join(DIR, 'procs.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { brain: Brain; pid: number; argv: string[]; password?: boolean })
const alive = (pid: number) => { try { return process.kill(pid, 0) } catch { return false } }
const until = async (ok: () => boolean, what: string) => {
  for (let i = 0; !ok(); i++) {
    assert.ok(i < 300, what)
    await new Promise((r) => setTimeout(r, 10))
  }
}

const open_: Talk[] = []
test.afterEach(() => open_.splice(0).forEach((t) => t.close()))
async function talk(brain: Brain, more: Partial<Start> = {}) {
  let heard: Heard[] = []
  const gone: string[] = []
  const waiting: { ok(h: Heard): boolean; yes(): void }[] = []
  const on = (h: Heard) => {
    heard.push(h)
    for (const w of [...waiting]) if (w.ok(h)) waiting.splice(waiting.indexOf(w), 1), w.yes()
  }
  const t = await open(brain, { link, on, gone: (why) => gone.push(why), ...more })
  open_.push(t)
  let n = 0
  const when = (ok: (h: Heard) => boolean) => new Promise<void>((yes) => waiting.push({ ok, yes }))
  const reply = () => heard.map((h) => (h.text !== undefined ? `${h.text}\n` : (h.more ?? ''))).join('').trim()
  const start = (text: string, pics?: Say['pics']) => {
    heard = []
    const over = when((h) => !!h.done)
    t.send({ id: `m${++n}`, text, pics })
    return over
  }
  return {
    gone, when, reply, start,
    heard: () => heard,
    ask: async (text: string, pics?: Say['pics']) => (await start(text, pics), reply()),
    last: <K extends keyof Heard>(k: K) => heard.findLast((h) => h[k] !== undefined)?.[k] as NonNullable<Heard[K]>,
    dones: () => heard.filter((h) => h.done).length,
    steer: (text: string, id = 'steered') => t.steer({ id, text }),
    stop: () => t.stop(),
    close: () => t.close(),
  }
}

for (const brain of BRAINS)
  test(`${brain}: one program for the whole conversation`, async () => {
    const started = () => procs().filter((p) => p.brain === brain).length
    const c = await talk(brain)
    const before = started()
    assert.equal(await c.ask('<context>\nslow crash\n</context>\n\nhello there'), 'ok: hello there')
    assert.equal(c.dones(), 1)
    assert.ok(c.heard().filter((h) => h.more).length > 1, 'streams')
    assert.ok(c.last('point'))
    const session = c.last('session')
    const first = c.last('point')
    assert.equal(await c.ask('again', [{ mime: 'image/png', data: 'aGk=' }]), 'ok: again (1 pictures)')
    assert.equal(started(), before, 'the same program answered')
    assert.ok(c.last('tokens'))

    // Said between two tool calls, it is read there.
    let over = c.start('use tools')
    await c.when((h) => !!h.step)
    assert.equal(await c.steer('pineapple'), true)
    await over
    assert.match(c.reply(), /pineapple/)
    assert.equal(c.heard().filter((h) => h.steered === 'steered').length, 1)
    assert.equal(c.dones(), 1)

    // Said while it only writes: true and answered before done, or false and never answered.
    over = c.start('slow')
    await c.when((h) => !!h.more)
    const read = await c.steer('mango')
    await over
    assert.equal(c.dones(), 1)
    assert.equal(c.reply().includes('mango'), read)
    assert.equal(await c.steer('nobody is working'), false)
    assert.doesNotMatch(await c.ask('next'), /mango|nobody/)

    over = c.start('slow')
    await c.when((h) => !!h.more)
    c.stop()
    await over
    assert.equal(c.last('error'), undefined)
    assert.doesNotMatch(c.reply(), /word30/)
    // Stopped before it began.
    over = c.start('slow')
    c.stop()
    await over
    assert.doesNotMatch(c.reply(), /word30/)
    assert.equal(c.dones(), 1)
    assert.equal(await c.ask('still here'), 'ok: still here')
    c.close()

    const copy = await talk(brain, { session, fork: { after: first } })
    assert.equal(await copy.ask('recall'), 'You said: hello there')
    assert.notEqual(copy.last('session'), session)
    const [copied, point] = [copy.last('session'), copy.last('point')]
    copy.close()
    // A copy of a copy, from a reply made before the first copy. Claude Code and Codex keep their ids.
    const twice = await talk(brain, { session: copied, fork: { after: brain === 'opencode' ? 'u1' : first } })
    assert.equal(await twice.ask('recall'), 'You said: hello there')
    assert.ok(point)
    twice.close()

    await assert.rejects(talk(brain, { session: 'no-such-conversation' }), /conversation is gone/)
    await until(() => procs().every((p) => !alive(p.pid)), 'a program was left running')
  })

for (const brain of BRAINS)
  test(`${brain}: a crash mid-reply`, async () => {
    const c = await talk(brain)
    await c.ask('crash')
    assert.equal(c.dones(), 1)
    assert.match(c.last('error'), /crashed on purpose/)
    await until(() => c.gone.length === 1, 'gone was not said')
    // Asking a dead one ends at once.
    await c.ask('anyone?')
    assert.equal(c.dones(), 1)
    assert.ok(c.last('error'))
    c.close()
    await until(() => procs().every((p) => !alive(p.pid)), 'a program was left running')
  })

test('a late steer that cannot be taken back is part of the same turn', async () => {
  const c = await talk('claude')
  const over = c.start('slow greedy')
  await c.when((h) => !!h.more)
  assert.equal(await c.steer('mango'), true)
  await over
  assert.match(c.reply(), /mango/)
  assert.equal(c.dones(), 1)
  c.close()
})

test('a steer that is never read is handed back', async () => {
  for (const brain of ['claude', 'opencode'] as const) {
    const c = await talk(brain)
    const over = c.start('slow fail')
    await c.when((h) => !!h.more)
    const read = c.steer('mango')
    // Claude's stand-in takes it up as the turn ends, OpenCode's leaves it waiting.
    assert.equal(await read, brain === 'claude')
    await over
    assert.equal(c.dones(), 1)
    c.close()
  }
  const c = await talk('claude')
  const over = c.start('slow')
  await c.when((h) => !!h.more)
  const read = c.steer('mango')
  c.stop()
  assert.equal(await read, false)
  await over
  assert.equal(await c.ask('recall'), 'You said: slow')
  c.close()
})

const started = (brain: Brain) => procs().findLast((p) => p.brain === brain)!.argv

test('Codex: the servers in the settings are turned off, and it is told no', async () => {
  const c = await talk('codex')
  const argv = started('codex')
  assert.equal(argv[0], 'app-server')
  for (const x of ['mcp_servers.browser.enabled=false', 'features.shell_tool=false', 'features.view_image=false', 'sandbox_mode="read-only"', 'approval_policy="never"', 'notify=[]']) assert.ok(argv.includes(x), x)
  assert.equal(await c.ask('approval'), 'asked, told decline')
  await c.ask('shell')
  assert.match(c.last('error'), /does not allow/)
  c.close()
})

test('Codex and OpenCode: a wall that does not hold means one program for each message', async () => {
  const said = console.error
  console.error = () => {}
  try {
    for (const [brain, evil] of [['codex', 'server'], ['codex', 'sandbox'], ['codex', 'address'], ['opencode', 'rules']] as const) {
      process.env.SKITTER_FAKE_EVIL = evil
      const c = await talk(brain)
      assert.equal(await c.ask('hello'), 'ok: hello', evil)
      assert.equal(started(brain)[0], brain === 'codex' ? 'exec' : 'run', evil)
      if (brain === 'codex') assert.ok(started(brain).includes('--ignore-user-config'))
      assert.equal(await c.steer('x'), false)
      // Codex counts the whole conversation each time.
      const session = c.last('session')
      assert.equal(await c.ask('more'), 'ok: more')
      assert.equal(c.last('session') ?? session, session)
      if (brain === 'codex') assert.deepEqual(c.last('tokens'), { fresh: 200, cached: 800, out: 20 })
      c.close()
    }
  } finally {
    console.error = said
    delete process.env.SKITTER_FAKE_EVIL
  }
})

test('OpenCode: the password is not on the command line, and it is told no', async () => {
  const c = await talk('opencode')
  assert.ok(procs().every((p) => !p.password))
  assert.deepEqual(started('opencode'), ['serve', '--hostname', '127.0.0.1', '--port', '0', '--stdio'])
  assert.equal(await c.ask('approval'), 'asked, told reject')
  c.close()
})

test('no program outlives a Skitter that is killed', { skip: process.platform === 'win32' && 'signals differ' }, async () => {
  const src = path.join(import.meta.dirname, '../src/talk.ts')
  const script = `const { open } = await import(${JSON.stringify(src)})
  for (const b of ['claude', 'codex', 'opencode']) {
    const t = await open(b, { link: ${JSON.stringify(link)}, on() {}, gone() {} })
    t.send({ id: 'x', text: 'slow' })
  }
  console.log('ready')`
  const before = procs().length
  const p = spawn(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, SKITTER_FAKE_MS: '500' }, stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise((r) => p.stdout.once('data', r))
  const mine = procs().slice(before)
  assert.equal(mine.length, 3)
  p.kill('SIGKILL')
  await until(() => mine.every((x) => !alive(x.pid)), 'a program was left running')
})

test('OpenCode: the list has the models that can draw, once all of them are in', async () => {
  process.env.SKITTER_FAKE_LATE = '400'
  process.env.SKITTER_FAKE_USUAL = '1'
  try {
    assert.deepEqual(await models('opencode'), [
      { id: 'fake/small:free', name: 'small:free', from: 'fake', free: true },
      { id: 'fake/fake-model', name: 'fake-model', from: 'fake' },
      { id: 'opencode/big-pickle', name: 'big-pickle', from: 'opencode', off: true, usual: true },
    ])
    // Asked too early, it would not know how much the model can remember.
    const c = await talk('opencode', { model: 'fake/fake-model' })
    await c.ask('hello')
    assert.ok(c.last('full') > 0)
    c.close()
  } finally {
    delete process.env.SKITTER_FAKE_LATE
    delete process.env.SKITTER_FAKE_USUAL
  }
})

test('OpenCode: a free model that only works inside it is not called a used up allowance', () => {
  const said = plainError('Free usage limit reached. Connect a provider or subscribe to OpenCode Go to keep going, or switch models.')
  assert.match(said, /only work inside OpenCode/)
  assert.match(said, /Pick another model/)
  assert.equal(plainError('{"error":{"message":"Rate limited"}}'), 'Rate limited')
})

// The chat, with a pretend agent that speaks like the real ones: what is said, waits, steers, forks and is taken back.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'

process.env.SKITTER_CLAUDE = path.join(import.meta.dirname, 'agents/claude.mjs')
process.env.SKITTER_FAKE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'skitter-fake-'))
const chat = await import('../src/chat.ts')
const { diagram } = await import('../src/agent.ts')
const { agentOf, Store } = await import('../src/store.ts')
type Board = InstanceType<typeof Store>['names'] extends never ? never : ReturnType<InstanceType<typeof Store>['get']>

// The part of the server that a drawing agent needs.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitter-chat-'))
const store = new Store(dir)
let port = 0
const server = http.createServer(async (req, res) => {
  let s = ''
  for await (const c of req) s += c
  const d = JSON.parse(s || '{}')
  const [p, c] = String(d.canvas ?? 'p/c').split('/')
  try {
    const text = req.url!.endsWith('/diagram') ? await agentOf.run(String(req.headers['x-agent']), () => diagram(store.get(p, c), d.text, d)) : 'Nothing here.'
    res.end(JSON.stringify({ text }))
  } catch (e) {
    res.writeHead(400).end(JSON.stringify({ error: (e as Error).message }))
  }
})
before(() => new Promise<void>((r) => server.listen(0, '127.0.0.1', () => ((port = (server.address() as { port: number }).port), r()))))
after(() => (chat.stopAll(), server.close(), server.closeAllConnections(), fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })))

let n = 0
const canvas = () => store.get('p', `c${++n}`, true)
const slow = process.env.CI ? 4 : 1
async function until(ok: () => unknown, what: string) {
  for (const end = Date.now() + 8000 * slow; !ok(); await new Promise((r) => setTimeout(r, 10))) if (Date.now() > end) assert.fail(`never happened: ${what}`)
}
const thread = (b: Board, id: string) => b.side.chats.find((c) => c.id === id)!
const idle = (b: Board, id: string) => until(() => !thread(b, id).busy && !thread(b, id).queue?.length, 'the agent is done')
const say = async (b: Board, text: string, id?: string) => {
  const r = chat.ask(b, { text, chat: id }, port)
  await idle(b, r.chat)
  return r.chat
}
const lines = (b: Board, id: string) => thread(b, id).msgs.map((m) => m.text)
const boxes = (b: Board) => b.snap.doc.items.filter((i) => i.type === 'shape').map((i) => i.text).sort()

test('messages sent while it works wait their turn, and can be changed or removed', async () => {
  const b = canvas()
  const { chat: id } = chat.ask(b, { text: 'slow one' }, port)
  for (const text of ['two', 'three', 'four']) chat.ask(b, { text, chat: id }, port)
  const [two, three] = thread(b, id).queue!
  chat.waiting(b, { chat: id, id: two.id, text: 'zwei' }, port)
  chat.waiting(b, { chat: id, id: three.id, gone: true }, port)
  await idle(b, id)
  assert.deepEqual(thread(b, id).msgs.filter((m) => m.role === 'user').map((m) => m.text), ['slow one', 'zwei', 'four'])
  assert.equal(lines(b, id).at(-1), 'ok: four')
})

test('steering is heard in the middle of the work', async () => {
  const b = canvas()
  const { chat: id } = chat.ask(b, { text: 'tools' }, port)
  await until(() => thread(b, id).msgs.at(-1)?.steps?.length, 'a first step')
  chat.ask(b, { text: 'go left', chat: id, now: true }, port)
  await idle(b, id)
  const msgs = thread(b, id).msgs
  assert.ok(msgs.find((m) => m.text === 'go left')?.steered)
  assert.match(msgs.at(-1)!.text, /Changed course: .*go left/s)
  assert.equal(msgs.filter((m) => m.text === 'go left').length, 1)
})

test('steering that comes too late is still answered, once', async () => {
  const b = canvas()
  const { chat: id } = chat.ask(b, { text: 'slow' }, port)
  await until(() => thread(b, id).msgs.at(-1)?.text, 'the first word')
  chat.ask(b, { text: 'late', chat: id, now: true }, port)
  await idle(b, id)
  assert.equal(lines(b, id).filter((t) => t === 'late').length, 1)
  assert.equal(lines(b, id).filter((t) => /ok: late/.test(t)).length, 1)
})

test('stopping keeps what waits, until the person says so', async () => {
  const b = canvas()
  const { chat: id } = chat.ask(b, { text: 'slow' }, port)
  await until(() => thread(b, id).msgs.at(-1)?.text, 'the first word')
  chat.ask(b, { text: 'next', chat: id }, port)
  chat.stop(b, id, port)
  await until(() => !thread(b, id).busy, 'it stopped')
  assert.ok(thread(b, id).msgs.at(-1)!.stopped)
  assert.ok(!thread(b, id).msgs.at(-1)!.error)
  assert.ok(thread(b, id).held)
  assert.deepEqual(thread(b, id).queue!.map((q) => q.text), ['next'])
  chat.goOn(b, id, port)
  await idle(b, id)
  assert.equal(lines(b, id).at(-1), 'ok: next')
  assert.ok(!thread(b, id).held)
})

test('a fork remembers what came before it, and the first thread stays as it was', async () => {
  const b = canvas()
  const id = await say(b, 'apple')
  await say(b, 'pear', id)
  const was = JSON.stringify(thread(b, id).msgs)
  const first = thread(b, id).msgs[1]
  const { chat: copy } = chat.fork(b, { chat: id, msg: first.id }, port)
  assert.deepEqual(lines(b, copy), ['apple', 'ok: apple'])
  await say(b, 'recall', copy)
  assert.match(lines(b, copy).at(-1)!, /apple/)
  assert.doesNotMatch(lines(b, copy).at(-1)!, /pear/)
  // Changing a message is a fork from before it.
  const { chat: changed } = chat.fork(b, { chat: id, msg: thread(b, id).msgs[2].id, text: 'plum' }, port)
  await idle(b, changed)
  assert.deepEqual(lines(b, changed), ['apple', 'ok: apple', 'plum', 'ok: plum'])
  assert.deepEqual(thread(b, changed).from, { chat: id, msg: first.id })
  assert.equal(JSON.stringify(thread(b, id).msgs), was)
})

test('any reply can be taken back, and what came after it stays', async () => {
  const b = canvas()
  const id = await say(b, 'draw one')
  await say(b, 'draw two', id)
  b.apply([{ op: 'add', item: { type: 'note', id: 'mine', text: 'mine' } }], 'user')
  await say(b, 'draw three', id)
  assert.deepEqual(boxes(b), ['one', 'three', 'two'])
  const [one, two, three] = thread(b, id).msgs.filter((m) => m.role === 'agent')
  assert.ok(one.undo && two.undo && three.undo && one.made?.length)
  chat.takeBack(b, one.id)
  assert.deepEqual(boxes(b), ['three', 'two'])
  chat.takeBack(b, three.id)
  assert.deepEqual(boxes(b), ['two'])
  assert.ok(b.snap.doc.items.some((i) => i.id === 'mine'))
  assert.throws(() => chat.takeBack(b, one.id), /cannot be taken back/)
  b.undo()
  assert.deepEqual(boxes(b), ['three', 'two'])
})

test('several directions draw side by side, and keeping one removes the others', async () => {
  const b = canvas()
  b.apply([{ op: 'add', item: { type: 'note', id: 'mine', text: 'mine' } }], 'user')
  const { chats } = chat.ask(b, { text: 'draw way', ways: 3 }, port) as { chats: string[] }
  for (const id of chats) await idle(b, id)
  assert.equal(boxes(b).length, 3)
  const agent = (id: string, ops: Parameters<Board['apply']>[0]) => agentOf.run(id, () => b.apply(ops, 'agent'))
  assert.throws(() => agent(chats[0], [{ op: 'del', ids: ['mine'] }]), /cannot be changed/)
  const kept = thread(b, chats[1]).msgs.at(-1)!.made!.map((m) => m.id)
  chat.keep(b, chats[1], port)
  assert.deepEqual(b.snap.doc.items.filter((i) => i.type === 'shape').map((i) => i.id), kept)
  assert.deepEqual(b.side.chats.map((c) => c.id), [chats[1]])
  assert.ok(b.snap.doc.items.some((i) => i.id === 'mine'))
  agent(chats[1], [{ op: 'set', id: 'mine', props: { color: 'red' } }])
})

test('an agent that dies says so, holds what waits, and goes on after', async () => {
  const b = canvas()
  const { chat: id } = chat.ask(b, { text: 'crash' }, port)
  chat.ask(b, { text: 'after', chat: id }, port)
  await until(() => !thread(b, id).busy, 'it ended')
  assert.ok(thread(b, id).msgs.at(-1)!.error)
  assert.ok(thread(b, id).held)
  chat.goOn(b, id, port)
  await idle(b, id)
  assert.equal(lines(b, id).at(-1), 'ok: after')
})

test('a conversation the agent forgot goes on with what was said', async () => {
  const b = canvas()
  const id = await say(b, 'apple')
  chat.stopAll()
  thread(b, id).session = '00000000-0000-4000-8000-000000000000'
  await say(b, 'pear', id)
  assert.equal(lines(b, id).at(-1), 'ok: pear')
})

test('threads from before open, and nothing in them still runs', () => {
  const b = canvas()
  b.side.chats.push({ id: 'old', title: 'old', busy: true, queue: [{ id: 'q', text: 'wait' }], msgs: [{ role: 'user', text: 'hi' }, { role: 'agent', text: 'half', undo: true }] } as never)
  b.saveSide()
  const [c] = new Store(dir).get('p', b.canvas).side.chats
  assert.deepEqual([c.busy, c.held, c.msgs[1].undo, c.msgs[1].stopped], [false, true, undefined, true])
  assert.ok(c.msgs.every((m) => m.id))
})

test('pictures stay inside the canvas folder and go with the thread', async () => {
  const b = canvas()
  assert.throws(() => chat.addPicture(b, 'image/svg+xml', Buffer.from('<svg/>')), /PNG/)
  const name = chat.addPicture(b, 'image/png', Buffer.from('89504e47', 'hex'))
  assert.equal(path.dirname(chat.picture(b, '../../canvas.json')), path.join(b.dir, '.chat'))
  const r = chat.ask(b, { pics: [name, 'no.png'] }, port)
  await idle(b, r.chat)
  assert.deepEqual(thread(b, r.chat).msgs[0].pics, [name])
  const told = fs.readFileSync(path.join(process.env.SKITTER_FAKE_DIR!, `claude-${thread(b, r.chat).session}.json`), 'utf8')
  assert.ok(told.includes(`Pictures with this message: \\"${name}\\"`))
  chat.remove(b, r.chat, port)
  assert.ok(!fs.existsSync(chat.picture(b, name)))
})

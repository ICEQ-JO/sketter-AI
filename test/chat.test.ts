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
const versions = await import('../src/versions.ts')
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
    const text = req.url!.endsWith('/diagram') ? await agentOf.run(String(req.headers['x-agent']), () => diagram(chat.homeOf(String(req.headers['x-agent']), p, c) ?? store.get(p, c), d.text, d)) : 'Nothing here.'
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

test('a fork is a copy of the canvas as it was, with its own thread', async () => {
  const b = canvas()
  const id = await say(b, 'draw apple')
  await say(b, 'draw pear', id)
  const was = [JSON.stringify(thread(b, id).msgs), JSON.stringify(b.snap)]
  const first = thread(b, id).msgs[1]
  const made = chat.fork(b, { chat: id, msg: first.id }, port)
  const v = store.get('p', made.canvas)
  assert.equal(made.canvas, `${b.canvas}~2`)
  assert.deepEqual(boxes(v), ['apple'])
  assert.deepEqual(lines(v, made.chat), ['draw apple', 'Drew apple.'])
  await say(v, 'recall', made.chat)
  assert.match(lines(v, made.chat).at(-1)!, /apple/)
  assert.doesNotMatch(lines(v, made.chat).at(-1)!, /pear/)
  assert.deepEqual(b.state().versions.map((x) => [x.canvas, x.name]), [[b.canvas, 'Original'], [v.canvas, 'Recall']])
  // Changing a message starts from before it was said.
  const again = chat.fork(b, { chat: id, msg: thread(b, id).msgs[2].id, text: 'draw plum' }, port)
  const w = store.get('p', again.canvas)
  await idle(w, again.chat)
  assert.deepEqual(boxes(w), ['apple', 'plum'])
  assert.deepEqual([JSON.stringify(thread(b, id).msgs), JSON.stringify(b.snap)], was)
  // Versions are part of their canvas, not canvases of their own.
  assert.ok(!store.names().some((t) => t.canvases.some((c) => c.includes('~'))))
  // It opens again from its files alone, also where it was not remembered.
  const later = new Store(dir)
  assert.deepEqual(boxes(later.get('p', w.canvas) as Board), ['apple', 'plum'])
  assert.equal(later.get('p', b.canvas).state().versions.length, 3)
})

test('a message that only failed is said again in the same place', async () => {
  const b = canvas()
  const id = await say(b, 'fail')
  const r = chat.fork(b, { chat: id, msg: thread(b, id).msgs[0].id, text: 'draw fig' }, port)
  assert.deepEqual(r, { chat: id, canvas: b.canvas })
  await idle(b, id)
  assert.deepEqual(lines(b, id), ['draw fig', 'Drew fig.'])
  assert.deepEqual(b.state().versions, [])
})

test('a version can take the place of the canvas, and everything can go back', async () => {
  const b = canvas()
  const id = await say(b, 'draw apple')
  const other = await say(b, 'hello')
  const { chat: copy, canvas: name } = chat.fork(b, { chat: id, msg: thread(b, id).msgs[1].id, text: 'draw pear' }, port)
  const v = store.get('p', name)
  assert.throws(() => versions.use(v), /still working/)
  await idle(v, copy)
  agentOf.run('x', () => v.apply([{ op: 'design', css: ':root{--bg:red}' }], 'agent'))
  assert.notEqual(store.design('p'), ':root{--bg:red}')
  const look = store.design('p')
  versions.use(v)
  assert.deepEqual(boxes(b), ['apple', 'pear'])
  assert.equal(store.design('p'), ':root{--bg:red}')
  assert.deepEqual(b.side.chats.map((c) => c.id), [copy, other])
  assert.deepEqual(b.state().versions, [])
  assert.equal(b.state().before?.canvas, name)
  // The thread goes on where it now is, also when its agent uses the old name.
  await say(b, 'draw kiwi', copy)
  assert.deepEqual(boxes(b), ['apple', 'kiwi', 'pear'])
  versions.use(v)
  assert.deepEqual(boxes(b), ['apple'])
  assert.equal(store.design('p'), look)
  assert.deepEqual(b.side.chats.map((c) => c.id).sort(), [id, other].sort())
  assert.deepEqual(boxes(v), ['apple', 'kiwi', 'pear'])
  assert.equal(b.state().versions.length, 2)
  const { token } = versions.drop(b, name)
  assert.deepEqual(b.state().versions, [])
  versions.bring(b, token, name)
  assert.deepEqual(boxes(store.get('p', name)), ['apple', 'kiwi', 'pear'])
  // It goes where its canvas goes.
  store.rename('p', b.canvas, `${b.canvas}-new`)
  assert.deepEqual(boxes(store.get('p', `${b.canvas}-new~2`)), ['apple', 'kiwi', 'pear'])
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

test('several ways are one reply, and the one that is kept goes on', async () => {
  const b = canvas()
  b.apply([{ op: 'add', item: { type: 'note', id: 'mine', text: 'mine' } }], 'user')
  const id = await say(b, 'apple')
  chat.ask(b, { text: 'draw way', ways: 3, chat: id }, port)
  const msg = () => thread(b, id).msgs.findLast((m) => m.ways)!
  const way = msg().ways![1].chat
  assert.throws(() => chat.keep(b, { chat: id, way }, port), /still being drawn/)
  chat.ask(b, { text: 'draw mix', chat: id }, port)
  await until(() => boxes(b).includes('mix'), 'what waited is done after all of them')
  await idle(b, id)
  assert.equal(boxes(b).length, 4)
  assert.equal(b.state().chats.length, 1)
  // They stand in a row, below what was there.
  assert.equal(new Set(msg().ways!.map((w) => w.name)).size, 3, JSON.stringify(msg().ways))
  const at = msg().ways!.map((w) => b.snap.doc.items.find((i) => w.ids.includes(i.id))!)
  assert.ok(at[0].x < at[1].x && at[1].x < at[2].x && at.every((i) => i.y === at[0].y && i.y > 200))
  const agent = (who: string, ops: Parameters<Board['apply']>[0]) => agentOf.run(who, () => b.apply(ops, 'agent'))
  assert.throws(() => agent(way, [{ op: 'del', ids: ['mine'] }]), /cannot be changed/)
  chat.keep(b, { chat: id, way }, port)
  assert.equal(boxes(b).length, 2)
  assert.ok(b.snap.doc.items.some((i) => i.id === at[1].id))
  assert.equal(b.side.chats.length, 1)
  chat.back(b, { chat: id, msg: msg().id })
  assert.equal(boxes(b).length, 4)
  chat.keep(b, { chat: id, way: msg().ways![0].chat }, port)
  assert.equal(boxes(b).length, 2)
  assert.throws(() => chat.keep(b, { chat: id, way }, port), /nothing to choose/)
})

test('the thread remembers the way that was kept, and it can be taken back', async () => {
  const b = canvas()
  const { chat: id } = chat.ask(b, { text: 'draw way', ways: 2 }, port)
  await idle(b, id)
  const msg = thread(b, id).msgs[1]
  chat.keep(b, { chat: id, way: msg.ways![1].chat }, port)
  assert.ok(msg.undo && msg.text)
  await say(b, 'recall', id)
  assert.match(lines(b, id).at(-1)!, /draw way/)
  chat.takeBack(b, msg.id)
  assert.deepEqual(boxes(b), [])
})

test('ways that were not chosen yet can still be chosen after a restart, and go with their thread', async () => {
  const b = canvas()
  const { chat: id } = chat.ask(b, { text: 'draw way', ways: 2 }, port)
  await idle(b, id)
  const later = new Store(dir).get('p', b.canvas) as Board
  const w = thread(later, id).msgs[1].ways!
  chat.keep(later, { chat: id, way: w[0].chat }, port)
  assert.equal(boxes(later).length, 1)
  chat.remove(b, id, port)
  assert.deepEqual(b.side.chats, [])
})

test('stopping stops every way', async () => {
  const b = canvas()
  const { chat: id } = chat.ask(b, { text: 'slow', ways: 3 }, port)
  await until(() => b.side.chats.filter((c) => c.way).every((c) => c.msgs.at(-1)?.text), 'all of them are at work')
  chat.stop(b, id, port)
  await idle(b, id)
  assert.ok(thread(b, id).msgs[1].stopped)
  assert.equal(thread(b, id).msgs[1].ways, undefined)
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

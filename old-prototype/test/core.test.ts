import test from 'node:test'
import assert from 'node:assert/strict'
import { applyEdit, diff, layout, outline, parse, parseData, parseFlow, serialize, SkitError } from '../src/core.ts'

const SRC = `title "Demo"
theme dither
cols 2

section a "First \\"one\\""
  sub "line"
  stat s1 "1.9M" "tokens"
  code k1 ts "loop"
    while (true) {

      step("x > y")
    }
  chart c1 stairs "cost"
    a: 1, b: 2.5*

section b "Second" @10,-20

note n1 "hey\\nthere" @5,6
`

test('round trips without losing anything', () => {
  const d = parse(SRC)
  assert.deepEqual(parse(serialize(d)), d)
  assert.equal(d.sections[0].title, 'First "one"')
  assert.deepEqual(d.sections[0].blocks[1].body, ['while (true) {', '', '  step("x > y")', '}'])
  assert.deepEqual(d.sections[1].pos, { x: 10, y: -20 })
  assert.equal(d.notes[0].text, 'hey\nthere')
})

test('edits by id and leaves everything else alone', () => {
  const d = parse(SRC)
  const { doc } = applyEdit(d, 'set a.s1.text "2M"\nsection a\n  note "new"\ndel b')
  assert.deepEqual(diff(d, doc).map((c) => c.text), ['- section b', '~ a.s1: text = "2M"', '+ a.note1 (note)'])
  assert.equal(d.sections.length, 2, 'input is not mutated')
})

test('a bad edit is rejected with the line number', () => {
  const d = parse(SRC)
  for (const [text, want] of [
    ['set a.s1.text "ok"\ndel nope', /line 2: nothing called "nope"/],
    ['section a\n  pie p1 "x"', /line 2: unknown block "pie"/],
    ['stat s "1"', /must be indented/],
    ['title "oops', /unclosed quote/],
    ['section new', /give it a title/],
    ['set a.s1.nope "x"', /no field/],
  ] as const)
    assert.throws(() => applyEdit(d, text), (e: Error) => e instanceof SkitError && want.test(e.message), text)
})

test('moves and reorders', () => {
  const d = parse(SRC)
  const { doc } = applyEdit(d, 'move b before a\nmove b auto\nmove a.c1 before s1')
  assert.deepEqual(doc.sections.map((s) => s.id), ['b', 'a'])
  assert.deepEqual(doc.sections[1].blocks.map((b) => b.id), ['c1', 's1', 'k1'])
  assert.deepEqual(layout(doc).get('b'), { x: 0, y: 0 })
  assert.ok(outline(doc).includes('a "First \\"one\\"": c1 s1 k1'))
})

test('flow finds loops, labels and columns', () => {
  const g = parseFlow(['Goal > *Think* > Act > Observe > Think', 'Act >done> Stop'])
  assert.deepEqual(g.nodes.map((n) => [n.id, n.col]), [['Goal', 0], ['Think', 1], ['Act', 2], ['Observe', 3], ['Stop', 3]])
  assert.equal(g.edges.filter((e) => e.back).length, 1)
  assert.equal(g.edges.at(-1)!.label, 'done')
  assert.equal(g.nodes[1].hot, true)
})

test('chart data', () => {
  assert.deepEqual(parseData(['a: 1, b: 2.5*', '3']), [
    { label: 'a', value: 1, hot: false }, { label: 'b', value: 2.5, hot: true }, { label: '', value: 3, hot: false },
  ])
})

test('trailing comments are ignored, but not inside quotes', () => {
  const d = parse('section a "see http://x // y" // note "this"\n  stat s1 "5" // five\n  code k js\n    a() // keep')
  assert.equal(d.sections[0].title, 'see http://x // y')
  assert.equal(d.sections[0].blocks[0].text, '5')
  assert.deepEqual(d.sections[0].blocks[1].body, ['a() // keep'])
})

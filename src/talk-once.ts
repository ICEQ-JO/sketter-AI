// The way that always works: one program for each message. Used when an agent cannot stay open.
import { command, kind, type Heard } from './brains.ts'
import { child, turns, Unable, type Child } from './talk-proc.ts'
import type { Start, Talk } from './talk.ts'
import type { Brain, Tokens } from './types.ts'

/** Codex counts the whole conversation each time, so what was counted before is kept. */
const spent = new Map<string, Tokens>()
const less = (a: number, b: number) => Math.max(0, a - b)

export function oneShot(brain: Brain, s: Start): Talk {
  const name = kind(brain).name
  // Only Claude Code can stop a copy part way.
  if (s.fork && (s.fork.before || (s.fork.after && brain !== 'claude'))) throw new Unable(`This version of ${name} cannot copy a conversation from there.`)
  const turn = turns(s.on)
  let session = s.session
  let fork = s.fork && { at: s.fork.after }
  let now: { p?: Child; stopped?: boolean } | undefined
  let closed = false

  return {
    send(say) {
      turn.begin()
      const me: NonNullable<typeof now> = (now = {})
      const pics = say.pics?.length
      if (pics) turn.tell({ text: `This version of ${name} cannot take pictures, so they were left out.` })
      const prompt = pics ? `${say.text}\n\n(Pictures were attached, but you cannot receive them here. Do not guess what they show.)` : say.text
      const before = session
      let counted = !before || spent.has(before) ? (spent.get(before ?? '') ?? { fresh: 0, cached: 0, out: 0 }) : undefined
      let over = false
      let said = false
      const hear = (h: Heard) => {
        const { soFar, done, error, session: id, ...rest } = h
        if (id && id !== session) turn.tell({ session: (session = id) }), (fork = undefined)
        if (soFar) {
          if (counted) turn.tell({ tokens: { fresh: less(soFar.fresh, counted.fresh), cached: less(soFar.cached, counted.cached), out: less(soFar.out, counted.out) } })
          counted = soFar
          spent.set(session!, soFar)
        }
        if (rest.text || rest.more || rest.result || rest.step) said = true
        if (Object.keys(rest).length) turn.tell(rest)
        if (error) turn.done(me.stopped ? {} : { error })
        if (done || error) over = true
      }
      command(brain, s.link, session, s.model, { effort: s.effort, fork }).then((c) => {
        if (me.stopped || closed) return turn.done()
        const p = (me.p = child(c, {
          line: (m) => kind(brain).hear(m).forEach(hear),
          exit(why) {
            // Some end without a last word. Silence with nothing said means something went wrong.
            turn.done(me.stopped || closed || over || said ? {} : { error: why })
          },
        }))
        p.end(prompt)
      }).catch((e) => turn.done({ error: String(e.message) }))
    },
    steer: () => Promise.resolve(false),
    stop() {
      if (!turn.open || !now) return
      now.stopped = true
      now.p?.kill()
    },
    close() {
      closed = true
      now?.p?.kill()
      turn.done()
    },
  }
}

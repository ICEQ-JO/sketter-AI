// A conversation with an agent that stays open, so it can be steered, stopped and forked.
import type { Brain, Effort, Tokens } from './types.ts'
import { majorOf, programOf, type Link } from './brains.ts'
import { claude } from './talk-claude.ts'
import { codex } from './talk-codex.ts'
import { oneShot } from './talk-once.ts'
import { opencode } from './talk-opencode.ts'
import { Unable } from './talk-proc.ts'

/** What an agent says while it works, in one shape for all of them. */
export type Heard = {
  session?: string; status?: string; think?: boolean; text?: string; more?: string; result?: string; tool?: string; writing?: string
  step?: { name: string; input: Record<string, unknown> }
  tokens?: Tokens // of this step, to be added up
  full?: number // how much of its memory is used, 0 to 1
  point?: string // where the conversation is now, to fork from later
  steered?: string // the id of a steering message it has now read
  error?: string
  done?: boolean // the turn is over. Exactly once for every send
}
export type Say = { id: string; text: string; pics?: { mime: string; data: string }[] } // data: base64

export type Talk = {
  /** Start a turn. Only when none is running. */
  send(s: Say): void
  /** Say something in the middle of a turn. False when it is too late or it cannot: then it has to be sent as the next turn. */
  steer(s: Say): Promise<boolean>
  /** End the turn. done still follows. The conversation stays open. */
  stop(): void
  close(): void
}
export type Start = {
  link: Link; model?: string; effort?: Effort
  /** Go on with this conversation. */
  session?: string
  /** Go on with a copy of it instead. after: the point of the last message to keep. before: the point of the first one to leave out. Neither: all of it. */
  fork?: { after?: string; before?: string }
  on(h: Heard): void
  /** The program ended by itself. why is what it last said about it. */
  gone(why: string): void
}
export type Open = (brain: Brain, s: Start) => Promise<Talk>

export const open: Open = async (brain, s) => {
  const once = () => oneShot(brain, s)
  const p = programOf(brain)
  if (!p) throw new Error('That agent is not on this computer.')
  // Version 1 of OpenCode has no way to stay open.
  if (brain === 'opencode' && (await majorOf(brain, p)) < 2) return once()
  try {
    return await LIVE[brain](s)
  } catch (e) {
    // A conversation that is gone is the caller's to handle. Anything else: the old way still works.
    if (e instanceof Unable) throw e
    console.error(`${brain} did not stay open, so it starts once for each message: ${(e as Error).message}`)
    return once()
  }
}
const LIVE: Record<Brain, (s: Start) => Promise<Talk>> = { claude, codex, opencode }


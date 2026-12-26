// Where a thread stands in the list of threads.
import type { Chat } from '../../src/types.ts'
import { when } from './store.ts'

export const GROUPS = ['Working', 'Waiting for you', 'Today', 'Yesterday', 'Earlier']
export function group(c: Chat, unseen: (c: Chat) => boolean, open: string | null, now = Date.now()) {
  if (c.busy) return 'Working'
  if (c.held || (c.id !== open && unseen(c))) return 'Waiting for you'
  const day = new Date(now).setHours(0, 0, 0, 0)
  return when(c) >= day ? 'Today' : when(c) >= new Date(day - 1).setHours(0, 0, 0, 0) ? 'Yesterday' : 'Earlier'
}

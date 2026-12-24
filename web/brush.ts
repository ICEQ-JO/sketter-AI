import type { Look } from './panels.tsx'

/** Which style settings each kind of thing understands. */
export const KNOWS: Record<string, (keyof Look)[]> = {
  shape: ['color', 'fill', 'dash', 'weight', 'clean', 'font', 'size', 'shape'], ink: ['color', 'weight'], text: ['color', 'font', 'size'], note: ['color', 'font', 'size'], section: ['color'],
  arrow: ['color', 'dash', 'weight', 'clean', 'line', 'start', 'end'],
}

/** The style last used for each kind of thing. New ones start with it. */
export const brushes: Record<string, Look> = (() => {
  try {
    return JSON.parse(localStorage.getItem('skitter-brush') ?? '{}')
  } catch {
    return {}
  }
})()

export const brush = (k: string): Look => brushes[k] ?? {}
export const only = (look: Look, kind: string) => Object.fromEntries(KNOWS[kind].filter((k) => look[k] !== undefined).map((k) => [k, look[k]])) as Look

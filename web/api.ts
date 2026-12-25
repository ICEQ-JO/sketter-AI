import type { Op } from '../src/types.ts'

export type Where = { project: string; canvas: string }
export let onError = (_: string) => {}
export const setOnError = (f: (m: string) => void) => (onError = f)

export async function post<T = Record<string, unknown>>(action: string, data: object, quiet: boolean | ((m: string) => void) = false): Promise<T | null> {
  const r = await fetch(`/api/${action}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-skitter': '1' }, body: JSON.stringify(data) }).catch(() => null)
  const j = await r?.json().catch(() => null)
  if (r?.ok) return j as T
  const why = j?.error ?? 'Cannot reach Skitter. Check that it is still running.'
  if (typeof quiet === 'function') quiet(why)
  else if (!quiet) onError(why)
  return null
}

/** Sizes the browser found. They go together, because a new diagram measures all of its boxes at the same moment. */
const sizes = new Map<string, { where: Where; list: Map<string, { id: string; h: number; w?: number }> }>()
export function measure(where: Where, m: { id: string; h: number; w?: number }) {
  const key = `${where.project}/${where.canvas}`
  if (!sizes.has(key)) {
    sizes.set(key, { where, list: new Map() })
    setTimeout(() => {
      const list = [...sizes.get(key)!.list.values()]
      sizes.delete(key)
      post('measure', { project: where.project, canvas: where.canvas, list }, true)
    }, 40)
  }
  sizes.get(key)!.list.set(m.id, m)
}

export const ops = (w: Where, list: Op[], quiet?: (why: string) => void) => post<{ ids: string[]; links?: number; rev: number }>('ops', { ...w, ops: list }, quiet)

/** Canvases someone sent open as projects of their own. Returns the last one, and the files that are something else. */
export async function openSent(files: File[]): Promise<{ sent: Where | null; rest: File[] }> {
  let sent: Where | null = null
  const rest: File[] = []
  for (const f of files) {
    if (!/\.html?$/i.test(f.name) || !(await f.text()).includes('id="skitter-pack">{')) rest.push(f)
    else sent = (await openOne(f)) ?? sent
  }
  return { sent, rest }
}
async function openOne(f: File): Promise<Where | null> {
  const r = await fetch('/api/open', { method: 'POST', headers: { 'x-skitter': '1' }, body: f }).catch(() => null)
  const j = await r?.json().catch(() => null)
  if (!r?.ok) onError(j?.error ?? `Could not open ${f.name}.`)
  return r?.ok ? j : null
}

/** A picture for the agent. It is kept with the project, but not put on the canvas. */
export async function attach(w: Where, f: File): Promise<string | null> {
  const r = await fetch(`/api/attach?${new URLSearchParams({ ...w, name: f.name })}`, { method: 'POST', headers: { 'x-skitter': '1' }, body: f }).catch(() => null)
  const j = await r?.json().catch(() => null)
  if (!r?.ok) onError(j?.error ?? `Could not add ${f.name}.`)
  return j?.name ?? null
}

export async function upload(w: Where, f: File, at: { x: number; y: number }, size?: { w: number; h: number }) {
  const q = new URLSearchParams({ ...w, name: f.name, x: String(Math.round(at.x)), y: String(Math.round(at.y)), ...(size && { w: String(size.w), h: String(size.h) }) })
  const r = await fetch(`/api/upload?${q}`, { method: 'POST', headers: { 'x-skitter': '1' }, body: f }).catch(() => null)
  const j = await r?.json().catch(() => null)
  if (!r?.ok) onError(j?.error ?? `Could not add ${f.name}.`)
  return (j?.ids as string[]) ?? []
}

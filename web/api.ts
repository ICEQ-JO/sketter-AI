import type { Op } from '../src/types.ts'

export type Where = { project: string; canvas: string }
let onError = (_: string) => {}
export const setOnError = (f: (m: string) => void) => (onError = f)

export async function post<T = Record<string, unknown>>(action: string, data: object, quiet: boolean | ((m: string) => void) = false): Promise<T | null> {
  const r = await fetch(`/api/${action}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-skitter': '1' }, body: JSON.stringify(data) }).catch(() => null)
  const j = await r?.json().catch(() => null)
  if (r?.ok) return j as T
  const why = j?.error ?? 'Skitter is not running. Start it with npm start.'
  if (typeof quiet === 'function') quiet(why)
  else if (!quiet) onError(why)
  return null
}

export const ops = (w: Where, list: Op[]) => post<{ ids: string[]; links?: number }>('ops', { ...w, ops: list })

export async function upload(w: Where, f: File, at: { x: number; y: number }, size?: { w: number; h: number }) {
  const q = new URLSearchParams({ ...w, name: f.name, x: String(Math.round(at.x)), y: String(Math.round(at.y)), ...(size && { w: String(size.w), h: String(size.h) }) })
  const r = await fetch(`/api/upload?${q}`, { method: 'POST', headers: { 'x-skitter': '1' }, body: f }).catch(() => null)
  const j = await r?.json().catch(() => null)
  if (!r?.ok) onError(j?.error ?? `Could not add ${f.name}.`)
  return (j?.ids as string[]) ?? []
}

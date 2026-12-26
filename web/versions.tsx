// The versions of this canvas: go between them, use one, put one away.
import { useState } from 'react'
import { X } from 'lucide-react'
import type { State } from '../src/types.ts'
import { post, type Where } from './api.ts'
import type { Camera } from './camera.ts'
import { baseOf } from '../src/names.ts'
import type { Say } from './util.ts'

/** Go to another version and look at the same place, so what is different is easy to see. */
export function goVersion(where: Where, canvas: string, cam?: Camera, chat?: string) {
  if (cam) localStorage.setItem(`skitter-view:${where.project}/${canvas}`, JSON.stringify({ x: cam.x, y: cam.y, k: cam.k }))
  if (chat) localStorage.setItem(`skitter-thread:${where.project}/${canvas}`, chat)
  if (canvas === where.canvas && chat) dispatchEvent(new CustomEvent('skitter-thread', { detail: chat }))
  location.hash = `${where.project}/${canvas}`
}

/** Put a version in the place of the canvas, or put back what was there. */
export async function useVersion(where: Where, version: string, say: Say, cam?: Camera, back = false) {
  const r = await post<{ canvas: string; chat?: string }>('version-use', { project: where.project, canvas: version })
  if (!r) return
  goVersion(where, r.canvas, cam, r.chat)
  // After the page changed, or its message would go with it.
  setTimeout(() => say(back ? 'The original is back.' : 'This is the canvas now. The original is kept.', { name: 'Undo', run: () => void useVersion({ ...where, canvas: r.canvas }, version, say, cam, !back) }), 60)
}

export function Versions({ where, state, cam, say }: { where: Where; state: State; cam: Camera; say: Say }) {
  const [naming, setNaming] = useState(false)
  const base = baseOf(where.canvas)
  // What this page shows is newer than what the others were told.
  const versions = state.versions.map((v) => (v.canvas === where.canvas ? { ...v, busy: state.chats.some((c) => c.busy) } : v))
  const mine = versions.find((v) => v.canvas === where.canvas)
  const drop = async () => {
    const r = await post<{ token: string }>('version-drop', { project: where.project, canvas: base, version: where.canvas })
    if (!r) return
    goVersion(where, base, cam)
    setTimeout(() => say(`Deleted ${mine!.name}`, { name: 'Undo', run: async () => { if (await post('version-bring', { project: where.project, canvas: base, version: where.canvas, token: r.token })) goVersion(where, where.canvas, cam) } }), 60)
  }
  const rename = (name: string) => {
    setNaming(false)
    if (name.trim() && name.trim() !== mine!.name) void post('version-rename', { ...where, name })
  }
  return (
    <nav className="ui versions" aria-label="Versions of this canvas">
      {versions.map((v) => {
        const on = v.canvas === where.canvas
        return on && naming ? (
          <input key={v.canvas} autoFocus defaultValue={v.name} aria-label="Version name" maxLength={40} onFocus={(e) => e.target.select()} onBlur={(e) => rename(e.target.value)} onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') (e.currentTarget.value = v.name), e.currentTarget.blur()
          }} />
        ) : (
          <button type="button" key={v.canvas} className="version" aria-current={on || undefined} title={on && v.canvas !== base ? 'Click to rename' : v.name} ref={(el) => { if (el && on) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }}
            onClick={() => (on ? v.canvas !== base && setNaming(true) : goVersion(where, v.canvas, cam))}><span dir="auto">{v.name}</span>{v.busy && <i aria-label="The agent is working" />}</button>
        )
      })}
      {mine && where.canvas !== base && <>
        <button type="button" className="solid" disabled={mine.busy} title={mine.busy ? 'Wait until the agent is done' : 'Put this in the place of the original'} onClick={() => void useVersion(where, where.canvas, say, cam)}>Use this one</button>
        <button type="button" className="icon" disabled={mine.busy} title="Delete this version" aria-label="Delete this version" onClick={drop}><X /></button>
      </>}
    </nav>
  )
}

import { useCallback, useEffect, useState } from 'react'
import type { Tree } from '../src/types.ts'
import { post, setOnError, type Where } from './api.ts'
import { setBrains, type BrainInfo } from './brain.tsx'
import { Board } from './board.tsx'
import { Home } from './home.tsx'
import { Unsaved } from './unsaved.tsx'
import { moved, SHOT, type Say } from './util.ts'

export type Info = { tree: Tree; chat: boolean; brains: BrainInfo[]; presets: Record<string, string>; mcp: string[]; mcpEnv: Record<string, string>; dir: string }

const readHash = (): Where | null => {
  let hash = ''
  try {
    hash = decodeURIComponent(location.hash.slice(1))
  } catch {} // A broken address, such as #50%/x, leads home.
  const [project, canvas, item] = hash.split('/')
  if (project && canvas && item) {
    sessionStorage.setItem('skitter-goto', item)
    history.replaceState(null, '', `#${project}/${canvas}`)
  }
  return project && canvas ? { project, canvas } : null
}

export function App() {
  const [where, setWhere] = useState(readHash)
  const [info, setInfo] = useState<Info | null>(null)
  const [down, setDown] = useState(false)
  const [toast, setToast] = useState<{ text: string; action?: { name: string; run: () => void } } | null>(null)
  const say: Say = useCallback((text, action) => setToast({ text, action }), [])
  const refresh = useCallback(async () => {
    const i: Info | null = await fetch('/api/tree').then((r) => r.json(), () => null)
    if (i) setBrains(i.brains), setInfo(i)
    setDown(!i)
  }, [])
  useEffect(() => {
    setOnError(say)
    // A message is about the canvas it was said on.
    const on = () => (moved(), setToast(null), setWhere(readHash()))
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [say])
  useEffect(() => void refresh(), [where, refresh])
  useEffect(() => {
    if (!where) document.title = 'Skitter'
  }, [where])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), toast.action ? 9000 : 6000)
    return () => clearTimeout(t)
  }, [toast])

  if (!info) return down ? <main className="nothing"><h1>Skitter is not running</h1><p>Open the Skitter app again, or run <code>npm start</code>. Then try again.</p><button className="solid" onClick={refresh}>Try again</button></main> : null
  const open = async (w: Where) => {
    if (await post('create', w)) location.hash = `${w.project}/${w.canvas}`
  }
  return (
    <div className={`app ${SHOT ? 'shot' : ''}`}>
      <i className="grab" aria-hidden />
      {where ? <Board key={`${where.project}/${where.canvas}`} where={where} info={info} open={open} refresh={refresh} say={say} /> : <Home info={info} refresh={refresh} open={open} say={say} />}
      {!SHOT && <Unsaved say={say} />}
      {toast && !SHOT && <div className="toast" role="alert">{toast.text}{toast.action && <button onClick={() => (toast.action!.run(), setToast(null))}>{toast.action.name}</button>}</div>}
    </div>
  )
}

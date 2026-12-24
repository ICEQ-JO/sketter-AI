import { useCallback, useEffect, useState } from 'react'
import type { Tree } from '../src/types.ts'
import { post, setOnError, type Where } from './api.ts'
import { setBrains, type BrainInfo } from './brain.tsx'
import { Board } from './board.tsx'
import { Home } from './home.tsx'
import { parseHash } from './hash.ts'
import { Book } from './book.tsx'
import { PACK } from './sent.ts'
import { Unsaved } from './unsaved.tsx'
import { moved, SHOT, type Say } from './util.ts'

export type Info = { tree: Tree; chat: boolean; brains: BrainInfo[]; presets: Record<string, string>; mcp: string[]; mcpEnv: Record<string, string>; dir: string }

const readHash = (): Where | null => {
  // A single canvas in a file has no page before it.
  if (PACK?.sheets.length === 1) return { project: PACK.project, canvas: PACK.sheets[0].name }
  const route = parseHash(location.hash)
  if (!route) return null
  const { project, canvas, item } = route
  if (item) {
    sessionStorage.setItem('skitter-goto', item)
    history.replaceState(null, '', `#${project}/${canvas}`)
  }
  return { project, canvas }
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
      {where ? <Board key={`${where.project}/${where.canvas}`} where={where} info={info} open={open} refresh={refresh} say={say} /> : PACK ? <main className="home sent-home"><Book t={info.tree[0]} /></main> : <Home info={info} refresh={refresh} open={open} say={say} />}
      {!SHOT && !PACK && <Unsaved say={say} />}
      {toast && !SHOT && <div className="toast" role="alert">{toast.text}{toast.action && <button onClick={() => (toast.action!.run(), setToast(null))}>{toast.action.name}</button>}</div>}
    </div>
  )
}

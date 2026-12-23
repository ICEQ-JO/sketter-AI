import { useEffect, useRef, useState } from 'react'
import { Check, Copy, X } from 'lucide-react'
import type { Brain } from '../src/types.ts'
import { post } from './api.ts'
import type { BrainInfo } from './brain.tsx'

/** What to paste into any agent so it connects itself to this copy. */
const ask = (mcp: string[], env: Record<string, string>) => `Connect yourself to Skitter, a canvas on this computer that we can both draw on. Add it to your own MCP settings for all my projects, as a local (stdio) server named "skitter". Command: ${mcp[0]}. Arguments: ${JSON.stringify(mcp.slice(1))}.${Object.keys(env).length ? ` Environment: ${JSON.stringify(env)}.` : ''} Keep the servers I already have. Tell me if I need to restart you. Then draw a small hello diagram on the canvas hello/first and give me its link.`

function Line({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return <div className="line"><code>{text}</code><button className="icon" aria-label="Copy" title="Copy" onClick={() => (navigator.clipboard?.writeText(text), setDone(true), setTimeout(() => setDone(false), 1400))}>{done ? <Check /> : <Copy />}</button></div>
}

type Joined = Record<Brain, 'yes' | 'no' | 'other'>
/** One click adds Skitter to an agent's own settings, using that agent's own command. */
function OneClick({ brains }: { brains: BrainInfo[] }) {
  const [state, setState] = useState<Joined | null>(null)
  const [busy, setBusy] = useState<Brain | null>(null)
  const [fresh, setFresh] = useState<Brain | null>(null)
  const [wrong, setWrong] = useState('')
  useEffect(() => void fetch('/api/joined').then((r) => r.json()).then((r) => setState(r.joined), () => {}), [])
  const go = async (b: BrainInfo) => {
    setBusy(b.id)
    setWrong('')
    const r = await post<{ joined: Joined }>('join', { brain: b.id }, (e) => setWrong(e))
    if (r) setState(r.joined), setFresh(b.id)
    setBusy(null)
  }
  return (
    <>
      <ul className="agents">
        {brains.map((b) => {
          const s = state?.[b.id]
          return (
            <li key={b.id}>
              <div><b>{b.name}</b><span>{!b.here ? 'Not on this computer' : s === 'yes' ? (fresh === b.id ? 'Connected. Start a new session in it to use Skitter' : 'Connected, in every project') : s === 'other' ? 'Connected to another copy of Skitter' : 'Not connected yet'}</span></div>
              {!b.here ? <a href={b.install} target="_blank" rel="noreferrer">Get it</a> : s === 'yes' ? <Check aria-label="Connected" /> : <button className="solid" disabled={!s || !!busy} onClick={() => go(b)}>{busy === b.id ? 'Connecting' : s === 'other' ? 'Use this one' : 'Connect'}</button>}
            </li>
          )
        })}
      </ul>
      {wrong && <p role="alert">{wrong}</p>}
    </>
  )
}

/** How to let another agent draw here. */
export function Connect({ mcp, env, dir, brains, onClose }: { mcp: string[]; env: Record<string, string>; dir: string; brains: BrainInfo[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => void ref.current!.showModal(), [])
  return (
    <dialog className="connect" ref={ref} aria-label="Connect an agent" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <header><h2>Connect an agent</h2><button className="icon" aria-label="Close" onClick={onClose}><X /></button></header>
      <p>Connect the agents you use in a terminal or another app, and they can draw here too. The chat inside Skitter needs none of this.</p>
      <OneClick brains={brains} />
      <h3>Any other agent</h3>
      <p>Paste this to it, and it connects itself.</p>
      <Line text={ask(mcp, env)} />
      <h3>Cursor, Claude Desktop and others, by hand</h3>
      <p>Add this to the app's MCP settings.</p>
      <Line text={JSON.stringify({ mcpServers: { skitter: { command: mcp[0], args: mcp.slice(1), ...(Object.keys(env).length && { env }) } } })} />
      <h3>Then ask it</h3>
      <Line text="Use Skitter to draw how this codebase fits together, on a canvas called docs/architecture." />
      <p>Everything stays on this computer, as plain files in <code>{dir}</code>.</p>
    </dialog>
  )
}

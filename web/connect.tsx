import { useEffect, useRef, useState } from 'react'
import { Check, Copy, X } from 'lucide-react'

function Line({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return <div className="line"><code>{text}</code><button className="icon" aria-label="Copy" title="Copy" onClick={() => (navigator.clipboard?.writeText(text), setDone(true), setTimeout(() => setDone(false), 1400))}>{done ? <Check /> : <Copy />}</button></div>
}

/** How to let another agent draw here. */
export function Connect({ mcp, dir, chat, onClose }: { mcp: string[]; dir: string; chat: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => void ref.current!.showModal(), [])
  const cmd = mcp.map((s) => (/\s/.test(s) ? `"${s}"` : s)).join(' ')
  return (
    <dialog className="connect" ref={ref} aria-label="Connect an agent" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <header><h2>Connect an agent</h2><button className="icon" aria-label="Close" onClick={onClose}><X /></button></header>
      <p>{chat ? 'The chat in Skitter already works: it uses Claude Code on this computer.' : 'The chat in Skitter needs Claude Code on this computer. Install it and run claude once to sign in.'} To draw here from a terminal or another app, connect it once.</p>
      <h3>Claude Code</h3>
      <Line text={`claude mcp add --scope user skitter -- ${cmd}`} />
      <h3>Cursor, Codex, Claude Desktop and others</h3>
      <p>Add this to the app's MCP settings.</p>
      <Line text={JSON.stringify({ mcpServers: { skitter: { command: mcp[0], args: mcp.slice(1) } } })} />
      <h3>Then ask it</h3>
      <Line text="Use Skitter to draw how this codebase fits together, on a canvas called docs/architecture." />
      <p>Everything stays on this computer, as plain files in <code>{dir}</code>.</p>
    </dialog>
  )
}

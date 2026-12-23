import { useEffect, useRef, useState } from 'react'
import { Check, Copy, X } from 'lucide-react'

/** What to paste into any agent so it connects itself to this copy. */
const ask = (mcp: string[], env: Record<string, string>) => `Connect yourself to Skitter, a canvas on this computer that we can both draw on. Add it to your own MCP settings for all my projects, as a local (stdio) server named "skitter". Command: ${mcp[0]}. Arguments: ${JSON.stringify(mcp.slice(1))}.${Object.keys(env).length ? ` Environment: ${JSON.stringify(env)}.` : ''} Keep the servers I already have. Tell me if I need to restart you. Then draw a small hello diagram on the canvas hello/first and give me its link.`

function Line({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return <div className="line"><code>{text}</code><button className="icon" aria-label="Copy" title="Copy" onClick={() => (navigator.clipboard?.writeText(text), setDone(true), setTimeout(() => setDone(false), 1400))}>{done ? <Check /> : <Copy />}</button></div>
}

/** How to let another agent draw here. */
export function Connect({ mcp, env, dir, chat, onClose }: { mcp: string[]; env: Record<string, string>; dir: string; chat: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => void ref.current!.showModal(), [])
  const cmd = mcp.map((s) => (/\s/.test(s) ? `"${s}"` : s)).join(' ')
  return (
    <dialog className="connect" ref={ref} aria-label="Connect an agent" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <header><h2>Connect an agent</h2><button className="icon" aria-label="Close" onClick={onClose}><X /></button></header>
      <p>{chat ? 'The chat in Skitter already works: it uses Claude Code on this computer.' : 'The chat in Skitter needs Claude Code on this computer. Install it and run claude once to sign in.'} To draw here from a terminal or another app, connect it once.</p>
      <h3>Any agent</h3>
      <p>Paste this to it, and it connects itself.</p>
      <Line text={ask(mcp, env)} />
      <h3>Claude Code, by hand</h3>
      <Line text={`claude mcp add --scope user skitter ${Object.entries(env).map(([k, v]) => `-e ${k}=${v} `).join('')}-- ${cmd}`} />
      <h3>Cursor, Claude Desktop and others, by hand</h3>
      <p>Add this to the app's MCP settings.</p>
      <Line text={JSON.stringify({ mcpServers: { skitter: { command: mcp[0], args: mcp.slice(1), ...(Object.keys(env).length && { env }) } } })} />
      <h3>Then ask it</h3>
      <Line text="Use Skitter to draw how this codebase fits together, on a canvas called docs/architecture." />
      <p>Everything stays on this computer, as plain files in <code>{dir}</code>.</p>
    </dialog>
  )
}

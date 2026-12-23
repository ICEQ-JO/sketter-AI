import type { ReactNode } from 'react'

type Go = (name: string) => (() => void) | undefined

/** Bold, code and links inside a line. Bold names of things on the canvas become links to them. */
function line(s: string, go?: Go): ReactNode[] {
  return s.split(/(\[\[[^[\]\n]+\]\]|\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s)<>|]+)/).map((p, i) => {
    if (i % 2 === 0) return p
    if (p.startsWith('[[')) {
      const [to, label] = p.slice(2, -2).split('|')
      return <span key={i} className="wl" role="link" data-wl={to.trim()}>{label ?? to}</span>
    }
    if (p[0] === '*') {
      const name = p.slice(2, -2)
      const jump = go?.(name)
      return jump ? <button key={i} type="button" className="jump" onClick={jump}>{name}</button> : <b key={i}>{name}</b>
    }
    if (p[0] === '`') return <code key={i}>{p.slice(1, -1)}</code>
    const m = p.match(/^\[(.+)\]\((.+)\)$/)
    return <a key={i} href={m?.[2] ?? p} target="_blank" rel="noreferrer">{m?.[1] ?? p.replace(/^https?:\/\/(www\.)?/, '')}</a>
  })
}
const cells = (r: string) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())

/** The Markdown agents write in chat: headings, lists, tables, code. Never HTML, so nothing can run. */
export function Markdown({ children, go }: { children: string; go?: Go }) {
  const rows = children.replace(/\r/g, '').split('\n')
  const out: ReactNode[] = []
  for (let i = 0; i < rows.length; ) {
    const r = rows[i]
    const take = (ok: (s: string) => boolean) => {
      const got: string[] = []
      while (i < rows.length && ok(rows[i])) got.push(rows[i++])
      return got
    }
    if (!r.trim()) i++
    else if (/^\s*```/.test(r)) {
      i++
      const code = take((s) => !/^\s*```/.test(s))
      i++
      out.push(<pre key={i}>{code.join('\n')}</pre>)
    } else if (/^\s*\|.*\|\s*$/.test(r)) {
      const table = take((s) => /^\s*\|/.test(s)).filter((s) => !/^[\s|:-]+$/.test(s)).map(cells)
      out.push(<div key={i} className="table"><table><thead><tr>{table[0].map((c, k) => <th key={k}>{line(c, go)}</th>)}</tr></thead><tbody>{table.slice(1).map((t, k) => <tr key={k}>{t.map((c, n) => <td key={n}>{line(c, go)}</td>)}</tr>)}</tbody></table></div>)
    } else if (/^#{1,6}\s/.test(r)) out.push(<h3 key={i++}>{line(r.replace(/^#+\s*/, ''), go)}</h3>)
    else if (/^\s*[-*]\s/.test(r)) out.push(<ul key={i}>{take((s) => /^\s*[-*]\s/.test(s)).map((s, k) => <li key={k}>{line(s.replace(/^\s*[-*]\s+/, ''), go)}</li>)}</ul>)
    else if (/^\s*\d+[.)]\s/.test(r)) out.push(<ol key={i}>{take((s) => /^\s*\d+[.)]\s/.test(s)).map((s, k) => <li key={k}>{line(s.replace(/^\s*\d+[.)]\s+/, ''), go)}</li>)}</ol>)
    else if (/^\s*(---+|\*\*\*+)\s*$/.test(r)) i++
    else {
      const text = [rows[i++], ...take((s) => !!s.trim() && !/^\s*(```|\||#{1,6}\s|[-*]\s|\d+[.)]\s)/.test(s))]
      out.push(<p key={i}>{line(text.join('\n'), go)}</p>)
    }
  }
  return <div className="md">{out}</div>
}

/** The first thing said, as plain words. */
export const gist = (s: string) => s.split('\n').find((l) => l.trim() && !/^\s*(\||#|```|[-*]\s)/.test(l))?.replace(/\*\*|`/g, '').replace(/\[(.+?)\]\(.+?\)/g, '$1').trim() ?? ''

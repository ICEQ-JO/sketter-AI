import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { H, parseData, parseFlow, W, type Block, type Pos, type Section } from '../src/core.ts'
import { Sprite } from './pixels.tsx'

/** Text where *stars* mean emphasis. */
export const Rich = ({ children }: { children: string }) =>
  children.split(/\*([^*\n]+)\*/).map((s, i) => (i % 2 ? <em key={i}>{s}</em> : <Fragment key={i}>{s}</Fragment>))

const Caption = ({ text }: { text: string }) => (text ? <p className="caption"><Rich>{text}</Rich></p> : null)

function Flow({ b }: { b: Block }) {
  const g = parseFlow(b.body)
  if (!g.nodes.length) return <Caption text={b.text || 'Empty flow'} />
  const CH = 17
  const NH = 88
  const nw = Math.max(120, ...g.nodes.map((n) => n.id.length * CH + 36))
  const label = Math.max(0, ...g.edges.map((e) => (e.label?.length ?? 0) * 11))
  const cw = nw + Math.max(60, label * 2 + 30)
  const rh = NH + 40
  const back = g.edges.some((e) => e.back)
  const vw = g.cols * cw - (cw - nw) + 8
  const vh = g.rows * rh - 40 + (back ? 54 : 0) + 8
  const inCol = g.nodes.reduce<number[]>((a, n) => ((a[n.col] = (a[n.col] ?? 0) + 1), a), [])
  const pos = new Map(
    g.nodes.map((n) => [n.id, { x: 4 + n.col * cw, y: 4 + (n.row + (g.rows - inCol[n.col]) / 2) * rh, col: n.col }]),
  )
  return (
    <>
      <div className="fill" style={{ minHeight: Math.min(250, 90 + g.rows * 50) }}>
        <svg viewBox={`0 0 ${vw} ${vh}`} role="img" aria-label={b.body.join('; ')}>
          {g.edges.map((e, i) => {
            const [p, q] = [pos.get(e.from)!, pos.get(e.to)!]
            const [x1, y1, x2, y2] = [p.x + nw, p.y + NH / 2, q.x, q.y + NH / 2]
            const mid = x2 - (cw - nw) / 2
            const low = vh - 6
            const d = e.back
              ? `M${p.x + nw / 2 + 12} ${p.y + NH}V${low}H${q.x + nw / 2 - 12}V${q.y + NH + 3}`
              : `M${x1} ${y1}H${mid}V${y2}H${x2 - 3}`
            const tip = e.back ? [q.x + nw / 2 - 12, q.y + NH + 2] : [x2 - 2, y2]
            return (
              <g key={i} className="edge">
                <path d={d} />
                <path className="tip" d={e.back ? `M${tip[0]} ${tip[1]}l-7 10h14z` : `M${tip[0]} ${tip[1]}l-10 -7v14z`} />
                <rect className="packet" x={-4} y={-4} width={8} height={8}>
                  <animateMotion dur="3.2s" begin={`${(p.col % 5) * 0.5 - 3.2}s`} repeatCount="indefinite" path={d} />
                </rect>
                {e.label && <text className={!e.back && y1 !== y2 ? 'edge-label beside' : 'edge-label'} x={e.back ? (tip[0] + p.x + nw / 2) / 2 : y1 !== y2 ? mid + 7 : mid} y={e.back ? low - 8 : y2 - 12}>{e.label}</text>}
              </g>
            )
          })}
          {g.nodes.map((n) => {
            const p = pos.get(n.id)!
            return (
              <g key={n.id} className={n.hot ? 'node hot' : 'node'}>
                <rect x={p.x} y={p.y} width={nw} height={NH} />
                <text x={p.x + nw / 2} y={p.y + NH / 2 + 9}>{n.id}</text>
              </g>
            )
          })}
        </svg>
      </div>
      <Caption text={b.text} />
    </>
  )
}

function Chart({ b }: { b: Block }) {
  const data = parseData(b.body)
  if (!data.length) return <Caption text={b.text || 'Empty chart'} />
  const [vw, vh, top, foot] = [800, 330, 40, 34]
  const max = Math.max(0, ...data.map((d) => d.value))
  const min = Math.min(0, ...data.map((d) => d.value))
  const y = (v: number) => top + (1 - (v - min) / (max - min || 1)) * (vh - top - foot)
  const step = vw / data.length
  const gap = b.variant === 'stairs' ? 3 : Math.min(28, step * 0.3)
  const bw = Math.min(150, step - gap)
  const cx = (i: number) => step * (i + 0.5)
  const every = Math.ceil((Math.max(...data.map((d) => d.label.length)) * 11 + 12) / step)
  const line = b.variant === 'line'
  return (
    <>
      <Caption text={b.text} />
      <div className="fill" style={{ minHeight: 170 }}>
        <svg viewBox={`0 0 ${vw} ${vh}`} className="chart" role="img" aria-label={`${b.text}: ${b.body.join(', ')}`}>
          <path className="axis" d={`M0 ${y(0)}H${vw}`} />
          {line && <polyline points={data.map((d, i) => `${cx(i)},${y(d.value)}`).join(' ')} />}
          {data.map((d, i) => {
            const [a, z] = [Math.min(y(d.value), y(0)), Math.abs(y(d.value) - y(0))]
            return (
              <g key={i} className={d.hot ? 'mark hot' : 'mark'}>
                <title>{`${d.label || i + 1}: ${d.value}`}</title>
                {line ? <rect x={cx(i) - 6} y={y(d.value) - 6} width={12} height={12} /> : <rect x={cx(i) - bw / 2} y={a} width={bw} height={z} />}
                {(d.hot || data.length <= 6) && <text className="value" x={cx(i)} y={a - 12}>{d.value}</text>}
                {(i % every === 0) && <text x={cx(i)} y={vh - 6}>{d.label}</text>}
              </g>
            )
          })}
        </svg>
      </div>
    </>
  )
}

const CODE = /(\/\/.*|(?<=^\s*)#.*)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)|\b(const|let|var|function|return|if|else|for|while|await|async|import|from|export|class|new|def|type|interface|true|false|null|None|True|False)\b|\b(\d[\d.]*)\b/g

function Code({ b }: { b: Block }) {
  const paint = (line: string) => {
    const out: React.ReactNode[] = []
    let at = 0
    for (const m of line.matchAll(CODE)) {
      out.push(line.slice(at, m.index))
      out.push(<span key={m.index} className={m[1] ? 'c' : m[2] ? 's' : m[3] ? 'k' : 'n'}>{m[0]}</span>)
      at = m.index + m[0].length
    }
    return [...out, line.slice(at)]
  }
  return (
    <>
      <p className="caption code-head"><span>{b.text}</span><span>{b.variant}</span></p>
      <pre>{b.body.map((l, i) => <div key={i}>{paint(l)}{'\n'}</div>)}</pre>
    </>
  )
}

const List = ({ b }: { b: Block }) => (
  <>
    <Caption text={b.text} />
    <ul>
      {b.body.filter((l) => l.trim()).map((l, i) => {
        const m = l.match(/^(.+?):\s+(.*)$/)
        const term = m ? m[1] : l
        return (
          <li key={i} className={/^\*.*\*$/.test(term.trim()) ? 'hot' : ''}>
            <b><Rich>{term}</Rich></b>
            {m && <span><Rich>{m[2]}</Rich></span>}
          </li>
        )
      })}
    </ul>
  </>
)

const Stat = ({ b }: { b: Block }) => (
  <>
    <strong style={{ fontSize: Math.min(180, 540 / Math.max(3, b.text.length)) }}><Rich>{b.text}</Rich></strong>
    {b.label && <p><Rich>{b.label}</Rich></p>}
  </>
)

const VIEW = { flow: Flow, chart: Chart, code: Code, list: List, stat: Stat }

const BlockView = ({ b, addr, mark }: { b: Block; addr: string; mark: string }) => {
  const View = b.kind === 'note' ? null : VIEW[b.kind]
  return (
    <div className={`block ${b.kind} ${mark}`} data-addr={addr}>
      {View ? <View b={b} /> : <Rich>{b.text}</Rich>}
    </div>
  )
}

type Props = { s: Section; n: number; pos: Pos; marks: string; theme: string; onFit: (id: string, scale: number) => void }

/** marks is "addr:class addr:class", a string so memo can compare it. */
export const SectionView = memo(
  function SectionView({ s, n, pos, marks, theme, onFit }: Props) {
    const body = useRef<HTMLDivElement>(null)
    const [fonts, setFonts] = useState(false)
    useEffect(() => void document.fonts.ready.then(() => setFonts(true)), [theme])

    // Too much content? Shrink it until it fits, and tell the agent.
    useLayoutEffect(() => {
      const el = body.current!
      const room = el.parentElement!.clientHeight
      let scale = 1
      for (; scale > 0.35; scale -= 0.06) {
        el.style.cssText = `width:${100 / scale}%;height:${100 / scale}%;transform:scale(${scale})`
        const over = [...el.children].some((c) => c.scrollWidth > c.clientWidth + 2 || c.scrollHeight > c.clientHeight + 2)
        if (el.scrollHeight * scale <= room + 2 && !over) break
      }
      onFit(s.id, scale)
    })

    const mark = (addr: string) => marks.split(' ').filter((m) => m.startsWith(addr + ':')).map((m) => m.slice(addr.length + 1)).join(' ')
    const flowing = s.blocks.filter((b) => b.kind !== 'note')
    const notes = s.blocks.filter((b) => b.kind === 'note')
    return (
      <section className={`section ${mark(s.id)}`} data-addr={s.id} style={{ left: pos.x, top: pos.y, width: W, height: H }}>
        <header data-drag={s.id}>
          <h2><i>{n}</i><span><Rich>{s.title}</Rich></span></h2>
          {s.sub && <p><Rich>{s.sub}</Rich></p>}
          <Sprite seed={s.id} />
        </header>
        <div className="room" data-fonts={fonts}>
          <div className="blocks" ref={body}>
            {flowing.map((b) => <BlockView key={b.id} b={b} addr={`${s.id}.${b.id}`} mark={mark(`${s.id}.${b.id}`)} />)}
            {!s.blocks.length && <div className="block empty">Empty section. Add a block, or ask your agent.</div>}
          </div>
        </div>
        {notes.map((b) => <BlockView key={b.id} b={b} addr={`${s.id}.${b.id}`} mark={mark(`${s.id}.${b.id}`)} />)}
      </section>
    )
  },
  (a, b) => a.n === b.n && a.marks === b.marks && a.theme === b.theme && a.pos.x === b.pos.x && a.pos.y === b.pos.y && JSON.stringify(a.s) === JSON.stringify(b.s),
)

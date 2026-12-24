// Runs inside every HTML frame. Classic script, no imports.
// Gives agents two ready-made elements, reports size and errors, and lets people edit text in place.
(() => {
  const send = (sk, data = {}) => parent !== window && parent.postMessage({ sk, ...data }, '*')
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

  // ---------- pace ----------
  // The canvas says how often this may draw, so a hundred small frames do not each redraw sixty times a second.
  // While it stands still its clock stands still too, and it goes on where it was.
  const [tick, real] = [requestAnimationFrame.bind(window), performance.now.bind(performance)]
  let fps = null, queue = new Map(), batch = queue, turn = 0, round = 0, due = 0, lost = 0, since = 0, held = []
  const plan = () => {
    if (due || fps === 0 || !queue.size) return
    // One beat for every frame on the canvas, by the clock of the computer. Each on its own would keep the whole screen busy.
    const me = (due = ++round)
    const go = () => tick((t) => me === due && draw(t))
    fps ? setTimeout(go, 1000 / fps - (Date.now() % (1000 / fps))) : go()
  }
  const draw = (t) => {
    due = 0
    if (fps === 0) return
    batch = queue
    queue = new Map()
    for (const [id, fn] of batch) if (batch.has(id)) try { fn(t - lost) } catch (e) { reportError(e) }
    plan()
  }
  window.requestAnimationFrame = (fn) => (queue.set(++turn, fn), plan(), turn)
  window.cancelAnimationFrame = (id) => (queue.delete(id), batch.delete(id), undefined)
  performance.now = () => (fps === 0 ? since : real()) - lost
  const pace = (n) => {
    if (n === fps) return
    if (n === 0) {
      since = real()
      held = document.getAnimations().filter((a) => a.playState === 'running')
      for (const a of held) a.pause()
      for (const s of document.querySelectorAll('svg')) s.pauseAnimations?.()
    } else if (fps === 0) {
      lost += real() - since
      for (const a of held) a.play()
      for (const s of document.querySelectorAll('svg')) s.unpauseAnimations?.()
    }
    fps = n
    due = 0
    plan()
  }
  addEventListener('message', (e) => e.source === parent && e.data?.sk === 'pace' && pace(e.data.fps))
  // What someone plays with, or can hear, is left alone.
  let beat = 0
  for (const type of ['pointerdown', 'keydown', 'input', 'wheel']) addEventListener(type, (e) => e.isTrusted && Date.now() - beat > 5000 && ((beat = Date.now()), send('used')), { capture: true, passive: true })
  const sound = () => send('loud', { on: [...document.querySelectorAll('video, audio')].some((m) => !m.paused && !m.muted) })
  for (const type of ['play', 'pause', 'ended', 'volumechange']) addEventListener(type, sound, true)
  for (const k of ['AudioContext', 'webkitAudioContext']) if (window[k]) window[k] = class extends window[k] { constructor(...a) { super(...a), send('loud', { on: true }) } }

  addEventListener('error', (e) => send('error', { message: e.message || `could not load ${e.target?.src || e.target?.href}` }), true)
  addEventListener('unhandledrejection', (e) => send('error', { message: String(e.reason) }))

  // ---------- <sk-flow> ----------
  // One path per line: A > *B* >label> C. Stars highlight. dir="down" flows top to bottom.
  const measure = document.createElement('canvas').getContext('2d')
  function flow(text, down, font) {
    const names = [], hot = new Set(), edges = []
    const name = (raw) => {
      const n = raw.trim().replace(/^\*(.*)\*$/, '$1')
      if (n !== raw.trim()) hot.add(n)
      if (n && !names.includes(n)) names.push(n)
      return n
    }
    for (const line of text.split('\n').filter((l) => l.trim())) {
      const parts = line.split(/\s*>(?:([^\s>][^>]*)>)?\s+/)
      let prev = name(parts[0])
      for (let i = 1; i < parts.length; i += 2) {
        const next = name(parts[i + 1])
        if (prev && next) edges.push({ from: prev, to: next, label: parts[i]?.trim() })
        prev = next
      }
    }
    const seen = new Map()
    const walk = (n) => {
      seen.set(n, 1)
      for (const e of edges) if (e.from === n) seen.get(e.to) === 1 ? (e.back = true) : seen.has(e.to) || walk(e.to)
      seen.set(n, 2)
    }
    names.forEach((n) => seen.has(n) || walk(n))
    const col = new Map(names.map((n) => [n, 0]))
    for (let i = 0; i < names.length; i++) for (const e of edges) if (!e.back) col.set(e.to, Math.max(col.get(e.to), col.get(e.from) + 1))
    const columns = []
    for (const n of names) (columns[col.get(n)] ??= []).push(n)
    // Pull each node next to the nodes that feed it.
    columns.forEach((c, i) => i && c.sort((a, b) => mid(a, columns[i - 1]) - mid(b, columns[i - 1])))
    function mid(n, prev) {
      const at = edges.filter((e) => e.to === n && !e.back).map((e) => prev.indexOf(e.from)).filter((x) => x >= 0)
      return at.length ? at.reduce((a, b) => a + b) / at.length : prev.length / 2
    }
    measure.font = `500 17px ${font}`
    const wide = (s) => measure.measureText(s).width
    const nw = Math.max(96, ...names.map((n) => wide(n) + 40)), nh = 54
    const lab = Math.max(0, ...edges.map((e) => (e.label ? wide(e.label) * 0.82 : 0)))
    const back = edges.some((e) => e.back)
    const rows = Math.max(...columns.map((c) => c.length))
    const [gx, gy] = down ? [32, 64] : [Math.max(56, lab * 2 + 26), 28]
    const across = down ? rows * nw + (rows - 1) * gx : columns.length * nw + (columns.length - 1) * gx
    const tall = down ? columns.length * nh + (columns.length - 1) * gy : rows * nh + (rows - 1) * gy
    const W = across + (down && back ? 44 : 0) + 4, H = tall + (!down && back ? 40 : 0) + 4
    const at = new Map()
    columns.forEach((c, i) => c.forEach((n, j) => {
      const r = j + (rows - c.length) / 2
      at.set(n, down ? { x: 2 + r * (nw + gx), y: 2 + i * (nh + gy) } : { x: 2 + i * (nw + gx), y: 2 + r * (nh + gy) })
    }))
    let out = ''
    for (const e of edges) {
      const a = at.get(e.from), b = at.get(e.to)
      let d, lx, ly, anchor = 'middle'
      if (e.back && down) {
        d = `M${a.x + nw} ${a.y + nh / 2}H${W - 6}V${b.y + nh / 2}H${b.x + nw + 3}`; lx = W - 12; ly = (a.y + b.y + nh) / 2; anchor = 'end'
      } else if (e.back) {
        d = `M${a.x + nw / 2 + 10} ${a.y + nh}V${H - 4}H${b.x + nw / 2 - 10}V${b.y + nh + 3}`; lx = (a.x + b.x + nw) / 2; ly = H - 11
      } else if (down) {
        const m = b.y - gy / 2
        d = `M${a.x + nw / 2} ${a.y + nh}V${m}H${b.x + nw / 2}V${b.y - 3}`; lx = b.x + nw / 2 + 8; ly = m + 20; anchor = 'start'
      } else {
        const m = b.x - gx / 2, bent = a.y !== b.y
        d = `M${a.x + nw} ${a.y + nh / 2}H${m}V${b.y + nh / 2}H${b.x - 3}`; lx = bent ? m + 6 : m; ly = b.y + nh / 2 - 8; anchor = bent ? 'start' : 'middle'
      }
      out += `<path class="edge" d="${d}" marker-end="url(#sk-tip)"/>`
      if (e.label) out += `<text class="label" x="${lx}" y="${ly}" text-anchor="${anchor}">${esc(e.label)}</text>`
    }
    for (const n of names) {
      const p = at.get(n)
      out += `<g class="node${hot.has(n) ? ' hot' : ''}"><rect x="${p.x}" y="${p.y}" width="${nw}" height="${nh}"/><text x="${p.x + nw / 2}" y="${p.y + nh / 2 + 6}" text-anchor="middle">${esc(n)}</text></g>`
    }
    return `<svg viewBox="0 0 ${W} ${H}" style="max-width:${W * 1.7}px" role="img" aria-label="${esc(text.trim())}"><defs><marker id="sk-tip" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z"/></marker></defs>${out}</svg>`
  }

  // ---------- <sk-chart> ----------
  // type="bar | line | area | donut". Data: Label: 12, Other: 30*
  function chart(text, type) {
    const data = text.split(/[\n,]/).filter((s) => s.trim()).map((s) => {
      const m = s.match(/^(?:\s*(.*?):)?\s*(-?[\d.]+)\s*(\*)?\s*$/)
      return m ? { label: m[1] ?? '', value: +m[2], hot: !!m[3] } : { label: s.trim(), value: 0 }
    })
    if (!data.length) return ''
    const label = `role="img" aria-label="${esc(text.trim())}"`
    if (type === 'donut') {
      const sum = data.reduce((a, d) => a + Math.max(0, d.value), 0) || 1
      let turn = 0
      const arcs = data.map((d, i) => {
        const part = Math.max(0, d.value) / sum
        const s = `<circle r="70" cx="100" cy="100" pathLength="100" stroke-dasharray="${Math.max(0, part * 100 - 0.8)} 100" stroke-dashoffset="${-turn * 100}" class="arc${d.hot ? ' hot' : ''}" style="--i:${data.length > 1 ? i / (data.length - 1) : 0}"><title>${esc(d.label)}: ${d.value}</title></circle>`
        turn += part
        return s
      })
      return `<div class="donut"><svg viewBox="0 0 200 200" ${label}><g transform="rotate(-90 100 100)">${arcs.join('')}</g></svg><ul>${data.map((d, i) => `<li class="${d.hot ? 'hot' : ''}" style="--i:${data.length > 1 ? i / (data.length - 1) : 0}">${esc(d.label)} <b>${d.value}</b></li>`).join('')}</ul></div>`
    }
    const W = 800, H = 340, top = 34, foot = 34
    const max = Math.max(0, ...data.map((d) => d.value)), min = Math.min(0, ...data.map((d) => d.value))
    const y = (v) => top + (1 - (v - min) / (max - min || 1)) * (H - top - foot)
    const step = W / data.length, bw = Math.min(120, step * 0.72)
    const cx = (i) => step * (i + 0.5)
    const every = Math.ceil((Math.max(...data.map((d) => d.label.length)) * 9 + 14) / step)
    const pts = data.map((d, i) => `${cx(i)},${y(d.value)}`).join(' ')
    let out = `<path class="axis" d="M0 ${y(0)}H${W}"/>`
    if (type === 'area') out += `<polygon class="area" points="${cx(0)},${y(0)} ${pts} ${cx(data.length - 1)},${y(0)}"/>`
    if (type !== 'bar') out += `<polyline points="${pts}"/>`
    data.forEach((d, i) => {
      const a = Math.min(y(d.value), y(0))
      out += `<g class="mark${d.hot ? ' hot' : ''}"><title>${esc(d.label)}: ${d.value}</title>`
      out += type === 'bar' ? `<rect x="${cx(i) - bw / 2}" y="${a}" width="${bw}" height="${Math.abs(y(d.value) - y(0))}"/>` : `<circle cx="${cx(i)}" cy="${y(d.value)}" r="5"/>`
      if (d.hot || data.length <= 8) out += `<text class="value" x="${cx(i)}" y="${a - 11}">${d.value}</text>`
      if (i % every === 0) out += `<text x="${cx(i)}" y="${H - 8}">${esc(d.label)}</text>`
      out += '</g>'
    })
    return `<svg viewBox="0 0 ${W} ${H}" ${label}>${out}</svg>`
  }

  class Drawn extends HTMLElement {
    connectedCallback() {
      // The text inside may not be parsed yet when the tag opens.
      const run = () => {
        this.source ??= this.textContent
        this.innerHTML = this.draw(this.source)
      }
      document.readyState === 'loading' ? addEventListener('DOMContentLoaded', run, { once: true }) : run()
      document.fonts.ready.then(() => this.source !== undefined && run())
    }
  }
  customElements.define('sk-flow', class extends Drawn {
    draw(t) { return flow(t, this.getAttribute('dir') === 'down', getComputedStyle(this).fontFamily) }
  })
  customElements.define('sk-chart', class extends Drawn {
    draw(t) { return chart(t, this.getAttribute('type') ?? 'bar') }
  })

  // ---------- values ----------
  // Named controls are saved and sent along the arrows. live(fn) runs on every change: what arrives goes in, what it returns goes out.
  const began = window.skBegan ?? {}
  delete window.skBegan
  let set = began.set ?? {}, kept = began.kept ?? {}, got = began.got ?? {}
  let busy = false, waking = false, told = '', saves
  const fns = [], known = new WeakSet(), woken = new Set()
  const controls = () => [...document.querySelectorAll('input[name], select[name], textarea[name]')].filter((c) => /^\p{L}[\p{L}\p{M}\p{N}_-]*$/u.test(c.name) && !/^(password|file|hidden|submit|button|reset|image)$/.test(c.type))
  const plain = (s) => (s !== '' && String(+s) === s ? +s : s)
  const value = (c, all) => {
    if (c.type === 'range' || c.type === 'number') return Number.isNaN(c.valueAsNumber) ? undefined : c.valueAsNumber
    if (c.type === 'select-multiple') return [...c.selectedOptions].map((o) => plain(o.value))
    if (c.type === 'select-one') return plain(c.value)
    if (c.type !== 'radio' && c.type !== 'checkbox') return c.value
    const same = all.filter((o) => o.name === c.name && o.type === c.type)
    if (c.type === 'checkbox') return same.length > 1 ? same.filter((o) => o.checked).map((o) => plain(o.value)) : c.checked
    const on = same.find((o) => o.checked)
    return on && plain(on.value)
  }
  const put = (c, v, all) => {
    if (JSON.stringify(value(c, all)) === JSON.stringify(v)) return
    if (c.type === 'radio') c.checked = String(v) === c.value
    else if (c.type === 'checkbox') c.checked = Array.isArray(v) ? v.map(String).includes(c.value) : !!v
    else if (c.type === 'select-multiple') for (const o of c.options) o.selected = [].concat(v).map(String).includes(o.value)
    else c.value = v
    woken.add(c)
  }
  /** Give controls the values they had, and tell the frame's own script about it. */
  const restore = (again) => {
    const all = controls()
    for (const c of all) {
      if (known.has(c) && !again) continue
      known.add(c)
      if (Object.hasOwn(set, c.name)) put(c, set[c.name], all)
    }
    if (document.readyState === 'loading') return
    waking = true
    for (const c of woken) for (const type of ['input', 'change']) c.dispatchEvent(new Event(type, { bubbles: true }))
    waking = false
    woken.clear()
  }
  const show = (v) => (typeof v === 'number' ? (Math.abs(v) >= 100 ? Math.round(v) : +v.toFixed(2)).toLocaleString('en') : typeof v === 'boolean' ? (v ? 'yes' : 'no') : typeof v === 'string' ? v : JSON.stringify(v))
  function run(hop = 0, quiet = false) {
    if (busy) return
    busy = true
    const all = controls(), own = {}, made = {}, need = new Set()
    for (const c of all) own[c.name] = value(c, all)
    for (const k in own) own[k] === undefined && delete own[k]
    const names = new Set(all.map((c) => c.name))
    const now = { ...kept, ...got, ...own }
    const asked = new Proxy(now, { get: (t, k) => (typeof k === 'string' && !(k in t) && !names.has(k) && need.add(k), t[k]) })
    for (const fn of fns) {
      try {
        const r = fn(asked)
        if (r && typeof r === 'object' && !r.then) Object.assign(made, r)
      } catch (e) { send('error', { message: `in live(): ${e.message}` }) }
    }
    const out = { ...kept, ...own, ...made }
    for (const o of document.querySelectorAll('output[name]')) {
      const v = { ...now, ...out }[o.name]
      if (v === undefined || v === null) need.add(o.name)
      else if (o.textContent !== show(v)) o.textContent = show(v)
    }
    busy = false
    // What this frame itself saves later, such as a score, is not missing.
    saves ??= [...document.scripts].map((s) => (s.text.match(/\bkeep\([^)]*/g) ?? []).join(' ')).join(' ')
    const say = JSON.stringify({ set, kept, out, need: [...need].filter((k) => !new RegExp(`(?<![\\p{L}\\p{N}_])${k.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}(?![\\p{L}\\p{M}\\p{N}_])`, 'u').test(saves)) })
    if (document.readyState === 'loading') return void (saves = undefined)
    if (say === told) return
    told = say
    send('live', { ...JSON.parse(say), hop, quiet })
  }
  // Where the controls are, so the page lets a press on one through and still drags the frame by the rest.
  let marked = ''
  const spots = () => {
    const list = controls().filter((c) => !c.disabled).slice(0, 60).flatMap((c) => {
      const r = (/^(radio|checkbox)$/.test(c.type) && c.closest('label') || c).getBoundingClientRect()
      return r.width > 1 && r.height > 1 ? [[r.x - 5, r.y - 5, r.width + 10, r.height + 10].map(Math.round)] : []
    })
    if (JSON.stringify(list) !== marked) (marked = JSON.stringify(list)), send('spots', { list })
  }
  addEventListener('scroll', spots, true)
  window.live = (fn) => (fns.push(fn), restore(), run())
  window.keep = (vals) => ((kept = { ...kept, ...vals }), run())
  const heard = (e) => {
    if (waking || editing || !controls().includes(e.target)) return
    const v = value(e.target, controls())
    set = { ...set, [e.target.name]: v }
    if (v === undefined) delete set[e.target.name]
    run()
  }
  addEventListener('input', heard)
  addEventListener('change', heard)
  addEventListener('DOMContentLoaded', () => {
    restore()
    run()
    // Controls a script adds later get their values too.
    new MutationObserver((list) => list.some((m) => [...m.addedNodes].some((n) => n.matches?.('input, select, textarea, output') || n.querySelector?.('input, select, textarea, output'))) && (restore(), run(), spots())).observe(document.body, { childList: true, subtree: true })
    send('hello')
    spots()
  })
  addEventListener('message', (e) => {
    if (e.source !== parent || e.data?.sk !== 'live') return
    got = e.data.got
    if (e.data.mine) (set = e.data.mine.set), (kept = e.data.mine.kept), restore(true)
    run(e.data.hop + 1, e.data.quiet)
  })

  // ---------- size ----------
  let tall = 0, spare = 0, same = 0, had = '', start = 0, first = 0
  const size = () => {
    const b = document.body
    if (!b) return
    const s = getComputedStyle(b)
    const h = Math.max(...[...b.children].filter((c) => !/^(SCRIPT|STYLE|LINK)$/.test(c.tagName) && getComputedStyle(c).position !== 'fixed').map((c) => c.getBoundingClientRect().bottom + scrollY + (parseFloat(getComputedStyle(c).marginBottom) || 0)), 0) + (parseFloat(s.paddingBottom) || 0)
    // Content as high as the window, and a bit more, would make its frame grow forever.
    const more = h - innerHeight
    const has = `${b.getElementsByTagName('*').length} ${b.textContent.length}`
    if (tall && innerHeight > tall && more > 3 && Math.abs(more - spare) < 2 && has === had) {
      if (!same) start = tall
      if (++same > 2) first ||= start
    }
    else if (innerHeight !== tall || has !== had) same = 0
    if (innerHeight !== tall || has !== had) (tall = innerHeight), (spare = more), (had = has)
    spots()
    const bg = [s, getComputedStyle(document.documentElement)].map((x) => x.backgroundColor).find((c) => !/, 0\)$/.test(c))
    send('size', { bg, h: first || Math.ceil(h), over: Math.max(0, Math.ceil(b.scrollHeight - innerHeight)), wide: Math.max(0, document.documentElement.scrollWidth - innerWidth) })
  }
  addEventListener('load', () => {
    size()
    new ResizeObserver(size).observe(document.body)
    document.fonts.ready.then(() => (size(), setTimeout(() => send('ready'), 50)))
  })

  // ---------- editing text and picking elements ----------
  let editing = false, live = null, before = []
  const texts = (root) => {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, (n) => (n.parentElement.closest('script, style, sk-flow, sk-chart') || !n.data.trim() ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT))
    const out = []
    while (w.nextNode()) out.push(w.currentNode)
    return out
  }
  const name = (el) => el.tagName.toLowerCase() + (el.id ? `#${el.id}` : el.classList.length ? `.${[...el.classList].filter((c) => !c.startsWith('sk-')).join('.')}`.replace(/\.$/, '') : '')
  const mark = (el, cls) => {
    document.querySelectorAll(`.${cls}`).forEach((x) => x.classList.remove(cls))
    el?.classList.add(cls)
  }
  const commit = () => {
    if (!live) return
    const el = live
    live = null
    el.removeAttribute('contenteditable')
    const now = texts(el)
    before.forEach((b, i) => {
      if (now.length === before.length && now[i].data !== b.data) send('text', { find: b.data, replace: now[i].data, nth: b.nth })
      else if (now.length < before.length && i === 0) send('text', { find: b.data, replace: el.textContent, nth: b.nth })
    })
    send('typing', { on: false })
  }
  addEventListener('message', (e) => {
    if (e.source !== parent) return
    if (e.data?.sk === 'at') {
      // Which element is here? Asked when the user pins a mark.
      const hit = document.elementFromPoint(e.data.x, e.data.y)
      const el = hit?.closest('sk-flow, sk-chart') ?? hit?.closest('svg') ?? hit
      if (!el || el === document.body || el === document.documentElement) return send('at', { n: e.data.n })
      // Hug the words: a heading's own box often runs the full width.
      const range = document.createRange()
      range.selectNodeContents(el)
      const words = range.getBoundingClientRect()
      const plain = !el.children.length && words.width > 0 && !/^(BUTTON|A|INPUT)$/.test(el.tagName)
      const r = plain ? words : el.getBoundingClientRect()
      return send('at', { n: e.data.n, el: name(el), text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 80), x: r.x, y: r.y, w: r.width, h: r.height })
    }
    if (e.data?.sk !== 'edit') return
    editing = e.data.on
    document.documentElement.classList.toggle('sk-editing', editing)
    if (editing) undress()
    else commit(), mark(null, 'sk-picked'), mark(null, 'sk-over'), dress()
  })
  addEventListener('mouseover', (e) => editing && mark(e.target === document.body ? null : e.target, 'sk-over'))
  // [[Name|words]] shows as its words, with its brackets put back while text is edited, so an edit finds the text as it was written.
  const dress = () => texts(document.body).forEach((n) => {
    if (!n.data.includes('[[') || n.parentElement.closest('[data-link], textarea, pre, code, svg')) return
    const parts = n.data.split(/(\[\[[^[\]\n|]+(?:\|[^[\]\n]+)?\]\])/)
    // In a flex or grid box each piece would become a column of its own.
    if (parts.length < 2 || (n.data.trim() !== parts[1] && /flex|grid/.test(getComputedStyle(n.parentElement).display))) return
    n.replaceWith(...parts.map((p, i) => {
      if (i % 2 === 0) return p
      const [to, label] = p.slice(2, -2).split('|')
      const el = document.createElement('span')
      Object.assign(el, { className: 'sk-link', textContent: label ?? to })
      el.dataset.link = to.trim()
      el.dataset.raw = p
      return el
    }))
  })
  const undress = () => document.querySelectorAll('.sk-link').forEach((el) => {
    const up = el.parentElement
    el.replaceWith(el.dataset.raw)
    up.normalize()
  })
  addEventListener('DOMContentLoaded', dress)
  // A click on [[words]], or on anything with data-link, goes there.
  const linkAt = (e) => {
    const tagged = e.target.closest?.('[data-link]')
    if (tagged) return tagged.dataset.link
    const at = document.caretRangeFromPoint?.(e.clientX, e.clientY)
    if (at?.startContainer.nodeType !== 3) return
    for (const m of at.startContainer.data.matchAll(/\[\[([^[\]\n|]+)(?:\|[^[\]\n]+)?\]\]/g)) if (at.startOffset >= m.index && at.startOffset <= m.index + m[0].length) return m[1].trim()
  }
  addEventListener('click', (e) => {
    if (editing) return
    const to = linkAt(e)
    if (to) return e.preventDefault(), send('link', { to })
    // Frames cannot open windows. The app asks first.
    const out = e.target.closest?.('a[href^="http"]')
    if (out) e.preventDefault(), send('open', { url: out.href })
  })
  addEventListener('click', (e) => {
    if (!editing) return
    e.preventDefault()
    e.stopPropagation()
    const el = e.target.closest('sk-flow, sk-chart') ?? e.target
    if (live?.contains(el)) return
    commit()
    if (el === document.body || el === document.documentElement) return send('pick', {}), mark(null, 'sk-picked')
    mark(el, 'sk-picked')
    send('pick', { el: name(el), text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 80) })
    // Only edit elements that directly hold text.
    if (!el.closest('sk-flow, sk-chart, svg') && [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) {
      const all = texts(document.body)
      before = texts(el).map((n) => ({ data: n.data, nth: all.slice(0, all.indexOf(n)).filter((o) => o.data.includes(n.data)).length }))
      live = el
      send('typing', { on: true })
      el.setAttribute('contenteditable', 'plaintext-only')
      el.focus()
    }
  }, true)
  addEventListener('keydown', (e) => {
    if (editing && live && e.key === 'Enter' && !e.shiftKey) e.preventDefault(), commit()
    if (e.key === 'Escape') commit(), send('escape')
    // Moves a presentation, unless the frame uses the key itself.
    else if (!editing && /^(Arrow(Left|Right|Up|Down)|Page(Up|Down)|Home|End|Enter| |[gb.\d])$/i.test(e.key) && !e.target.closest?.('input, textarea, select, button, a, summary, [contenteditable]')) setTimeout(() => e.defaultPrevented || send('key', { key: e.key }))
  })
  addEventListener('blur', commit)
  // A click turns the slide, unless it is on something to use, or the page listens for clicks itself.
  let ears = false
  const listen = EventTarget.prototype.addEventListener
  EventTarget.prototype.addEventListener = function (type, ...rest) {
    if (/^(click|mousedown|mouseup|pointerdown|pointerup)$/.test(type)) ears = true
    return listen.call(this ?? window, type, ...rest)
  }
  let press = null
  listen.call(window, 'pointerdown', (e) => (press = e.isPrimary && !e.button ? e : null), true)
  listen.call(window, 'click', (e) => {
    const still = press && Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) < 6
    const path = e.composedPath().filter((n) => n.nodeType === 1)
    if (!still || ears || editing || e.defaultPrevented || String(getSelection()) || getComputedStyle(e.target).cursor === 'pointer' || path.some((n) => n.onclick || n.matches('a, button, input, select, textarea, label, summary, video, audio, canvas, iframe, [role], [tabindex], [contenteditable]'))) return
    send('key', { key: 'ArrowRight' })
  })
  // Someone is here: a presentation shows its bar. A swipe turns the slide.
  let stirred = 0, finger = null
  addEventListener('pointermove', () => Date.now() - stirred > 500 && ((stirred = Date.now()), send('stir')))
  addEventListener('touchstart', (e) => (finger = e.touches.length === 1 && !e.target.closest?.('input, select, textarea, canvas') ? e.touches[0] : null), { passive: true })
  addEventListener('touchend', (e) => {
    const [dx, dy] = finger ? [e.changedTouches[0].clientX - finger.clientX, e.changedTouches[0].clientY - finger.clientY] : [0, 0]
    if (Math.abs(dx) > 90 && Math.abs(dx) > Math.abs(dy) * 1.5) send('key', { key: dx < 0 ? 'ArrowRight' : 'ArrowLeft' })
  })
  // The sandbox blocks forms before the page hears of them. Nothing is sent anywhere, so the page only gets the event it waits for.
  const submit = (form, submitter = null) => (form.noValidate || submitter?.formNoValidate || form.reportValidity()) && form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter }))
  HTMLFormElement.prototype.requestSubmit = function (by) { submit(this, by) }
  listen.call(window, 'click', (e) => {
    const by = e.target.closest?.('button, input')
    if (by?.form && /^(submit|image)$/.test(by.type) && !e.defaultPrevented) e.preventDefault(), submit(by.form, by)
  })
  // With a button in the form, Enter clicks that.
  addEventListener('keydown', (e) => {
    const form = e.key === 'Enter' && !e.isComposing && !e.defaultPrevented && e.target.matches?.('input') && e.target.form
    if (form && ![...form.elements].some((b) => /^(submit|image)$/.test(b.type))) e.preventDefault(), submit(form)
  })
})()

// The page is one canvas. Scrolling moves a camera from place to place on it.
import { interpolateZoom as zoom, type ZoomInterpolator, type ZoomView } from 'd3-interpolate'
import rough from 'roughjs'
import { sky } from './sky.ts'
import { wall } from './text.ts'

type Stop = { el: HTMLElement; name: string; x: number; y: number; hold: number; from: number; to: number }
// Where each place sits, in windows across and down, and how long the camera rests there.
const AT: Record<string, [number, number, number]> = { top: [0, 0, 0.35], film: [1.75, -0.12, 0.45], write: [3.3, 1.05, 0.5], things: [3.25, 2.75, 0.45], paper: [3.3, 4.4, 0.55], links: [3.25, 6.05, 0.5], point: [1.7, 5.85, 0.5], style: [0.35, 5.95, 0.5], send: [-1.05, 5.75, 0.5], cost: [0.05, 4.05, 1.7], load: [-1.6, 3.0, 0.6], run: [-1.65, 1.35, 0.5], connect: [-1.75, -0.3, 0.5] }
// The published types leave out rho, which sets how far a flight pulls back.
const interpolateZoom = zoom as typeof zoom & { rho(r: number): (a: ZoomView, b: ZoomView) => ZoomInterpolator }
const TRAVEL = 1.15
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)
const clamp = (v: number) => Math.max(0, Math.min(1, v))

export function fly(play: () => void) {
  const root = document.documentElement
  const $ = (id: string) => document.getElementById(id)!
  const [world, all, way] = [$('world'), $('all'), $('run-way')]
  const stops: Stop[] = Object.entries(AT).map(([id, [x, y, hold]]) => ({ el: $(id), name: $(id).dataset.name!, x, y, hold, from: 0, to: 0 }))
  const names = [...stops.map((s) => s.name), all.dataset.name!]
  const ids = [...stops.map((s) => s.el.id), 'all']
  let t = 0
  for (const s of stops) (s.from = t), (s.to = t + s.hold), (t = s.to + TRAVEL)
  const last = t // the camera has pulled all the way back
  const total = last + 0.6
  const ground = sky($('sky') as HTMLCanvasElement)
  const text = wall($('text') as HTMLCanvasElement, $('count'))
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  let [vw, vh] = [0, 0]
  let live = false
  let [pos, frame] = [0, 0]
  const pan = { x: 0, y: 0 }
  let whole = { x: 0, y: 0, w: 1 }
  let legs: ((k: number) => [number, number, number])[] = []
  let here = -1
  const goal = () => scrollY / vh
  const place = (i: number) => (i < stops.length ? stops[i].from + (stops[i].el.id === 'cost' ? 0.02 : i ? 0.1 : 0) : last + 0.1)
  const goto = (i: number, smooth = true) => {
    const n = Math.max(0, Math.min(names.length - 1, i))
    if (!live) return ($(ids[n]) as HTMLElement).scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth' })
    // A long way is one long flight, never a rush past everything.
    if (smooth && Math.abs(n - here) > 1) jump = { from: view(pos), to: place(n), t0: performance.now(), dur: 1500 }
    else scrollTo({ top: place(n) * vh, behavior: smooth ? 'smooth' : 'auto' })
    if (jump) scrollTo({ top: place(n) * vh, behavior: 'instant' })
  }
  let jump: { from: { x: number; y: number; s: number }; to: number; t0: number; dur: number } | null = null

  const cam = (p: number): [number, number, number] => {
    for (let i = 0; i < stops.length; i++) {
      const s = stops[i]
      if (p <= s.to) return [(s.x + 0.5) * vw, (s.y + 0.5) * vh, vw]
      if (p < s.to + TRAVEL) return legs[i](ease((p - s.to) / TRAVEL))
    }
    return [whole.x, whole.y, whole.w]
  }
  const view = (p: number) => {
    const [x, y, w] = cam(p)
    return { x: x + pan.x, y: y + pan.y, s: vw / w }
  }

  const layout = () => {
    const [w, h] = [innerWidth, innerHeight]
    // Phones change height as their bars slide away. Only a real change counts.
    if (live && w === vw && Math.abs(h - vh) < 140 && w < 760) return
    const keep = vh ? scrollY / vh : 0
    ;[vw, vh] = [w, h]
    live = !still.matches && vh >= 540
    root.classList.toggle('live', live)
    ground?.size(vw, vh)
    if (!live) {
      world.style.transform = ''
      root.dataset.theme = 'light'
      text.draw(1)
      ground?.draw({ x: vw / 2, y: vh / 2, s: 1 }, 0, 4, 1)
      return
    }
    root.style.setProperty('--vw', `${vw}px`)
    root.style.setProperty('--vh', `${vh}px`)
    way.style.height = `${(total + 1) * vh}px`
    for (const s of stops) (s.el.style.left = `${s.x * vw}px`), (s.el.style.top = `${s.y * vh}px`)
    const [x0, x1] = [Math.min(...stops.map((s) => s.x)), Math.max(...stops.map((s) => s.x)) + 1]
    const [y0, y1] = [Math.min(...stops.map((s) => s.y)), Math.max(...stops.map((s) => s.y)) + 1]
    // Room is left for the closing words: at the left on a wide window, at the bottom on a phone.
    const phone = vw < 760
    const s = phone ? 0.128 : Math.min(0.8 / (x1 - x0), 0.86 / (y1 - y0))
    whole = { x: ((x0 + x1) / 2 - (phone ? 0 : 0.115 / s)) * vw, y: ((y0 + y1) / 2 + (phone ? 0.16 : -0.022) / s) * vh, w: vw / s }
    const spots = [...stops.map((p) => [(p.x + 0.5) * vw, (p.y + 0.5) * vh, vw] as [number, number, number]), [whole.x, whole.y, whole.w] as [number, number, number]]
    legs = stops.map((_, i) => interpolateZoom.rho(0.9)(spots[i], spots[i + 1]))
    wires()
    bits()
    scrollTo({ top: keep * vh, behavior: 'instant' })
    pos = goal()
    here = -1
  }

  // Hand-drawn arrows join one place to the next.
  const lines: { el: SVGPathElement; len: number; i: number }[] = []
  const wires = () => {
    const svg = $('wires')
    svg.replaceChildren()
    lines.length = 0
    const gen = rough.generator()
    const side = (s: Stop, dx: number, dy: number) => ({ x: (s.x + 0.5 + dx * 0.5) * vw, y: (s.y + 0.5 + dy * 0.5) * vh })
    const DIRS: [number, number, number, number][] = [[1, 0, -1, 0], [0.7, 1, 0.1, -1], [0.2, 1, 0.2, -1], [0.2, 1, 0.2, -1], [0, 1, 0, -1], [-1, 0, 1, 0], [-1, 0, 1, 0], [-1, 0, 1, 0], [0.5, -1, -0.3, 1], [-0.3, -1, 0.3, 1], [0, -1, 0, 1], [0, -1, 0, 1]]
    DIRS.forEach(([ax, ay, bx, by], i) => {
      const [a, b] = [side(stops[i], ax * 1.03, ay * 1.03), side(stops[i + 1], bx * 1.06, by * 1.06)]
      const [hx, hy] = [Math.abs(ax) === 1 ? ax : 0, Math.abs(ay) === 1 ? ay : 0]
      const [kx, ky] = [Math.abs(bx) === 1 ? bx : 0, Math.abs(by) === 1 ? by : 0]
      const c = Math.hypot(b.x - a.x, b.y - a.y) * 0.45
      const d = `M${a.x} ${a.y}C${a.x + hx * c} ${a.y + hy * c} ${b.x + kx * c} ${b.y + ky * c} ${b.x} ${b.y}`
      const turn = Math.atan2(-ky, -kx)
      const tip = (o: number) => `${b.x - Math.cos(turn + o) * 34} ${b.y - Math.sin(turn + o) * 34}`
      const add = (path: string) => {
        const el = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        el.setAttribute('d', path)
        svg.append(el)
        const len = el.getTotalLength()
        el.style.strokeDasharray = `${len}`
        lines.push({ el, len, i })
      }
      add(gen.toPaths(gen.path(d, { roughness: 2, bowing: 1, seed: 11 + i, preserveVertices: true, disableMultiStroke: true }))[0].d)
      add(`M${tip(0.5)}L${b.x} ${b.y}L${tip(-0.46)}`)
    })
  }
  // Loose things left between the places, to fly past.
  const BITS: [string, number, number, number][] = [
    ['<p class="note">Sun up. Start anywhere</p>', 1.18, 0.12, 190], ['<img src="eagle.webp" alt="">', 2.86, 0.02, 250], ['<p class="scrawl">down here</p>', 3.02, 0.72, 220],
    ['<img src="bootprint.webp" alt="">', 4.02, 2.18, 230], ['<p class="note">Night shift. The agent keeps going</p>', 3.45, 2.2, 210], ['<img src="flag.webp" alt="">', 2.86, 4.02, 260], ['<p class="scrawl">left, then left again</p>', 2.78, 6.5, 330],
    ['<p class="note">Pin what matters</p>', 1.47, 5.98, 180], ['<p class="scrawl">what does it cost?</p>', 0.3, 5.3, 300], ['<p class="note">Keep it light</p>', -0.5, 3.92, 170], ['<p class="scrawl">almost home</p>', -1.35, 2.62, 240],
  ]
  const bits = () => {
    const box = $('bits')
    box.innerHTML = BITS.map(([html, x, y, w], n) => `<div style="left:${x * vw}px;top:${y * vh}px;width:${Math.min(w, vw * 0.36)}px;rotate:${((n * 37) % 9) - 4}deg">${html}</div>`).join('')
  }

  const list = $('places')
  list.innerHTML = names.map((n, i) => `<li><button type="button" data-i="${i}">${n}</button></li>`).join('')
  const menu = (open: boolean) => (list.hidden = !open, $('place').setAttribute('aria-expanded', String(open)))
  $('place').onclick = () => menu(!!list.hidden)
  list.onclick = (e) => { const b = (e.target as HTMLElement).closest('button'); if (b) menu(false), goto(+b.dataset.i!) }
  addEventListener('pointerdown', (e) => !(e.target as HTMLElement).closest('.where') && menu(false))
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return menu(false), $('place').focus({ preventScroll: true })
    if (!live || (e.target as HTMLElement).closest('input,textarea,video,.item')) return
    if (e.key === 'PageDown' || e.key === 'ArrowRight') e.preventDefault(), goto(here + 1)
    if (e.key === 'PageUp' || e.key === 'ArrowLeft') e.preventDefault(), goto(here - 1)
  })
  $('prev').onclick = () => goto(here - 1)
  $('next').onclick = () => goto(here + 1)
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="#"]')
    const i = a ? ids.indexOf(a.hash.slice(1)) : -1
    if (a && i >= 0) {
      e.preventDefault()
      goto(i)
      if ('play' in a.dataset) setTimeout(play, 900)
      return
    }
    // From far away, a click on a place goes there.
    if (live && here === stops.length && !dragged && !(e.target as HTMLElement).closest('a,button')) {
      const v = view(pos)
      const [x, y] = [(v.x + (e.clientX - vw / 2) / v.s) / vw, (v.y + (e.clientY - vh / 2) / v.s) / vh]
      const hit = stops.findIndex((s) => x >= s.x && x <= s.x + 1 && y >= s.y && y <= s.y + 1)
      if (hit >= 0) goto(hit)
    }
  })
  document.addEventListener('focusin', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.stop')
    const i = el ? ids.indexOf(el.id) : -1
    if (live && i >= 0 && i !== here && (e.target as HTMLElement).matches(':focus-visible')) el!.scrollTop = 0, goto(i)
  })

  // Drag the ground to look around. Scrolling takes you back on the path.
  let dragged = false
  addEventListener('pointerdown', (e) => {
    dragged = false
    if (!live || e.button || e.pointerType !== 'mouse' || (e.target as HTMLElement).closest('a,button,input,textarea,video,pre,.item,.bar')) return
    const s = view(pos).s
    const [sx, sy, px, py] = [e.clientX, e.clientY, pan.x, pan.y]
    const move = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 4) dragged = true, root.classList.add('grabbing')
      pan.x = px - (ev.clientX - sx) / s
      pan.y = py - (ev.clientY - sy) / s
    }
    const up = () => (root.classList.remove('grabbing'), removeEventListener('pointermove', move), removeEventListener('pointerup', up))
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  })

  let [before, idle, back] = [performance.now(), 0, false]
  const born = before
  addEventListener('scroll', () => ((idle = performance.now()), (back = true)), { passive: true })
  const wake = () => stops.forEach((s, i) => s.el.querySelectorAll<HTMLElement>('[data-near],[data-src]').forEach((m) => {
    if (m instanceof HTMLVideoElement) Math.abs(i - here) < 1 ? m.play().catch(() => {}) : m.pause()
    else if (Math.abs(i - here) <= 1 && !m.getAttribute('src')) m.setAttribute('src', m.dataset.src!)
  }))

  const loop = (now: number) => {
    frame = requestAnimationFrame(loop)
    const dt = Math.min(0.05, (now - before) / 1000)
    before = now
    if (!live) return
    let v
    if (jump) {
      const k = clamp((now - jump.t0) / jump.dur)
      const to = cam(jump.to)
      const [x, y, w] = interpolateZoom.rho(1.1)([jump.from.x, jump.from.y, vw / jump.from.s], to)(ease(k))
      v = { x, y, s: vw / w }
      pan.x = pan.y = 0
      pos = jump.to
      if (k === 1) jump = null
    } else {
      const g = goal()
      pos += (g - pos) * (1 - Math.exp(-dt * 10))
      if (Math.abs(g - pos) < 0.0008) pos = g
      if (back) (pan.x *= Math.exp(-dt * 7)), (pan.y *= Math.exp(-dt * 7)), Math.hypot(pan.x, pan.y) < 0.5 && now - idle > 900 && ((pan.x = pan.y = 0), (back = false))
      v = view(pos)
    }
    const calm = pos === goal() && !jump
    root.classList.toggle('moving', !calm)
    // Whole pixels when still, so the text is sharp.
    const [tx, ty] = [vw / 2 - v.x * v.s, vh / 2 - v.y * v.s]
    world.style.transform = calm ? `translate(${Math.round(tx)}px,${Math.round(ty)}px) scale(${v.s})` : `translate3d(${tx}px,${ty}px,0) scale(${v.s})`
    const night = clamp((pos - stops[2].to - 0.2) / 0.75)
    const theme = night > 0.5 ? 'dark' : 'light'
    if (root.dataset.theme !== theme) root.dataset.theme = theme
    ground?.draw(v, night, now / 1000, 1 - (1 - clamp((now - born) / 1900)) ** 4)
    for (const l of lines) l.el.style.strokeDashoffset = `${l.len * (1 - clamp((pos - stops[l.i].to + 0.25) / 1))}`
    const c = stops[ids.indexOf('cost')]
    text.draw(clamp((pos - c.from - 0.3) / (c.hold - 0.65)))
    const load = stops[ids.indexOf('load')]
    $('rows').style.setProperty('--k', String(clamp((pos - load.from + 0.6) / 0.6)))
    all.style.setProperty('--k', String(clamp((pos - last + 0.3) / 0.3)))
    all.classList.toggle('on', pos > last - 0.3)
    let n = stops.length
    for (let i = 0; i < stops.length; i++) if (pos < stops[i].to + TRAVEL / 2) { n = i; break }
    if (n !== here) {
      here = n
      $('place').firstElementChild!.textContent = names[n]
      list.querySelectorAll('button').forEach((b, i) => (i === n ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')))
      ;($('prev') as HTMLButtonElement).disabled = n === 0
      ;($('next') as HTMLButtonElement).disabled = n === names.length - 1
      if (n !== 1) (document.getElementById('reel') as HTMLVideoElement).pause()
      wake()
    }
    // Never leave anyone hanging between two places.
    if (calm && !jump && idle && now - idle > 260 && now - idle < 700) {
      const i = stops.findIndex((s) => pos > s.to && pos < s.to + TRAVEL)
      if (i >= 0) (idle = 0), scrollTo({ top: (pos - stops[i].to < TRAVEL * 0.42 ? stops[i].to - 0.02 : place(i + 1)) * vh, behavior: 'smooth' })
    }
  }

  layout()
  addEventListener('resize', layout)
  still.addEventListener('change', layout)
  document.addEventListener('visibilitychange', () => (cancelAnimationFrame(frame), document.hidden || (frame = requestAnimationFrame(loop))))
  if (!live) document.querySelectorAll<HTMLElement>('[data-src]').forEach((m) => m.setAttribute('src', m.dataset.src!)), document.querySelectorAll('video').forEach((v) => (v.preload = 'metadata'))
  const start = ids.indexOf(location.hash.slice(1))
  if (start > 0) setTimeout(() => (goto(start, false), (pos = goal())))
  frame = requestAnimationFrame(loop)
}

import { useEffect, useRef, useState } from 'react'
import { calm } from './camera.ts'
import { Dunes } from './dither.tsx'

const VERT = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }'
const FRAG = `precision highp float;
uniform vec2 R; uniform vec2 M; uniform float T, D, U, N; uniform vec3 ink, hot;
float b2(vec2 a) { a = floor(a); return fract(a.x / 2. + a.y * a.y * .75); }
float b4(vec2 a) { return b2(.5 * a) * .25 + b2(a); }
float bayer(vec2 a) { return b4(.5 * a) * .25 + b2(a) + .008; }
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
// Sharp crests that wander, higher the further they are.
float land(vec2 p) {
  float a = p.y * .42 + sin(p.x * .27) * 1.2 + noise(p * .22) * 2.6;
  float crest = 1. - abs(sin(a));
  float far = 1. + smoothstep(7., 24., p.y - D) * 1.9;
  return (crest * crest * .75 + crest * .5) * (.35 + noise(p * .16 + 7.) * .9) * far + noise(p * .6) * .05;
}
void main() {
  vec2 c = gl_FragCoord.xy;
  float d8 = bayer(c), horizon = R.y * .30;
  vec2 p = (c - vec2(R.x * .5, horizon)) / R.y;
  float r = min(.40, .44 * R.x / R.y);
  vec2 s = p - vec2(0., .245 + U * .025);
  float d = length(s), warm = 0., dots = 0.;
  if (N < .5) {
    warm = d < r ? mix(1.02, .42, smoothstep(-.02, -r, s.y)) : .34 * pow(max(0., 1. - (d - r) / (r * .75)), 1.6);
  } else {
    // At night the sun is eclipsed: a dark disc with fire around it.
    float turn = atan(s.y, s.x);
    float ray = .72 + .5 * noise(vec2(turn * 5., T * .12)) + .25 * noise(vec2(turn * 17., T * .2 + 9.));
    warm = d < r ? smoothstep(r * .965, r, d) : 1.15 * exp(-(d - r) / (r * .15 * ray)) + .07 * exp(-(d - r) / (r * .3));
    float st = hash(floor(c / 2.) + 3.);
    if (d > r * 1.05 && st > .9972 && hash(floor(c)) > .55 - .35 * sin(T * 1.5 + st * 9000.)) dots = 2.;
  }
  vec3 ro = vec3(M.x * .5, 2.6 + M.y * .12, D), rd = normalize(vec3(p.x + M.x * .02, p.y - .015, .95));
  float t = .6; bool hit = false;
  if (p.y < .3) for (int i = 0; i < 96; i++) {
    vec3 q = ro + rd * t;
    float gap = q.y - land(q.xz);
    if (gap < .004 * t) { hit = true; break; }
    t += max(.03, gap * .48);
    if (t > 46.) break;
  }
  if (hit) {
    vec3 q = ro + rd * t;
    float e = .012 * t + .01, h = land(q.xz);
    vec3 n = normalize(vec3(h - land(q.xz + vec2(e, 0.)), e, h - land(q.xz + vec2(0., e))));
    float lit = clamp(dot(n, normalize(vec3(-.62, .42, .5))), 0., 1.);
    float ripple = sin(q.z * 11. + q.x * 3. + noise(q.xz * 1.3) * 7.) * .11 * exp(-t * .22);
    float fog = exp(-t * .028), foot = smoothstep(0., R.y * .2, c.y);
    float glow = exp(-p.x * p.x * 9.) * smoothstep(.2, .95, lit);
    dots = N < .5 ? (pow(1. - lit, 1.15) * 1.12 + ripple) * fog : (pow(lit, 1.25) * 1.05 + ripple) * fog;
    dots *= foot;
    warm = glow * foot * (N < .5 ? .5 : .75) * smoothstep(3., 14., t);
    if (N > .5) dots *= 1. - glow * .7;
  }
  vec3 col = dots > d8 ? ink : hot;
  gl_FragColor = vec4(col, 1.) * step(d8, max(dots, warm));
}`

/** Dunes under a huge sun, in one-bit dots. The sun lifts when you type, and going somewhere flies you there. */
export function Scene({ up, go }: { up: boolean; go: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const want = useRef({ up, go, paint: () => {} })
  const [flat, setFlat] = useState(false)
  useEffect(() => {
    Object.assign(want.current, { up, go })
    if (calm()) want.current.paint()
  }, [up, go])
  useEffect(() => {
    const el = ref.current
    const g = el?.getContext('webgl', { antialias: false, premultipliedAlpha: true })
    if (!el || !g) return setFlat(true)
    const prog = g.createProgram()!
    for (const [type, code] of [[g.VERTEX_SHADER, VERT], [g.FRAGMENT_SHADER, FRAG]] as const) {
      const s = g.createShader(type)!
      g.shaderSource(s, code), g.compileShader(s), g.attachShader(prog, s)
      if (!g.getShaderParameter(s, g.COMPILE_STATUS)) console.warn(g.getShaderInfoLog(s))
    }
    g.linkProgram(prog)
    if (!g.getProgramParameter(prog, g.LINK_STATUS)) return setFlat(true)
    g.useProgram(prog)
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer())
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW)
    g.enableVertexAttribArray(0), g.bindAttribLocation(prog, 0, 'a')
    g.vertexAttribPointer(g.getAttribLocation(prog, 'a'), 2, g.FLOAT, false, 0, 0)
    const at = (n: string) => g.getUniformLocation(prog, n)
    const u = { R: at('R'), M: at('M'), T: at('T'), D: at('D'), U: at('U'), N: at('N'), ink: at('ink'), hot: at('hot') }
    const probe = document.createElement('i')
    el.after(probe)
    const color = (name: string) => {
      probe.style.color = `var(${name})`
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      c.fillStyle = getComputedStyle(probe).color
      c.fillRect(0, 0, 1, 1)
      return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v / 255) as [number, number, number]
    }
    const CELL = 3
    let [frame, last, seen, z, speed, lift] = [0, 0, true, 4, 0.22, 0]
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 }
    const paint = () => {
      g.uniform1f(u.T, last / 1000), g.uniform1f(u.D, z), g.uniform1f(u.U, lift), g.uniform2f(u.M, mouse.x, mouse.y)
      g.drawArrays(g.TRIANGLES, 0, 3)
    }
    const tint = () => {
      const ink = color('--ink')
      g.uniform3f(u.ink, ...ink), g.uniform3f(u.hot, ...color('--hot')), g.uniform1f(u.N, ink[1] > 0.5 ? 1 : 0)
      paint()
    }
    const size = () => {
      el.width = Math.max(1, Math.ceil(el.clientWidth / CELL)), el.height = Math.max(1, Math.ceil(el.clientHeight / CELL))
      g.viewport(0, 0, el.width, el.height), g.uniform2f(u.R, el.width, el.height)
      paint()
    }
    want.current.paint = () => ((lift = want.current.up ? 1 : 0), paint())
    const loop = (ms: number) => {
      frame = seen ? requestAnimationFrame(loop) : 0
      const dt = Math.min(0.1, (ms - last) / 1000)
      // Spend little while nobody is doing anything, and nothing while they are elsewhere.
      if (!document.hasFocus() && !want.current.go) return
      const busy = want.current.go || Math.abs(mouse.tx - mouse.x) > 0.02 || Math.abs(+want.current.up - lift) > 0.02
      if (dt < (busy ? 0.03 : 0.065)) return
      last = ms
      speed += ((want.current.go ? 26 : 0.22) - speed) * Math.min(1, dt * 2.6)
      z += speed * dt
      lift += ((want.current.up ? 1 : 0) - lift) * Math.min(1, dt * 2.5)
      mouse.x += (mouse.tx - mouse.x) * Math.min(1, dt * 2), mouse.y += (mouse.ty - mouse.y) * Math.min(1, dt * 2)
      paint()
    }
    const move = (e: PointerEvent) => Object.assign(mouse, { tx: (e.clientX / innerWidth) * 2 - 1, ty: 1 - (e.clientY / innerHeight) * 2 })
    size(), tint()
    const ro = new ResizeObserver(size)
    ro.observe(el)
    const theme = new MutationObserver(tint)
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    const dark = matchMedia('(prefers-color-scheme: dark)')
    dark.addEventListener('change', tint)
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting && !calm()
      if (seen && !frame) frame = requestAnimationFrame(loop)
    })
    io.observe(el)
    if (!calm()) addEventListener('pointermove', move)
    return () => ((seen = false), cancelAnimationFrame(frame), ro.disconnect(), io.disconnect(), theme.disconnect(), dark.removeEventListener('change', tint), removeEventListener('pointermove', move), probe.remove())
  }, [])
  return flat ? <Dunes className="scene" sun /> : <canvas ref={ref} className="scene" aria-hidden />
}

/** Examples that type themselves, so it is plain what to write. */
export function Examples({ list }: { list: string[] }) {
  const [text, setText] = useState(list[0])
  useEffect(() => {
    if (calm() || list.length < 2) return setText(list[0])
    let [n, k, hold] = [0, list[0].length, 60]
    let back = true
    const t = setInterval(() => {
      if (document.hidden || hold-- > 0) return
      k += back ? -2 : 1
      if (back && k <= 0) (k = 0), (back = false), (n = (n + 1) % list.length)
      else if (!back && k >= list[n].length) (back = true), (hold = 60)
      setText(list[n].slice(0, Math.max(0, k)))
    }, 38)
    return () => clearInterval(t)
  }, [list.join()])
  return <span className="examples" aria-hidden>{text}</span>
}

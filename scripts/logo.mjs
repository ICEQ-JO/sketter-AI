// The logo: a sun with a skittering line cut through it, coming apart into dots. Drawn on a grid, so it is always sharp.
const B = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]
const LINE = [[-0.05, 0.66], [0.17, 0.66], [0.38, 0.3], [0.53, 0.7], [0.67, 0.52], [0.78, 0.66], [1.05, 0.66]]
const legs = LINE.slice(1).map((b, i) => [LINE[i], b])
const near = ([px, py], [[ax, ay], [bx, by]]) => {
  const [vx, vy] = [bx - ax, by - ay]
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy)))
  return Math.hypot(px - ax - t * vx, py - ay - t * vy)
}
/** 32 cells for most uses, 16 for anything under about 24 pixels. */
export function sun(n = 32) {
  const on = (x, y) => {
    const p = [(x + 0.5) / n, (y + 0.5) / n]
    if (x >= n || Math.hypot(p[0] - 0.5, p[1] - 0.5) > 0.47 || Math.min(...legs.map((l) => near(p, l))) < (n < 20 ? 0.055 : 0.052)) return false
    const [a, b] = legs.find(([a, b]) => p[0] >= a[0] && p[0] <= b[0])
    if (p[1] < a[1] + ((b[1] - a[1]) * (p[0] - a[0])) / (b[0] - a[0])) return true
    return n < 20 ? (x + y) % 2 === 0 : (0.56 - Math.max(0, p[1] - 0.66) * 1.35) * 16 > B[y % 4][x % 4]
  }
  let d = ''
  for (let y = 0; y < n; y++) for (let x = 0, s = -1; x <= n; x++) {
    if (on(x, y)) s < 0 && (s = x)
    else if (s >= 0) (d += `M${s} ${y}h${x - s}v1H${s}z`), (s = -1)
  }
  return d
}
/** bg is a color or nothing. pad is empty space around it, in cells. round is the corner, in cells. */
export const svg = ({ n = 32, color = '#ff4a1c', bg, pad = 0, round = 0 } = {}) => {
  const v = n + pad * 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${v} ${v}">${bg ? `<rect x="${-pad}" y="${-pad}" width="${v}" height="${v}" rx="${round}" fill="${bg}"/>` : ''}<path shape-rendering="crispEdges" fill="${color}" d="${sun(n)}"/></svg>\n`
}

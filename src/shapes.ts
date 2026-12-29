export type ShapeName = 'line' | 'circle' | 'ellipse' | 'triangle' | 'rectangle' | 'quad'
type P = number[]
const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1])

// Ramer-Douglas-Peucker : ne garde que les sommets marquants
function simplify(p: P[], eps: number): P[] {
  const a = p[0], b = p[p.length - 1], len = dist(a, b)
  let max = 0, at = 0
  for (let i = 1; i < p.length - 1; i++) {
    const d = len ? Math.abs((b[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (b[1] - a[1])) / len : dist(a, p[i])
    if (d > max) { max = d; at = i }
  }
  return max > eps ? [...simplify(p.slice(0, at + 1), eps).slice(0, -1), ...simplify(p.slice(at), eps)] : [a, b]
}

export function recognize(pts: P[]): { name: ShapeName; points: P[] } | null {
  if (pts.length < 5) return null
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const diag = Math.hypot(x1 - x0, y1 - y0)
  const length = pts.slice(1).reduce((s, p, i) => s + dist(p, pts[i]), 0)
  const first = pts[0], last = pts[pts.length - 1]
  if (diag < 30) return null
  if (dist(first, last) / length > 0.95) return { name: 'line', points: [first, last] }
  if (dist(first, last) > 0.2 * diag) return null

  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  // on démarre au point le plus éloigné du centre : c'est un vrai sommet
  let start = 0
  pts.forEach((p, i) => { if (dist(p, [cx, cy]) > dist(pts[start], [cx, cy])) start = i })
  const loop = [...pts.slice(start), ...pts.slice(0, start + 1)]
  const corners = simplify(loop, 0.06 * diag).slice(0, -1)
  const close = (v: P[]) => [...v, v[0]]

  if (corners.length === 3) return { name: 'triangle', points: close(corners) }
  if (corners.length === 4) {
    const straight = corners.every((a, i) => {
      const b = corners[(i + 1) % 4]
      const t = Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0])) % (Math.PI / 2)
      return Math.min(t, Math.PI / 2 - t) < 0.2
    })
    return straight
      ? { name: 'rectangle', points: close([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) }
      : { name: 'quad', points: close(corners) }
  }
  let rx = (x1 - x0) / 2, ry = (y1 - y0) / 2
  if (!rx || !ry) return null
  const error = pts.reduce((s, p) => s + Math.abs(Math.hypot((p[0] - cx) / rx, (p[1] - cy) / ry) - 1), 0) / pts.length
  if (error > 0.12) return null
  const round = Math.abs(rx - ry) / Math.max(rx, ry) < 0.15
  if (round) rx = ry = (rx + ry) / 2
  return { name: round ? 'circle' : 'ellipse', points: Array.from({ length: 73 }, (_, i) => {
    const t = (i / 72) * 2 * Math.PI
    return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)]
  }) }
}

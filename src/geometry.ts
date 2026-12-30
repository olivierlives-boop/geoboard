import type { Stroke } from './store'

export const UNIT = 32 // 1 carreau de la grille = 1 unité

/** aimante sur un sommet existant, sinon sur un point de la grille */
export function snap([x, y]: number[], strokes: Stroke[], z: number): number[] {
  let best: number[] | null = null, d = 14 / z
  for (const s of strokes) {
    if (s.kind !== 'shape') continue
    for (const p of s.anchors ?? (s.points.length <= 5 ? s.points : [])) {
      const e = Math.hypot(p[0] - x, p[1] - y)
      if (e < d) { d = e; best = p }
    }
  }
  if (best) return best
  const g = [Math.round(x / UNIT) * UNIT, Math.round(y / UNIT) * UNIT]
  return Math.hypot(g[0] - x, g[1] - y) < 12 / z ? g : [x, y]
}

// place la mesure à côté du segment, perpendiculairement
function beside(a: number[], b: number[], gap: number) {
  const dx = b[0] - a[0], dy = b[1] - a[1], r = Math.hypot(dx, dy)
  let nx = dy / r, ny = -dx / r
  if (ny > 0) { nx = -nx; ny = -ny }
  return [(a[0] + b[0]) / 2 + nx * gap, (a[1] + b[1]) / 2 + ny * gap]
}

export function figure(tool: 'segment' | 'compass', a: number[], b: number[], color: string, size: number, z: number, lang: 'fr' | 'en'): Stroke {
  const r = Math.hypot(b[0] - a[0], b[1] - a[1])
  const n = (r / UNIT).toFixed(1).replace('.0', '').replace('.', lang === 'fr' ? ',' : '.')
  const base = { kind: 'shape' as const, color, size: size / z, labelSize: 15 / z }
  if (tool === 'segment') return { ...base, points: [a, b], label: n, labelAt: beside(a, b, 16 / z) }
  const points = Array.from({ length: 73 }, (_, i) => {
    const t = (i / 72) * 2 * Math.PI
    return [a[0] + r * Math.cos(t), a[1] + r * Math.sin(t)]
  })
  return { ...base, points, anchors: [a], label: `r = ${n}`, labelAt: [a[0], a[1] - 14 / z] }
}

/** angle au sommet le plus proche du toucher, du côté où l'on a touché */
export function angleAt([x, y]: number[], strokes: Stroke[], z: number, color: string, size: number): Stroke | null {
  // côtés : segments, droites et polygones (pas les cercles ni les marques d'angle)
  const edges = edgesOf(strokes)
  let v: number[] | null = null, best = 60 / z
  for (const p of edges.flat()) {
    const d = Math.hypot(p[0] - x, p[1] - y)
    if (d < best) { best = d; v = p }
  }
  if (!v) return null
  const [vx, vy] = v, full = 2 * Math.PI
  const near = (p: number[]) => Math.hypot(p[0] - vx, p[1] - vy) < 2 / z
  const rays = edges.flatMap(([a, b]) => (near(a) ? [b] : near(b) ? [a] : []))
    .map((p) => ({ t: Math.atan2(p[1] - vy, p[0] - vx), len: Math.hypot(p[0] - vx, p[1] - vy) }))
    .sort((a, b) => a.t - b.t)
  if (rays.length < 2) return null
  const turn = (a: number, b: number) => (((b - a) % full) + full) % full
  const tap = Math.atan2(y - vy, x - vx)
  const i = rays.findIndex((r, k) => turn(r.t, tap) <= turn(r.t, rays[(k + 1) % rays.length].t))
  let from = rays[Math.max(i, 0)], to = rays[(Math.max(i, 0) + 1) % rays.length]
  let sweep = turn(from.t, to.t)
  if (sweep > Math.PI) { [from, to] = [to, from]; sweep = full - sweep }
  const deg = Math.round((sweep * 180) / Math.PI)
  if (deg < 1 || deg > 179) return null
  const R = Math.min(28 / z, from.len * 0.4, to.len * 0.4)
  const at = (t: number, r: number) => [vx + r * Math.cos(t), vy + r * Math.sin(t)]
  const base = { kind: 'shape' as const, color, size: Math.min(size, 3) / z, anchors: [] }
  if (Math.abs(deg - 90) <= 1) {
    const s = R * 0.7
    return { ...base, points: [at(from.t, s), at(from.t + sweep / 2, s * Math.SQRT2), at(to.t, s)] }
  }
  return { ...base, points: Array.from({ length: 25 }, (_, k) => at(from.t + (sweep * k) / 24, R)),
    label: `${deg}°`, labelAt: at(from.t + sweep / 2, R + 18 / z), labelSize: 15 / z }
}

/** côtés : segments, droites et polygones (pas les cercles ni les marques) */
function edgesOf(strokes: Stroke[]) {
  return strokes.filter((s) => s.kind === 'shape' && !s.anchors && s.points.length <= 5)
    .flatMap((s) => s.points.slice(1).map((b, i) => [s.points[i], b]))
}
export function edgeAt([x, y]: number[], strokes: Stroke[], z: number) {
  let found: number[][] | null = null, best = 24 / z
  for (const [a, b] of edgesOf(strokes)) {
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)))
    const d = Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy)
    if (d < best) { best = d; found = [a, b] }
  }
  return found
}
// le nom se place à l'opposé des côtés qui partent du point
function clear(p: number[], strokes: Stroke[], gap: number) {
  let x = 0, y = 0
  for (const [a, b] of edgesOf(strokes)) {
    for (const [from, to] of [[a, b], [b, a]]) {
      const len = Math.hypot(to[0] - from[0], to[1] - from[1])
      if (len && Math.hypot(from[0] - p[0], from[1] - p[1]) < 2) { x += (to[0] - from[0]) / len; y += (to[1] - from[1]) / len }
    }
  }
  const n = Math.hypot(x, y)
  return n > 0.3 ? [p[0] - (x / n) * gap, p[1] - (y / n) * gap] : [p[0] + gap * 0.7, p[1] - gap * 0.8]
}

/** point nommé avec la première lettre libre : A, B … Z, A' … */
export function namedPoint(p: number[], strokes: Stroke[], color: string, z: number): Stroke {
  const used = new Set(strokes.map((s) => s.label))
  let n = 0, name = 'A'
  while (used.has(name)) { n++; name = String.fromCharCode(65 + (n % 26)) + "'".repeat(Math.floor(n / 26)) }
  return { kind: 'shape', color, size: 3.5 / z, points: [p, p], anchors: [p], label: name,
    labelAt: clear(p, strokes, 17 / z), labelSize: 17 / z }
}
/** perpendiculaire ou parallèle à [a,b] passant par p */
export function through(kind: 'perpendicular' | 'parallel', [a, b]: number[][], p: number[], color: string, size: number, z: number): Stroke[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
  const move = (q: number[], d: number[], k: number) => [q[0] + d[0] * k, q[1] + d[1] * k]
  const line = (from: number[], to: number[]): Stroke => ({ kind: 'shape', color, size: size / z, points: [from, to] })
  if (kind === 'parallel') return [line(move(p, u, -len / 2), move(p, u, len / 2))]
  const foot = move(a, u, (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1])
  const gap = Math.hypot(p[0] - foot[0], p[1] - foot[1])
  const v = gap > 1 ? [(p[0] - foot[0]) / gap, (p[1] - foot[1]) / gap] : [u[1], -u[0]]
  const s = 14 / z
  const mark: Stroke = { kind: 'shape', color, size: Math.min(size, 3) / z, anchors: [],
    points: [move(foot, u, s), move(move(foot, u, s), v, s), move(foot, v, s)] }
  return [gap > 1 ? line(foot, move(p, v, UNIT)) : line(move(p, v, -len / 2), move(p, v, len / 2)), mark]
}

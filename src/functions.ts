import type { Stroke } from './store'
import { UNIT } from './geometry'

type F = (x: number) => number
const fns: Record<string, F> = { sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, abs: Math.abs, ln: Math.log, log: Math.log10, exp: Math.exp }

/** petit analyseur d'expressions (sans eval) : 2x+1, x^2-3, sin(x), 1/x … */
export function parse(source: string): F {
  const text = source.toLowerCase().replace(/\s/g, '').replace(/,/g, '.').replace(/²/g, '^2').replace(/−/g, '-')
  const tokens = text.match(/\d+(\.\d+)?|sqrt|sin|cos|tan|abs|exp|ln|log|pi|[xe()+\-*/^]/g) ?? []
  if (!tokens.length || tokens.join('') !== text) throw new Error('expression')
  let i = 0
  const eat = (t: string) => { if (tokens[i++] !== t) throw new Error('expression') }
  const sum = (): F => {
    let a = product()
    while (tokens[i] === '+' || tokens[i] === '-') {
      const op = tokens[i++], l = a, r = product()
      a = op === '+' ? (x) => l(x) + r(x) : (x) => l(x) - r(x)
    }
    return a
  }
  const product = (): F => {
    let a = signed()
    while (i < tokens.length && !['+', '-', ')'].includes(tokens[i])) {
      const op = tokens[i] === '*' || tokens[i] === '/' ? tokens[i++] : '*', l = a, r = signed()
      a = op === '/' ? (x) => l(x) / r(x) : (x) => l(x) * r(x)
    }
    return a
  }
  const signed = (): F => {
    if (tokens[i] === '-') { i++; const a = signed(); return (x) => -a(x) }
    const base = atom()
    if (tokens[i] !== '^') return base
    i++
    const power = signed()
    return (x) => base(x) ** power(x)
  }
  const atom = (): F => {
    const t = tokens[i++]
    if (t === 'x') return (x) => x
    if (t === 'pi') return () => Math.PI
    if (t === 'e') return () => Math.E
    if (t === '(') { const a = sum(); eat(')'); return a }
    if (t && fns[t]) { eat('('); const a = sum(); eat(')'); return (x) => fns[t](a(x)) }
    const n = Number(t)
    if (Number.isNaN(n)) throw new Error('expression')
    return () => n
  }
  const f = sum()
  if (i !== tokens.length) throw new Error('expression')
  return f
}

const X = 5, Y = 7 // étendue du repère, en unités
export function axes([cx, cy]: number[], color: string): Stroke {
  const x = Math.round(cx / UNIT) * UNIT, y = Math.round(cy / UNIT) * UNIT
  return { kind: 'axes', color, size: 1.5, points: [[x - X * UNIT, y - Y * UNIT], [x + X * UNIT, y + Y * UNIT]] }
}
/** courbe de f dans le repère ; coupée là où elle sort du cadre */
export function curve(source: string, frame: Stroke, color: string, size: number): Stroke[] {
  const f = parse(source), [[x0, y0], [x1, y1]] = frame.points, ox = (x0 + x1) / 2, oy = (y0 + y1) / 2
  const parts: number[][][] = [[]]
  let previous = 0
  for (let k = 0; k <= X * 100; k++) {
    const x = -X + k / 50, y = f(x)
    const inside = Number.isFinite(y) && Math.abs(y) <= Y
    if (!inside || Math.abs(y - previous) > Y) parts.push([]) // sortie du cadre ou saut (asymptote)
    if (inside) { parts[parts.length - 1].push([ox + x * UNIT, oy - y * UNIT]); previous = y }
  }
  const lines = parts.filter((p) => p.length > 1)
  const strokes: Stroke[] = lines.map((points) => ({ kind: 'shape', color, size, points, anchors: [] }))
  const last = strokes[strokes.length - 1]
  if (last) Object.assign(last, { label: `f(x) = ${source}`, labelAt: [ox, y0 - 14], labelSize: 15 })
  return strokes
}

const num = (v: number) => String(Math.round(v * 100) / 100 || 0).replace('.', ',')
export function equation(m: number, p: number) {
  const [a, b] = [num(m), num(p)]
  const slope = a === '0' ? '' : a === '1' ? 'x' : a === '-1' ? '-x' : `${a}x`
  if (!slope) return `y = ${b}`
  return `y = ${slope}${b === '0' ? '' : b.startsWith('-') ? ` - ${b.slice(1)}` : ` + ${b}`}`
}
/** trace y = f(x) comme une droite, limitée au cadre, avec son équation */
function line(f: F, frame: Stroke, color: string, size: number, label: string, dash: boolean): Stroke[] {
  const [[x0, y0], [x1, y1]] = frame.points, ox = (x0 + x1) / 2, oy = (y0 + y1) / 2
  const inside: number[][] = []
  for (let k = 0; k <= X * 200; k++) {
    const x = -X + k / 100, y = f(x)
    if (Math.abs(y) <= Y) inside.push([ox + x * UNIT, oy - y * UNIT])
  }
  if (inside.length < 2) throw new Error('hors cadre')
  const points = [inside[0], inside[inside.length - 1]], end = points[1]
  return [{ kind: 'shape', color, size, points, anchors: [], dash, label,
    labelAt: [Math.min(end[0], x1 - 45), Math.max(end[1] - 12, y0 + 10)], labelSize: 13 }]
}
/** « x = 2 » (verticale), « y = 1 » ou « y = x+1 » */
export function asymptote(input: string, frame: Stroke, color: string): Stroke[] {
  const found = input.toLowerCase().match(/^\s*([xy])\s*=(.+)$/)
  if (!found) throw new Error('expression')
  const [, axis, right] = found, f = parse(right)
  if (axis === 'y') return line(f, frame, color, 2, `y = ${right.trim()}`, true)
  const [[x0, y0], [x1, y1]] = frame.points, a = f(0)
  if (!(Math.abs(a) <= X) || /x/.test(right.replace(/exp/g, ''))) throw new Error('hors cadre')
  const x = (x0 + x1) / 2 + a * UNIT
  return [{ kind: 'shape', color, size: 2, points: [[x, y0], [x, y1]], anchors: [], dash: true,
    label: `x = ${num(a)}`, labelAt: [x + 24, y0 + 10], labelSize: 13 }]
}
export function tangent(source: string, at: string, frame: Stroke, color: string): Stroke[] {
  const f = parse(source), a = parse(at)(0), h = 1e-6
  const b = f(a), left = (b - f(a - h)) / h, right = (f(a + h) - b) / h
  // pas de tangente hors domaine, en un point anguleux ou si elle est verticale
  if (!(Math.abs(a) <= X && Math.abs(b) <= Y && Math.abs(right - left) < 1e-2 * (1 + Math.abs(left)))) throw new Error('tangente')
  const m = (f(a + h) - f(a - h)) / (2 * h), p = b - m * a
  const [[x0, y0], [x1, y1]] = frame.points
  const dot = [(x0 + x1) / 2 + a * UNIT, (y0 + y1) / 2 - b * UNIT]
  const [drawn] = line((x) => m * x + p, frame, color, 2, equation(m, p), false)
  drawn.labelAt = [Math.min(dot[0] + 35, x1 - 45), Math.min(dot[1] + 22, y1 - 10)] // près du point de contact
  return [drawn,
    { kind: 'shape', color, size: 4, points: [dot, dot], anchors: [dot] }]
}

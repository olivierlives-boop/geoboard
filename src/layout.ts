import type { Stroke } from './store'

export const LINE = 1.6 // interligne, en hauteurs de texte

/** place un texte transcrit : même taille, même marge, lignes régulières, alinéa conservé */
export function place(text: string, [x0, y0, , y1]: number[], written: Stroke[], base: number, width: (t: string, size: number) => number) {
  const lines = written.filter((s) => s.auto)
  const cy = (y0 + y1) / 2
  if (!lines.length) return { x: x0, y: cy, size: base }
  const near = lines.reduce((a, b) => (Math.abs(b.points[0][1] - cy) < Math.abs(a.points[0][1] - cy) ? b : a))
  const size = near.size, [nx, ny] = near.points[0], step = size * LINE
  const row = Math.round((cy - ny) / step), y = ny + row * step
  // même ligne : à la suite de ce qui s'y trouve déjà
  const same = lines.filter((s) => Math.abs(s.points[0][1] - y) < step / 2)
  const end = Math.max(...same.map((s) => s.points[0][0] + width(s.text!, s.size)))
  if (same.length && x0 > Math.min(...same.map((s) => s.points[0][0]))) {
    return { x: end + (/^[,.]/.test(text) ? 0 : size * 0.3), y, size }
  }
  const margin = Math.min(...lines.map((s) => s.points[0][0])), shift = x0 - margin
  // petit écart : aligné sur la marge ; écart moyen : alinéa ; sinon on respecte la position
  const x = Math.abs(shift) < size * 1.5 || Math.abs(x0 - nx) < size ? margin : shift > 0 && shift < size * 5 ? margin + size * 2 : x0
  return { x, y, size }
}

/** écriture mathématique pour le texte saisi : x^2 → x², sqrt → √, Delta → Δ … */
export function pretty(t: string) {
  if (!/[=^]|<=|>=|sqrt/.test(t)) return t
  const sup: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', n: 'ⁿ', '-': '⁻' }
  return t.replace(/\^(-?\d+|n)/g, (_, e: string) => [...e].map((c) => sup[c]).join(''))
    .replace(/sqrt/g, '√').replace(/\bdelta\b/gi, 'Δ').replace(/\bpi\b/g, 'π')
    .replace(/<=/g, '≤').replace(/>=/g, '≥').replace(/!=/g, '≠').replace(/\+-/g, '±').replace(/->/g, '→').replace(/\*/g, '×')
}

import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { getStroke } from 'perfect-freehand'
import { useBoard, type Stroke } from './store'

export let loaded = 0 // change quand une image finit de charger
const images = new Map<string, HTMLImageElement>()
function picture(src: string) {
  let img = images.get(src)
  if (!img) { img = new Image(); img.onload = () => { loaded++; useBoard.setState({}) }; img.src = src; images.set(src, img) }
  return img
}

const cache = new WeakMap<Stroke, Path2D>()
function outlineOf(s: Stroke) {
  const hi = s.kind === 'highlighter'
  const outline = getStroke(s.points, { size: hi ? s.size * 5 : s.size, thinning: hi ? 0 : 0.55, smoothing: 0.6, streamline: 0.4, last: true })
  return outline
}
function path(s: Stroke) {
  const outline = outlineOf(s), p = new Path2D()
  outline.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)))
  p.closePath()
  return p
}
export const font = (px: number) => `${px}px system-ui, sans-serif`
const textWidth = (s: Stroke) => (s.text?.length ?? 0) * s.size * 0.55
export function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, live = false) {
  if (s.kind === 'image') {
    const img = picture(s.src!), [[x0, y0], [x1, y1]] = s.points
    if (img.complete && img.naturalWidth) ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0)
    return
  }
  if (s.kind === 'text') {
    ctx.fillStyle = s.color; ctx.font = font(s.size); ctx.textBaseline = 'middle'
    ctx.fillText(s.text ?? '', s.points[0][0], s.points[0][1])
    return
  }
  if (s.kind === 'axes') {
    const [[x0, y0], [x1, y1]] = s.points, ox = (x0 + x1) / 2, oy = (y0 + y1) / 2
    ctx.strokeStyle = ctx.fillStyle = s.color; ctx.lineWidth = s.size; ctx.font = font(11)
    ctx.beginPath()
    ctx.moveTo(x0, oy); ctx.lineTo(x1, oy); ctx.lineTo(x1 - 7, oy - 4); ctx.moveTo(x1, oy); ctx.lineTo(x1 - 7, oy + 4)
    ctx.moveTo(ox, y1); ctx.lineTo(ox, y0); ctx.lineTo(ox - 4, y0 + 7); ctx.moveTo(ox, y0); ctx.lineTo(ox + 4, y0 + 7)
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'
    for (let x = x0 + 32, n = -(x1 - x0) / 64 + 1; x < x1; x += 32, n++) if (n) { ctx.moveTo(x, oy - 3); ctx.lineTo(x, oy + 3); ctx.fillText(String(n), x, oy + 5) }
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle'
    for (let y = y1 - 32, n = -(y1 - y0) / 64 + 1; y > y0; y -= 32, n++) if (n) { ctx.moveTo(ox - 3, y); ctx.lineTo(ox + 3, y); ctx.fillText(String(n), ox - 6, y) }
    ctx.fillText('0', ox - 5, oy + 10)
    ctx.stroke(); ctx.textAlign = 'start'
    return
  }
  if (s.kind === 'shape') {
    ctx.strokeStyle = s.color; ctx.lineWidth = s.size; ctx.lineCap = ctx.lineJoin = 'round'
    ctx.setLineDash(s.dash ? [8, 7] : [])
    ctx.beginPath()
    s.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = s.color
    for (const [x, y] of s.anchors ?? []) { ctx.beginPath(); ctx.arc(x, y, s.size, 0, 7); ctx.fill() }
    if (s.label && s.labelAt) {
      ctx.font = font(s.labelSize!); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.fillText(s.label, s.labelAt[0], s.labelAt[1]); ctx.textAlign = 'start'
    }
    return
  }
  let p = live ? undefined : cache.get(s)
  if (!p) { p = path(s); if (!live) cache.set(s, p) }
  ctx.globalAlpha = s.kind === 'highlighter' ? 0.35 : 1
  ctx.fillStyle = s.color
  ctx.fill(p)
  ctx.globalAlpha = 1
}
/** true si le point touche le trait (gomme par trait entier) */
export function hits(s: Stroke, x: number, y: number, r: number) {
  if (s.kind === 'text') {
    const [tx, ty] = s.points[0]
    return x >= tx - r && x <= tx + textWidth(s) + r && Math.abs(y - ty) <= s.size / 2 + r
  }
  if (s.kind === 'image') return false
  if (s.kind === 'axes') {
    const [[x0, y0], [x1, y1]] = s.points
    return x >= x0 && x <= x1 && y >= y0 && y <= y1 && (Math.abs(x - (x0 + x1) / 2) <= r || Math.abs(y - (y0 + y1) / 2) <= r)
  }
  const reach = r + (s.kind === 'highlighter' ? s.size * 2.5 : s.size / 2)
  return s.points.some(([ax, ay], i) => {
    const [bx, by] = s.points[i + 1] ?? [ax, ay]
    const dx = bx - ax, dy = by - ay
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
    return Math.hypot(x - ax - t * dx, y - ay - t * dy) <= reach
  })
}
export async function render(strokes: Stroke[]) {
  if (!strokes.length) return null
  await Promise.all(strokes.filter((k) => k.kind === 'image').map((k) => picture(k.src!).decode()))
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const s of strokes) for (const [x, y] of s.kind === 'text'
    ? [[s.points[0][0], s.points[0][1] - s.size], [s.points[0][0] + textWidth(s), s.points[0][1] + s.size]] : s.points) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y)
  }
  const m = 60, w = x1 - x0 + 2 * m, h = y1 - y0 + 2 * m
  const k = Math.min(2, 4096 / Math.max(w, h))
  const c = document.createElement('canvas'); c.width = w * k; c.height = h * k
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height)
  ctx.scale(k, k); ctx.translate(m - x0, m - y0)
  strokes.forEach((s) => drawStroke(ctx, s))
  return c
}
export function download(blob: Blob, name: string) {
  if (Capacitor.isNativePlatform()) return void share(blob, name).catch((e) => {
    if (!/cancel/i.test(String(e?.message))) window.alert(`Export impossible : ${e?.message ?? e}`)
  })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
// dans l'application Android : on enregistre le fichier puis on ouvre le menu de partage
async function share(blob: Blob, name: string) {
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
  const { uri } = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache })
  await Share.share({ title: name, files: [uri] })
}
export async function exportPNG(strokes: Stroke[]) {
  const c = await render(strokes)
  c?.toBlob((b) => b && download(b, 'geoboard.png'))
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const list = (p: number[][]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
export function exportSVG(strokes: Stroke[]) {
  if (!strokes.length) return
  const all = strokes.flatMap((s) => s.kind === 'text'
    ? [[s.points[0][0], s.points[0][1] - s.size], [s.points[0][0] + textWidth(s), s.points[0][1] + s.size]] : s.points)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of all) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
  const m = 60, box = [x0 - m, y0 - m, x1 - x0 + 2 * m, y1 - y0 + 2 * m]
  const body = strokes.map((s) => {
    const [[x, y], end] = s.points
    if (s.kind === 'image') return `<image href="${esc(s.src!)}" x="${x}" y="${y}" width="${end[0] - x}" height="${end[1] - y}"/>`
    if (s.kind === 'text') return `<text x="${x}" y="${y}" font-family="system-ui,sans-serif" font-size="${s.size}" dominant-baseline="middle" fill="${s.color}" xml:space="preserve">${esc(s.text ?? '')}</text>`
    if (s.kind === 'axes') {
      const ox = (x + end[0]) / 2, oy = (y + end[1]) / 2
      const nums = []
      for (let i = x + 32, n = -(end[0] - x) / 64 + 1; i < end[0]; i += 32, n++) if (n) nums.push(`<text x="${i}" y="${oy + 14}" text-anchor="middle">${n}</text>`)
      for (let i = end[1] - 32, n = -(end[1] - y) / 64 + 1; i > y; i -= 32, n++) if (n) nums.push(`<text x="${ox - 6}" y="${i + 4}" text-anchor="end">${n}</text>`)
      return `<path d="M${x} ${oy}H${end[0]}M${ox} ${end[1]}V${y}" stroke="${s.color}" stroke-width="${s.size}"/><g font-size="11" font-family="system-ui,sans-serif" fill="${s.color}">${nums.join('')}</g>`
    }
    if (s.kind === 'shape') return `<polyline points="${list(s.points)}" fill="none" stroke="${s.color}" stroke-width="${s.size}" stroke-linecap="round" stroke-linejoin="round"${s.dash ? ' stroke-dasharray="8 7"' : ''}/>` + (s.anchors ?? []).map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="${s.size}" fill="${s.color}"/>`).join('')
      + (s.label && s.labelAt ? `<text x="${s.labelAt[0]}" y="${s.labelAt[1]}" font-family="system-ui,sans-serif" font-size="${s.labelSize}" text-anchor="middle" dominant-baseline="middle" fill="${s.color}">${esc(s.label)}</text>` : '')
    return `<polygon points="${list(outlineOf(s))}" fill="${s.color}" fill-opacity="${s.kind === 'highlighter' ? 0.35 : 1}"/>`
  })
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}" width="${box[2]}" height="${box[3]}"><rect x="${box[0]}" y="${box[1]}" width="100%" height="100%" fill="#fff"/>${body.join('')}</svg>`
  download(new Blob([svg], { type: 'image/svg+xml' }), 'geoboard.svg')
}

import { useEffect, useRef } from 'react'
import { useBoard, visible, type Stroke } from './store'
import { drawStroke, hits, loaded } from './draw'
import { snap, figure, angleAt, edgeAt, namedPoint, through } from './geometry'
import { recognize } from './shapes'

export const view = { x: 0, y: 0, z: 1 }

export default function Board() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!, ctx = c.getContext('2d')!
    const pointers = new Map<number, { x: number; y: number }>()
    let live: Stroke | null = null, before: Stroke[] | null = null, drawer = -1, frame = 0, penSeen = false
    let drag: { id: Stroke; x: number; y: number; resize: boolean } | null = null
    const layer = document.createElement('canvas'), back = layer.getContext('2d')!
    let downAt = { x: 0, y: 0 }
    let origin: number[] | null = null
    let fade = 0
    let cached: Stroke[] | null = null, stamp = ''

    // le tableau validé est mis en cache : pendant un tracé, seul le trait en cours est redessiné
    const paint = () => {
      frame = 0
      const d = devicePixelRatio, { laser, strokes, selected, tool, reference, hidden, page } = useBoard.getState()
      const key = [view.x, view.y, view.z, c.width, c.height, d, loaded, `h${hidden}`, `p${page}`].join()
      if (strokes !== cached || key !== stamp) {
        cached = strokes; stamp = key
        layer.width = c.width; layer.height = c.height
        back.setTransform(d, 0, 0, d, 0, 0)
        const step = 32 * view.z
        if (step > 10) {
          back.fillStyle = '#b8c4d4'
          for (let x = view.x % step; x < c.clientWidth; x += step)
            for (let y = view.y % step; y < c.clientHeight; y += step) back.fillRect(x, y, 1.5, 1.5)
        }
        back.translate(view.x, view.y); back.scale(view.z, view.z)
        visible(strokes, hidden).forEach((s) => drawStroke(back, s))
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height); ctx.drawImage(layer, 0, 0)
      ctx.setTransform(d * view.z, 0, 0, d * view.z, d * view.x, d * view.y)
      if (live) drawStroke(ctx, live, true)
      if (laser) {
        // halo puis point rouge, de taille constante à l'écran
        for (const [r, color] of [[18, 'rgba(229,32,59,.25)'], [7, '#e5203b']] as const) {
          ctx.fillStyle = color; ctx.beginPath(); ctx.arc(laser[0], laser[1], r / view.z, 0, 7); ctx.fill()
        }
      }
      if (reference) {
        ctx.strokeStyle = '#f4b400'; ctx.lineWidth = 6 / view.z
        ctx.beginPath(); ctx.moveTo(reference[0][0], reference[0][1]); ctx.lineTo(reference[1][0], reference[1][1]); ctx.stroke()
      }
      if (tool === 'select' && selected && strokes.includes(selected)) {
        const [[x0, y0], [x1, y1]] = selected.points
        ctx.strokeStyle = ctx.fillStyle = '#2456e6'; ctx.lineWidth = 2 / view.z
        ctx.strokeRect(x0, y0, x1 - x0, y1 - y0)
        ctx.beginPath(); ctx.arc(x1, y1, 11 / view.z, 0, 7); ctx.fill()
      }
    }
    const shown = () => visible(useBoard.getState().strokes, useBoard.getState().hidden)
    const redraw = () => { frame ||= requestAnimationFrame(paint) }
    const resize = () => { c.width = c.clientWidth * devicePixelRatio; c.height = c.clientHeight * devicePixelRatio; redraw() }
    const world = (e: PointerEvent) => [(e.offsetX - view.x) / view.z, (e.offsetY - view.y) / view.z, e.pointerType === 'pen' ? e.pressure : 0.5]
    const zoomAt = (px: number, py: number, f: number) => {
      const z = Math.min(8, Math.max(0.1, view.z * f))
      view.x = px - (px - view.x) * (z / view.z); view.y = py - (py - view.y) * (z / view.z); view.z = z; redraw()
    }
    const erase = (e: PointerEvent) => {
      const [x, y] = world(e), { strokes } = useBoard.getState()
      const { layer, page } = useBoard.getState() // la gomme n'agit que sur le calque actif
      const next = strokes.filter((s) => (s.layer ?? 0) !== layer || (s.page ?? 0) !== page || !hits(s, x, y, 12 / view.z))
      if (next.length !== strokes.length) useBoard.setState({ strokes: next })
    }
    const finish = () => {
      const s = useBoard.getState()
      if (live) {
        s.commit([...s.strokes, live])
        const found = s.shapeMode && live.kind === 'pen' ? recognize(live.points) : null
        s.set({ suggestion: found && { original: live, name: found.name,
          shape: { ...live, kind: 'shape', points: found.points } } })
      }
      if (before && before !== s.strokes) s.commit(s.strokes, before)
      if (s.tool === 'laser') fade = window.setTimeout(() => useBoard.setState({ laser: null }), 1200)
      live = null; before = null; drag = null; origin = null; drawer = -1; redraw()
    }
    const down = (e: PointerEvent) => {
      c.setPointerCapture(e.pointerId)
      downAt = { x: e.offsetX, y: e.offsetY }
      pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY })
      if (e.pointerType === 'pen') penSeen = true
      // deux doigts : on abandonne le trait et on zoome
      if (pointers.size > 1) {
        if (e.pointerType === 'touch') { live = null; drag = null; origin = null; useBoard.setState({ laser: null }); if (before) useBoard.setState({ strokes: before }); before = null; drawer = -1; redraw() }
        return
      }
      const { tool, color, size, strokes } = useBoard.getState()
      // rejet de la paume : après un stylet, le doigt déplace seulement
      if (tool === 'hand' || e.button === 1 || (penSeen && e.pointerType === 'touch')) return
      if (['text', 'angle', 'point', 'midpoint', 'perpendicular', 'parallel'].includes(tool)) return
      drawer = e.pointerId
      if (tool === 'laser') { clearTimeout(fade); useBoard.setState({ laser: world(e).slice(0, 2) }); return }
      if (tool === 'select') {
        const [x, y] = world(e), { selected } = useBoard.getState()
        const corner = selected && strokes.includes(selected) && Math.hypot(x - selected.points[1][0], y - selected.points[1][1]) < 22 / view.z
        const target = corner ? selected : shown().reverse().find((s) => s.kind === 'image'
          && x >= s.points[0][0] && x <= s.points[1][0] && y >= s.points[0][1] && y <= s.points[1][1]) ?? null
        useBoard.setState({ selected: target })
        if (!target) { drawer = -1; return } // hors image : on déplace le tableau
        before = strokes; drag = { id: target, x, y, resize: !!corner }
        return
      }
      if (tool === 'segment' || tool === 'compass') { origin = snap(world(e), shown(), view.z); return }
      if (tool === 'eraser') { before = strokes; erase(e) }
      else { live = { kind: tool as 'pen' | 'highlighter', color, size: size / view.z, points: [world(e)] }; redraw() }
    }
    const move = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId)
      if (!prev) return
      const now = { x: e.offsetX, y: e.offsetY }
      if (e.pointerId === drawer) {
        if (useBoard.getState().tool === 'laser') useBoard.setState({ laser: world(e).slice(0, 2) })
        else if (origin) {
          const { tool, color, size, strokes, lang } = useBoard.getState(), end = snap(world(e), shown(), view.z)
          live = Math.hypot(end[0] - origin[0], end[1] - origin[1]) > 8 / view.z
            ? figure(tool as 'segment' | 'compass', origin, end, color, size, view.z, lang) : null
          redraw()
        }
        else if (live) { for (const ev of e.getCoalescedEvents?.() ?? [e]) live.points.push(world(ev)); redraw() }
        else if (drag) {
          const [x, y] = world(e), [a, b] = drag.id.points, w = b[0] - a[0], h = b[1] - a[1]
          const dx = x - drag.x, dy = y - drag.y
          const k = Math.max(40 / w, (w + dx) / w)
          const next: Stroke = { ...drag.id, points: drag.resize ? [a, [a[0] + w * k, a[1] + h * k]] : [[a[0] + dx, a[1] + dy], [b[0] + dx, b[1] + dy]] }
          const { selected } = useBoard.getState()
          if (dx || dy) useBoard.setState({ strokes: useBoard.getState().strokes.map((s) => (s === selected ? next : s)), selected: next })
        }
        else erase(e)
      } else if (drawer === -1) {
        const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1]
        if (!other) { view.x += now.x - prev.x; view.y += now.y - prev.y; redraw() }
        else {
          view.x += (now.x - prev.x) / 2; view.y += (now.y - prev.y) / 2
          const old = Math.hypot(prev.x - other.x, prev.y - other.y)
          if (old) zoomAt((now.x + other.x) / 2, (now.y + other.y) / 2, Math.hypot(now.x - other.x, now.y - other.y) / old)
        }
      }
      pointers.set(e.pointerId, now)
    }
    const up = (e: PointerEvent) => {
      const tap = pointers.size === 1 && pointers.has(e.pointerId) && e.type === 'pointerup' && e.button === 0
        && Math.hypot(e.offsetX - downAt.x, e.offsetY - downAt.y) < 10
      pointers.delete(e.pointerId)
      if (e.pointerId === drawer) return finish()
      const s = useBoard.getState()
      if (tap && s.tool === 'angle') {
        const mark = angleAt(world(e), shown(), view.z, s.color, s.size)
        if (mark) s.commit([...s.strokes, mark])
      }
      if (tap) {
        const p = world(e), add = (...k: Stroke[]) => s.commit([...s.strokes, ...k])
        if (s.tool === 'point') add(namedPoint(snap(p, shown(), view.z), shown(), s.color, view.z))
        if (s.tool === 'midpoint') {
          const edge = edgeAt(p, shown(), view.z)
          if (edge) add(namedPoint([(edge[0][0] + edge[1][0]) / 2, (edge[0][1] + edge[1][1]) / 2], shown(), s.color, view.z))
        }
        if (s.tool === 'perpendicular' || s.tool === 'parallel') {
          if (!s.reference) s.set({ reference: edgeAt(p, shown(), view.z) })
          else { add(...through(s.tool, s.reference, snap(p, shown(), view.z), s.color, s.size, view.z)); s.set({ reference: null }) }
        }
      }
      if (tap && s.tool === 'text') {
        const px = 12 + s.size * 3, [x, y] = world(e)
        s.set({ editing: { x, y, left: e.offsetX, top: e.offsetY, px, size: px / view.z, color: s.color } })
      }
    }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      if (e.ctrlKey) zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.01))
      else { view.x -= e.deltaX; view.y -= e.deltaY; redraw() }
    }
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement && e.target.type === 'text') return
      if (!(e.ctrlKey || e.metaKey) || drawer !== -1 || e.key.toLowerCase() !== 'z') return
      e.preventDefault(); useBoard.getState()[e.shiftKey ? 'redo' : 'undo']()
    }
    c.addEventListener('pointerdown', down); c.addEventListener('pointermove', move)
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up)
    c.addEventListener('wheel', wheel, { passive: false })
    addEventListener('keydown', key); addEventListener('resize', resize)
    const unsubscribe = useBoard.subscribe(redraw)
    resize()
    return () => { unsubscribe(); removeEventListener('keydown', key); removeEventListener('resize', resize) }
  }, [])
  return <canvas ref={ref} />
}

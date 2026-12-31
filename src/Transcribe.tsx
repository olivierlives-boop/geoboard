import { useEffect, useRef, useState } from 'react'
import { DigitalInkRecognition } from '@capacitor-mlkit/digital-ink-recognition'
import { place } from './layout'
import { font } from './draw'
import { view } from './Board'
import { useBoard, visible, type Stroke } from './store'

const languageTag = 'fr-FR'

/** regroupe les traits au stylo, puis propose leur transcription après une pause */
export default function Transcribe() {
  const { inkMode, strokes, page, set, commit } = useBoard()
  const seen = useRef(new Set<Stroke>())
  const [found, setFound] = useState<{ choices: string[]; group: Stroke[] } | null>(null)
  const [status, setStatus] = useState('')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!inkMode) return
    seen.current = new Set(useBoard.getState().strokes) // ce qui existe déjà n'est pas transcrit
    setFound(null)
    setStatus('Préparation du français (Internet requis la première fois)…')
    DigitalInkRecognition.getDownloadedModels()
      .then(({ languageTags }) => languageTags.includes(languageTag) ? undefined : DigitalInkRecognition.downloadModel({ languageTag }))
      .then(() => { setReady(true); setStatus('') })
      .catch((e) => setStatus(`Modèle indisponible : ${e?.message ?? e}`))
  }, [inkMode, page])

  useEffect(() => {
    setFound(null)
    if (!inkMode || !ready) return
    const group = visible(strokes, useBoard.getState().hidden).filter((s) => s.kind === 'pen' && !seen.current.has(s))
    if (!group.length) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const [x0, y0, x1, y1] = box(group)
        const { candidates } = await DigitalInkRecognition.recognize({
          languageTag, maxResultCount: 3,
          preContext: visible(strokes, useBoard.getState().hidden).filter((s) => s.auto).slice(-1)[0]?.text?.slice(-20) ?? '',
          strokes: group.map((s) => ({ points: s.points.map(([x, y]) => ({ x: x - x0, y: y - y0 })) })),
          writingArea: { width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) },
        })
        if (!cancelled && candidates[0]) setFound({ choices: candidates.slice(0, 3).map((c) => c.text), group })
      } catch (e) { setStatus(`Reconnaissance impossible : ${(e as Error).message}`) }
    }, 1200)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [strokes, inkMode, ready])

  if (!inkMode) return null
  const done = () => { found?.group.forEach((s) => seen.current.add(s)); setFound(null) }
  const replace = (text: string) => {
    const { group } = found!
    const ctx = document.createElement('canvas').getContext('2d')!
    const width = (t: string, size: number) => { ctx.font = font(size); return ctx.measureText(t).width }
    const { x, y, size } = place(text, box(group), visible(strokes, useBoard.getState().hidden), 22 / view.z, width)
    const typed: Stroke = { kind: 'text', auto: true, text, color: group[0].color, size, points: [[x, y]], layer: group[0].layer, page: group[0].page }
    done(); set({ suggestion: null })
    commit([...strokes.filter((s) => !group.includes(s)), typed])
  }
  if (status) return <aside>{status}</aside>
  if (!found) return null
  return <aside>{found.choices.map((c) => <button key={c} onClick={() => replace(c)}>{c}</button>)}<button onClick={done}>Garder mon écriture</button></aside>
}

function box(group: Stroke[]) {
  const xs = group.flatMap((s) => s.points.map((p) => p[0])), ys = group.flatMap((s) => s.points.map((p) => p[1]))
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

import { useEffect, useRef, useState } from 'react'
import { DigitalInkRecognition } from '@capacitor-mlkit/digital-ink-recognition'
import { useBoard, visible, type Stroke } from './store'

const languageTag = 'fr-FR'

/** regroupe les traits au stylo, puis propose leur transcription après une pause */
export default function Transcribe() {
  const { inkMode, strokes, page, set, commit } = useBoard()
  const seen = useRef(new Set<Stroke>())
  const [found, setFound] = useState<{ text: string; group: Stroke[] } | null>(null)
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
          languageTag, maxResultCount: 1,
          strokes: group.map((s) => ({ points: s.points.map(([x, y]) => ({ x: x - x0, y: y - y0 })) })),
          writingArea: { width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) },
        })
        if (!cancelled && candidates[0]) setFound({ text: candidates[0].text, group })
      } catch (e) { setStatus(`Reconnaissance impossible : ${(e as Error).message}`) }
    }, 1200)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [strokes, inkMode, ready])

  if (!inkMode) return null
  const done = () => { found?.group.forEach((s) => seen.current.add(s)); setFound(null) }
  const replace = () => {
    const { text, group } = found!, [x0, y0, x1, y1] = box(group)
    const size = Math.min(Math.max((y1 - y0) * 0.75, 14), ((x1 - x0) / Math.max(1, text.length)) * 2.2)
    const typed: Stroke = { kind: 'text', text, color: group[0].color, size, points: [[x0, (y0 + y1) / 2]], layer: group[0].layer, page: group[0].page }
    done(); set({ suggestion: null })
    commit([...strokes.filter((s) => !group.includes(s)), typed])
  }
  if (status) return <aside>{status}</aside>
  if (!found) return null
  return <aside><span>« {found.text} »</span><button onClick={replace}>Remplacer</button><button onClick={done}>Garder</button></aside>
}

function box(group: Stroke[]) {
  const xs = group.flatMap((s) => s.points.map((p) => p[0])), ys = group.flatMap((s) => s.points.map((p) => p[1]))
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

import { useEffect, useRef, useState } from 'react'
import { useBoard, visible, type Stroke } from './store'
import { download } from './draw'
import { view } from './Board'

type Point = { t: number; p: number[] | null }
type Frame = { t: number; page: number; ids: number[] }
export type Lesson = { geoboard: 1; duration: number; audio: string; strokes: Stroke[]; frames: Frame[]; pointer?: Point[] }

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const dataUrl = (blob: Blob) => new Promise<string>((ok, ko) => {
  const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => ko(r.error); r.readAsDataURL(blob)
})

export async function openLesson(file: File): Promise<Lesson> {
  const l = JSON.parse(await file.text()) as Lesson
  if (l.geoboard !== 1 || !Array.isArray(l.frames) || !l.audio?.startsWith('data:audio')
    || l.strokes.some((s) => s.src && !s.src.startsWith('data:image'))) throw new Error('lesson')
  return l
}

/** enregistre la voix et chaque état visible du tableau */
export function Recorder({ onStop }: { onStop: () => void }) {
  const [seconds, setSeconds] = useState(0)
  const [ready, setReady] = useState(false)
  const stop = useRef<() => void>(onStop)
  useEffect(() => {
    let cancelled = false, cleanup = () => {}
    navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
      const release = () => stream.getTracks().forEach((t) => t.stop())
      if (cancelled) return release()
      const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 24000 })
      const chunks: Blob[] = [], ids = new Map<Stroke, number>(), frames: Frame[] = [], pointer: Point[] = [], start = Date.now()
      const elapsed = () => (Date.now() - start) / 1000
      const capture = () => {
        const s = useBoard.getState()
        // positions du pointeur, au plus 20 par seconde
        const before = pointer[pointer.length - 1], t = elapsed()
        if (s.laser ? !before?.p || (t - before.t >= 0.05 && s.laser.join() !== before.p.join()) : !!before?.p) pointer.push({ t, p: s.laser })
        const next = visible(s.strokes, s.hidden).map((k) => {
          if (!ids.has(k)) ids.set(k, ids.size)
          return ids.get(k)!
        })
        const last = frames[frames.length - 1]
        if (!last || last.page !== s.page || last.ids.join() !== next.join()) frames.push({ t: elapsed(), page: s.page, ids: next })
      }
      const unsubscribe = useBoard.subscribe(capture)
      const timer = setInterval(() => setSeconds(elapsed()), 500)
      cleanup = () => { unsubscribe(); clearInterval(timer); release() }
      recorder.ondataavailable = (e) => chunks.push(e.data)
      recorder.onstop = async () => {
        const duration = elapsed()
        cleanup()
        try {
          const audio = await dataUrl(new Blob(chunks, { type: recorder.mimeType }))
          const lesson: Lesson = { geoboard: 1, duration, audio, strokes: [...ids.keys()], frames, pointer }
          download(new Blob([JSON.stringify(lesson)], { type: 'application/json' }), `cours-${new Date().toISOString().slice(0, 16).replace(/:/g, 'h')}.json`)
        } catch { window.alert('Impossible d’enregistrer le cours.') }
        onStop()
      }
      capture(); recorder.start(1000); setReady(true)
      stop.current = () => recorder.stop()
    }).catch(() => { window.alert('Micro inaccessible : autorisez-le pour GéoBoard.'); onStop() })
    return () => { cancelled = true; cleanup() }
  }, [])
  return <button className="rec" onClick={() => stop.current()}>{ready ? `● ${clock(seconds)} Terminer` : 'Micro… Annuler'}</button>
}

/** rejoue un cours sans toucher au tableau de l'élève */
export function Player({ lesson, onClose }: { lesson: Lesson; onClose: () => void }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const shown = useRef<Frame | null>(null)
  const show = (t: number) => {
    setTime(t)
    let p: number[] | null = null
    for (const k of lesson.pointer ?? []) { if (k.t > t) break; p = k.p }
    if (p !== useBoard.getState().laser) useBoard.setState({ laser: p })
    const frame = [...lesson.frames].reverse().find((f) => f.t <= t) ?? lesson.frames[0]
    if (!frame || frame === shown.current) return
    shown.current = frame
    useBoard.setState({ strokes: frame.ids.map((i) => ({ ...lesson.strokes[i], page: 0 })), page: 0, hidden: [], past: [], future: [], selected: null, suggestion: null, editing: null })
  }
  useEffect(() => {
    const { strokes, page, pages, hidden, past, future } = useBoard.getState()
    const before = { ...view }
    // cadrage : tout le cours doit tenir sur l'écran de l'élève
    const all = [...lesson.strokes.flatMap((s) => s.points), ...(lesson.pointer ?? []).flatMap((k) => (k.p ? [k.p] : []))]
    if (all.length) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
      for (const [x, y] of all) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
      view.z = Math.min(1.5, (innerWidth - 32) / (x1 - x0 + 40), (innerHeight - 160) / (y1 - y0 + 40))
      view.x = innerWidth / 2 - ((x0 + x1) / 2) * view.z
      view.y = (innerHeight - 100) / 2 - ((y0 + y1) / 2) * view.z
    }
    show(0)
    return () => {
      Object.assign(view, before)
      useBoard.setState({ laser: null, strokes: [...strokes], page, pages, hidden, past, future })
    }
  }, [])
  // pendant la lecture, suivi image par image pour un pointeur fluide
  useEffect(() => {
    if (!playing) return
    let frame = requestAnimationFrame(function follow() { show(audio.current!.currentTime); frame = requestAnimationFrame(follow) })
    return () => cancelAnimationFrame(frame)
  }, [playing])
  const toggle = () => { const a = audio.current!; if (a.paused) a.play().catch(() => window.alert('Ce navigateur ne peut pas lire le son.')); else a.pause() }
  return <div className="player">
    <audio ref={audio} src={lesson.audio} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTimeUpdate={(e) => show(e.currentTarget.currentTime)} />
    <div className="controls">
      <button onClick={toggle} aria-label={playing ? 'Pause' : 'Lecture'}>{playing ? '❚❚' : '▶'}</button>
      <input type="range" min="0" max={lesson.duration} step="0.1" value={time} aria-label="Position"
        onChange={(e) => { audio.current!.currentTime = +e.target.value; show(+e.target.value) }} />
      <span>{clock(time)} / {clock(lesson.duration)}</span>
      <button onClick={onClose} aria-label="Fermer">✕</button>
    </div>
  </div>
}

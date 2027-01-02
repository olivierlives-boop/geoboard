import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import Board from './Board'
import { useBoard, visible, load, type Tool } from './store'
import { exportPNG, exportSVG, font } from './draw'
import { importFile, exportPDF } from './files'
import { axes, curve, tangent, asymptote } from './functions'
import { view } from './Board'
import { Capacitor } from '@capacitor/core'
import Transcribe from './Transcribe'
import { pretty } from './layout'
import { Recorder, Player, openLesson, type Lesson } from './Lesson'
import Live, { type LiveRole } from './Live'
import './style.css'

const T = {
  fr: { pen: 'Stylo', highlighter: 'Surligneur', eraser: 'Gomme', hand: 'Déplacer', undo: 'Annuler', redo: 'Rétablir', png: 'Exporter PNG', clear: 'Effacer la page', size: 'Épaisseur', select: 'Déplacer', color: 'Couleur et épaisseur', geometry: 'Géométrie', axes: 'Repère', fn: 'Courbe f(x)', tan: 'Tangente', asy: 'Asymptote', first: 'Tracez d’abord une courbe f(x).', askTan: 'Tangente au point d’abscisse :', askAsy: 'Équation (x = 2, y = 1 ou y = x+1) :', noTan: 'Pas de tangente traçable en ce point (hors domaine, hors cadre, point anguleux ou tangente verticale).', badAsy: 'Équation non reconnue ou droite hors du repère.', badFn: 'Expression non reconnue. Exemples : 2x+1, x^2-3, sin(x), 1/x', prev: 'Page précédente', next: 'Page suivante', add: 'Nouvelle page', layer: 'Calque', show: 'Afficher', hide: 'Masquer', segment: 'Segment', compass: 'Compas', angle: 'Angle', hint: 'Touchez dans l’angle, près du sommet', point: 'Point', midpoint: 'Milieu', perpendicular: 'Perpendiculaire', parallel: 'Parallèle', hPoint: 'Touchez pour placer un point', hMid: 'Touchez un côté', hRef: 'Touchez le côté de référence', hThrough: 'Touchez le point de passage', remove: 'Supprimer l’image', svg: 'Exporter SVG', shapes: 'Dessiner', load: 'Importer', pdf: 'Exporter PDF', page: 'Page à importer', fail: 'Impossible de traiter ce fichier.', text: 'Texte', write: 'Écrire ici', ask: 'Remplacer par', yes: 'Remplacer', no: 'Garder mon tracé',
    line: 'une droite', circle: 'un cercle', ellipse: 'une ellipse', triangle: 'un triangle', rectangle: 'un rectangle', quad: 'un quadrilatère' },
  en: { pen: 'Pen', highlighter: 'Highlighter', eraser: 'Eraser', hand: 'Move', undo: 'Undo', redo: 'Redo', png: 'Export PNG', clear: 'Clear page', size: 'Width', select: 'Move', color: 'Color and width', geometry: 'Geometry', axes: 'Axes', fn: 'Graph f(x)', tan: 'Tangent', asy: 'Asymptote', first: 'Graph a function f(x) first.', askTan: 'Tangent at x =', askAsy: 'Equation (x = 2, y = 1 or y = x+1):', noTan: 'No tangent can be drawn there (outside domain or frame, corner, or vertical tangent).', badAsy: 'Unknown equation or line outside the axes.', badFn: 'Unknown expression. Examples: 2x+1, x^2-3, sin(x), 1/x', prev: 'Previous page', next: 'Next page', add: 'New page', layer: 'Layer', show: 'Show', hide: 'Hide', segment: 'Segment', compass: 'Compass', angle: 'Angle', hint: 'Tap inside the angle, near the vertex', point: 'Point', midpoint: 'Midpoint', perpendicular: 'Perpendicular', parallel: 'Parallel', hPoint: 'Tap to place a point', hMid: 'Tap a side', hRef: 'Tap the reference side', hThrough: 'Tap the point to pass through', remove: 'Delete image', svg: 'Export SVG', shapes: 'Draw', load: 'Import', pdf: 'Export PDF', page: 'Page to import', fail: 'This file could not be processed.', text: 'Text', write: 'Type here', ask: 'Replace with', yes: 'Replace', no: 'Keep my drawing',
    line: 'a line', circle: 'a circle', ellipse: 'an ellipse', triangle: 'a triangle', rectangle: 'a rectangle', quad: 'a quadrilateral' },
}
const colors = ['#1b2a41', '#2456e6', '#d7263d', '#1b7f5b', '#f4b400']

function TextBox({ label }: { label: string }) {
  const e = useBoard((s) => s.editing)
  if (!e) return null
  const done = (value: string) => {
    const s = useBoard.getState()
    if (s.editing !== e) return
    s.set({ editing: null })
    if (value.trim()) s.commit([...s.strokes, { kind: 'text', color: e.color, size: e.size, points: [[e.x, e.y]], text: pretty(value) }])
  }
  return <input key={`${e.x},${e.y}`} type="text" className="write" autoFocus placeholder={label} aria-label={label}
    style={{ left: e.left, top: e.top, color: e.color, font: font(e.px) }}
    onBlur={(ev) => done(ev.target.value)}
    onKeyDown={(ev) => { if (ev.key === 'Enter') done(ev.currentTarget.value); if (ev.key === 'Escape') useBoard.getState().set({ editing: null }) }} />
}

function Proposal({ t }: { t: typeof T.fr }) {
  const { suggestion: g, strokes, set, commit } = useBoard()
  if (!g || !strokes.includes(g.original)) return null
  return <aside>
    <span>{t.ask} {t[g.name]} ?</span>
    <button onClick={() => { commit(strokes.map((k) => (k === g.original ? g.shape : k))); set({ suggestion: null }) }}>{t.yes}</button>
    <button onClick={() => set({ suggestion: null })}>{t.no}</button>
  </aside>
}

function ImageBar({ label }: { label: string }) {
  const { tool, selected, strokes, commit } = useBoard()
  if (tool !== 'select' || !selected || !strokes.includes(selected)) return null
  return <aside><button onClick={() => commit(strokes.filter((k) => k !== selected))}>{label}</button></aside>
}

const icons = {
  pen: 'M4 20l4-1L19 8a2.8 2.8 0 0 0-4-4L4 15ZM13.5 5.5l4 4',
  highlighter: 'M9 11l-4 4v3h6l3-3M9 11l7-7 5 5-7 7ZM4 22h16',
  eraser: 'M7 20h13M4 16l9-11 7 6-8 9H8Z',
  text: 'M5 7V5h14v2M12 5v14M9 19h6',
  select: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
  shapes: 'M7 3l5 8H2ZM17.5 12a4.5 4.5 0 1 0 .1 0ZM3 14h7v7H3Z',
  undo: 'M9 5L4 10l5 5M4 10h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 5l5 5-5 5M20 10H10a6 6 0 0 0 0 12h3',
  geometry: 'M3 17L17 3l4 4L7 21ZM7 13l2 2M10 10l2 2M13 7l2 2',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
}
const Icon = ({ name }: { name: keyof typeof icons }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[name]} /></svg>

function App() {
  const s = useBoard(), t = T[s.lang]
  const [panel, setPanel] = useState<'style' | 'menu' | 'geo' | null>(null)
  const [recording, setRecording] = useState(false)
  const [lesson, setLesson] = useState<Lesson | null>(null)
  // lien partagé : …/geoboard/?cours=nom ouvre public/cours/nom.json
  useEffect(() => {
    const name = new URLSearchParams(location.search).get('cours')?.replace(/\.json$/, '')
    if (!name || !/^[\w-]+$/.test(name)) return
    ready.then(() => fetch(`./cours/${name}.json`))
      .then(async (r) => setLesson(await openLesson(new File([await r.blob()], name))))
      .catch(() => window.alert('Cours introuvable. Vérifiez le lien et la connexion Internet.'))
  }, [])
  const [live, setLive] = useState<LiveRole | null>(() => {
    const code = new URLSearchParams(location.search).get('direct')
    return code ? { teacher: false, key: code } : null
  })
  const fail = () => window.alert(t.fail)
  const run = (action: () => unknown) => () => { setPanel(null); Promise.resolve(action()).catch(fail) }
  const graph = (withCurve: boolean) => {
    const source = withCurve ? window.prompt('f(x) =', 'x^2')?.trim() : ''
    if (withCurve && !source) return
    const center = [(innerWidth / 2 - view.x) / view.z, (innerHeight / 2 - view.y) / view.z]
    const old = withCurve ? [...visible(s.strokes, s.hidden)].reverse().find((k) => k.kind === 'axes') : undefined
    const frame = old ?? axes(center, '#64748b')
    try {
      const lines = source ? curve(source, frame, s.color, s.size) : []
      s.commit([...s.strokes, ...(old ? [] : [frame]), ...lines])
    } catch { window.alert(t.badFn) }
  }
  const straight = (kind: 'tangent' | 'asymptote') => {
    const shown = [...visible(s.strokes, s.hidden)].reverse()
    const frame = shown.find((k) => k.kind === 'axes'), graphed = shown.find((k) => k.label?.startsWith('f(x) = '))
    if (!frame || (kind === 'tangent' && !graphed)) return window.alert(t.first)
    const source = graphed?.label!.slice(7) ?? ''
    const answer = window.prompt(kind === 'tangent' ? `f(x) = ${source}\n${t.askTan}` : t.askAsy, kind === 'tangent' ? '1' : 'x = 2')?.trim()
    if (!answer) return
    try {
      const lines = kind === 'tangent' ? tangent(source, answer, frame, '#d7263d') : asymptote(answer, frame, '#1b7f5b')
      s.commit([...s.strokes, ...lines])
    } catch { window.alert(kind === 'tangent' ? t.noTan : t.badAsy) }
  }
  return <>
    <div onPointerDown={() => setPanel(null)} className="stage"><Board /></div>
    <TextBox label={t.write} />
    <header>
      <div className="bar">
        <button onClick={s.undo} disabled={!s.past.length} aria-label={t.undo}><Icon name="undo" /></button>
        <button onClick={s.redo} disabled={!s.future.length} aria-label={t.redo}><Icon name="redo" /></button>
      </div>
      <div className="bar">
        <button className="chip" aria-pressed={s.shapeMode} onClick={() => s.set(s.shapeMode ? { shapeMode: false, suggestion: null } : { shapeMode: true, inkMode: false, tool: 'pen' })}><Icon name="shapes" />{t.shapes}</button>
        {Capacitor.isNativePlatform() && <button aria-label="Transcrire" aria-pressed={s.inkMode}
          onClick={() => s.set(s.inkMode ? { inkMode: false } : { inkMode: true, shapeMode: false, suggestion: null, tool: 'pen' })}>Abc</button>}
        <button onClick={() => setPanel(panel === 'menu' ? null : 'menu')} aria-label="Menu" aria-expanded={panel === 'menu'}><Icon name="more" /></button>
      </div>
    </header>
    <Proposal t={t} />
    <Transcribe />
    {live && <Live role={live} onClose={() => setLive(null)} />}
    {recording && <Recorder onStop={() => setRecording(false)} />}
    {lesson && <Player lesson={lesson} onClose={() => setLesson(null)} />}
    {!panel && (s.tool === 'angle' || s.tool === 'point' || s.tool === 'midpoint' || s.tool === 'perpendicular' || s.tool === 'parallel') &&
      <aside>{s.tool === 'angle' ? t.hint : s.tool === 'point' ? t.hPoint : s.tool === 'midpoint' ? t.hMid : s.reference ? t.hThrough : t.hRef}</aside>}
    <ImageBar label={t.remove} />
    {panel === 'menu' && <div className="sheet menu">
      <label className="file">{t.load}<input type="file" accept="image/*,application/pdf" onChange={(e) => {
        const file = e.target.files?.[0]; e.target.value = ''
        if (file) run(() => importFile(file, t.page))()
      }} /></label>
      <button onClick={run(() => exportPNG(visible(s.strokes, s.hidden)))}>{t.png}</button>
      <button onClick={run(() => exportPDF(Array.from({ length: s.pages }, (_, n) =>
        s.strokes.filter((k) => (k.page ?? 0) === n && !s.hidden.includes(k.layer ?? 0)))))}>{t.pdf}</button>
      <button onClick={run(() => exportSVG(visible(s.strokes, s.hidden)))}>{t.svg}</button>
      <button onClick={run(() => s.set({ lang: s.lang === 'fr' ? 'en' : 'fr' }))}>{s.lang === 'fr' ? 'English' : 'Français'}</button>
      {[0, 1, 2].map((n) => <div className="layer" key={n}>
        <button aria-pressed={s.layer === n} onClick={() => s.set({ layer: n, hidden: s.hidden.filter((h) => h !== n), selected: null, reference: null })}>{t.layer} {n + 1}</button>
        <button disabled={s.layer === n} onClick={() => s.set({ hidden: s.hidden.includes(n) ? s.hidden.filter((h) => h !== n) : [...s.hidden, n], selected: null, reference: null })}>{s.hidden.includes(n) ? t.show : t.hide}</button>
      </div>)}
      <button disabled={recording} onClick={run(() => setRecording(true))}>Enregistrer le cours</button>
      {!recording && <label className="file">Revoir un cours<input type="file" onChange={(e) => {
        const file = e.target.files?.[0]; e.target.value = ''
        if (file) run(async () => setLesson(await openLesson(file)))()
      }} /></label>}
      {!live && <button onClick={run(() => {
        const key = window.prompt('Mot de passe formateur')
        if (key) setLive({ teacher: true, key })
      })}>Classe en direct</button>}
      <button className="danger" onClick={run(() => s.commit(s.strokes.filter((k) => (k.page ?? 0) !== s.page)))}>{t.clear}</button>
    </div>}
    {panel === 'geo' && <div className="sheet geo">
      {(['point', 'segment', 'compass', 'angle', 'midpoint', 'perpendicular', 'parallel'] as const).map((k) =>
        <button key={k} aria-pressed={s.tool === k} onClick={() => { setPanel(null); s.set({ tool: k }) }}>{t[k]}</button>)}
      <button onClick={run(() => graph(false))}>{t.axes}</button>
      <button onClick={run(() => graph(true))}>{t.fn}</button>
      <button onClick={run(() => straight('tangent'))}>{t.tan}</button>
      <button onClick={run(() => straight('asymptote'))}>{t.asy}</button>
    </div>}
    <div className="pager">
      <button disabled={!s.page} onClick={() => s.goto(s.page - 1)} aria-label={t.prev}>‹</button>
      <span>{s.page + 1} / {s.pages}</span>
      <button disabled={s.page === s.pages - 1} onClick={() => s.goto(s.page + 1)} aria-label={t.next}>›</button>
      <button onClick={() => s.goto(s.pages)} aria-label={t.add}>+</button>
    </div>
    {panel === 'style' && <div className="sheet style">
      <div>{colors.map((c) => <button key={c} className="ink" style={{ background: c }} aria-label={c}
        aria-pressed={s.color === c} onClick={() => s.set({ color: c })} />)}</div>
      <input type="range" min="2" max="14" value={s.size} aria-label={t.size} onChange={(e) => s.set({ size: +e.target.value })} />
    </div>}
    <button className="laser" aria-label="Pointeur" aria-pressed={s.tool === 'laser'}
      onClick={() => { setPanel(null); s.set(s.tool === 'laser' ? { tool: 'pen', laser: null } : { tool: 'laser' }) }}><span /> Pointer</button>
    <nav className="bar">
      {(['pen', 'highlighter', 'eraser', 'text', 'select'] as const).map((k) =>
        <button key={k} aria-label={t[k]} title={t[k]} aria-pressed={s.tool === k} onClick={() => { setPanel(null); s.set({ tool: k }) }}><Icon name={k} /></button>)}
      <button aria-label={t.geometry} title={t.geometry} aria-expanded={panel === 'geo'} aria-pressed={['point', 'segment', 'compass', 'angle', 'midpoint', 'perpendicular', 'parallel'].includes(s.tool)}
        onClick={() => setPanel(panel === 'geo' ? null : 'geo')}><Icon name="geometry" /></button>
      <button aria-label={t.color} aria-expanded={panel === 'style'} onClick={() => setPanel(panel === 'style' ? null : 'style')}>
        <span className="dot" style={{ background: s.color }} /></button>
    </nav>
  </>
}
const ready = load()
createRoot(document.getElementById('root')!).render(<App />)

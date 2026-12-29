import { createRoot } from 'react-dom/client'
import Board from './Board'
import { useBoard, load, type Tool } from './store'
import { exportPNG, exportSVG, font } from './draw'
import { importFile, exportPDF } from './files'
import './style.css'

const T = {
  fr: { pen: 'Stylo', highlighter: 'Surligneur', eraser: 'Gomme', hand: 'Déplacer', undo: 'Annuler', redo: 'Rétablir', png: 'Exporter PNG', clear: 'Effacer tout', size: 'Épaisseur', select: 'Images', remove: 'Supprimer l’image', svg: 'Exporter SVG', shapes: 'Dessiner', load: 'Importer', pdf: 'Exporter PDF', page: 'Page à importer', fail: 'Impossible de traiter ce fichier.', text: 'Texte', write: 'Écrire ici', ask: 'Remplacer par', yes: 'Remplacer', no: 'Garder mon tracé',
    line: 'une droite', circle: 'un cercle', ellipse: 'une ellipse', triangle: 'un triangle', rectangle: 'un rectangle', quad: 'un quadrilatère' },
  en: { pen: 'Pen', highlighter: 'Highlighter', eraser: 'Eraser', hand: 'Move', undo: 'Undo', redo: 'Redo', png: 'Export PNG', clear: 'Clear all', size: 'Width', select: 'Images', remove: 'Delete image', svg: 'Export SVG', shapes: 'Draw', load: 'Import', pdf: 'Export PDF', page: 'Page to import', fail: 'This file could not be processed.', text: 'Text', write: 'Type here', ask: 'Replace with', yes: 'Replace', no: 'Keep my drawing',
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
    if (value.trim()) s.commit([...s.strokes, { kind: 'text', color: e.color, size: e.size, points: [[e.x, e.y]], text: value }])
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

function App() {
  const s = useBoard(), t = T[s.lang]
  return <>
    <Board />
    <TextBox label={t.write} />
    <Proposal t={t} />
    <ImageBar label={t.remove} />
    <nav>
      {(['pen', 'highlighter', 'eraser', 'text', 'select', 'hand'] as Tool[]).map((k) =>
        <button key={k} aria-pressed={s.tool === k} onClick={() => s.set({ tool: k })}>{t[k]}</button>)}
      <button aria-pressed={s.shapeMode} onClick={() => s.set(s.shapeMode ? { shapeMode: false, suggestion: null } : { shapeMode: true, tool: 'pen' })}>{t.shapes}</button>
      {colors.map((c) => <button key={c} className="ink" style={{ background: c }} aria-label={c}
        aria-pressed={s.color === c} onClick={() => s.set({ color: c })} />)}
      <input type="range" min="2" max="14" value={s.size} aria-label={t.size} onChange={(e) => s.set({ size: +e.target.value })} />
      <button onClick={s.undo} disabled={!s.past.length}>{t.undo}</button>
      <button onClick={s.redo} disabled={!s.future.length}>{t.redo}</button>
      <button onClick={() => s.strokes.length && s.commit([])}>{t.clear}</button>
      <label className="file">{t.load}<input type="file" accept="image/*,application/pdf" onChange={(e) => {
        const file = e.target.files?.[0]; e.target.value = ''
        if (file) importFile(file, t.page).catch(() => window.alert(t.fail))
      }} /></label>
      <button onClick={() => exportPNG(s.strokes).catch(() => window.alert(t.fail))}>{t.png}</button>
      <button onClick={() => exportSVG(s.strokes)}>{t.svg}</button>
      <button onClick={() => exportPDF(s.strokes).catch(() => window.alert(t.fail))}>{t.pdf}</button>
      <button onClick={() => s.set({ lang: s.lang === 'fr' ? 'en' : 'fr' })}>{s.lang === 'fr' ? 'English' : 'Français'}</button>
    </nav>
  </>
}
load()
createRoot(document.getElementById('root')!).render(<App />)

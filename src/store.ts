import { create } from 'zustand'
import type { ShapeName } from './shapes'
import Dexie, { type Table } from 'dexie'

export type Tool = 'pen' | 'highlighter' | 'eraser' | 'hand' | 'text' | 'select' | 'segment' | 'compass' | 'angle' | 'point' | 'midpoint' | 'perpendicular' | 'parallel' | 'laser'
export type Stroke = { kind: 'pen' | 'highlighter' | 'shape' | 'text' | 'image' | 'axes'; page?: number; src?: string; color: string; size: number; points: number[][]; text?: string; anchors?: number[][]; label?: string; labelAt?: number[]; labelSize?: number; auto?: boolean; dash?: boolean; layer?: number }
export const visible = (strokes: Stroke[], hidden: number[]) => strokes.filter((s) => (s.page ?? 0) === useBoard.getState().page && !hidden.includes(s.layer ?? 0))
export type Suggestion = { original: Stroke; shape: Stroke; name: ShapeName }
export type Editing = { x: number; y: number; left: number; top: number; size: number; px: number; color: string }

const db = new Dexie('geoboard') as Dexie & { boards: Table<{ id: string; strokes: Stroke[] }> }
db.version(1).stores({ boards: 'id' })

type State = {
  tool: Tool; color: string; size: number; lang: 'fr' | 'en'
  strokes: Stroke[]; past: Stroke[][]; future: Stroke[][]
  laser: number[] | null; shapeMode: boolean; inkMode: boolean; selected: Stroke | null; page: number; pages: number; goto: (page: number) => void; layer: number; hidden: number[]; reference: number[][] | null; suggestion: Suggestion | null; editing: Editing | null
  set: (p: Partial<State>) => void
  commit: (next: Stroke[], previous?: Stroke[]) => void
  undo: () => void; redo: () => void
}
const save = (strokes: Stroke[]) => void db.boards.put({ id: 'current', strokes }).catch(console.error)

export const useBoard = create<State>((set, get) => ({
  tool: 'pen', color: '#1b2a41', size: 4, lang: 'fr', strokes: [], past: [], future: [], laser: null, shapeMode: false, inkMode: false, selected: null, layer: 0, hidden: [], page: 0, pages: 1,
  goto: (page) => set({ page, pages: Math.max(get().pages, page + 1), selected: null, reference: null, suggestion: null, editing: null }), reference: null, suggestion: null, editing: null,
  set: (p) => set(p.tool ? { reference: null, ...p } : p),
  commit: (next, previous = get().strokes) => {
    for (const s of next) { s.layer ??= get().layer; s.page ??= get().page } // nouveaux tracés : calque actif
    set({ strokes: next, past: [...get().past.slice(-99), previous], future: [] }); save(next)
  },
  undo: () => {
    const { past, strokes, future } = get(), prev = past.at(-1)
    if (!prev) return
    set({ strokes: prev, past: past.slice(0, -1), future: [strokes, ...future] }); save(prev)
  },
  redo: () => {
    const { past, strokes, future } = get(), [next, ...rest] = future
    if (!next) return
    set({ strokes: next, past: [...past, strokes], future: rest }); save(next)
  },
}))

export const load = () => db.boards.get('current')
  .then((b) => { if (b && !useBoard.getState().strokes.length) useBoard.setState({ strokes: b.strokes.map((s) => ({ ...s, layer: s.layer ?? 0, page: s.page ?? 0 })), pages: Math.max(1, ...b.strokes.map((s) => (s.page ?? 0) + 1)) }) })
  .catch(console.error)

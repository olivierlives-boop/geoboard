import { useBoard, type Stroke } from './store'
import { render, download } from './draw'
import { view } from './Board'

// pdf.js et pdf-lib sont chargés à la demande : le démarrage reste léger
async function pdfPage(file: File, ask: string) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() })
  try {
    const doc = await task.promise
    let n = 1
    if (doc.numPages > 1) {
      const answer = window.prompt(`${ask} (1-${doc.numPages})`, '1')
      if (answer === null) return null
      n = Math.min(doc.numPages, Math.max(1, Math.round(Number(answer)) || 1))
    }
    const page = await doc.getPage(n), base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: 2000 / Math.max(base.width, base.height) })
    const c = document.createElement('canvas'); c.width = viewport.width; c.height = viewport.height
    await page.render({ canvasContext: c.getContext('2d')!, viewport }).promise
    return c
  } finally { await task.destroy() }
}
async function picture(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image(); img.src = url; await img.decode()
    const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas'); c.width = img.naturalWidth * k; c.height = img.naturalHeight * k
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return c
  } finally { URL.revokeObjectURL(url) }
}
export async function importFile(file: File, ask: string) {
  const c = file.type === 'application/pdf' || /\.pdf$/i.test(file.name) ? await pdfPage(file, ask) : await picture(file)
  if (!c) return
  const k = Math.min((innerWidth * 0.7) / c.width, (innerHeight * 0.7) / c.height) / view.z
  const w = c.width * k, h = c.height * k
  const x = (innerWidth / 2 - view.x) / view.z - w / 2, y = (innerHeight / 2 - view.y) / view.z - h / 2
  const image: Stroke = { kind: 'image', color: '', size: 0, points: [[x, y], [x + w, y + h]], src: c.toDataURL('image/webp', 0.92) }
  const s = useBoard.getState()
  // les images restent sous les annotations
  const images = s.strokes.filter((k) => k.kind === 'image')
  s.commit([...images, image, ...s.strokes.filter((k) => k.kind !== 'image')])
}
export async function exportPDF(pages: Stroke[][]) {
  const { PDFDocument } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  for (const strokes of pages) {
    const c = await render(strokes)
    if (!c) continue // page vide
    const png = await pdf.embedPng(c.toDataURL('image/png'))
    // A4, orientation selon le contenu, marge de 24 points
    const [W, H] = c.width > c.height ? [842, 595] : [595, 842]
    const k = Math.min((W - 48) / c.width, (H - 48) / c.height)
    pdf.addPage([W, H]).drawImage(png, { x: (W - c.width * k) / 2, y: (H - c.height * k) / 2, width: c.width * k, height: c.height * k })
  }
  if (!pdf.getPageCount()) return
  download(new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' }), 'geoboard.pdf')
}

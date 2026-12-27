// Handschrift: Zeichnungen auf der Buchseite (Apple Pencil, Finger oder Maus).
//
// Eine Zeichnung hängt an einem Zeichen im Text (cfi). Alle Punkte sind in
// Schriftgrößen (em) relativ dazu gespeichert – so bleibt sie beim Wort, auch
// wenn Schriftgröße, Ränder oder Gerät sich ändern.
//   { id, bookId, cfi, strokes: [{ c: Farbe, w: Breite in em, m: Textmarker?, p: [x, y, x, y …] }], createdAt, updatedAt }
import { listInks, putInk, deleteInk, newId } from '../db/db.js'
import { noteDeleted, scheduleSync } from './sync/sync.js'

export { listInks }
export async function saveInk(ink) {
  const now = Date.now()
  const next = { id: newId(), createdAt: now, ...ink, updatedAt: now }
  await putInk(next)
  scheduleSync(5000)
  return next
}
export async function removeInk(ink) {
  await deleteInk(ink.id)
  noteDeleted(ink.id)
}

export const fontSizeAt = range => {
  try {
    const n = range.startContainer
    const el = n.nodeType === 1 ? n : n.parentElement
    return parseFloat(el.ownerDocument.defaultView.getComputedStyle(el).fontSize) || 16
  } catch { return 16 }
}

// Weiche Linie durch die Punkte
export function pathOf(pts) {
  const f = n => Math.round(n * 10) / 10
  if (pts.length < 4) return `M${f(pts[0])} ${f(pts[1])}l.1 .1`
  let d = `M${f(pts[0])} ${f(pts[1])}`
  for (let i = 2; i < pts.length - 2; i += 2)
    d += `Q${f(pts[i])} ${f(pts[i + 1])} ${f((pts[i] + pts[i + 2]) / 2)} ${f((pts[i + 1] + pts[i + 3]) / 2)}`
  return d + `L${f(pts.at(-2))} ${f(pts.at(-1))}`
}
export function strokeEl(s, d, scale = 1) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  el.setAttribute('d', d)
  el.setAttribute('fill', 'none')
  el.setAttribute('stroke-width', s.w * scale)
  el.setAttribute('stroke-linecap', 'round'); el.setAttribute('stroke-linejoin', 'round')
  el.style.stroke = s.c
  if (s.m) el.style.opacity = '.35'
  return el
}
// Zeichenfunktion für das Overlay von foliate-js
export function drawInk(rects, { strokes, range }) {
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  const r = rects[0]
  if (!r) return g
  const fs = fontSizeAt(range)
  for (const s of strokes) g.append(strokeEl(s, pathOf(s.p.map((v, i) => v * fs + (i % 2 ? r.top : r.left))), fs))
  return g
}

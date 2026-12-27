// Eigene Bilder zu einem Buch (z. B. eine Karte der Welt).
import { listImages, putImage, deleteImage, newId } from '../db/db.js'
import { noteDeleted, scheduleSync } from './sync/sync.js'

export { listImages }

// Große Fotos verkleinern (längste Seite höchstens maxSide Pixel), damit
// Speicher und Abgleich klein bleiben. Karten bleiben gut lesbar.
export async function shrinkImage(blob, maxSide = 2000, quality = 0.85) {
  try {
    const bmp = await createImageBitmap(blob)
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
    if (scale === 1 && blob.size < 900_000) return blob
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale)
    canvas.height = Math.round(bmp.height * scale)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height)   // durchsichtige Bilder: weiß statt schwarz
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    return await new Promise(res => canvas.toBlob(b => res(b ?? blob), 'image/jpeg', quality))
  } catch {
    return blob
  }
}

// extra: { name, kind: 'map', links, from } – siehe db.js
export async function addImage(bookId, file, extra = {}) {
  const now = Date.now()
  const img = {
    id: newId(), bookId,
    name: file.name?.replace(/\.[^.]+$/, '') || 'Bild',
    ...extra,
    blob: await shrinkImage(file, extra.kind === 'map' ? 3000 : 2000),
    createdAt: now, updatedAt: now,
  }
  await putImage(img)
  scheduleSync(3000)
  return img
}

export const renameImage = (img, name) => updateImage(img, { name: name.trim() || img.name })
export async function updateImage(img, changes) {
  const { fromBook: _f, ...rest } = img
  const next = { ...rest, ...changes, updatedAt: Date.now() }
  await putImage(next)
  scheduleSync(3000)
  return next
}

export async function removeImage(img) {
  await deleteImage(img.id)
  noteDeleted(img.id)
}

// Womit ein Bild verknüpft ist: Personen/Orte über ihren Namen, alles andere über die Markierung
export const isLinked = (img, catId, key) => (img.links ?? []).some(l => l.catId === catId && l.key === key)
export function toggleLink(img, link) {
  const links = img.links ?? []
  return isLinked(img, link.catId, link.key)
    ? links.filter(l => !(l.catId === link.catId && l.key === link.key))
    : [...links, link]
}

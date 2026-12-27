// Doppelte Bücher zusammenführen: Ein Buch steht schon in der Bibliothek (mit
// Position, Markierungen … aber ohne Datei), und dieselbe Geschichte wurde als
// andere Datei (z. B. Storyteller-Version) noch einmal neu hinzugefügt.
import { listBooks, getBook, getFile, getProgress, putProgress, storeDownload, deleteBook,
  listHighlights, putHighlight, listBookmarks, addBookmark, listImages, putImage, listInks, putInk } from '../db/db.js'
import { isMissingFile } from './importer.js'
import { partnerOf, pairBooks } from './pairing.js'
import { noteBookRemoved, scheduleSync } from './sync/sync.js'

const words = s => new Set((s ?? '').toLocaleLowerCase('de').split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2))
const contains = (big, small) => small.size > 0 && [...small].every(w => big.has(w))
// Passt der eine Titel ganz in den anderen? („Golden Son“ ↔ „Red Rising 02 - Golden Son 02“)
export const similarTitle = (a, b) => {
  const x = words(a), y = words(b)
  return contains(x, y) || contains(y, x)
}

// Buch ohne Datei, zu dem eine neu gewählte Datei vermutlich gehört
export function findMissingMatch(books, { type, title, fileName, allowPrivate }) {
  const mine = words(`${title ?? ''} ${fileName ?? ''}`)
  return books
    .filter(b => b.type === type && isMissingFile(b) && (allowPrivate || !b.private) && contains(mine, words(b.title)))
    .sort((a, b) => words(b.title).size - words(a.title).size)[0] ?? null
}

const hasFile = b => b.fileStored !== false && !b.remote && !b.remoteOnly

// Andere Einträge desselben Buchs (eins mit Datei, eins ohne)
export async function duplicatesOf(book) {
  return (await listBooks()).filter(b => b.id !== book.id && b.type === book.type
    && !b.private === !book.private && similarTitle(b.title, book.title)
    && (hasFile(book) ? isMissingFile(b) : isMissingFile(book) && hasFile(b)))
}

// Datei von dem einen, alles andere (Position, Markierungen …) vom anderen
export async function mergeBooks(idA, idB) {
  const [a, b] = await Promise.all([getBook(idA), getBook(idB)])
  const [source, target] = hasFile(a) ? [a, b] : [b, a]
  if (!hasFile(source) || !isMissingFile(target)) throw new Error('Zum Zusammenführen muss genau eines der Bücher geladen sein.')
  const file = await getFile(source.id)
  if (!file) throw new Error('Die Datei wurde nicht gefunden.')

  const fileKey = source.fileKey ?? source.syncKey
  const oldKey = target.fileKey ?? target.syncKey
  const p = await getProgress(target.id)
  if (p?.cfi && !p.file && oldKey && oldKey !== fileKey) await putProgress(target.id, { ...p, file: oldKey })
  // noch gar nicht angefangen → Position der neuen Datei übernehmen
  if (!p) { const sp = await getProgress(source.id); if (sp) await putProgress(target.id, sp) }

  await storeDownload({
    ...target, fileKey, fileName: source.fileName, size: source.size, hasMediaOverlay: !!source.hasMediaOverlay,
    fileStored: true, source: 'local', archived: false, archivedAt: undefined,
    remoteOnly: false, remoteDevices: undefined, listOnly: false,
  }, file, null)

  const now = Date.now()
  for (const h of await listHighlights(source.id)) await putHighlight({ ...h, bookId: target.id, updatedAt: now })
  for (const m of await listBookmarks(source.id)) await addBookmark({ ...m, bookId: target.id })
  for (const i of await listImages(source.id)) await putImage({ ...i, bookId: target.id, updatedAt: now })

  for (const i of await listInks(source.id)) await putInk({ ...i, bookId: target.id, updatedAt: now })

  // Hörbuch, das mit dem doppelten Buch verbunden war, übernehmen
  const partner = await partnerOf(source)
  if (partner) await pairBooks(await getBook(target.id), partner)

  noteBookRemoved(source)
  await deleteBook(source.id)
  scheduleSync(2000)
  return getBook(target.id)
}

// Schon gelesene Bücher hinzufügen (z. B. Band 1 und 2 einer Reihe):
// Sie kommen gleich zu „Gelesen“ und bekommen NIE das heutige Datum. Das Lesedatum
// kommt von Hardcover, wenn das Buch dort als gelesen steht – sonst bleibt es leer (0),
// dann taucht das Buch in keiner Statistik auf.
import { getBook, updateBook } from '../db/db.js'
import { importFile, attachFile, isMissingFile } from './importer.js'
import { saveBookMeta } from './bookMeta.js'
import { readBooksCached } from './hardcover/hardcover.js'
import { sameBook, dayToTime } from './hardcover/readShelf.js'
import { scheduleSync } from './sync/sync.js'

const lastRead = h => Math.max(0, ...(h?.finished ?? []).map(dayToTime).filter(Boolean))

// target: { series, seriesIndex } für den Platz in der Reihe · hc: Eintrag von Hardcover ({ id, title, image, readDate })
// current: Buch, das gerade offen ist (darf nicht aus Versehen „gelesen“ werden)
// book: vorhandenes Buch ohne Datei
export async function addReadBook(file, { askAttach, onStep, target, hc, current, isPrivate, book: known } = {}) {
  const res = known ? { book: await attachFile(known, file, null, onStep), attached: true } : await importFile(file, askAttach, onStep)
  if (res.book.type !== 'epub' && target) throw new Error('Für die Reihe brauchst du die EPUB-Datei, kein Hörbuch.')
  if (current && res.book.id === current) throw new Error('Das ist das Buch, das du gerade liest. Wähle die Datei des früheren Bands.')
  const id = res.book.id
  if (isPrivate && !res.book.private) await updateBook(id, { private: true, privateAt: Date.now() })
  if (target?.series) await saveBookMeta(id, { ...await getBook(id), ...target })
  const book = await getBook(id)
  const hit = hc ? null : readBooksCached().find(h => sameBook(book, h))
  await updateBook(id, {
    ...(book.read ? {} : { read: true, readDate: book.finishedAt || hc?.readDate || lastRead(hit) || 0, readChangedAt: Date.now() }),
    // gleich mit dem Hardcover-Eintrag verknüpfen, damit es nicht doppelt bei „Gelesen“ steht (sendet nichts)
    ...(hc && !book.private && !book.hardcover?.bookId ? { hardcover: { bookId: hc.id, title: hc.title, image: hc.image, linkedAt: Date.now() } } : {}),
  })
  scheduleSync(2000)
  return { ...res, book: await getBook(id) }
}
export const canRead = b => !isMissingFile(b) && b.fileStored !== false

// Importiert Dateien aus der Dateiauswahl in die lokale Bibliothek.
// Cloud-Bücher (services/cloud) nutzen analyzeFile() nach dem Herunterladen.
import { addBook, listBooks, newId, requestPersistentStorage, storeDownload, getCover, getProgress, putProgress } from '../db/db.js'
import { isZip, readEpubInfo } from '../formats/epub/epubInfo.js'
import { isMp4, readAudiobookInfo } from '../formats/m4b/mp4.js'
import { fingerprint } from './sync/fingerprint.js'

// Verkleinert das Cover, damit die Bibliothek schnell lädt.
export async function makeThumbnail(blob, maxHeight = 600) {
  if (!blob) return null
  try {
    const bmp = await createImageBitmap(blob)
    const scale = Math.min(1, maxHeight / bmp.height)
    if (scale === 1 && blob.size < 300_000) return blob
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale)
    canvas.height = Math.round(bmp.height * scale)
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height)
    return await new Promise(res => canvas.toBlob(b => res(b ?? blob), 'image/jpeg', 0.85))
  } catch {
    return blob
  }
}

export async function detectType(file) {
  if (await isZip(file)) return 'epub'
  if (await isMp4(file)) return 'audiobook'
  return null
}

// Liest Typ, Titel, Autor, Kapitel und Cover aus einer Datei.
// onStep(name): meldet, was gerade passiert ('read' = Angaben lesen, 'save' = speichern)
export async function analyzeFile(file, onStep) {
  onStep?.('read')
  const type = await detectType(file)
  if (!type) throw new Error(`„${file.name}“ ist weder EPUB noch M4B.`)
  const info = type === 'epub' ? await readEpubInfo(file) : await readAudiobookInfo(file)
  const { cover, ...meta } = info
  // Als Blob mit passendem Typ speichern (wichtig für die Wiedergabe in Safari)
  const mime = type === 'epub' ? 'application/epub+zip' : 'audio/mp4'
  return {
    type, meta,
    blob: new Blob([file], { type: mime }),
    cover: await makeThumbnail(cover),
    syncKey: await fingerprint(file), // erkennt das Buch auf anderen Geräten wieder
  }
}

/**
 * Importiert eine Datei. Gibt das neue Buch zurück oder wirft einen Fehler.
 */
// Buch ohne Datei (z. B. nach dem Wiederherstellen einer Sicherung)?
export const isMissingFile = b => b.fileStored === false && !b.remote

// Datei an ein vorhandenes Buch ohne Datei hängen. Selbst bearbeitete
// Angaben (Titel, Serie …) und das Cover bleiben erhalten.
export async function attachFile(book, file, analyzed, onStep) {
  const { type, meta, blob, cover, syncKey } = analyzed ?? await analyzeFile(file, onStep)
  const hasCover = !!(await getCover(book.id))
  // Andere Datei als vorher (z. B. Storyteller-Version statt Original)? Dann die
  // gespeicherte Position als „aus der alten Datei“ kennzeichnen – der Reader
  // springt dann sicher an den richtigen Absatz statt irgendwohin
  const oldKey = book.fileKey ?? book.syncKey
  if (oldKey && oldKey !== syncKey) {
    const p = await getProgress(book.id)
    if (p?.cfi && !p.file) await putProgress(book.id, { ...p, file: oldKey })
  }
  // fileKey: Fingerabdruck der Datei, die jetzt wirklich da ist (kann eine andere
  // sein als beim ersten Hinzufügen, z. B. die Storyteller-Version) – syncKey bleibt
  const updated = { ...book, type, fileKey: syncKey, fileName: file.name, size: file.size, syncKey: book.syncKey || syncKey, fileStored: true, source: 'local', archived: false, archivedAt: undefined, remoteOnly: false, remoteDevices: undefined, listOnly: false, hasMediaOverlay: !!meta?.hasMediaOverlay }
  onStep?.('save')
  await storeDownload(updated, blob, hasCover ? null : cover)
  requestPersistentStorage()
  return updated
}

// askAttach(analyzed, books) → Buch ohne Datei, an das die Datei soll, oder null
export async function importFile(file, askAttach, onStep) {
  const existing = await listBooks()
  const dup = existing.find(b => b.fileName === file.name && b.size === file.size)
  if (dup && !isMissingFile(dup)) return { book: dup, duplicate: true }
  if (dup) return { book: await attachFile(dup, file, null, onStep), attached: true }

  const analyzed = await analyzeFile(file, onStep)
  const { type, meta, blob, cover, syncKey } = analyzed
  // Gehört die Datei zu einem Buch, dessen Datei fehlt? (gleicher Fingerabdruck)
  const match = existing.find(b => isMissingFile(b) && b.syncKey && (b.syncKey === syncKey || b.fileKey === syncKey))
    ?? askAttach?.({ ...analyzed, fileName: file.name }, existing)
  if (match) return { book: await attachFile(match, file, analyzed, onStep), attached: true }
  const loaded = existing.find(b => b.fileKey === syncKey && !isMissingFile(b))
  if (loaded) return { book: loaded, duplicate: true }
  const book = {
    id: newId(),
    type,
    ...meta,
    fileName: file.name,
    size: file.size,
    syncKey,
    fileKey: syncKey,
    source: 'local',
    fileStored: true,
    addedAt: Date.now(),
    lastOpenedAt: 0,
    shelf: 'want',          // neue Bücher kommen immer zu „Will ich lesen“
    shelfAt: Date.now(),
  }
  onStep?.('save')
  await addBook(book, blob, cover)
  requestPersistentStorage()
  return { book, duplicate: false }
}

// Nur ins Regal stellen: Titel, Autor/in, Cover, Länge und Kapitel übernehmen,
// die Datei selbst aber NICHT speichern (spart Speicher). Später dieselbe Datei
// noch einmal auswählen → sie wird angehängt und das Buch ist abspielbar.
export async function importListOnly(file) {
  const existing = await listBooks()
  const dup = existing.find(b => b.fileName === file.name && b.size === file.size)
  if (dup) return { book: dup, duplicate: true }
  const { type, meta, cover, syncKey } = await analyzeFile(file)
  if (existing.some(b => b.syncKey && b.syncKey === syncKey)) return { duplicate: true }
  const book = {
    id: newId(), type, ...meta,
    fileName: file.name, size: file.size, syncKey,
    source: 'local', fileStored: false, listOnly: true,
    addedAt: Date.now(), lastOpenedAt: 0,
    shelf: 'want', shelfAt: Date.now(),
  }
  await addBook(book, null, cover)
  return { book, duplicate: false }
}

// Lesestand und Lesezeit vom Kindle (KOReader) für Bibliothek und Statistik.
//
// Der Kindle-Stand wird getrennt vom eigenen gemerkt: Die Bibliothek zeigt den
// neueren, aber beim Öffnen fragt der Reader weiter, ob man dorthin springen möchte.
const KEY = 'lese-app:kindle-progress'   // { bookId: { fraction, updatedAt, device } }

let map = (() => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {} } catch { return {} } })()

// Nach jedem Abgleich komplett ersetzen → true, wenn sich etwas geändert hat
export function setKindleProgress(next) {
  if (JSON.stringify(next) === JSON.stringify(map)) return false
  map = next
  try { localStorage.setItem(KEY, JSON.stringify(map)) } catch { /* egal */ }
  return true
}

// Kindle-Stand, falls er neuer ist als der eigene – sonst null
export function newerKindleProgress(bookId, own) {
  const k = map[bookId]
  return k && k.updatedAt > (own?.updatedAt ?? 0) ? k : null
}

// Fortschritt aller Bücher für die Anzeige: der neuere zählt
export function withKindleProgress(progress) {
  const out = { ...progress }
  for (const id of Object.keys(map)) out[id] = newerKindleProgress(id, progress[id]) ?? progress[id]
  return out
}

const plain = s => (s ?? '').toLocaleLowerCase('de').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

// Lesezeit der KOReader-Geräte im Format der Statistik: { 'ko-<Gerät>': { name, days, books, sessions } }
// Die Statistik ordnet Bücher anderer Geräte über den Titel zu. Deshalb den
// KOReader-Titel durch den aus der App ersetzen (z. B. wenn er dort bearbeitet wurde).
export function kindleStats(files, books) {
  const byKey = new Map()
  for (const b of books) for (const k of [b.syncKey, b.fileKey]) if (k) byKey.set(k, b.title)
  const byTitle = new Map(books.filter(b => b.type === 'epub').map(b => [plain(b.title), b.title]))
  const out = {}
  for (const f of files) {
    if (!f.stats?.days) continue
    const names = new Map()
    for (const [key, b] of Object.entries(f.books ?? {})) if (byKey.has(key) && b.title) names.set(plain(b.title), byKey.get(key))
    const nameOf = t => names.get(plain(t)) ?? byTitle.get(plain(t)) ?? t ?? ''
    const list = x => Array.isArray(x) ? x : []
    out[`ko-${f.deviceId}`] = {
      name: f.device ?? 'KOReader',
      days: Object.fromEntries(list(f.stats.days).map(([day, sec]) => [day, { read: sec, listen: 0 }])),
      books: Object.fromEntries(list(f.stats.books).map(([id, title, sec]) => [id, { title: nameOf(title), type: 'epub', read: sec, listen: 0 }])),
      sessions: list(f.stats.sessions).map(([id, s, e]) => {
        const title = list(f.stats.books).find(b => b[0] === id)?.[1]
        return { s: s * 1000, e: e * 1000, b: null, t: nameOf(title), k: 'read' }
      }),
    }
  }
  return out
}

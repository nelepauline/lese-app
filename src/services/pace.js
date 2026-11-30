// Eigenes Lesetempo: wie viele Zeichen pro Minute du tatsächlich liest.
// Gemessen beim Umblättern/Scrollen (nur kleine Schritte vorwärts, keine Sprünge,
// keine langen Pausen). Daraus: Restzeit im Kapitel/Buch und Seiten pro Stunde.
const KEY = 'lese-app:pace'
export const CHARS_PER_PAGE = 1500        // eine "Seite" (wie die Positionen in foliate)
const DEFAULT_CPM = 1600                  // Startwert, bis genug gemessen ist (≈ 1 Seite/Min.)
const MIN_SECONDS = 5 * 60                // ab 5 Minuten Messung zählt das eigene Tempo
const MAX_STEP_MS = 5 * 60_000            // längere Pausen zwischen zwei Seiten zählen nicht

const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || { all: { chars: 0, secs: 0 }, books: {} } } catch { return { all: { chars: 0, secs: 0 }, books: {} } } }
let data = load()
let dirty = false, timer = null
const save = () => { dirty = false; try { localStorage.setItem(KEY, JSON.stringify(data)) } catch { /* egal */ } }

// Ein Schritt im Buch: von Anteil a nach b, totalChars = Zeichen im ganzen Buch
export function paceTracker(bookId) {
  let last = null
  return {
    step(fraction, totalChars) {
      const now = Date.now()
      if (last && totalChars > 0) {
        const chars = (fraction - last.f) * totalChars
        const ms = now - last.t
        // nur normales Weiterlesen: vorwärts, höchstens ~4 Seiten, nicht zu schnell, keine lange Pause
        if (chars > 50 && chars < CHARS_PER_PAGE * 4 && ms > 3000 && ms < MAX_STEP_MS && chars / (ms / 60000) < 6000) {
          const secs = ms / 1000
          data.all.chars += chars; data.all.secs += secs
          const b = data.books[bookId] ??= { chars: 0, secs: 0 }
          b.chars += chars; b.secs += secs
          dirty = true
          clearTimeout(timer); timer = setTimeout(save, 10_000)
        }
      }
      last = { f: fraction, t: now }
    },
    flush() { if (dirty) save() },
  }
}

// Zeichen pro Minute: erst das Buch selbst, sonst dein Durchschnitt, sonst Startwert
export function charsPerMinute(bookId) {
  const b = data.books[bookId]
  if (b && b.secs >= MIN_SECONDS) return b.chars / (b.secs / 60)
  if (data.all.secs >= MIN_SECONDS) return data.all.chars / (data.all.secs / 60)
  return DEFAULT_CPM
}
export const hasOwnPace = () => data.all.secs >= MIN_SECONDS
export const pagesPerHour = bookId => Math.round(charsPerMinute(bookId) * 60 / CHARS_PER_PAGE)
export function paceSummary() {
  data = dirty ? data : load()
  if (data.all.secs < MIN_SECONDS) return null
  return { pagesPerHour: Math.round(data.all.chars / (data.all.secs / 60) * 60 / CHARS_PER_PAGE), minutes: Math.round(data.all.secs / 60) }
}

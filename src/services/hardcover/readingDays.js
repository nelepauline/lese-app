// Lesetage aus dem Hardcover-Lesetagebuch, z. B. für echte Bücher.
//
// Hardcover kennt keine Minuten, nur „am Tag X bis Seite Y“. Daraus werden die
// gelesenen Seiten je Tag und über das eigene Lesetempo eine geschätzte Zeit.
//  - Es zählt der Tag, der bei Hardcover eingestellt ist (auch nachgetragen).
//  - Was am selben Tag (± 1) schon auf dem Kindle oder in der App gemessen wurde,
//    bleibt weg – deren Fortschritt landet ja auch im Hardcover-Tagebuch.
//  - „Beendet“ ohne vorherigen Seitenstand zählt nicht (sonst wäre ein ganzes
//    Buch an einem Tag gelesen).
//  - Einmal geschätzte Zeiten bleiben, auch wenn sich das Lesetempo ändert.
import { plain, sameBook } from './readShelf.js'

const MAX_SECONDS = 6 * 3600      // je Eintrag, gegen Tippfehler und Nachträge
const shift = (day, n) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10) }
const num = x => typeof x === 'number' && Number.isFinite(x) ? x : null

// „Titel“ und „Titel: Untertitel“ sind dasselbe Buch, „Reihe: Band 1“ und „Reihe: Band 2“ nicht
function sameTitle(a, b) {
  const base = t => plain((t ?? '').split(/[:(–]| - /)[0])
  const x = plain(a), y = plain(b)
  return !!x && !!y && (x === y || base(a) === y || base(b) === x)
}

// Seiten je Eintrag: Unterschied zum vorherigen Stand derselben Lese-Runde
export function pagesPerEntry(rows) {
  const rounds = new Map()
  for (const r of [...rows].sort((a, b) => a.day.localeCompare(b.day) || a.at.localeCompare(b.at) || a.id - b.id)) {
    const key = `${r.book.id}|${r.round ?? ''}`
    if (!rounds.has(key)) rounds.set(key, [])
    rounds.get(key).push(r)
  }
  const out = []
  for (const list of rounds.values()) {
    let prev = null
    for (const r of list) {
      const now = r.pages ?? (r.percent != null && r.book.pages ? Math.round(r.percent / 100 * r.book.pages) : null)
      if (now == null) continue
      const before = prev ?? (r.was != null && r.was < now ? r.was : 0)
      prev = now
      if (r.completion && !before) continue
      if (now > before) out.push({ ...r, count: now - before })
    }
  }
  return out
}

// measured: [{ day, title }] – gemessene Lesetage von App und Kindle
// old: bisheriges Ergebnis (für schon geschätzte Zeiten)
export function buildHardcoverStats({ rows, books, measured, pagesPerHour, old, since = '' }) {
  // Tage vor dem abgefragten Zeitraum behalten (für Gesamtzeit und längsten Streak)
  const days = Object.fromEntries(Object.entries(old?.days ?? {}).filter(([d]) => d < since)), totals = {}, covers = {}, est = {}, perDay = new Map()
  const measuredTitles = new Map()    // Titel → Tage
  for (const m of measured) {
    if (!measuredTitles.has(m.title)) measuredTitles.set(m.title, new Set())
    measuredTitles.get(m.title).add(m.day)
  }
  const known = new Map()
  const infoOf = b => {
    if (known.has(b.id)) return known.get(b.id)
    const locals = books.filter(l => sameBook(l, b))
    const names = [...b.titles, ...locals.map(l => l.title)]
    const busy = new Set()
    for (const [t, set] of measuredTitles) if (names.some(n => sameTitle(n, t))) set.forEach(d => busy.add(d))
    const info = { hidden: locals.some(l => l.private), title: locals[0]?.title ?? b.titles[0], busy }
    known.set(b.id, info)
    return info
  }
  for (const r of pagesPerEntry(rows)) {
    if (r.day < since) continue
    const info = infoOf(r.book)
    if (info.hidden || [-1, 0, 1].some(n => info.busy.has(shift(r.day, n)))) continue
    const before = old?.est?.[r.id]
    const sec = before?.[0] === r.count ? before[1] : Math.min(MAX_SECONDS, Math.round(r.count / pagesPerHour * 3600))
    est[r.id] = [r.count, sec]
    const d = days[r.day] ??= { read: 0, listen: 0 }
    d.read += sec
    const t = totals[r.book.id] ??= { title: info.title, type: 'epub', read: 0, listen: 0 }
    t.read += sec
    covers[info.title] = { image: r.book.image, author: r.book.author }
    const key = `${r.day}|${info.title}`
    perDay.set(key, (perDay.get(key) ?? 0) + sec)
  }
  const sessions = [...perDay].map(([key, sec]) => {
    const day = key.slice(0, 10), s = new Date(`${day}T12:00:00`).getTime()
    return { s, e: s + Math.min(sec, 11 * 3600) * 1000, b: null, t: key.slice(11), k: 'read', est: true }
  }).sort((a, b) => a.s - b.s)
  return { name: 'Hardcover', days, books: totals, sessions, covers, est }
}

export function parseJournalRow(j) {
  const m = j.metadata ?? {}
  const at = j.action_at ?? ''
  const local = at ? new Date(at) : null
  const day = j.journal_date?.slice(0, 10)
    ?? (local && `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`)
  if (!day || !j.book) return null
  return {
    id: j.id, day, at, round: m.user_book_read_id ?? null,
    pages: num(m.progress_pages), was: num(m.progress_pages_was),
    percent: num(m.progress_seconds) == null ? num(m.progress) : null,   // Hörbücher zählen hier nicht
    completion: m.source === 'completion',
  }
}

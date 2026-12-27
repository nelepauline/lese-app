// Bücherschrank „Gelesen“: eigene Bücher und gelesene Bücher von Hardcover
// zu einer Liste zusammenführen, ohne Doppelte.
//  - Steht ein Buch auf Hardcover als gelesen mit Datum, gilt dieses Datum
//    (mehrmals gelesen = mehrmals im Schrank).
//  - Nur in der App als gelesen markierte Bücher bleiben mit ihrem eigenen Datum.
//    Ausnahme 2026: Dort zählt nur, was bei Hardcover steht (die Daten aus der App
//    stimmten nicht). Ohne Anmeldung bei Hardcover bleiben die eigenen Daten.
//  - Private Bücher erscheinen auch über Hardcover nicht, solange das private Regal zu ist.
export const plain = s => (s ?? '').toLocaleLowerCase('de').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const words = s => plain(s).split(' ').filter(w => w.length > 2)

export function sameBook(local, hc) {
  if (local.hardcover?.bookId) return Number(local.hardcover.bookId) === hc.id
  const title = plain(local.title)
  if (!title || !hc.titles.some(t => plain(t) === title)) return false
  const mine = words(local.author), theirs = new Set(words(hc.author))
  return !mine.length || !theirs.size || mine.some(w => theirs.has(w))
}

// "2026-03-14" → Zeitpunkt mittags (Ortszeit), damit der Tag überall stimmt
export function dayToTime(day) {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(day ?? '')
  return m && Number(m[1]) > 1900 ? new Date(+m[1], m[2] - 1, +m[3], 12).getTime() : null
}

// books: alle Bücher der App, hcBooks: siehe api.readBooks()
// → { list: [{ key, book, at }], undated: Anzahl gelesener Hardcover-Bücher ohne Datum }
const HARDCOVER_ONLY_YEAR = 2026
export function buildReadShelf(books, hcBooks, showPrivate) {
  const bySync = new Map(books.filter(b => b.syncKey).map(b => [b.syncKey, b]))
  const seen = new Set(), used = new Set(), list = []
  let undated = 0
  for (const b of books) {
    if (seen.has(b.id)) continue
    // Buchpaar nur einmal (mit E-Book-Cover), frühestes Datum
    const partner = b.pair?.partnerKey ? bySync.get(b.pair.partnerKey) : null
    const members = partner && partner.pair?.partnerKey === b.syncKey ? [b, partner] : [b]
    members.forEach(m => seen.add(m.id))
    const hits = hcBooks.filter(h => members.some(m => sameBook(m, h)))
    hits.forEach(h => used.add(h))
    if (!showPrivate && members.some(m => m.private)) continue
    const main = members.find(m => m.type === 'epub') ?? b
    const book = { ...main, partner: members.find(m => m !== main) }
    const dates = [...new Set(hits.flatMap(h => h.finished))].map(dayToTime).filter(Boolean)
    if (dates.length) {
      for (const at of dates) list.push({ key: `${book.id}|${at}`, book: { ...book, readDate: at }, at })
      continue
    }
    const when = members.filter(m => m.read).map(m => m.readDate ?? m.readChangedAt).filter(Boolean)
    const at = when.length ? Math.min(...when) : null
    const skip = at && hcBooks.length > 0 && new Date(at).getFullYear() === HARDCOVER_ONLY_YEAR && !members.some(m => m.private)
    if (at && !skip) list.push({ key: book.id, book, at })
    else if (hits.length) undated++
  }
  for (const h of hcBooks) {
    if (used.has(h)) continue
    const dates = [...new Set(h.finished)].map(dayToTime).filter(Boolean)
    if (!dates.length) undated++
    for (const at of dates) list.push({
      key: `hc:${h.id}|${at}`, at,
      book: { id: `hc:${h.id}`, title: h.titles[0], author: h.author, image: h.image, fromHardcover: true, fileStored: false, readDate: at },
    })
  }
  return { list, undated }
}

// Bibliothek: Bücher, die nur auf Hardcover stehen, als Einträge für „Lese ich“ und
// „Gelesen“. Liegt das Buch schon in der App (auch privat), kommt es nicht doppelt –
// Ausnahme: In der App noch nicht „gelesen“, auf Hardcover schon → steht bei „Gelesen“.
export function hardcoverShelf(books, { read = [], now = [] }) {
  const entry = (h, extra) => ({
    id: `hc:${h.id}${extra.read ? '' : ':now'}`, type: 'epub', title: h.titles[0], author: h.author, image: h.image,
    series: h.series ?? '', seriesIndex: h.seriesIndex ?? '', fromHardcover: true, fileStored: true, hcSlug: h.slug, ...extra,
  })
  const out = []
  for (const h of now) if (!books.some(b => sameBook(b, h)))
    out.push(entry(h, { hcFraction: h.fraction, page: h.page, pages: h.pages, lastOpenedAt: h.updatedAt, addedAt: h.updatedAt }))
  for (const h of read) {
    const mine = books.filter(b => sameBook(b, h))
    if (mine.some(b => b.private || b.read)) continue
    const at = Math.max(0, ...h.finished.map(dayToTime).filter(Boolean)) || undefined
    out.push(entry(h, { read: true, readDate: at, lastOpenedAt: at ?? 1, addedAt: at ?? 1, localId: mine[0]?.id }))
  }
  return out
}

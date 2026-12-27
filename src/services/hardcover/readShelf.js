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

// Dateien heißen oft länger als bei Hardcover: „The Way of Kings: Book One of the Stormlight
// Archive“, „Stormlight Archive 01 - The Way of Kings“. Verglichen wird deshalb auch ohne
// Reihenname und Bandangabe. Andere Bandnummer, halbe Bände, Comics und Sammelbände
// sind nie dasselbe Buch.
const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eins: 1, zwei: 2, drei: 3, vier: 4, funf: 5 }
const FILLER = new Set('the a an of der die das des dem von book band buch volume vol novel roman series reihe serie saga'.split(' '))
const OTHER_EDITION = /\b(part|teil|graphic|comic|manga|box|boxset|collection|sammelband|omnibus|bundle|sampler|companion|trilogy|trilogie|leseprobe)\b/
const VOLUME = /\b(?:book|band|buch|volume|vol)\.? (\d+|[a-z]+)\b/
const seriesPhrase = s => plain(s).replace(/^(the|die|der|das) /, '')
const toNumber = w => /^\d+$/.test(w ?? '') ? Number(w) : NUMBERS[w] ?? null

function titleCore(title, phrases) {
  let t = ` ${plain(title)} `
  for (const p of phrases) if (p) t = t.replaceAll(` ${p} `, ' ')
  const named = toNumber(VOLUME.exec(t)?.[1])
  const all = t.trim().split(' ').filter(Boolean)
  const loose = all.map(toNumber).filter(n => n != null)
  return { text: all.filter(w => !FILLER.has(w) && toNumber(w) == null).join(' '), number: named ?? loose[0] ?? null }
}
const mainTitle = t => plain((t ?? '').split(/[:(–_]| - /)[0])

function similarTitle(a, b, aIndex, bIndex, phrases) {
  if (OTHER_EDITION.test(plain(a)) !== OTHER_EDITION.test(plain(b))) return false
  const x = titleCore(a, phrases), y = titleCore(b, phrases)
  const index = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null }
  const nx = x.number ?? index(aIndex), ny = y.number ?? index(bIndex)
  if (nx != null && ny != null && nx !== ny) return false
  // „Titel 2“ und „Titel“: ohne weitere Angabe lieber getrennt lassen
  if ((x.number ?? 1) !== (y.number ?? 1) && (nx == null || ny == null)) return false
  if (x.text && x.text === y.text) return true
  // „Titel“ und „Titel: Untertitel“ – aber nicht „Reihe“ und „Reihe: Titel“
  const pa = plain(a), pb = plain(b), ma = mainTitle(a), mb = mainTitle(b)
  const short = ma === pb ? pb : mb === pa ? pa : ''
  return short.length > 3 && !phrases.includes(seriesPhrase(short))
}

export function sameBook(local, hc) {
  const link = local.hardcover
  if (Number(link?.bookId) === hc.id || link?.same?.includes(hc.id)) return true
  const title = plain(local.title)
  if (!title) return false
  const mine = words(local.author), theirs = new Set(words(hc.author))
  const sameAuthor = mine.some(w => theirs.has(w))
  // Gleicher Titel: auch dann dasselbe Buch, wenn Hardcover es zweimal führt
  if (hc.titles.some(t => plain(t) === title)) return sameAuthor || (!link?.bookId && (!mine.length || !theirs.size))
  if (link?.bookId || !sameAuthor) return false
  const phrases = [...new Set([local.series, hc.series].map(seriesPhrase).filter(Boolean))]
  return hc.titles.some(t => similarTitle(local.title, t, local.seriesIndex, hc.seriesIndex, phrases))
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

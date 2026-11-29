// Buchpaar: ein E-Book und das passende Hörbuch teilen sich die Position.
//
// Umrechnung über die Kapitel: gleiche Kapitel werden an ihren Namen erkannt
// ("Erstes Kapitel: …" ↔ "Kapitel 1 – …" ↔ "1"), dazwischen wird gleichmäßig
// umgerechnet. Ohne passende Kapitel: einfach über den Anteil am ganzen Buch.
// Genau auf etwa eine halbe Seite – wortgenau geht es erst mit Storyteller-Dateien.
import { listBooks, getBook, updateBook, getProgress, putProgress } from '../db/db.js'
import { scheduleSync } from './sync/sync.js'

// ---- Verbinden / Lösen ----
// book.pair = { partnerKey (Fingerabdruck des anderen Buchs), linkedAt } | { removed: true, linkedAt }
export async function partnerOf(book) {
  const key = book?.pair?.partnerKey
  if (!key) return null
  return (await listBooks()).find(b => b.syncKey === key && b.id !== book.id) ?? null
}

export async function pairBooks(a, b) {
  const now = Date.now()
  // frühere Partner beider Bücher lösen
  for (const x of [a, b]) {
    const old = await partnerOf(x)
    if (old && old.id !== a.id && old.id !== b.id) await updateBook(old.id, { pair: { removed: true, linkedAt: now } })
  }
  await updateBook(a.id, { pair: { partnerKey: b.syncKey, linkedAt: now } })
  await updateBook(b.id, { pair: { partnerKey: a.syncKey, linkedAt: now } })
  scheduleSync(2000)
}

export async function unpair(book) {
  const now = Date.now()
  const p = await partnerOf(book)
  await updateBook(book.id, { pair: { removed: true, linkedAt: now } })
  if (p) await updateBook(p.id, { pair: { removed: true, linkedAt: now } })
  scheduleSync(2000)
}

// Vorschläge: Bücher des anderen Formats, die ähnlich heißen, zuerst
export async function pairCandidates(book) {
  const other = book.type === 'audiobook' ? 'epub' : 'audiobook'
  const words = s => new Set(normalize(s).split(' ').filter(w => w.length > 2))
  const mine = words(`${book.title} ${book.author ?? ''}`)
  return (await listBooks())
    .filter(b => b.type === other && b.syncKey && b.id !== book.id)
    .map(b => ({ book: b, score: [...words(`${b.title} ${b.author ?? ''}`)].filter(w => mine.has(w)).length }))
    .sort((x, y) => y.score - x.score || x.book.title.localeCompare(y.book.title, 'de'))
}

// ---- Kapitel-Namen vergleichbar machen ----
const NUMBER_WORDS = {
  eins: 1, ein: 1, erste: 1, erstes: 1, erster: 1, one: 1, first: 1,
  zwei: 2, zweite: 2, zweites: 2, zweiter: 2, two: 2, second: 2,
  drei: 3, dritte: 3, drittes: 3, dritter: 3, three: 3, third: 3,
  vier: 4, vierte: 4, viertes: 4, vierter: 4, four: 4, fourth: 4,
  fuenf: 5, fünf: 5, fuenfte: 5, fünfte: 5, fünftes: 5, five: 5, fifth: 5,
  sechs: 6, sechste: 6, sechstes: 6, six: 6, sixth: 6,
  sieben: 7, siebte: 7, siebtes: 7, seven: 7, seventh: 7,
  acht: 8, achte: 8, achtes: 8, eight: 8, eighth: 8,
  neun: 9, neunte: 9, neuntes: 9, nine: 9, ninth: 9,
  zehn: 10, zehnte: 10, zehntes: 10, ten: 10, tenth: 10,
  elf: 11, elfte: 11, elftes: 11, eleven: 11, zwölf: 12, zwoelf: 12, zwölfte: 12, zwölftes: 12, twelve: 12,
}
const ROMAN = /^(?=[ivxlc]+$)c{0,3}(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/

function normalize(s) {
  return (s ?? '').toLocaleLowerCase('de').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}
function romanToInt(r) {
  const v = { i: 1, v: 5, x: 10, l: 50, c: 100 }
  let n = 0
  for (let i = 0; i < r.length; i++) n += v[r[i]] < (v[r[i + 1]] ?? 0) ? -v[r[i]] : v[r[i]]
  return n
}
// Kapitelnummer aus einem Namen ("Kapitel 3", "Drittes Kapitel", "III", "3. Der Morgen")
function chapterNumber(label) {
  for (const w of normalize(label).split(' ')) {
    if (/^\d+$/.test(w)) return Number(w)
    if (NUMBER_WORDS[w]) return NUMBER_WORDS[w]
    if (ROMAN.test(w) && w.length <= 6) return romanToInt(w)
  }
  return null
}

// Paare von Ankerpunkten (Anteil im E-Book ↔ Anteil im Hörbuch)
function anchors(epubChapters, audioChapters) {
  const pairs = []
  const usedA = new Set()
  for (const e of epubChapters) {
    const en = normalize(e.label), num = chapterNumber(e.label)
    let match = audioChapters.findIndex((a, i) => !usedA.has(i) && normalize(a.label) === en)
    if (match < 0 && num != null) match = audioChapters.findIndex((a, i) => !usedA.has(i) && chapterNumber(a.label) === num)
    if (match >= 0) { usedA.add(match); pairs.push([e.f, audioChapters[match].f]) }
  }
  // Gleich viele Kapitel, aber keine Namen passen → der Reihe nach zuordnen
  if (pairs.length < 2 && epubChapters.length > 1 && epubChapters.length === audioChapters.length)
    return epubChapters.map((e, i) => [e.f, audioChapters[i].f])
  // nur monoton steigende Paare behalten
  pairs.sort((x, y) => x[0] - y[0])
  const mono = []
  for (const p of pairs) if (!mono.length || p[1] > mono.at(-1)[1]) mono.push(p)
  return mono
}

function interpolate(points, x) {
  const pts = [[0, 0], ...points.filter(p => p[0] > 0 && p[0] < 1 && p[1] > 0 && p[1] < 1), [1, 1]]
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]
    if (x <= x1) return x1 === x0 ? y0 : y0 + (y1 - y0) * (x - x0) / (x1 - x0)
  }
  return 1
}

const epubChaptersOf = book => (book.chapterMap ?? []).map(c => ({ label: c.label, f: c.f }))
const audioChaptersOf = book => {
  const d = book.duration || 0
  return d ? (book.chapters ?? []).map(c => ({ label: c.title, f: c.start / d })) : []
}

// Anteil im E-Book → Anteil im Hörbuch (und umgekehrt)
export function epubToAudio(epub, audio, f) {
  return interpolate(anchors(epubChaptersOf(epub), audioChaptersOf(audio)), f)
}
export function audioToEpub(epub, audio, f) {
  const pts = anchors(epubChaptersOf(epub), audioChaptersOf(audio)).map(([a, b]) => [b, a])
  return interpolate(pts, f)
}

// ---- Wechseln ----
// Position des Partners aus der eigenen Position berechnen und speichern.
// Gibt den Partner zurück (oder null).
export async function handOver(bookId) {
  const book = await getBook(bookId)
  const partner = await partnerOf(book)
  const prog = await getProgress(bookId)
  if (!partner || !prog) return partner
  const now = Date.now()
  if (book.type === 'epub') {
    const f = epubToAudio(book, partner, prog.fraction ?? 0)
    await putProgress(partner.id, { fraction: f, position: f * (partner.duration || 0), chapter: '', updatedAt: now, from: 'pair' })
  } else {
    const f = audioToEpub(partner, book, prog.fraction ?? 0)
    await putProgress(partner.id, { fraction: f, chapter: '', updatedAt: now, from: 'pair' })
  }
  scheduleSync(2000)
  return partner
}

// Beim Öffnen: War ich im Partner-Buch zuletzt weiter? → Angebot
// Ergebnis: null oder { partner, fraction (eigenes Format), where }
export async function newerPartnerPosition(bookId) {
  const book = await getBook(bookId)
  const partner = await partnerOf(book)
  if (!partner) return null
  const [mine, theirs] = await Promise.all([getProgress(bookId), getProgress(partner.id)])
  if (!theirs || theirs.from === 'pair') return null
  if (mine && (mine.updatedAt ?? 0) >= (theirs.updatedAt ?? 0) - 30_000) return null
  const f = book.type === 'epub'
    ? audioToEpub(book, partner, theirs.fraction ?? 0)
    : epubToAudio(partner, book, theirs.fraction ?? 0)
  if (mine && Math.abs((mine.fraction ?? 0) - f) < 0.003) return null
  return { partner, fraction: f, chapter: theirs.chapter ?? '', updatedAt: theirs.updatedAt }
}

// Kapitel-Anfänge des E-Books merken (für die Umrechnung)
export async function rememberEpubChapters(bookId, chapterMap) {
  const book = await getBook(bookId)
  if (!book || JSON.stringify(book.chapterMap) === JSON.stringify(chapterMap)) return
  await updateBook(bookId, { chapterMap })
}

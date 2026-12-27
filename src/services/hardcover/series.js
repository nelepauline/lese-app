// Angaben der Bücher bei „Will ich lesen“ mit Hardcover prüfen:
// Serie, Band und fehlende Autor:innen ergänzen – und je Reihe merken, wie viele
// Teile es gibt und wie viele davon erst geplant sind.
//  - Automatisch ergänzt wird nur, was leer ist. Weicht etwas ab, steht es unter
//    „Angaben prüfen“ in der Ansicht und wird erst nach dem Antippen geändert.
//  - Private Bücher werden nie abgefragt.
import { useSyncExternalStore } from 'react'
import { listBooks } from '../../db/db.js'
import { saveBookMeta, seriesNumber } from '../bookMeta.js'
import { canAsk, askSearch, askSeries } from './hardcover.js'
import { plain } from './readShelf.js'

const KEY = 'lese-app:hc-series'   // { books: { [id]: { for, hc, at } }, series: { [id]: { name, vols, at } } }
const DAY = 86_400_000
const load = () => { try { return { books: {}, series: {}, ...JSON.parse(localStorage.getItem(KEY)) } } catch { return { books: {}, series: {} } } }
let data = load()
let state = { busy: null, version: 0 }
const listeners = new Set()
const set = p => { state = { ...state, ...p, version: state.version + 1 }; listeners.forEach(l => l()) }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(data)) } catch { /* egal */ } }
const subscribe = cb => { listeners.add(cb); return () => listeners.delete(cb) }
export const useSeriesState = () => useSyncExternalStore(subscribe, () => state)

const words = s => plain(s).split(' ').filter(w => w.length > 2)
const baseTitle = t => plain((t ?? '').split(/[:(–]| - /)[0])
export const sigOf = b => [b.title, b.author, b.isbn].map(x => x ?? '').join('|')

// Treffer nur übernehmen, wenn Titel UND Autor:in (oder die ISBN) wirklich passen
export function pickHit(book, hits) {
  const isbn = (book.isbn ?? '').replace(/[^\dX]/gi, '')
  if (isbn.length >= 10) { const h = hits.find(x => (x.isbns ?? []).includes(isbn)); if (h) return h }
  const mine = [plain(book.title), baseTitle(book.title)].filter(Boolean)
  const me = words(book.author)
  return hits.find(h => {
    const titles = [h.title, ...(h.altTitles ?? [])]
    const exact = titles.some(t => mine.includes(plain(t)))
    const loose = titles.some(t => baseTitle(t).length > 3 && mine.includes(baseTitle(t)))
    if (!exact && !loose) return false
    const them = new Set(words(h.authors))
    return me.length ? me.some(w => them.has(w)) : exact
  }) ?? null
}

// Bände einer Reihe: nur ganze Nummern ab 1, keine Sammelbände oder Kurzgeschichten
export function countVolumes(rows, today = new Date().toISOString().slice(0, 10)) {
  const map = new Map()
  for (const r of rows) {
    const n = r.position
    if (!Number.isInteger(n) || n < 1 || r.compilation || r.book?.compilation || r.book?.canonical_id) continue
    const date = r.book?.release_date ?? (r.book?.release_year ? `${r.book.release_year}-12-31` : null)
    const out = date ? (date <= today || (!r.book.release_date && r.book.release_year <= +today.slice(0, 4))) : null
    const cur = map.get(n)
    if (!cur || (out && !cur.out) || (r.book.users_count ?? 0) > cur.users && !!out === !!cur.out)
      map.set(n, { n, title: r.book?.title ?? '', date: out ? null : date, out: !!out, users: r.book?.users_count ?? 0 })
  }
  const vols = [...map.values()].sort((a, b) => a.n - b.n)
  // Kein Datum, aber spätere Bände gibt es schon → erschienen, nur nicht eingetragen
  const lastOut = Math.max(0, ...vols.filter(v => v.out).map(v => v.n))
  return vols.map(({ users: _u, ...v }) => ({ ...v, out: v.out || v.n < lastOut }))
}

export function seriesInfo(book) {
  const b = data.books[book.id]
  const s = b?.hc?.seriesId && data.series[b.hc.seriesId]
  return s?.vols?.length > 1 ? { ...s, id: b.hc.seriesId, pos: seriesNumber(book), out: s.vols.filter(v => v.out).length, planned: s.vols.filter(v => !v.out).length } : null
}

// Abweichungen zum Bestätigen: [{ book, changes: { feld: [alt, neu] } }] und nicht gefundene Bücher
export function reviewList(books) {
  const diff = [], unknown = []
  for (const b of books) {
    const e = data.books[b.id]
    if (!e || e.for !== sigOf(b)) continue
    if (!e.hc) { unknown.push(b); continue }
    const want = wanted(b, e.hc, books)
    const changes = Object.fromEntries(Object.entries(want).filter(([k, v]) => v && b[k] && !same(k, b[k], v) && !(e.keep ?? []).includes(`${k}:${v}`)).map(([k, v]) => [k, [b[k], v]]))
    if (Object.keys(changes).length) diff.push({ book: b, changes })
  }
  return { diff, unknown }
}
const same = (k, a, b) => k === 'seriesIndex' ? parseFloat(a) === parseFloat(b) : k === 'author' ? words(a).some(w => words(b).includes(w)) : plain(a) === plain(b)

// Name der Reihe: so, wie du sie schon nennst (z. B. deutsch), sonst wie bei Hardcover
function wanted(book, hc, all) {
  const mine = all.find(b => b.id !== book.id && b.series && data.books[b.id]?.hc?.seriesId === hc.seriesId && hc.seriesId)
  return { author: hc.authors, series: hc.seriesId ? (mine?.series ?? hc.series) : '', seriesIndex: hc.seriesId && hc.pos != null ? String(hc.pos) : '' }
}
export async function applyChanges(book, changes) {
  await saveBookMeta(book.id, { ...book, ...Object.fromEntries(Object.entries(changes).map(([k, [, v]]) => [k, v])) })
  set({})
}
export function keepMine(book, changes) {
  const e = data.books[book.id]
  if (e) e.keep = [...(e.keep ?? []), ...Object.entries(changes).map(([k, [, v]]) => `${k}:${v}`)]
  save(); set({})
}

let running = null
// Im Hintergrund, höchstens etwa eine Anfrage pro Sekunde. force = alles neu prüfen
export function checkSeries({ force = false, onSaved } = {}) {
  if (!canAsk()) return Promise.resolve()
  return running ??= (async () => {
    try {
      const isWant = b => !b.private && !b.read && b.shelf === 'want'
      const all = (await listBooks()).filter(b => !b.private)
      const want = all.filter(isWant)
      const now = Date.now()
      const todo = want.filter(b => { const e = data.books[b.id]; return force || !e || e.for !== sigOf(b) || now - e.at > (e.hc ? 90 : 14) * DAY })
      for (const [i, b] of todo.entries()) {
        set({ busy: { done: i, total: todo.length } })
        let hit = null
        if (b.isbn) { hit = pickHit(b, await askSearch(b.isbn)); await pause() }
        if (!hit) { hit = pickHit(b, await askSearch([b.title, b.author?.split(',')[0]].filter(Boolean).join(' '))); await pause() }
        const hc = hit && { id: hit.id, title: hit.title, authors: hit.authors, series: hit.seriesName, seriesId: hit.seriesId, pos: hit.seriesPos }
        data.books[b.id] = { ...(force ? {} : { keep: data.books[b.id]?.keep }), for: sigOf(b), hc, at: now }
        save()
        if (hc) {
          const add = Object.fromEntries(Object.entries(wanted(b, hc, all)).filter(([k, v]) => v && !b[k]))
          if (add.seriesIndex && b.series && !same('series', b.series, wanted(b, hc, all).series)) delete add.seriesIndex
          if (Object.keys(add).length) {
            await saveBookMeta(b.id, { ...b, ...add })
            Object.assign(b, add)
            data.books[b.id].for = sigOf(b); save()
            onSaved?.()
          }
        }
      }
      // Bände je Reihe (einmal pro Woche auffrischen)
      const ids = [...new Set(want.map(b => data.books[b.id]?.hc?.seriesId).filter(Boolean))]
      for (const id of ids) {
        if (!force && now - (data.series[id]?.at ?? 0) < 7 * DAY) continue
        const s = await askSeries(id)
        if (s) { data.series[id] = { name: s.name, done: !!s.is_completed, vols: countVolumes(s.book_series), at: now }; save(); set({}) }
        await pause()
      }
      // gelöschte Bücher vergessen
      const have = new Set(all.map(b => b.id))
      for (const id of Object.keys(data.books)) if (!have.has(id)) delete data.books[id]
      save()
    } catch (err) { if (err?.code !== 'offline') console.warn('Serien konnten nicht geprüft werden', err) }
    finally { running = null; set({ busy: null }) }
  })()
}
const pause = () => new Promise(r => setTimeout(r, 1100))

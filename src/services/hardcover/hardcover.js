// Hardcover-Abgleich (Etappe 4):
//  - Fortschritt: höchstens einmal pro Minute (und beim Schließen) an Hardcover,
//    nur für Bücher, die dort auf "Lese ich" stehen. Den Status setzt du selbst.
//  - Zitate (Kategorie "Zitate") → Lesetagebuch als "quote",
//    Momente (Markierung mit Reaktion) → "note". Sichtbar nur für Follower.
//    Ändern/Löschen der Markierung ändert/löscht auch den Eintrag.
//  - Jedes Buch wird einmal mit einem Hardcover-Buch verknüpft (Vorschlag +
//    Bestätigen). Die Verknüpfung läuft über den Geräte-Abgleich mit.
import { useSyncExternalStore } from 'react'
import * as api from './api.js'
import { getBook, updateBook, getProgress, listBooks, listHighlights, putHighlight, getHighlight } from '../../db/db.js'
import { buildHardcoverStats } from './readingDays.js'
import { dayKey, setHardcoverStats, hardcoverStats, measuredDays } from '../stats.js'
import { paceSummary } from '../pace.js'
import { registerSyncTarget } from '../progress.js'
import { newerKindleProgress } from '../koreader/kindle.js'
import { reactionEmoji, REACTIONS, getCategoryData } from '../highlights.js'

const USER_KEY = 'lese-app:hc-user'        // { id, username }
const OPTS_KEY = 'lese-app:hc-options'     // { journal: true }
const SENT_KEY = 'lese-app:hc-sent'        // { bookId: { value, at } } zuletzt gesendeter Fortschritt

const load = (key, fb) => { try { return JSON.parse(localStorage.getItem(key)) ?? fb } catch { return fb } }
const save = (key, v) => { try { v == null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(v)) } catch { /* egal */ } }

// Fortschritt beim Lesen höchstens alle 10 Min. senden (Akku) – beim Verlassen
// des Buchs bzw. bei Pause im Hörbuch wird sofort gesendet.
export const PROGRESS_INTERVAL = 10 * 60_000
export const PRIVACY_FOLLOWERS = 2

// ---- Zustand für die Oberfläche ----
let state = {
  configured: api.isConfigured(),
  signedIn: api.hasSession(),
  journalAllowed: api.canReadJournal(),   // darf das Lesetagebuch lesen
  user: load(USER_KEY, null),
  options: { journal: true, ...load(OPTS_KEY, {}) },
  lastSent: null,         // { title, text, at }
  error: null,
  justSignedIn: false,
}
const listeners = new Set()
function setState(patch) { state = { ...state, ...patch }; listeners.forEach(l => l()) }
const subscribe = cb => { listeners.add(cb); return () => listeners.delete(cb) }
export const useHardcover = () => useSyncExternalStore(subscribe, () => state)
export const hardcoverReady = () => state.configured && state.signedIn && !!state.user

function fail(err) {
  if (err?.code === 'login') setState({ signedIn: false })
  setState({ error: err?.message || String(err) })
}

// ---- Anmelden / Abmelden ----
export const signIn = () => api.signIn().catch(err => { fail(err); throw err })
export function signOut() {
  api.signOut()
  save(USER_KEY, null)
  save(READ_KEY, null)
  save(NOW_KEY, null)
  nowCache = { list: [], at: 0 }
  save(DAYS_KEY, null)
  readCache = { list: [], at: 0 }
  setState({ signedIn: false, user: null, error: null })
}
export function setOptions(patch) {
  const options = { ...state.options, ...patch }
  save(OPTS_KEY, options)
  setState({ options })
}

async function ensureUser() {
  if (state.user?.id) return state.user
  const user = await api.me()
  if (!user) throw new api.HardcoverError('auth', 'Hardcover-Konto konnte nicht gelesen werden.')
  save(USER_KEY, user)
  setState({ user })
  return user
}

// ---- Gelesene Bücher (für den Bücherschrank in der Statistik) ----
// Die letzte Liste bleibt gespeichert, damit der Schrank auch offline voll ist.
const READ_KEY = 'lese-app:hc-read'        // { list, at }
let readCache = load(READ_KEY, { list: [], at: 0 })
export const readBooksCached = () => (state.signedIn ? readCache.list : [])
let readLoading = null
// → neue Liste, oder null (nicht angemeldet, noch frisch oder Fehler)
export function refreshReadBooks(maxAge = 5 * 60_000) {
  if (!state.configured || !state.signedIn || Date.now() - readCache.at < maxAge) return Promise.resolve(null)
  return readLoading ??= (async () => {
    try {
      const user = await ensureUser()
      const list = await api.readBooks(user.id)
      if (!state.signedIn) return null
      readCache = { list, at: Date.now() }
      save(READ_KEY, readCache)
      return list
    } catch (err) {
      if (err?.code === 'offline') return null   // alter Stand bleibt sichtbar
      fail(err)
      return null
    } finally { readLoading = null }
  })()
}

// ---- Gerade auf Hardcover gelesen (für die Bibliothek) ----
const NOW_KEY = 'lese-app:hc-now'        // { list, at }
let nowCache = load(NOW_KEY, { list: [], at: 0 })
export const readingNowCached = () => (state.signedIn ? nowCache.list : [])
let nowLoading = null
export function refreshReadingNow(maxAge = 5 * 60_000) {
  if (!state.configured || !state.signedIn || Date.now() - nowCache.at < maxAge) return Promise.resolve(null)
  return nowLoading ??= (async () => {
    try {
      const user = await ensureUser()
      const list = await api.readingNow(user.id)
      if (!state.signedIn) return null
      nowCache = { list, at: Date.now() }
      save(NOW_KEY, nowCache)
      return list
    } catch (err) {
      if (err?.code !== 'offline') fail(err)
      return null
    } finally { nowLoading = null }
  })()
}

// Für die Serien-Prüfung (series.js)
export const canAsk = () => state.configured && state.signedIn && navigator.onLine !== false
export const askSearch = q => api.searchBooks(q)
export const askSeries = id => api.seriesBooks(id)

// ---- Lesetage echter Bücher (Kalender, Tagesziel, Streak) ----
const DAYS_KEY = 'lese-app:hc-days'        // { at } letzter Abruf
const DAYS_BACK = 180                      // so lange hebt die App auch gemessene Zeiträume auf
let daysLoading = null
export function refreshReadingDays(maxAge = 10 * 60_000) {
  if (!state.configured || !state.signedIn || !state.journalAllowed) return Promise.resolve()
  if (Date.now() - (load(DAYS_KEY, null)?.at ?? 0) < maxAge) return Promise.resolve()
  return daysLoading ??= (async () => {
    try {
      const user = await ensureUser()
      const from = Date.now() - DAYS_BACK * 86_400_000
      const rows = await api.readingDays(user.id, from)
      if (!state.signedIn) return
      const books = await listBooks()
      setHardcoverStats(buildHardcoverStats({
        rows, books, measured: measuredDays(), old: hardcoverStats(),
        since: dayKey(new Date(from + 86_400_000)),   // erster ganz abgefragter Tag
        pagesPerHour: Math.min(120, Math.max(15, paceSummary()?.pagesPerHour ?? 40)),
      }))
      save(DAYS_KEY, { at: Date.now() })
    } catch (err) {
      if (err?.code === 'scope') { api.setJournalAllowed(false); setState({ journalAllowed: false }) }
      else if (err?.code !== 'offline') fail(err)
    } finally { daysLoading = null }
  })()
}
// Erlaubnis für das Lesetagebuch holen (führt kurz zu Hardcover)
export const allowJournal = () => api.signIn({ journal: true }).catch(fail)

// ---- Bücher verknüpfen ----
// book.hardcover = { bookId, title, authors, image, pages, audioSeconds, linkedAt } | { skipped: true, linkedAt }
export const linkOf = book => (book?.hardcover?.bookId ? book.hardcover : null)
export const needsLink = book => hardcoverReady() && !book?.private && !book?.hardcover?.bookId && !book?.hardcover?.skipped

export function searchQueryFor(book) {
  if (book.isbn) return book.isbn
  return [book.title, book.author?.split(',')[0]].filter(Boolean).join(' ')
}
export const search = q => api.searchBooks(q).catch(err => { fail(err); throw err })

export async function linkBook(bookId, hit) {
  const link = hit
    ? { bookId: hit.id, title: hit.title, authors: hit.authors, image: hit.image, pages: hit.pages, audioSeconds: hit.audioSeconds, linkedAt: Date.now() }
    : { skipped: true, linkedAt: Date.now() }
  const same = (await getBook(bookId))?.hardcover?.same   // von Hand zusammengeführt: bleibt
  await updateBook(bookId, { hardcover: { ...link, ...(same && { same }) } })
  scheduleDeviceSync()
  if (hit) { backfillJournal(bookId).catch(fail); pushProgressSoon(bookId, 2000) }
  return link
}
// Lösen: als "entfernt" merken (damit es auch auf anderen Geräten gelöst wird)
export const unlinkBook = bookId => updateBook(bookId, { hardcover: { removed: true, linkedAt: Date.now() } }).then(scheduleDeviceSync)

// „Gelesen“: Eintrag von Hardcover und Buch der App von Hand zusammenführen.
// Merkt sich nur, dass es dasselbe Buch ist, und sendet nichts an Hardcover.
export async function mergeWith(bookId, hcId) {
  const { hardcover: old } = await getBook(bookId)
  await updateBook(bookId, { hardcover: { ...old, same: [...new Set([...(old?.same ?? []), hcId])], linkedAt: Date.now() } })
  scheduleDeviceSync()
}
export async function splitFrom(bookId) {
  const { same: _s, ...old } = (await getBook(bookId)).hardcover ?? {}
  await updateBook(bookId, { hardcover: { ...old, linkedAt: Date.now() } })
  scheduleDeviceSync()
}

// Geräte-Abgleich anstoßen (ohne harte Abhängigkeit, um Zyklen klein zu halten)
let deviceSync = () => {}
export const setDeviceSyncHook = fn => { deviceSync = fn }
const scheduleDeviceSync = () => deviceSync()

// ---- Fortschritt ----
const timers = new Map()      // bookId → Timer
const lastPush = new Map()    // bookId → Zeitpunkt
const stateCache = new Map()  // bookId → { value, at } (user_book/read für 10 Min. merken)

function pushProgressSoon(bookId, delay) {
  if (!hardcoverReady()) return
  const since = Date.now() - (lastPush.get(bookId) ?? 0)
  const wait = delay ?? Math.max(0, PROGRESS_INTERVAL - since)
  if (timers.has(bookId)) return
  timers.set(bookId, setTimeout(() => { timers.delete(bookId); pushProgress(bookId).catch(fail) }, wait))
}

function flushAll() {
  for (const [bookId, t] of timers) { clearTimeout(t); timers.delete(bookId); pushProgress(bookId).catch(() => {}) }
}

async function cachedState(userId, hcBookId, fresh) {
  const c = stateCache.get(hcBookId)
  if (!fresh && c && Date.now() - c.at < 10 * 60_000) return c.value
  const value = await api.readingState(userId, hcBookId)
  stateCache.set(hcBookId, { value, at: Date.now() })
  return value
}

// Welche Ausgabe (Edition) zählt? Die der Lese-Runde, sonst die im Regal
// gewählte, sonst die Standard-Ausgabe passend zum Format.
function pickEdition(st, audio, link) {
  if (audio) {
    const e = [st.read.edition, st.userEdition, st.defaults.audio].find(x => x?.seconds)
    return { edition: e ?? null, total: e?.seconds ?? st.defaults.seconds ?? link.audioSeconds ?? null }
  }
  const e = [st.read.edition, st.userEdition, st.defaults.ebook, st.defaults.physical].find(x => x?.pages)
  return { edition: e ?? null, total: e?.pages ?? st.defaults.pages ?? link.pages ?? null }
}

const report = (book, text, extra = {}) => setState({ lastSent: { title: book.title, text, at: Date.now(), ...extra } })

// force: Minuten-Regel und "schon gesendet" ignorieren (Knopf "jetzt senden")
export async function pushProgress(bookId, { force = false } = {}) {
  if (!hardcoverReady()) return
  const book = await getBook(bookId)
  if (book?.private) return   // privates Regal: nie an Hardcover
  const link = linkOf(book)
  if (!link) { if (force) report(book ?? { title: '?' }, 'nicht gesendet – Buch ist nicht mit Hardcover verknüpft', { skipped: true }); return }
  const progress = await getProgress(bookId)
  if (!progress) { if (force) report(book, 'nicht gesendet – noch kein Fortschritt gespeichert', { skipped: true }); return }
  lastPush.set(bookId, Date.now())
  backfillJournal(bookId).catch(fail)
  // Den Kindle-Stand meldet das Hardcover-Plugin in KOReader selbst. Hier nur
  // aufpassen, dass ein älterer Stand aus der App ihn nicht überschreibt.
  if (newerKindleProgress(bookId, progress)) return report(book, 'nicht gesendet – auf dem Kindle wurde zuletzt gelesen', { skipped: true })
  const user = await ensureUser()
  let st = await cachedState(user.id, link.bookId, force)
  if (!st || st.statusId !== 2 || !st.read) st = await cachedState(user.id, link.bookId, true)
  if (!st) return report(book, 'nicht gesendet – das Buch ist nicht in deiner Hardcover-Bibliothek', { skipped: true })
  if (st.statusId !== 2) return report(book, 'nicht gesendet – steht auf Hardcover nicht auf „Lese ich“', { skipped: true })
  if (!st.read) return report(book, 'nicht gesendet – Hardcover hat keine laufende Lese-Runde (Status einmal neu auf „Lese ich“ setzen)', { skipped: true })

  const audio = book.type === 'audiobook'
  const { edition, total } = pickEdition(st, audio, link)
  // Lese-Runde steht auf einer Ausgabe im anderen Format (z. B. erst Hörbuch
  // gehört, jetzt im E-Book bzw. Storyteller-Buch weiter)?
  const wrongFormat = !!st.read.edition && (audio ? !st.read.edition.seconds : !st.read.edition.pages)
  const frac = Math.min(1, Math.max(0, progress.fraction ?? 0))
  const object = {}
  let label
  if (audio) {
    const seconds = Math.round(total ? frac * total : (progress.position ?? 0))
    if (!force && !wrongFormat && seconds === st.read.seconds) return
    object.progress_seconds = seconds
    label = `${Math.round(frac * 100)} % gehört`
  } else {
    if (!total) return report(book, 'nicht gesendet – Hardcover kennt die Seitenzahl nicht (auf Hardcover eine Ausgabe wählen)', { skipped: true })
    // Nicht versehentlich "fertig" melden, solange das Ende nicht erreicht ist
    const pages = frac >= 0.995 ? total : Math.min(total - 1, Math.max(1, Math.round(frac * total)))
    if (!force && !wrongFormat && pages === st.read.pages) return
    object.progress_pages = pages
    label = `Seite ${pages} von ${total}`
  }
  // Lese-Runde ohne Ausgabe – oder mit einer Ausgabe im anderen Format (z. B. erst
  // Hörbuch gehört, jetzt im E-Book bzw. Storyteller-Buch weiter): passende
  // Ausgabe mitschicken. Sonst zeigt Hardcover weiter den alten Stand an
  // (bei einer Hörbuch-Ausgabe zählen nur die Minuten, nicht die Seiten).
  if ((!st.read.edition || wrongFormat) && edition?.id && edition.id !== st.read.edition?.id) object.edition_id = edition.id

  const sent = load(SENT_KEY, {})
  // mit der Lese-Runde: nach einer neuen Runde auf Hardcover wird wieder gesendet
  const value = JSON.stringify({ read: st.read.id, ...object })
  if (!force && sent[bookId]?.value === value) return
  try {
    const r = await api.updateRead(st.read.id, object)
    if (r && object.progress_pages != null && r.progress_pages != null && r.progress_pages !== object.progress_pages)
      throw new api.HardcoverError('graphql', `Hardcover hat ${r.progress_pages} statt ${object.progress_pages} Seiten gespeichert`)
  } catch (err) {
    report(book, `Fehler beim Senden: ${err.message || err}`, { failed: true })
    throw err
  }
  st.read = {
    ...st.read,
    pages: object.progress_pages ?? st.read.pages,
    seconds: object.progress_seconds ?? st.read.seconds,
    edition: object.edition_id ? edition : st.read.edition,
  }
  sent[bookId] = { value, at: Date.now() }
  save(SENT_KEY, sent)
  report(book, label)
  setState({ error: null })
}

// Knopf im Einstellungsfenster: zuletzt geöffnetes verknüpftes Buch sofort senden
export async function pushLatestNow() {
  const books = (await listBooks()).filter(b => linkOf(b)).sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
  if (!books.length) { setState({ lastSent: { title: '–', text: 'Noch kein Buch mit Hardcover verknüpft', at: Date.now(), skipped: true } }); return }
  await pushProgress(books[0].id, { force: true }).catch(fail)
}

// ---- Lesetagebuch: Zitate und Momente ----
// Was soll aus dieser Markierung werden? → { event, entry } oder null
//  - Zitate (Kategorie "Zitate"): EIN Eintrag als "quote"; Reaktion und
//    Notiz stehen darunter, z. B. "— 🤯 krass · meine Notiz"
//  - Momente (Kategorie "Momente" oder Markierung mit Reaktion): "note",
//    z. B. "🤯 krass: „…“"
export function journalFor(h, categories = getCategoryData().list) {
  if (h.position != null) return null // Hörbuch-Markierungen: nicht gewünscht
  const text = (h.text ?? '').trim()
  if (!text) return null
  const emo = h.reaction ? `${reactionEmoji(h.reaction)} ${REACTIONS.find(r => r[0] === h.reaction)?.[2] ?? ''}`.trim() : ''
  const note = (h.note ?? '').trim()
  if (h.catId === 'quotes') {
    const extra = [emo, note].filter(Boolean).join(' · ')
    return { event: 'quote', entry: extra ? `${text}\n\n— ${extra}` : text }
  }
  const isMomentCat = /^moment/i.test(categories.find(c => c.id === h.catId)?.name ?? '')
  if (isMomentCat || h.reaction) {
    return { event: 'note', entry: `${emo ? `${emo}: ` : ''}„${text}“${note ? `\n${note}` : ''}` }
  }
  return null
}

const journalQueue = new Map() // highlightId → Promise (nacheinander)
// Sofort gemerkte Hardcover-IDs (zusätzlich zur Datenbank) – verhindert
// doppeltes Hochladen, falls die Markierung gerade parallel gespeichert wird
const journalIds = new Map()  // highlightId → { id, event }

// Nach jeder Änderung einer Markierung aufrufen
export function highlightChanged(h) {
  if (!hardcoverReady() || !state.options.journal) return
  const prev = journalQueue.get(h.id) ?? Promise.resolve()
  const next = prev.then(() => syncHighlight(h.id)).catch(fail)
  journalQueue.set(h.id, next)
}

export function highlightRemoved(h) {
  if (!hardcoverReady() || !h.hcJournalId) return
  api.deleteJournal(h.hcJournalId).catch(fail)
}

async function syncHighlight(id) {
  const h = await getHighlight(id)
  if (!h) return
  const book = await getBook(h.bookId)
  if (book?.private) return   // privates Regal: nie an Hardcover
  const link = linkOf(book)
  if (!link) return // wird nach dem Verknüpfen nachgeholt
  const want = journalFor(h)
  const sentText = want ? `${want.event}|${want.entry}` : ''
  if (sentText === (h.hcSent ?? '') && (!!h.hcJournalId === !!want)) return
  const known = journalIds.get(h.id)
  let hcJournalId = h.hcJournalId ?? known?.id ?? null
  const hcEvent = h.hcJournalId ? h.hcEvent : known?.event ?? h.hcEvent
  if (!want && hcJournalId) { await api.deleteJournal(hcJournalId); hcJournalId = null; journalIds.delete(h.id) }
  else if (want && hcJournalId && hcEvent === want.event) await api.updateJournal(hcJournalId, want.entry, PRIVACY_FOLLOWERS)
  else if (want) {
    if (hcJournalId) await api.deleteJournal(hcJournalId).catch(() => {})
    hcJournalId = await api.insertJournal({ bookId: link.bookId, event: want.event, entry: want.entry, privacy: PRIVACY_FOLLOWERS })
    journalIds.set(h.id, { id: hcJournalId, event: want.event })
  }
  // Merken, was gesendet wurde (läuft über den Geräte-Abgleich mit, damit
  // andere Geräte nicht doppelt hochladen)
  // Frisch lesen und nur die Hardcover-Angaben ergänzen (nichts überschreiben)
  const latest = (await getHighlight(h.id)) ?? h
  await putHighlight({ ...latest, hcJournalId, hcEvent: want?.event ?? null, hcSent: sentText, updatedAt: Date.now() })
  if (want) setState({ lastSent: { title: book.title, text: want.event === 'quote' ? 'Zitat hochgeladen' : 'Moment hochgeladen', at: Date.now() }, error: null })
  scheduleDeviceSync()
}

// Nach dem Verknüpfen (und bei jedem Fortschritt): noch nicht hochgeladene
// oder geänderte Zitate/Momente dieses Buchs nachholen – z. B. nach einem
// Upload ohne Internet
async function backfillJournal(bookId) {
  if (!state.options.journal) return
  for (const h of await listHighlights(bookId)) {
    const want = journalFor(h)
    const sentText = want ? `${want.event}|${want.entry}` : ''
    if (sentText !== (h.hcSent ?? '') && (want || h.hcJournalId)) highlightChanged(h)
  }
}

// ---- Start (einmal in main.jsx) ----
let started = false
export async function initHardcover() {
  if (started) return
  started = true
  registerSyncTarget({ push: async bookId => pushProgressSoon(bookId) })
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll() })
  addEventListener('pagehide', flushAll)
  try {
    if (await api.handleRedirect()) {
      save(DAYS_KEY, null)
      setState({ signedIn: true, justSignedIn: true, error: null, journalAllowed: api.canReadJournal() })
      await ensureUser()
    }
  } catch (err) { fail(err) }
  if (hardcoverReady() || state.signedIn) ensureUser().then(() => refreshReadingDays()).catch(fail)
}

// Buch verlassen (zurück zur Bibliothek, App in den Hintergrund, Hörbuch
// pausiert): sofort senden – ohne auf die Minuten-Regel zu warten.
// Unveränderter Fortschritt wird dabei nicht doppelt geschickt.
export function pushNow(bookId) {
  const t = timers.get(bookId)
  if (t) { clearTimeout(t); timers.delete(bookId) }
  return pushProgress(bookId).catch(fail)
}
export const flushBook = pushNow

export const clearError = () => setState({ error: null })

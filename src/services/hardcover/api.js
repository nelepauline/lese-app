// Verbindung zu Hardcover (hardcover.app): Anmeldung und GraphQL-Anfragen.
// Anmeldung mit OAuth "Authorization Code + PKCE" für Web-Apps – so empfiehlt
// es Hardcover. Kein Schlüssel muss kopiert werden; der Zugang lässt sich in
// den Hardcover-Einstellungen jederzeit widerrufen.
import { parseJournalRow } from './readingDays.js'
import { HARDCOVER_CLIENT_ID, HARDCOVER_AUTH, HARDCOVER_API } from '../../config.js'

const AUTH_KEY = 'lese-app:hc-auth'      // { access, accessExp, refresh }
const PENDING_KEY = 'lese-app:hc-login'  // { verifier, state, returnHash }

export const SCOPES = 'read:me:content read:catalog read:library write:library'
// Lesetagebuch lesen (Lesetage echter Bücher) – eigene Erlaubnis, wird nur auf
// Wunsch angefragt. Muss in der Hardcover-App unter „Scopes“ freigegeben sein.
const JOURNAL_SCOPE = 'read:journal'
const JOURNAL_KEY = 'lese-app:hc-journal'   // '1' = schon einmal erlaubt
export const canReadJournal = () => { try { return localStorage.getItem(JOURNAL_KEY) === '1' } catch { return false } }
export const setJournalAllowed = on => { try { on ? localStorage.setItem(JOURNAL_KEY, '1') : localStorage.removeItem(JOURNAL_KEY) } catch { /* egal */ } }
const ISSUER = HARDCOVER_API

export class HardcoverError extends Error {
  constructor(code, message) { super(message); this.code = code }
}

const load = key => { try { return JSON.parse(localStorage.getItem(key)) } catch { return null } }
const save = (key, v) => { try { v == null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(v)) } catch { /* egal */ } }

export const isConfigured = () => !!HARDCOVER_CLIENT_ID
export const hasSession = () => !!load(AUTH_KEY)?.refresh || !!load(AUTH_KEY)?.access
const redirectUri = () => location.origin + location.pathname

// ---- PKCE ----
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const randomString = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)))
async function challengeFor(verifier) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return b64url(new Uint8Array(hash))
}

// ---- Anmelden: zur Hardcover-Seite wechseln ----
export async function signIn({ journal = canReadJournal() } = {}) {
  if (!isConfigured()) throw new HardcoverError('config', 'Hardcover ist noch nicht eingerichtet (Client-ID fehlt).')
  const verifier = randomString(32)
  const state = 'hc_' + randomString(18)   // Präfix: unterscheidet die Rückkehr von anderen Anmeldungen
  save(PENDING_KEY, { verifier, state, journal, returnHash: location.hash || '#/' })
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: HARDCOVER_CLIENT_ID,
    redirect_uri: redirectUri(),
    state,
    code_challenge: await challengeFor(verifier),
    code_challenge_method: 'S256',
    scope: journal ? `${SCOPES} ${JOURNAL_SCOPE}` : SCOPES,
  })
  location.assign(`${HARDCOVER_AUTH}/oauth2/authorize?${params}`)
}

async function tokenRequest(fields) {
  let res
  try {
    res = await fetch(`${HARDCOVER_API}/oauth2/token`, {
      method: 'POST',
      keepalive: true, // läuft weiter, auch wenn die App gerade in den Hintergrund geht
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: HARDCOVER_CLIENT_ID, ...fields }),
    })
  } catch {
    throw new HardcoverError('offline', 'Keine Verbindung zu Hardcover.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (data.error === 'invalid_grant') {
      save(AUTH_KEY, null)
      throw new HardcoverError('login', 'Die Hardcover-Anmeldung ist abgelaufen. Bitte neu anmelden.')
    }
    throw new HardcoverError('auth', `Hardcover-Anmeldung fehlgeschlagen: ${data.error_description || data.error || res.status}`)
  }
  const auth = {
    access: data.access_token,
    accessExp: Date.now() + (data.expires_in ?? 3600) * 1000,
    refresh: data.refresh_token ?? load(AUTH_KEY)?.refresh,
  }
  save(AUTH_KEY, auth)
  return auth
}

// ---- Rückkehr von Hardcover (einmal beim Start). true = gerade angemeldet ----
export async function handleRedirect() {
  const params = new URLSearchParams(location.search)
  const state = params.get('state')
  if (!state?.startsWith('hc_')) return false   // gehört nicht zu uns
  const pending = load(PENDING_KEY)
  save(PENDING_KEY, null)
  history.replaceState(null, '', location.pathname + (pending?.returnHash || '#/'))
  const error = params.get('error')
  if (error) {
    if (error === 'access_denied') return false
    if (error === 'invalid_scope' && pending?.journal) {
      setJournalAllowed(false)
      throw new HardcoverError('scope', 'Hardcover kennt die Erlaubnis „read:journal“ für Lesezeit noch nicht. Bitte zuerst in der Hardcover-App unter „Scopes“ anhaken.')
    }
    throw new HardcoverError('auth', params.get('error_description') || error)
  }
  if (!pending || pending.state !== state) throw new HardcoverError('auth', 'Anmeldung konnte nicht zugeordnet werden. Bitte noch einmal versuchen.')
  const iss = params.get('iss')
  if (iss && iss.replace(/\/$/, '') !== ISSUER.replace(/\/$/, '')) throw new HardcoverError('auth', 'Antwort kam nicht von Hardcover.')
  await tokenRequest({ grant_type: 'authorization_code', code: params.get('code'), redirect_uri: redirectUri(), code_verifier: pending.verifier })
  setJournalAllowed(!!pending.journal)
  return true
}

export function signOut() {
  const auth = load(AUTH_KEY)
  save(AUTH_KEY, null)
  const token = auth?.refresh || auth?.access
  if (token) fetch(`${HARDCOVER_API}/oauth2/revoke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token, client_id: HARDCOVER_CLIENT_ID }),
  }).catch(() => {})
}

async function accessToken() {
  const auth = load(AUTH_KEY)
  if (!auth) throw new HardcoverError('login', 'Bitte bei Hardcover anmelden.')
  if (auth.access && auth.accessExp - 60_000 > Date.now()) return auth.access
  if (!auth.refresh) { save(AUTH_KEY, null); throw new HardcoverError('login', 'Die Hardcover-Anmeldung ist abgelaufen. Bitte neu anmelden.') }
  return (await tokenRequest({ grant_type: 'refresh_token', refresh_token: auth.refresh })).access
}

// ---- GraphQL ----
export async function gql(query, variables = {}, retry = true) {
  const token = await accessToken()
  let res
  try {
    res = await fetch(`${HARDCOVER_API}/v1/graphql`, {
      method: 'POST',
      keepalive: true, // läuft weiter, auch wenn die App gerade in den Hintergrund geht
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ query, variables }),
    })
  } catch {
    throw new HardcoverError('offline', 'Keine Verbindung zu Hardcover.')
  }
  if (res.status === 401 && retry) {
    const auth = load(AUTH_KEY)
    if (auth) save(AUTH_KEY, { ...auth, access: null })
    return gql(query, variables, false)
  }
  const body = await res.json().catch(() => ({}))
  if (res.status === 401) throw new HardcoverError('login', 'Die Hardcover-Anmeldung ist abgelaufen. Bitte neu anmelden.')
  if (res.status === 429) throw new HardcoverError('rate', 'Hardcover: zu viele Anfragen – später noch einmal.')
  if (res.status === 403) throw new HardcoverError('scope', `Hardcover verweigert den Zugriff${body.scope ? ` (fehlende Berechtigung: ${body.scope})` : ''}.`)
  if (!res.ok) throw new HardcoverError('http', `Hardcover meldet einen Fehler (${res.status}).`)
  if (body.errors?.length) throw new HardcoverError('graphql', `Hardcover: ${body.errors[0].message ?? body.errors[0]}`)
  return body.data
}

// Werte direkt in die Anfrage schreiben (sicher maskiert) – so müssen wir die
// nicht dokumentierten Typnamen der Eingabe-Objekte nicht kennen.
export function lit(v) {
  if (v === null || v === undefined) return 'null'
  if (typeof v === 'number') { if (!Number.isFinite(v)) throw new Error('Ungültige Zahl'); return String(v) }
  if (typeof v === 'boolean') return String(v)
  if (typeof v === 'string') return JSON.stringify(v)
  if (Array.isArray(v)) return `[${v.map(lit).join(', ')}]`
  return `{${Object.entries(v).map(([k, x]) => { if (!/^[A-Za-z_]\w*$/.test(k)) throw new Error('Ungültiger Feldname'); return `${k}: ${lit(x)}` }).join(', ')}}`
}

// ---- Häufige Abfragen ----
export async function me() {
  const data = await gql('query Me { me { id username } }')
  const u = Array.isArray(data.me) ? data.me[0] : data.me
  return u ? { id: u.id, username: u.username } : null
}

// Bücher suchen (Titel, Autor/in oder ISBN)
export async function searchBooks(q, perPage = 8) {
  const data = await gql('query Search($q: String!, $n: Int!) { search(query: $q, query_type: "Book", per_page: $n, page: 1) { results } }', { q, n: perPage })
  const hits = data.search?.results?.hits ?? []
  return hits.map(h => h.document).filter(Boolean).map(d => ({
    id: Number(d.id),
    title: d.title,
    authors: (d.author_names ?? []).join(', '),
    year: d.release_year ?? null,
    image: d.image?.url ?? null,
    pages: d.pages ?? null,
    audioSeconds: d.audio_seconds ?? null,
    isbns: d.isbns ?? [],
    altTitles: d.alternative_titles ?? [],
    seriesId: d.featured_series?.series?.id ?? null,
    seriesName: d.featured_series?.series?.name ?? '',
    seriesPos: d.featured_series_position ?? d.featured_series?.position ?? null,
    series: d.featured_series?.series?.name ? `${d.featured_series.series.name}${d.featured_series_position ? ` #${d.featured_series_position}` : ''}` : '',
  }))
}

// Eigener Bibliothekseintrag + laufende Lese-Runde zu einem Buch
export async function readingState(userId, bookId) {
  const data = await gql(`query State($u: Int!, $b: Int!) {
    user_books(where: {user_id: {_eq: $u}, book_id: {_eq: $b}}) {
      id status_id edition_id
      edition { id pages audio_seconds }
      book {
        pages audio_seconds
        default_ebook_edition { id pages }
        default_physical_edition { id pages }
        default_audio_edition { id audio_seconds }
      }
      user_book_reads(where: {finished_at: {_is_null: true}}, order_by: {id: desc}, limit: 1) {
        id progress_pages progress_seconds edition { id pages audio_seconds }
      }
    }
  }`, { u: userId, b: bookId })
  const ub = data.user_books?.[0]
  if (!ub) return null
  const read = ub.user_book_reads?.[0] ?? null
  const ed = e => e && { id: e.id, pages: e.pages ?? null, seconds: e.audio_seconds ?? null }
  return {
    userBookId: ub.id, statusId: ub.status_id,
    userEdition: ed(ub.edition),
    defaults: {
      ebook: ed(ub.book?.default_ebook_edition), physical: ed(ub.book?.default_physical_edition),
      audio: ed(ub.book?.default_audio_edition),
      pages: ub.book?.pages ?? null, seconds: ub.book?.audio_seconds ?? null,
    },
    read: read && { id: read.id, pages: read.progress_pages, seconds: read.progress_seconds, edition: ed(read.edition) },
  }
}

// Alle Bände einer Reihe (mit Erscheinungsdatum)
export const SERIES_QUERY = `query SeriesBooks($id: Int!) {
    series_by_pk(id: $id) {
      id name is_completed
      book_series(where: {book: {canonical_id: {_is_null: true}}}, order_by: {position: asc}, limit: 100) {
        position compilation
        book { id title release_date release_year users_count compilation canonical_id }
      }
    }
  }`
export const seriesBooks = async id => (await gql(SERIES_QUERY, { id: Number(id) })).series_by_pk

// Was du auf Hardcover gerade liest, mit Fortschritt
export const READING_QUERY = `query ReadingNow($u: Int!) {
    user_books(where: {user_id: {_eq: $u}, status_id: {_eq: 2}}, order_by: {id: desc}, limit: 50) {
      id updated_at
      edition { title pages image { url } }
      book { id slug title pages image { url } contributions { contribution author { name } } featured_book_series { position series { name } } }
      user_book_reads(where: {finished_at: {_is_null: true}}, order_by: {id: desc}, limit: 1) { started_at progress progress_pages }
    }
  }`
export async function readingNow(userId) {
  return ((await gql(READING_QUERY, { u: userId })).user_books ?? []).filter(ub => ub.book).map(ub => {
    const r = ub.user_book_reads?.[0]
    const pages = ub.edition?.pages ?? ub.book.pages ?? null
    return {
      ...bookInfo(ub.book, ub.edition), slug: ub.book.slug, pages, page: r?.progress_pages ?? null,
      fraction: Math.min(1, r?.progress != null ? r.progress / 100 : r?.progress_pages && pages ? r.progress_pages / pages : 0),
      updatedAt: Date.parse(`${ub.updated_at}Z`.replace(/(Z|[+-]\d\d:?\d\d)Z$/, '$1')) || 0,
    }
  }).filter(b => b.titles.length)
}

function bookInfo(book, edition) {
  const people = book.contributions ?? []
  const authors = people.filter(c => !c.contribution || /^author$/i.test(c.contribution))
  return {
    id: book.id,
    // zuerst der Titel deiner Ausgabe (z. B. der deutsche)
    titles: [...new Set([edition?.title, book.title].filter(Boolean))],
    author: (authors.length ? authors : people.slice(0, 1)).map(c => c.author?.name).filter(Boolean).join(', '),
    image: edition?.image?.url ?? book.image?.url ?? null,
    ...(book.featured_book_series?.series ? { series: book.featured_book_series.series.name, seriesIndex: String(book.featured_book_series.position ?? '') } : {}),
  }
}

// Alle gelesenen Bücher (Status „Gelesen“; auch solche, die gerade noch einmal
// gelesen werden) → [{ id, titles, author, image, finished: ['2026-03-14', …] }]
export const READ_BOOKS_QUERY = `query ReadBooks($u: Int!, $after: Int!) {
    user_books(
      where: {user_id: {_eq: $u}, id: {_gt: $after}, status_id: {_in: [2, 3]}}
      order_by: {id: asc}, limit: 100
    ) {
      id status_id
      edition { title image { url } }
      book { id title image { url } contributions { contribution author { name } } featured_book_series { position series { name } } }
      user_book_reads(where: {finished_at: {_is_null: false}}) { finished_at }
    }
  }`
export async function readBooks(userId) {
  const out = []
  let after = 0
  // seitenweise, bis nichts mehr kommt (Hardcover begrenzt die Menge je Anfrage)
  for (let page = 0; page < 40; page++) {
    const rows = (await gql(READ_BOOKS_QUERY, { u: userId, after })).user_books ?? []
    if (!rows.length) break
    after = rows.at(-1).id
    for (const ub of rows) {
      const finished = (ub.user_book_reads ?? []).map(r => r.finished_at).filter(Boolean)
      if (!ub.book || (ub.status_id !== 3 && !finished.length)) continue
      out.push({ ...bookInfo(ub.book, ub.edition), finished })
    }
  }
  return out.filter(b => b.titles.length)
}

// Seitenstände aus dem Lesetagebuch ab einem Tag → Zeilen für readingDays.js
export const JOURNAL_QUERY = `query ReadingDays($u: Int!, $after: bigint!, $since: timestamptz!) {
    reading_journals(
      where: {user_id: {_eq: $u}, id: {_gt: $after}, event: {_eq: "progress_updated"}, action_at: {_gte: $since}}
      order_by: {id: asc}, limit: 100
    ) {
      id action_at journal_date metadata
      edition { title pages image { url } }
      book { id title pages image { url } contributions { contribution author { name } } }
    }
  }`
export async function readingDays(userId, since) {
  const out = []
  let after = 0
  for (let page = 0; page < 60; page++) {
    // Hardcover erlaubt nur wenige Anfragen direkt hintereinander
    if (page > 3) await new Promise(r => setTimeout(r, 1200))
    const rows = (await gql(JOURNAL_QUERY, { u: userId, after, since: new Date(since).toISOString() })).reading_journals ?? []
    if (!rows.length) break
    after = rows.at(-1).id
    for (const j of rows) {
      const row = parseJournalRow(j)
      if (row) out.push({ ...row, book: { ...bookInfo(j.book, j.edition), pages: j.edition?.pages ?? j.book.pages ?? null } })
    }
    if (rows.length < 100) break
  }
  return out
}

export async function updateRead(readId, object) {
  const data = await gql(`mutation Progress {
    update_user_book_read(id: ${lit(readId)}, object: ${lit(object)}) { error user_book_read { id progress_pages progress_seconds } }
  }`)
  const r = data.update_user_book_read
  if (r?.error) throw new HardcoverError('graphql', `Hardcover: ${r.error}`)
  return r?.user_book_read
}

// Lesetagebuch: Zitat oder Notiz (privacy 2 = nur Follower)
export async function insertJournal({ bookId, event, entry, privacy = 2 }) {
  const o = { book_id: bookId, event, entry, privacy_setting_id: privacy, tags: [] }
  const data = await gql(`mutation Journal {
    insert_reading_journal(object: ${lit(o)}) { errors reading_journal { id } }
  }`)
  const r = data.insert_reading_journal
  if (r?.errors?.length) throw new HardcoverError('graphql', `Hardcover: ${r.errors[0]}`)
  return r?.reading_journal?.id
}

export async function updateJournal(id, entry, privacy = 2) {
  const data = await gql(`mutation JournalEdit {
    update_reading_journal(id: ${lit(id)}, object: ${lit({ entry, privacy_setting_id: privacy })}) { errors reading_journal { id } }
  }`)
  const r = data.update_reading_journal
  if (r?.errors?.length) throw new HardcoverError('graphql', `Hardcover: ${r.errors[0]}`)
}

export async function deleteJournal(id) {
  await gql(`mutation JournalDelete { delete_reading_journal(id: ${lit(id)}) { id } }`)
}

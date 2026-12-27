// Bibliothek: alle Bücher und Hörbücher mit Cover, Titel, Autor und Fortschritt.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { withKindleProgress } from '../services/koreader/kindle.js'
import { listBooks, getAllProgress, deleteBook, setRead, setShelf, updateBook, unloadFile } from '../db/db.js'
import NewsCard from '../components/NewsCard.jsx'
import Progress from '../components/Progress.jsx'
import { findMissingMatch } from '../services/mergeBooks.js'
import { importFile, importListOnly, isMissingFile, attachFile, analyzeFile } from '../services/importer.js'
import { navigate } from '../lib/router.js'
import { percent, fileSize } from '../lib/format.js'
import { useAudio } from '../player/AudioProvider.jsx'
import Cover from '../components/Cover.jsx'
import Icon from '../components/Icon.jsx'
import { useSyncState, noteBookRemoved, scheduleSync } from '../services/sync/sync.js'
import CloudPanel from './CloudPanel.jsx'
import { useCloudState, download, removeDownload, signIn, clearError, PROVIDER_NAME } from '../services/cloud/cloudLibrary.js'
import EditBook from './EditBook.jsx'
import ReadSheet from './ReadSheet.jsx'
import PinDialog from '../components/PinDialog.jsx'
import { usePrivate, visibleInMode, lock } from '../services/privateMode.js'
import Lights, { isLightsSeason } from './Lights.jsx'
import { useSettings } from '../settings/settings.js'
import { useViewsVersion, viewsChanged } from '../services/views.js'
import ViewPanel from './ViewPanel.jsx'
import HardcoverBook from './HardcoverBook.jsx'
import SeriesReview from './SeriesReview.jsx'
import { useHardcover, readBooksCached, refreshReadBooks, readingNowCached, refreshReadingNow, mergeWith, splitFrom } from '../services/hardcover/hardcover.js'
import { addReadBook } from '../services/readImport.js'
import { hardcoverShelf, sameBook, dayToTime, plain as plainTitle } from '../services/hardcover/readShelf.js'
import { checkSeries, seriesInfo, useSeriesState, reviewList } from '../services/hardcover/series.js'
import Plant, { seeded } from './Plant.jsx'

// Bei jedem Öffnen der App neue Pflanzen (innerhalb einer Sitzung bleiben sie stehen)
const PLANT_SALT = Math.floor(Math.random() * 1e9)
import { useStats } from '../services/stats.js'
import { seriesLabel, seriesNumber, bandLabel } from '../services/bookMeta.js'

// Regale (Reiter oben). „Pausiert“ und „Gelesen“ erscheinen nur, wenn etwas drin ist.
// (Der Schlüssel heißt aus alten Zeiten 'archive' – so bleiben gespeicherte Ansichten gültig.)
export const SHELVES = [['reading', 'Lese ich'], ['want', 'Will ich lesen'], ['paused', 'Pausiert'], ['archive', 'Gelesen']]
const OPTIONAL_SHELVES = ['paused', 'archive']
export const shelfOf = b => b.read ? 'archive' : ['want', 'paused'].includes(b.shelf) ? b.shelf : 'reading'

export const FILTERS = [
  ['all', 'Alle'],
  ['epub', 'Bücher'],
  ['audiobook', 'Hörbücher'],
]

const SORTS = [
  ['recent', 'Zuletzt gelesen'],
  ['title', 'Titel'],
  ['author', 'Autor/in'],
  ['series', 'Reihe (Serie & Band)'],
  ['next', 'Nächstes zuerst'],
  ['reading', 'Lese gerade'],
]

// Mindestbreite der Cover (px) und Abstand je Größe – schmal (iPhone) / breit
// Mindestbreite und Abstand: iPhone etwa 6 / 4 / 3 / 2 / 1 Cover pro Reihe
const COVER_SIZES = {
  xs:     { narrow: [46, 8], wide: [72, 10] },
  small:  { narrow: [66, 12], wide: [100, 16] },
  medium: { narrow: [96, 16], wide: [140, 20] },
  large:  { narrow: [140, 20], wide: [190, 24] },
  xl:     { narrow: [230, 20], wide: [280, 28] },
}

// Holzfarben fürs Regal (oben/vorne); "scheme" = passend zum Farbschema
export const WOODS = {
  scheme: { label: 'Passend', top: null, front: null },
  oak:    { label: 'Eiche', top: '#e2c9a0', front: '#c49a66' },
  walnut: { label: 'Walnuss', top: '#8a6448', front: '#5e412c' },
  white:  { label: 'Weiß', top: '#f4f1ec', front: '#d9d3ca' },
  pine:   { label: 'Kiefer', top: '#efd9a7', front: '#d6b16c' },
}
const VIEW_KEY = 'lib-view'
const ALT_VIEW_KEY = 'lib-view-alt'   // eigene Ansicht im privaten Regal
// Jeder Reiter (Lese ich / Will ich lesen / Gelesen) hat seine eigene Ansicht
const VIEW_TABS = ['reading', 'want', 'paused', 'archive']
function normalizeView(raw) {
  const v = { layout: 'grid', size: 'medium', ...(raw ?? {}) }
  // früher hieß "nach Serie sortieren" automatisch auch "nach Serie gruppieren"
  if (!v.groupBy) v.groupBy = v.sort === 'series' ? 'series' : 'none'
  v.sort ??= 'recent'
  v.caption ??= 'full'        // unter dem Cover: 'full' | 'title' | 'none'
  v.showProgress ??= true
  v.wood ??= 'scheme'
  v.plants ??= true
  v.format ??= 'all'
  v.groupSort ??= 'name'      // Reihenfolge der Gruppen: 'name' | 'recent' | 'count' | 'reading'
  v.groupSort2 ??= 'none'     // zweite Stufe für die Gruppen
  v.sort2 ??= 'none'          // zweite Sortierung ("dann nach …")
  return v
}
function loadViews(key = VIEW_KEY) {
  let raw = null
  try { raw = JSON.parse(localStorage.getItem(key)) } catch { /* egal */ }
  // privates Regal: beim ersten Mal mit der normalen Ansicht beginnen
  if (!raw && key !== VIEW_KEY) return loadViews(VIEW_KEY)
  if (raw?.reading) return Object.fromEntries(VIEW_TABS.map(t => [t, normalizeView(raw[t] ?? raw.reading)]))
  // alte, gemeinsame Ansicht als Start für alle Reiter übernehmen
  const base = normalizeView({ ...(raw ?? {}), sort: raw?.sort ?? localStorage.getItem('lib-sort') ?? 'recent' })
  return Object.fromEntries(VIEW_TABS.map(t => [t, { ...base }]))
}

const MANY_VOLUMES = 8   // mehr fehlende Bände: nur als Text
export const GROUPS = [['none', 'Keine'], ['author', 'Autor/in'], ['series', 'Serie']]
export const GROUP_SORTS = [['reading', 'Lese gerade'], ['recent', 'Zuletzt gelesen'], ['name', 'A–Z'], ['count', 'Anzahl']]

// Hinweis auf dem Cover, wenn die Datei nicht auf diesem Gerät ist
const missingLabel = b => b.remoteOnly ? `Auf ${(b.remoteDevices ?? []).join(', ') || 'anderem Gerät'}`
  : b.listOnly ? 'Nicht geladen' : 'Datei fehlt'

// Format oben links: 🎧 Hörbuch, 📖🎧 E-Book + Hörbuch (Buchpaar), Buch mit Schallwellen =
// Buch zum Mitlesen (Storyteller). Was nicht auf diesem Gerät geladen ist, ist blass und durchgestrichen.
const isLoaded = b => !!b && b.fileStored !== false && !b.remote && !b.remoteOnly && !isMissingFile(b)
const BadgeIcon = ({ name, on, size = 13 }) => <i className={`fb-ico ${on ? '' : 'off'}`}><Icon name={name} size={size} /></i>

function FormatBadge({ book }) {
  if (book.hasMediaOverlay) {
    const on = isLoaded(book)
    return <span className="format-badge readaloud" title={on ? 'Buch zum Mitlesen (mit eingebautem Ton) – geladen' : 'Buch zum Mitlesen (mit eingebautem Ton) – nicht geladen'}>
      <BadgeIcon name="readaloud" on={on} size={15} />
    </span>
  }
  if (book.partner) {
    const e = isLoaded(book), a = isLoaded(book.partner)
    const title = e && a ? 'E-Book + Hörbuch, beide geladen'
      : e ? 'E-Book geladen · Hörbuch gibt es, ist aber nicht geladen'
      : a ? 'Hörbuch geladen · E-Book gibt es, ist aber nicht geladen'
      : 'E-Book + Hörbuch, beide nicht geladen'
    return <span className="format-badge pair" title={title} aria-label={title}>
      <BadgeIcon name="book" on={e} /><BadgeIcon name="headphones" on={a} />
    </span>
  }
  if (book.type === 'audiobook') return <span className="format-badge" title="Hörbuch"><BadgeIcon name="headphones" on /></span>
  return null
}

const byText = (a, b) => (a || '').localeCompare(b || '', 'de', { numeric: true, sensitivity: 'base' })
// Nachname zuerst sortieren: "Jane Austen" → "Austen Jane"
const authorSortKey = author => {
  const first = (author || '').split(',')[0].trim()
  const parts = first.split(/\s+/)
  return parts.length > 1 ? `${parts.at(-1)} ${parts.slice(0, -1).join(' ')}` : first
}
const bySeries = (a, b) => (seriesNumber(a) - seriesNumber(b)) || byText(a.title, b.title)

export default function Library() {
  const [allBooks, setBooks] = useState(null)
  // Privates Regal: im normalen Modus unsichtbar, im privaten Modus nur diese
  const priv = usePrivate()
  const books = allBooks && allBooks.filter(b => visibleInMode(b, priv.unlocked))
  const [pinOpen, setPinOpen] = useState(false)
  const [progress, setProgress] = useState({})
  const [tab, setTab] = useState(() => sessionStorage.getItem('lib-tab') || 'reading')
  const [selecting, setSelecting] = useState(false)     // Mehrfachauswahl
  const [selected, setSelected] = useState(() => new Set())
  const [busy, setBusy] = useState(null)         // { title, text, done, total }
  const [done, setDone] = useState(null)         // kurze Fertig-Meldung
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(null), 6000); return () => clearTimeout(t) }, [done])
  const [message, setMessage] = useState(null)
  const fileInput = useRef()
  const attachInput = useRef()          // Datei für ein Buch ohne Datei auswählen
  const [attachFor, setAttachFor] = useState(null)
  const audio = useAudio()
  const sync = useSyncState()
  const cloud = useCloudState()
  const stats = useStats()
  const [showCloud, setShowCloud] = useState(false)
  const [editing, setEditing] = useState(null)
  const hc = useHardcover()
  const [hcBooks, setHcBooks] = useState(() => ({ read: readBooksCached(), now: readingNowCached() }))
  const [hcOpen, setHcOpen] = useState(null)       // Buch, das nur auf Hardcover steht
  const [reviewing, setReviewing] = useState(false)
  const [seriesMenu, setSeriesMenu] = useState(null)   // Reihe, deren Anzeige gerade eingestellt wird
  useSeriesState()   // neu zeichnen, wenn Serien-Angaben da sind
  const [readBook, setReadBook] = useState(null)   // gelesenes Buch: Übersicht der Markierungen
  const [viewsByMode, setViewsByMode] = useState(() => ({ normal: loadViews(), alt: loadViews(ALT_VIEW_KEY) }))
  const mode = priv.unlocked ? 'alt' : 'normal'
  const views = viewsByMode[mode]
  // Bücher, die nur auf Hardcover stehen („Lese ich“ und „Gelesen“)
  const hcOnly = useMemo(() => priv.unlocked || !allBooks ? [] : hardcoverShelf(allBooks, hcBooks), [allBooks, hcBooks, priv.unlocked])
  // Ohne eigenes Lesedatum gilt das von Hardcover
  const hcReadDate = book => Math.max(0, ...(hcBooks.read ?? []).filter(h => sameBook(book, h)).flatMap(h => h.finished).map(dayToTime).filter(Boolean))
  const shelfCounts = Object.fromEntries(SHELVES.map(([k]) => [k, [...(books ?? []), ...hcOnly].filter(b => shelfOf(b) === k).length]))
  // Ansicht des aktuellen Reiters (Pausiert/Gelesen nur, wenn es Bücher darin gibt)
  const viewKey = !VIEW_TABS.includes(tab) || (OPTIONAL_SHELVES.includes(tab) && !shelfCounts[tab]) ? 'reading' : tab
  const view = views[viewKey] ?? views.reading
  const sort = view.sort
  const [plantTaps, setPlantTaps] = useState({})   // Antippen tauscht die Pflanze
  const [showView, setShowView] = useState(false)
  const [width, setWidth] = useState(0)
  const [addMenu, setAddMenu] = useState(false)
  const readRef = useRef(null)        // „Schon gelesen“: { } oder { hc: Eintrag von Hardcover }
  const listOnlyRef = useRef(false)   // „Nur ins Regal stellen“ (ohne Datei speichern)
  const settings = useSettings()
  const rootRef = useRef()

  const changeView = changes => {
    setViewsByMode(all => {
      const vs = all[mode]
      const next = { ...vs, [viewKey]: { ...(vs[viewKey] ?? vs.reading), ...changes } }
      try { localStorage.setItem(mode === 'alt' ? ALT_VIEW_KEY : VIEW_KEY, JSON.stringify(next)) } catch { /* egal */ }
      return { ...all, [mode]: next }
    })
    viewsChanged()   // auf den anderen Geräten übernehmen
  }
  // Ansicht von einem anderen Gerät übernommen → neu laden
  const viewsVersion = useViewsVersion()
  useEffect(() => { if (viewsVersion) setViewsByMode({ normal: loadViews(), alt: loadViews(ALT_VIEW_KEY) }) }, [viewsVersion])

  // Einmalig: „Will ich lesen“ nach Serien ordnen (Bücher ohne Serie stehen unter „Einzelbände“)
  useEffect(() => {
    try {
      if (localStorage.getItem('lese-app:want-series-v1')) return
      localStorage.setItem('lese-app:want-series-v1', '1')
      const v = loadViews()
      if (v.want.groupBy !== 'none') return
      v.want.groupBy = 'series'
      localStorage.setItem(VIEW_KEY, JSON.stringify(v))
      setViewsByMode(all => ({ ...all, normal: v }))
      viewsChanged()
    } catch { /* egal */ }
  }, [])

  // Breite der Bibliothek messen (für Regal-Reihen und Cover-Größe)
  useLayoutEffect(() => {
    const el = rootRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const [coverMin, coverGap] = COVER_SIZES[view.size]?.[width >= 640 ? 'wide' : 'narrow'] ?? COVER_SIZES.medium.narrow
  const columns = Math.max(2, Math.floor((width + coverGap) / (coverMin + coverGap)) || 2)

  const refresh = useCallback(async () => {
    const [list, prog] = await Promise.all([listBooks(), getAllProgress()])
    // Zuletzt geöffnete zuerst; nie geöffnete Cloud-Bücher alphabetisch dahinter
    // Buchpaare (E-Book + Hörbuch) als EIN Eintrag: das E-Book, mit dem Hörbuch als "partner"
    const bySync = new Map(list.filter(b => b.syncKey).map(b => [b.syncKey, b]))
    const hidden = new Set()
    const combined = list.map(b => {
      if (b.type !== 'epub' || !b.pair?.partnerKey) return b
      const a = bySync.get(b.pair.partnerKey)
      if (!a || a.type !== 'audiobook' || a.pair?.partnerKey !== b.syncKey) return b
      hidden.add(a.id)
      return { ...b, partner: a, epubLastOpenedAt: b.lastOpenedAt || 0, lastOpenedAt: Math.max(b.lastOpenedAt || 0, a.lastOpenedAt || 0) }
    }).filter(b => !hidden.has(b.id))
    const rank = b => b.lastOpenedAt || (b.fileStored === false ? 0 : b.addedAt)
    combined.sort((a, b) => (rank(b) - rank(a)) || a.title.localeCompare(b.title, 'de'))
    setBooks(combined)
    setProgress(withKindleProgress(prog))   // auf dem Kindle weitergelesen? Dann zählt dieser Stand
  }, [])

  useEffect(() => { refresh() }, [refresh, cloud.version, sync.dataVersion])
  // Beim Schließen eines Buchs wird die Stelle erst kurz danach gespeichert → noch einmal nachsehen.
  // Auch beim Zurückkommen in die App: vielleicht wurde woanders weitergelesen.
  useEffect(() => {
    const t = setTimeout(refresh, 1000)
    const onVis = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', onVis) }
  }, [refresh])
  // Hardcover: gelesene und gerade gelesene Bücher, Serien-Angaben
  useEffect(() => {
    setHcBooks({ read: readBooksCached(), now: readingNowCached() })
    if (!hc.signedIn) return
    let alive = true
    const show = () => { if (alive) setHcBooks({ read: readBooksCached(), now: readingNowCached() }) }
    refreshReadingNow().then(show)
    refreshReadBooks().then(show)
    const t = setTimeout(() => checkSeries({ onSaved: () => alive && refresh() }), 4000)
    return () => { alive = false; clearTimeout(t) }
  }, [hc.signedIn, refresh])
  // Gerade beim Cloud-Dienst angemeldet, aber noch kein Ordner → Auswahl öffnen
  useEffect(() => { if (cloud.justSignedIn && !cloud.folder) setShowCloud(true) }, [cloud.justSignedIn, cloud.folder])
  useEffect(() => { sessionStorage.setItem('lib-tab', tab) }, [tab])

  // Neue Datei, aber ein gleichnamiges Buch ohne Datei steht schon da → nachfragen
  function askAttach({ type, meta, fileName }, all) {
    const m = findMissingMatch(all, { type, title: meta?.title, fileName, allowPrivate: priv.unlocked })
    return m && confirm(`„${m.title}“ steht schon ohne Datei in deiner Bibliothek. Gehört diese Datei dazu?\n\nOK: Position, Markierungen und Statistik bleiben.\nAbbrechen: als neues Buch hinzufügen.`) ? m : null
  }

  // Ladeanzeige: was passiert gerade mit welcher Datei?
  const showStep = (file, i = 0, n = 1) => step => setBusy({
    title: file.name,
    text: (n > 1 ? `Datei ${i + 1} von ${n}: ` : '')
      + (step === 'save' ? `Speichere ${fileSize(file.size)} auf diesem Gerät …` : 'Lese Titel, Cover und Kapitel …'),
    done: i, total: n,
  })

  async function onFiles(e) {
    const files = [...e.target.files]
    e.target.value = ''
    const listOnly = listOnlyRef.current
    listOnlyRef.current = false
    const asRead = readRef.current
    readRef.current = null
    const errors = []
    let added = 0, reattached = 0, lastBook = null
    for (const [i, file] of files.entries()) {
      const onStep = showStep(file, i, files.length)
      onStep('read')
      try {
        const { duplicate, attached, book: imported } = await (listOnly ? importListOnly(file)
          : asRead ? addReadBook(file, { ...asRead, askAttach, onStep, isPrivate: priv.unlocked }) : importFile(file, askAttach, onStep))
        if (asRead) { added++; lastBook = imported; continue }
        if (priv.unlocked && imported && !imported.private) await updateBook(imported.id, { private: true, privateAt: Date.now() })
        if (attached) reattached++
        else if (!duplicate) { added++; lastBook = imported }
      } catch (err) {
        console.error(err)
        errors.push(err.message || String(err))
      }
    }
    setBusy(null)
    await refresh()
    if (added && asRead) {
      setTab('archive')
      setDone(`Fertig: ${added === 1 ? `„${lastBook?.title ?? 'Buch'}“ steht` : `${added} Bücher stehen`} jetzt bei „Gelesen“. Für das Wissensbuch müssen Reihe und Band stimmen (beim Buch „…“).`)
    } else if (added) {
      setTab('want')   // neue Bücher stehen bei „Will ich lesen“
      setDone(added === 1 ? `Fertig: „${lastBook?.title ?? 'Buch'}“ steht jetzt bei „Will ich lesen“.` : `Fertig: ${added} Bücher stehen jetzt bei „Will ich lesen“.`)
    }
    if (errors.length) setMessage(errors.join('\n'))
    else if (reattached && !added) setMessage(reattached === 1 ? 'Datei zugeordnet – das Buch ist wieder lesbar.' : `${reattached} Dateien zugeordnet – die Bücher sind wieder lesbar.`)
    else if (!added) setMessage('Diese Datei ist schon in der Bibliothek.')
  }

  async function onDelete(book) {
    if (book.remoteOnly) {
      if (!confirm(`„${book.title}“ auf diesem Gerät nicht mehr anzeigen? Auf ${(book.remoteDevices ?? []).join(', ') || 'dem anderen Gerät'} bleibt es.`)) return
    } else if (!confirm(`„${book.title}“ ganz löschen? Markierungen, Notizen und Bilder dieses Buchs gehen verloren (deine Lese-Statistik bleibt). Tipp: „Speicher freigeben“ löscht nur die Datei und behält alles.`)) return
    if (audio.book?.id === book.id) audio.close()
    noteBookRemoved(book)
    await deleteBook(book.id)
    setEditing(null)
    refresh()
  }

  // Bücher in ein Regal verschieben (Buchpaare immer gemeinsam)
  async function moveBooks(list, target) {
    const all = list.flatMap(b => b.partner ? [b, b.partner] : [b])
    if (target === 'private' || target === 'public') {
      for (const b of all) await updateBook(b.id, { private: target === 'private', privateAt: Date.now() })
      refresh()
      return true
    }
    for (const b of all) {
      if (target === 'archive') await setRead(b.id, true)
      else {
        if (b.read) await setRead(b.id, false)
        await setShelf(b.id, target)
      }
    }
    scheduleSync(2000)   // gilt auf allen Geräten
    if (target === 'archive') setDone(list.length === 1 ? `„${list[0].title}“ ist als gelesen markiert.` : `${list.length} Bücher sind als gelesen markiert.`)
    if (target === 'paused') setDone(list.length === 1 ? `„${list[0].title}“ ist pausiert.` : `${list.length} Bücher sind pausiert.`)
    refresh()
    return true
  }

  // Speicher freigeben: Dateien löschen, Bücher bleiben als „Nicht geladen“ im Regal
  const hasLocalFile = b => b.fileStored !== false && !b.remote && !b.remoteOnly
  async function unloadBooks(list) {
    const all = list.flatMap(b => b.partner ? [b, b.partner] : [b]).filter(hasLocalFile)
    if (!all.length) return false
    const size = fileSize(all.reduce((n, b) => n + (b.size || 0), 0))
    const what = list.length === 1 ? `„${list[0].title}“` : `${list.length} Bücher`
    if (!confirm(`${what}: Datei${all.length > 1 ? 'en' : ''} vom Gerät löschen (${size} frei)?\n\nDas Buch bleibt in seinem Regal als „Nicht geladen“ – mit Cover, Position, Markierungen und Statistik. Zum Weiterlesen antippen und die Datei wieder auswählen.`)) return false
    for (const b of all) { if (audio.book?.id === b.id) audio.close(); await unloadFile(b.id) }
    refresh()
    return true
  }

  async function onRemoveDownload(book) {
    if (!confirm(`Download von „${book.title}“ entfernen? Das Buch bleibt in ${PROVIDER_NAME} und deine Position bleibt gespeichert.`)) return
    if (audio.book?.id === book.id) audio.close()
    await removeDownload(book)
    setEditing(null)
  }

  // Buch ohne Datei: Datei auswählen und anhängen
  async function onAttach(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    const book = attachFor
    setAttachFor(null)
    if (!file || !book) return
    const onStep = showStep(file)
    onStep('read')
    try {
      const analyzed = await analyzeFile(file, onStep)
      if (book.syncKey && analyzed.syncKey !== book.syncKey &&
        !confirm(`Diese Datei scheint nicht „${book.title}“ zu sein. Trotzdem verwenden?`)) return
      await attachFile(book, file, analyzed, onStep)
      setDone(`Fertig: „${book.title}“ ist wieder geladen.`)
    } catch (err) {
      setMessage(err.message || String(err))
    } finally {
      setBusy(null)
      refresh()
    }
  }

  // Überschrift lange drücken → PIN für das private Regal
  const titleTimer = useRef(null)
  const titlePress = {
    onPointerDown: () => { clearTimeout(titleTimer.current); titleTimer.current = setTimeout(() => setPinOpen(true), 800) },
    onPointerUp: () => clearTimeout(titleTimer.current),
    onPointerLeave: () => clearTimeout(titleTimer.current),
    onPointerCancel: () => clearTimeout(titleTimer.current),
    onContextMenu: e => e.preventDefault(),
    style: { WebkitUserSelect: 'none', userSelect: 'none', WebkitTouchCallout: 'none' },
  }

  // Langes Drücken auf ein Buch: Auswahl starten (dieses Buch ist gleich markiert)
  const press = useRef(null)
  const pressHandlers = book => ({
    onPointerDown: e => {
      if (e.button > 0) return
      const start = { x: e.clientX, y: e.clientY }
      clearTimeout(press.current?.timer)
      press.current = {
        start, fired: false,
        timer: setTimeout(() => {
          press.current.fired = true
          navigator.vibrate?.(15)
          setSelecting(true)
          setSelected(s => new Set(s).add(book.id))
        }, 480),
      }
    },
    onPointerMove: e => {
      const p = press.current
      if (p && !p.fired && Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y) > 10) clearTimeout(p.timer)
    },
    onPointerUp: () => clearTimeout(press.current?.timer),
    onPointerCancel: () => clearTimeout(press.current?.timer),
    // Mac: Rechtsklick / Zwei-Finger-Klick startet die Auswahl
    onContextMenu: e => {
      e.preventDefault()
      if (press.current?.fired) return          // langes Drücken hat schon ausgewählt
      clearTimeout(press.current?.timer)
      if (!selecting) { setSelecting(true); setSelected(new Set([book.id])) }
      else toggleSelect(book)
    },
    onClickCapture: e => {
      // Der Klick nach dem langen Drücken soll das Buch nicht gleich wieder abwählen
      if (press.current?.fired) { press.current.fired = false; e.preventDefault(); e.stopPropagation(); return }
      // Mac: ⌘-/⇧-/Ctrl-Klick wählt direkt aus (wie im Finder)
      if (e.metaKey || e.shiftKey || e.ctrlKey) {
        e.preventDefault(); e.stopPropagation()
        setSelecting(true); toggleSelect(book)
      }
    },
    draggable: false,
    onDragStart: e => e.preventDefault(),
  })

  function toggleSelect(book) {
    setSelected(s => { const n = new Set(s); n.has(book.id) ? n.delete(book.id) : n.add(book.id); return n })
  }

  // Buchpaar: das zuletzt benutzte Format (wenn dessen Datei da ist)
  function formatToOpen(book) {
    if (!book.partner) return book
    const a = book.partner, { partner: _p, epubLastOpenedAt, ...epub } = book
    const epubUsable = !isMissingFile(epub), audioUsable = !isMissingFile(a)
    const preferAudio = audioUsable && (!epubUsable || (a.lastOpenedAt || 0) > (epubLastOpenedAt || 0))
    return preferAudio ? a : epub
  }

  function open(book) {
    if (book.fromHardcover) { if (!selecting) setHcOpen(book); return }
    if (selecting) { toggleSelect(book); return }
    if (book.read) { setReadBook(book); return }   // gelesen → Übersicht statt Buch
    return openFile(book)
  }

  async function openFile(book) {
    book = formatToOpen(book)
    if (isMissingFile(book)) {
      setAttachFor(book)
      attachInput.current.click()
      return
    }
    if (book.fileStored === false) {
      try { await download(book) } catch { return }
      book = { ...book, fileStored: true }
    }
    navigate(book.type === 'audiobook' ? `/listen/${book.id}` : `/read/${book.id}`)
  }

  const activeTab = viewKey
  const filter = view.format ?? 'all'
  // Buchpaare erscheinen bei "Bücher" UND bei "Hörbücher"
  const visible = [...(books ?? []), ...(selecting ? [] : hcOnly)].filter(b => shelfOf(b) === activeTab).filter(b =>
    (filter === 'all' || b.type === filter || (filter === 'audiobook' && b.partner)))
  // Sortieren: erst nach der 1. Wahl, bei Gleichstand nach der 2. Wahl
  // Reihe = nach Serie und Band, Bücher ohne Serie danach nach Titel
  const bySeriesOrder = (a, b) => (!a.series) - (!b.series) || byText(a.series, b.series) || bySeries(a, b)
  const fractionOf = b => Math.max(b.hcFraction ?? 0, progress[b.id]?.fraction ?? 0, (b.partner && progress[b.partner.id]?.fraction) || 0)
  const isFinished = b => !!b.finishedAt || fractionOf(b) >= 0.98
  // "Lese gerade": angefangen, aber noch nicht beendet und nicht pausiert
  // (ab 1 %, damit kurzes Reinschauen nicht als „lese gerade“ zählt)
  const isReading = b => shelfOf(b) !== 'paused' && !isFinished(b) && fractionOf(b) > 0.01
  const recentRank = b => b.lastOpenedAt || (b.fileStored === false ? 0 : b.addedAt || 0)
  const SORT_FNS = {
    recent: (a, b) => recentRank(b) - recentRank(a),
    title: (a, b) => byText(a.title, b.title),
    author: (a, b) => byText(authorSortKey(a.author), authorSortKey(b.author)),
    series: bySeriesOrder,
    // "Nächstes zuerst": je Serie das aktuelle bzw. nächste ungelesene Buch vorn, Beendetes ans Ende
    next: (a, b) => (!a.series) - (!b.series) || byText(a.series, b.series) || isFinished(a) - isFinished(b) || bySeries(a, b),
    reading: (a, b) => isReading(b) - isReading(a),
  }
  const none = () => 0
  const first = SORT_FNS[sort] ?? none
  const second = (view.sort2 !== sort && SORT_FNS[view.sort2]) || (sort === 'author' ? bySeriesOrder : sort === 'reading' ? SORT_FNS.recent : none)
  visible.sort((a, b) => first(a, b) || second(a, b))

  const allSelected = visible.length > 0 && visible.every(b => selected.has(b.id))

  // Gruppieren (unabhängig vom Sortieren): nach Autor/in oder Serie, mit Überschrift
  let groups = [{ name: null, books: visible }]
  if (view.groupBy === 'series' || view.groupBy === 'author') {
    const keyOf = view.groupBy === 'series' ? b => b.series || '' : b => (b.author || '').split(',')[0].trim()
    const map = new Map()
    for (const b of visible) {
      const k = keyOf(b)
      if (!map.has(k)) map.set(k, [])
      map.get(k).push(b)
    }
    const orderKey = view.groupBy === 'author' ? authorSortKey : x => x
    // Für „Zuletzt gelesen“ und „Lese gerade“ zählen ALLE Bücher der Serie/Autor:in –
    // auch die in anderen Regalen (z. B. das Buch, das du gerade liest, bei „Lese ich“)
    const everyBook = new Map()
    for (const b of books ?? []) { const k = keyOf(b); if (!everyBook.has(k)) everyBook.set(k, []); everyBook.get(k).push(b) }
    const lastRead = k => Math.max(0, ...(everyBook.get(k) ?? []).flatMap(b => [b.lastOpenedAt || 0, progress[b.id]?.updatedAt || 0, (b.partner && progress[b.partner.id]?.updatedAt) || 0]))
    const readingNow = k => (everyBook.get(k) ?? []).some(isReading)
    const GROUP_FNS = {
      name: ([a], [b]) => byText(orderKey(a), orderKey(b)),
      recent: ([a], [b]) => lastRead(b) - lastRead(a),
      count: ([, la], [, lb]) => lb.length - la.length,
      reading: ([a], [b]) => readingNow(b) - readingNow(a),
    }
    const g1 = GROUP_FNS[view.groupSort] ?? GROUP_FNS.name
    const g2 = (view.groupSort2 !== view.groupSort && GROUP_FNS[view.groupSort2]) || (() => 0)
    const byGroup = (x, y) => g1(x, y) || g2(x, y) || GROUP_FNS.name(x, y)
    groups = [...map.entries()]
      .sort((x, y) => (!x[0]) - (!y[0]) || byGroup(x, y))   // Rest-Gruppe immer am Ende
      .map(([name, list]) => ({ name: name || (view.groupBy === 'series' ? 'Einzelbände' : 'Ohne Autor/in'), books: list }))
  }

  const allSeries = [...new Set((books ?? []).map(b => b.series).filter(Boolean))].sort(byText)
  const allAuthors = [...new Set((books ?? []).map(b => b.author).filter(Boolean))].sort(byText)

  // Buchpaar: neuerer Stand von E-Book und Hörbuch
  const progressOf = book => {
    if (book.fromHardcover) return book.read ? null : { fraction: book.hcFraction }
    const a = progress[book.id], b = book.partner && progress[book.partner.id]
    return !b ? a : !a ? b : ((b.updatedAt ?? 0) > (a.updatedAt ?? 0) ? b : a)
  }

  // „Weiterlesen“: das Buch, in dem du zuletzt wirklich gelesen oder gehört hast
  // (gemessene Lesezeit ab 1 Minute, auch vom Kindle) – kurz hineinschauen zählt nicht.
  const lastSession = useMemo(() => {
    const m = new Map()   // Buch-ID oder Titel → { sec je Tag, zuletzt }
    for (const x of stats.sessions) {
      if (x.est) continue
      for (const k of x.b ? [x.b, 't:' + x.t] : ['t:' + x.t]) {
        const o = m.get(k) ?? { sec: 0, end: 0, at: 0 }
        if (x.s - o.end > 6 * 3600_000) o.sec = 0
        o.sec += (x.e - x.s) / 1000; o.end = Math.max(o.end, x.e)
        if (o.sec >= 60) o.at = o.end
        m.set(k, o)
      }
    }
    return m
  }, [stats.sessions])
  const lastUsed = b => {
    const read = Math.max(0, ...[b, b.partner].filter(Boolean).flatMap(x => [lastSession.get(x.id)?.at ?? 0, lastSession.get('t:' + x.title)?.at ?? 0]))
    const p = progressOf(b)
    const kindle = p?.deviceId || p?.device ? p.updatedAt ?? 0 : 0
    return Math.max(read, kindle)
  }
  const canContinue = (books ?? []).filter(b => !b.read && shelfOf(b) !== 'paused' && fractionOf(b) > 0 && fractionOf(b) < 0.98)
  const continueBook = canContinue.filter(lastUsed).sort((a, b) => lastUsed(b) - lastUsed(a))[0]
    // noch nie Lesezeit gemessen (z. B. neues Gerät) → zuletzt geöffnet
    ?? canContinue.filter(isReading).sort((a, b) => Math.max(b.lastOpenedAt || 0, progressOf(b)?.updatedAt || 0) - Math.max(a.lastOpenedAt || 0, progressOf(a)?.updatedAt || 0))[0]
  const playingNow = continueBook && audio.book && [continueBook.id, continueBook.partner?.id].includes(audio.book.id)

  function renderContinue(book) {
    const target = formatToOpen(book)
    const p = progressOf(book)
    const listen = target.type === 'audiobook'
    return (
      <button className="continue-card" onClick={() => open(book)}>
        <div className="continue-cover"><Cover book={target} /></div>
        <div className="continue-text">
          <span className="continue-label">{listen ? 'Weiterhören' : 'Weiterlesen'}</span>
          <span className="continue-title">{book.title}</span>
          <span className="continue-where">{[p?.chapter, percent(p?.fraction ?? 0)].filter(Boolean).join(' · ')}</span>
          <span className="progress-bar"><span style={{ width: `${(p?.fraction ?? 0) * 100}%` }} /></span>
        </div>
        <Icon name="chevron" size={18} />
      </button>
    )
  }

  // Buch, das nur auf Hardcover steht (nicht als Datei in der App)
  function renderHardcover(book) {
    const shelf = view.layout === 'shelf'
    return (
      <li key={book.id} className={shelf ? 'shelf-book' : 'book-card'}>
        <button className="book-open" onClick={() => open(book)} aria-label={shelf ? `${book.title} (von Hardcover)` : undefined} title={[book.title, book.author].filter(Boolean).join(' – ')}>
          <div className="cover-wrap">
            <Cover book={book} />
            <span className="hc-badge">Hardcover</span>
            {shelf && !book.read && book.hcFraction > 0 && <div className="shelf-progress"><span style={{ width: `${book.hcFraction * 100}%` }} /></div>}
          </div>
          {!shelf && <><div className="book-title">{book.title}</div>{book.author && <div className="book-author">{book.author}</div>}</>}
        </button>
        {!shelf && !book.read && (
          <div className="book-meta">
            <div className="progress-bar"><span style={{ width: `${book.hcFraction * 100}%` }} /></div>
            <span className="book-percent">{percent(book.hcFraction)}</span>
          </div>
        )}
      </li>
    )
  }
  // Wie viele Teile hat die Reihe? ● erschienen, ○ geplant; dieser Band ist hervorgehoben
  function renderSeriesBadge(book) {
    const s = activeTab === 'want' && view.groupBy !== 'series' && seriesInfo(book)   // sonst steht es über der Reihe
    if (!s) return null
    const label = `${Number.isFinite(s.pos) ? `Band ${String(s.pos).replace('.', ',')} · ` : ''}Reihe mit ${s.vols.length} Bänden${s.planned ? `, davon ${s.planned === 1 ? 'einer' : s.planned} noch unveröffentlicht` : ''}`
    return (
      <span className="series-badge" title={label} aria-label={label}>
        {s.vols.length <= 8
          ? <span className="series-dots">{s.vols.map(v => <i key={v.n} className={`${v.out ? '' : 'planned'} ${v.n === s.pos ? 'me' : ''}`} />)}</span>
          : <span>{Number.isFinite(s.pos) ? `${s.pos}/` : ''}{s.vols.length}</span>}
        {s.planned > 0 && <span className="series-planned">{s.planned} noch nicht da</span>}
      </span>
    )
  }

  function renderBook(book) {
    if (book.volume) return renderVolume(book)
    if (book.fromHardcover) return renderHardcover(book)
    const p = progressOf(book)
    const f = p?.fraction ?? 0
    const missing = isMissingFile(book)
    const inCloud = book.fileStored === false && !missing
    const dl = cloud.downloads[book.id]
    const series = view.groupBy === 'series' ? bandLabel(book) : seriesLabel(book)
    return (
      <li key={book.id} className={`book-card ${inCloud || missing ? 'in-cloud' : ''} ${selected.has(book.id) ? 'selected' : ''}`}>
        <button className="book-open" onClick={() => open(book)} disabled={dl != null} {...pressHandlers(book)}>
          <div className="cover-wrap">
            <Cover book={book} />
            {selecting && <span className={`select-mark ${selected.has(book.id) ? 'on' : ''}`} aria-hidden="true"><Icon name="check" size={14} /></span>}
            {!selecting && <FormatBadge book={book} />}
            {!selecting && renderSeriesBadge(book)}
            {inCloud && dl == null && <span className="badge badge-left" title={`In ${PROVIDER_NAME} – zum Herunterladen tippen`}><Icon name="cloud" size={14} /></span>}
            {missing && <span className="missing-badge">{missingLabel(book)}</span>}
            {dl != null && (
              <div className="download-overlay">
                <div className="download-ring" style={{ '--p': dl }} />
                <span>{Math.round(dl * 100)} %</span>
              </div>
            )}
          </div>
          <div className="book-title">{book.title}</div>
          {series && <div className="book-series">{series}</div>}
          {book.author && <div className="book-author">{book.author}</div>}
        </button>
        <div className="book-meta">
          {missing ? (
            <>
              <span className="book-percent cloud-size">{p ? `${percent(f)} · ` : ''}{book.remoteOnly ? 'nicht hier' : book.listOnly ? 'nicht geladen' : 'Datei fehlt'}</span>
            </>
          ) : inCloud ? (
            <>
              <span className="book-percent cloud-size">{p ? `${percent(f)} · ` : ''}{fileSize(book.size)}</span>
              <button className="icon-btn small" onClick={() => open(book)} disabled={dl != null}
                aria-label="Herunterladen" title="Herunterladen"><Icon name="download" size={16} /></button>
            </>
          ) : (
            <>
              <div className="progress-bar"><span style={{ width: `${f * 100}%` }} /></div>
              <span className="book-percent">{p ? percent(f) : 'Neu'}</span>
            </>
          )}
          {/* in der Listen-Ansicht hier, im Raster oben rechts im Cover */}
          <button className="icon-btn small meta-more" onClick={() => setEditing(book)}
            aria-label={`„${book.title}“ bearbeiten`} title="Bearbeiten"><Icon name="more" size={16} /></button>
        </div>
        {!selecting && (
          <button className="shelf-more card-more" onClick={() => setEditing(book)}
            aria-label={`„${book.title}“ bearbeiten`} title="Bearbeiten"><Icon name="more" size={14} /></button>
        )}
      </li>
    )
  }

  // Regal: Cover stehen auf Brettern; "…" und Fortschritt liegen auf dem Cover
  function renderShelfBook(book) {
    if (book.volume) return renderVolume(book)
    if (book.fromHardcover) return renderHardcover(book)
    const p = progressOf(book)
    const f = p?.fraction ?? 0
    const missing = isMissingFile(book)
    const inCloud = book.fileStored === false
    const dl = cloud.downloads[book.id]
    return (
      <li key={book.id} className={`shelf-book ${inCloud ? 'in-cloud' : ''} ${selected.has(book.id) ? 'selected' : ''}`}>
        <button className="book-open" onClick={() => open(book)} disabled={dl != null} {...pressHandlers(book)}
          aria-label={book.title} title={[book.title, seriesLabel(book), book.author].filter(Boolean).join(' – ')}>
          <div className="cover-wrap">
            <Cover book={book} />
            {selecting && <span className={`select-mark ${selected.has(book.id) ? 'on' : ''}`} aria-hidden="true"><Icon name="check" size={14} /></span>}
            {!selecting && <FormatBadge book={book} />}
            {!selecting && renderSeriesBadge(book)}
            {inCloud && dl == null && !missing && <span className="badge badge-left"><Icon name="cloud" size={14} /></span>}
            {missing && <span className="missing-badge">{missingLabel(book)}</span>}
            {f > 0 && !inCloud && <div className="shelf-progress"><span style={{ width: `${f * 100}%` }} /></div>}
            {dl != null && (
              <div className="download-overlay">
                <div className="download-ring" style={{ '--p': dl }} />
                <span>{Math.round(dl * 100)} %</span>
              </div>
            )}
          </div>
        </button>
        <button className="shelf-more" onClick={() => setEditing(book)}
          aria-label={`„${book.title}“ bearbeiten`} title="Bearbeiten"><Icon name="more" size={16} /></button>
      </li>
    )
  }

  // ---- Reihen: fehlende Bände als Platzhalter, je Reihe einstellbar ----
  // view.seriesShow = { [Reihe]: 'covers' | 'text' | 'hide' }; ohne Angabe: Cover, bei vielen Bänden nur Text
  const inSeries = activeTab === 'want' && view.groupBy === 'series'
  function seriesOf(g) {
    const s = inSeries && g.books[0]?.series && g.books.map(seriesInfo).find(Boolean)
    if (!s) return null
    const own = [...(books ?? []), ...hcOnly]
    const have = v => own.some(b => (b.series === g.name && seriesNumber(b) === v.n) || (v.title && plainTitle(b.title) === plainTitle(v.title)))
    const missing = s.vols.filter(v => !have(v))
    return { ...s, missing, show: view.seriesShow?.[g.name] ?? (missing.length > MANY_VOLUMES ? 'text' : 'covers') }
  }
  if (inSeries) groups = groups.map(g => {
    const s = seriesOf(g)
    if (!s) return g
    const extra = s.show === 'covers' && !selecting ? s.missing.map(v => ({ id: `vol:${s.id}:${v.n}`, volume: v, title: v.title || `Band ${v.n}`, author: g.books[0].author, seriesIndex: v.n })) : []
    const nr = b => b.volume ? b.volume.n : Number.isFinite(seriesNumber(b)) ? seriesNumber(b) : Infinity
    return { ...g, series: s, items: extra.length ? [...g.books, ...extra].sort((a, b) => nr(a) - nr(b) || 0) : g.books }
  })
  const howMany = (n, one) => n === 1 ? one : n
  // Nur bei „Text“ (also vor allem langen Reihen): „Reihe mit 20 Bänden, davon einer noch unveröffentlicht“.
  // Sonst sagen es schon die Cover.
  function groupInfo(g) {
    const s = g.series
    if (!s) return null
    // 2, 3, 4, 7 → „2–4, 7“
    const nums = list => list.reduce((runs, { n }) => {
      const last = runs.at(-1)
      if (last && n === last[1] + 1) last[1] = n
      else runs.push([n, n])
      return runs
    }, []).map(([from, to]) => from === to ? from : to === from + 1 ? `${from}, ${to}` : `${from}–${to}`).join(', ')
    const soon = s.missing.filter(v => !v.out), out = s.missing.filter(v => v.out)
    const menu = seriesMenu === g.name
    if (s.show !== 'text' && !menu) return null
    return (
      <div className="series-info">
        {s.show === 'text' && <p>Reihe mit {s.vols.length} Bänden{s.planned ? `, davon ${howMany(s.planned, 'einer')} noch unveröffentlicht` : s.done ? ', abgeschlossen' : ', alle erschienen'}</p>}
        {menu && (
          <div className="hl-chips wrap series-menu">
            <span className="muted small">Fehlende Bände</span>
            {[['covers', 'als Cover'], ['text', 'nur als Text'], ['hide', 'nicht zeigen']].map(([k, label]) => (
              <button key={k} className={`hl-chip ${s.show === k ? 'active' : ''}`} aria-pressed={s.show === k} onClick={() => { changeView({ seriesShow: { ...view.seriesShow, [g.name]: k } }); setSeriesMenu(null) }}>{label}</button>
            ))}
          </div>
        )}
        {s.show === 'text' && s.missing.length > 0 && (
          <p className="muted small series-missing">{[out.length && `Nicht in deiner Bibliothek: Band ${nums(out)}`, soon.length && `Noch unveröffentlicht: Band ${nums(soon)}`].filter(Boolean).join(' · ')}</p>
        )}
      </div>
    )
  }
  function renderVolume(book) {
    const v = book.volume, shelf = view.layout === 'shelf'
    const when = v.out ? 'Fehlt dir noch' : v.date ? `Erscheint ${v.date.endsWith('-12-31') ? v.date.slice(0, 4) : new Date(`${v.date}T12:00`).toLocaleDateString('de-DE')}` : 'Noch unveröffentlicht'
    return (
      <li key={book.id} className={`${shelf ? 'shelf-book' : 'book-card'} volume ${v.out ? '' : 'planned'}`} title={`Band ${v.n}: ${book.title} – ${when}`}>
        <div className="cover-wrap"><div className="cover volume-cover"><small>Band {v.n}</small><span className="cover-title">{book.title}</span><small>{when}</small></div></div>
        {!shelf && <><div className="book-title">{book.title}</div><div className="book-series">Band {v.n} · {when}</div></>}
      </li>
    )
  }
  const review = activeTab === 'want' && !priv.unlocked && hc.signedIn ? reviewList(visible) : null
  const toReview = review ? review.diff.length : 0

  // Genau eine Pflanze pro Reiter-Seite – an zufälliger Reihe und Stelle
  // (bei jedem Öffnen der App neu, innerhalb einer Sitzung bleibt sie stehen)
  const plantSeed = seeded(`${viewKey}:${PLANT_SALT}`)
  const plantAt = (() => {
    if (!view.plants || view.layout !== 'shelf') return null
    const counts = groups.map(g => Math.max(1, Math.ceil((g.items ?? g.books).length / columns)))
    let pick = plantSeed % Math.max(1, counts.reduce((a, b) => a + b, 0))
    for (let gi = 0; gi < counts.length; gi++) {
      if (pick < counts[gi]) return { gi, ri: pick }
      pick -= counts[gi]
    }
    return null
  })()

  function shelfRows(list, plantRow) {
    const rows = []
    let i = 0, r = 0
    while (i < list.length || (r === plantRow && !rows.length)) {
      const withPlant = r === plantRow
      const take = withPlant ? Math.max(1, columns - 1) : columns
      const items = list.slice(i, i + take).map(b => ({ book: b }))
      i += take
      if (withPlant) items.splice((plantSeed >>> 7) % (items.length + 1), 0, { plant: plantSeed })
      rows.push(items)
      r++
    }
    return rows
  }

  function renderGroup(list, gi = 0) {
    if (view.layout === 'shelf') {
      const rows = shelfRows(list, plantAt?.gi === gi ? plantAt.ri : null)
      return (
        <div className="shelf">
          {rows.map((row, i) => (
            <div key={i} className="shelf-row" style={{ '--cols': columns, '--n': Math.max(1, row.length) }}>
              <ul className="shelf-books">
                {row.map(item => item.book ? renderShelfBook(item.book)
                  : <li key={'plant' + item.plant} className="shelf-plant">
                      <button className="plant-btn" aria-label="Andere Pflanze"
                        onClick={() => setPlantTaps(t => ({ ...t, [item.plant]: (t[item.plant] ?? 0) + 1 }))}>
                        <Plant seed={item.plant + 7 * (plantTaps[item.plant] ?? 0)} />
                      </button>
                    </li>)}
              </ul>
              <div className="shelf-board" aria-hidden="true" />
            </div>
          ))}
        </div>
      )
    }
    return <ul className="book-grid">{list.map(renderBook)}</ul>
  }

  const showLights = isLightsSeason() && settings.lights !== false
  return (
    <div ref={rootRef}
      className={`library layout-${view.layout} size-${view.size} caption-${view.caption} ${view.showProgress ? '' : 'no-progress'} ${audio.book ? 'has-mini-player' : ''} ${showLights ? 'has-lights' : ''}`}
      style={{
        '--cover-min': `${coverMin}px`, '--cover-gap': `${coverGap}px`,
        ...(WOODS[view.wood]?.top ? { '--shelf-top': WOODS[view.wood].top, '--shelf-front': WOODS[view.wood].front } : {}),
      }}>
      {showLights && <Lights width={rootRef.current?.offsetWidth || width} />}
      <header className="library-header">
        {priv.unlocked ? (
          <h1 className="private-title">
            Privat <span aria-hidden="true">🌶️</span>
            <button className="btn small" onClick={() => { lock(); setTab('reading') }}>Verlassen</button>
          </h1>
        ) : (
          // Versteckter Zugang: Überschrift lange drücken
          <h1 {...titlePress}>Bibliothek</h1>
        )}
        <div className="header-actions">
          {cloud.configured && (
            <button className={`icon-btn ${cloud.folder ? (cloud.error ? 'sync-warn' : 'sync-on') : ''}`}
              onClick={() => setShowCloud(true)} aria-label={`${PROVIDER_NAME}-Ordner`} title={`${PROVIDER_NAME}-Ordner`}>
              <Icon name="cloud" />
            </button>
          )}
          <button className={`streak-btn ${stats.metToday ? 'met' : ''}`} onClick={() => navigate('/stats')}
            aria-label={`Übersicht – Streak ${stats.streak} Tage`} title="Übersicht: Lesezeit und Streak">
            <Icon name="flame" size={20} /> <span>{stats.streak}</span>
          </button>
          <button className={`icon-btn ${sync.connected ? (sync.error ? 'sync-warn' : 'sync-on') : ''}`}
            onClick={() => navigate('/settings')} aria-label="Einstellungen" title="Einstellungen (Abgleich, Hardcover, Sicherung)">
            <Icon name="gear" />
          </button>
          <div className="add-wrap">
            <button className="btn btn-primary btn-add" onClick={() => setAddMenu(m => !m)} disabled={!!busy}
              aria-label="Hinzufügen" aria-expanded={addMenu}>
              <Icon name="plus" size={18} /> <span>Hinzufügen</span>
            </button>
            {addMenu && (
              <>
                <div className="add-menu-backdrop" onClick={() => setAddMenu(false)} />
                <div className="add-menu" role="menu">
                  <button role="menuitem" onClick={() => { setAddMenu(false); listOnlyRef.current = false; readRef.current = null; fileInput.current.click() }}>
                    <b>Bücher & Hörbücher</b><span>werden auf diesem Gerät gespeichert</span>
                  </button>
                  <button role="menuitem" onClick={() => { setAddMenu(false); listOnlyRef.current = false; readRef.current = {}; fileInput.current.click() }}>
                    <b>Schon gelesene Bücher</b><span>kommen zu „Gelesen“, z. B. frühere Bände einer Reihe</span>
                  </button>
                  <button role="menuitem" onClick={() => { setAddMenu(false); listOnlyRef.current = true; readRef.current = null; fileInput.current.click() }}>
                    <b>Nur ins Regal stellen</b><span>ohne Datei – zeigt, was du hast, braucht kaum Speicher</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
        {/* kein "accept"-Filter: iOS erkennt .m4b sonst teils nicht */}
        <input ref={fileInput} type="file" multiple hidden onChange={onFiles} />
        <input ref={attachInput} type="file" hidden onChange={onAttach} />
      </header>

      {continueBook && !playingNow && !selecting && !busy && renderContinue(continueBook)}

      {(books?.length > 0 || hcOnly.length > 0) && (
        <div className="library-tools">
          <nav className="segmented shelf-tabs" aria-label="Regale">
            {SHELVES.filter(([key]) => !OPTIONAL_SHELVES.includes(key) || shelfCounts[key]).map(([key, label]) => (
              <button key={key} className={activeTab === key ? 'active' : ''} onClick={() => setTab(key)}>
                {label}{shelfCounts[key] ? <span className="tab-count">{shelfCounts[key]}</span> : null}
              </button>
            ))}
          </nav>
          <div className="tools-right">
            <button className="icon-btn" onClick={() => setShowView(true)} aria-label="Ansicht und Sortieren" title="Ansicht und Sortieren">
              <Icon name={view.layout === 'list' ? 'list' : view.layout === 'shelf' ? 'shelf' : 'grid'} />
            </button>
          </div>
        </div>
      )}

      {books && !busy && !selecting && <NewsCard isNew={books.length === 0} />}
      {busy && <Progress className="notice library-progress" {...busy} slowHint="Große Dateien brauchen etwas. Lass die App so lange offen." />}
      {done && !busy && <div className="notice" role="status" onClick={() => setDone(null)}>{done}</div>}
      {message && (
        <div className="notice notice-error" onClick={() => setMessage(null)}>
          {message}<span className="notice-close">Tippen zum Schließen</span>
        </div>
      )}

      {cloud.error && !showCloud && (
        <div className="notice notice-error" onClick={clearError}>
          {cloud.error}
          {!cloud.signedIn && cloud.configured && (
            <button className="btn btn-primary notice-action" onClick={e => { e.stopPropagation(); signIn() }}>Neu anmelden</button>
          )}
          <span className="notice-close">Tippen zum Schließen</span>
        </div>
      )}

      {toReview > 0 && !selecting && !busy && (
        <button className="notice review-notice" onClick={() => setReviewing(true)}>
          Bei {toReview} {toReview === 1 ? 'Buch' : 'Büchern'} steht bei Hardcover etwas anderes. <b>Angaben prüfen</b>
        </button>
      )}

      {books && books.length === 0 && !busy && (
        <div className="empty">
          <Icon name="book" size={44} />
          <h2>Noch keine Bücher</h2>
          <p>Tippe auf „Hinzufügen“ und wähle EPUB-Bücher oder M4B-Hörbücher aus.
            Sie werden auf diesem Gerät gespeichert und sind danach offline verfügbar.
            {cloud.configured && <> Oder verbinde über das Wolken-Symbol einen {PROVIDER_NAME}-Ordner.</>}</p>
        </div>
      )}

      {groups.map((g, gi) => (
        <section key={g.name ?? 'all'} className="book-group">
          {g.name && <h2 className="group-title">{g.name} <span className="muted">{g.books.length}</span>
            {g.series && (g.series.missing.length > 0 || g.series.show === 'text') && <button className="icon-btn small" onClick={() => setSeriesMenu(m => m === g.name ? null : g.name)} aria-expanded={seriesMenu === g.name} aria-label={`Anzeige der Reihe „${g.name}“`}><Icon name="more" size={16} /></button>}
          </h2>}
          {groupInfo(g)}
          {renderGroup(g.items ?? g.books, gi)}
        </section>
      ))}

      {books?.length > 0 && !visible.length && (
        <p className="muted shelf-empty">Hier ist noch nichts. Zum Verschieben ein Buch lange drücken oder beim Buch „…“ antippen.</p>
      )}

      {selecting && (
        <div className="select-bar" role="toolbar" aria-label="Auswahl verschieben">
          <div className="select-top">
            <span className="select-count">{selected.size ? `${selected.size} ausgewählt` : 'Bücher antippen'}</span>
            <button className="link-btn select-all"
              onClick={() => setSelected(allSelected ? new Set() : new Set(visible.map(b => b.id)))}>
              {allSelected ? 'Keine auswählen' : 'Alle auswählen'}
            </button>
          </div>
          <div className="select-actions">
            {SHELVES.filter(([k]) => k !== activeTab).map(([k, label]) => (
              <button key={k} className="btn" disabled={!selected.size}
                onClick={async () => {
                  const list = (books ?? []).filter(b => selected.has(b.id))
                  if (await moveBooks(list, k)) { setSelected(new Set()); setSelecting(false) }
                }}>→ {label}</button>
            ))}
            {priv.hasPin && (
              <button className="btn" disabled={!selected.size}
                onClick={async () => {
                  const list = (books ?? []).filter(b => selected.has(b.id))
                  if (await moveBooks(list, priv.unlocked ? 'public' : 'private')) { setSelected(new Set()); setSelecting(false) }
                }}>{priv.unlocked ? '↩ Bibliothek' : '🔒 Privat'}</button>
            )}
            <button className="btn" disabled={!(books ?? []).some(b => selected.has(b.id) && [b, b.partner].some(x => x && hasLocalFile(x)))}
              onClick={async () => {
                const list = (books ?? []).filter(b => selected.has(b.id))
                if (await unloadBooks(list)) { setSelected(new Set()); setSelecting(false) }
              }}>Speicher freigeben</button>
            <button className="btn" onClick={() => { setSelecting(false); setSelected(new Set()) }}>Fertig</button>
          </div>
        </div>
      )}

      {pinOpen && <PinDialog onClose={() => setPinOpen(false)} onDone={() => { setPinOpen(false); setTab('reading') }} />}
      {showCloud && <CloudPanel onClose={() => setShowCloud(false)} />}
      {showView && <ViewPanel view={view} onChange={changeView} sort={sort} sorts={SORTS} groups={GROUPS} onReview={activeTab === 'want' && hc.signedIn && !priv.unlocked ? () => { setShowView(false); setReviewing(true) } : undefined} groupSorts={GROUP_SORTS} woods={WOODS} formats={FILTERS} onClose={() => setShowView(false)} />}
      {hcOpen && <HardcoverBook book={hcOpen} onClose={() => setHcOpen(null)}
        mine={(books ?? []).filter(b => b.read && !b.private).sort((a, b) => a.title.localeCompare(b.title, 'de'))}
        onMerge={async id => { await mergeWith(id, Number(String(hcOpen.id).split(':')[1])); setHcOpen(null); await refresh() }}
        onAddFile={() => {
        const b = hcOpen
        setHcOpen(null)
        listOnlyRef.current = false
        readRef.current = { hc: { id: Number(String(b.id).split(':')[1]), title: b.title, image: b.image, readDate: b.readDate }, target: b.series ? { series: b.series, seriesIndex: String(b.seriesIndex ?? '') } : undefined }
        fileInput.current.removeAttribute('multiple'); fileInput.current.click(); fileInput.current.setAttribute('multiple', '')
      }} />}
      {reviewing && <SeriesReview books={visible.filter(b => !b.fromHardcover)} onSaved={refresh} onClose={() => setReviewing(false)} onEdit={b => { setReviewing(false); setEditing(b) }} />}
      {readBook && (
        <ReadSheet book={readBook.readDate ? readBook : { ...readBook, readDate: hcReadDate(readBook) }} loaded={[readBook, readBook.partner].some(x => x && !isMissingFile(x))}
          freeSize={[readBook, readBook.partner].filter(x => x && hasLocalFile(x)).reduce((n, x) => n + (x.size || 0), 0)}
          onClose={() => setReadBook(null)}
          onOpen={() => { setReadBook(null); openFile(readBook) }}
          onUnload={async () => { if (await unloadBooks([readBook])) setReadBook(null) }}
          onSplit={readBook.hardcover?.same?.length ? async () => { await splitFrom(readBook.id); setReadBook(null); await refresh() } : undefined}
          onEdit={() => { setReadBook(null); setEditing(readBook) }} />
      )}
      {editing && (
        <EditBook book={editing} allSeries={allSeries} allAuthors={allAuthors} cloudName={PROVIDER_NAME}
          onClose={() => setEditing(null)} onSaved={refresh}
          onDelete={onDelete} onRemoveDownload={onRemoveDownload}
          onUnload={[editing, editing.partner].some(x => x && hasLocalFile(x)) ? async () => { if (await unloadBooks([editing])) setEditing(null) } : null}
          shelves={SHELVES} shelf={shelfOf(editing)} onMove={async target => { if (await moveBooks([editing], target)) setEditing(null) }}
          canPrivate={priv.hasPin} />
      )}
    </div>
  )
}

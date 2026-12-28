// EPUB-Reader: zeigt das Buch mit foliate-js an und steuert Blättern,
// Fortschritt, Inhaltsverzeichnis, Lesezeichen, Suche und Einstellungen.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { getBook, getCover, getFile, updateBook, listBookmarks, addBookmark, deleteBookmark, newId } from '../db/db.js'
import { saveProgress, getProgress } from '../services/progress.js'
import { updateSettings, useSettings, useSystemDark, activeScheme, pageTheme, schemeVars, schemeFromPage, MARGINS } from '../settings/settings.js'
import { navigate } from '../lib/router.js'
import { percent, duration } from '../lib/format.js'
import { setAmbient, resumeAmbient, pauseAmbient, stopAmbient } from '../services/ambient.js'
import { paceTracker, charsPerMinute, CHARS_PER_PAGE } from '../services/pace.js'
import { bookCss } from './bookStyles.js'
import { isDyslexicReady, loadDyslexic } from './bookFonts.js'
import Icon from '../components/Icon.jsx'
import TocPanel from './TocPanel.jsx'
import SearchPanel from './SearchPanel.jsx'
import SettingsPanel from './SettingsPanel.jsx'
import NotebookPanel from './NotebookPanel.jsx'
import HighlightSheet from './HighlightSheet.jsx'
import LookupSheet from './LookupSheet.jsx'
import MarkPanel from './HighlightBar.jsx'
import EntitySheet from './EntitySheet.jsx'
import ImageViewer from './ImageViewer.jsx'
import MapViewer from './MapViewer.jsx'
import InkLayer from './InkLayer.jsx'
import { linkTargets, SavedImageViewer, BookContext, sceneReached, useBlobUrls } from './ImageLinks.jsx'
import { ChapterTab, RecapSheet } from './ChapterCast.jsx'
import { canRead } from '../services/readImport.js'
import SeriesTab from './SeriesTab.jsx'
import { addGroup, groupsOf, leaveGroup } from './knowledge.js'
import { isTerm, buildEntities, buildMatcher, namesInDoc, textIndex, earlierNotes, openEarlier, entityId, blocksOf, pointIn } from './mentions.js'
import { listImages, addImage, updateImage } from '../services/bookImages.js'
import { listInks, saveInk, removeInk, drawInk, fontSizeAt } from '../services/inks.js'
import ReadaloudBar from './ReadaloudBar.jsx'
import ListenView from './ListenView.jsx'
import { createReadaloud, hasReadaloud } from './readaloud.js'
import Progress from '../components/Progress.jsx'
import { robustResolver } from './anchors.js'
import { useAudio } from '../player/AudioProvider.jsx'
import * as mediaSession from '../player/mediaSession.js'
import { letSleep } from '../player/keepAwake.js'
import SyncOffer from '../components/SyncOffer.jsx'
import { checkForNewerPosition, noteBookmarkDeleted, scheduleSync, useSyncState } from '../services/sync/sync.js'
import { startTracking } from '../services/stats.js'
import { partnerOf, handOver, newerPartnerPosition, rememberEpubChapters } from '../services/pairing.js'
import { timeAgo } from '../lib/format.js'
import HardcoverLinkSheet, { HardcoverLinkBanner } from '../components/HardcoverLink.jsx'
import { useHardcover, needsLink, linkBook, pushNow } from '../services/hardcover/hardcover.js'
import { useCategories, colorOf, listHighlights, createHighlight, updateHighlight, removeHighlight } from '../services/highlights.js'

export default function Reader({ id }) {
  const containerRef = useRef()
  const viewRef = useRef()
  const settings = useSettings()
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const systemDark = useSystemDark()
  const scheme = activeScheme(settings, systemDark)
  const page = pageTheme(settings, scheme)        // Farben der Buchseite
  const pageRef = useRef(page)
  pageRef.current = page

  const [meta, setMeta] = useState(null)
  const [error, setError] = useState(null)
  const [ready, setReady] = useState(false)
  const [openStep, setOpenStep] = useState('Buch wird vom Gerät geladen …')
  const [raLoading, setRaLoading] = useState(false)   // Ton des Kapitels wird geladen
  const [loc, setLoc] = useState(null)        // aktuelle Position
  const [toc, setToc] = useState([])
  const [panel, setPanel] = useState(null)    // 'toc' | 'search' | 'bookmarks' | 'settings'
  const [chrome, setChrome] = useState(true)  // Leisten oben/unten sichtbar?
  const [bookmarks, setBookmarks] = useState([])
  const bookmarksRef = useRef([])
  bookmarksRef.current = bookmarks
  const searchState = useRef({ query: '', results: [] })
  const [offer, setOffer] = useState(null)   // anderes Gerät war woanders
  const foreignCfis = useRef(new Set())      // Positionen aus einer anderen Datei
  const offerRef = useRef(null)
  const [edge, setEdge] = useState(null)     // Scroll-Modus: 'end' / 'start' eines Kapitels erreicht

  // Markierungen
  const categories = useCategories()
  const categoriesRef = useRef(categories)
  categoriesRef.current = categories
  const [highlights, setHighlights] = useState([])
  const highlightsRef = useRef([])
  highlightsRef.current = highlights
  const [selection, setSelection] = useState(null)   // { index, range, doc, text }
  const paceRef = useRef(null)                       // misst dein Lesetempo
  const [lookup, setLookup] = useState(null)         // { text, lang } – Nachschlagen
  const marking = useRef(false)
  const [reactFor, setReactFor] = useState(null)     // gerade erstellte Markierung (Feld bleibt kurz offen)
  const [markInfo, setMarkInfo] = useState(null)     // „kam schon 12× vor“ bei Personen/Orten
  // Personen & Orte: Texte des Buchs, frühere Bände, Bilder
  const indexRef = useRef(null)
  const [earlier, setEarlier] = useState({ books: [], highlights: [], images: [], index: {} })
  const [images, setImages] = useState([])
  const [entityOpen, setEntityOpen] = useState(null) // { id, limit }
  const [bookImage, setBookImage] = useState(null)   // angetipptes Bild im Buch { image, url, saved }
  const [mapsOpen, setMapsOpen] = useState(false)
  const [recap, setRecap] = useState(null)           // „Was bisher geschah“ { limit, loc }
  const [recapOffer, setRecapOffer] = useState(null) // nach einer Lesepause: wann zuletzt gelesen
  const lastReadAt = useRef(null)
  const nameCfis = useRef(new Map())                 // markierte Namen: cfi → Person/Ort
  const placeRef = useRef(null)                      // Lesestand { index, range } (Spoiler-Grenze)
  // Zeichnungen
  const [drawing, setDrawing] = useState(false)
  const inksRef = useRef([])
  const inkRanges = useRef(new Map())                // Zeichnung → Stelle im Text (live)
  const lastInk = useRef(null)
  const [hlSheet, setHlSheet] = useState(null)       // { h, note } – Markierung bearbeiten
  const [notebookTab, setNotebookTab] = useState('highlights')
  const annotationTapped = useRef(false)
  // Zurück nach einem Sprung (Link, Inhaltsverzeichnis, Suche …)
  const [canJumpBack, setCanJumpBack] = useState(false)
  const jumping = useRef(false)
  const turnsSinceJump = useRef(9)
  const sync = useSyncState()
  const tracker = useRef(null)   // Lesezeit
  const [partner, setPartner] = useState(null)       // Buchpaar: passendes Hörbuch
  const [pairOffer, setPairOffer] = useState(null)   // im Hörbuch weiter? → Angebot
  const leaveRef = useRef(null)
  const hc = useHardcover()
  const [hcLink, setHcLink] = useState(false)   // Auswahl-Fenster offen
  // Vorlesen (EPUB mit eingebautem Ton, z. B. von Storyteller)
  const globalAudio = useAudio()
  const [hasAudio, setHasAudio] = useState(false)
  const [raMode, setRaMode] = useState(null)        // null = nur lesen · 'follow' = mitlesen · 'listen' = nur hören
  const [raSentence, setRaSentence] = useState('')  // Satz, der gerade gesprochen wird
  const [raPlaying, setRaPlaying] = useState(false)
  const raPlayingRef = useRef(false)
  raPlayingRef.current = raPlaying
  const [raSleep, setRaSleep] = useState(null)      // { kind: 'minutes', endsAt } | { kind: 'chapter' }
  const raRef = useRef(null)                        // Player
  const raElRef = useRef(null)                      // gerade markierter Satz

  // ---- Buch laden ----
  useEffect(() => {
    let alive = true
    let view
    let saveTimer
    let pendingSave = null   // noch nicht gespeicherte Position
    let fileKey = ''         // welche Datei gerade offen ist (Fingerabdruck)
    // Offene Position sofort speichern und an Hardcover senden
    const leave = async () => {
      clearTimeout(saveTimer)
      if (pendingSave) { const p = pendingSave; pendingSave = null; await saveProgress(id, p) }
      pushNow(id)
    }
    leaveRef.current = leave
    const onHide = () => { if (document.visibilityState === 'hidden') leave() }
    document.addEventListener('visibilitychange', onHide)
    addEventListener('pagehide', leave)

    async function open() {
      const [book, blob, progress] = await Promise.all([getBook(id), getFile(id), getProgress(id)])
      if (!book || !blob) throw new Error('Buch nicht gefunden.')
      if (!alive) return
      // Gleich im Hintergrund nachsehen, ob ein anderes Gerät woanders ist
      const offerPromise = checkForNewerPosition(id, progress ?? null).catch(() => null)
      setMeta(book)
      updateBook(id, { lastOpenedAt: Date.now() })
      { const bms = await listBookmarks(id); bookmarksRef.current = bms; setBookmarks(bms) }

      const [, CFI] = await Promise.all([
        import('../vendor/foliate-js/view.js'),
        import('../vendor/foliate-js/epubcfi.js'),
      ])
      if (!alive) return

      view = document.createElement('foliate-view')
      viewRef.current = view
      containerRef.current.append(view)
      // foliate-js braucht einen Dateinamen → Blob in File verpacken
      setOpenStep('Kapitel werden gelesen …')
      await view.open(new File([blob], book.fileName || 'book.epub', { type: 'application/epub+zip' }))
      if (!alive) return
      applySettings(view, settingsRef.current, pageRef.current)

      // Stellen aus einer anderen Datei (z. B. Original-EPUB ↔ Storyteller-Version)
      // trotzdem wiederfinden: Markierungen über ihren Text, Positionen am Absatz
      fileKey = book.fileKey ?? book.syncKey ?? ''
      if (progress?.cfi && progress.file && progress.file !== fileKey) foreignCfis.current.add(progress.cfi)
      view.resolveCFI = robustResolver(view.resolveCFI.bind(view), {
        hintFor: cfi => highlightsRef.current.find(h => h.cfi === cfi)?.text
          ?? bookmarksRef.current.find(b => b.cfi === cfi && (b.kind === 'line' || b.kind === 'spicy'))?.excerpt
          ?? null,
        blockOnly: cfi => foreignCfis.current.has(cfi),
      })

      // ---- Markierungen zeichnen ----
      const { Overlayer } = await import('../vendor/foliate-js/overlayer.js')
      view.addEventListener('draw-annotation', e => {
        const { draw, annotation, range } = e.detail
        if (annotation.kind === 'line') draw(drawBookmarkLine, { block: blockOf(range) })
        else if (annotation.kind === 'spicy') draw(drawBookmarkLine, { block: blockOf(range), color: '#e0457b', label: '🌶️'.repeat(annotation.level || 1) })
        else if (annotation.kind === 'ink') {
          inkRanges.current.set(annotation.ink.id, range)
          draw(drawInk, { strokes: annotation.ink.strokes, range })
        }
        else draw(Overlayer.highlight, { color: annotation.color })
      })
      // Kapitel geladen → seine Markierungen und die Lesezeichen-Linie einzeichnen
      view.addEventListener('create-overlay', e => {
        for (const h of highlightsRef.current)
          if (view.resolveNavigation(h.cfi)?.index === e.detail.index) view.addAnnotation(annotationFor(h))
        for (const bm of bookmarksRef.current)
          if ((bm.kind === 'line' || bm.kind === 'spicy') && view.resolveNavigation(bm.cfi)?.index === e.detail.index)
            view.addAnnotation({ value: bm.cfi, kind: bm.kind, level: bm.level })
        for (const ink of inksRef.current)
          if (view.resolveNavigation(ink.cfi)?.index === e.detail.index) view.addAnnotation({ value: ink.cfi, kind: 'ink', ink })
        nameCfis.current.clear()
        setTimeout(() => drawNamesRef.current?.(), 0)   // das Kapitel ist erst danach fertig
      })
      view.addEventListener('show-annotation', e => {
        const line = bookmarksRef.current.find(b => (b.kind === 'line' || b.kind === 'spicy') && b.cfi === e.detail.value)
        if (line) {
          annotationTapped.current = true
          if (confirm(line.kind === 'spicy' ? 'Spicy-Stelle entfernen?' : 'Lesezeichen-Linie entfernen?')) removeBookmark(line)
          return
        }
        const h = highlightsRef.current.find(x => x.cfi === e.detail.value)
        const name = nameCfis.current.get(e.detail.value)
        if (!h && name) { annotationTapped.current = true; openEntityRef.current?.(name); return }
        if (!h) return
        annotationTapped.current = true
        setHlSheet({ h })
      })
      // Sprünge merken → "Zurück"-Knopf
      view.addEventListener('link', () => markJump())
      view.history.addEventListener('index-change', () => {
        if (!view.history.canGoBack) setCanJumpBack(false)
      })
      const hls = await listHighlights(id)
      highlightsRef.current = hls
      setHighlights(hls)
      inksRef.current = await listInks(id)
      listImages(id).then(l => { if (alive) setImages(l) })
      indexRef.current = textIndex(view.book)
      earlierNotes(book).then(x => { if (alive) setEarlier({ ...x, index: {} }) }).catch(err => console.warn(err))

      view.addEventListener('relocate', e => {
        const d = e.detail
        const range = d.range
        let startCfi = d.cfi, endCfi = d.cfi
        try {
          const index = d.section?.current
          if (range && index != null) {
            const s = range.cloneRange(); s.collapse(true)
            const en = range.cloneRange(); en.collapse(false)
            startCfi = view.getCFI(index, s)
            endCfi = view.getCFI(index, en)
          }
        } catch { /* egal */ }
        const next = {
          section: d.section?.current,
          fraction: d.fraction ?? 0,
          chapter: d.tocItem?.label?.trim() ?? '',
          tocHref: d.tocItem?.href,
          cfi: d.cfi,
          startCfi, endCfi,
          minutesLeftInChapter: d.time?.section,
          charsLeftSection: (d.time?.section ?? 0) * 1600,   // foliate rechnet mit 1600 Zeichen je Minute
          charsLeftBook: (d.time?.total ?? 0) * 1600,
          excerpt: range?.toString().trim().replace(/\s+/g, ' ').slice(0, 140) ?? '',
        }
        setLoc(next)
        // Spoiler-Grenze: nach einem Sprung (Suche, Inhalt …) gilt noch die alte Stelle,
        // bis man dort ein paar Seiten weiterliest
        if (range && d.section?.current != null) {
          if (jumping.current) turnsSinceJump.current = 0
          else if (turnsSinceJump.current < 3) turnsSinceJump.current++
          if (!placeRef.current || turnsSinceJump.current >= 3) placeRef.current = { index: d.section.current, range }
        }
        // eigenes Lesetempo messen (nicht beim Vorlesen – da blättert der Ton)
        if (document.visibilityState === 'visible' && !raPlayingRef.current) {
          paceRef.current ??= paceTracker(id)
          paceRef.current.step(next.fraction, (d.location?.total ?? 0) * CHARS_PER_PAGE)
        }
        setEdge(scrollEdge(view))
        tracker.current?.activity()
        // Fortschritt speichern (gebündelt, nicht bei jedem Scrollschritt)
        clearTimeout(saveTimer)
        pendingSave = { fraction: next.fraction, cfi: next.cfi, chapter: next.chapter, ...(fileKey ? { file: fileKey } : {}) }
        saveTimer = setTimeout(() => { const p = pendingSave; pendingSave = null; if (p) saveProgress(id, p) }, 800)
      })

      view.addEventListener('load', e => attachPageHandlers(e.detail.doc))
      // Mausrad/Trackpad über dem Rand neben dem Text
      view.addEventListener('wheel', onWheel, { passive: true })

      // Ohne gespeicherten Stand: am Anfang des eigentlichen Textes beginnen
      setOpenStep(progress ? 'Deine letzte Stelle wird gesucht …' : 'Erste Seite wird vorbereitet …')
      await view.init({ lastLocation: progress?.cfi, showTextStart: true })
      if (!alive) return
      // Vom Hörbuch übergeben (nur Anteil, keine genaue Stelle)
      if (!progress?.cfi && progress?.fraction > 0) await view.goToFraction(progress.fraction)
      // Buchpaar: Kapitel-Anfänge merken, Partner und evtl. neuere Hörposition
      try {
        const fr = view.getSectionFractions()
        const flat = []
        const walk = items => { for (const it of items ?? []) { flat.push(it); walk(it.subitems) } }
        walk(view.book.toc)
        const chapterMap = flat.map(it => ({ label: (it.label ?? '').trim(), f: fr[view.resolveNavigation(it.href)?.index] }))
          .filter(c => c.label && Number.isFinite(c.f))
        rememberEpubChapters(id, chapterMap)
      } catch { /* egal */ }
      partnerOf(book).then(p => { if (alive) setPartner(p) })
      newerPartnerPosition(id).then(o => { if (alive && o) setPairOffer(o) }).catch(() => {})
      // Lesen zählt nicht, solange vorgelesen wird (das zählt als Hören, s. u.)
      tracker.current = startTracking('read', book, () => !raRef.current?.playing)
      setHasAudio(hasReadaloud(view.book))
      setToc(view.book.toc ?? [])
      setReady(true)
      // Ein paar Tage nicht gelesen → Rückblick anbieten
      lastReadAt.current = progress?.updatedAt ?? null
      if (progress?.updatedAt && Date.now() - progress.updatedAt > RECAP_AFTER && progress.fraction > 0.01 && progress.fraction < 0.98) setRecapOffer(progress.updatedAt)

      const o = await offerPromise
      if (!alive) { o?.release(); return }
      offerRef.current = o
      setOffer(o)
      { // evtl. neue Lesezeichen von anderen Geräten
        const bms = await listBookmarks(id); bookmarksRef.current = bms; setBookmarks(bms)
        for (const bm of bms) if (bm.kind === 'line' || bm.kind === 'spicy') view.addAnnotation({ value: bm.cfi, kind: bm.kind, level: bm.level })
      }
      reloadHighlights()
    }

    open().catch(err => { console.error(err); if (alive) setError(err.message || String(err)) })

    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onHide)
      removeEventListener('pagehide', leave)
      offerRef.current?.release()
      offerRef.current = null
      tracker.current?.stop()
      tracker.current = null
      paceRef.current?.flush()
      paceRef.current = null
      leave()  // Buch verlassen → Position speichern und sofort an Hardcover
      scheduleSync(1500)
      if (raRef.current) { raRef.current.destroy(); raRef.current = null; mediaSession.clearSession() }
      view?.close()
      view?.remove()
      viewRef.current = null
      indexRef.current = null; placeRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  // ---- Einstellungen anwenden, wenn sie sich ändern ----
  useEffect(() => {
    if (ready && viewRef.current) applySettings(viewRef.current, settings, page)
    // Schrift für Legasthenie: erst laden, dann die Seite noch einmal gestalten
    if (ready && settings.font === 'dyslexic' && !isDyslexicReady()) {
      loadDyslexic().then(() => { if (viewRef.current) applySettings(viewRef.current, settingsRef.current, pageRef.current) }).catch(() => {})
    }
  }, [settings, ready, page.bg, page.fg, page.link]) // eslint-disable-line react-hooks/exhaustive-deps

  // Statusleiste in Seitenfarbe – schon vor dem ersten Zeichnen, sonst legt das iPad einen Schatten darunter
  useLayoutEffect(() => {
    const root = document.documentElement, body = document.body
    root.style.setProperty('--status-bg', page.bg)
    // iPhone/iPad färben die Leiste mit Uhr und Akku nach dem Seitenhintergrund
    // und dem Hell/Dunkel-Modus – beides muss zur Buchseite passen
    const before = root.style.colorScheme
    root.style.colorScheme = page.dark ? 'dark' : 'light'
    body.style.background = page.bg
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', page.bg)
    return () => {
      root.style.removeProperty('--status-bg')
      root.style.colorScheme = before
      body.style.background = ''
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())
    }
  }, [page.bg, page.dark, scheme])

  // ---- Tippen auf die Seite: links/rechts blättern, Mitte = Leisten ein/aus ----
  // Hintergrund-Geräusch: läuft nur, solange das Buch offen und sichtbar ist
  useEffect(() => {
    setAmbient(settings.ambient, settings.ambientVolume)
  }, [settings.ambient, settings.ambientVolume])
  useEffect(() => {
    const onVis = () => document.visibilityState === 'hidden' ? pauseAmbient() : resumeAmbient()
    document.addEventListener('visibilitychange', onVis)
    addEventListener('pointerdown', resumeAmbient)
    return () => { document.removeEventListener('visibilitychange', onVis); removeEventListener('pointerdown', resumeAmbient); stopAmbient() }
  }, [])

  const attachPageHandlers = useCallback(doc => {
    let lastTap = null, tapTimer = null
    doc.addEventListener('click', e => {
      if (e.defaultPrevented || e.target.closest?.('a[href]')) return
      if (!doc.getSelection()?.isCollapsed) return
      const frame = doc.defaultView.frameElement
      const rect = frame?.getBoundingClientRect()
      const x = (rect?.left ?? 0) + e.clientX
      const y = (rect?.top ?? 0) + e.clientY
      const w = window.innerWidth, hgt = window.innerHeight
      // Bild im Buch antippen → groß ansehen und speichern
      const pic = e.target.closest?.('img, image') ?? e.target.closest?.('svg')?.querySelector('image')
      const box = pic?.getBoundingClientRect()
      if (box && box.width > 40 && box.height > 40) {
        clearTimeout(tapTimer); lastTap = null
        openPictureRef.current?.(doc, pic)
        return
      }
      // Blättern nur an den schmalen Rändern links/rechts (je 20 %) – die ganze
      // Mitte und die Streifen oben/unten blenden nur die Leisten ein/aus
      const edgeBand = y < hgt * 0.18 || y > hgt * 0.82
      const paginated = settingsRef.current.flow === 'paginated'
      // Kurz warten: Tippen auf eine Markierung öffnet diese statt zu blättern
      annotationTapped.current = false
      if (paginated && !edgeBand && (x < w * 0.2 || x > w * 0.8)) {
        lastTap = null
        setTimeout(() => {
          if (annotationTapped.current) return
          if (x < w * 0.2) viewRef.current?.goLeft(); else viewRef.current?.goRight()
        }, 0)
        return
      }
      // Mitte: Doppeltippen auf ein Wort = Lesezeichen-Linie; einfaches Tippen = Leisten ein/aus
      const now = Date.now()
      if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
        clearTimeout(tapTimer); lastTap = null
        quickBookmarkRef.current?.(doc, e.clientX, e.clientY)
        return
      }
      lastTap = { t: now, x: e.clientX, y: e.clientY }
      const target = e.target
      clearTimeout(tapTimer)
      tapTimer = setTimeout(async () => {
        lastTap = null
        if (annotationTapped.current) return
        // Beim Mitlesen: Satz antippen → dort weiterlesen
        if (await raJumpRef.current?.(doc, target)) return
        setChrome(c => !c)
      }, 300)
    })
    // Maus (Mac): Doppelklick markiert das Wort → daraus die Lesezeichen-Linie
    doc.addEventListener('dblclick', e => {
      clearTimeout(tapTimer); lastTap = null
      quickBookmarkRef.current?.(doc, e.clientX, e.clientY)
    })
    // Text markiert → Feld mit Kategorien zeigen – aber erst, wenn die Markierung
    // fertig ist: Solange sie sich ändert (Ziehen) oder der Finger noch liegt,
    // bleibt das Feld weg, damit man beliebig viel markieren kann.
    let selTimer, touching = false
    const showWhenStable = delay => {
      clearTimeout(selTimer)
      selTimer = setTimeout(() => {
        if (touching) return
        const sel = doc.getSelection()
        const text = sel?.toString().trim()
        if (!sel || sel.isCollapsed || !text) { setSelection(s => s?.doc === doc ? null : s); return }
        const index = viewRef.current?.renderer.getContents().find(c => c.doc === doc)?.index
        if (index == null) return
        setReactFor(null); setMarkInfo(null)
        setSelection({ index, range: sel.getRangeAt(0).cloneRange(), doc, text })
      }, delay)
    }
    doc.addEventListener('selectionchange', () => {
      // während des Ziehens ausblenden – aber nicht, wenn gerade markiert wird (Notizfeld bekommt den Fokus)
      if (!marking.current) setSelection(s => s?.doc === doc ? null : s)
      showWhenStable(650)
    })
    doc.addEventListener('touchstart', () => { touching = true }, { passive: true })
    const lift = () => { touching = false; showWhenStable(350) }
    doc.addEventListener('touchend', lift, { passive: true })
    doc.addEventListener('touchcancel', lift, { passive: true })
    doc.addEventListener('keydown', onKey)
    // Scroll-Modus: am Kapitelende weiterziehen → nächstes Kapitel
    doc.addEventListener('wheel', onWheel, { passive: true })
    doc.addEventListener('touchstart', onTouchStart, { passive: true })
    doc.addEventListener('pointerdown', () => { tracker.current?.activity(); resumeAmbient() }, { passive: true })
    // Rechtsklick-/Systemmenü im Buch unterdrücken (iPad mit Maus/Trackpad, Mac) – es gibt die eigene Leiste
    doc.addEventListener('contextmenu', e => e.preventDefault())
    doc.addEventListener('touchend', onTouchEnd, { passive: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- Scroll-Modus: Kapitelwechsel durch Weiterscrollen ----
  // foliate-js zeigt im Scroll-Modus immer nur ein Kapitel. Ist man an dessen
  // Ende (oder Anfang) und scrollt weiter, wird das nächste (vorige) geladen.
  const turning = useRef(false)
  const wheelSum = useRef(0)
  const wheelTimer = useRef(null)
  const touch = useRef(null)

  const turnSection = useCallback(async dir => {
    const view = viewRef.current
    if (!view || turning.current) return
    // Vor dem ersten bzw. nach dem letzten Kapitel gibt es nichts – foliate-js
    // würde sonst hängen bleiben.
    const index = adjacentSection(view, dir)
    if (index == null) return
    turning.current = true
    wheelSum.current = 0
    // direkt zum Kapitel (nicht über prev/next: die scrollen beim Zurückfedern nur zum Anfang);
    // zurück = ans Ende des vorigen Kapitels
    try { await view.renderer.goTo({ index, anchor: dir > 0 ? () => 0 : () => 1 }) }
    catch (err) { console.warn(err) }
    finally { setTimeout(() => { turning.current = false }, 500) }
  }, [])

  const onWheel = useCallback(e => {
    const view = viewRef.current
    if (settingsRef.current.flow !== 'scrolled' || !view) return
    const at = edgeOf(view.renderer)
    const dir = e.deltaY > 0 ? 1 : e.deltaY < 0 ? -1 : 0
    if (!dir || !(dir > 0 ? at.end : at.start)) { wheelSum.current = 0; return }
    // erst nach einem deutlichen "Weiterdrücken" umschalten
    wheelSum.current += Math.abs(e.deltaY)
    clearTimeout(wheelTimer.current)
    wheelTimer.current = setTimeout(() => { wheelSum.current = 0 }, 400)
    if (wheelSum.current > 220) turnSection(dir)
  }, [turnSection])

  const onTouchStart = useCallback(e => {
    const view = viewRef.current
    if (settingsRef.current.flow !== 'scrolled' || !view) return
    touch.current = e.touches.length > 1 ? null : { y: e.touches[0]?.screenY ?? 0, at: edgeOf(view.renderer) }
  }, [])

  const onTouchEnd = useCallback(e => {
    const view = viewRef.current, t = touch.current
    touch.current = null
    if (!t || !view || settingsRef.current.flow !== 'scrolled') return
    if (e.view?.getSelection && !e.view.getSelection().isCollapsed) return   // beim Markieren nicht umschalten
    const dy = t.y - (e.changedTouches[0]?.screenY ?? t.y) // > 0: nach oben gewischt (weiterlesen)
    const at = edgeOf(view.renderer)
    if (dy > 70 && t.at.end && at.end) turnSection(1)
    else if (dy < -70 && t.at.start && at.start) turnSection(-1)
  }, [turnSection])

  // ---- Tastatur (Mac) ----
  const onKey = useCallback(e => {
    const view = viewRef.current
    if (!view || e.target.closest?.('input, textarea')) return
    if (['ArrowLeft', 'PageUp'].includes(e.key)) view.goLeft()
    else if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault?.(); view.goRight() }
  }, [])
  useEffect(() => {
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onKey])

  // ---- Lesezeichen ----
  // Liegt ein Lesezeichen auf der sichtbaren Seite? (über den Text statt über die
  // Adresse: am Kapitelanfang beginnt die Seite mal bei der Überschrift, mal davor)
  const current = useMemo(() => {
    const view = viewRef.current, page = view?.lastLocation?.range
    if (!loc || !page) return null
    return bookmarks.find(b => {
      if (b.kind === 'spicy') return false
      try {
        const nav = view.resolveNavigation(b.cfi)
        if (nav?.index !== loc.section) return false
        const a = nav.anchor(page.startContainer.ownerDocument)
        const at = a.startContainer ? a : rangeOf(a)
        const where = page.comparePoint(at.startContainer, at.startOffset)
        if (where < 0) return blankBetween(at, page)
        return where === 0 && (page.compareBoundaryPoints(0, at) === 0 || !blankBetween(at, page, true))
      } catch { return false }
    }) ?? null
  }, [bookmarks, loc])

  async function toggleBookmark() {
    if (!loc) return
    if (current) return removeBookmark(current)
    await addBookmark({
      id: newId(), bookId: id, cfi: loc.startCfi, label: loc.chapter,
      excerpt: loc.excerpt, fraction: loc.fraction, createdAt: Date.now(),
    })
    setBookmarks(await listBookmarks(id))
    scheduleSync(2000)
  }
  async function removeBookmark(bm) {
    await deleteBookmark(bm.id)
    noteBookmarkDeleted(bm.id)
    if (bm.kind === 'line' || bm.kind === 'spicy') viewRef.current?.deleteAnnotation({ value: bm.cfi })
    setBookmarks(await listBookmarks(id))
    scheduleSync(2000)
  }

  // Lesezeichen-Linie über der markierten Zeile (es gibt immer nur eine pro Buch –
  // wie ein echtes Lesebändchen)
  async function setLineBookmark(s = selection) {
    const view = viewRef.current
    if (!view || !s) return
    const cfi = view.getCFI(s.index, s.range)
    for (const old of bookmarksRef.current.filter(b => b.kind === 'line')) {
      await deleteBookmark(old.id); noteBookmarkDeleted(old.id)
      view.deleteAnnotation({ value: old.cfi })
    }
    const ctx = contextOf(s.range)
    navigator.vibrate?.(15)
    await addBookmark({
      id: newId(), bookId: id, cfi, kind: 'line', label: loc?.chapter ?? '',
      excerpt: ((ctx?.pre ? '…' + ctx.pre.slice(-30) : '') + s.text + (ctx?.post ?? '')).slice(0, 140),
      fraction: loc?.fraction ?? 0, createdAt: Date.now(),
    })
    s.doc.getSelection()?.removeAllRanges()
    setSelection(null)
    const list = await listBookmarks(id)
    bookmarksRef.current = list
    setBookmarks(list)
    view.addAnnotation({ value: cfi, kind: 'line' })
    scheduleSync(2000)
  }

  function answerOffer(jump) {
    const o = offerRef.current
    if (jump && o) {
      if (o.remote.cfi) {
        // vom anderen Gerät mit einer anderen Datei → nur bis zum Absatz genau
        if (o.remote.file && o.remote.file !== (meta?.fileKey ?? meta?.syncKey)) foreignCfis.current.add(o.remote.cfi)
        viewRef.current?.goTo(o.remote.cfi)
      }
      else viewRef.current?.goToFraction(o.remote.fraction ?? 0)
    }
    o?.release()
    offerRef.current = null
    setOffer(null)
  }

  // ---- Markierungen ----
  function annotationFor(h) {
    const cat = categoriesRef.current.find(c => c.id === h.catId)
    return { value: h.cfi, color: colorOf(cat?.color).mark }
  }
  async function reloadHighlights() {
    const view = viewRef.current
    const fresh = await listHighlights(id)
    const old = highlightsRef.current
    // Weggefallene entfernen, alle anderen (neu) zeichnen
    for (const h of old) if (!fresh.some(f => f.cfi === h.cfi)) view?.deleteAnnotation({ value: h.cfi })
    highlightsRef.current = fresh
    setHighlights(fresh)
    for (const h of fresh) view?.addAnnotation(annotationFor(h))
  }
  // Farbe einer Kategorie geändert → neu zeichnen
  useEffect(() => {
    if (!ready) return
    for (const h of highlightsRef.current) viewRef.current?.addAnnotation(annotationFor(h))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories, ready])
  // Abgleich hat Daten geändert → neu laden
  useEffect(() => { if (ready) { reloadHighlights(); reloadInks(); reloadImages() } }, [sync.dataVersion]) // eslint-disable-line react-hooks/exhaustive-deps

  async function highlightSelection(cat) {
    const view = viewRef.current, s = selection
    if (!view || !s) return null
    marking.current = true
    setTimeout(() => { marking.current = false }, 500)
    const cfi = view.getCFI(s.index, s.range)
    const existing = highlightsRef.current.find(h => h.cfi === cfi)
    const h = existing
      ? await updateHighlight(existing, { catId: cat.id })
      : await createHighlight({
        bookId: id, cfi, text: s.text.replace(/\s+/g, ' ').slice(0, 2000), context: contextOf(s.range),
        chapter: loc?.chapter ?? '', fraction: loc?.fraction ?? null, catId: cat.id,
      })
    s.doc.getSelection()?.removeAllRanges()
    setSelection(null)
    setReactFor(h)   // Feld bleibt ohne Flackern offen
    const list = [...highlightsRef.current.filter(x => x.id !== h.id), h].sort((a, b) => (a.fraction ?? 0) - (b.fraction ?? 0))
    highlightsRef.current = list
    setHighlights(list)
    view.addAnnotation(annotationFor(h))
    return h
  }
  async function pickCategory(cat) {
    if (reactFor) {   // schon markiert → nur die Kategorie ändern
      const h = await updateHighlight(reactFor, { catId: cat.id })
      replaceHighlight(h); describeMark(h); return h
    }
    const place = selection
    const h = await highlightSelection(cat)
    if (h) { setReactFor(h); describeMark(h, place) }
    return h
  }
  const fallbackCat = () => categoriesRef.current.find(c => c.id === 'other') ?? categoriesRef.current.at(-1)
  // Notiz oder Emoji ohne gewählte Kategorie → „Einfach markiert“
  async function noteOnMark(note, target) {
    const h = target ?? reactFor ?? (note ? await highlightSelection(fallbackCat()) : null)
    if (h && (h.note ?? '') !== note) replaceHighlight(await updateHighlight(h, { note }))
  }
  // Person/Ort markiert: kam der Name schon vor?
  const markRun = useRef(0)
  const markPlace = useRef(null)   // { id, index, range } der gerade gesetzten Markierung
  async function describeMark(h, place) {
    const run = ++markRun.current
    setMarkInfo(null)
    if (place) markPlace.current = { id: h.id, index: place.index, range: place.range }
    else if (markPlace.current?.id === h.id) place = markPlace.current
    const cat = categoriesRef.current.find(c => c.id === h.catId)
    const eid = entityId(h.catId, h.text)
    if (!isTerm(h, cat) || !indexRef.current) return
    const entity = buildEntities([...highlightsRef.current.filter(x => x.id !== h.id), ...earlier.highlights, h], categoriesRef.current).get(eid)
    if (!entity) return
    const limit = place ? limitOf({ index: place.index, range: place.range }, true) : readLimit()
    const old = earlier.highlights.find(x => entityId(x.catId, x.text) === eid)
    const found = await indexRef.current.find(entity, limit, () => run === markRun.current).catch(() => null)
    if (!found || run !== markRun.current) return
    const n = found.reduce((k, c) => k + c.items.length, 0)
    // hier neu und noch nie markiert: im Text der früheren Bände nachsehen (letzter zuerst)
    let before = null
    if (!n && !old) for (const b of [...earlier.books].reverse()) {
      if (!canRead(b)) continue
      try {
        earlier.index[b.id] ??= await openEarlier(b)
        const hits = await earlier.index[b.id]?.find(entity, null, () => run === markRun.current)
        if (hits?.length) { before = { b, n: hits.reduce((k, c) => k + c.items.length, 0) }; break }
      } catch (err) { console.warn(err) }
      if (run !== markRun.current) return
    }
    if (run !== markRun.current) return
    setMarkInfo({ id: eid, text: before ? `${entity.label} kam schon ${before.n}× in „${before.b.title}“ vor` : n ? `${entity.label} kam schon ${n}× vor, zuerst: ${found[0].label}`
      : old ? `${entity.label} kennst du aus „${old.fromBook.title}“`
      : `${entity.label} ist neu – kommt hier zum ersten Mal vor` })
  }
  function replaceHighlight(h) {
    const list = highlightsRef.current.map(x => x.id === h.id ? h : x)
    highlightsRef.current = list
    setHighlights(list)
    viewRef.current?.addAnnotation(annotationFor(h))
    setReactFor(r => r?.id === h.id ? h : r)
  }
  async function react(key) {
    const h = reactFor ?? await pickCategory(fallbackCat())
    if (!h) return
    replaceHighlight(await updateHighlight(h, { reaction: h.reaction === key ? '' : key }))
  }
  async function deleteHl(h, sure) {
    if (!sure && !confirm('Markierung löschen?')) return
    // Andere Namen, Gruppen, Notizen und Verbindungen an die nächste Markierung derselben Person weitergeben
    const heir = (h.aliases?.length || h.relations?.length || h.groups?.length || h.notes?.length || h.portrait) && highlightsRef.current.find(x => x.id !== h.id && entityId(x.catId, x.text) === entityId(h.catId, h.text))
    if (heir) replaceHighlight(await updateHighlight(heir, { aliases: [...new Set([...(heir.aliases ?? []), ...(h.aliases ?? [])])], relations: [...(heir.relations ?? []), ...(h.relations ?? [])],
      groups: [...new Set([...(heir.groups ?? []), ...(h.groups ?? [])])], notes: [...(heir.notes ?? []), ...(h.notes ?? [])], portrait: heir.portrait || h.portrait || '' }))
    await removeHighlight(h)
    viewRef.current?.deleteAnnotation({ value: h.cfi })
    const list = highlightsRef.current.filter(x => x.id !== h.id)
    highlightsRef.current = list
    setHighlights(list)
    setHlSheet(null)
  }
  function searchFor(text) {
    searchState.current = { query: text.trim(), results: [], autoRun: true }
    setHlSheet(null)
    setPanel('search')
  }

  // ---- Personen & Orte ----
  const entities = useMemo(() => buildEntities([...highlights, ...earlier.highlights], categories), [highlights, earlier, categories])
  const entitiesRef = useRef(entities)
  entitiesRef.current = entities
  // Szenen-Bilder (z. B. Fanart zu Kapitel 34) bleiben verdeckt, bis man so weit ist
  const place = loc && { index: placeRef.current?.index ?? 0, fraction: loc.fraction }
  const locked = img => !meta?.read && !img.fromBook && !img.sceneSeen && !sceneReached(img, place)
  const lockKey = images.map(i => locked(i) ? 1 : 0).join('')
  const allImages = useMemo(() => [...images.filter(i => !locked(i)), ...earlier.images], [images, earlier, lockKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const [sceneLater, setSceneLater] = useState([])   // „Später“ getippt
  const [sceneOpen, setSceneOpen] = useState(null)
  const newScenes = useMemo(() => ready ? images.filter(i => i.scene && !i.sceneSeen && !locked(i) && !sceneLater.includes(i.id)) : [], [images, lockKey, sceneLater, ready]) // eslint-disable-line react-hooks/exhaustive-deps
  const sceneImage = images.find(i => i.id === sceneOpen)
  const sceneUrls = useBlobUrls(useMemo(() => sceneImage ? [sceneImage] : [], [sceneImage]))
  async function showScene(img) {
    await updateImage(img, { sceneSeen: true })
    await reloadImages()
    setSceneOpen(img.id)
  }
  const chapterList = useMemo(() => {
    const out = []
    const walk = items => { for (const it of items ?? []) {
      let index
      try { index = viewRef.current?.resolveNavigation(it.href)?.index } catch { /* egal */ }
      if (index != null && it.label?.trim()) out.push({ label: it.label.trim(), index })
      walk(it.subitems)
    } }
    walk(toc)
    return out
  }, [toc])
  // Anfang und Ende des Kapitels (Anteil am ganzen Buch) für den Balken unten
  const chapterSpan = useMemo(() => {
    const fr = viewRef.current?.getSectionFractions() ?? []
    const i = loc?.section
    if (i == null || fr.length < 2) return [0, 1]
    const starts = [...new Set(chapterList.map(c => c.index))].sort((a, b) => a - b)
    const from = starts.filter(x => x <= i).at(-1) ?? 0, to = starts.find(x => x > i) ?? fr.length - 1
    return [fr[from] ?? 0, Math.min(1, fr[to] ?? 1)]
  }, [chapterList, loc?.section])
  const inChapter = loc ? Math.min(1, Math.max(0, (loc.fraction - chapterSpan[0]) / Math.max(1e-6, chapterSpan[1] - chapterSpan[0]))) : 0
  // Pfeile unten: Kapitelanfang bzw. voriges / nächstes Kapitel
  const chapterTarget = dir => {
    const starts = [...new Set(chapterList.map(c => c.index))].filter(x => x != null).sort((a, b) => a - b)
    const i = loc?.section
    if (i == null) return null
    if (dir > 0) return starts.find(x => x > i) ?? null
    const before = starts.filter(x => x <= i), page = viewRef.current?.lastLocation?.range
    const atStart = i === (before.at(-1) ?? 0) && (!page || atSectionStart(page))
    return (atStart ? before.at(-2) : before.at(-1)) ?? (i > 0 || !atStart ? 0 : null)
  }
  function turnChapter(dir) {
    if (raRef.current?.playing) return dir > 0 ? raNextChapter() : raPrevChapter()   // Ton läuft → er springt mit
    const k = chapterTarget(dir)
    if (k != null) goTo(k)
  }
  const maps = useMemo(() => allImages.filter(i => i.kind === 'map'), [allImages])
  const targets = useMemo(() => linkTargets(highlights, categories), [highlights, categories])
  const reloadImages = () => listImages(id).then(setImages)

  // Namen im aktuellen Kapitel in der Farbe ihrer Kategorie markieren
  const drawRun = useRef(0)
  const drawNamesRef = useRef(null)
  drawNamesRef.current = async () => {
    const view = viewRef.current
    const run = ++drawRun.current
    const content = view?.renderer?.getContents?.()[0]
    if (!content) return
    for (const cfi of nameCfis.current.keys()) if (!highlightsRef.current.some(h => h.cfi === cfi)) view.deleteAnnotation({ value: cfi })
    nameCfis.current.clear()
    if (settingsRef.current.nameMarks === false || !entitiesRef.current.size) return
    const { doc, index } = content
    const marked = new Set(highlightsRef.current.map(h => h.cfi))
    const names = namesInDoc(doc, buildMatcher(entitiesRef.current.values()))
    for (const [i, { id: eid, range }] of names.entries()) {
      if (i % 40 === 39) await new Promise(res => setTimeout(res, 0))   // Seite bleibt flüssig
      if (run !== drawRun.current || !viewRef.current) return
      let cfi
      try { cfi = view.getCFI(index, range) } catch { continue }
      if (marked.has(cfi)) continue
      nameCfis.current.set(cfi, eid)
      view.addAnnotation({ value: cfi, kind: 'name', color: colorOf(entitiesRef.current.get(eid)?.cat.color).mark })
    }
  }
  const nameKey = [...entities.values()].map(e => `${e.id}|${[...e.names].join(',')}|${e.cat.color}`).sort().join(';')
  useEffect(() => { if (ready) drawNamesRef.current() }, [nameKey, settings.nameMarks, ready])

  // Bis wohin darf die Übersicht zeigen? (Ende der sichtbaren Seite)
  function limitOf(place, atStart) {
    if (!place) return null
    const { index, range } = place
    const root = range.startContainer.ownerDocument ?? range.startContainer
    const p = pointIn(blocksOf(root), ...(atStart ? [range.startContainer, range.startOffset] : [range.endContainer, range.endOffset]))
    return { index, ...p }
  }
  // schon gelesenes Buch: alles zeigen
  const readLimit = () => meta?.read ? { index: 1e9, block: 0, offset: 0 } : limitOf(placeRef.current) ?? { index: 0, block: 0, offset: 0 }
  const openEntityRef = useRef(null)
  // back: aus dem Wissensbuch geöffnet → beim Schließen dorthin zurück
  openEntityRef.current = (eid, back) => {
    setHlSheet(null); setPanel(null); setReactFor(null); setMarkInfo(null)
    setEntityOpen({ id: eid, limit: readLimit(), back })
  }
  const openEntityFor = (catId, text) => openEntityRef.current(entityId(catId, text))
  const entity = entityOpen && entities.get(entityOpen.id)
  const entityList = useMemo(() => [...entities.values()], [entities])
  // Wissen geändert: eigenes Buch direkt, Markierung aus einem früheren Band neu laden
  const knowledgeChanged = h => { if (h.bookId === id) replaceHighlight(h); else earlierNotes(meta).then(x => setEarlier(e => ({ ...x, index: e.index }))) }
  // Reihe oder frühere Bände geändert → deren Wissen neu holen
  const seriesChanged = async () => { const b = await getBook(id); setMeta(m => ({ ...m, series: b.series, seriesIndex: b.seriesIndex })); setEarlier({ ...await earlierNotes(b), index: {} }) }
  // Gruppen direkt beim Markieren
  const markEntity = reactFor && isTerm(reactFor, categories.find(c => c.id === reactFor.catId)) ? entities.get(entityId(reactFor.catId, reactFor.text)) : null
  const markGroups = markEntity && { all: groupsOf(entityList.filter(e => e.catId === markEntity.catId)), on: markEntity.groups,
    toggle: g => markEntity.groups.includes(g) ? leaveGroup(markEntity, g, knowledgeChanged) : addGroup(markEntity, id, g, knowledgeChanged) }
  function openRecap() {
    setPanel(null); setRecapOffer(null); setSelection(null); setReactFor(null)
    setRecap({ limit: limitOf(placeRef.current, true) ?? { index: 0, block: 0, offset: 0 }, loc })
  }
  const bookContext = {
    chapters: chapterList, locked,
    here: () => ({ cfi: loc?.startCfi ?? loc?.cfi, chapter: loc?.chapter ?? '', title: meta?.title }),
    goTo: cfi => { setMapsOpen(false); setBookImage(null); setSceneOpen(null); setEntityOpen(null); goTo(cfi) },
    openEntity: (catId, name) => { setMapsOpen(false); setBookImage(null); setSceneOpen(null); openEntityFor(catId, name) },
  }

  // ---- Bilder aus dem Buch ----
  const openPictureRef = useRef(null)
  openPictureRef.current = async (doc, el) => {
    try {
      const src = el.currentSrc || el.src || el.getAttribute('href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href')
      const blob = await (await fetch(new URL(src, doc.baseURI))).blob()
      const caption = el.closest('figure')?.querySelector('figcaption')?.textContent || el.getAttribute('alt') || el.getAttribute('title') || ''
      const index = viewRef.current.renderer.getContents()[0].index
      const range = doc.createRange(); range.selectNode(el)
      const cfi = viewRef.current.getCFI(index, range)
      const name = caption.trim().replace(/\s+/g, ' ').slice(0, 80) || loc?.chapter || 'Bild'
      setBookImage({ image: { name, blob, from: { cfi, chapter: loc?.chapter ?? '' } }, url: URL.createObjectURL(blob),
        saved: images.find(i => i.from?.cfi === cfi) ?? null })
    } catch (err) { console.warn('Bild konnte nicht geöffnet werden', err) }
  }
  function closePicture() { URL.revokeObjectURL(bookImage?.url); setBookImage(null) }
  async function savePicture(kind) {
    const { name, blob, from } = bookImage.image
    const saved = await addImage(id, new File([blob], name, { type: blob.type }), { name, from, ...(kind ? { kind } : {}) })
    setBookImage(b => b && { ...b, saved })
    reloadImages()
  }
  // ---- Zeichnen ----
  const undoStack = useRef([])
  const showInk = ink => viewRef.current?.addAnnotation({ value: ink.cfi, kind: 'ink', ink })
  async function addStroke(pts, style) {
    const view = viewRef.current
    const content = view?.renderer.getContents()[0]
    if (!content) return
    const { doc, index } = content
    const f = doc.defaultView.frameElement.getBoundingClientRect()
    const xs = pts.filter((_, i) => i % 2 === 0).map(x => x - f.left), ys = pts.filter((_, i) => i % 2).map(y => y - f.top)
    const mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (Math.min(...ys) + Math.max(...ys)) / 2
    // Kurz danach in der Nähe weitergezeichnet (z. B. Handschrift) → gehört zusammen
    const last = lastInk.current
    let ink = last && last.index === index && Date.now() - last.t < 2000 && Math.hypot(mx - last.x, my - last.y) < 160
      ? inksRef.current.find(i => i.id === last.id) : null
    let range = ink && inkRanges.current.get(ink.id)
    if (!range?.getClientRects()[0]) {
      range = charNear(doc, mx, my) ?? firstChar(view.lastLocation?.range)
      if (!range) return
      const cfi = view.getCFI(index, range)
      ink = inksRef.current.find(i => i.cfi === cfi) ?? { bookId: id, cfi, strokes: [] }
    }
    const r = range.getClientRects()[0], fs = fontSizeAt(range)
    const round = v => Math.round(v * 100) / 100
    const p = xs.flatMap((x, i) => [round((x - r.left) / fs), round((ys[i] - r.top) / fs)])
    const saved = await saveInk({ ...ink, strokes: [...ink.strokes, { c: style.c, w: round(style.w / fs), ...(style.m ? { m: true } : {}), p }] })
    inksRef.current = [...inksRef.current.filter(i => i.id !== saved.id), saved]
    lastInk.current = { id: saved.id, index, t: Date.now(), x: mx, y: my }
    undoStack.current.push(saved.id)
    await showInk(saved)
  }
  async function setStrokes(ink, strokes) {
    if (strokes.length) {
      const next = { ...ink, strokes }
      inksRef.current = inksRef.current.map(i => i.id === ink.id ? next : i)
      showInk(next)
      const saved = await saveInk(next)
      inksRef.current = inksRef.current.map(i => i.id === saved.id && i.strokes === strokes ? saved : i)
    } else {
      inksRef.current = inksRef.current.filter(i => i.id !== ink.id)
      viewRef.current?.deleteAnnotation({ value: ink.cfi })
      await removeInk(ink)
    }
  }
  function undoStroke() {
    for (let last = undoStack.current.pop(); last; last = undoStack.current.pop()) {
      const ink = inksRef.current.find(i => i.id === last)
      if (ink) { setStrokes(ink, ink.strokes.slice(0, -1)); return }
    }
  }
  function eraseAt(x, y) {
    const doc = viewRef.current?.renderer.getContents()[0]?.doc
    if (!doc) return
    const f = doc.defaultView.frameElement.getBoundingClientRect()
    for (const ink of inksRef.current) {
      const range = inkRanges.current.get(ink.id)
      if (range?.startContainer.ownerDocument !== doc) continue
      const r = range.getClientRects()[0]
      if (!r) continue
      const fs = fontSizeAt(range), px = (x - f.left - r.left) / fs, py = (y - f.top - r.top) / fs
      const near = s => s.p.some((_, i) => i % 2 === 0 && Math.hypot(s.p[i] - px, s.p[i + 1] - py) < 0.6 + s.w / 2)
      const rest = ink.strokes.filter(s => !near(s))
      if (rest.length < ink.strokes.length) setStrokes(ink, rest)
    }
  }
  function turnPage(dir) {
    const r = viewRef.current?.renderer
    lastInk.current = null
    if (dir > 0) r?.next(); else r?.prev()
  }
  async function reloadInks() {
    const fresh = await listInks(id)
    for (const i of inksRef.current) if (!fresh.some(f => f.id === i.id)) viewRef.current?.deleteAnnotation({ value: i.cfi })
    const old = new Map(inksRef.current.map(i => [i.id, i.updatedAt]))
    inksRef.current = fresh
    for (const i of fresh) if (old.get(i.id) !== i.updatedAt) showInk(i)
  }

  // Spicy-Stelle (nur in privaten Büchern): Linie in Pink mit Chilis, beliebig viele
  async function setSpicyBookmark(level) {
    const view = viewRef.current, s = selection
    if (!view || !s) return
    const cfi = view.getCFI(s.index, s.range)
    await addBookmark({
      id: newId(), bookId: id, cfi, kind: 'spicy', level, label: loc?.chapter ?? '',
      excerpt: s.text.slice(0, 140), fraction: loc?.fraction ?? 0, createdAt: Date.now(),
    })
    s.doc.getSelection()?.removeAllRanges()
    setSelection(null)
    const list = await listBookmarks(id)
    bookmarksRef.current = list
    setBookmarks(list)
    view.addAnnotation({ value: cfi, kind: 'spicy', level })
    scheduleSync(2000)
  }

  // Doppeltippen/Doppelklick auf ein Wort → Lesezeichen-Linie über dieser Zeile
  const quickBookmarkRef = useRef(null)
  quickBookmarkRef.current = (doc, x, y) => {
    try {
      const sel = doc.getSelection()
      let range = sel && !sel.isCollapsed ? sel.getRangeAt(0).cloneRange() : null
      if (!range) {
        const caret = doc.caretRangeFromPoint?.(x, y) ?? (() => {
          const p = doc.caretPositionFromPoint?.(x, y)
          if (!p) return null
          const r = doc.createRange(); r.setStart(p.offsetNode, p.offset); return r
        })()
        if (!caret) return
        sel.removeAllRanges(); sel.addRange(caret)
        sel.modify?.('move', 'backward', 'word'); sel.modify?.('extend', 'forward', 'word')
        range = sel.getRangeAt(0).cloneRange()
      }
      const text = range.toString().trim()
      const index = viewRef.current?.renderer.getContents().find(c => c.doc === doc)?.index
      if (!text || index == null) return
      setLineBookmark({ index, range, doc, text })
    } catch (err) { console.warn(err) }
  }

  // ---- Vorlesen ----
  // Satz markieren und – falls er nicht zu sehen ist – dorthin blättern
  async function showSentence(item) {
    const view = viewRef.current
    if (!view) return
    tracker.current?.activity()
    const resolved = view.resolveNavigation(item.text)
    if (!resolved) return
    const r = view.renderer
    let content = r.getContents().find(c => c.index === resolved.index)
    if (!content) {
      await r.goTo(resolved)
      content = r.getContents().find(c => c.index === resolved.index)
    }
    const el = content && resolved.anchor(content.doc)
    if (!el?.classList) return
    raElRef.current?.classList?.remove('lz-ra-active')
    el.classList.add('lz-ra-active')
    raElRef.current = el
    setRaSentence(el.textContent.trim().replace(/\s+/g, ' '))
    if (!onScreen(el)) await r.scrollToAnchor(el)
  }
  function hideSentence() {
    raElRef.current?.classList?.remove('lz-ra-active')
    raElRef.current = null
  }

  function readaloud() {
    if (raRef.current) return raRef.current
    const view = viewRef.current
    const ra = createReadaloud(view.book, {
      onHighlight: item => { showSentence(item).catch(err => console.warn(err)) },
      onUnhighlight: hideSentence,
      onState: (playing, reason) => {
        setRaPlaying(playing)
        // Pause → Position sofort speichern und an Hardcover (wie beim Hörbuch)
        if (!playing) leaveRef.current?.()
        mediaSession.setPlaybackState(playing)
        if (reason === 'sleep' || reason === 'end') setRaSleep(null)
      },
      onLoading: setRaLoading,
      onPosition: (t, playbackRate) => mediaSession.setTime(t.pos, t.dur, playbackRate),
      onError: err => { console.error(err); alert(`Vorlesen geht gerade nicht: ${err.message || err}`) },
    })
    ra.setRate(settingsRef.current.readaloudRate ?? 1)
    raRef.current = ra
    return ra
  }

  // Beim Mitlesen auf einen Satz getippt → ab diesem Satz vorlesen
  const raModeRef = useRef(null)
  raModeRef.current = raMode
  const raJumpRef = useRef(null)
  raJumpRef.current = async (doc, target) => {
    const ra = raRef.current
    if (!ra || raModeRef.current !== 'follow') return false
    const index = viewRef.current?.renderer.getContents().find(c => c.doc === doc)?.index
    if (index == null) return false
    const list = await ra.loadSection(index)
    const ids = new Map(list.map((it, j) => [it.text.split('#')[1], j]))
    for (let el = target; el && el !== doc.body; el = el.parentElement)
      if (el.id && ids.has(el.id)) {
        const j = ids.get(el.id)
        ra.play({ section: index, pick: () => j })
        return true
      }
    return false
  }

  // Ab hier vorlesen: erster Satz, der gerade auf dem Bildschirm beginnt.
  // Wird erst beim Antippen ermittelt (die Seite kann sich vorher noch neu aufgebaut haben).
  function startPoint() {
    const view = viewRef.current
    const content = view?.renderer.getContents()[0]
    if (!content) return { section: view?.lastLocation?.section?.current ?? 0 }
    const { index, doc } = content
    const range = view.lastLocation?.range
    // Sofort merken, was gerade zu sehen ist – gleich erscheint die Leiste unten,
    // dann bricht das Buch neu um und die Seite sieht anders aus.
    const visible = new Set()
    for (const el of doc.body?.querySelectorAll('[id]') ?? []) if (startsOnScreen(el)) visible.add(el.id)
    return {
      section: index,
      pick: (list, k) => {
        if (k !== index) return 0
        const els = list.map(it => doc.getElementById(it.text.split('#')[1] ?? ''))
        // 1. der erste Satz, dessen Anfang zu sehen war
        const j = els.findIndex(el => el && visible.has(el.id))
        if (j >= 0) return j
        // 2. sonst: der erste Satz nach dem Seitenanfang
        if (range) for (let i = 0; i < els.length; i++) {
          try { if (els[i] && range.comparePoint(els[i], 0) >= 0) return i } catch { break }
        }
        return -1   // in diesem Kapitel kommt nichts mehr → nächstes Kapitel
      },
    }
  }

  function raToggle() {
    const ra = readaloud()
    if (ra.playing) { ra.pause(); return }
    if (globalAudio?.playing) globalAudio.pause()   // Hörbuch im Hintergrund anhalten
    setRaMode(m => m ?? 'follow')
    // Markierter Satz noch zu sehen → dort weiter, sonst ab der aktuellen Seite
    const el = raElRef.current
    const resume = ra.current && el?.isConnected && onScreen(el)
    ra.play(resume ? undefined : startPoint())
    raSession()
  }
  // Sperrbildschirm und Auto: Cover, Kapitel, Zeit und Knöpfe
  const raCover = useRef(null)
  const raChapter = useRef('')
  raChapter.current = loc?.chapter ?? ''
  async function raSession() {
    const show = () => mediaSession.setMetadata({ title: raChapter.current || meta?.title || '', artist: meta?.title ?? '', album: meta?.author ?? '', ...raCover.current })
    show()
    const skip = d => raRef.current?.seekBy(d)
    mediaSession.setHandlers({
      play: () => raRef.current?.remotePlay(),
      pause: () => raRef.current?.remotePause(),
      stop: () => raRef.current?.pause(),
      // ⏮ ⏭ am Lenkrad: 30 Sekunden statt nur einen Satz
      previoustrack: () => skip(-30),
      nexttrack: () => skip(30),
      seekbackward: d => skip(-(d?.seekOffset || 30)),
      seekforward: d => skip(d?.seekOffset || 30),
      seekto: d => { if (d?.seekTime != null) raRef.current?.seekChapter(d.seekTime) },
    })
    if (raCover.current) return
    const cover = await getCover(id).catch(() => null)
    raCover.current = cover ? { artworkUrl: await mediaSession.blobToDataUrl(cover), artworkType: cover.type } : {}
    if (raRef.current && raModeRef.current) show()
  }
  useEffect(() => { if (raMode && meta && raCover.current) raSession() }, [loc?.chapter]) // eslint-disable-line react-hooks/exhaustive-deps
  // Auto-Modus: Stelle merken (markiert den Satz, der gerade läuft → „Zitate & Notizen“)
  async function raMark() {
    const el = raElRef.current, view = viewRef.current
    const index = el && view?.renderer.getContents().find(c => c.doc === el.ownerDocument)?.index
    if (index == null || !loc) return false
    const range = el.ownerDocument.createRange()
    range.selectNodeContents(el)
    const plain = categories.filter(c => !c.group)
    const h = await createHighlight({
      bookId: id, cfi: view.getCFI(index, range), text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 2000), context: contextOf(range),
      chapter: loc.chapter ?? '', fraction: loc.fraction ?? null, catId: (plain.find(c => c.id === 'other') ?? plain.at(-1))?.id,
    })
    const list = [...highlightsRef.current, h].sort((a, b) => (a.fraction ?? 0) - (b.fraction ?? 0))
    highlightsRef.current = list
    setHighlights(list)
    view.addAnnotation(annotationFor(h))
    return true
  }
  function raClose() {
    raRef.current?.pause()
    letSleep('readaloud')
    hideSentence()
    setRaSleep(null)
    raRef.current?.sleepAtChapterEnd(false)
    setRaMode(null)
    mediaSession.clearSession()
  }
  // Nur hören: große Hörbuch-Ansicht (startet das Vorlesen, falls es noch nicht läuft)
  function raListen() {
    setChrome(true)
    if (!raRef.current?.playing) raToggle()
    setRaMode('listen')
  }
  // Kapitel mit Ton davor/danach
  function audioSection(from, dir) {
    const sections = viewRef.current?.book?.sections ?? []
    for (let k = from; k >= 0 && k < sections.length; k += dir) if (sections[k]?.mediaOverlay) return k
    return -1
  }
  function raPrevChapter() {
    const ra = raRef.current
    if (!ra) return
    if (ra.chapterTime().pos > 3) return ra.seekChapter(0)
    const k = audioSection(ra.section - 1, -1)
    ra.play({ section: k >= 0 ? k : ra.section })
  }
  function raNextChapter() {
    const ra = raRef.current
    if (!ra) return
    const k = audioSection(ra.section + 1, 1)
    if (k >= 0) ra.play({ section: k })
  }
  // Inhaltsverzeichnis in der Hör-Ansicht: Kapitel abspielen
  function raPlayHref(href) {
    const idx = viewRef.current?.resolveNavigation(href)?.index
    setPanel(null)
    if (idx != null) raRef.current?.play({ section: idx })
  }

  function raRate(r) {
    updateSettings({ readaloudRate: r })
    raRef.current?.setRate(r)
  }
  function raSetSleep(s) {
    setRaSleep(s)
    raRef.current?.sleepAtChapterEnd(s?.kind === 'chapter')
  }
  // Vorlesen zählt als Hörzeit – auch bei gesperrtem Bildschirm
  useEffect(() => {
    if (!raMode || !meta) return
    const t = startTracking('listen', meta, () => !!raRef.current?.playing)
    return () => t.stop()
  }, [raMode, meta?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Geschwindigkeit übernehmen (auch wenn sie woanders geändert wurde)
  useEffect(() => { raRef.current?.setRate(settings.readaloudRate ?? 1) }, [settings.readaloudRate])
  // Sleep-Timer (Minuten)
  useEffect(() => {
    if (raSleep?.kind !== 'minutes') return
    const t = setTimeout(() => { raRef.current?.pause(); setRaSleep(null) }, Math.max(0, raSleep.endsAt - Date.now()))
    return () => clearTimeout(t)
  }, [raSleep])

  // ---- Sprünge & Zurück ----
  function markJump() {
    jumping.current = true
    setTimeout(() => {
      jumping.current = false
      if (viewRef.current?.history.canGoBack) setCanJumpBack(true)
    }, 400)
  }
  function jumpBack() {
    viewRef.current?.history.back()
    setCanJumpBack(false)
  }

  const goTo = target => { markJump(); viewRef.current?.goTo(target); setPanel(null) }

  // Buchpaar: zum Hörbuch wechseln (Position umrechnen und übergeben)
  async function switchToAudio() {
    await leaveRef.current?.()
    const p = await handOver(id)
    if (p) navigate(`/listen/${p.id}`)
  }
  const closePanel = useCallback(() => setPanel(null), [])

  return (
    <BookContext.Provider value={bookContext}>
    <div className={`reader ${chrome ? 'chrome-visible' : 'chrome-hidden'} ${settings.fullPage !== false ? 'full-page' : ''}`}
      data-theme={page.dark ? 'dark' : 'light'}
      style={settings.theme === 'scheme' ? undefined : schemeVars(schemeFromPage(page, scheme))}>
      <header className="reader-bar reader-top">
        <button className="icon-btn" onClick={() => navigate('/')} aria-label="Zur Bibliothek"><Icon name="back" /></button>
        <div className="reader-title">{meta?.title}</div>
        {partner && !hasAudio && (
          <button className="icon-btn" onClick={switchToAudio} aria-label="Im Hörbuch weiterhören" title={`Weiterhören: ${partner.title}`}>
            <Icon name="headphones" />
          </button>
        )}
        {hasAudio && !raMode && (
          <>
            <button className="icon-btn" onClick={raToggle} aria-label="Vorlesen" title="Mitlesen: vorlesen mit Markierung">
              <Icon name="play" />
            </button>
            <button className="icon-btn" onClick={raListen} aria-label="Nur hören" title="Nur hören (Hörbuch-Ansicht)">
              <Icon name="headphones" />
            </button>
          </>
        )}
        <button className="icon-btn" onClick={() => setPanel('toc')} aria-label="Inhalt"><Icon name="list" /></button>
        <button className="icon-btn" onClick={() => setPanel('search')} aria-label="Suchen"><Icon name="search" /></button>
        <button className="icon-btn" onClick={() => { setNotebookTab('highlights'); setPanel('notebook') }} aria-label="Wissensbuch: Personen, Orte, Lore, Zitate, Bilder" title="Wissensbuch">
          <Icon name="notebook" />
        </button>
        {maps.length > 0 && (
          <button className="icon-btn" onClick={() => setMapsOpen(true)} aria-label="Karten" title="Karten"><Icon name="map" /></button>
        )}
        <button className="icon-btn" onClick={() => { setPanel(null); setChrome(false); setDrawing(true) }} disabled={!ready} aria-label="Zeichnen" title="Auf der Seite zeichnen"><Icon name="pen" /></button>
        <button className="icon-btn" onClick={() => setPanel('settings')} aria-label="Darstellung"><Icon name="text" /></button>
      </header>

      <button className={`bookmark-ribbon ${current ? 'active' : ''}`} onClick={toggleBookmark}
        aria-label={current ? 'Lesezeichen entfernen' : 'Lesezeichen setzen'} disabled={!ready}>
        <Icon name={current ? 'bookmarkFilled' : 'bookmark'} />
      </button>

      {canJumpBack && (
        <div className="jump-back">
          <button className="btn" onClick={jumpBack}><Icon name="back" size={16} /> Zurück</button>
          <button className="icon-btn small" onClick={() => setCanJumpBack(false)} aria-label="Ausblenden"><Icon name="close" size={14} /></button>
        </div>
      )}

      {(selection || reactFor) && !panel && !lookup && !hlSheet && !entity && (
        <MarkPanel categories={categories} highlight={selection ? null : reactFor}
          text={selection?.text} onPick={pickCategory} onReact={react} onNote={noteOnMark} onNoteOpen={() => reactFor ?? pickCategory(fallbackCat())}
          info={!selection ? markInfo?.text : null} onInfo={() => openEntityRef.current(markInfo.id)}
          groups={!selection ? markGroups : null}
          onBookmark={() => setLineBookmark()}
          onLookup={selection ? () => setLookup({
            text: selection.text,
            lang: selection.doc.documentElement.lang || [].concat(viewRef.current?.book?.metadata?.language ?? [])[0],
            context: selection.range.startContainer.parentElement?.closest('p, li, blockquote, div')?.textContent ?? '',
          }) : undefined}
          onSpicy={meta?.private ? setSpicyBookmark : undefined}
          onRemove={async () => { const h = reactFor; setReactFor(null); setMarkInfo(null); await deleteHl(h, true) }}
          onDone={() => { selection?.doc.getSelection()?.removeAllRanges(); setSelection(null); setReactFor(null); setMarkInfo(null) }} />
      )}

      {meta && !offer && needsLink(meta) && hc.user && !hcLink && !recapOffer && (
        <HardcoverLinkBanner onLink={() => setHcLink(true)}
          onSkip={async () => setMeta({ ...meta, hardcover: await linkBook(id, null) })} />
      )}
      {hcLink && meta && (
        <HardcoverLinkSheet book={meta} onClose={() => setHcLink(false)}
          onDone={hit => setMeta(m => ({ ...m, hardcover: { bookId: hit.id } }))} />
      )}

      {pairOffer && !offer && (
        <div className="sync-offer" role="status">
          <p>
            <strong>Im Hörbuch warst du weiter</strong>
            <span className="muted">{Math.round(pairOffer.fraction * 100)} %{pairOffer.chapter ? ` · ${pairOffer.chapter}` : ''} · {timeAgo(pairOffer.updatedAt)}</span>
          </p>
          <div className="sync-offer-actions">
            <button className="btn" onClick={() => setPairOffer(null)}>Hier bleiben</button>
            <button className="btn btn-primary" onClick={() => { markJump(); viewRef.current?.goToFraction(pairOffer.fraction); setPairOffer(null) }}>Dorthin springen</button>
          </div>
        </div>
      )}

      {recapOffer && !offer && !pairOffer && !selection && !reactFor && (
        <div className="sync-offer" role="status">
          <p><strong>Was bisher geschah?</strong><span className="muted">Zuletzt gelesen {timeAgo(recapOffer)}</span></p>
          <div className="sync-offer-actions">
            <button className="btn" onClick={() => setRecapOffer(null)}>Nicht nötig</button>
            <button className="btn btn-primary" onClick={openRecap}>Rückblick</button>
          </div>
        </div>
      )}

      {newScenes[0] && !sceneImage && !recapOffer && !offer && !pairOffer && !selection && !reactFor && !panel && !drawing && (
        <div className="sync-offer" role="status">
          <p><strong>Dein Bild zu „{newScenes[0].scene.label}“</strong><span className="muted">Du bist jetzt weit genug. Es verrät nichts mehr.</span></p>
          <div className="sync-offer-actions">
            <button className="btn" onClick={() => setSceneLater(l => [...l, newScenes[0].id])}>Später</button>
            <button className="btn btn-primary" onClick={() => showScene(newScenes[0])}>Ansehen</button>
          </div>
        </div>
      )}
      {sceneImage && (
        <SavedImageViewer image={sceneImage} url={sceneUrls.get(sceneImage.id)} targets={targets} onClose={() => setSceneOpen(null)}
          onChanged={n => { if (!n) setSceneOpen(null); reloadImages() }} />
      )}

      {offer && <SyncOffer offer={offer} onJump={() => answerOffer(true)} onStay={() => answerOffer(false)} />}

      {settings.flow === 'scrolled' && chrome && (edge === 'start' || edge === 'both') && (
        <button className="section-continue section-back" onClick={() => turnSection(-1)}>
          Voriges Kapitel
        </button>
      )}
      {settings.flow === 'scrolled' && (edge === 'end' || edge === 'both') && (
        <button className="section-continue" onClick={() => turnSection(1)}>
          Weiterziehen oder tippen für das nächste Kapitel
        </button>
      )}

      {settings.flow === 'scrolled' && settings.readingLine !== false && ready && (
        <div className="reading-line" aria-hidden="true"
          style={{
            height: `${Math.round(16 * (settings.fontSize / 100) * settings.lineHeight * 1.05)}px`,
            top: `${100 - (settings.readingLineHeight ?? 75)}%`,
          }} />
      )}

      <main className="reader-view" ref={containerRef}>
        {!ready && !error && <div className="reader-loading reader-opening"><Progress title={meta?.title} text={openStep} slowHint="Große Bücher brauchen beim Öffnen etwas länger." /></div>}
        {error && <div className="reader-loading">Fehler: {error}</div>}
      </main>

      {raMode === 'follow' && (
        <ReadaloudBar loading={raLoading} onListen={() => setRaMode('listen')} playing={raPlaying} rate={settings.readaloudRate ?? 1} sleep={raSleep}
          onToggle={raToggle} onPrev={() => raRef.current?.prev()} onNext={() => raRef.current?.next()}
          onRate={raRate} onSleep={raSetSleep} onClose={raClose} />
      )}

      <footer className="reader-bar reader-bottom">
        {chrome && ready ? (
          <input type="range" className="slider" min="0" max="0.995" step="0.005"
            style={{ '--p': `${inChapter * 100}%` }}
            value={inChapter} aria-label="Position im Kapitel"
            onChange={e => viewRef.current?.goToFraction(chapterSpan[0] + parseFloat(e.target.value) * (chapterSpan[1] - chapterSpan[0]))} />
        ) : ready && <div className="chapter-line" aria-hidden="true"><span style={{ width: `${inChapter * 100}%` }} /></div>}
        <div className="reader-status">
          {ready && <button className="chapter-step" onClick={() => turnChapter(-1)} disabled={chapterTarget(-1) == null} aria-label="Kapitelanfang oder voriges Kapitel"><Icon name="back" size={16} /></button>}
          <span className="reader-chapter">{loc?.chapter}</span>
          <span className="reader-rest">
            {chrome && loc?.charsLeftSection > 800 && <>Kapitel {duration(loc.charsLeftSection / charsPerMinute(id) * 60)} · </>}
            {chrome && loc?.charsLeftBook > 800 && <>Buch {duration(loc.charsLeftBook / charsPerMinute(id) * 60)} · </>}
            {loc ? percent(loc.fraction) : ''}
          </span>
          {ready && <button className="chapter-step next" onClick={() => turnChapter(1)} disabled={chapterTarget(1) == null} aria-label="Nächstes Kapitel"><Icon name="back" size={16} /></button>}
        </div>
      </footer>

      {raMode === 'listen' && (
        <ListenView loading={raLoading} book={meta} ra={raRef.current} playing={raPlaying} rate={settings.readaloudRate ?? 1} sleep={raSleep}
          chapter={loc?.chapter} sentence={raSentence} fraction={loc?.fraction}
          onToggle={raToggle} onRate={raRate} onSleep={raSetSleep}
          onChapters={() => setPanel('toc')} onPrevChapter={raPrevChapter} onNextChapter={raNextChapter}
          onMark={raMark} onText={() => setRaMode('follow')} onBack={() => navigate('/')} />
      )}
      {panel === 'toc' && <TocPanel toc={toc} currentHref={loc?.tocHref} onSelect={raMode === 'listen' ? raPlayHref : goTo} onClose={closePanel} />}
      {panel === 'search' && <SearchPanel view={viewRef.current} state={searchState.current} onSelect={goTo} onClose={closePanel} />}
      {panel === 'notebook' && (
        <NotebookPanel bookId={id} tab={notebookTab} highlights={highlights} categories={categories}
          onSelect={goTo} onClose={closePanel}
          onOpenHighlight={h => { setPanel(null); setHlSheet({ h }) }} entities={entityList} images={allImages}
          onEntity={eid => openEntityRef.current(eid, true)} onImages={reloadImages} onChanged={knowledgeChanged}
          series={meta && <SeriesTab book={meta} onBook={b => setMeta(m => ({ ...m, series: b.series, seriesIndex: b.seriesIndex }))} onChanged={seriesChanged} />}
          chapter={indexRef.current && <ChapterTab index={indexRef.current} entities={entityList} limit={readLimit()} here={viewRef.current?.renderer?.getContents?.()[0]?.index}
            images={allImages} targets={targets} onImages={reloadImages} onEntity={eid => openEntityRef.current(eid)} onRecap={openRecap} />} />
      )}
      {hlSheet && (
        <HighlightSheet key={hlSheet.h.id} highlight={hlSheet.h} categories={categories} autoFocusNote={hlSheet.note}
          onChange={replaceHighlight} onDelete={deleteHl} onSearch={searchFor} onEntity={openEntityFor} onClose={() => setHlSheet(null)} />
      )}
      {entity && meta && indexRef.current && (
        <EntitySheet key={entity.id} entity={entity} bookId={id} index={{ find: indexRef.current.find, together: indexRef.current.together, cfiOf: (_, it) => indexRef.current.cfiOf(viewRef.current, it) }}
          limit={entityOpen.limit} earlier={earlier} images={allImages} targets={targets} entities={entityList} onOpen={eid => openEntityRef.current(eid, entityOpen.back)}
          onGoTo={cfi => { setEntityOpen(null); goTo(cfi) }} onImages={reloadImages}
          onChanged={knowledgeChanged} onEdit={h => { setEntityOpen(null); setHlSheet({ h }) }}
          onClose={() => { setEntityOpen(null); if (entityOpen.back) { setNotebookTab(`cat:${entity.catId}`); setPanel('notebook') } }} />
      )}
      {bookImage && (bookImage.saved ? (
        <SavedImageViewer image={bookImage.saved} url={bookImage.url} targets={targets} onClose={closePicture}
          onChanged={n => { if (n) setBookImage(b => b && { ...b, saved: n }); else closePicture(); reloadImages() }} />
      ) : <ImageViewer image={bookImage.image} url={bookImage.url} onClose={closePicture} onSave={savePicture} />)}
      {recap && indexRef.current && (
        <RecapSheet index={indexRef.current} entities={entityList} limit={recap.limit} loc={recap.loc} since={lastReadAt.current} highlights={highlights} categories={categories} images={allImages}
          onEntity={eid => { setRecap(null); openEntityRef.current(eid) }} onGoTo={cfi => { setRecap(null); goTo(cfi) }} onClose={() => setRecap(null)} />
      )}
      {mapsOpen && maps.length > 0 && (
        <MapViewer maps={maps} targets={targets} onChanged={reloadImages} onClose={() => setMapsOpen(false)}
          onGoTo={cfi => { setMapsOpen(false); goTo(cfi) }} />
      )}
      {drawing && (
        <InkLayer dark={page.dark} onStroke={addStroke} onErase={eraseAt} onUndo={undoStroke} onTurn={turnPage} onDone={() => { setDrawing(false); lastInk.current = null }} />
      )}
      {panel === 'settings' && <SettingsPanel onClose={closePanel} />}
      {lookup && <LookupSheet text={lookup.text} lang={lookup.lang} context={lookup.context} bookId={id} bookTitle={meta?.title ?? ''} onClose={() => setLookup(null)} />}
    </div>
    </BookContext.Provider>
  )
}

// Beginnt ein Element (seine erste Zeile) gerade auf dem Bildschirm?
const rangeOf = el => { const r = el.ownerDocument.createRange(); r.selectNode(el); return r }
// Steht zwischen dem Anfang von a und dem Anfang (bzw. Ende) der Seite kein Text?
function blankBetween(a, page, toEnd) {
  const r = page.cloneRange()
  r.setStart(a.startContainer, a.startOffset)
  if (toEnd) r.setEnd(page.endContainer, page.endOffset); else r.setEnd(page.startContainer, page.startOffset)
  return !r.toString().trim()
}
// Zeigt die Seite den Anfang ihrer Datei?
function atSectionStart(page) {
  try { const r = page.cloneRange(); r.selectNodeContents(page.startContainer.ownerDocument.body); return blankBetween(r, page) } catch { return false }
}
function startsOnScreen(el) {
  try {
    const frame = el.ownerDocument.defaultView.frameElement
    const f = frame.getBoundingClientRect()
    const r = [...el.getClientRects()].find(x => x.width > 0) ?? el.getBoundingClientRect()
    const v = document.querySelector('.reader-view')?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight, left: 0, right: innerWidth }
    const x = f.left + r.left, y = f.top + r.top
    return x >= v.left - 1 && x < v.right && y >= v.top - 1 && y < v.bottom
  } catch { return false }
}

// Ist ein Element im Buch gerade ganz auf dem Bildschirm zu sehen?
function onScreen(el) {
  try {
    const frame = el.ownerDocument.defaultView.frameElement
    const f = frame.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    const top = f.top + r.top, bottom = f.top + r.bottom, left = f.left + r.left
    const view = frame.closest?.('.reader-view') ?? document.querySelector('.reader-view')
    const v = view?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight, left: 0, right: innerWidth }
    return top >= v.top && bottom <= v.bottom && left >= v.left && left < v.right
  } catch { return false }
}

// ---- Lesezeichen-Linie zeichnen ----
// Absatz (Block), in dem die Markierung liegt – für die Breite der Linie
// Das Zeichen im Text, das einem Punkt am nächsten liegt – daran hängt eine Zeichnung
function charNear(doc, x, y) {
  try {
    const p = doc.caretPositionFromPoint?.(x, y)
    const c = p ? { node: p.offsetNode, offset: p.offset } : (r => r && { node: r.startContainer, offset: r.startOffset })(doc.caretRangeFromPoint?.(x, y))
    return c?.node.nodeType === 3 ? charAt(c.node, c.offset) : null
  } catch { return null }
}
function charAt(node, offset) {
  let i = Math.min(offset, node.data.length - 1)
  while (i > 0 && /\s/.test(node.data[i])) i--
  const r = node.ownerDocument.createRange()
  r.setStart(node, Math.max(0, i)); r.setEnd(node, Math.max(0, i) + 1)
  return r.getClientRects().length && r.getBoundingClientRect().width ? r : null
}
function firstChar(range) {
  if (!range) return null
  const w = range.startContainer.ownerDocument.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT)
  for (let n = w.currentNode.nodeType === 3 ? w.currentNode : w.nextNode(); n; n = w.nextNode())
    if (n.data.trim() && range.intersectsNode(n)) { const c = charAt(n, n === range.startContainer ? range.startOffset : 0); if (c) return c }
  return null
}
function blockOf(range) {
  try { return range.startContainer.parentElement?.closest('p, li, blockquote, div, h1, h2, h3, h4, h5, h6, td') ?? null } catch { return null }
}
// Feine Linie über der Zeile, quer über die Textspalte, mit kleinem Bändchen am Rand.
// Wird bei jeder Änderung des Layouts neu gezeichnet (rects sind dann aktuell).
function drawBookmarkLine(rects, { block, color, label }) {
  const ns = 'http://www.w3.org/2000/svg'
  const g = document.createElementNS(ns, 'g')
  const r = [...rects].find(x => x.width > 0) ?? rects[0]
  if (!r) return g
  // Den Teil des Absatzes finden, der in derselben Spalte liegt wie die Zeile
  let left = r.left, right = r.right
  if (block) {
    const frag = [...block.getClientRects()].find(f => r.left >= f.left - 1 && r.left <= f.right + 1)
    if (frag) { left = frag.left; right = frag.right }
  }
  const y = Math.max(2, r.top - 3)   // ganz oben auf der Seite sonst abgeschnitten
  const line = document.createElementNS(ns, 'line')
  line.setAttribute('x1', left); line.setAttribute('x2', right)
  line.setAttribute('y1', y); line.setAttribute('y2', y)
  line.setAttribute('stroke-width', '2'); line.setAttribute('stroke-linecap', 'round')
  line.style.stroke = color ?? 'var(--bookmark-line, #d9534f)'
  line.style.opacity = '.85'
  const ribbon = document.createElementNS(ns, 'path')
  const x = left - 12
  ribbon.setAttribute('d', `M${x} ${Math.max(0, y - 9)} h8 v16 l-4 -3.5 l-4 3.5 z`)
  ribbon.style.fill = color ?? 'var(--bookmark-line, #d9534f)'
  g.append(line, ribbon)
  if (label) {
    const t = document.createElementNS(ns, 'text')
    t.setAttribute('x', right - 2); t.setAttribute('y', y - 4)
    t.setAttribute('text-anchor', 'end'); t.setAttribute('font-size', '11')
    t.textContent = label
    g.append(t)
  }
  return g
}

// Etwas Text vor und nach der Markierung (für die Übersicht)
function contextOf(range) {
  try {
    const block = range.startContainer.parentElement?.closest('p, li, blockquote, div, h1, h2, h3, h4, td') ?? range.startContainer.parentElement
    const before = range.cloneRange(); before.selectNodeContents(block); before.setEnd(range.startContainer, range.startOffset)
    const after = range.cloneRange(); after.selectNodeContents(block); after.setStart(range.endContainer, range.endOffset)
    const clean = t => t.replace(/\s+/g, ' ')
    return { pre: clean(before.toString()).slice(-60).trimStart(), post: clean(after.toString()).slice(0, 60).trimEnd() }
  } catch { return null }
}

// Im Scroll-Modus: Steht man am Anfang und/oder Ende des aktuellen Kapitels?
// (Ein Kapitel, das ganz auf den Bildschirm passt, ist beides.)
function edgeOf(renderer) {
  if (!renderer?.scrolled) return {}
  return { start: renderer.atScrollStart, end: renderer.viewSize - renderer.end <= 4 }
}

// Voriges (dir -1) bzw. nächstes (dir 1) Kapitel; null = gibt es nicht
function adjacentSection(view, dir) {
  const sections = view.book?.sections ?? []
  const current = view.renderer?.getContents?.()[0]?.index ?? view.lastLocation?.section?.current
  if (current == null) return null
  for (let i = current + dir; i >= 0 && i < sections.length; i += dir)
    if (sections[i]?.linear !== 'no') return i
  return null
}

// → 'start', 'end', 'both' oder null (nur wo es wirklich weitergeht)
function scrollEdge(view) {
  const at = edgeOf(view.renderer)
  const start = at.start && adjacentSection(view, -1) != null
  const end = at.end && adjacentSection(view, 1) != null
  return start && end ? 'both' : start ? 'start' : end ? 'end' : null
}

const RECAP_AFTER = 3 * 86_400_000   // ab 3 Tagen Pause „Was bisher geschah“ anbieten

function applySettings(view, s, page) {
  const r = view.renderer
  if (!r) return
  const m = MARGINS[s.margin] ?? MARGINS.medium
  r.setAttribute('flow', s.flow)
  r.setAttribute('gap', m.gap)
  r.setAttribute('margin', m.margin)
  r.setAttribute('max-inline-size', '720px')
  r.setAttribute('max-column-count', '2')
  r.setStyles?.(bookCss(s, page))
  // Pastellfarben mit 50 % Deckkraft: auf hellem Papier "multiplizieren"
  const dark = !!page.dark
  view.style.setProperty('--overlayer-highlight-opacity', '.5')
  view.style.setProperty('--overlayer-highlight-blend-mode', dark ? 'normal' : 'multiply')
}

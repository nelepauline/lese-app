// EPUB-Reader: zeigt das Buch mit foliate-js an und steuert Blättern,
// Fortschritt, Inhaltsverzeichnis, Lesezeichen, Suche und Einstellungen.
import { useCallback, useEffect, useRef, useState } from 'react'
import { getBook, getFile, updateBook, listBookmarks, addBookmark, deleteBookmark, newId } from '../db/db.js'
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
import { SelectionBar, ReactBar } from './HighlightBar.jsx'
import ReadaloudBar from './ReadaloudBar.jsx'
import ListenView from './ListenView.jsx'
import { createReadaloud, hasReadaloud } from './readaloud.js'
import Progress from '../components/Progress.jsx'
import { robustResolver } from './anchors.js'
import { useAudio } from '../player/AudioProvider.jsx'
import * as mediaSession from '../player/mediaSession.js'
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
  const [cfiLib, setCfiLib] = useState(null)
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
  const [reactFor, setReactFor] = useState(null)     // gerade erstellte Markierung (Reaktions-Leiste)
  const [hlSheet, setHlSheet] = useState(null)       // { h, note } – Markierung bearbeiten
  const [notebookTab, setNotebookTab] = useState('highlights')
  const annotationTapped = useRef(false)
  // Zurück nach einem Sprung (Link, Inhaltsverzeichnis, Suche …)
  const [canJumpBack, setCanJumpBack] = useState(false)
  const jumping = useRef(false)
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
      setCfiLib(CFI)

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
        else draw(Overlayer.highlight, { color: annotation.color })
      })
      // Kapitel geladen → seine Markierungen und die Lesezeichen-Linie einzeichnen
      view.addEventListener('create-overlay', e => {
        for (const h of highlightsRef.current)
          if (view.resolveNavigation(h.cfi)?.index === e.detail.index) view.addAnnotation(annotationFor(h))
        for (const bm of bookmarksRef.current)
          if ((bm.kind === 'line' || bm.kind === 'spicy') && view.resolveNavigation(bm.cfi)?.index === e.detail.index)
            view.addAnnotation({ value: bm.cfi, kind: bm.kind, level: bm.level })
      })
      view.addEventListener('show-annotation', e => {
        const line = bookmarksRef.current.find(b => (b.kind === 'line' || b.kind === 'spicy') && b.cfi === e.detail.value)
        if (line) {
          annotationTapped.current = true
          if (confirm(line.kind === 'spicy' ? 'Spicy-Stelle entfernen?' : 'Lesezeichen-Linie entfernen?')) removeBookmark(line)
          return
        }
        const h = highlightsRef.current.find(x => x.cfi === e.detail.value)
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

  // Statusleiste in Seitenfarbe
  useEffect(() => {
    document.documentElement.style.setProperty('--status-bg', page.bg)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', page.bg)
    return () => {
      document.documentElement.style.removeProperty('--status-bg')
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())
    }
  }, [page.bg])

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
        setReactFor(null)
        setSelection({ index, range: sel.getRangeAt(0).cloneRange(), doc, text })
      }, delay)
    }
    doc.addEventListener('selectionchange', () => {
      setSelection(s => s?.doc === doc ? null : s)   // während des Ziehens ausblenden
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
    if (!hasAdjacentSection(view, dir)) return
    turning.current = true
    wheelSum.current = 0
    try { await (dir > 0 ? view.renderer.next() : view.renderer.prev()) }
    catch (err) { console.warn(err) }
    finally { setTimeout(() => { turning.current = false }, 500) }
  }, [])

  const onWheel = useCallback(e => {
    const view = viewRef.current
    if (settingsRef.current.flow !== 'scrolled' || !view) return
    const at = edgeOf(view.renderer)
    const dir = e.deltaY > 0 ? 1 : e.deltaY < 0 ? -1 : 0
    if (!dir || (dir > 0 && at !== 'end') || (dir < 0 && at !== 'start')) { wheelSum.current = 0; return }
    // erst nach einem deutlichen "Weiterdrücken" umschalten
    wheelSum.current += Math.abs(e.deltaY)
    clearTimeout(wheelTimer.current)
    wheelTimer.current = setTimeout(() => { wheelSum.current = 0 }, 400)
    if (wheelSum.current > 220) turnSection(dir)
  }, [turnSection])

  const onTouchStart = useCallback(e => {
    const view = viewRef.current
    if (settingsRef.current.flow !== 'scrolled' || !view) return
    touch.current = { y: e.touches[0]?.screenY ?? 0, at: edgeOf(view.renderer) }
  }, [])

  const onTouchEnd = useCallback(e => {
    const view = viewRef.current, t = touch.current
    touch.current = null
    if (!t || !view || settingsRef.current.flow !== 'scrolled') return
    const dy = t.y - (e.changedTouches[0]?.screenY ?? t.y) // > 0: nach oben gewischt (weiterlesen)
    const at = edgeOf(view.renderer)
    if (dy > 70 && t.at === 'end' && at === 'end') turnSection(1)
    else if (dy < -70 && t.at === 'start' && at === 'start') turnSection(-1)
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
  const current = cfiLib && loc && bookmarks.find(b => b.kind !== 'line' &&
    cfiLib.compare(b.cfi, loc.startCfi) >= 0 && cfiLib.compare(b.cfi, loc.endCfi) <= 0)

  async function toggleBookmark() {
    if (!loc) return
    if (current) { await deleteBookmark(current.id); noteBookmarkDeleted(current.id) }
    else await addBookmark({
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
  useEffect(() => { if (ready) reloadHighlights() }, [sync.dataVersion]) // eslint-disable-line react-hooks/exhaustive-deps

  async function highlightSelection(cat) {
    const view = viewRef.current, s = selection
    if (!view || !s) return null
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
    const list = [...highlightsRef.current.filter(x => x.id !== h.id), h].sort((a, b) => (a.fraction ?? 0) - (b.fraction ?? 0))
    highlightsRef.current = list
    setHighlights(list)
    view.addAnnotation(annotationFor(h))
    return h
  }
  async function pickCategory(cat) {
    const h = await highlightSelection(cat)
    if (h) setReactFor(h)
  }
  async function noteFromSelection() {
    const cat = categoriesRef.current.find(c => c.id === 'other') ?? categoriesRef.current.at(-1)
    const h = await highlightSelection(cat)
    if (h) setHlSheet({ h, note: true })
  }
  function replaceHighlight(h) {
    const list = highlightsRef.current.map(x => x.id === h.id ? h : x)
    highlightsRef.current = list
    setHighlights(list)
    viewRef.current?.addAnnotation(annotationFor(h))
    setReactFor(r => r?.id === h.id ? h : r)
  }
  async function react(key) {
    const h = reactFor
    if (!h) return
    replaceHighlight(await updateHighlight(h, { reaction: h.reaction === key ? '' : key }))
  }
  async function deleteHl(h) {
    if (!confirm('Markierung löschen?')) return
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
    mediaSession.setMetadata({ title: meta?.title ?? '', artist: meta?.author ?? '', album: loc?.chapter ?? '' })
    mediaSession.setHandlers({
      play: () => raRef.current?.play(),
      pause: () => raRef.current?.pause(),
      previoustrack: () => raRef.current?.prev(),
      nexttrack: () => raRef.current?.next(),
      seekbackward: () => raRef.current?.seekBy(-30),
      seekforward: () => raRef.current?.seekBy(30),
    })
  }
  function raClose() {
    raRef.current?.pause()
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
    <div className={`reader ${chrome ? 'chrome-visible' : 'chrome-hidden'}`}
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
        <button className="icon-btn" onClick={() => { setNotebookTab('highlights'); setPanel('notebook') }} aria-label="Notizbuch: Markierungen, Lesezeichen, Bilder" title="Notizbuch">
          <Icon name="notebook" />
        </button>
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

      {selection && !panel && !lookup && (
        <SelectionBar text={selection.text} categories={categories} onPick={pickCategory} onNote={noteFromSelection} onBookmark={() => setLineBookmark()}
          onLookup={() => setLookup({
            text: selection.text,
            lang: selection.doc.documentElement.lang || [].concat(viewRef.current?.book?.metadata?.language ?? [])[0],
            context: selection.range.startContainer.parentElement?.closest('p, li, blockquote, div')?.textContent ?? '',
          })}
          onSpicy={meta?.private ? setSpicyBookmark : undefined}
          onCancel={() => { selection.doc.getSelection()?.removeAllRanges(); setSelection(null) }} />
      )}
      {reactFor && !selection && !panel && !hlSheet && (
        <ReactBar highlight={reactFor} category={categories.find(c => c.id === reactFor.catId)}
          onReact={react} onOpen={() => { setHlSheet({ h: reactFor, note: true }); setReactFor(null) }}
          onClose={() => setReactFor(null)} />
      )}

      {meta && !offer && needsLink(meta) && hc.user && !hcLink && (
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

      {offer && <SyncOffer offer={offer} onJump={() => answerOffer(true)} onStay={() => answerOffer(false)} />}

      {settings.flow === 'scrolled' && edge === 'end' && (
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
        {chrome && ready && (
          <input type="range" className="slider" min="0" max="1" step="0.001"
            style={{ '--p': `${(loc?.fraction ?? 0) * 100}%` }}
            value={loc?.fraction ?? 0} aria-label="Position im Buch"
            onChange={e => viewRef.current?.goToFraction(parseFloat(e.target.value))} />
        )}
        <div className="reader-status">
          <span className="reader-chapter">{loc?.chapter}</span>
          <span>
            {chrome && loc?.charsLeftSection > 800 && <>Kapitel {duration(loc.charsLeftSection / charsPerMinute(id) * 60)} · </>}
            {chrome && loc?.charsLeftBook > 800 && <>Buch {duration(loc.charsLeftBook / charsPerMinute(id) * 60)} · </>}
            {loc ? percent(loc.fraction) : ''}
          </span>
        </div>
      </footer>

      {raMode === 'listen' && (
        <ListenView loading={raLoading} book={meta} ra={raRef.current} playing={raPlaying} rate={settings.readaloudRate ?? 1} sleep={raSleep}
          chapter={loc?.chapter} sentence={raSentence} fraction={loc?.fraction}
          onToggle={raToggle} onRate={raRate} onSleep={raSetSleep}
          onChapters={() => setPanel('toc')} onPrevChapter={raPrevChapter} onNextChapter={raNextChapter}
          onText={() => setRaMode('follow')} onBack={() => navigate('/')} />
      )}
      {panel === 'toc' && <TocPanel toc={toc} currentHref={loc?.tocHref} onSelect={raMode === 'listen' ? raPlayHref : goTo} onClose={closePanel} />}
      {panel === 'search' && <SearchPanel view={viewRef.current} state={searchState.current} onSelect={goTo} onClose={closePanel} />}
      {panel === 'notebook' && (
        <NotebookPanel bookId={id} tab={notebookTab} highlights={highlights} categories={categories} bookmarks={bookmarks}
          onSelect={goTo} onDeleteBookmark={removeBookmark} onClose={closePanel}
          onOpenHighlight={h => { setPanel(null); setHlSheet({ h }) }} onSearch={searchFor} />
      )}
      {hlSheet && (
        <HighlightSheet key={hlSheet.h.id} highlight={hlSheet.h} categories={categories} autoFocusNote={hlSheet.note}
          onChange={replaceHighlight} onDelete={deleteHl} onSearch={searchFor} onClose={() => setHlSheet(null)} />
      )}
      {panel === 'settings' && <SettingsPanel onClose={closePanel} />}
      {lookup && <LookupSheet text={lookup.text} lang={lookup.lang} context={lookup.context} bookId={id} bookTitle={meta?.title ?? ''} onClose={() => setLookup(null)} />}
    </div>
  )
}

// Beginnt ein Element (seine erste Zeile) gerade auf dem Bildschirm?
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
  const y = r.top - 3
  const line = document.createElementNS(ns, 'line')
  line.setAttribute('x1', left); line.setAttribute('x2', right)
  line.setAttribute('y1', y); line.setAttribute('y2', y)
  line.setAttribute('stroke-width', '2'); line.setAttribute('stroke-linecap', 'round')
  line.style.stroke = color ?? 'var(--bookmark-line, #d9534f)'
  line.style.opacity = '.85'
  const ribbon = document.createElementNS(ns, 'path')
  const x = left - 12
  ribbon.setAttribute('d', `M${x} ${y - 9} h8 v16 l-4 -3.5 l-4 3.5 z`)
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

// Im Scroll-Modus: Steht man am Anfang oder Ende des aktuellen Kapitels?
// (Ein Kapitel, das ganz auf den Bildschirm passt, zählt als beides → 'end')
function edgeOf(renderer) {
  if (!renderer?.scrolled) return null
  const { start, end, viewSize } = renderer
  if (viewSize - end <= 4) return 'end'
  if (start <= 1) return 'start'
  return null
}

// Gibt es vor (dir -1) bzw. nach (dir 1) dem aktuellen Kapitel noch eins?
function hasAdjacentSection(view, dir) {
  const sections = view.book?.sections ?? []
  const current = view.lastLocation?.section?.current
  if (current == null) return false
  for (let i = current + dir; i >= 0 && i < sections.length; i += dir)
    if (sections[i]?.linear !== 'no') return true
  return false
}

function scrollEdge(view) {
  const at = edgeOf(view.renderer)
  // nach dem letzten Kapitel gibt es nichts mehr
  if (at === 'end' && !hasAdjacentSection(view, 1)) return null
  return at
}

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
  // Pastellfarben: auf hellem Papier "multiplizieren", im Dunkeln etwas zurücknehmen
  const dark = !!page.dark
  view.style.setProperty('--overlayer-highlight-opacity', dark ? '.38' : '.6')
  view.style.setProperty('--overlayer-highlight-blend-mode', dark ? 'normal' : 'multiply')
}

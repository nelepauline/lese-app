// Zentrale Audio-Steuerung. Liegt über der ganzen App, damit ein Hörbuch
// weiterläuft, während man in der Bibliothek stöbert.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { getBook, getFile, getCover, updateBook } from '../db/db.js'
import { saveProgress, getProgress } from '../services/progress.js'
import { getSettings, updateSettings } from '../settings/settings.js'
import * as session from './mediaSession.js'
import { startTracking } from '../services/stats.js'
import { pushNow } from '../services/hardcover/hardcover.js'

const AudioCtx = createContext(null)      // Buch, Steuerfunktionen (ändert sich selten)
const TimeCtx = createContext(null)       // Position (ändert sich ständig)

export const useAudio = () => useContext(AudioCtx)
export const useAudioTime = () => useContext(TimeCtx)

export const SKIP_SECONDS = 30

// ---- Pause im Hintergrund „wach halten“ ----
// iPhone/iPad legen eine Web-App kurz nach dem Pausieren schlafen. Dann kommt
// „Weiter“ von AirPods oder Sperrbildschirm erst an, wenn man die App wieder
// öffnet. Darum: Wird bei ausgeschaltetem Bildschirm pausiert, läuft statt des
// Hörbuchs eine Weile lautlose Stille weiter – so bleibt die App wach und
// „Weiter“ funktioniert sofort. Nach HOLD_MS wird wirklich angehalten.
const HOLD_MS = 15 * 60_000
let silenceUrl = null
function silence() {
  if (silenceUrl) return silenceUrl
  // 1 Sekunde Stille als WAV (8 kHz, 16 Bit, mono)
  const rate = 8000, n = rate, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf)
  const str = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  str(36, 'data'); v.setUint32(40, n * 2, true)
  silenceUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }))
  return silenceUrl
}

export function chapterIndexAt(chapters, t) {
  let idx = 0
  for (let i = 0; i < chapters.length; i++) if (chapters[i].start <= t + 0.25) idx = i
  return idx
}

export function AudioProvider({ children }) {
  const audioRef = useRef(null)
  const [book, setBook] = useState(null)
  const [coverUrl, setCoverUrl] = useState(null)
  const [playing, setPlaying] = useState(false)
  const [rate, setRateState] = useState(getSettings().playbackRate)
  const [time, setTime] = useState({ position: 0, duration: 0 })
  const [sleep, setSleepState] = useState(null) // { kind: 'minutes', endsAt } | { kind: 'chapter' }
  const [, forceTick] = useState(0)

  const bookRef = useRef(null)
  const sleepRef = useRef(null)
  const lastSave = useRef(0)
  const lastChapter = useRef(-1)
  const loadingRef = useRef(null)
  const holdRef = useRef(null)      // { position, duration, bookUrl, timer } – Pause wird wach gehalten
  const swappingRef = useRef(false) // gerade zwischen Hörbuch und Stille umgeschaltet
  const busy = () => !!holdRef.current || swappingRef.current

  const chapters = useMemo(() => book?.chapters ?? [], [book])

  // Hörzeit zählen, solange ein Hörbuch geladen ist und läuft
  useEffect(() => {
    if (!book) return
    const t = startTracking('listen', book, () => audioRef.current && !audioRef.current.paused && !holdRef.current)
    return () => t.stop()
  }, [book?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Endzeit (Sekunden) des Kapitels, das gerade läuft
  const currentChapterEnd = useCallback(() => {
    const a = audioRef.current, chs = bookRef.current?.chapters ?? []
    const t = a?.currentTime ?? 0
    const next = chs.find(c => c.start > t + 0.5)
    return next ? next.start : (a?.duration ?? Infinity)
  }, [])

  // ---- Speichern ----
  const lastShown = useRef(-1)   // zuletzt angezeigte Position
  const persist = useCallback(() => {
    const a = audioRef.current, b = bookRef.current
    if (busy()) return   // Position wurde beim Pausieren schon gespeichert
    if (!a || !b || !isFinite(a.duration) || !a.duration) return
    const idx = chapterIndexAt(b.chapters ?? [], a.currentTime)
    lastSave.current = Date.now()
    return saveProgress(b.id, {
      position: a.currentTime,
      fraction: a.currentTime / a.duration,
      chapter: b.chapters?.[idx]?.title ?? '',
    })
  }, [])

  // ---- Hörbuch laden ----
  const load = useCallback(async (id) => {
    if (bookRef.current?.id === id) return
    if (loadingRef.current === id) return
    loadingRef.current = id
    const a = audioRef.current
    if (holdRef.current) await restoreFromHold(false)
    if (bookRef.current) { persist(); a.pause() }

    const [b, file, progress, cover] = await Promise.all([getBook(id), getFile(id), getProgress(id), getCover(id)])
    loadingRef.current = null
    if (!b || !file) throw new Error('Hörbuch nicht gefunden.')

    if (a.src) URL.revokeObjectURL(a.src)
    bookRef.current = b
    lastChapter.current = -1
    setBook(b)
    setSleep(null)
    setCoverUrl(old => { if (old) URL.revokeObjectURL(old); return cover ? URL.createObjectURL(cover) : null })
    updateBook(id, { lastOpenedAt: Date.now() })

    a.src = URL.createObjectURL(file)
    a.load()
    const start = progress?.position ?? 0
    await new Promise(resolve => a.addEventListener('loadedmetadata', resolve, { once: true }))
    // kurz vor das Ende gerutscht? → von vorne
    a.currentTime = start < (a.duration || Infinity) - 5 ? start : 0
    a.playbackRate = a.defaultPlaybackRate = getSettings().playbackRate
    setTime({ position: a.currentTime, duration: a.duration })
    lastSave.current = Date.now() // nicht sofort wieder speichern (Position ist unverändert)

    const artworkUrl = cover ? await session.blobToDataUrl(cover) : null
    session.setMetadata({ title: b.title, artist: b.author, album: '', artworkUrl, artworkType: cover?.type })
    session.setPosition(a)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persist])

  // ---- Steuerung ----
  // Stille beenden und das Hörbuch wieder an die alte Stelle setzen
  async function restoreFromHold(andPlay) {
    const a = audioRef.current, h = holdRef.current
    if (!a || !h) return
    clearTimeout(h.timer)
    swappingRef.current = true
    holdRef.current = null
    try {
      a.loop = false
      a.src = h.bookUrl
      await new Promise(resolve => {
        a.addEventListener('loadedmetadata', resolve, { once: true })
        a.addEventListener('error', resolve, { once: true })
      })
      a.currentTime = h.position
      a.playbackRate = a.defaultPlaybackRate = getSettings().playbackRate
    } finally { swappingRef.current = false }
    setTime({ position: a.currentTime, duration: a.duration })
    session.setPosition(a)
    if (andPlay) await a.play().catch(err => console.warn(err))
    else { setPlaying(false); session.setPlaybackState(false) }
  }

  // Pause von AirPods/Sperrbildschirm bei ausgeschaltetem Bildschirm → wach halten
  function holdPause() {
    const a = audioRef.current, b = bookRef.current
    if (!a || !b || a.paused) return
    const position = a.currentTime, duration = a.duration
    persist()                                 // noch mit der echten Position
    pushNow(b.id)
    holdRef.current = { position, duration, bookUrl: a.src, timer: setTimeout(() => restoreFromHold(false), HOLD_MS) }
    setPlaying(false)
    session.setPlaybackState(false)
    try { navigator.mediaSession?.setPositionState?.({ duration, position, playbackRate: 1 }) } catch { /* egal */ }
    swappingRef.current = true
    a.loop = true
    a.src = silence()
    a.play()
      .then(() => { swappingRef.current = false })
      .catch(() => { swappingRef.current = false; restoreFromHold(false) })
  }

  const play = useCallback(() => {
    if (holdRef.current) return restoreFromHold(true)
    return audioRef.current?.play().catch(err => console.warn(err))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const pause = useCallback(() => {
    if (holdRef.current) return restoreFromHold(false)
    audioRef.current?.pause()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = useCallback(() => (holdRef.current || audioRef.current?.paused ? play() : pause()), [play, pause])
  const seekTo = useCallback(t => {
    const a = audioRef.current
    const h = holdRef.current
    if (h) {   // während der wach gehaltenen Pause nur die gemerkte Stelle verschieben
      h.position = Math.max(0, Math.min(h.duration - 0.5, t))
      setTime({ position: h.position, duration: h.duration })
      try { navigator.mediaSession?.setPositionState?.({ duration: h.duration, position: h.position, playbackRate: 1 }) } catch { /* egal */ }
      const b = bookRef.current
      if (b) saveProgress(b.id, { position: h.position, fraction: h.position / h.duration, chapter: b.chapters?.[chapterIndexAt(b.chapters ?? [], h.position)]?.title ?? '' })
      return
    }
    if (!a || !isFinite(a.duration)) return
    a.currentTime = Math.max(0, Math.min(a.duration - 0.5, t))
    setTime({ position: a.currentTime, duration: a.duration })
  }, [])
  const seekBy = useCallback(d => seekTo((holdRef.current?.position ?? audioRef.current?.currentTime ?? 0) + d), [seekTo])
  const setRate = useCallback(r => {
    const a = audioRef.current
    if (a) a.playbackRate = a.defaultPlaybackRate = r
    setRateState(r)
    updateSettings({ playbackRate: r })
  }, [])
  const goToChapter = useCallback(i => {
    const ch = bookRef.current?.chapters?.[i]
    if (ch) seekTo(ch.start)
  }, [seekTo])

  const setSleep = useCallback(opt => {
    // opt: null | { minutes: 15 } | { chapter: true }
    const value = !opt ? null
      : opt.chapter ? { kind: 'chapter', end: currentChapterEnd() }
      : { kind: 'minutes', endsAt: Date.now() + opt.minutes * 60_000 }
    sleepRef.current = value
    setSleepState(value)
  }, [])

  const close = useCallback(() => {
    const a = audioRef.current
    if (holdRef.current) {   // Stille beenden, Hörbuch-Adresse wieder einsetzen
      clearTimeout(holdRef.current.timer)
      a.loop = false
      a.src = holdRef.current.bookUrl
      holdRef.current = null
    }
    persist()
    a.pause()
    if (a.src) URL.revokeObjectURL(a.src)
    a.removeAttribute('src')
    a.load()
    bookRef.current = null
    setBook(null)
    setSleep(null)
    session.clearSession()
  }, [persist, setSleep])

  // ---- Ereignisse des <audio>-Elements ----
  useEffect(() => {
    const a = audioRef.current

    const onTime = () => {
      const b = bookRef.current
      if (!b || busy()) return
      // Anzeige nur bei sichtbarer App und höchstens 2× pro Sekunde neu zeichnen (Akku)
      const hidden = document.visibilityState === 'hidden'
      if (!hidden && Math.abs(a.currentTime - lastShown.current) >= 0.5) { lastShown.current = a.currentTime; setTime({ position: a.currentTime, duration: a.duration }) }
      if (Date.now() - lastSave.current > (hidden ? 30_000 : 15_000)) persist()

      // Kapitel für den Sperrbildschirm aktualisieren
      const idx = chapterIndexAt(b.chapters ?? [], a.currentTime)
      if (idx !== lastChapter.current && b.chapters?.length) {
        lastChapter.current = idx
        if (navigator.mediaSession?.metadata) navigator.mediaSession.metadata.album = b.chapters[idx].title
      }

      // Sleep-Timer prüfen
      const s = sleepRef.current
      if (s?.kind === 'minutes' && Date.now() >= s.endsAt) {
        a.pause(); setSleep(null)
      } else if (s?.kind === 'chapter' && a.currentTime >= s.end - 0.3) {
        a.pause(); setSleep(null)
      }
    }
    const onPlay = () => { if (busy()) return; setPlaying(true); session.setPlaybackState(true); session.setPosition(a) }
    // Pause → Position speichern und sofort an Hardcover (ohne Minuten-Regel)
    const onPause = () => {
      if (swappingRef.current) return
      // Stille wurde von außen beendet (z. B. andere App spielt Musik) → Hörbuch zurücksetzen
      if (holdRef.current) { restoreFromHold(false); return }
      setPlaying(false); session.setPlaybackState(false)
      const id = bookRef.current?.id
      Promise.resolve(persist()).then(() => id && pushNow(id))
    }
    const onEnded = () => { if (busy()) return; onPause(); setSleep(null) }
    const onPos = () => { if (!busy()) session.setPosition(a) }
    const onSeeked = () => {
      if (busy()) return
      onPos()
      // Sleep-Timer "Kapitelende": nach einem Sprung gilt das neue Kapitel
      if (sleepRef.current?.kind === 'chapter') {
        sleepRef.current = { kind: 'chapter', end: currentChapterEnd() }
        setSleepState(sleepRef.current)
      }
    }
    const onHide = () => {
      if (document.visibilityState === 'hidden') persist()
      else if (holdRef.current) restoreFromHold(false)   // App wieder offen → normale Pause
      else { lastShown.current = a.currentTime; setTime({ position: a.currentTime, duration: a.duration }) }   // zurück in der App: Anzeige aktualisieren
    }

    a.addEventListener('timeupdate', onTime)
    a.addEventListener('play', onPlay)
    a.addEventListener('pause', onPause)
    a.addEventListener('ended', onEnded)
    a.addEventListener('seeked', onSeeked)
    a.addEventListener('ratechange', onPos)
    document.addEventListener('visibilitychange', onHide)
    addEventListener('pagehide', persist)

    session.setHandlers({
      play: () => play(),
      // AirPods schicken bei laufender Stille „Pause“ → das heißt hier: weiterspielen
      pause: () => {
        if (holdRef.current) return play()
        if (document.visibilityState === 'hidden') return holdPause()
        pause()
      },
      stop: () => pause(),
      seekbackward: d => seekBy(-(d?.seekOffset || SKIP_SECONDS)),
      seekforward: d => seekBy(d?.seekOffset || SKIP_SECONDS),
      seekto: d => { if (d?.seekTime != null) seekTo(d.seekTime) },
    })

    return () => {
      a.removeEventListener('timeupdate', onTime)
      a.removeEventListener('play', onPlay)
      a.removeEventListener('pause', onPause)
      a.removeEventListener('ended', onEnded)
      a.removeEventListener('seeked', onSeeked)
      a.removeEventListener('ratechange', onPos)
      document.removeEventListener('visibilitychange', onHide)
      removeEventListener('pagehide', persist)
    }
  }, [persist, play, pause, seekBy, seekTo, setSleep, currentChapterEnd])

  // Countdown des Sleep-Timers jede Sekunde neu anzeigen
  useEffect(() => {
    if (sleep?.kind !== 'minutes') return
    const t = setInterval(() => {
      forceTick(n => n + 1)
      if (Date.now() >= sleep.endsAt) { audioRef.current?.pause(); setSleep(null) }
    }, 1000)
    return () => clearInterval(t)
  }, [sleep, setSleep])

  const controls = useMemo(() => ({
    book, chapters, coverUrl, playing, rate, sleep,
    load, play, pause, toggle, seekTo, seekBy, setRate, goToChapter, setSleep, close,
  }), [book, chapters, coverUrl, playing, rate, sleep, load, play, pause, toggle, seekTo, seekBy, setRate, goToChapter, setSleep, close])

  return (
    <AudioCtx.Provider value={controls}>
      <TimeCtx.Provider value={time}>
        {children}
        <audio ref={audioRef} preload="metadata" playsInline />
      </TimeCtx.Provider>
    </AudioCtx.Provider>
  )
}

// Vorlesen mit Satz-Markierung: spielt EPUB 3 mit „Media Overlays“ ab
// (z. B. Readaloud-Dateien von Storyteller). Im Buch steckt zu jedem Kapitel
// eine SMIL-Datei: „Satz X steht in Datei Y von Sekunde a bis b“.
//
// Eigener Player statt dem aus foliate-js: Es gibt nur EIN <audio>-Element,
// dessen Quelle gewechselt wird. iPhone/iPad erlauben das Abspielen nur für
// Elemente, die einmal per Tippen gestartet wurden – so läuft es auch beim
// nächsten Kapitel und im Sperrbildschirm weiter.

import { HOLD_MS, silence } from '../player/mediaSession.js'

const SMIL_NS = 'http://www.w3.org/ns/SMIL'
// winzige stille WAV-Datei: wird beim ersten Tippen abgespielt, um den Ton freizuschalten
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA='

// "0:01:02.5", "62.5s", "1500ms", "2min" → Sekunden
export function parseClock(str) {
  if (!str) return 0
  const parts = str.split(':').map(x => parseFloat(x))
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  const [x, unit] = str.split(/(?=[^\d.])/)
  const n = parseFloat(x)
  return n * (unit === 'h' ? 3600 : unit === 'min' ? 60 : unit === 'ms' ? 0.001 : 1)
}

const resolveHref = (href, base) => {
  if (!href) return null
  try {
    const url = new URL(href, 'http://x/' + base)
    return decodeURI(url.pathname.slice(1)) + url.hash
  } catch { return href }
}

export const hasReadaloud = book => !!book?.sections?.some(s => s.mediaOverlay)

export function createReadaloud(book, { onHighlight, onUnhighlight, onState, onSection, onError, onLoading, onPosition } = {}) {
  const audio = new Audio()
  audio.preload = 'auto'
  let unlocked = false
  const cache = new Map()        // Kapitel-Index → Liste der Sätze
  let section = -1, items = [], i = -1
  let currentSrc = null, currentUrl = null
  let rate = 1
  let wantPlaying = false
  let switching = null           // Promise, solange eine neue Datei geladen wird
  let destroyed = false
  let hold = null                // { time, url, timer }: Pause bei gesperrtem Bildschirm, lautlose Stille hält die App wach
  let releasing = null
  const now = () => hold ? hold.time : audio.currentTime
  const hidden = () => document.visibilityState === 'hidden'

  async function loadSection(index) {
    if (cache.has(index)) return cache.get(index)
    const s = book.sections[index]
    let list = []
    if (s?.mediaOverlay) {
      const href = s.mediaOverlay.href
      const text = await book.loadText(href)
      const doc = new DOMParser().parseFromString(text, 'application/xml')
      for (const par of doc.getElementsByTagNameNS(SMIL_NS, 'par')) {
        const t = par.getElementsByTagNameNS(SMIL_NS, 'text')[0]
        const a = par.getElementsByTagNameNS(SMIL_NS, 'audio')[0]
        if (!t || !a) continue
        list.push({
          text: resolveHref(t.getAttribute('src'), href),
          src: resolveHref(a.getAttribute('src'), href),
          begin: parseClock(a.getAttribute('clipBegin')),
          end: a.hasAttribute('clipEnd') ? parseClock(a.getAttribute('clipEnd')) : Infinity,
        })
      }
    }
    cache.set(index, list)
    return list
  }

  const nextSectionWithAudio = from => {
    for (let k = from; k < book.sections.length; k++) if (book.sections[k]?.mediaOverlay) return k
    return -1
  }
  const prevSectionWithAudio = from => {
    for (let k = from; k >= 0; k--) if (book.sections[k]?.mediaOverlay) return k
    return -1
  }

  const current = () => items[i] ?? null

  // Audiodatei aus dem Buch laden und als Quelle setzen
  async function useSrc(src) {
    if (src === currentSrc) return
    const job = (async () => {
      const type = book.resources?.getItemByHref?.(src)?.mediaType || 'audio/mp4'
      const blob = await book.loadBlob(src, type)
      if (!blob) throw new Error(`Ton fehlt im Buch: ${src}`)
      if (destroyed) return
      const old = currentUrl
      currentUrl = URL.createObjectURL(blob)
      currentSrc = src
      audio.src = currentUrl
      audio.playbackRate = rate
      await new Promise((res, rej) => {
        const ok = () => { cleanup(); res() }
        const bad = () => { cleanup(); rej(new Error(`Ton lässt sich nicht abspielen: ${src}`)) }
        const cleanup = () => { audio.removeEventListener('loadedmetadata', ok); audio.removeEventListener('error', bad) }
        audio.addEventListener('loadedmetadata', ok)
        audio.addEventListener('error', bad)
      })
      if (old) URL.revokeObjectURL(old)
    })()
    switching = job
    onLoading?.(true)
    try { await job } finally { if (switching === job) { switching = null; onLoading?.(false) } }
  }

  // Pause am Sperrbildschirm (Auto, AirPods): iPhone und iPad legen die App sonst
  // schlafen, und „Weiter“ kommt erst an, wenn man sie öffnet
  function startHold() {
    if (hold || !currentUrl || destroyed) return
    const h = hold = { time: audio.currentTime, url: currentUrl, timer: setTimeout(() => release(), HOLD_MS) }
    wantPlaying = false
    onState?.(false)
    audio.loop = true
    audio.src = silence()
    audio.play().catch(() => { if (hold === h) release() })
  }
  // Stille beenden und den Ton des Buchs wieder an die alte Stelle setzen
  function release() {
    if (!hold) return releasing ?? Promise.resolve()
    const h = hold
    clearTimeout(h.timer)
    const job = (async () => {
      audio.loop = false
      audio.src = h.url
      await new Promise(res => {
        audio.addEventListener('loadedmetadata', res, { once: true })
        audio.addEventListener('error', res, { once: true })
      })
      if (destroyed) return
      audio.currentTime = h.time
      audio.playbackRate = rate
    })()
    releasing = switching = job
    hold = null
    return job.finally(() => { if (switching === job) switching = null; if (releasing === job) releasing = null })
  }
  // Springen, während die Pause wach gehalten wird: danach weiter wach halten
  const awake = fn => async (...args) => {
    const held = !!hold
    if (held || releasing) await release()
    await fn(...args)
    if (held && !wantPlaying && hidden()) startHold()
  }
  const onVisible = () => { if (!hidden() && hold) release() }   // App wieder offen → normale Pause
  document.addEventListener('visibilitychange', onVisible)

  function highlight() {
    const it = current()
    if (it) onHighlight?.(it, section)
  }
  function unhighlight() {
    const it = current()
    if (it) onUnhighlight?.(it, section)
  }

  // Satz j im aktuellen Kapitel abspielen (bzw. nur anzeigen, wenn pausiert)
  async function goToItem(j) {
    unhighlight()
    i = j
    const it = current()
    if (!it) return finishSection()
    await useSrc(it.src)
    if (destroyed) return
    audio.currentTime = it.begin
    audio.playbackRate = rate
    highlight()
    if (wantPlaying) await audio.play().catch(err => { wantPlaying = false; onState?.(false); onError?.(err) })
  }

  async function startSection(index, pick = () => 0) {
    const k = nextSectionWithAudio(index)
    if (k < 0) { stopAtEnd(); return }
    const list = await loadSection(k)
    if (!list.length) return startSection(k + 1)
    unhighlight()
    const changed = k !== section
    section = k; items = list; i = -1
    if (changed) onSection?.(k)
    const j = pick(list, k)
    if (j < 0 || j >= list.length) return startSection(k + 1)   // hier kommt nichts mehr
    await goToItem(j)
  }

  function finishSection() {
    unhighlight()
    if (sleepAtChapterEnd) { sleepAtChapterEnd = false; pause(); onState?.(false, 'sleep'); return }
    return startSection(section + 1)
  }

  function stopAtEnd() {
    unhighlight()
    wantPlaying = false
    audio.pause()
    onState?.(false, 'end')
  }

  let sleepAtChapterEnd = false

  // Während des Abspielens: zum nächsten Satz weiterrücken
  audio.addEventListener('timeupdate', () => {
    if (hold || switching || audio.paused || !items.length) return
    const t = audio.currentTime
    let j = i
    while (items[j + 1] && items[j + 1].src === currentSrc && items[j + 1].begin <= t + 0.05) j++
    const it = items[j]
    if (j !== i) {
      unhighlight(); i = j; highlight()
      return
    }
    // Ende des Satzes erreicht und der nächste liegt in einer anderen Datei / Kapitel
    if (it && t >= it.end && (!items[j + 1] || items[j + 1].src !== currentSrc)) {
      if (items[j + 1]) goToItem(j + 1)
      else finishSection()
    }
  })
  audio.addEventListener('ended', () => {
    if (hold || switching || !wantPlaying) return
    if (items[i + 1]) goToItem(i + 1)
    else finishSection()
  })
  audio.addEventListener('play', () => { if (!hold && wantPlaying) onState?.(true) })
  // Zeit im Kapitel für den Sperrbildschirm
  for (const e of ['playing', 'seeked', 'ratechange']) audio.addEventListener(e, () => { if (!hold && !switching && items.length) onPosition?.(chapterTime(), rate) })
  // Von außen pausiert (Anruf, Kopfhörer raus …) → als pausiert anzeigen
  audio.addEventListener('pause', () => {
    if (hold) { if (!switching) release(); return }   // Stille von außen beendet (z. B. andere App spielt Musik)
    if (switching || audio.ended || !wantPlaying) return
    wantPlaying = false
    onState?.(false)
  })

  // Beim ersten Tippen (noch im selben Moment!) aufrufen
  function unlock() {
    if (unlocked) return
    unlocked = true
    try {
      audio.src = SILENT
      audio.play().catch(() => {})
    } catch { /* egal */ }
  }

  async function play(from) {
    unlock()
    wantPlaying = true
    try {
      if (hold || releasing) { await release(); if (!wantPlaying || destroyed) return }
      if (from) await startSection(from.section, from.pick)
      else if (current()) {
        await useSrc(current().src)
        if (audio.currentTime < current().begin - 0.3 || audio.currentTime > current().end) audio.currentTime = current().begin
        highlight()
        await audio.play()
      } else await startSection(0)
    } catch (err) {
      wantPlaying = false
      onState?.(false)
      onError?.(err)
    }
  }

  function pause() {
    wantPlaying = false
    if (hold) release()
    else audio.pause()
    onState?.(false)
  }

  function next() {
    if (!items.length) return
    return items[i + 1] ? goToItem(i + 1) : finishSection()
  }
  async function prev() {
    if (!items.length) return
    // Mitten im Satz → an seinen Anfang, sonst zum Satz davor
    const it = current()
    if (it && audio.currentTime - it.begin > 1.5) return goToItem(i)
    if (i > 0) return goToItem(i - 1)
    const k = prevSectionWithAudio(section - 1)
    if (k >= 0) await startSection(k, list => list.length - 1)
  }

  // Sätze im aktuellen Kapitel, die in der gerade geladenen Tondatei liegen
  const inFile = () => items.map((x, k) => [x, k]).filter(([x]) => x.src === currentSrc)

  // Zeit im Kapitel (für die Hör-Ansicht): { pos, dur } in Sekunden
  function chapterTime() {
    const list = inFile()
    if (!list.length) return { pos: 0, dur: 0 }
    const begin = list[0][0].begin
    const lastEnd = list.at(-1)[0].end
    const end = Number.isFinite(lastEnd) ? lastEnd : (audio.duration || begin)
    return { pos: Math.max(0, Math.min(end - begin, now() - begin)), dur: Math.max(0, end - begin) }
  }

  // An eine Zeit im Kapitel springen (Sekunden ab Kapitelanfang)
  async function seekChapter(pos) {
    const list = inFile()
    if (!list.length) return
    const begin = list[0][0].begin
    const t = begin + Math.max(0, pos)
    const lastEnd = list.at(-1)[0].end
    if (Number.isFinite(lastEnd) && t >= lastEnd) return finishSection()
    // Satz finden, in dem diese Zeit liegt
    let k = list[0][1]
    for (const [x, idx] of list) if (x.begin <= t + 0.01) k = idx
    if (k !== i) { unhighlight(); i = k; highlight() }
    audio.currentTime = t
  }

  // 30 Sekunden vor/zurück
  async function seekBy(d) {
    if (!items.length) return
    const { pos, dur } = chapterTime()
    const target = pos + d
    if (target < 0) {
      // schon am Kapitelanfang → ans Ende des vorigen Kapitels
      if (pos < 2) {
        const k = prevSectionWithAudio(section - 1)
        if (k >= 0) return startSection(k, list => list.length - 1)
      }
      return seekChapter(0)
    }
    if (dur && target >= dur) return finishSection()
    return seekChapter(target)
  }

  // Kapitel abspielen (z. B. aus dem Inhaltsverzeichnis)
  function playSection(index) {
    return play({ section: index })
  }

  function setRate(r) {
    rate = r
    audio.playbackRate = r
  }

  function destroy() {
    destroyed = true
    wantPlaying = false
    clearTimeout(hold?.timer)
    hold = null
    document.removeEventListener('visibilitychange', onVisible)
    unhighlight()
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
    if (currentUrl) URL.revokeObjectURL(currentUrl)
  }

  return {
    audio,
    play, pause, next: awake(next), prev: awake(prev), setRate,
    // Knöpfe am Sperrbildschirm, im Auto und an Kopfhörern. Bei laufender Stille
    // schicken manche „Pause“, das heißt dann: weiterspielen
    remotePause: () => hold ? play() : hidden() && wantPlaying ? startHold() : pause(),
    get held() { return !!hold }, destroy, unlock,
    toggle: from => (wantPlaying ? pause() : play(from)),
    get playing() { return wantPlaying },
    get current() { return current() },
    get section() { return section },
    loadSection,
    sleepAtChapterEnd(on) { sleepAtChapterEnd = on },
    chapterTime, seekChapter: awake(seekChapter), seekBy: awake(seekBy), playSection,
  }
}

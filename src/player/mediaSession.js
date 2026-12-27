// Steuerung über Sperrbildschirm, Kontrollzentrum, Kopfhörer und Mac-Medientasten
// (Media Session API).
const ms = typeof navigator !== 'undefined' ? navigator.mediaSession : null

export function setMetadata({ title, artist, album, artworkUrl, artworkType }) {
  if (!ms) return
  ms.metadata = new MediaMetadata({
    title, artist, album,
    artwork: artworkUrl ? [
      { src: artworkUrl, sizes: '512x512', type: artworkType || 'image/jpeg' },
    ] : [],
  })
}

export function setHandlers(handlers) {
  if (!ms) return
  for (const [action, handler] of Object.entries(handlers)) {
    try { ms.setActionHandler(action, handler) } catch { /* Aktion nicht unterstützt */ }
  }
}

export function clearSession() {
  if (!ms) return
  ms.metadata = null
  for (const a of ['play', 'pause', 'seekbackward', 'seekforward', 'seekto', 'stop', 'previoustrack', 'nexttrack'])
    try { ms.setActionHandler(a, null) } catch { /* egal */ }
}

export function setPlaybackState(playing) {
  if (ms) ms.playbackState = playing ? 'playing' : 'paused'
}

export function setPosition(audio) {
  if (!ms?.setPositionState || !isFinite(audio.duration) || !audio.duration) return
  try {
    ms.setPositionState({
      duration: audio.duration,
      playbackRate: audio.playbackRate || 1,
      position: Math.min(audio.currentTime, audio.duration),
    })
  } catch { /* egal */ }
}

// Zeit im Kapitel (Vorlesen)
export function setTime(position, duration, playbackRate = 1) {
  if (!ms?.setPositionState || !(duration > 0)) return
  try { ms.setPositionState({ duration, position: Math.min(position, duration), playbackRate }) } catch { /* egal */ }
}

// Für den Sperrbildschirm ist eine data:-URL zuverlässiger als eine blob:-URL
export function blobToDataUrl(blob) {
  return new Promise(resolve => {
    const r = new FileReader()
    r.onload = () => resolve(r.result)
    r.onerror = () => resolve(null)
    r.readAsDataURL(blob)
  })
}

// ---- Pause im Hintergrund „wach halten“ ----
// iPhone/iPad legen eine Web-App kurz nach dem Pausieren schlafen. Dann kommt
// „Weiter“ von AirPods oder Sperrbildschirm erst an, wenn man die App wieder
// öffnet. Darum: Wird bei ausgeschaltetem Bildschirm pausiert, läuft statt des
// Hörbuchs eine Weile lautlose Stille weiter – so bleibt die App wach und
// „Weiter“ funktioniert sofort. Nach HOLD_MS wird wirklich angehalten.
export const HOLD_MS = 30 * 60_000
let silenceUrl = null
export function silence() {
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

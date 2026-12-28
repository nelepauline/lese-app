// App „wach halten“, damit „Weiter“ am Sperrbildschirm, im Auto und mit AirPods ankommt.
// iPhone/iPad legen eine Web-App wenige Sekunden nach dem letzten Ton schlafen
// (WebKit-Fehler 243258). Dann reagiert Play erst wieder, wenn man die App öffnet.
//
// Darum läuft neben dem Hörbuch IMMER ein zweiter, lautloser Ton mit – schon ab
// dem ersten Play, nicht erst ab der Pause. So entsteht beim Pausieren keine Lücke,
// das Hörbuch bleibt geladen und kann sofort weiterlaufen. Nach HOLD_MS Pause hört
// die Stille auf, um den Akku zu schonen.
export const HOLD_MS = 30 * 60_000

let el = null
const users = new Map()        // 'book' | 'readaloud' → Timer (Pause) oder null (läuft)
let pausedAt = 0
let beat = null

function silence() {
  // 20 Sekunden Stille als WAV (8 kHz, 16 Bit, mono)
  const rate = 8000, n = rate * 20, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf)
  const str = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  str(36, 'data'); v.setUint32(40, n * 2, true)
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }))
}

// Beim Abspielen aufrufen, noch im selben Moment wie das Tippen (sonst sperrt iOS den Ton)
export function stayAwake(who) {
  clearTimeout(users.get(who))
  users.set(who, null)
  if (!el) {
    el = new Audio(silence())
    el.loop = true
    el.addEventListener('pause', () => { if (users.size) note('Stille von außen beendet') })
  }
  if (!el.paused) return
  el.play().then(() => note('Stille läuft'), err => note(`Stille geht nicht: ${err.name}`))
}
// Pause: noch eine Weile wach bleiben
export function rest(who) {
  if (!users.has(who)) return
  clearTimeout(users.get(who))
  pausedAt = Date.now()
  users.set(who, setTimeout(() => letSleep(who), HOLD_MS))
  // Lebenszeichen: zeigt im Protokoll, ob die App in der Pause geschlafen hat
  clearInterval(beat)
  let last = Date.now()
  beat = setInterval(() => {
    const gap = Date.now() - last
    last = Date.now()
    if (gap > 15_000) note(`App hat ${Math.round(gap / 1000)} s geschlafen`)
    if (![...users.values()].some(Boolean)) clearInterval(beat)
  }, 5000)
}
export function letSleep(who) {
  clearTimeout(users.get(who))
  if (!users.delete(who) || users.size) return
  clearInterval(beat)
  el?.pause()
}

// „Pause“ von außen. Weil die Stille läuft, schicken manche Kopfhörer und Autos auch
// zum Weiterhören „Pause“. Ein zweites „Pause“ direkt danach ist dagegen nur doppelt gesendet.
export function remotePause({ playing, play, pause }) {
  if (playing) { note('Taste Pause'); return pause() }
  if (Date.now() - pausedAt < 1500) return note('Taste Pause doppelt, ignoriert')
  note('Taste Pause in der Pause → weiter')
  return play()
}

// Meldet iOS „läuft“, obwohl nichts vorangeht (kommt nach langen Pausen vor)? → neu laden
export function checkMoves(audio, reload) {
  const from = audio.currentTime
  setTimeout(() => {
    if (audio.paused || audio.ended || audio.seeking || audio.currentTime !== from) return
    note('Ton hängt, wird neu geladen')
    reload()
  }, 2000)
}

// ---- Kleines Protokoll für die Fehlersuche (bleibt auf dem Gerät) ----
const LOG_KEY = 'lese-app:audio-log'
export const readLog = () => { try { return JSON.parse(localStorage.getItem(LOG_KEY)) ?? [] } catch { return [] } }
export function note(text) {
  try {
    const at = new Date().toLocaleTimeString('de-DE')
    const where = document.visibilityState === 'hidden' ? 'zu' : 'offen'
    localStorage.setItem(LOG_KEY, JSON.stringify([...readLog(), `${at} (${where}) ${text}`].slice(-60)))
  } catch { /* egal */ }
}

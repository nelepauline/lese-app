// Leise Hintergrund-Geräusche beim Lesen (Regen, Kaminfeuer, Meer, Rauschen).
// Die Geräusche werden direkt im Browser berechnet (keine Dateien, kein Internet)
// und als Endlosschleife über ein <audio>-Element abgespielt – so laufen sie auf
// dem iPhone auch dann, wenn der Stummschalter an ist.
export const AMBIENTS = [
  ['off', 'Aus'], ['rain', 'Regen'], ['fire', 'Kamin'], ['sea', 'Meer'], ['noise', 'Rauschen'],
]
export const AMBIENT_VOLUMES = [['low', 'Leise'], ['mid', 'Mittel'], ['high', 'Laut']]
const GAIN = { low: 0.18, mid: 0.38, high: 0.7 }

const RATE = 22050
const SECONDS = 24          // Länge der Schleife (Meereswellen: 3 × 8 s)
const FADE = 1.5            // Übergang am Schleifenende

// kleiner Zufallsgenerator mit festem Startwert (jedes Mal gleich klingend)
function rng(seed) {
  let s = seed >>> 0
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

function synth(kind) {
  const n = Math.round(RATE * (SECONDS + FADE))
  const out = new Float32Array(n)
  const rand = rng(kind.length * 7919)
  const white = () => rand() * 2 - 1
  // rosa Rauschen (Paul Kellet)
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
  const pink = () => {
    const w = white()
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898
    const p = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926
    return p * 0.11
  }
  // braunes Rauschen (tief, weich)
  let br = 0
  const brown = () => { br = (br + 0.02 * white()) / 1.02; return br * 3.5 }

  if (kind === 'noise') {
    for (let i = 0; i < n; i++) out[i] = brown() * 0.9
  } else if (kind === 'sea') {
    let lp = 0
    for (let i = 0; i < n; i++) {
      const t = i / RATE
      const wave = Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * t) / 8), 1.6)     // alle 8 s eine Welle
      lp += (pink() - lp) * (0.08 + 0.35 * wave)                                    // Brandung heller, wenn die Welle bricht
      out[i] = lp * (0.25 + 1.6 * wave) + brown() * 0.25
    }
  } else if (kind === 'rain') {
    let lp = 0
    for (let i = 0; i < n; i++) { lp += (pink() - lp) * 0.55; out[i] = lp * 0.75 }
    // einzelne Tropfen: kurze, helle Klicks
    const drops = SECONDS * 55
    for (let d = 0; d < drops; d++) {
      const at = Math.floor(rand() * (n - 600)), amp = 0.05 + rand() * 0.18, dec = 0.9 + rand() * 0.06
      let a = amp, prev = 0
      for (let k = 0; k < 500 && a > 0.001; k++) { const w = white(); const hp = w - prev; prev = w; out[at + k] += hp * a; a *= dec }
    }
  } else if (kind === 'fire') {
    let lp = 0
    for (let i = 0; i < n; i++) { lp += (brown() - lp) * 0.2; out[i] = lp * 0.9 + pink() * 0.06 }
    // Knistern und Knacken
    const crackles = SECONDS * 26
    for (let c = 0; c < crackles; c++) {
      const at = Math.floor(rand() * (n - 2000)), big = rand() < 0.12
      let a = big ? 0.5 + rand() * 0.4 : 0.06 + rand() * 0.22
      const dec = big ? 0.985 : 0.93 + rand() * 0.04
      for (let k = 0; k < 2000 && a > 0.001; k++) { out[at + k] += white() * a; a *= dec }
    }
  }

  // nahtlose Schleife: Ende weich in den Anfang überblenden
  const len = RATE * SECONDS, fade = Math.round(RATE * FADE)
  const loop = new Float32Array(len)
  loop.set(out.subarray(0, len))
  for (let i = 0; i < fade; i++) {
    const x = i / fade
    loop[i] = out[i] * Math.sin(x * Math.PI / 2) + out[len + i] * Math.cos(x * Math.PI / 2)
  }
  // auf gleiche Lautheit bringen
  let sum = 0
  for (let i = 0; i < len; i += 7) sum += loop[i] * loop[i]
  const rms = Math.sqrt(sum / (len / 7)) || 1
  for (let i = 0; i < len; i++) loop[i] = loop[i] * (0.22 / rms)
  return loop
}

function toWav(samples, gain) {
  const buf = new ArrayBuffer(44 + samples.length * 2)
  const v = new DataView(buf)
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE')
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  str(36, 'data'); v.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] * gain))
    v.setInt16(44 + i * 2, s * 0x7fff, true)
  }
  return new Blob([buf], { type: 'audio/wav' })
}

const cache = new Map()   // Geräusch → berechnete Samples
let audio = null, current = null, url = null, wanted = null

function ensureAudio() {
  if (!audio) { audio = new Audio(); audio.loop = true; audio.preload = 'auto' }
  return audio
}

// Geräusch einstellen ('off' = aus). Gibt false zurück, wenn der Browser
// erst eine Berührung braucht, bevor er Ton abspielen darf.
export async function setAmbient(kind, volume = 'mid') {
  wanted = { kind, volume }
  if (!kind || kind === 'off') { stopAmbient(); return true }
  const key = `${kind}:${volume}`
  const a = ensureAudio()
  if (current !== key) {
    if (!cache.has(kind)) cache.set(kind, synth(kind))
    if (url) URL.revokeObjectURL(url)
    url = URL.createObjectURL(toWav(cache.get(kind), GAIN[volume] ?? GAIN.mid))
    a.src = url
    current = key
  }
  try { await a.play(); return true } catch { return false }
}

// nach einer Berührung erneut versuchen (iPhone erlaubt Ton erst dann)
export function resumeAmbient() {
  if (wanted && wanted.kind !== 'off' && audio?.paused && audio.src) audio.play().catch(() => {})
}
export function pauseAmbient() { audio?.pause() }
export function stopAmbient() {
  wanted = null
  if (audio) { audio.pause(); audio.removeAttribute('src'); audio.load() }
  if (url) { URL.revokeObjectURL(url); url = null }
  current = null
}

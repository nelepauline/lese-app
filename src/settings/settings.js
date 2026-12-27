// Einstellungen (Theme, Schrift, Wiedergabe …) – gespeichert im Browser (localStorage).
import { useEffect, useState, useSyncExternalStore } from 'react'
import { isUnlocked, onPrivateChange } from '../services/privateMode.js'

const KEY = 'lese-app:settings'
// Im privaten Regal eigenes Aussehen (hell/dunkel, Farbschema) – getrennt gespeichert
const ALT_KEY = 'lese-app:look-alt'
const LOOK_KEYS = ['appearance', 'lightScheme', 'darkScheme']

export const DEFAULTS = {
  appearance: 'auto',    // 'auto' (wie das Gerät) | 'light' | 'dark'
  lightScheme: 'creme',  // Farbschema für hell (Schlüssel aus SCHEMES)
  darkScheme: 'night',   // Farbschema für dunkel
  theme: 'scheme',       // Buchseite: 'scheme' (passend zum Farbschema) | 'light' | 'sepia' | 'dark'
  font: 'original',      // Schlüssel aus FONTS
  fontSize: 100,         // Prozent
  lineHeight: 1.5,
  margin: 'medium',      // 'small' | 'medium' | 'large'
  justify: true,         // Blocksatz
  flow: 'paginated',     // 'paginated' (Blättern) | 'scrolled' (Scrollen)
  fullPage: true,        // Leiste oben liegt über dem Text statt Platz wegzunehmen
  nameMarks: true,       // bekannte Personen/Orte im Text farbig markieren
  readaloudRate: 1,      // Vorlesen (Storyteller-Dateien): Geschwindigkeit
  readingLineHeight: 75, // Lese-Linie beim Scrollen: Höhe in % vom unteren Rand (75 = oberes Viertel)
  playbackRate: 1,       // Hörbuch-Geschwindigkeit
  ambient: 'off',        // Hintergrund-Geräusch beim Lesen: 'off' | 'rain' | 'fire' | 'sea' | 'noise'
  ambientVolume: 'mid',  // 'low' | 'mid' | 'high'
}

// Farbschemata der App (Pastell). page = Farben der Buchseite bei "passend".
export const SCHEMES = {
  // hell
  creme:    { label: 'Creme',    dark: false, bg: '#fbfaf7', surface: '#ffffff', surface2: '#f1eee8', fg: '#1f1f1f', muted: '#6f6b66', line: '#e4dfd6', accent: '#8b5e3c', accentFg: '#ffffff', shelfTop: '#d9bf9b', shelfFront: '#b88f62', page: { bg: '#fbfaf7', fg: '#1f1f1f', link: '#2a5db0' } },
  sage:     { label: 'Salbei',   dark: false, bg: '#f2f6ef', surface: '#fbfcf9', surface2: '#e4ecdd', fg: '#1e261f', muted: '#61705d', line: '#d5dfcd', accent: '#5b8756', accentFg: '#ffffff', shelfTop: '#d6c49f', shelfFront: '#b09a70', page: { bg: '#f5f8f2', fg: '#1e261f', link: '#3f6f52' } },
  lavender: { label: 'Lavendel', dark: false, bg: '#f5f3fa', surface: '#fdfcff', surface2: '#ebe6f5', fg: '#24202e', muted: '#6b6580', line: '#ddd6ec', accent: '#7860ae', accentFg: '#ffffff', shelfTop: '#d8c3a2', shelfFront: '#b39673', page: { bg: '#f7f5fb', fg: '#24202e', link: '#6a4fb0' } },
  rose:     { label: 'Rosé',     dark: false, bg: '#fbf3f4', surface: '#fffbfb', surface2: '#f4e4e7', fg: '#2b1f22', muted: '#7a6266', line: '#ecd6db', accent: '#ad5d77', accentFg: '#ffffff', shelfTop: '#dcc2a2', shelfFront: '#b8977a', page: { bg: '#fcf6f6', fg: '#2b1f22', link: '#a24c6a' } },
  sky:      { label: 'Himmel',   dark: false, bg: '#f1f6fa', surface: '#fbfdff', surface2: '#e1ecf5', fg: '#1b2530', muted: '#5e6e7d', line: '#d1dfea', accent: '#3d76a6', accentFg: '#ffffff', shelfTop: '#d5c3a4', shelfFront: '#ae9876', page: { bg: '#f4f8fb', fg: '#1b2530', link: '#2f68a0' } },
  mint:     { label: 'Minze',    dark: false, bg: '#eff8f5', surface: '#fbfefd', surface2: '#dff0ea', fg: '#18302a', muted: '#5a7369', line: '#cde6dd', accent: '#2f8a72', accentFg: '#ffffff', shelfTop: '#d8c6a3', shelfFront: '#b39c76', page: { bg: '#f2f9f6', fg: '#18302a', link: '#2a7a64' } },
  lilac:    { label: 'Flieder',  dark: false, bg: '#f9f2f9', surface: '#fffbff', surface2: '#f0e2f0', fg: '#2d1f2d', muted: '#7a627a', line: '#e8d4e8', accent: '#9a56a0', accentFg: '#ffffff', shelfTop: '#dcc4a6', shelfFront: '#b8997b', page: { bg: '#faf4fa', fg: '#2d1f2d', link: '#8a4892' } },
  sand:     { label: 'Sand',     dark: false, bg: '#f7f3ea', surface: '#fdfbf6', surface2: '#ece4d2', fg: '#2b2619', muted: '#776c55', line: '#e2d8c2', accent: '#9a7a3e', accentFg: '#ffffff', shelfTop: '#d9c39a', shelfFront: '#b7996a', page: { bg: '#f8f4ec', fg: '#2b2619', link: '#8a6a2e' } },
  butter:   { label: 'Butter',   dark: false, bg: '#fcf8e8', surface: '#fffdf4', surface2: '#f4ecc9', fg: '#2c2814', muted: '#7a7150', line: '#ece2b8', accent: '#a8860e', accentFg: '#ffffff', shelfTop: '#dcc69c', shelfFront: '#b99c6d', page: { bg: '#fdf9ec', fg: '#2c2814', link: '#8d6f08' } },
  cloud:    { label: 'Wolke',    dark: false, bg: '#f4f5f7', surface: '#fdfdfe', surface2: '#e7e9ee', fg: '#1f2329', muted: '#666d78', line: '#dadde4', accent: '#566a8a', accentFg: '#ffffff', shelfTop: '#d6ccbd', shelfFront: '#b3a691', page: { bg: '#f6f7f9', fg: '#1f2329', link: '#455c82' } },
  peach:    { label: 'Pfirsich', dark: false, bg: '#fcf5ef', surface: '#fffcf9', surface2: '#f6e7da', fg: '#2d221b', muted: '#7b6757', line: '#eedbcb', accent: '#bc6c3c', accentFg: '#ffffff', shelfTop: '#d9bf9b', shelfFront: '#b88f62', page: { bg: '#fcf7f2', fg: '#2d221b', link: '#a5582c' } },
  // dunkel
  night:    { label: 'Nacht',      dark: true, bg: '#18181a', surface: '#232326', surface2: '#2c2c30', fg: '#e4e0d8', muted: '#98948c', line: '#34343a', accent: '#d6a77a', accentFg: '#1b1408', shelfTop: '#5a4634', shelfFront: '#3e3024', page: { bg: '#18181a', fg: '#d8d4cc', link: '#8fb4ff' } },
  forest:   { label: 'Waldnacht',  dark: true, bg: '#131915', surface: '#1b231e', surface2: '#242f28', fg: '#dfe8df', muted: '#8ea092', line: '#2d3a31', accent: '#9fcb9c', accentFg: '#122014', shelfTop: '#4f4632', shelfFront: '#363022', page: { bg: '#141a16', fg: '#d5ded5', link: '#9fcb9c' } },
  plum:     { label: 'Pflaume',    dark: true, bg: '#19141f', surface: '#221b2a', surface2: '#2c2436', fg: '#e9e1f0', muted: '#9c91aa', line: '#362d41', accent: '#c5a8e8', accentFg: '#1c1326', shelfTop: '#4e3f3a', shelfFront: '#352a27', page: { bg: '#1a1520', fg: '#ddd4e6', link: '#c5a8e8' } },
  deepsea:  { label: 'Tiefsee',    dark: true, bg: '#11171f', surface: '#18212b', surface2: '#212c38', fg: '#dce6ef', muted: '#8999aa', line: '#2a3543', accent: '#90c3ea', accentFg: '#0e1923', shelfTop: '#4a4236', shelfFront: '#332d25', page: { bg: '#121820', fg: '#d4dde7', link: '#90c3ea' } },
  mocha:    { label: 'Mokka',      dark: true, bg: '#1b1714', surface: '#25201c', surface2: '#2f2924', fg: '#efe6dd', muted: '#a8998b', line: '#3a322b', accent: '#e0b48a', accentFg: '#22180e', shelfTop: '#5a4634', shelfFront: '#3e3024', page: { bg: '#1c1815', fg: '#e6dccf', link: '#e0b48a' } },
  slate:    { label: 'Schiefer',   dark: true, bg: '#16181b', surface: '#1f2226', surface2: '#292d32', fg: '#e3e6ea', muted: '#959ca5', line: '#33373d', accent: '#a9b8cc', accentFg: '#14181d', shelfTop: '#4b4740', shelfFront: '#34312c', page: { bg: '#171a1d', fg: '#dadee3', link: '#a9b8cc' } },
  petrol:   { label: 'Petrol',     dark: true, bg: '#0f1a1b', surface: '#162325', surface2: '#1f2e30', fg: '#dcecec', muted: '#88a3a4', line: '#28393b', accent: '#7fcfc6', accentFg: '#0c1c1b', shelfTop: '#4a4234', shelfFront: '#332d23', page: { bg: '#101b1c', fg: '#d2e4e4', link: '#7fcfc6' } },
  berry:    { label: 'Beere',      dark: true, bg: '#1c1219', surface: '#261923', surface2: '#30212d', fg: '#f1e1ec', muted: '#a98fa1', line: '#3b2836', accent: '#f0a0cf', accentFg: '#2a1023', shelfTop: '#56403a', shelfFront: '#3b2b27', page: { bg: '#1d131a', fg: '#e8d6e2', link: '#f0a0cf' } },
  rosewood: { label: 'Rosenholz',  dark: true, bg: '#1d1516', surface: '#271d1f', surface2: '#322629', fg: '#f0e3e4', muted: '#a8959a', line: '#3b2d30', accent: '#eaa7b6', accentFg: '#261418', shelfTop: '#57423a', shelfFront: '#3c2d27', page: { bg: '#1e1617', fg: '#e6d8da', link: '#eaa7b6' } },
}
export const LIGHT_SCHEMES = Object.keys(SCHEMES).filter(k => !SCHEMES[k].dark)
export const DARK_SCHEMES = Object.keys(SCHEMES).filter(k => SCHEMES[k].dark)

// Buchseiten-Farben (im Reader wählbar)
export const THEMES = {
  light: { label: 'Hell', bg: '#fbfaf7', fg: '#1f1f1f', muted: '#6b6b6b', link: '#2a5db0', dark: false },
  sepia: { label: 'Sepia', bg: '#f4ecd8', fg: '#4a3a2a', muted: '#86735c', link: '#8a4b14', dark: false },
  dark:  { label: 'Dunkel', bg: '#18181a', fg: '#d8d4cc', muted: '#8d8a84', link: '#8fb4ff', dark: true },
}

// Systemschriften – funktionieren offline ohne Download. OpenDyslexic liegt der App bei (bookFonts.js).
export const FONTS = {
  original: { label: 'Verlag', css: null },
  iowan:    { label: 'Iowan', css: '"Iowan Old Style", "Palatino Linotype", Georgia, serif' },
  georgia:  { label: 'Georgia', css: 'Georgia, "Times New Roman", serif' },
  palatino: { label: 'Palatino', css: 'Palatino, "Palatino Linotype", "Book Antiqua", serif' },
  avenir:   { label: 'Avenir', css: '"Avenir Next", Avenir, "Segoe UI", sans-serif' },
  system:   { label: 'System', css: '-apple-system, BlinkMacSystemFont, "Helvetica Neue", "Segoe UI", Roboto, sans-serif' },
  dyslexic: { label: 'Legasthenie (OpenDyslexic)', css: 'OpenDyslexic, "Comic Sans MS", sans-serif', wide: true },
}

export const MARGINS = {
  small:  { label: 'Schmal', gap: '3%', margin: '28px' },
  medium: { label: 'Mittel', gap: '6%', margin: '44px' },
  large:  { label: 'Breit',  gap: '11%', margin: '60px' },
}

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch {
    return { ...DEFAULTS }
  }
}

let current = load()
let alt = (() => { try { return JSON.parse(localStorage.getItem(ALT_KEY)) || {} } catch { return {} } })()
let merged = current
const listeners = new Set()
const recompute = () => { merged = isUnlocked() ? { ...current, ...alt } : current }
recompute()
onPrivateChange(() => { const before = merged; recompute(); if (merged !== before) listeners.forEach(l => l()) })

export function getSettings() {
  return merged
}

export function updateSettings(changes) {
  if (isUnlocked()) {
    // Aussehen im privaten Regal nur dort ändern
    const look = Object.fromEntries(Object.entries(changes).filter(([k]) => LOOK_KEYS.includes(k)))
    if (Object.keys(look).length) {
      alt = { ...alt, ...look }
      try { localStorage.setItem(ALT_KEY, JSON.stringify(alt)) } catch { /* egal */ }
      changes = Object.fromEntries(Object.entries(changes).filter(([k]) => !LOOK_KEYS.includes(k)))
    }
  }
  current = { ...current, ...changes }
  try { localStorage.setItem(KEY, JSON.stringify(current)) } catch { /* privat-Modus */ }
  recompute()
  listeners.forEach(l => l())
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useSettings() {
  return useSyncExternalStore(subscribe, getSettings)
}

// Ist das Gerät gerade im Dunkelmodus?
const darkQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
export function useSystemDark() {
  const [dark, setDark] = useState(() => !!darkQuery?.matches)
  useEffect(() => {
    if (!darkQuery) return
    const on = e => setDark(e.matches)
    darkQuery.addEventListener('change', on)
    return () => darkQuery.removeEventListener('change', on)
  }, [])
  return dark
}

// Welches Farbschema gilt gerade?
export function activeScheme(s, systemDark) {
  const dark = s.appearance === 'dark' || (s.appearance !== 'light' && systemDark)
  const key = dark ? s.darkScheme : s.lightScheme
  return SCHEMES[key] ?? SCHEMES[dark ? 'night' : 'creme']
}

// Farben der Buchseite: passend zum Schema oder eines der festen Reader-Themes
export function pageTheme(s, scheme) {
  if (s.theme !== 'scheme' && THEMES[s.theme]) return THEMES[s.theme]
  return { label: 'Passend', ...scheme.page, muted: scheme.muted, dark: scheme.dark }
}

// Schema als CSS-Variablen (für <html> bzw. den Reader)
export const schemeVars = sc => ({
  '--bg': sc.bg, '--surface': sc.surface, '--surface-2': sc.surface2, '--fg': sc.fg,
  '--muted': sc.muted, '--line': sc.line, '--accent': sc.accent, '--accent-fg': sc.accentFg,
  '--shelf-top': sc.shelfTop, '--shelf-front': sc.shelfFront,
})

// Ein festes Reader-Theme als (vereinfachtes) Schema, damit die Leisten im
// Reader zur Seite passen
export function schemeFromPage(t, base) {
  const mix = (a, b, p) => `color-mix(in srgb, ${a} ${p}%, ${b})`
  return {
    ...base, dark: t.dark, bg: t.bg, fg: t.fg, muted: t.muted, accent: t.link, accentFg: t.bg,
    surface: t.dark ? mix(t.bg, '#ffffff', 92) : mix(t.bg, '#ffffff', 40),
    surface2: mix(t.bg, t.fg, 90), line: mix(t.bg, t.fg, 84),
  }
}

// Vokabeln: nachgeschlagene Wörter sammeln und mit Karteikarten wiederholen.
// Wiederholen nach dem Karteikasten-Prinzip: gewusst → nächstes Fach (längere
// Pause bis zur nächsten Abfrage), nicht gewusst → zurück ins erste Fach.
// Gespeichert im Browser und über „Geräte abgleichen“ auf allen Geräten.
import { useSyncExternalStore } from 'react'
import { newId } from '../db/db.js'
import { scheduleSync } from './sync/sync.js'

const KEY = 'lese-app:vocab'
const DAY = 86_400_000
// Pause je Fach (Fach 0 = neu / nicht gewusst)
export const BOX_DAYS = [0, 1, 3, 7, 16, 35]
export const MAX_BOX = BOX_DAYS.length - 1

const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {} } catch { return {} } }
let items = load()          // id → Vokabel (gelöschte: { deleted, updatedAt })
let list = null
const listeners = new Set()
const emit = () => { list = null; listeners.forEach(l => l()) }
const subscribe = cb => { listeners.add(cb); return () => listeners.delete(cb) }
function persist(sync = true) {
  try { localStorage.setItem(KEY, JSON.stringify(items)) } catch { /* egal */ }
  emit()
  if (sync) scheduleSync(3000)
}

const snapshot = () => (list ??= Object.values(items).filter(v => !v.deleted).sort((a, b) => b.createdAt - a.createdAt))
export const useVocab = () => useSyncExternalStore(subscribe, snapshot)
export const getVocab = snapshot
export const isDue = (v, now = Date.now()) => (v.due ?? 0) <= now
const norm = s => (s || '').trim().toLowerCase()

export function findVocab(word, lang) {
  return snapshot().find(v => norm(v.word) === norm(word) && (!lang || !v.lang || v.lang === lang)) ?? null
}

export function addVocab({ word, translation = '', context = '', lang = '', bookId = null, bookTitle = '' }) {
  const existing = findVocab(word, lang)
  if (existing) {
    if (!existing.translation && translation) updateVocab(existing.id, { translation })
    return existing
  }
  const now = Date.now()
  const v = { id: newId(), word: word.trim(), translation, context, lang, bookId, bookTitle, box: 0, due: now, createdAt: now, updatedAt: now, reviews: 0 }
  items[v.id] = v
  persist()
  return v
}

export function updateVocab(id, changes) {
  if (!items[id] || items[id].deleted) return
  items[id] = { ...items[id], ...changes, updatedAt: Date.now() }
  persist()
}

export function removeVocab(id) {
  items[id] = { deleted: true, updatedAt: Date.now() }
  persist()
}

// Antwort beim Üben: gewusst → nächstes Fach, sonst zurück auf Anfang (in 10 Min. nochmal)
export function reviewVocab(id, knew) {
  const v = items[id]
  if (!v || v.deleted) return
  const now = Date.now()
  const box = knew ? Math.min(MAX_BOX, (v.box ?? 0) + 1) : 0
  const due = knew ? now + BOX_DAYS[box] * DAY - 3 * 3600_000 : now + 10 * 60_000   // etwas früher, damit es am Tag passt
  items[id] = { ...v, box, due, reviews: (v.reviews ?? 0) + 1, lastReviewed: now, updatedAt: now }
  persist()
}

// ---- Abgleich: je Vokabel gewinnt die neuere Änderung ----
export const vocabForSync = () => items
export function mergeRemoteVocab(remote = {}) {
  let localChanged = false, remoteChanged = false
  const merged = { ...remote }
  for (const [id, v] of Object.entries(items)) {
    const r = remote[id]
    if (!r || (v.updatedAt ?? 0) > (r.updatedAt ?? 0)) { merged[id] = v; remoteChanged = true }
  }
  for (const [id, r] of Object.entries(remote)) {
    const v = items[id]
    if (!v || (r.updatedAt ?? 0) > (v.updatedAt ?? 0)) { items[id] = r; localChanged = true }
  }
  if (localChanged) persist(false)
  return { merged, localChanged, remoteChanged }
}

// Satz rund um die markierte Stelle (als Beispiel auf der Karte)
export function sentenceAround(text, word) {
  if (!text) return ''
  const t = text.replace(/\s+/g, ' ').trim()
  const i = t.toLowerCase().indexOf(norm(word))
  if (i < 0) return t.slice(0, 200)
  const start = Math.max(t.lastIndexOf('. ', i), t.lastIndexOf('! ', i), t.lastIndexOf('? ', i))
  const endM = t.slice(i + word.length).search(/[.!?](\s|$)/)
  const end = endM < 0 ? t.length : i + word.length + endM + 1
  const s = t.slice(start < 0 ? 0 : start + 2, end).trim()
  return s.length > 260 ? s.slice(0, 260) + ' …' : s
}

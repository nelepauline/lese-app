// Ansicht der Bibliothek (je Reiter: Darstellung, Cover-Größe, Sortierung …)
// über „Geräte abgleichen“ auf allen Geräten gleich halten. Die neuere Änderung gewinnt.
import { useSyncExternalStore } from 'react'
import { scheduleSync } from './sync/sync.js'

const KEYS = { normal: 'lib-view', alt: 'lib-view-alt' }   // alt = privates Regal
const AT_KEY = 'lib-view-at'

const read = k => { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } }
const localAt = () => Number(localStorage.getItem(AT_KEY)) || 0

let version = 0
const listeners = new Set()
const subscribe = cb => { listeners.add(cb); return () => listeners.delete(cb) }
// ändert sich, wenn eine Ansicht von einem anderen Gerät übernommen wurde
export const useViewsVersion = () => useSyncExternalStore(subscribe, () => version)

// nach jeder eigenen Änderung aufrufen
export function viewsChanged() {
  try { localStorage.setItem(AT_KEY, String(Date.now())) } catch { /* egal */ }
  scheduleSync(5000)
}

export const viewsForSync = () => ({ at: localAt(), normal: read(KEYS.normal), alt: read(KEYS.alt) })

export function applyRemoteViews(r) {
  if (!r?.at || r.at <= localAt()) return false
  try {
    if (r.normal) localStorage.setItem(KEYS.normal, JSON.stringify(r.normal))
    if (r.alt) localStorage.setItem(KEYS.alt, JSON.stringify(r.alt))
    localStorage.setItem(AT_KEY, String(r.at))
  } catch { return false }
  version++
  listeners.forEach(l => l())
  return true
}

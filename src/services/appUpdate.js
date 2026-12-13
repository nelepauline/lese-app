// Neue Version der App: Der Browser lädt sie im Hintergrund, benutzt wird sie
// aber erst nach einem Neustart. Hier merken wir, wann sie bereitliegt.
import { useSyncExternalStore } from 'react'

const CHECK_EVERY = 30 * 60_000
let ready = false
let lastCheck = Date.now()
const listeners = new Set()

export function initAppUpdate() {
  const sw = navigator.serviceWorker
  if (!sw) return
  // Beim allerersten Besuch gibt es noch keine alte Version → nichts melden
  let hadOld = !!sw.controller
  sw.addEventListener('controllerchange', () => {
    if (!hadOld) { hadOld = true; return }
    ready = true
    listeners.forEach(l => l())
  })
  // Eine App auf dem Home-Bildschirm bleibt oft tagelang offen → beim
  // Zurückkommen nachsehen, ob es etwas Neues gibt
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || Date.now() - lastCheck < CHECK_EVERY) return
    lastCheck = Date.now()
    try { await (await sw.getRegistration())?.update() } catch { /* offline */ }
  })
}

const subscribe = cb => { listeners.add(cb); return () => listeners.delete(cb) }
export const useUpdateReady = () => useSyncExternalStore(subscribe, () => ready)

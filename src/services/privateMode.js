// Privates Regal: Bücher, die nur mit PIN sichtbar sind.
// Gespeichert wird nur eine Prüfsumme der PIN (SHA-256 mit Salz), nie die PIN.
// Beim Verlassen der App (Hintergrund) wird sofort wieder gesperrt.
import { useSyncExternalStore } from 'react'

const PIN_KEY = 'lese-app:private-pin'   // { salt, hash }

const load = () => { try { return JSON.parse(localStorage.getItem(PIN_KEY)) } catch { return null } }

let state = { unlocked: false, hasPin: !!load() }
const listeners = new Set()
const setState = patch => { state = { ...state, ...patch }; listeners.forEach(l => l()) }
const subscribe = cb => { listeners.add(cb); return () => listeners.delete(cb) }
export const usePrivate = () => useSyncExternalStore(subscribe, () => state)
export const isUnlocked = () => state.unlocked
export const onPrivateChange = subscribe

async function digest(salt, pin) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${pin}`))
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}

export async function setPin(pin) {
  const salt = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('')
  localStorage.setItem(PIN_KEY, JSON.stringify({ salt, hash: await digest(salt, pin) }))
  setState({ hasPin: true, unlocked: true })
}

export async function unlock(pin) {
  const p = load()
  if (!p) return false
  const ok = (await digest(p.salt, pin)) === p.hash
  if (ok) setState({ unlocked: true })
  return ok
}

export const lock = () => setState({ unlocked: false })

// Sperren, sobald die App nicht mehr sichtbar ist
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') lock() })

// Gehört ein Buch in die aktuelle Ansicht? (privat nur im privaten Modus, sonst nur normale)
export const visibleInMode = (book, unlocked = state.unlocked) => (unlocked ? !!book.private : !book.private)

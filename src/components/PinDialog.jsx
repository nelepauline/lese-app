// PIN eingeben (oder beim ersten Mal festlegen) für das private Regal
import { useEffect, useRef, useState } from 'react'
import Sheet from './Sheet.jsx'
import { usePrivate, setPin, unlock } from '../services/privateMode.js'

export default function PinDialog({ onDone, onClose, change = false }) {
  const p = usePrivate()
  const creating = change || !p.hasPin
  const [pin, setPinValue] = useState('')
  const [first, setFirst] = useState(null)   // beim Festlegen: erste Eingabe
  const [error, setError] = useState(null)
  const input = useRef()
  useEffect(() => { input.current?.focus() }, [first])

  async function submit(e) {
    e?.preventDefault()
    if (!/^\d{4}$/.test(pin)) { setError('Bitte 4 Ziffern eingeben.'); return }
    setError(null)
    if (creating) {
      if (first == null) { setFirst(pin); setPinValue(''); return }
      if (first !== pin) { setError('Die PINs stimmen nicht überein.'); setFirst(null); setPinValue(''); return }
      await setPin(pin)
      onDone?.()
      return
    }
    if (await unlock(pin)) onDone?.()
    else { setError('Falsche PIN.'); setPinValue('') }
  }

  // automatisch weiter nach der 4. Ziffer
  useEffect(() => { if (pin.length === 4) submit() }, [pin]) // eslint-disable-line react-hooks/exhaustive-deps

  const title = creating ? (first == null ? 'PIN festlegen' : 'PIN wiederholen') : 'PIN eingeben'
  return (
    <Sheet title={title} onClose={onClose}>
      <form className="settings pin-form" onSubmit={submit}>
        <input ref={input} className="input pin-input" type="password" inputMode="numeric" pattern="[0-9]*"
          autoComplete="off" maxLength={4} value={pin} aria-label="PIN"
          onChange={e => setPinValue(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        {error && <p className="notice notice-error">{error}</p>}
        {creating && first == null && <p className="muted small">Die PIN brauchst du, um das private Regal zu öffnen.</p>}
      </form>
    </Sheet>
  )
}

// Leiste unten im Buch beim Vorlesen (Readaloud / Storyteller):
// Satz zurück · Abspielen/Pause · Satz vor · Geschwindigkeit · Sleep-Timer
import { useEffect, useState } from 'react'
import Icon from '../components/Icon.jsx'
import Sheet from '../components/Sheet.jsx'

export const READALOUD_RATES = [0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5, 1.75, 2]
const SLEEP_OPTIONS = [5, 15, 30, 45, 60, 90]

const clock = s => {
  s = Math.max(0, Math.round(s))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function sleepLabelOf(sleep) {
  return !sleep ? null : sleep.kind === 'chapter' ? 'Kapitelende' : clock((sleep.endsAt - Date.now()) / 1000)
}

export function RateSheet({ rate, onRate, onClose }) {
  return (
    <Sheet title="Geschwindigkeit" onClose={onClose}>
      <div className="option-grid">
        {READALOUD_RATES.map(r => (
          <button key={r} className={rate === r ? 'active' : ''} onClick={() => { onRate(r); onClose() }}>
            {r.toLocaleString('de-DE')}×
          </button>
        ))}
      </div>
    </Sheet>
  )
}

export function SleepSheet({ sleep, onSleep, onClose }) {
  return (
    <Sheet title="Sleep-Timer" onClose={onClose}>
      <div className="option-grid">
        {SLEEP_OPTIONS.map(m => (
          <button key={m} onClick={() => { onSleep({ kind: 'minutes', endsAt: Date.now() + m * 60_000 }); onClose() }}>{m} Min.</button>
        ))}
        <button onClick={() => { onSleep({ kind: 'chapter' }); onClose() }}>Ende des Kapitels</button>
        {sleep && <button className="danger" onClick={() => { onSleep(null); onClose() }}>Timer aus</button>}
      </div>
    </Sheet>
  )
}

export default function ReadaloudBar({ loading, playing, rate, sleep, onToggle, onPrev, onNext, onRate, onSleep, onClose, onListen }) {
  const [panel, setPanel] = useState(null)   // 'rate' | 'sleep'
  const [, tick] = useState(0)
  // Countdown des Sleep-Timers
  useEffect(() => {
    if (sleep?.kind !== 'minutes') return
    const t = setInterval(() => tick(n => n + 1), 1000)
    return () => clearInterval(t)
  }, [sleep])

  const sleepLabel = sleepLabelOf(sleep)

  return (
    <>
      <div className="readaloud-bar" role="group" aria-label="Vorlesen">
        <button className="readaloud-small" onClick={() => setPanel('rate')} aria-label="Geschwindigkeit">
          {rate.toLocaleString('de-DE')}×
        </button>
        <button className="icon-btn" onClick={onPrev} aria-label="Satz zurück"><Icon name="prevChapter" /></button>
        <button className={`readaloud-play ${loading ? 'is-loading' : ''}`} aria-busy={!!loading} title={loading ? 'Ton wird geladen …' : undefined} onClick={onToggle} aria-label={playing ? 'Pause' : 'Vorlesen'}>
          <Icon name={playing ? 'pause' : 'play'} size={26} />
        </button>
        <button className="icon-btn" onClick={onNext} aria-label="Satz vor"><Icon name="nextChapter" /></button>
        <button className={`readaloud-small ${sleep ? 'active' : ''}`} onClick={() => setPanel('sleep')} aria-label="Sleep-Timer">
          {sleepLabel ?? <Icon name="moon" size={18} />}
        </button>
        <button className="icon-btn small readaloud-close" onClick={onClose} aria-label="Vorlesen beenden"><Icon name="close" size={16} /></button>
        {onListen && <button className="icon-btn small readaloud-listen" onClick={onListen} aria-label="Nur hören (Hörbuch-Ansicht)" title="Nur hören"><Icon name="headphones" size={18} /></button>}
      </div>

      {panel === 'rate' && <RateSheet rate={rate} onRate={onRate} onClose={() => setPanel(null)} />}
      {panel === 'sleep' && <SleepSheet sleep={sleep} onSleep={onSleep} onClose={() => setPanel(null)} />}
    </>
  )
}

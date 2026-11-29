// Einstellungen: Lesestatistik, Geräte-Abgleich, Hardcover, Datensicherung.
import { useEffect, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { navigate } from '../lib/router.js'
import { useStats, setGoal } from '../services/stats.js'
import { useSyncState } from '../services/sync/sync.js'
import { useHardcover } from '../services/hardcover/hardcover.js'
import { SyncSection, HardcoverSection, BackupSection } from '../library/SyncPanel.jsx'

export default function SettingsScreen() {
  const sync = useSyncState()
  const hc = useHardcover()
  return (
    <div className="stats settings-page">
      <header className="stats-header">
        <button className="icon-btn" onClick={() => navigate('/')} aria-label="Zur Bibliothek"><Icon name="back" /></button>
        <h1>Einstellungen</h1>
      </header>

      <section className="stats-card">
        <h2>Lesestatistik</h2>
        <GoalField />
      </section>

      <section className="stats-card">
        <h2>Geräte abgleichen {sync.connected && <span className={`status-dot ${sync.error ? 'warn' : 'on'}`} />}</h2>
        <SyncSection />
      </section>

      <section className="stats-card">
        <h2>Hardcover {hc.signedIn && <span className={`status-dot ${hc.error ? 'warn' : 'on'}`} />}</h2>
        <HardcoverSection />
      </section>

      <section className="stats-card">
        <h2>Datensicherung</h2>
        <BackupSection />
      </section>

      <p className="muted small stats-foot">Darstellung, Farbschema und Sortierung findest du in der Bibliothek unter „Ansicht“,
        die Leseeinstellungen im Buch unter „Aa“.</p>
    </div>
  )
}

// Tagesziel: ab wie vielen Minuten Lesen/Hören ein Tag für den Streak zählt
function GoalField() {
  const s = useStats()
  const [value, setValue] = useState(String(s.goal))
  useEffect(() => setValue(String(s.goal)), [s.goal])
  const commit = () => {
    const n = Math.round(Number(value.replace(',', '.')))
    if (Number.isFinite(n) && n >= 1 && n <= 600) setGoal(n)
    else setValue(String(s.goal))
  }
  return (
    <div className="settings goal-field">
      <label htmlFor="goal-min">Tagesziel für den Streak</label>
      <div className="goal-input">
        <input id="goal-min" className="input" type="number" inputMode="numeric" min="1" max="600" step="1"
          value={value} onChange={e => setValue(e.target.value)} onBlur={commit}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
        <span>Minuten am Tag</span>
      </div>
      <p className="muted small">So viel Lesen oder Hören (zusammen) braucht ein Tag, damit er für den Streak zählt.</p>
    </div>
  )
}

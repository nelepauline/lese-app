// Einstellungen: Lesestatistik, Geräte-Abgleich, Hardcover, Datensicherung.
import { useEffect, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { navigate } from '../lib/router.js'
import { useStats, setGoal } from '../services/stats.js'
import { useSyncState } from '../services/sync/sync.js'
import { useHardcover } from '../services/hardcover/hardcover.js'
import { SyncSection, HardcoverSection, BackupSection } from '../library/SyncPanel.jsx'
import { listBooks, dumpStore, requestPersistentStorage } from '../db/db.js'
import { fileSize } from '../lib/format.js'
import { NEWS, CURRENT, newsDate } from '../news.js'
import { readLog } from '../player/keepAwake.js'
import { NewsList } from '../components/NewsCard.jsx'
import PinDialog from '../components/PinDialog.jsx'
import { usePrivate } from '../services/privateMode.js'

export default function SettingsScreen() {
  const sync = useSyncState()
  const hc = useHardcover()
  return (
    <div className="stats settings-page">
      <header className="stats-header">
        <button className="icon-btn" onClick={() => navigate('/')} aria-label="Zur Bibliothek"><Icon name="back" /></button>
        <h1>Einstellungen</h1>
        <button className="icon-btn help-btn" onClick={() => navigate('/help')} aria-label="Hilfe" title="Hilfe: alle Funktionen erklärt"><Icon name="help" /></button>
      </header>

      <section className="stats-card">
        <h2>Lesestatistik</h2>
        <GoalField />
      </section>

      <section className="stats-card">
        <h2>Speicherplatz</h2>
        <StorageInfo />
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

      <MoreSection />

      <details className="stats-card version-card">
        <summary>Version {CURRENT.version} <span className="muted small">vom {newsDate(CURRENT.date)}</span></summary>
        <NewsList news={NEWS.slice(0, 5)} showVersion />
      </details>

      <AudioLog />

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

// Wie viel Platz belegt die App auf diesem Gerät?
function StorageInfo() {
  const [info, setInfo] = useState(null)
  const load = async () => {
    const [books, covers, images] = await Promise.all([listBooks(), dumpStore('covers'), dumpStore('images')])
    const stored = books.filter(b => b.fileStored !== false)
    const sum = list => list.reduce((n, b) => n + (b.size || 0), 0)
    const epubs = stored.filter(b => b.type === 'epub'), audio = stored.filter(b => b.type === 'audiobook')
    const est = await navigator.storage?.estimate?.().catch(() => null)
    const persisted = await navigator.storage?.persisted?.().catch(() => null)
    setInfo({
      epub: { n: epubs.length, size: sum(epubs) },
      audio: { n: audio.length, size: sum(audio) },
      covers: covers.reduce((n, [, b]) => n + (b?.size || 0), 0),
      images: { n: images.length, size: images.reduce((n, [, i]) => n + (i?.blob?.size || 0), 0) },
      largest: [...stored].sort((a, b) => (b.size || 0) - (a.size || 0)).slice(0, 5),
      usage: est?.usage ?? null, quota: est?.quota ?? null, persisted,
    })
  }
  useEffect(() => { load() }, [])
  if (!info) return <p className="muted small">Rechne …</p>
  const total = info.epub.size + info.audio.size + info.covers + info.images.size
  const parts = [
    ['Hörbücher', info.audio.size, info.audio.n, 'var(--c-listen)'],
    ['E-Books', info.epub.size, info.epub.n, 'var(--c-read)'],
    ['Cover & Bilder', info.covers + info.images.size, null, 'var(--muted)'],
  ]
  return (
    <div className="storage">
      <div className="storage-total">
        {/* iPhone und iPad melden als „belegt“ oft nur etwa 1 MB → selbst zusammenzählen */}
        <b>{fileSize(Math.max(total, info.usage ?? 0)) || '0 KB'}</b>
        <span className="muted small">{info.quota ? `von etwa ${fileSize(info.quota)} verfügbar` : 'belegt'}</span>
      </div>
      <div className="storage-bar" role="img" aria-label={parts.map(p => `${p[0]} ${fileSize(p[1]) || '0'}`).join(', ')}>
        {parts.map(([label, size, , color]) => size > 0 && (
          <span key={label} style={{ width: `${Math.max(1.5, (size / Math.max(total, 1)) * 100)}%`, background: color }} title={`${label}: ${fileSize(size)}`} />
        ))}
      </div>
      <ul className="storage-list">
        {parts.map(([label, size, n, color]) => (
          <li key={label}><i className="sw" style={{ background: color }} />{label}{n != null ? ` (${n})` : ''}<span>{fileSize(size) || '–'}</span></li>
        ))}
      </ul>
      {info.largest.length > 0 && (
        <>
          <p className="storage-sub">Größte Bücher</p>
          <ul className="storage-list">
            {info.largest.map(b => (
              <li key={b.id}>{b.type === 'audiobook' && <Icon name="headphones" size={13} />} <span className="storage-title">{b.title}</span><span>{fileSize(b.size)}</span></li>
            ))}
          </ul>
          <p className="muted small">Platz frei machen: beim Buch „…“ → „Speicher freigeben“ (Markierungen und Statistik bleiben).</p>
        </>
      )}
      {info.persisted === false && (
        <button className="btn small" onClick={async () => { await requestPersistentStorage(); load() }}>Speicher vor dem Aufräumen schützen</button>
      )}
    </div>
  )
}

// Falls Pause/Weiter am Sperrbildschirm oder im Auto hakt: was zuletzt passiert ist
function AudioLog() {
  const [lines, setLines] = useState([])
  const [copied, setCopied] = useState(false)
  return (
    <details className="more-section" onToggle={e => { if (e.currentTarget.open) { setLines(readLog()); setCopied(false) } }}>
      <summary className="muted small">Hör-Protokoll</summary>
      <p className="muted small">Hilft bei der Fehlersuche, wenn Pause und Weiter nicht klappen. Bleibt auf diesem Gerät und enthält keine Buchtitel.</p>
      {lines.length ? <>
        <button className="btn small" onClick={() => navigator.clipboard.writeText(lines.join('\n')).then(() => setCopied(true), () => {})}>{copied ? 'Kopiert' : 'Kopieren'}</button>
        <ol className="audio-log muted small">{lines.map((l, i) => <li key={i}>{l}</li>)}</ol>
      </> : <p className="muted small">Noch nichts aufgezeichnet.</p>}
    </details>
  )
}

// Unauffällig eingeklappt: Zugang zum privaten Regal
function MoreSection() {
  const priv = usePrivate()
  const [pin, setPin] = useState(null)   // 'open' | 'change'
  return (
    <details className="more-section">
      <summary className="muted small">Mehr</summary>
      <div className="sync-buttons">
        <button className="btn small" onClick={() => setPin('open')}>Privates Regal</button>
        {priv.hasPin && <button className="btn small" onClick={() => setPin('change')}>PIN ändern</button>}
      </div>
      {pin && (
        <PinDialog change={pin === 'change' && priv.unlocked} onClose={() => setPin(null)}
          onDone={() => { setPin(null); if (pin === 'open') navigate('/') }} />
      )}
    </details>
  )
}

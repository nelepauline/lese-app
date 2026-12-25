// Abschnitte der Einstellungsseite: Geräte-Abgleich (GitHub), Hardcover, Datensicherung
import { useRef, useState } from 'react'
import { useSyncState, connect, disconnect, renameDevice, syncNow } from '../services/sync/sync.js'
import { timeAgo } from '../lib/format.js'
import { createBackup, saveFile, readBackup, restoreBackup } from '../services/backup.js'
import { useHardcover, signIn as hcSignIn, signOut as hcSignOut, setOptions as hcSetOptions, clearError as hcClearError, allowJournal, pushLatestNow } from '../services/hardcover/hardcover.js'

const tokenUrl = name =>
  `https://github.com/settings/tokens/new?scopes=gist&description=${encodeURIComponent(`Lesezeit (${name || 'Gerät'})`)}`

export function SyncSection() {
  const s = useSyncState()
  const [token, setToken] = useState('')
  const [name, setName] = useState(s.deviceName)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function onConnect(e) {
    e.preventDefault()
    setBusy(true); setError(null)
    try { await connect(token, name); setToken('') }
    catch (err) { setError(err.message || String(err)) }
    finally { setBusy(false) }
  }

  function onDisconnect() {
    if (confirm('Abgleich auf diesem Gerät beenden? Deine Bücher und Positionen bleiben hier erhalten.')) disconnect()
  }

  if (!s.connected) return (
      <form className="settings sync-panel" onSubmit={onConnect}>
        <p>Gleicht deine Lese- und Hörpositionen und Lesezeichen über dein GitHub-Konto zwischen
          deinen Geräten ab. Die Bücher selbst werden nicht hochgeladen.</p>

        <label htmlFor="sync-name">1. Name dieses Geräts</label>
        <input id="sync-name" className="input" value={name} onChange={e => setName(e.target.value)} />

        <label>2. Schlüssel bei GitHub erstellen</label>
        <ol className="sync-steps">
          <li>Auf „GitHub öffnen“ tippen (das Häkchen bei <b>gist</b> ist schon gesetzt).</li>
          <li>Bei <b>Expiration</b> am besten „No expiration“ wählen.</li>
          <li>Ganz unten auf <b>Generate token</b> tippen.</li>
          <li>Den Schlüssel (beginnt mit <code>ghp_</code>) kopieren und hierher zurückkommen.</li>
        </ol>
        <a className="btn" href={tokenUrl(name)} target="_blank" rel="noopener noreferrer">GitHub öffnen</a>

        <label htmlFor="sync-token">3. Schlüssel einfügen</label>
        <input id="sync-token" className="input" type="password" value={token} placeholder="ghp_…"
          autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck="false"
          onChange={e => setToken(e.target.value)} />

        <button className="btn btn-primary sync-connect" type="submit" disabled={!token.trim() || busy}>
          {busy ? 'Verbinde …' : 'Verbinden'}
        </button>
        {error && <p className="notice notice-error">{error}</p>}
        <p className="muted small">Auf jedem Gerät einmal einrichten – am einfachsten mit je einem eigenen Schlüssel.
          Der Schlüssel bleibt nur auf diesem Gerät gespeichert und erlaubt ausschließlich Zugriff auf Gists.</p>
      </form>
  )

  const status = s.syncing ? 'Gleiche ab …'
    : s.error ? s.error
    : s.lastSyncAt ? `Zuletzt abgeglichen ${timeAgo(s.lastSyncAt)}` : ''

  return (
      <div className="settings sync-panel">
        <p>✓ Verbunden mit GitHub als <b>{s.login}</b></p>
        <p className={`small ${s.error ? 'sync-error' : 'muted'}`}>{status}</p>

        <label htmlFor="sync-name">Name dieses Geräts</label>
        <input id="sync-name" className="input" value={name} onChange={e => setName(e.target.value)}
          onBlur={() => renameDevice(name)} />

        <div className="sync-buttons">
          <button className="btn" onClick={() => syncNow().catch(() => {})} disabled={s.syncing}>Jetzt abgleichen</button>
          <button className="btn" onClick={onDisconnect}>Trennen</button>
        </div>
        <p className="muted small">Öffnest du ein Buch, das auf einem anderen Gerät an einer anderen Stelle ist,
          fragt die App, ob du dorthin springen möchtest.</p>
        {s.koreader.map(k => (
          <p key={k.id} className="small">📖 {k.name} · zuletzt übertragen {timeAgo(k.at)}</p>
        ))}
        {s.koMissing > 0 && (
          <p className="muted small">{s.koMissing === 1 ? '1 Markierung' : `${s.koMissing} Markierungen`} vom Kindle
            ließ{s.koMissing === 1 ? '' : 'en'} sich im Buch nicht wiederfinden – meist ist es dort eine andere Ausgabe.</p>
        )}
      </div>
  )
}

// ---- Hardcover ----
export function HardcoverSection() {
  const hc = useHardcover()
  const [sending, setSending] = useState(false)
  return (
    <div className="settings sync-panel hc-section">
            {!hc.configured ? (
        <p className="muted small">Die Verbindung zu Hardcover ist vorbereitet, aber die App ist dort noch nicht
          angemeldet (Client-ID fehlt, siehe Anleitung).</p>
      ) : !hc.signedIn ? (
        <>
          <p>Meldet deinen Lese- und Hörfortschritt an Hardcover und lädt Zitate und Momente in dein
            Lesetagebuch hoch (nur für Follower sichtbar).</p>
          <button className="btn btn-primary" onClick={() => hcSignIn().catch(() => {})}>Mit Hardcover anmelden</button>
        </>
      ) : (
        <>
          <p>✓ Angemeldet{hc.user ? <> als <b>@{hc.user.username}</b></> : ' …'}</p>
          {hc.lastSent && (
            <p className={`small ${hc.lastSent.failed ? 'sync-error' : hc.lastSent.skipped ? 'muted' : ''}`}>
              Zuletzt: „{hc.lastSent.title}“ – {hc.lastSent.text} · {timeAgo(hc.lastSent.at)}
            </p>
          )}
          <label className="check">
            <input type="checkbox" checked={hc.options.journal} onChange={e => hcSetOptions({ journal: e.target.checked })} />
            Zitate und Momente ins Lesetagebuch hochladen
          </label>
          {hc.journalAllowed
            ? <p className="small">✓ Echte Bücher: Seiten, die du bei Hardcover einträgst, zählen für Kalender und Streak.</p>
            : (
              <div>
                <p className="small"><b>Echte Bücher im Kalender:</b> Seiten, die du bei Hardcover einträgst, können für
                  Kalender, Tagesziel und Streak zählen. Dafür braucht Lesezeit einmal die Erlaubnis, dein Lesetagebuch zu lesen.</p>
                <button className="btn" onClick={allowJournal}>Erlaubnis geben</button>
              </div>
            )}
          <p className="muted small">Fortschritt geht höchstens einmal pro Minute raus – nur für Bücher, die auf
            Hardcover auf „Lese ich“ stehen. Zitate = Kategorie „Zitate“, Momente = Markierungen mit Reaktion.
            Sichtbar nur für Leute, die dir folgen.</p>
          <div className="sync-buttons">
            <button className="btn" disabled={sending}
              onClick={async () => { setSending(true); await pushLatestNow(); setSending(false) }}>
              {sending ? 'Sende …' : 'Fortschritt jetzt senden'}
            </button>
            <button className="btn" onClick={() => { if (confirm('Von Hardcover abmelden?')) hcSignOut() }}>Abmelden</button>
          </div>
        </>
      )}
      {hc.error && <p className="notice notice-error" onClick={hcClearError}>{hc.error}</p>}
    </div>
  )
}

// ---- Datensicherung ----
export function BackupSection() {
  const [logins, setLogins] = useState(true)
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null)
  const input = useRef()

  async function onSave() {
    setBusy('Erstelle Sicherung …'); setMsg(null)
    try {
      const { file, counts } = await createBackup({ includeLogins: logins })
      const how = await saveFile(file)
      if (how !== 'aborted') setMsg({ ok: true, text: `Sicherung erstellt: ${counts.books} Bücher, ${counts.highlights} Markierungen, ${counts.images} Bilder${counts.logins ? ', mit Anmeldungen' : ''} (${Math.max(1, Math.round(file.size / 1024))} KB).` })
    } catch (err) {
      setMsg({ ok: false, text: err.message || String(err) })
    } finally { setBusy(null) }
  }

  async function onRestore(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setMsg(null)
    try {
      const data = await readBackup(file)
      const when = new Date(data.createdAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })
      if (!confirm(`Sicherung vom ${when} wiederherstellen (${data.books?.length ?? 0} Bücher${data.hasLogins ? ', mit Anmeldungen für Abgleich und Hardcover' : ''})? Vorhandenes wird ergänzt, nichts wird gelöscht.`)) return
      setBusy('Stelle wieder her …')
      const r = await restoreBackup(data)
      alert(`Fertig: ${r.added} Bücher hinzugefügt, ${r.merged} ergänzt.${data.hasLogins ? ' Abgleich und Hardcover sind wieder verbunden.' : ''} Bücher mit „Datei fehlt“: Datei einfach über „Hinzufügen“ wieder auswählen – sie wird automatisch zugeordnet.`)
      location.reload()
    } catch (err) {
      setMsg({ ok: false, text: err.message || String(err) })
      setBusy(null)
    }
  }

  return (
    <div className="settings sync-panel hc-section">
            <p className="muted small">Sichert Positionen, Markierungen, Notizen, Bilder, Statistik, Gerät und alle Einstellungen
        (Reader, Farbschema, Ansicht) in eine Datei – ohne die Buchdateien. Praktisch, bevor du die App neu zum
        Home-Bildschirm hinzufügst.</p>
      <label className="check">
        <input type="checkbox" checked={logins} onChange={e => setLogins(e.target.checked)} />
        Anmeldungen mitsichern (Geräte-Abgleich und Hardcover)
      </label>
      {logins && <p className="muted small">Die Datei enthält dann deine Zugangsschlüssel – bewahre sie privat auf (nicht teilen).
        Notfalls kannst du sie bei GitHub (Token löschen) und Hardcover (Apps widerrufen) ungültig machen.</p>}
      <div className="sync-buttons">
        <button className="btn" onClick={onSave} disabled={!!busy}>Sicherung erstellen</button>
        <button className="btn" onClick={() => input.current.click()} disabled={!!busy}>Wiederherstellen</button>
      </div>
      <input ref={input} type="file" accept="application/json,.json" hidden onChange={onRestore} />
      {busy && <p className="muted small">{busy}</p>}
      {msg && <p className={msg.ok ? 'small' : 'notice notice-error'}>{msg.text}</p>}
    </div>
  )
}

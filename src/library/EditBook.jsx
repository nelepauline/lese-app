// „…“-Fenster eines Buchs: oben das Häufige (Regal, Buchpaar, Speicher),
// Seltenes ist eingeklappt (Titel/Cover, Hardcover, Löschen).
import { useEffect, useRef, useState } from 'react'
import Sheet from '../components/Sheet.jsx'
import Cover from '../components/Cover.jsx'
import { saveBookMeta } from '../services/bookMeta.js'
import HardcoverLinkSheet from '../components/HardcoverLink.jsx'
import { useHardcover, linkOf, unlinkBook } from '../services/hardcover/hardcover.js'
import { duplicatesOf, mergeBooks } from '../services/mergeBooks.js'
import { partnerOf, pairBooks, unpair, pairCandidates } from '../services/pairing.js'

export default function EditBook({ book, allSeries, allAuthors, cloudName, onClose, onSaved, onDelete, onRemoveDownload, onArchive, onUnload, shelves = [], shelf, onMove, canPrivate }) {
  const [form, setForm] = useState({
    title: book.title ?? '',
    author: book.author ?? '',
    series: book.series ?? '',
    seriesIndex: book.seriesIndex ?? '',
  })
  const [coverFile, setCoverFile] = useState(null)
  const [coverPreview, setCoverPreview] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const coverInput = useRef()
  const hc = useHardcover()
  const [hcLink, setHcLink] = useState(book.hardcover)
  const [linking, setLinking] = useState(false)
  const link = linkOf({ hardcover: hcLink })
  const [partner, setPartner] = useState(null)
  const [pairing, setPairing] = useState(null)   // Kandidaten-Liste offen
  useEffect(() => { partnerOf(book).then(setPartner) }, [book])
  const [doubles, setDoubles] = useState([])     // dasselbe Buch noch einmal (andere Datei)
  const [merging, setMerging] = useState(false)
  useEffect(() => { duplicatesOf(book).then(setDoubles) }, [book])
  async function merge(other) {
    const [keep, drop] = book.fileStored === false ? [book, other] : [other, book]
    if (!confirm(`Beide Bücher zu einem machen?\n\nEs bleibt „${keep.title}“ mit seiner Position, seinen Markierungen und Notizen. Es bekommt die Datei von „${drop.title}“, und der doppelte Eintrag verschwindet.`)) return
    setMerging(true)
    try { await mergeBooks(book.id, other.id); onSaved(); onClose() }
    catch (err) { console.error(err); setError('Zusammenführen hat nicht geklappt: ' + (err.message || err)); setMerging(false) }
  }
  const otherLabel = book.type === 'audiobook' ? 'E-Book' : 'Hörbuch'

  useEffect(() => () => { if (coverPreview) URL.revokeObjectURL(coverPreview) }, [coverPreview])

  const set = key => e => setForm(f => ({ ...f, [key]: e.target.value }))

  function pickCover(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) { setError('Bitte ein Bild auswählen.'); return }
    setError(null)
    setCoverFile(file)
    setCoverPreview(URL.createObjectURL(file))
  }

  async function save(e) {
    e.preventDefault()
    if (!form.title.trim()) { setError('Der Titel darf nicht leer sein.'); return }
    setSaving(true)
    try {
      await saveBookMeta(book.id, form, coverFile)
      onSaved()
      onClose()
    } catch (err) {
      console.error(err)
      setError('Speichern hat nicht geklappt: ' + (err.message || err))
      setSaving(false)
    }
  }

  return (
    <Sheet title="Buch" onClose={onClose}>
      <div className="settings edit-book">
        <div className="edit-head">
          <div className="edit-head-cover"><Cover book={book} /></div>
          <div className="edit-head-text">
            <b>{book.title}</b>
            {book.author && <span className="muted small">{book.author}</span>}
            {book.series && <span className="muted small">{book.series}{book.seriesIndex ? ` · Band ${book.seriesIndex}` : ''}</span>}
          </div>
        </div>

        {error && <p className="notice notice-error">{error}</p>}

        {doubles.map(d => (
          <div className="edit-double" key={d.id}>
            <b>Doppelt vorhanden?</b>
            <span className="small">Das sieht aus wie dasselbe Buch: „{d.title}“{d.fileStored === false ? ' (nicht geladen)' : ''}.</span>
            <button type="button" className="btn btn-primary" disabled={merging} onClick={() => merge(d)}>{merging ? 'Moment …' : 'Zusammenführen'}</button>
          </div>
        ))}

        {onMove && (
          <>
            <label>Regal</label>
            <div className="segmented">
              {shelves.map(([key, label]) => (
                <button type="button" key={key} className={shelf === key ? 'active' : ''} onClick={() => shelf !== key && onMove(key)}>{label}</button>
              ))}
            </div>
            {shelf === 'archive'
              ? <p className="muted small">Zum Lesen die Datei über „Hinzufügen“ wieder auswählen – sie wird automatisch zugeordnet.</p>
              : <p className="muted small">Archiv löscht nur die Datei (Speicher frei) – Markierungen, Notizen und Statistik bleiben.</p>}
          </>
        )}

        <label>Buchpaar</label>
        <div className="hc-row">
          <span className="small">{partner ? <>Verbunden mit {otherLabel} <b>{partner.title}</b></> : `Mit dem passenden ${otherLabel} verbinden, um zwischen Lesen und Hören zu wechseln`}</span>
          <button type="button" className="btn small" onClick={async () => setPairing(await pairCandidates(book))}>{partner ? 'Ändern' : 'Verbinden'}</button>
          {partner && <button type="button" className="btn small" onClick={async () => { await unpair(book); setPartner(null) }}>Lösen</button>}
        </div>
        {pairing && (
          <div className="pair-list">
            {!pairing.length && <p className="muted small">Noch kein {otherLabel} in der Bibliothek.</p>}
            {pairing.map(({ book: b, score }) => (
              <button type="button" key={b.id} className={`pair-item ${score ? 'match' : ''}`}
                onClick={async () => { await pairBooks(book, b); setPartner(b); setPairing(null) }}>
                <b>{b.title}</b>{b.author ? <span className="muted"> · {b.author}</span> : null}
                {score > 0 && <span className="pair-hint">passt vermutlich</span>}
              </button>
            ))}
            <button type="button" className="btn small" onClick={() => setPairing(null)}>Abbrechen</button>
          </div>
        )}

        {onUnload && (
          <>
            <label>Speicher</label>
            <div className="hc-row">
              <span className="small">Datei vom Gerät löschen. Das Buch bleibt als „Nicht geladen“ im Regal.</span>
              <button type="button" className="btn small" onClick={onUnload}>Speicher freigeben</button>
            </div>
          </>
        )}

        <div className="edit-more">
          <details>
            <summary>Titel, Cover und Serie ändern</summary>
            <form onSubmit={save}>
            <div className="edit-cover">
              <div className="edit-cover-img">
                {coverPreview ? <img className="cover" src={coverPreview} alt="" /> : <Cover book={book} />}
              </div>
              <div className="edit-cover-actions">
                <button type="button" className="btn" onClick={() => coverInput.current.click()}>Cover ändern</button>
                <p className="muted small">
                  {coverFile ? 'Neues Cover – wird beim Speichern übernommen.' : 'Ein Bild aus deinen Fotos oder Dateien.'}
                </p>
              </div>
              <input ref={coverInput} type="file" accept="image/*" hidden onChange={pickCover} />
            </div>

            <label htmlFor="eb-title">Titel</label>
            <input id="eb-title" className="input" value={form.title} onChange={set('title')} autoComplete="off" />

            <label htmlFor="eb-author">Autor/in</label>
            <input id="eb-author" className="input" value={form.author} onChange={set('author')}
              list="eb-authors" autoComplete="off" placeholder="z. B. Jane Austen" />
            <datalist id="eb-authors">{allAuthors.map(a => <option key={a} value={a} />)}</datalist>

            <div className="edit-series">
              <div>
                <label htmlFor="eb-series">Serie</label>
                <input id="eb-series" className="input" value={form.series} onChange={set('series')}
                  list="eb-series-list" autoComplete="off" placeholder="keine" />
                <datalist id="eb-series-list">{allSeries.map(s => <option key={s} value={s} />)}</datalist>
              </div>
              <div className="edit-series-index">
                <label htmlFor="eb-index">Band</label>
                <input id="eb-index" className="input" value={form.seriesIndex} onChange={set('seriesIndex')}
                  inputMode="decimal" autoComplete="off" placeholder="1" disabled={!form.series.trim()} />
              </div>
            </div>

            <div className="sync-buttons">
              <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Speichere …' : 'Speichern'}</button>
            </div>
            <p className="muted small">Geändert wird nur die Anzeige in Lesezeit, die Datei selbst bleibt unverändert.
              Mit dem Geräte-Abgleich erscheinen die Änderungen auch auf deinen anderen Geräten.</p>
            </form>
          </details>

          {hc.signedIn && (
            <details>
              <summary>Hardcover <span className="edit-more-value">{link ? 'Verknüpft' : 'Nicht verknüpft'}</span></summary>
              <div className="hc-row">
                <span className="small">{link ? <>Verknüpft mit <b>{link.title}</b>{link.authors ? ` (${link.authors})` : ''}</> : 'Verknüpfen, damit dein Fortschritt dort ankommt.'}</span>
                <button type="button" className="btn small" onClick={() => setLinking(true)}>{link ? 'Ändern' : 'Verknüpfen'}</button>
                {link && <button type="button" className="btn small" onClick={async () => { await unlinkBook(book.id); setHcLink({ removed: true }) }}>Lösen</button>}
              </div>
            </details>
          )}

          <details>
            <summary>{[canPrivate && 'Privat', book.remote ? 'Download' : book.remoteOnly ? 'Ausblenden' : 'Löschen'].filter(Boolean).join(' und ')}</summary>
            {canPrivate && (
              <label className="check">
                <input type="checkbox" checked={!!book.private} onChange={e => onMove(e.target.checked ? 'private' : 'public')} />
                Privat (nur im privaten Regal)
              </label>
            )}
            {book.remote && book.fileStored !== false && (
              <button type="button" className="btn" onClick={() => onRemoveDownload(book)}>Download entfernen</button>
            )}
            {!book.remote && (
              <button type="button" className="btn btn-danger" onClick={() => onDelete(book)}>{book.remoteOnly ? 'Hier ausblenden' : 'Ganz löschen'}</button>
            )}
            {book.remote && <p className="muted small">Das Buch liegt in {cloudName}.</p>}
          </details>
        </div>
      </div>
      {linking && (
        <HardcoverLinkSheet book={book} onClose={() => setLinking(false)}
          onDone={hit => setHcLink({ bookId: hit.id, title: hit.title, authors: hit.authors })} />
      )}
    </Sheet>
  )
}

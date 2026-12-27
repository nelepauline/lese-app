// Gelesenes Buch antippen: Übersicht der eigenen Markierungen und Notizen.
// Geht auch ohne Datei – die Markierungen bleiben, wenn der Speicher frei ist.
import { useEffect, useMemo, useState } from 'react'
import Sheet from '../components/Sheet.jsx'
import Cover from '../components/Cover.jsx'
import { Notebook } from '../reader/NotebookPanel.jsx'
import HighlightSheet from '../reader/HighlightSheet.jsx'
import { useCategories, listHighlights, removeHighlight } from '../services/highlights.js'
import { useSyncState } from '../services/sync/sync.js'
import { fileSize } from '../lib/format.js'

export default function ReadSheet({ book, loaded, freeSize, onOpen, onUnload, onEdit, onAddFile, mine, onMerge, onSplit, onClose }) {
  const categories = useCategories()
  const { dataVersion } = useSyncState()
  const [highlights, setHighlights] = useState(null)
  const [editing, setEditing] = useState(null)

  // Buchpaar: Markierungen aus E-Book und Hörbuch zusammen, der Reihe nach
  useEffect(() => {
    let alive = true
    Promise.all([book, book.partner].filter(Boolean).map(b => listHighlights(b.id)))
      .then(all => { if (alive) setHighlights(all.flat()) })
    return () => { alive = false }
  }, [book, dataVersion])
  const sorted = useMemo(() => [...(highlights ?? [])].sort((a, b) => (a.fraction ?? 0) - (b.fraction ?? 0)), [highlights])

  const date = book.readDate || book.partner?.readDate || null
  const notes = sorted.filter(h => h.note).length
  const count = [`${sorted.length} ${sorted.length === 1 ? 'Markierung' : 'Markierungen'}`, notes && `${notes} ${notes === 1 ? 'Notiz' : 'Notizen'}`].filter(Boolean).join(' · ')

  async function onDelete(h) {
    if (!confirm('Diese Markierung löschen?')) return
    await removeHighlight(h)
    setHighlights(list => list.filter(x => x.id !== h.id))
    setEditing(null)
  }

  return (
    <>
      <Sheet title="Gelesen" wide onClose={onClose}>
        <div className="read-head">
          <div className="read-cover"><Cover book={book} /></div>
          <div className="read-info">
            <b className="read-title">{book.title}</b>
            {book.author && <span className="muted small">{book.author}</span>}
            {date && <span className="muted small">Gelesen am {new Date(date).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })}</span>}
            {highlights && !book.fromHardcover && <span className="muted small">{count}</span>}
          </div>
        </div>
        {book.fromHardcover && onAddFile && <div className="read-actions"><button className="btn btn-primary" onClick={onAddFile}>EPUB hinzufügen</button></div>}
        {book.fromHardcover && onMerge && mine?.length > 0 && (
          <label className="read-merge">
            <span className="muted small">Steht das Buch doppelt da? Wähle hier die Datei dazu:</span>
            <select className="input" value="" onChange={e => onMerge(e.target.value)}>
              <option value="">Mit Buch zusammenführen …</option>
              {mine.map(b => <option key={b.id} value={b.id}>{[b.title, b.author].filter(Boolean).join(' · ')}</option>)}
            </select>
          </label>
        )}
        {(onOpen || onEdit) && (
          <div className="read-actions">
            {onOpen && <button className="btn" onClick={onOpen}>{loaded ? 'Buch öffnen' : 'Datei wieder laden'}</button>}
            {freeSize > 0 && <button className="btn" onClick={onUnload}>Speicher freigeben ({fileSize(freeSize)})</button>}
            {onEdit && <button className="btn" onClick={onEdit}>Bearbeiten</button>}
            {onSplit && <button className="btn" onClick={onSplit}>Wieder trennen</button>}
          </div>
        )}
        {highlights && (sorted.length
          ? <Notebook bookId={book.id} highlights={sorted} categories={categories} onOpenHighlight={setEditing}
              onChanged={n => setHighlights(list => list.map(x => x.id === n.id ? n : x))} />
          : <p className="muted pad">{book.fromHardcover ? 'Dieses Buch kommt aus deiner Hardcover-Bibliothek und liegt nicht in der App. Mit der EPUB-Datei kannst du darin markieren und das Wissen in späteren Bänden nutzen.' : 'In diesem Buch hast du nichts markiert.'}</p>)}
      </Sheet>
      {editing && (
        <HighlightSheet key={editing.id} highlight={editing} categories={categories}
          onChange={n => setHighlights(list => list.map(x => x.id === n.id ? n : x))}
          onDelete={onDelete} onClose={() => setEditing(null)} />
      )}
    </>
  )
}

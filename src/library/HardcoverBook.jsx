// Buch, das nur auf Hardcover steht: kurze Übersicht statt Öffnen.
import Sheet from '../components/Sheet.jsx'
import Cover from '../components/Cover.jsx'
import ReadSheet from './ReadSheet.jsx'
import { percent } from '../lib/format.js'

export default function HardcoverBook({ book, mine, onMerge, onAddFile, onClose }) {
  // In der App vorhanden, dort aber noch nicht als gelesen markiert → eigene Markierungen zeigen
  if (book.read) return <ReadSheet book={book.localId ? { ...book, id: book.localId, fromHardcover: false } : book} mine={mine} onMerge={onMerge} onAddFile={onAddFile} onClose={onClose} />
  return (
    <Sheet title="Lese ich" onClose={onClose}>
      <div className="read-head">
        <div className="read-cover"><Cover book={book} /></div>
        <div className="read-info">
          <b className="read-title">{book.title}</b>
          {book.author && <span className="muted small">{book.author}</span>}
          <span className="muted small">{[percent(book.hcFraction ?? 0), book.page && `Seite ${book.page}${book.pages ? ` von ${book.pages}` : ''}`].filter(Boolean).join(' · ')}</span>
        </div>
      </div>
      <p className="muted pad small">Dieses Buch liest du laut Hardcover gerade. Als Datei liegt es nicht in der App. Den Fortschritt trägst du bei Hardcover ein.</p>
      {book.hcSlug && <div className="read-actions"><a className="btn" href={`https://hardcover.app/books/${book.hcSlug}`} target="_blank" rel="noreferrer">Bei Hardcover öffnen</a></div>}
    </Sheet>
  )
}

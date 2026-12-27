// „Angaben prüfen“: Was bei Hardcover anders steht als in der App.
import { useState } from 'react'
import Sheet from '../components/Sheet.jsx'
import Cover from '../components/Cover.jsx'
import { reviewList, applyChanges, keepMine, checkSeries, useSeriesState } from '../services/hardcover/series.js'

const LABEL = { author: 'Autor/in', series: 'Serie', seriesIndex: 'Band' }
export default function SeriesReview({ books, onSaved, onEdit, onClose }) {
  const { busy } = useSeriesState()
  const [working, setWorking] = useState(false)
  const { diff, unknown } = reviewList(books)
  const run = async f => { setWorking(true); try { await f() } finally { setWorking(false); onSaved() } }
  return (
    <Sheet title="Angaben prüfen" onClose={onClose}>
      <div className="settings series-review">
        <p className="muted small">Fehlende Serien, Bände und Autor:innen bei „Will ich lesen“ ergänzt die App von selbst. Hier steht, was bei Hardcover anders ist als bei dir.</p>
        {busy && <p className="small">Prüfe Buch {busy.done + 1} von {busy.total} …</p>}
        {diff.length > 1 && <button className="btn btn-primary" disabled={working} onClick={() => run(async () => { for (const d of diff) await applyChanges(d.book, d.changes) })}>Alle {diff.length} übernehmen</button>}
        {diff.map(({ book, changes }) => (
          <div key={book.id} className="review-item">
            <span className="review-cover"><Cover book={book} /></span>
            <div>
              <b>{book.title}</b>
              {Object.entries(changes).map(([k, [old, now]]) => <p key={k} className="small">{LABEL[k]}: <s className="muted">{old}</s> → {now}</p>)}
              <div className="review-actions">
                <button className="btn small" disabled={working} onClick={() => run(() => applyChanges(book, changes))}>Übernehmen</button>
                <button className="btn small" onClick={() => keepMine(book, changes)}>So lassen</button>
              </div>
            </div>
          </div>
        ))}
        {!diff.length && !busy && <p className="small">Alles stimmt überein.</p>}
        {unknown.length > 0 && (
          <>
            <label>Nicht sicher gefunden</label>
            <p className="muted small">Diese Bücher konnte ich bei Hardcover nicht eindeutig zuordnen. Antippen, um Serie und Band selbst einzutragen.</p>
            {unknown.map(b => <button key={b.id} className="btn review-unknown" onClick={() => onEdit(b)}>{b.title}</button>)}
          </>
        )}
        <button className="btn" disabled={!!busy} onClick={() => checkSeries({ force: true, onSaved })}>Alle noch einmal prüfen</button>
      </div>
    </Sheet>
  )
}

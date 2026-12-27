// Wissensbuch → „Reihe“: frühere Bände hinzufügen, damit ihr Wissen hier auftaucht.
import { useEffect, useRef, useState } from 'react'
import { listBooks } from '../db/db.js'
import { addReadBook, canRead } from '../services/readImport.js'
import { saveBookMeta, seriesNumber, bandLabel } from '../services/bookMeta.js'

export default function SeriesTab({ book, onBook, onChanged }) {
  const [books, setBooks] = useState([])
  const [series, setSeries] = useState(book.series ?? '')
  const [nr, setNr] = useState(book.seriesIndex ?? '')
  const [edit, setEdit] = useState(!book.series || !Number.isFinite(seriesNumber(book)))
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const input = useRef(), pick = useRef(null)
  const load = () => listBooks().then(setBooks)
  useEffect(() => { load() }, [])

  const mine = books.filter(b => b.type === 'epub' && b.id !== book.id && (!b.private || book.private))
  const n = seriesNumber(book)
  const inSeries = mine.filter(b => b.series === book.series && seriesNumber(b) < n)
  const rows = [
    ...inSeries.map(b => ({ n: seriesNumber(b), book: b })),
    ...(Number.isFinite(n) ? Array.from({ length: Math.min(60, Math.ceil(n) - 1) }, (_, i) => i + 1) : []).filter(k => !inSeries.some(b => seriesNumber(b) === k)).map(k => ({ n: k })),
  ].sort((a, b) => a.n - b.n)
  const others = mine.filter(b => b.series !== book.series || !Number.isFinite(seriesNumber(b))).sort((a, b) => a.title.localeCompare(b.title, 'de'))
  const allSeries = [...new Set(books.map(b => b.series).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'))

  const done = async () => { await load(); onChanged() }
  async function saveSeries(e) {
    e.preventDefault()
    onBook(await saveBookMeta(book.id, { ...book, series, seriesIndex: nr }))
    setEdit(false)
    done()
  }
  async function onFile(e) {
    const file = e.target.files[0], row = pick.current
    e.target.value = ''
    if (!file || !row) return
    setError(''); setBusy(`Lade „${file.name}“ …`)
    try {
      await addReadBook(file, { current: book.id, isPrivate: book.private, book: row.book, target: row.book ? undefined : { series: book.series, seriesIndex: String(row.n) } })
    } catch (err) { setError(err.message || String(err)) }
    setBusy('')
    done()
  }
  async function fromLibrary(row, id) {
    const b = mine.find(x => x.id === id)
    if (!b) return
    await saveBookMeta(b.id, { ...b, series: book.series, seriesIndex: String(row.n) })
    done()
  }
  const choose = row => { pick.current = row; input.current.click() }

  return (
    <div className="entity series-tab">
      {edit ? (
        <form className="group-editor" onSubmit={saveSeries}>
          <p>Zu welcher Reihe gehört „{book.title}“?</p>
          <input className="input" value={series} list="series-names" onChange={e => setSeries(e.target.value)} placeholder="Name der Reihe" aria-label="Name der Reihe" />
          <datalist id="series-names">{allSeries.map(s => <option key={s} value={s} />)}</datalist>
          <input className="input" value={nr} inputMode="decimal" onChange={e => setNr(e.target.value)} placeholder="Welcher Band? z. B. 3" aria-label="Welcher Band?" />
          <div className="entity-actions"><button className="btn small btn-primary" disabled={!series.trim() || !Number.isFinite(parseFloat(nr))}>Speichern</button></div>
        </form>
      ) : <p>{book.series}, {bandLabel(book)} <button className="btn small" onClick={() => setEdit(true)}>Ändern</button></p>}

      {!edit && <>
        <p className="muted small">{rows.length ? 'Füge die Bände hinzu, die du schon gelesen hast. Ihre Textstellen, Notizen und Bilder erscheinen dann hier auf den Karten.' : 'Das ist der erste Band. Es gibt keine früheren.'}</p>
        <ul className="series-rows">
          {rows.map(r => (
            <li key={r.book?.id ?? r.n}>
              <span><b>Band {String(r.n).replace('.', ',')}</b><small className="muted">{r.book ? r.book.title : 'noch nicht in der App'}</small></span>
              {r.book && canRead(r.book) ? <span className="small series-ok">✓ dabei</span> : (
                <span className="series-add">
                  <button className="btn small" disabled={!!busy} onClick={() => choose(r)}>{r.book ? 'Datei laden' : 'EPUB hinzufügen'}</button>
                  {!r.book && others.length > 0 && (
                    <select className="input" value="" disabled={!!busy} onChange={e => fromLibrary(r, e.target.value)} aria-label={`Band ${r.n} aus der Bibliothek wählen`}>
                      <option value="">Aus der Bibliothek …</option>
                      {others.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
                    </select>
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
        {busy && <p role="status">{busy}</p>}
        {error && <p className="notice notice-error">{error}</p>}
      </>}
      {/* kein "accept"-Filter, wie in der Bibliothek */}
      <input ref={input} type="file" hidden onChange={onFile} />
    </div>
  )
}

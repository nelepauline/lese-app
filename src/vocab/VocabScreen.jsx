// Vokabeln: Liste aller nachgeschlagenen Wörter und Üben mit Karteikarten.
import { useMemo, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { navigate } from '../lib/router.js'
import { useVocab, isDue, reviewVocab, updateVocab, removeVocab, MAX_BOX } from '../services/vocab.js'

// Wort im Beispielsatz hervorheben
function Context({ text, word }) {
  if (!text) return null
  const i = text.toLowerCase().indexOf(word.toLowerCase())
  if (i < 0) return <span>{text}</span>
  return <span>{text.slice(0, i)}<mark>{text.slice(i, i + word.length)}</mark>{text.slice(i + word.length)}</span>
}

const Boxes = ({ box }) => (
  <span className="vocab-boxes" aria-label={`Fach ${box + 1} von ${MAX_BOX + 1}`} title="Wie gut du es schon kannst">
    {Array.from({ length: MAX_BOX }, (_, i) => <i key={i} className={i < box ? 'on' : ''} />)}
  </span>
)

export default function VocabScreen() {
  const all = useVocab()
  const [book, setBook] = useState('all')
  const [practice, setPractice] = useState(null)   // Liste der Karten-IDs
  const [editing, setEditing] = useState(null)

  const books = useMemo(() => [...new Map(all.filter(v => v.bookTitle).map(v => [v.bookTitle, v.bookTitle])).keys()].sort(), [all])
  const list = book === 'all' ? all : all.filter(v => v.bookTitle === book)
  const due = list.filter(v => isDue(v))

  const start = (cards) => {
    // fällige zuerst, sonst zufällig gemischt
    const ids = [...cards].sort(() => Math.random() - 0.5).map(v => v.id)
    if (ids.length) setPractice(ids)
  }

  if (practice) return <Practice ids={practice} onDone={() => setPractice(null)} />

  return (
    <div className="stats vocab-page">
      <header className="stats-header">
        <button className="icon-btn" onClick={() => history.length > 1 ? history.back() : navigate('/')} aria-label="Zurück"><Icon name="back" /></button>
        <h1>Vokabeln</h1>
      </header>

      {all.length === 0 ? (
        <section className="stats-card">
          <p>Noch keine Vokabeln.</p>
          <p className="muted small">Im Buch ein Wort markieren → „🔎 Nachschlagen“ → „Zu Vokabeln hinzufügen“.</p>
        </section>
      ) : (
        <>
          <section className="stats-card vocab-hero">
            <div>
              <div className="finished-num">{due.length}</div>
              <div className="muted small">{due.length === 1 ? 'Vokabel' : 'Vokabeln'} zum Wiederholen · {list.length} insgesamt</div>
            </div>
            <div className="vocab-hero-actions">
              {due.length > 0
                ? <button className="btn btn-primary" onClick={() => start(due)}>Üben</button>
                : <span className="muted small">Alles wiederholt 🎉</span>}
              <button className="btn" onClick={() => start(list)}>Alle üben</button>
            </div>
          </section>

          {books.length > 1 && (
            <div className="vocab-filter">
              <select className="input" value={book} onChange={e => setBook(e.target.value)} aria-label="Buch">
                <option value="all">Alle Bücher</option>
                {books.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
          )}

          <ul className="vocab-list">
            {list.map(v => (
              <li key={v.id} className="stats-card vocab-item">
                <div className="vocab-row">
                  <b className="vocab-word">{v.word}</b>
                  <Boxes box={v.box ?? 0} />
                </div>
                {editing === v.id ? (
                  <form className="vocab-edit" onSubmit={e => { e.preventDefault(); updateVocab(v.id, { translation: e.target.t.value.trim() }); setEditing(null) }}>
                    <input name="t" className="input" defaultValue={v.translation} autoFocus placeholder="Übersetzung" />
                    <button className="btn small">OK</button>
                  </form>
                ) : (
                  <button className="vocab-translation" onClick={() => setEditing(v.id)} title="Übersetzung ändern">
                    {v.translation || <span className="muted">Übersetzung eintragen …</span>}
                  </button>
                )}
                {v.context && <p className="vocab-context"><Context text={v.context} word={v.word} /></p>}
                <div className="vocab-row muted small">
                  <span>{v.bookTitle}</span>
                  <button className="link-btn danger-link" onClick={() => confirm(`„${v.word}“ aus den Vokabeln löschen?`) && removeVocab(v.id)}>Löschen</button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

// Karteikarten: Wort (mit Beispielsatz) → aufdecken → gewusst / nochmal
function Practice({ ids, onDone }) {
  const all = useVocab()
  const [queue, setQueue] = useState(ids)
  const [shown, setShown] = useState(false)
  const [count, setCount] = useState({ knew: 0, again: 0 })
  const card = all.find(v => v.id === queue[0])

  const answer = knew => {
    // Fach nur bei fälligen Karten weiterschieben („Alle üben“ zählt als Extra-Runde)
    if (!knew || isDue(card)) reviewVocab(card.id, knew)
    setCount(c => knew ? { ...c, knew: c.knew + 1 } : { ...c, again: c.again + 1 })
    // nicht gewusst → kommt in dieser Runde später noch einmal dran
    setQueue(q => knew ? q.slice(1) : [...q.slice(1), q[0]])
    setShown(false)
  }

  return (
    <div className="stats vocab-page practice">
      <header className="stats-header">
        <button className="icon-btn" onClick={onDone} aria-label="Beenden"><Icon name="close" /></button>
        <h1>Üben</h1>
        <span className="muted small practice-count">{queue.length ? `noch ${queue.length}` : ''}</span>
      </header>

      {!card ? (
        <section className="stats-card practice-done">
          <div className="practice-emoji">🌱</div>
          <p><b>Geschafft!</b></p>
          <p className="muted">{count.knew} gewusst · {count.again}× nochmal</p>
          <button className="btn btn-primary" onClick={onDone}>Fertig</button>
        </section>
      ) : (
        <>
          <section className={`flashcard ${shown ? 'shown' : ''}`} onClick={() => !shown && setShown(true)}>
            <div className="flashcard-word">{card.word}</div>
            {card.context && <p className="flashcard-context"><Context text={card.context} word={card.word} /></p>}
            {shown
              ? <div className="flashcard-answer">{card.translation || <span className="muted">(keine Übersetzung eingetragen)</span>}</div>
              : <div className="muted small flashcard-hint">Antippen zum Aufdecken</div>}
            {card.bookTitle && <div className="muted small flashcard-book">{card.bookTitle}</div>}
          </section>
          {shown && (
            <div className="practice-actions">
              <button className="btn practice-again" onClick={() => answer(false)}>Nochmal</button>
              <button className="btn btn-primary" onClick={() => answer(true)}>Gewusst</button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

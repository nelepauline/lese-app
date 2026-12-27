import { useEffect, useRef, useState } from 'react'
// Feld unten im Reader beim Markieren: Kategorie, Gefühl und Notiz in einem.
// Kategorie antippen = sofort markiert. Das Feld bleibt offen, bis man ✓ tippt.
import { colorOf, REACTIONS } from '../services/highlights.js'
import Icon from '../components/Icon.jsx'

// highlight: die gerade erstellte Markierung (oder null, solange nur Text ausgewählt ist)
// info: Hinweis zu Person/Ort, z. B. „kam schon 12× vor“
export default function MarkPanel({ categories, highlight, onPick, onReact, onNote, onNoteOpen, onDone, onRemove, onBookmark, onSpicy, onLookup, text, info, onInfo, groups }) {
  const [levels, setLevels] = useState(false)
  const [copied, setCopied] = useState(false)
  const [note, setNote] = useState(null)       // null = Feld zu
  const noteRef = useRef(note)
  noteRef.current = note
  const finish = () => { if (noteRef.current != null) { onNote(noteRef.current.trim()); noteRef.current = null } onDone() }

  // Notiz nicht verlieren: neuer Text ausgewählt oder Feld verschwindet (z. B. Buch geschlossen) → speichern
  const cur = useRef({})
  const last = useRef(highlight)
  cur.current = { onNote, highlight }
  useEffect(() => {
    const prev = last.current
    last.current = highlight
    if (prev && prev.id !== highlight?.id && noteRef.current != null) { onNote(noteRef.current.trim(), prev); setNote(null) }
  }, [highlight?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => {
    const { onNote, highlight } = cur.current
    if (highlight && noteRef.current != null) onNote(noteRef.current.trim(), highlight)
  }, [])

  // Feld sofort öffnen (sonst zeigt das iPad keine Tastatur), markiert wird nebenbei
  const openNote = async () => {
    if (note != null) return
    setNote(highlight?.note ?? '')
    const h = await onNoteOpen()
    if (h?.note) setNote(n => n || h.note)
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(text) } catch {
      // Rückfall für ältere Browser
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select()
      try { document.execCommand('copy') } catch { /* egal */ }
      ta.remove()
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className="hl-panel" role="toolbar" aria-label="Markieren">
      <div className="hl-tiles">
        {categories.map(c => (
          <button key={c.id} className={`hl-tile ${highlight?.catId === c.id ? 'active' : ''}`} onClick={() => onPick(c)} aria-pressed={highlight?.catId === c.id}
            style={{ '--tile': colorOf(c.color).mark, '--tile-dot': colorOf(c.color).chip }}>
            <span className="hl-tile-dot">{highlight?.catId === c.id && <Icon name="check" size={14} />}</span>
            <span className="hl-tile-name">{c.name}</span>
          </button>
        ))}
      </div>
      {info && (
        <button className="hl-info" onClick={onInfo}>
          <span>{info}</span><Icon name="chevron" size={16} />
        </button>
      )}
      {groups && (
        <div className="hl-chips hl-groups" aria-label="Gruppe">
          <span className="muted small">Gruppe</span>
          {groups.all.map(g => <button key={g} className={`hl-chip ${groups.on.includes(g) ? 'active' : ''}`} aria-pressed={groups.on.includes(g)} onClick={() => groups.toggle(g)}>{g}</button>)}
          <button className="hl-chip" onClick={() => { const v = prompt('Name der Gruppe')?.trim(); if (v && !groups.on.includes(v)) groups.toggle(v) }}>+ Neu</button>
        </div>
      )}
      <div className="hl-react-row">
        <div className="hl-reactions">
          {REACTIONS.map(([key, emoji, label]) => (
            <button key={key} className={highlight?.reaction === key ? 'active' : ''} onClick={() => onReact(key)}
              aria-label={label} title={label}>{emoji}</button>
          ))}
        </div>
        <button className={`btn small ${note != null ? 'active' : ''}`} onClick={openNote}>Notiz</button>
      </div>
      {note != null && (
        <textarea className="input" rows={2} value={note} autoFocus placeholder="Deine Gedanken dazu …" onChange={e => setNote(e.target.value)} />
      )}
      {onSpicy && !highlight && (levels ? (
        <div className="spicy-levels" role="group" aria-label="Spicy-Stufe">
          {[1, 2, 3, 4, 5].map(n => (
            <button key={n} className="btn" onClick={() => onSpicy(n)} aria-label={`Stufe ${n}`}>{'🌶️'.repeat(n)}</button>
          ))}
        </div>
      ) : (
        <button className="btn spicy-btn" onClick={() => setLevels(true)}>🌶️ Spicy-Stelle merken</button>
      ))}
      <div className="hl-panel-foot">
        {highlight ? <button className="btn small" onClick={() => { noteRef.current = null; onRemove() }}>Entfernen</button> : (
          <>
            <button className="btn small" onClick={onBookmark}>🔖 Lesezeichen</button>
            {onLookup && <button className="btn small" onClick={onLookup}>🔎 Nachschlagen</button>}
            {text && <button className="btn small" onClick={copy}>{copied ? '✓ Kopiert' : '📋 Kopieren'}</button>}
          </>
        )}
        <button className="hl-done" onClick={finish} aria-label={highlight || note?.trim() ? 'Fertig' : 'Schließen'}>
          <Icon name={highlight || note?.trim() ? 'check' : 'close'} size={24} />
        </button>
      </div>
    </div>
  )
}

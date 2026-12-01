import { useState } from 'react'
// Leiste unten im Reader:
//  - Text markiert → Kategorie antippen (oder gleich eine Notiz schreiben)
//  - direkt danach → schnell eine Reaktion vergeben
import { colorOf, REACTIONS } from '../services/highlights.js'

// Großes Feld von unten: große Farbflächen je Kategorie, dazu Lesezeichen und Notiz
export function SelectionBar({ categories, onPick, onNote, onBookmark, onCancel, onSpicy, onLookup, text }) {
  const [levels, setLevels] = useState(false)
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try { await navigator.clipboard.writeText(text) } catch {
      // Rückfall für ältere Browser
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select()
      try { document.execCommand('copy') } catch { /* egal */ }
      ta.remove()
    }
    setCopied(true)
    setTimeout(onCancel, 700)
  }
  return (
    <div className="hl-panel" role="toolbar" aria-label="Markieren">
      <div className="hl-tiles">
        {categories.map(c => (
          <button key={c.id} className="hl-tile" onClick={() => onPick(c)}
            style={{ '--tile': colorOf(c.color).mark, '--tile-dot': colorOf(c.color).chip }}>
            <span className="hl-tile-dot" />
            <span className="hl-tile-name">{c.name}</span>
          </button>
        ))}
      </div>
      {onSpicy && (levels ? (
        <div className="spicy-levels" role="group" aria-label="Spicy-Stufe">
          {[1, 2, 3, 4, 5].map(n => (
            <button key={n} className="btn" onClick={() => onSpicy(n)} aria-label={`Stufe ${n}`}>{'🌶️'.repeat(n)}</button>
          ))}
        </div>
      ) : (
        <button className="btn spicy-btn" onClick={() => setLevels(true)}>🌶️ Spicy-Stelle merken</button>
      ))}
      <div className="hl-panel-actions">
        <button className="btn" onClick={onBookmark}>🔖 Lesezeichen</button>
        <button className="btn" onClick={onNote}>Notiz</button>
        {onLookup && <button className="btn" onClick={onLookup}>🔎 Nachschlagen</button>}
        {text && <button className="btn" onClick={copy}>{copied ? '✓ Kopiert' : '📋 Kopieren'}</button>}
        <button className="btn" onClick={onCancel} aria-label="Abbrechen">Abbrechen</button>
      </div>
    </div>
  )
}

export function ReactBar({ highlight, category, onReact, onOpen, onClose }) {
  return (
    <div className="hl-bar hl-react" role="toolbar" aria-label="Reaktion">
      <span className="hl-react-label">
        <span className="hl-dot" style={{ background: colorOf(category?.color).chip }} />
        <span className="hl-react-name">{category?.name ?? 'Markiert'}</span>
      </span>
      <div className="hl-reactions">
        {REACTIONS.map(([key, emoji, label]) => (
          <button key={key} className={highlight.reaction === key ? 'active' : ''} onClick={() => onReact(key)}
            aria-label={label} title={label}>{emoji}</button>
        ))}
      </div>
      <button className="btn small" onClick={onOpen}>Notiz</button>
      <button className="icon-btn small" onClick={onClose} aria-label="Fertig">✓</button>
    </div>
  )
}

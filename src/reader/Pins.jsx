// Stecknadeln auf einer Karte: antippen → zur Textstelle oder zur Übersicht.
// Eine Stecknadel: { id, x, y (Anteil 0–1), label, link?: {catId,key,label}, cfi?, chapter? }
import { useState } from 'react'
import { colorOf } from '../services/highlights.js'
import { newId } from '../db/db.js'

export function PinDots({ pins, active, draft, colorFor, onPick }) {
  return (
    <>
      {pins.map(p => (
        <button key={p.id} className={`map-pin ${active === p.id ? 'active' : ''}`} style={{ left: `calc(var(--x) + var(--w) * ${p.x})`, top: `calc(var(--y) + var(--h) * ${p.y})`, '--pin': colorFor(p) }}
          onClick={e => { e.stopPropagation(); onPick(p) }} aria-label={`Stecknadel ${p.label}`}><i /><span>{p.label}</span></button>
      ))}
      {draft && <span className="map-pin active" style={{ left: `calc(var(--x) + var(--w) * ${draft.x})`, top: `calc(var(--y) + var(--h) * ${draft.y})`, '--pin': '#e0457b' }}><i /></span>}
    </>
  )
}

// Neue Stecknadel benennen: bekannten Ort/Person wählen oder frei beschriften
export function PinForm({ point, targets, here, onSave, onCancel }) {
  const [label, setLabel] = useState('')
  const groups = targets.filter(g => g.cat.group).sort((a, b) => (b.cat.id === 'places') - (a.cat.id === 'places'))
  const save = extra => onSave({ id: newId(), x: point.x, y: point.y, ...extra })
  return (
    <div className="pin-form">
      <form onSubmit={e => { e.preventDefault(); if (label.trim()) save({ label: label.trim(), ...(here?.cfi ? { cfi: here.cfi, chapter: here.chapter } : {}) }) }}>
        <input className="input" value={label} onChange={e => setLabel(e.target.value)} placeholder="Name, z. B. Hafen" aria-label="Name der Stecknadel" />
        <button className="btn" disabled={!label.trim()}>Setzen</button>
        <button type="button" className="btn" onClick={onCancel}>Abbrechen</button>
      </form>
      {here?.cfi && <p className="small">Ein eigener Name führt später zu der Seite, auf der du gerade bist{here.chapter ? ` (${here.chapter})` : ''}.</p>}
      {groups.length > 0 && <p className="small">Oder etwas wählen, das du markiert und noch nicht gesetzt hast:</p>}
      <div className="hl-chips wrap">
        {groups.flatMap(({ cat, items }) => items.map(t => (
          <button key={cat.id + t.key} className="hl-chip" onClick={() => save({ label: t.label, link: { catId: t.catId, key: t.key, label: t.label }, ...(t.cfi ? { cfi: t.cfi, chapter: t.chapter } : {}) })}>
            <span className="hl-dot" style={{ background: colorOf(cat.color).chip }} />{t.label}
          </button>
        )))}
      </div>
    </div>
  )
}

export function PinInfo({ pin, onGoTo, onEntity, onRemove, onClose }) {
  return (
    <div className="pin-info">
      <b>{pin.label}</b>
      {pin.chapter && <span className="small">{pin.chapter}</span>}
      <div className="img-viewer-actions">
        {onGoTo && pin.cfi && <button className="btn" onClick={() => onGoTo(pin.cfi)}>Zur Textstelle</button>}
        {onEntity && pin.link && <button className="btn" onClick={() => onEntity(pin.link.catId, pin.link.label)}>Übersicht</button>}
        {onRemove && <button className="btn" onClick={onRemove}>Entfernen</button>}
        <button className="btn" onClick={onClose}>Schließen</button>
      </div>
    </div>
  )
}

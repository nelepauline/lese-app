// Bild im Vollbild ansehen. Zuerst nur das Bild – die Werkzeuge kommen
// erst nach „Bearbeiten“ (bzw. „Speichern“ bei einem Bild aus dem Buch).
import { useEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import ZoomImage from './ZoomImage.jsx'
import { listImages } from '../services/bookImages.js'

const asDataUrl = blob => new Promise((res, rej) => {
  const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob)
})

// tools: Knöpfe und Felder, nur sichtbar beim Bearbeiten · children: immer sichtbar (z. B. Kartenauswahl)
export default function ImageViewer({ image, url, onClose, onRename, onDelete, onSave, tools, onEdit, overlay, placing, onPoint, children }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(image.name)
  const [failed, setFailed] = useState(0)        // 1 = zweiter Versuch, 2 = geht nicht
  const [spare, setSpare] = useState(null)
  const zoom = useRef()
  useEffect(() => { setName(image.name) }, [image.name])
  const toggle = on => { setEditing(on); onEdit?.(on) }

  useEffect(() => {
    const onKey = e => e.key === 'Escape' && onClose()
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onClose])

  // iPad verliert manchmal die Adresse eines Bildes → Bild frisch aus dem Speicher holen
  async function retry() {
    if (failed) { setFailed(2); return }
    setFailed(1)
    try {
      const fresh = image.id ? (await listImages(image.bookId)).find(i => i.id === image.id) : image
      setSpare(await asDataUrl(fresh.blob))
    } catch { setFailed(2) }
  }
  const rename = () => { if (name.trim() && name.trim() !== image.name) onRename(name.trim()) }
  const canEdit = onSave || onRename || onDelete || tools

  return (
    <div className="img-viewer" role="dialog" aria-label={image.name}>
      <header className="img-viewer-bar">
        <button className="icon-btn" onClick={onClose} aria-label="Schließen"><Icon name="close" /></button>
        {editing && onRename
          ? <input className="input img-viewer-name" value={name} aria-label="Name des Bildes" onChange={e => setName(e.target.value)} onBlur={rename} onKeyDown={e => e.key === 'Enter' && e.target.blur()} />
          : <span className="img-viewer-name">{image.fromBook ? `${image.name} (${image.fromBook.title})` : image.name}</span>}
        {canEdit ? <button className={`btn small ${editing ? 'active' : ''}`} aria-pressed={editing} onClick={() => toggle(!editing)}>{editing ? 'Fertig' : onSave ? 'Speichern' : 'Bearbeiten'}</button>
          : <span className="img-viewer-gap" />}
      </header>
      {failed === 2 ? <p className="img-failed">Das Bild lässt sich gerade nicht laden. Schließ es und öffne es noch einmal.</p>
        : <ZoomImage ref={zoom} url={spare ?? url} alt={image.name} overlay={overlay} placing={placing} onPoint={onPoint} onError={retry} />}
      {editing && tools}
      {editing && (onSave || onDelete) && (
        <div className="img-viewer-actions">
          {onSave && <button className="btn" onClick={() => onSave()}>Bild speichern</button>}
          {onSave && <button className="btn" onClick={() => onSave('map')}><Icon name="map" size={18} /> Als Karte speichern</button>}
          {onDelete && <button className="btn" onClick={onDelete}><Icon name="trash" size={18} /> Löschen</button>}
        </div>
      )}
      {children}
      <div className="img-viewer-zoom">
        <button className="icon-btn" onClick={() => zoom.current?.zoomBy(1 / 1.6)} aria-label="Verkleinern">−</button>
        <button className="btn small" onClick={() => zoom.current?.reset()}>Ganzes Bild</button>
        <button className="icon-btn" onClick={() => zoom.current?.zoomBy(1.6)} aria-label="Vergrößern">+</button>
      </div>
    </div>
  )
}

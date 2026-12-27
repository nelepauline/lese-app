// Bild im Vollbild ansehen – mit Zoom (zwei Finger, Doppeltippen oder +/−).
import { useEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'

const MIN = 1, MAX = 10

// onSave(kind): Bild aus dem Buch, noch nicht gespeichert → Knöpfe zum Speichern
export default function ImageViewer({ image, url, onClose, onRename, onDelete, onSave, isMap, onToggleMap, onGoTo, picker, extra, overlay, onPoint, children }) {
  const [linking, setLinking] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(image.name)
  const box = useRef()
  const pinch = useRef(null)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom

  useEffect(() => {
    const onKey = e => e.key === 'Escape' && onClose()
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onClose])

  // Zoomen und dabei die Bildmitte (bzw. den Punkt unter den Fingern) festhalten
  function zoomTo(z, cx, cy) {
    const el = box.current
    if (!el) return
    z = Math.min(MAX, Math.max(MIN, z))
    const old = zoomRef.current
    const rect = el.getBoundingClientRect()
    const px = (cx ?? rect.left + rect.width / 2) - rect.left
    const py = (cy ?? rect.top + rect.height / 2) - rect.top
    const fx = (el.scrollLeft + px) / old, fy = (el.scrollTop + py) / old
    setZoom(z)
    requestAnimationFrame(() => {
      el.scrollLeft = fx * z - px
      el.scrollTop = fy * z - py
    })
  }

  // Zweimal tippen = näher heran bzw. zurück (Safari meldet am Touchscreen kein „dblclick“)
  const tap = useRef({ t: 0 })
  function onTap(e) {
    if (onPoint) {
      const r = e.currentTarget.firstElementChild.getBoundingClientRect()
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height
      if (x >= 0 && x <= 1 && y >= 0 && y <= 1) onPoint({ x, y })
      return
    }
    const last = tap.current
    tap.current = { t: e.timeStamp, x: e.clientX, y: e.clientY }
    if (e.timeStamp - last.t < 350 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 40) {
      tap.current = { t: 0 }
      zoomTo(zoom > 1.5 ? 1 : 2.5, e.clientX, e.clientY)
    }
  }

  // Zwei-Finger-Zoom (Safari braucht dafür nicht-passive Listener)
  useEffect(() => {
    const el = box.current
    const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    const mid = t => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2]
    const start = e => { if (e.touches.length === 2) pinch.current = { d: dist(e.touches), z: zoomRef.current } }
    const move = e => {
      if (e.touches.length !== 2 || !pinch.current) return
      e.preventDefault()
      const [cx, cy] = mid(e.touches)
      zoomTo(pinch.current.z * dist(e.touches) / pinch.current.d, cx, cy)
    }
    const end = e => { if (e.touches.length < 2) pinch.current = null }
    const gesture = e => e.preventDefault() // Safari: Seitenzoom verhindern
    // Trackpad: zwei Finger auseinander (kommt als Strg + Mausrad an)
    const wheel = e => { if (e.ctrlKey) { e.preventDefault(); zoomTo(zoomRef.current * Math.exp(-e.deltaY / 100), e.clientX, e.clientY) } }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', end)
    el.addEventListener('gesturestart', gesture)
    return () => {
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('gesturestart', gesture)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="img-viewer" role="dialog" aria-label={image.name}>
      <header className="img-viewer-bar">
        <button className="icon-btn" onClick={onClose} aria-label="Schließen"><Icon name="close" /></button>
        {!onRename ? <span className="img-viewer-name">{image.fromBook ? `${image.name} (${image.fromBook.title})` : image.name}</span> : editing ? (
          <form className="img-viewer-name" onSubmit={e => { e.preventDefault(); onRename(name); setEditing(false) }}>
            <input className="input" value={name} autoFocus onChange={e => setName(e.target.value)}
              onBlur={() => { onRename(name); setEditing(false) }} />
          </form>
        ) : (
          <button className="img-viewer-name" onClick={() => setEditing(true)} title="Umbenennen">{image.name}</button>
        )}
        {onDelete ? <button className="icon-btn" onClick={onDelete} aria-label="Bild löschen"><Icon name="trash" /></button> : <span className="img-viewer-gap" />}
      </header>
      <div className="img-viewer-box" ref={box} onClick={onTap}>
        <div className={`img-canvas ${onPoint ? 'placing' : ''}`} style={{ width: `${zoom * 100}%` }}>
          <img src={url} alt={image.name} draggable="false" />
          {overlay}
        </div>
      </div>
      {linking && picker && <div className="img-viewer-links">{picker}</div>}
      {children}
      {onSave && (
        <div className="img-viewer-actions">
          <button className="btn" onClick={() => onSave()}>Bild speichern</button>
          <button className="btn" onClick={() => onSave('map')}><Icon name="map" size={18} /> Als Karte speichern</button>
        </div>
      )}
      {(onToggleMap || picker || onGoTo || extra) && (
        <div className="img-viewer-actions">
          {onToggleMap && <button className={`btn ${isMap ? 'active' : ''}`} aria-pressed={!!isMap} onClick={onToggleMap}><Icon name="map" size={18} /> {isMap ? 'Ist eine Karte ✓' : 'Als Karte merken'}</button>}
          {picker && <button className={`btn ${linking ? 'active' : ''}`} aria-expanded={linking} onClick={() => setLinking(l => !l)}><Icon name="link" size={18} /> Zuordnen{image.links?.length ? ` (${image.links.length})` : ''}</button>}
          {extra}
          {onGoTo && <button className="btn" onClick={onGoTo}>Zur Stelle im Buch</button>}
        </div>
      )}
      <div className="img-viewer-zoom">
        <button className="icon-btn" onClick={() => zoomTo(zoom / 1.5)} disabled={zoom <= MIN} aria-label="Verkleinern">−</button>
        <span>{Math.round(zoom * 100)} %</span>
        <button className="icon-btn" onClick={() => zoomTo(zoom * 1.5)} disabled={zoom >= MAX} aria-label="Vergrößern">+</button>
      </div>
    </div>
  )
}

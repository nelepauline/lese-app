// Bilder mit Personen, Orten oder Lore verbinden – und kleine Vorschau-Reihen.
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { colorOf, groupKey } from '../services/highlights.js'
import { cleanName, isTerm } from './mentions.js'
import { isLinked, toggleLink, updateImage, renameImage, removeImage } from '../services/bookImages.js'
import ImageViewer from './ImageViewer.jsx'
import Icon from '../components/Icon.jsx'
import { PinDots, PinForm, PinInfo } from './Pins.jsx'

// Vom Reader: { here() → { cfi, chapter }, goTo(cfi), openEntity(catId, name) } – außerhalb des Buchs null
export const BookContext = createContext(null)

// Adressen für Bilder. Jede bleibt gültig, solange das Bild gebraucht wird.
// Der Inhalt wird vorher kopiert: Safari liest Bilder direkt aus der Datenbank manchmal nicht.
export function useBlobUrls(images) {
  const [urls, setUrls] = useState(() => new Map())
  const made = useRef(new Map())
  const key = images.map(i => i.id).join('|')
  useEffect(() => {
    let alive = true
    const ids = new Set(images.map(i => i.id))
    Promise.all(images.filter(i => !made.current.has(i.id) && i.blob).map(async i => {
      let blob = i.blob
      try { blob = new Blob([await i.blob.arrayBuffer()], { type: i.blob.type || 'image/jpeg' }) } catch { /* dann das Original */ }
      if (alive && !made.current.has(i.id)) made.current.set(i.id, URL.createObjectURL(blob))
    })).then(() => {
      if (!alive) return
      setUrls(new Map([...made.current].filter(([id]) => ids.has(id))))
      for (const [id, u] of made.current) if (!ids.has(id)) { URL.revokeObjectURL(u); made.current.delete(id) }
    })
    return () => { alive = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { made.current.forEach(u => URL.revokeObjectURL(u)); made.current = new Map() }, [])
  return urls
}

// Womit man ein Bild verbinden kann: jede markierte Person, jeder Ort, jede andere Markierung
export function linkTargets(highlights, categories) {
  return categories.map(cat => {
    const seen = new Map()
    for (const h of highlights) {
      if (h.catId !== cat.id || !h.text?.trim()) continue
      const term = isTerm(h, cat)
      const label = term ? cleanName(h.text) : h.text.trim().slice(0, 80)
      const key = term ? groupKey(label) : h.id
      if (key && !seen.has(key)) seen.set(key, { catId: cat.id, key, label, cfi: h.cfi, chapter: h.chapter })
    }
    return { cat, items: [...seen.values()].sort((a, b) => a.label.localeCompare(b.label, 'de')) }
  }).filter(g => g.items.length)
}

// Bilder einer Person / eines Orts / eines Lore-Begriffs (auch über eine Stecknadel)
export const entityImages = (images, e) => images.filter(i => isLinked(i, e.catId, e.key)
  || i.pins?.some(p => p.link?.catId === e.catId && p.link.key === e.key)
  || e.highlights.some(h => isLinked(i, e.catId, h.id)))
export const portraitOf = (images, e) => {
  const list = entityImages(images, e).filter(i => i.kind !== 'map')
  return list.find(i => i.id === e.portrait) ?? list[0] ?? null
}

// Rundes Bild; ohne Bild der Anfangsbuchstabe
export const Avatar = ({ e, url, size = 40 }) => url
  ? <img className="avatar" style={{ width: size, height: size }} src={url} alt="" />
  : <span className="avatar" style={{ width: size, height: size, fontSize: size * .42, background: colorOf(e.cat.color).mark }}>{e.label[0]}</span>
export function usePortraits(images, entities) {
  const pics = entities.map(e => [e.id, portraitOf(images, e)]).filter(([, p]) => p)
  const urls = useBlobUrls([...new Map(pics.map(([, p]) => [p.id, p])).values()])
  return new Map(pics.map(([id, p]) => [id, urls.get(p.id)]))
}

export function LinkPicker({ image, targets, onToggle }) {
  if (!targets.length) return <p className="small">Markiere zuerst im Text eine Person, einen Ort oder ein Stück Lore. Dann kannst du das Bild hier zuordnen.</p>
  return (
    <div className="link-picker">
      {targets.map(({ cat, items }) => (
        <div key={cat.id}>
          <span className="small link-cat">{cat.name}</span>
          <div className="hl-chips wrap">
            {items.map(t => (
              <button key={t.key} className={`hl-chip ${isLinked(image, t.catId, t.key) ? 'active' : ''}`} aria-pressed={isLinked(image, t.catId, t.key)} onClick={() => onToggle({ catId: t.catId, key: t.key, label: t.label })}>
                <span className="hl-dot" style={{ background: colorOf(cat.color).chip }} />{t.label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

// Gespeichertes Bild im Vollbild. Werkzeuge erst nach „Bearbeiten“.
export function SavedImageViewer({ image, images, url, targets, onChanged, onClose, onGoTo }) {
  const readOnly = !!image.fromBook
  const book = useContext(BookContext)
  const [open, setOpen] = useState(null)        // 'link' | 'scene' | 'pin' | null
  const [draft, setDraft] = useState(null)      // angetippter Punkt der neuen Stecknadel
  const [active, setActive] = useState(null)
  const [editing, setEditing] = useState(false)
  const pins = image.pins ?? []
  const pin = pins.find(p => p.id === active)
  const colorFor = p => colorOf(targets?.find(g => g.cat.id === p.link?.catId)?.cat.color ?? (p.link?.catId === 'places' ? 'sky' : 'rose')).chip
  const isMap = image.kind === 'map'
  const change = async p => onChanged(await p)
  const show = what => { setOpen(o => o === what ? null : what); setDraft(null); setActive(null) }
  const placing = editing && open === 'pin'
  const Tool = ({ id, icon, on, children }) => <button className={`btn ${open === id || on ? 'active' : ''}`} aria-expanded={open === id} onClick={() => show(id)}><Icon name={icon} size={18} /> {children}</button>
  // schon gesetzte Orte nicht noch einmal anbieten
  const free = (targets ?? []).map(g => ({ ...g, items: g.items.filter(t => !pins.some(p => p.link?.catId === t.catId && p.link.key === t.key)) })).filter(g => g.items.length)

  return (
    <ImageViewer image={image} url={url} onClose={onClose}
      onEdit={on => { setEditing(on); setOpen(null); setDraft(null); setActive(null) }}
      onRename={readOnly ? undefined : name => change(renameImage(image, name))}
      onDelete={readOnly ? undefined : async () => {
        if (!confirm(`„${image.name}“ löschen?`)) return
        await removeImage(image); onChanged(null)
      }}
      overlay={isMap && <PinDots pins={pins} active={active} draft={draft} colorFor={colorFor} onPick={p => { setActive(p.id); setDraft(null); setOpen(null) }} />}
      placing={placing} onPoint={p => { setDraft(p); setActive(null) }}
      tools={readOnly ? undefined : (
        <>
          {open === 'link' && <div className="img-viewer-links"><LinkPicker image={image} targets={targets ?? []} onToggle={t => change(updateImage(image, { links: toggleLink(image, t) }))} /></div>}
          {open === 'scene' && book && <ScenePicker image={image} chapters={book.chapters} onChange={scene => change(updateImage(image, { scene, sceneSeen: !!scene && !book.locked({ ...image, scene, sceneSeen: false }) }))} />}
          {placing && (
            <div className="img-viewer-links">
              {!draft ? <p className="pin-hint">Tippe auf die Stelle der Karte, an die die Stecknadel soll.</p>
                : <PinForm point={draft} targets={free} here={book?.here()} onCancel={() => { setDraft(null); setOpen(null) }}
                    onSave={p => { setDraft(null); setOpen(null); change(updateImage(image, { pins: [...pins, p] })) }} />}
            </div>
          )}
          <div className="img-viewer-actions">
            {isMap && <Tool id="pin" icon="plus">Stecknadel</Tool>}
            {targets && <Tool id="link" icon="link">Zuordnen{image.links?.length ? ` (${image.links.length})` : ''}</Tool>}
            {book?.chapters.length > 0 && <Tool id="scene" icon="list">{image.scene ? image.scene.label : 'Kapitel'}</Tool>}
            <button className={`btn ${isMap ? 'active' : ''}`} aria-pressed={isMap} onClick={() => change(updateImage(image, { kind: isMap ? '' : 'map' }))}><Icon name="map" size={18} /> {isMap ? 'Ist eine Karte ✓' : 'Als Karte merken'}</button>
            {onGoTo && image.from?.cfi && <button className="btn" onClick={() => onGoTo(image.from.cfi)}>Zur Stelle im Buch</button>}
          </div>
        </>
      )}>
      {pin && (
        <div className="img-viewer-links">
          <PinInfo pin={pin} onClose={() => setActive(null)}
            onGoTo={book && !readOnly ? cfi => { onClose(); book.goTo(cfi) } : undefined}
            onEntity={book ? (c, l) => { onClose(); book.openEntity(c, l) } : undefined}
            onRemove={readOnly || !editing ? undefined : () => { setActive(null); change(updateImage(image, { pins: pins.filter(x => x.id !== pin.id) })) }} />
        </div>
      )}
      {!editing && images}
    </ImageViewer>
  )
}

// Zu welchem Kapitel gehört die Szene auf dem Bild? Vorher bleibt es verdeckt.
function ScenePicker({ image, chapters, onChange }) {
  const s = image.scene
  const pick = (i, after) => {
    const c = chapters[i]
    onChange(c ? { index: c.index, next: chapters.find(x => x.index > c.index)?.index ?? null, label: c.label, pos: i, after } : null)
  }
  return (
    <div className="img-viewer-links scene-picker">
      <label>Szene aus
        <select className="input" value={s?.pos ?? ''} onChange={e => pick(e.target.value === '' ? -1 : +e.target.value, s?.after ?? true)}>
          <option value="">keinem bestimmten Kapitel</option>
          {chapters.map((c, i) => <option key={i} value={i}>{c.label}</option>)}
        </select>
      </label>
      {s && (
        <div className="hl-chips wrap">
          <button className={`hl-chip ${s.after ? 'active' : ''}`} aria-pressed={s.after} onClick={() => pick(s.pos, true)}>Erst nach dem Kapitel zeigen</button>
          <button className={`hl-chip ${s.after ? '' : 'active'}`} aria-pressed={!s.after} onClick={() => pick(s.pos, false)}>Schon ab Kapitelanfang</button>
        </div>
      )}
      <p className="small">{s ? 'Bis dahin ist das Bild überall verdeckt. Danach zeigt die App es dir beim Lesen.' : 'Wähle ein Kapitel, damit das Bild nichts verrät.'}</p>
    </div>
  )
}
// Lesestand weit genug? place: { index, fraction }
export function sceneReached(img, place) {
  const s = img.scene
  if (!s) return true
  if (!place) return false
  if (!s.after) return place.index >= s.index
  return s.next != null ? place.index >= s.next : place.fraction >= 0.98
}

// Kleine Vorschaubilder; antippen = Vollbild
export function ImageStrip({ images, targets, onChanged }) {
  const urls = useBlobUrls(images)
  const [open, setOpen] = useState(null)
  const cur = images.find(i => i.id === open)
  if (!images.length) return null
  return (
    <>
      <div className="img-strip">
        {images.map(i => <button key={i.id} onClick={() => setOpen(i.id)} aria-label={`Bild „${i.name}“ ansehen`}><img src={urls.get(i.id)} alt="" /></button>)}
      </div>
      {cur && <SavedImageViewer image={cur} url={urls.get(cur.id)} targets={targets} onClose={() => setOpen(null)}
        onChanged={n => { if (!n) setOpen(null); onChanged?.() }} />}
    </>
  )
}

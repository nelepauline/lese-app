// Bilder mit Personen, Orten oder Lore verbinden – und kleine Vorschau-Reihen.
import { createContext, useContext, useEffect, useState } from 'react'
import { colorOf, groupKey } from '../services/highlights.js'
import { cleanName } from './mentions.js'
import { isLinked, toggleLink, updateImage, renameImage, removeImage } from '../services/bookImages.js'
import ImageViewer from './ImageViewer.jsx'
import Icon from '../components/Icon.jsx'
import { PinDots, PinForm, PinInfo } from './Pins.jsx'

// Vom Reader: { here() → { cfi, chapter }, goTo(cfi), openEntity(catId, name) } – außerhalb des Buchs null
export const BookContext = createContext(null)

export function useBlobUrls(images) {
  const [urls, setUrls] = useState(() => new Map())
  const key = images.map(i => i.id).join('|')
  useEffect(() => {
    const made = new Map(images.map(i => [i.id, URL.createObjectURL(i.blob)]))
    setUrls(made)
    return () => made.forEach(u => URL.revokeObjectURL(u))
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return urls
}

// Womit man ein Bild verbinden kann: jede markierte Person, jeder Ort, jede andere Markierung
export function linkTargets(highlights, categories) {
  return categories.map(cat => {
    const seen = new Map()
    for (const h of highlights) {
      if (h.catId !== cat.id || !h.text?.trim()) continue
      const label = cat.group ? cleanName(h.text) : h.text.trim().slice(0, 80)
      const key = cat.group ? groupKey(label) : h.id
      if (key && !seen.has(key)) seen.set(key, { catId: cat.id, key, label, cfi: h.cfi, chapter: h.chapter })
    }
    return { cat, items: [...seen.values()].sort((a, b) => a.label.localeCompare(b.label, 'de')) }
  }).filter(g => g.items.length)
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

// Gespeichertes Bild im Vollbild, mit Umbenennen, „Karte“ und Zuordnen
export function SavedImageViewer({ image, images, url, targets, onChanged, onClose, onGoTo }) {
  const readOnly = !!image.fromBook
  const book = useContext(BookContext)
  const [placing, setPlacing] = useState(false)
  const [draft, setDraft] = useState(null)      // angetippter Punkt der neuen Stecknadel
  const [active, setActive] = useState(null)
  const pins = image.pins ?? []
  const pin = pins.find(p => p.id === active)
  const colorFor = p => colorOf(targets?.find(g => g.cat.id === p.link?.catId)?.cat.color ?? (p.link?.catId === 'places' ? 'sky' : 'rose')).chip
  const isMap = image.kind === 'map'
  const [sceneOpen, setSceneOpen] = useState(false)
  const change = async p => onChanged(await p)
  return (
    <ImageViewer image={image} url={url} onClose={onClose}
      onRename={readOnly ? undefined : name => change(renameImage(image, name))}
      onDelete={readOnly ? undefined : async () => {
        if (!confirm(`„${image.name}“ löschen?`)) return
        await removeImage(image); onChanged(null)
      }}
      isMap={isMap}
      overlay={isMap && <PinDots pins={pins} active={active} draft={draft} colorFor={colorFor} onPick={p => { setActive(p.id); setDraft(null); setPlacing(false) }} />}
      onPoint={placing ? p => { setDraft(p); setActive(null) } : undefined}
      extra={!readOnly && <>{book?.chapters.length > 0 && <button className={`btn ${sceneOpen ? 'active' : ''}`} aria-expanded={sceneOpen} onClick={() => setSceneOpen(x => !x)}><Icon name="list" size={18} /> {image.scene ? image.scene.label : 'Kapitel'}</button>}{isMap && <button className={`btn ${placing ? 'active' : ''}`} aria-pressed={placing} onClick={() => { setPlacing(x => !x); setDraft(null); setActive(null) }}><Icon name="plus" size={18} /> Stecknadel</button>}</>}
      onToggleMap={readOnly ? undefined : () => change(updateImage(image, { kind: image.kind === 'map' ? '' : 'map' }))}
      onGoTo={onGoTo && image.from?.cfi && !readOnly ? () => onGoTo(image.from.cfi) : undefined}
      picker={readOnly || !targets ? undefined : <LinkPicker image={image} targets={targets} onToggle={t => change(updateImage(image, { links: toggleLink(image, t) }))} />}>
      {sceneOpen && book && <ScenePicker image={image} chapters={book.chapters} onChange={scene => change(updateImage(image, { scene, sceneSeen: !!scene && !book.locked({ ...image, scene, sceneSeen: false }) }))} />}
      {(placing || pin) && (
        <div className="img-viewer-links">
          {placing && !draft && <p className="pin-hint">Tippe auf die Stelle der Karte, an die die Stecknadel soll.</p>}
          {placing && draft && <PinForm point={draft} targets={targets ?? []} here={book?.here()} onCancel={() => { setDraft(null); setPlacing(false) }}
            onSave={p => { setDraft(null); setPlacing(false); change(updateImage(image, { pins: [...pins, p] })) }} />}
          {pin && !placing && <PinInfo pin={pin} onClose={() => setActive(null)}
            onGoTo={book && !readOnly ? cfi => { onClose(); book.goTo(cfi) } : undefined}
            onEntity={book ? (c, l) => { onClose(); book.openEntity(c, l) } : undefined}
            onRemove={readOnly ? undefined : () => { setActive(null); change(updateImage(image, { pins: pins.filter(x => x.id !== pin.id) })) }} />}
        </div>
      )}
      {images}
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

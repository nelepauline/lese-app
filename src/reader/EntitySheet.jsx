// Übersicht zu einer Person oder einem Ort: Bilder, eigene Notizen und alle
// Erwähnungen mit Kapitel und Satz – nur bis zum Lesestand, keine Spoiler.
// Bei Reihen kommen die früheren Bände dazu.
import { useEffect, useMemo, useRef, useState } from 'react'
import Sheet from '../components/Sheet.jsx'
import { colorOf, updateHighlight, reactionEmoji } from '../services/highlights.js'
import { addImage, isLinked } from '../services/bookImages.js'
import { ImageStrip } from './ImageLinks.jsx'
import Relations from './Relations.jsx'
import { openEarlier } from './mentions.js'
import { bandLabel } from '../services/bookMeta.js'
import { isMissingFile } from '../services/importer.js'

export default function EntitySheet({ entity, book, index, limit, earlier, images, targets, entities, onOpen, onGoTo, onChanged, onImages, onClose }) {
  const [chapters, setChapters] = useState(null)
  const [older, setOlder] = useState([])       // [{ book, chapters | null, state }]
  const color = colorOf(entity.cat.color)
  const names = [...entity.names].join('|')
  const file = useRef()

  useEffect(() => {
    let alive = true
    setChapters(null)
    ;(async () => {
      const found = await index.find(entity, limit, () => alive)
      if (!alive) return
      setChapters(found ?? [])
      // frühere Bände nacheinander durchsuchen
      const list = [...earlier.books].reverse()
      setOlder(list.map(b => ({ book: b, state: isMissingFile(b) || b.fileStored === false ? 'missing' : 'wait' })))
      for (const b of list) {
        if (isMissingFile(b) || b.fileStored === false) continue
        let res = null
        try { earlier.index[b.id] ??= await openEarlier(b); res = await earlier.index[b.id]?.find(entity, null, () => alive) } catch (err) { console.warn(err) }
        if (!alive) return
        setOlder(o => o.map(x => x.book.id === b.id ? { ...x, chapters: res ?? [], state: res ? 'done' : 'missing' } : x))
      }
    })().catch(err => { console.warn(err); if (alive) setChapters([]) })
    return () => { alive = false }
  }, [entity.id, names]) // eslint-disable-line react-hooks/exhaustive-deps

  const pics = useMemo(() => images.filter(i => isLinked(i, entity.catId, entity.key) || i.pins?.some(p => p.link?.catId === entity.catId && p.link.key === entity.key)), [images, entity.catId, entity.key])
  const own = entity.highlights.filter(h => h.bookId === book.id)
  const notes = entity.highlights.filter(h => h.note || h.reaction)
  const count = chapters?.reduce((n, c) => n + c.items.length, 0) ?? 0

  async function addAlias() {
    const h = own[0] ?? entity.highlights[0]
    const v = prompt(`Unter welchen anderen Namen kommt „${entity.label}“ noch vor? Mehrere mit Komma trennen.`, entity.aliases.join(', '))
    if (v == null || !h) return
    const { fromBook: _f, ...plain } = h
    onChanged(await updateHighlight(plain, { aliases: v.split(',').map(x => x.trim()).filter(Boolean) }))
  }
  async function addPics(e) {
    const files = [...e.target.files].filter(f => f.type.startsWith('image/'))
    e.target.value = ''
    for (const f of files) await addImage(book.id, f, { name: entity.label, links: [{ catId: entity.catId, key: entity.key, label: entity.label }] })
    if (files.length) onImages()
  }

  return (
    <Sheet title={entity.label} onClose={onClose}>
      <div className="entity">
        <p className="entity-head">
          <span className="hl-dot" style={{ background: color.chip }} /> {entity.cat.name}
          {entity.aliases.length > 0 && <span className="muted"> · auch: {entity.aliases.join(', ')}</span>}
        </p>
        <ImageStrip images={pics} targets={targets} onChanged={onImages} />
        <div className="entity-actions">
          <button className="btn small" onClick={() => file.current.click()}>+ Bild</button>
          <button className="btn small" onClick={addAlias}>Andere Namen …</button>
          <input ref={file} type="file" accept="image/*" multiple hidden onChange={addPics} />
        </div>

        {notes.length > 0 && (
          <section>
            <h3>Deine Notizen</h3>
            {notes.map(h => (
              <p key={h.id} className="entity-note">
                {h.reaction && <span>{reactionEmoji(h.reaction)} </span>}{h.note}
                <span className="muted small"> {[h.fromBook && (bandLabel(h.fromBook) || h.fromBook.title), h.chapter].filter(Boolean).join(' · ')}</span>
              </p>
            ))}
          </section>
        )}

        <Relations entity={entity} entities={entities} bookId={book.id} onChanged={onChanged} onOpen={onOpen} />

        <section>
          <h3>In diesem Buch {chapters && <span className="muted">bis zu deiner Stelle: {count}×</span>}</h3>
          {!chapters ? <p className="muted small">Suche im Text …</p>
            : <Chapters chapters={chapters} color={color} openLast onPick={async it => onGoTo(await index.cfiOf(null, it))} />}
          {chapters && !count && <p className="muted small">Bis hierhin noch nicht vorgekommen.</p>}
        </section>

        {older.map(o => (
          <section key={o.book.id}>
            <h3>{[bandLabel(o.book), o.book.title].filter(Boolean).join(': ')} {o.state === 'done' && <span className="muted">{o.chapters.reduce((n, c) => n + c.items.length, 0)}×</span>}</h3>
            {o.state === 'wait' && <p className="muted small">Wird durchsucht …</p>}
            {o.state === 'missing' && <p className="muted small">Das Buch ist auf diesem Gerät nicht geladen – deshalb siehst du hier nur deine eigenen Notizen.</p>}
            {o.state === 'done' && (o.chapters.length ? <Chapters chapters={o.chapters} color={color} /> : <p className="muted small">Kommt dort nicht vor.</p>)}
          </section>
        ))}
      </div>
    </Sheet>
  )
}

function Chapters({ chapters, color, onPick, openLast }) {
  return chapters.map((c, i) => <Chapter key={i} c={c} color={color} onPick={onPick} open={openLast && i === chapters.length - 1} />)
}
const STEP = 15
function Chapter({ c, color, onPick, open: start }) {
  const [open, setOpen] = useState(!!start)
  const [max, setMax] = useState(STEP)
  return (
    <div className="entity-chapter">
      <button className="nb-group-head" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <b>{c.label}</b><span className="muted small">{c.items.length}×</span><span className="muted nb-chevron">{open ? '▾' : '▸'}</span>
      </button>
      {open && c.items.slice(0, max).map((it, i) => {
        const text = <>{it.pre}<mark style={{ background: color.mark + '99' }}>{it.match}</mark>{it.post}</>
        return onPick ? <button key={i} className="entity-hit" onClick={() => onPick(it)}>{text}</button> : <p key={i} className="entity-hit">{text}</p>
      })}
      {open && c.items.length > max && <button className="btn small entity-more" onClick={() => setMax(m => m + 50)}>Weitere {c.items.length - max} zeigen</button>}
    </div>
  )
}

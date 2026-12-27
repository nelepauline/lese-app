// Karte im Wissensbuch: Bild, Gruppen, eigene Notizen, Verbindungen und alle
// Erwähnungen mit Kapitel und Satz – nur bis zum Lesestand, keine Spoiler.
// Bei Reihen kommen die früheren Bände dazu. Ohne offenes Buch (Hörbuch,
// „Gelesen“) fehlt index – dann gibt es statt der Suche nur die eigenen Markierungen.
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import Sheet from '../components/Sheet.jsx'
import Icon from '../components/Icon.jsx'
import { colorOf, reactionEmoji } from '../services/highlights.js'
import { addImage } from '../services/bookImages.js'
import { Avatar, BookContext, ImageStrip, entityImages, portraitOf, usePortraits } from './ImageLinks.jsx'
import Relations from './Relations.jsx'
import { addGroup, addNote, groupsOf, leaveGroup, removeNote, setAliases, setPortrait } from './knowledge.js'
import { openEarlier } from './mentions.js'
import { bandLabel } from '../services/bookMeta.js'
import { isMissingFile } from '../services/importer.js'

const NONE = { books: [], index: {} }
export default function EntitySheet({ entity, bookId, index, limit, earlier = NONE, images, targets, entities, onOpen, onGoTo, onEdit, onChanged, onImages, onClose }) {
  const [chapters, setChapters] = useState(null)
  const [older, setOlder] = useState([])       // [{ book, chapters | null, state }]
  const [near, setNear] = useState([])         // kommt oft zusammen vor mit
  const [text, setText] = useState('')
  const color = colorOf(entity.cat.color)
  const names = [...entity.names].join('|')
  const file = useRef()
  const reader = useContext(BookContext)

  useEffect(() => {
    let alive = true
    setChapters(null)
    if (index) (async () => {
      const found = await index.find(entity, limit, () => alive)
      if (!alive) return
      setChapters(found ?? [])
      const together = await index.together(entity, entities, limit, () => alive)
      if (!alive) return
      setNear(together ?? [])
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

  const pics = useMemo(() => entityImages(images, entity), [images, entity])
  const portraits = usePortraits(images, entities)
  const faces = pics.filter(i => i.kind !== 'map')
  const face = portraitOf(images, entity)
  const own = entity.highlights.filter(h => h.bookId === bookId)
  const markNotes = entity.highlights.filter(h => h.note || h.reaction)
  const count = chapters?.reduce((n, c) => n + c.items.length, 0) ?? 0
  const before = older.reduce((n, o) => n + (o.chapters?.reduce((k, c) => k + c.items.length, 0) ?? 0), 0)
  const linked = new Set(entity.highlights.flatMap(h => (h.relations ?? []).map(r => `${r.to.catId}:${r.to.key}`)))
  const often = near.map(n => ({ ...n, e: entities.find(e => e.id === n.id) })).filter(n => n.e && !linked.has(n.id)).slice(0, 8)
  const freeGroups = groupsOf(entities.filter(e => e.catId === entity.catId)).filter(g => !entity.groups.includes(g))
  const from = x => [x.fromBook && (bandLabel(x.fromBook) || x.fromBook.title), x.chapter].filter(Boolean).join(' · ')

  function newGroup() {
    const v = prompt(`Zu welcher Gruppe gehört „${entity.label}“?`)?.trim()
    if (v) addGroup(entity, bookId, v, onChanged)
  }
  function editAliases() {
    const v = prompt(`Unter welchen anderen Namen kommt „${entity.label}“ noch vor? Mehrere mit Komma trennen.`, entity.aliases.join(', '))
    if (v != null) setAliases(entity, bookId, v.split(',').map(x => x.trim()).filter(Boolean), onChanged)
  }
  async function saveNote(e) {
    e.preventDefault()
    const t = text.trim()
    if (!t) return
    setText('')
    await addNote(entity, bookId, t, reader?.here(), onChanged)
  }
  // angefangene Notiz beim Schließen nicht verlieren
  const draft = useRef({})
  draft.current = { text, entity, here: reader?.here() }
  useEffect(() => () => { const d = draft.current; if (d.text.trim()) addNote(d.entity, bookId, d.text.trim(), d.here, onChanged) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function addPics(e) {
    const files = [...e.target.files].filter(f => f.type.startsWith('image/'))
    e.target.value = ''
    for (const f of files) await addImage(bookId, f, { name: entity.label, links: [{ catId: entity.catId, key: entity.key, label: entity.label }] })
    if (files.length) onImages()
  }

  return (
    <Sheet title={entity.label} wide onClose={onClose}>
      <div className="entity">
        <div className="entity-hero">
          <button className="entity-face" onClick={() => file.current.click()} aria-label="Bild hinzufügen">
            <Avatar e={entity} url={portraits.get(entity.id)} size={104} />
            {!face && <span className="entity-face-add"><Icon name="plus" size={16} /></span>}
          </button>
          <div>
            <p className="entity-head"><span className="hl-dot" style={{ background: color.chip }} /> {entity.cat.name}</p>
            {entity.aliases.length > 0 && <p className="muted small">auch: {entity.aliases.join(', ')}</p>}
            <div className="hl-chips wrap">
              {entity.groups.map(g => <button key={g} className="hl-chip active" onClick={() => leaveGroup(entity, g, onChanged)} aria-label={`Aus Gruppe „${g}“ nehmen`}>{g} <Icon name="close" size={12} /></button>)}
              {freeGroups.slice(0, 6).map(g => <button key={g} className="hl-chip" onClick={() => addGroup(entity, bookId, g, onChanged)}>+ {g}</button>)}
              <button className="hl-chip" onClick={newGroup}>+ Neue Gruppe</button>
            </div>
          </div>
          <input ref={file} type="file" accept="image/*" multiple hidden onChange={addPics} />
        </div>

        <section>
          <h3>Was du weißt</h3>
          {entity.notes.map(n => (
            <div key={n.id} className="entity-note">
              <p>{n.text}<small className="muted">{from({ ...n, fromBook: n.book ? { title: n.book } : n.h.fromBook })}</small></p>
              <button className="icon-btn small" onClick={() => { if (confirm('Diese Notiz löschen?')) removeNote(entity, n.id, onChanged) }} aria-label="Notiz löschen"><Icon name="close" size={14} /></button>
            </div>
          ))}
          {markNotes.map(h => (
            <div key={h.id} className="entity-note"><p>{h.reaction && `${reactionEmoji(h.reaction)} `}{h.note}{from(h) && <small className="muted">{from(h)}</small>}</p></div>
          ))}
          <form className="note-form" onSubmit={saveNote}>
            <textarea className="input" rows={2} value={text} onChange={e => setText(e.target.value)} placeholder={`Notiz zu ${entity.label} …`} aria-label={`Notiz zu ${entity.label}`} />
            {text.trim() && <button className="btn small btn-primary">Notiz speichern</button>}
          </form>
        </section>

        <Relations entity={entity} entities={entities} bookId={bookId} portraits={portraits} onChanged={onChanged} onOpen={onOpen} />
        {often.length > 0 && (
          <section>
            <h3>Kommt oft zusammen vor mit</h3>
            <div className="hl-chips wrap">
              {often.map(({ e }) => <button key={e.id} className="hl-chip" onClick={() => onOpen(e.id)}><Avatar e={e} url={portraits.get(e.id)} size={24} />{e.label}</button>)}
            </div>
          </section>
        )}

        <section>
          <h3>Bilder</h3>
          <ImageStrip images={pics} targets={targets} onChanged={onImages} />
          <div className="entity-actions">
            <button className="btn small" onClick={() => file.current.click()}>+ Bild</button>
            {faces.length > 1 && <button className="btn small" onClick={() => setPortrait(entity, bookId, faces[(faces.indexOf(face) + 1) % faces.length].id, onChanged)}>Anderes Hauptbild</button>}
          </div>
        </section>

        {index && (
          <details className="entity-more-info">
            <summary>Erwähnungen {chapters && <span className="muted">{count} bis zu deiner Stelle{before ? `, ${before} in früheren Bänden` : ''}</span>}</summary>
            {!chapters ? <p className="muted small">Suche im Text …</p>
              : <Chapters chapters={chapters} color={color} openLast onPick={async it => onGoTo(await index.cfiOf(null, it))} />}
            {chapters && !count && <p className="muted small">Bis hierhin noch nicht vorgekommen.</p>}
            {older.map(o => (
              <section key={o.book.id}>
                <h3>{[bandLabel(o.book), o.book.title].filter(Boolean).join(': ')}</h3>
                {o.state === 'wait' && <p className="muted small">Wird durchsucht …</p>}
                {o.state === 'missing' && <p className="muted small">Das Buch ist auf diesem Gerät nicht geladen.</p>}
                {o.state === 'done' && (o.chapters.length ? <Chapters chapters={o.chapters} color={color} /> : <p className="muted small">Kommt dort nicht vor.</p>)}
              </section>
            ))}
          </details>
        )}
        <details className="entity-more-info">
          <summary>Name und Markierungen ändern</summary>
          <button className="btn small" onClick={editAliases}>Andere Namen …</button>
          {onEdit && own.map(h => (
            <button key={h.id} className="entity-hit" onClick={() => onEdit(h)}>
              {h.context ? <>…{h.context.pre}<mark style={{ background: color.mark + '99' }}>{h.text}</mark>{h.context.post}…</> : h.text}
              <span className="muted small recap-where">{h.chapter}</span>
            </button>
          ))}
        </details>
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

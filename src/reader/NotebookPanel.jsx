// Wissensbuch: gesammeltes Wissen zu Personen, Orten und Lore als Karten,
// dazu Zitate, Lesezeichen und eigene Bilder (z. B. Karten).
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Sheet from '../components/Sheet.jsx'
import Icon from '../components/Icon.jsx'
import { BookmarkList } from './BookmarksPanel.jsx'
import CategoryEditor from './CategoryEditor.jsx'
import EntitySheet from './EntitySheet.jsx'
import { Avatar, BookContext, SavedImageViewer, ImageStrip, linkTargets, useBlobUrls, usePortraits } from './ImageLinks.jsx'
import { buildEntities, isTerm } from './mentions.js'
import { addGroup, groupsOf, leaveGroup, linksOf } from './knowledge.js'
import { colorOf, REACTIONS, reactionEmoji } from '../services/highlights.js'
import { listImages, addImage, isLinked } from '../services/bookImages.js'
import { clock } from '../lib/format.js'

// Text einer Markierung; bei Hörbüchern ohne Stichwort die Zeit
const labelOf = h => h.text?.trim() || (h.position != null ? `⏱ ${clock(h.position)}` : '')
const whereOf = h => [h.chapter, h.position != null ? clock(h.position) : h.fraction != null ? `${Math.round(h.fraction * 100)} %` : ''].filter(Boolean).join(' · ')

export default function NotebookPanel({ onClose, ...rest }) {
  const [editCats, setEditCats] = useState(false)
  return (
    <Sheet title={editCats ? 'Kategorien' : 'Wissensbuch'} wide onClose={editCats ? () => setEditCats(false) : onClose}>
      {editCats ? <CategoryEditor categories={rest.categories} highlights={rest.highlights} onDone={() => setEditCats(false)} />
        : <Notebook {...rest} onEditCategories={() => setEditCats(true)} />}
    </Sheet>
  )
}

// Wissensbuch: je Kategorie mit „Überall im Text markieren“ eine Seite mit Karten,
// dazu Zitate & Notizen, Kapitel, Bilder und Lesezeichen.
// Im Reader kommen entities/images/onEntity von außen (mit früheren Bänden, ohne Spoiler),
// sonst (Hörbuch, „Gelesen“) werden sie hier aus den Markierungen gebaut.
export function Notebook({
  bookId, tab: start, tabs = ['bookmarks', 'images'], highlights, categories, bookmarks = [], entities: given, images: givenImages,
  onSelect, onOpenHighlight, onDeleteBookmark, onEntity, onImages, onChanged, onEditCategories, chapter,
}) {
  const [loaded, setLoaded] = useState([])
  const bookIds = [...new Set([bookId, ...highlights.map(h => h.bookId)])].sort().join('|')
  const load = () => givenImages ? null : Promise.all(bookIds.split('|').map(id => listImages(id))).then(l => setLoaded(l.flat()))
  useEffect(() => { load() }, [bookIds]) // eslint-disable-line react-hooks/exhaustive-deps
  const images = givenImages ?? loaded
  const entities = useMemo(() => given ?? [...buildEntities(highlights, categories).values()], [given, highlights, categories])
  const targets = useMemo(() => linkTargets(highlights, categories), [highlights, categories])
  const changedImages = () => { load(); onImages?.() }

  const terms = categories.filter(c => c.group)
  const list = [...terms.map(c => [`cat:${c.id}`, c.name, colorOf(c.color).chip]), ['notes', 'Zitate & Notizen'],
    ...(chapter ? [['chapter', 'Kapitel']] : []), ...(tabs.includes('images') ? [['images', 'Bilder']] : []), ...(tabs.includes('bookmarks') ? [['bookmarks', 'Lesezeichen']] : [])]
  const [tab, setTab] = useState(() => list.some(([k]) => k === start) ? start
    : (list.find(([k]) => entities.some(e => `cat:${e.catId}` === k)) ?? (highlights.length ? list.find(([k]) => k === 'notes') : list[0]))[0])
  const cat = terms.find(c => `cat:${c.id}` === tab)
  const [openId, setOpenId] = useState(null)
  const local = !onEntity && entities.find(e => e.id === openId)
  const openEntity = onEntity ?? setOpenId

  return (
    <>
      <nav className="hl-chips lore-tabs" aria-label="Bereich">
        {list.map(([key, label, dot]) => (
          <button key={key} className={`hl-chip ${tab === key ? 'active' : ''}`} aria-pressed={tab === key} onClick={() => setTab(key)}>
            {dot && <span className="hl-dot" style={{ background: dot }} />}{label}
          </button>
        ))}
      </nav>
      {cat && <TermPage key={cat.id} cat={cat} bookId={bookId} entities={entities} images={images} highlights={highlights}
        onEntity={openEntity} onSelect={onSelect} onOpen={onOpenHighlight} onChanged={onChanged} />}
      {tab === 'notes' && <HighlightOverview highlights={highlights} categories={categories} images={images} targets={targets} onSelect={onSelect} onOpen={onOpenHighlight} onImages={changedImages} />}
      {tab === 'chapter' && chapter}
      {tab === 'bookmarks' && <BookmarkList bookmarks={bookmarks} onSelect={onSelect} onDelete={onDeleteBookmark} />}
      {tab === 'images' && <ImageGallery bookId={bookId} targets={targets} onGoTo={onSelect} onImages={changedImages} />}
      {onEditCategories && (cat || tab === 'notes') && <div className="pad"><button className="btn small" onClick={onEditCategories}>Kategorien bearbeiten</button></div>}
      {local && createPortal(
        <EntitySheet key={local.id} entity={local} bookId={bookId} images={images} targets={targets} entities={entities} onOpen={setOpenId}
          onEdit={h => { setOpenId(null); onOpenHighlight(h) }} onChanged={onChanged} onImages={changedImages} onClose={() => setOpenId(null)} />, document.body)}
    </>
  )
}

// ---- Karten einer Kategorie, nach Gruppen ----
function TermPage({ cat, bookId, entities, images, highlights, onEntity, onSelect, onOpen, onChanged }) {
  const [q, setQ] = useState('')
  const [group, setGroup] = useState(null)
  const [editing, setEditing] = useState(null)     // Gruppenname, '' = neu, null = zu
  const mine = useMemo(() => entities.filter(e => e.catId === cat.id).sort((a, b) => a.label.localeCompare(b.label, 'de')), [entities, cat.id])
  const portraits = usePortraits(images, entities)
  const groups = groupsOf(mine)
  const active = groups.includes(group) ? group : null
  const low = s => s.toLocaleLowerCase('de')
  const shown = mine.filter(e => (!active || e.groups.includes(active)) && [...e.names, ...e.groups].some(n => low(n).includes(low(q.trim()))))
  const sections = active || !groups.length ? [[active, shown]]
    : [...groups.map(g => [g, shown.filter(e => e.groups.includes(g))]), ['Ohne Gruppe', shown.filter(e => !e.groups.length)]].filter(([, l]) => l.length)
  const passages = highlights.filter(h => h.catId === cat.id && !isTerm(h, cat))

  if (!mine.length && !passages.length) return (
    <p className="muted pad">Hier sammelst du {cat.name}. Markiere im Buch einmal einen Namen oder Begriff und tippe auf „{cat.name}“. Er ist dann überall farbig und bekommt hier eine Karte.</p>
  )
  return (
    <div className="lore">
      {mine.length > 8 && <input className="input lore-search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={`${cat.name} suchen`} aria-label={`${cat.name} suchen`} />}
      {mine.length > 0 && (
        <div className="hl-chips lore-groups">
          {groups.length > 0 && <button className={`hl-chip ${active ? '' : 'active'}`} onClick={() => setGroup(null)}>Alle</button>}
          {groups.map(g => <button key={g} className={`hl-chip ${active === g ? 'active' : ''}`} onClick={() => setGroup(g)}>{g}</button>)}
          <button className="hl-chip" onClick={() => setEditing('')}>+ Gruppe</button>
        </div>
      )}
      {editing != null && <GroupEditor key={editing} name={editing} groups={groups} members={mine} bookId={bookId} onChanged={onChanged} onDone={n => { setEditing(null); if (active) setGroup(n || null) }} />}
      {sections.map(([name, list]) => (
        <section key={name ?? 'alle'}>
          {name && <h3>{name}{groups.includes(name) && <button className="btn small" onClick={() => setEditing(name)}>Bearbeiten</button>}</h3>}
          <ul className="lore-grid">{list.map(e => <TermCard key={e.id} e={e} entities={entities} portraits={portraits} onOpen={() => onEntity(e.id)} />)}</ul>
        </section>
      ))}
      {mine.length > 0 && !shown.length && <p className="muted small">Nichts gefunden.</p>}
      {passages.length > 0 && (
        <section className="lore-passages">
          <h3>Textstellen</h3>
          <ul className="nb-list">{passages.map(h => <HighlightItem key={h.id} h={h} cat={cat} onSelect={onSelect} onOpen={onOpen} />)}</ul>
        </section>
      )}
    </div>
  )
}
function TermCard({ e, entities, portraits, onOpen }) {
  const links = [...new Map(linksOf(e, entities).filter(l => l.e).map(l => [l.e.id, l])).values()]
  const line = e.notes.at(-1)?.text ?? e.highlights.find(h => h.note)?.note ?? links[0]?.text ?? (e.aliases.length ? `auch: ${e.aliases.join(', ')}` : '')
  return (
    <li>
      <button className="lore-card" onClick={onOpen} style={{ '--tone': colorOf(e.cat.color).mark }}>
        <Avatar e={e} url={portraits.get(e.id)} size={72} />
        <b>{e.label}</b>
        {line && <span className="muted small lore-line">{line}</span>}
        {links.length > 0 && (
          <span className="lore-links" aria-label={`Verbunden mit ${links.map(l => l.label).join(', ')}`}>
            {links.slice(0, 4).map(l => <Avatar key={l.e.id} e={l.e} url={portraits.get(l.e.id)} size={26} />)}
            {links.length > 4 && <small className="muted">+{links.length - 4}</small>}
          </span>
        )}
      </button>
    </li>
  )
}
// Gruppe anlegen oder ändern: Name und wer dazugehört
function GroupEditor({ name: old, groups, members, bookId, onChanged, onDone }) {
  const [name, setName] = useState(old)
  const [ids, setIds] = useState(() => members.filter(e => old && e.groups.includes(old)).map(e => e.id))
  async function save(e) {
    e.preventDefault()
    const n = name.trim()
    if (!n || !ids.length) return
    for (const m of members) {
      if (old && (old !== n || !ids.includes(m.id))) await leaveGroup(m, old, onChanged)
      if (ids.includes(m.id)) await addGroup(m, bookId, n, onChanged)
    }
    onDone(n)
  }
  async function dissolve() {
    if (!confirm(`Gruppe „${old}“ auflösen? Die Karten selbst bleiben.`)) return
    for (const m of members) await leaveGroup(m, old, onChanged)
    onDone(null)
  }
  return (
    <form className="group-editor" onSubmit={save}>
      <input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="Name der Gruppe, z. B. Brücke Vier" aria-label="Name der Gruppe" autoFocus={!old} />
      {!old && groups.includes(name.trim()) && <p className="muted small">Diese Gruppe gibt es schon, die Neuen kommen dazu.</p>}
      <div className="hl-chips wrap">
        {members.map(e => <button type="button" key={e.id} className={`hl-chip ${ids.includes(e.id) ? 'active' : ''}`} aria-pressed={ids.includes(e.id)}
          onClick={() => setIds(l => l.includes(e.id) ? l.filter(x => x !== e.id) : [...l, e.id])}>{e.label}</button>)}
      </div>
      <div className="entity-actions">
        <button className="btn small btn-primary" disabled={!name.trim() || !ids.length}>Speichern</button>
        <button type="button" className="btn small" onClick={() => onDone(old)}>Abbrechen</button>
        {old && <button type="button" className="btn small btn-danger" onClick={dissolve}>Auflösen</button>}
      </div>
    </form>
  )
}

// ---- Zitate, andere Markierungen und Notizen ----
function HighlightOverview({ highlights: all, categories, images, targets, onSelect, onOpen, onImages }) {
  const book = useContext(BookContext)
  const pics = { of: (catId, key) => images.filter(i => !book?.locked(i) && isLinked(i, catId, key)), targets, changed: onImages }
  const [catFilter, setCatFilter] = useState('all')
  const [reaction, setReaction] = useState('')
  // Namen und Begriffe stehen auf ihren Karten – hier nur, wenn etwas dazu notiert ist
  const highlights = all.filter(h => h.note || h.reaction || !isTerm(h, categories.find(c => c.id === h.catId)))
  const filtered = highlights.filter(h => (catFilter === 'all' || h.catId === catFilter) && (!reaction || h.reaction === reaction))
  // Kategorien in ihrer Reihenfolge; Markierungen ohne (gelöschte) Kategorie am Ende
  const known = new Set(categories.map(c => c.id))
  const sections = [
    ...categories.map(c => ({ cat: c, items: filtered.filter(h => h.catId === c.id) })),
    { cat: { id: '_none', name: 'Ohne Kategorie', color: 'stone', group: false }, items: filtered.filter(h => !known.has(h.catId)) },
  ].filter(s => s.items.length)
  const used = categories.filter(c => highlights.some(h => h.catId === c.id))

  if (!highlights.length) return <p className="muted pad">Noch keine Zitate oder Notizen.</p>
  return (
    <div className="nb-highlights">
      {used.length > 1 && (
        <div className="hl-chips nb-filter">
          <button className={`hl-chip ${catFilter === 'all' ? 'active' : ''}`} onClick={() => setCatFilter('all')}>Alle</button>
          {used.map(c => (
            <button key={c.id} className={`hl-chip ${catFilter === c.id ? 'active' : ''}`} onClick={() => setCatFilter(c.id)}>
              <span className="hl-dot" style={{ background: colorOf(c.color).chip }} />{c.name}
            </button>
          ))}
        </div>
      )}
      <div className="hl-reactions nb-reaction-filter" aria-label="Nach Reaktion filtern">
        {REACTIONS.filter(([key]) => highlights.some(h => h.reaction === key)).map(([key, emoji, label]) => (
          <button key={key} className={reaction === key ? 'active' : ''} title={label} aria-label={label}
            onClick={() => setReaction(r => r === key ? '' : key)}>{emoji}</button>
        ))}
      </div>
      {!sections.length && <p className="muted pad">Nichts für diesen Filter.</p>}
      {sections.map(({ cat, items }) => (
        <section key={cat.id} className="nb-section">
          <h3><span className="hl-dot" style={{ background: colorOf(cat.color).chip }} />{cat.name}</h3>
          <ul className="nb-list">{items.map(h => <HighlightItem key={h.id} h={h} cat={cat} onSelect={onSelect} onOpen={onOpen} pics={pics} />)}</ul>
        </section>
      ))}
    </div>
  )
}

function HighlightItem({ h, cat, onSelect, onOpen, pics }) {
  const own = pics ? pics.of(cat.id, h.id) : []
  return (
    <li className={`nb-item ${own.length ? 'with-pics' : ''}`}>
      <button className="nb-item-main" onClick={() => onSelect ? onSelect(h.position ?? h.cfi) : onOpen(h)}>
        <span className="nb-text" style={{ borderColor: colorOf(cat.color).chip }}>{labelOf(h)}</span>
        <span className="nb-meta">
          {h.reaction && <span className="nb-emoji">{reactionEmoji(h.reaction)}</span>}
          {whereOf(h)}
        </span>
        {h.note && <span className="nb-note">„{h.note}“</span>}
      </button>
      <button className="icon-btn small" onClick={() => onOpen(h)} aria-label="Markierung bearbeiten" title="Bearbeiten">
        <Icon name="more" size={16} />
      </button>
      {own.length > 0 && <ImageStrip images={own} targets={pics.targets} onChanged={pics.changed} />}
    </li>
  )
}

// ---------------------------------------------------------------------------
function ImageGallery({ bookId, targets, onGoTo, onImages }) {
  const [images, setImages] = useState([])
  const [viewing, setViewing] = useState(null)   // id
  const [busy, setBusy] = useState(false)
  const input = useRef()
  const urls = useBlobUrls(images)
  const cur = images.find(i => i.id === viewing)
  const book = useContext(BookContext)
  const openImage = img => {
    if (book?.locked(img) && !confirm(`Dieses Bild gehört zu „${img.scene.label}“ und kann etwas verraten. Trotzdem ansehen?`)) return
    setViewing(img.id)
  }

  const reload = () => listImages(bookId).then(setImages)
  useEffect(() => { reload() }, [bookId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function onFiles(e) {
    const files = [...e.target.files].filter(f => f.type.startsWith('image/'))
    e.target.value = ''
    if (!files.length) return
    setBusy(true)
    for (const f of files) await addImage(bookId, f)
    setBusy(false)
    reload(); onImages?.()
  }

  return (
    <div className="nb-images">
      <p className="muted small pad">Zeichnungen und Karten aus dem Buch: im Text antippen und speichern. Eigene Bilder und Fanart fügst du hier hinzu. Mit „Kapitel“ bleibt ein Bild verdeckt, bis du so weit bist.</p>
      <ul className="img-grid">
        {images.map(img => (
          <li key={img.id}>
            <button onClick={() => openImage(img)}>
              {book?.locked(img) ? <><span className="img-locked">🔒</span><span>{img.scene.label}</span></>
                : <><img src={urls.get(img.id)} alt="" /><span>{img.kind === 'map' ? '🗺 ' : ''}{img.name}</span></>}
            </button>
          </li>
        ))}
        <li>
          <button className="img-add" onClick={() => input.current.click()} disabled={busy}>
            <Icon name="plus" size={26} />
            <span>{busy ? 'Speichere …' : 'Bild hinzufügen'}</span>
          </button>
        </li>
      </ul>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={onFiles} />
      {cur && (
        <SavedImageViewer image={cur} url={urls.get(cur.id)} targets={targets} onGoTo={onGoTo} onClose={() => setViewing(null)}
          onChanged={n => { if (!n) setViewing(null); reload(); onImages?.() }} />
      )}
    </div>
  )
}

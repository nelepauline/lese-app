// Wer kommt in diesem Kapitel vor? Und: „Was bisher geschah“ nach einer Pause.
// Beides zeigt nur, was bis zum Lesestand passiert ist.
import { useEffect, useState } from 'react'
import Sheet from '../components/Sheet.jsx'
import { colorOf, reactionEmoji } from '../services/highlights.js'
import { isLinked } from '../services/bookImages.js'
import { ImageStrip, useBlobUrls } from './ImageLinks.jsx'
import { percent, timeAgo } from '../lib/format.js'

function CastList({ cast, images, onEntity, empty }) {
  const pics = cast.map(c => images.find(i => i.kind !== 'map' && isLinked(i, c.e.catId, c.e.key))).filter(Boolean)
  const urls = useBlobUrls(pics)
  if (!cast.length) return <p className="muted small">{empty}</p>
  const groups = [...new Map(cast.map(c => [c.e.catId, c.e.cat])).values()]
  return groups.map(cat => (
    <div key={cat.id} className="cast-group">
      <span className="muted small">{cat.name}</span>
      <ul className="cast">
        {cast.filter(c => c.e.catId === cat.id).map(({ e, count }) => {
          const pic = pics.find(i => isLinked(i, e.catId, e.key))
          return (
            <li key={e.id}><button onClick={() => onEntity(e.id)}>
              {pic ? <img src={urls.get(pic.id)} alt="" /> : <span className="cast-letter" style={{ background: colorOf(cat.color).mark }}>{e.label[0]}</span>}
              <span><b>{e.label}</b><small className="muted">{count}×</small></span>
            </button></li>
          )
        })}
      </ul>
    </div>
  ))
}

// Reiter „Kapitel“ im Notizbuch
export function ChapterTab({ index, entities, limit, here, images, targets, onImages, onEntity, onRecap }) {
  const [res, setRes] = useState(null)
  const [full, setFull] = useState(false)
  const scenes = images.filter(i => !i.fromBook && i.scene && here >= i.scene.index && (i.scene.next == null || here < i.scene.next))
  useEffect(() => {
    let alive = true
    index.cast(entities, limit, { at: here, full }).then(r => { if (alive) setRes(r) }).catch(() => { if (alive) setRes({ label: '', cast: [] }) })
    return () => { alive = false }
  }, [full, entities]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="entity">
      <button className="btn" onClick={onRecap}>Was bisher geschah</button>
      <h3>Wer kommt hier vor? <span className="muted">{res?.label}</span></h3>
      {!res ? <p className="muted small">Suche im Kapitel …</p> : (
        <CastList cast={res.cast} images={images} onEntity={onEntity}
          empty={entities.length ? 'Bis hierhin noch niemand, den du markiert hast.' : 'Markiere im Text eine Person oder einen Ort. Dann stehen sie hier.'} />
      )}
      {scenes.length > 0 && <><h3>Bilder zu diesem Kapitel</h3><ImageStrip images={scenes} targets={targets} onChanged={onImages} /></>}
      {res?.partial && !full && <button className="btn small" onClick={() => setFull(true)}>Ganzes Kapitel zeigen (kann etwas verraten)</button>}
    </div>
  )
}

export function RecapSheet({ index, entities, limit, loc, since, highlights, categories, images, onEntity, onGoTo, onClose }) {
  const [res, setRes] = useState(null)
  useEffect(() => {
    let alive = true
    Promise.all([index.cast(entities, limit, { chapters: 2 }), index.textBefore(limit, 700)])
      .then(([c, text]) => { if (alive) setRes({ ...c, text }) }).catch(() => { if (alive) setRes({ cast: [], text: '' }) })
    return () => { alive = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // letzte Markierungen vor deiner Stelle, in Lesereihenfolge
  const last = highlights.filter(h => h.fraction == null || h.fraction <= (loc?.fraction ?? 1) + 0.002)
    .sort((a, b) => (a.fraction ?? 0) - (b.fraction ?? 0)).slice(-12)
  return (
    <Sheet title="Was bisher geschah" onClose={onClose}>
      <div className="entity">
        <p className="muted small">{[since && `Zuletzt gelesen ${timeAgo(since)}`, loc?.chapter, loc && percent(loc.fraction)].filter(Boolean).join(' · ')}</p>
        <section>
          <h3>Zuletzt dabei</h3>
          {!res ? <p className="muted small">Suche im Text …</p> : <CastList cast={res.cast} images={images} onEntity={onEntity} empty="In den letzten beiden Kapiteln niemand, den du markiert hast." />}
        </section>
        <section>
          <h3>Deine letzten Markierungen</h3>
          {!last.length && <p className="muted small">Noch keine bis hierhin.</p>}
          {last.map(h => (
            <button key={h.id} className="entity-hit" style={{ borderColor: colorOf(categories.find(c => c.id === h.catId)?.color).chip }} onClick={() => onGoTo(h.cfi)}>
              {h.reaction && `${reactionEmoji(h.reaction)} `}{h.text.length > 240 ? `${h.text.slice(0, 240)} …` : h.text}
              {h.note && <span className="recap-note">{h.note}</span>}
              <span className="muted small recap-where">{h.chapter}</span>
            </button>
          ))}
        </section>
        {res?.text && (
          <section>
            <h3>Die letzten Zeilen vor deiner Seite</h3>
            <p className="recap-text">… {res.text}</p>
          </section>
        )}
        <button className="btn btn-primary" onClick={onClose}>Weiterlesen</button>
      </div>
    </Sheet>
  )
}

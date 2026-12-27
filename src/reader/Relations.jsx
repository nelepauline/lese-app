// Verbindungen: „Schwester von Helaran“, „gehört zu Bringer der Leere“.
// Mehrere auf einmal antippen geht auch.
import { useState } from 'react'
import { colorOf } from '../services/highlights.js'
import { Avatar } from './ImageLinks.jsx'
import { connect, disconnect, linksOf } from './knowledge.js'
import Icon from '../components/Icon.jsx'

const IDEAS = ['Schwester von', 'Bruder von', 'Mutter von', 'Vater von', 'Kind von', 'verheiratet mit', 'befreundet mit', 'verfeindet mit', 'arbeitet für', 'gehört zu', 'lebt in']

export default function Relations({ entity, entities, bookId, portraits, onChanged, onOpen }) {
  const [adding, setAdding] = useState(false)
  const [how, setHow] = useState('')
  const [picked, setPicked] = useState([])
  const [q, setQ] = useState('')
  const links = linksOf(entity, entities)
  const others = entities.filter(e => e.id !== entity.id).sort((a, b) => a.label.localeCompare(b.label, 'de'))
  const cats = [...new Map(others.map(e => [e.catId, e.cat])).values()]
  const hits = others.filter(e => picked.includes(e.id) || e.label.toLocaleLowerCase('de').includes(q.trim().toLocaleLowerCase('de')))
  const close = () => { setAdding(false); setHow(''); setPicked([]); setQ('') }

  async function save(ev) {
    ev.preventDefault()
    if (!picked.length) return
    await connect(entity, bookId, others.filter(e => picked.includes(e.id)), how.trim(), onChanged)
    close()
  }
  return (
    <section>
      <h3>Verbunden mit</h3>
      {links.length > 0 && (
        <ul className="links">
          {links.map((l, i) => (
            <li key={i}>
              <button disabled={!l.e} onClick={() => onOpen(l.e.id)}>
                {l.e ? <Avatar e={l.e} url={portraits.get(l.e.id)} size={40} /> : <span className="avatar" style={{ width: 40, height: 40, background: 'var(--surface-2)' }}>{l.label[0]}</span>}
                <span><b>{l.label}</b><small className="muted">{l.text}</small></span>
              </button>
              <button className="icon-btn small" onClick={() => disconnect(l, onChanged)} aria-label={`Verbindung „${l.text}“ entfernen`}><Icon name="close" size={14} /></button>
            </li>
          ))}
        </ul>
      )}
      {!others.length ? <p className="muted small">Markiere noch etwas Zweites, dann kannst du beides verbinden.</p>
        : !adding ? <button className="btn small" onClick={() => setAdding(true)}>+ Verbinden</button> : (
          <form className="relation-form" onSubmit={save}>
            {others.length > 12 && <input className="input" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Suchen" aria-label="Suchen" />}
            {cats.map(cat => {
              const list = hits.filter(e => e.catId === cat.id)
              return list.length > 0 && (
                <div key={cat.id}><span className="muted small">{cat.name}</span>
                  <div className="hl-chips wrap">
                    {list.map(e => <button type="button" key={e.id} className={`hl-chip ${picked.includes(e.id) ? 'active' : ''}`} aria-pressed={picked.includes(e.id)}
                      onClick={() => setPicked(p => p.includes(e.id) ? p.filter(x => x !== e.id) : [...p, e.id])}><span className="hl-dot" style={{ background: colorOf(cat.color).chip }} />{e.label}</button>)}
                  </div>
                </div>
              )
            })}
            {picked.length > 0 && (
              <>
                <span className="muted small">Wie? (musst du nicht angeben) {entity.label} ist …</span>
                <div className="hl-chips wrap">
                  {IDEAS.map(x => <button type="button" key={x} className={`hl-chip ${how === x ? 'active' : ''}`} onClick={() => setHow(h => h === x ? '' : x)}>{x}</button>)}
                </div>
                <input className="input" value={how} onChange={e => setHow(e.target.value)} placeholder="oder selbst schreiben" aria-label="Art der Verbindung" />
              </>
            )}
            <div className="entity-actions">
              <button className="btn small btn-primary" disabled={!picked.length}>Verbinden</button>
              <button type="button" className="btn small" onClick={close}>Abbrechen</button>
            </div>
          </form>
        )}
    </section>
  )
}

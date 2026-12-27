// Beziehungen zwischen Personen (und Orten): „Schwester von Helaran“.
// Gespeichert an der Markierung: h.relations = [{ how, to: { catId, key, label } }]
import { useState } from 'react'
import { colorOf, updateHighlight } from '../services/highlights.js'
import Icon from '../components/Icon.jsx'

const IDEAS = ['Schwester von', 'Bruder von', 'Mutter von', 'Vater von', 'Kind von', 'verheiratet mit', 'befreundet mit', 'verfeindet mit', 'arbeitet für', 'gehört zu', 'lebt in']

const plain = ({ fromBook: _f, ...h }) => h
const isTo = (r, e) => r.to.catId === e.catId && r.to.key === e.key

export default function Relations({ entity, entities, bookId, onChanged, onOpen }) {
  const [adding, setAdding] = useState(false)
  const [how, setHow] = useState('')
  const [to, setTo] = useState('')
  const out = entity.highlights.flatMap(h => (h.relations ?? []).map(r => ({ h, r })))
  // umgekehrt: Wer hat eine Beziehung zu dieser Person?
  const back = entities.filter(e => e.id !== entity.id).flatMap(e => e.highlights.flatMap(h => (h.relations ?? []).filter(r => isTo(r, entity)).map(r => ({ e, h, r }))))
  const others = entities.filter(e => e.id !== entity.id).sort((a, b) => a.cat.name.localeCompare(b.cat.name, 'de') * -1 || a.label.localeCompare(b.label, 'de'))
  const known = to => entities.find(e => e.catId === to.catId && e.key === to.key)

  async function add(e) {
    e.preventDefault()
    const target = others.find(x => x.id === to)
    const h = entity.highlights.find(x => x.bookId === bookId) ?? entity.highlights[0]
    if (!target || !how.trim() || !h) return
    const next = { how: how.trim(), to: { catId: target.catId, key: target.key, label: target.label } }
    onChanged(await updateHighlight(plain(h), { relations: [...(h.relations ?? []), next] }))
    setAdding(false); setHow(''); setTo('')
  }
  const remove = async (h, r) => onChanged(await updateHighlight(plain(h), { relations: h.relations.filter(x => x !== r) }))
  const Name = ({ e, label }) => e
    ? <button className="hl-chip" onClick={() => onOpen(e.id)}><span className="hl-dot" style={{ background: colorOf(e.cat.color).chip }} />{e.label}</button>
    : <b>{label}</b>

  return (
    <section>
      <h3>Beziehungen</h3>
      <ul className="relations">
        {out.map(({ h, r }, i) => (
          <li key={i}><span>{r.how}</span>{Name({ e: known(r.to), label: r.to.label })}
            <button className="icon-btn small" onClick={() => remove(h, r)} aria-label={`Beziehung „${r.how} ${r.to.label}“ entfernen`}><Icon name="close" size={14} /></button></li>
        ))}
        {back.map(({ e, h, r }, i) => (
          <li key={`b${i}`}>{Name({ e })}<span>ist {r.how} {entity.label}</span>
            <button className="icon-btn small" onClick={() => remove(h, r)} aria-label={`Beziehung mit ${e.label} entfernen`}><Icon name="close" size={14} /></button></li>
        ))}
      </ul>
      {!others.length ? <p className="muted small">Markiere noch eine zweite Person, dann kannst du die beiden verbinden.</p>
        : !adding ? <button className="btn small" onClick={() => setAdding(true)}>+ Beziehung</button> : (
          <form className="relation-form" onSubmit={add}>
            <p className="small">{entity.label} ist …</p>
            <div className="hl-chips wrap">
              {IDEAS.map(x => <button type="button" key={x} className={`hl-chip ${how === x ? 'active' : ''}`} onClick={() => setHow(x)}>{x}</button>)}
            </div>
            <input className="input" value={how} onChange={e => setHow(e.target.value)} placeholder="oder selbst schreiben" aria-label="Art der Beziehung" />
            <select className="input" value={to} onChange={e => setTo(e.target.value)} aria-label="Mit wem?">
              <option value="">Mit wem?</option>
              {others.map(e => <option key={e.id} value={e.id}>{e.label} ({e.cat.name})</option>)}
            </select>
            <div className="entity-actions">
              <button className="btn small btn-primary" disabled={!how.trim() || !to}>Verbinden</button>
              <button type="button" className="btn small" onClick={() => setAdding(false)}>Abbrechen</button>
            </div>
          </form>
        )}
    </section>
  )
}

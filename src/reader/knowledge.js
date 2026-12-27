// Gesammeltes Wissen zu einer Person, einem Ort oder einem Lore-Begriff.
// Alles hängt an den Markierungen (und wird mit ihnen abgeglichen):
//   h.groups = ['Brücke Vier'] · h.notes = [{ id, text, chapter, at }]
//   h.relations = [{ how, to: { catId, key, label } }] · h.portrait = Bild-ID
import { updateHighlight } from '../services/highlights.js'
import { getHighlight, newId } from '../db/db.js'

const plain = ({ fromBook: _f, ...h }) => h
// Neues kommt an die eigene Markierung in diesem Buch, sonst an die erste
const home = (e, bookId) => e.highlights.find(h => h.bookId === bookId) ?? e.highlights[0]

async function add(e, bookId, field, value, onChanged) {
  const h = home(e, bookId)
  const now = (await getHighlight(h.id)) ?? h     // aktueller Stand, falls gerade schon etwas geändert wurde
  onChanged(await updateHighlight(plain(h), { [field]: [...(now[field] ?? []), value] }))
}
async function drop(e, field, gone, onChanged) {
  for (const h of e.highlights) if (h[field]?.some(gone)) onChanged(await updateHighlight(plain(h), { [field]: h[field].filter(x => !gone(x)) }))
}
export const addGroup = (e, bookId, name, done) => e.groups.includes(name) ? null : add(e, bookId, 'groups', name, done)
export const leaveGroup = (e, name, done) => drop(e, 'groups', g => g === name, done)
export const addNote = (e, bookId, text, here, done) => add(e, bookId, 'notes', {
  id: newId(), text, chapter: here?.chapter ?? '', at: Date.now(),
  // Person kommt aus einem früheren Band: merken, in welchem Buch du es notiert hast
  ...(here?.title && home(e, bookId).bookId !== bookId ? { book: here.title } : {}),
}, done)
export const removeNote = (e, id, done) => drop(e, 'notes', n => n.id === id, done)
export async function setAliases(e, bookId, names, done) {
  await drop(e, 'aliases', a => !names.includes(a), done)
  const h = home(e, bookId)
  const fresh = names.filter(n => !e.aliases.includes(n))
  if (fresh.length) done(await updateHighlight(plain(h), { aliases: [...(h.aliases ?? []).filter(a => names.includes(a)), ...fresh] }))
}
export async function setPortrait(e, bookId, imageId, done) {
  const h = home(e, bookId)
  for (const x of e.highlights) if (x.portrait && x.id !== h.id) done(await updateHighlight(plain(x), { portrait: '' }))
  done(await updateHighlight(plain(h), { portrait: imageId }))
}
export async function connect(e, bookId, targets, how, done) {
  const h = home(e, bookId)
  const next = targets.map(t => ({ how: how || (t.catId === 'lore' ? 'gehört zu' : 'verbunden mit'), to: { catId: t.catId, key: t.key, label: t.label } }))
  done(await updateHighlight(plain(h), { relations: [...(h.relations ?? []), ...next] }))
}
export async function disconnect({ h, r }, done) {
  done(await updateHighlight(plain(h), { relations: (h.relations ?? []).filter(x => x !== r && JSON.stringify(x) !== JSON.stringify(r)) }))
}

const sentence = (a, how, b) => `${a} ${/^(arbeitet|gehört|lebt|kennt|liebt|dient|kämpft)/.test(how) ? '' : 'ist '}${how} ${b}`
// Alle Verbindungen, egal bei wem sie eingetragen sind → [{ e, label, text, h, r }]
export function linksOf(entity, entities) {
  const find = to => entities.find(e => e.catId === to.catId && e.key === to.key)
  const out = entity.highlights.flatMap(h => (h.relations ?? []).map(r => ({ h, r, e: find(r.to), label: r.to.label, text: sentence(entity.label, r.how, r.to.label) })))
  const back = entities.filter(e => e.id !== entity.id).flatMap(e => e.highlights.flatMap(h => (h.relations ?? [])
    .filter(r => r.to.catId === entity.catId && r.to.key === entity.key)
    .map(r => ({ h, r, e, label: e.label, text: sentence(e.label, r.how, entity.label) }))))
  return [...out, ...back]
}
export const groupsOf = entities => [...new Set(entities.flatMap(e => e.groups))].sort((a, b) => a.localeCompare(b, 'de'))

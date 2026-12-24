// Markierungen, Notizen und Lesestand aus KOReader (z. B. auf dem Kindle) übernehmen.
//
// Die Erweiterung in koreader/lesezeit.koplugin legt je Gerät eine eigene Datei
// in denselben privaten Gist wie der Geräte-Abgleich. Hier wird sie nur gelesen;
// umgerechnet wird auf einem Gerät, das die Buchdatei hat. Danach verteilt der
// normale Abgleich alles weiter.
//
// Was in der App geändert oder gelöscht wurde, bleibt so: Eine Markierung wird nur
// angefasst, wenn sie sich in KOReader wirklich geändert hat (sig).
import { getFile, getHighlight, putHighlight } from '../../db/db.js'
import { getCategoryData } from '../highlights.js'
import { parseXPointer, resolveXPointer, flatten, flatIndex, findText, squash } from './xpointer.js'

const MISSING_KEY = 'lese-app:ko-missing'   // { id: sig } – Text nicht im Buch gefunden (nicht jedes Mal neu suchen)
const load = () => { try { return JSON.parse(localStorage.getItem(MISSING_KEY)) ?? {} } catch { return {} } }
const save = v => { try { localStorage.setItem(MISSING_KEY, JSON.stringify(v)) } catch { /* egal */ } }

const plain = s => (s ?? '').toLocaleLowerCase('de').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const words = s => new Set(plain(s).split(' ').filter(w => w.length > 2))

// Das passende Buch aus den KOReader-Dateien: gleiche Datei, sonst gleicher
// Titel und Autor/in (z. B. wenn Calibre die Angaben in der Datei geändert hat)
export function matchKoreader(files, book, key) {
  const out = []
  for (const f of files) {
    const books = f.books ?? {}
    const same = books[book.fileKey] ?? books[key]
    if (same) { out.push({ file: f, data: same, exact: true }); continue }
    const author = words(book.author)
    const hits = Object.values(books).filter(b => plain(b.title) && plain(b.title) === plain(book.title)
      && [...words(b.author)].some(w => author.has(w)))
    if (hits.length === 1) out.push({ file: f, data: hits[0], exact: false })
  }
  return out
}

const hlId = (file, a) => `ko-${file.deviceId}-${a.datetime.replace(/\D/g, '')}`
const sigOf = a => JSON.stringify([a.pos0, a.pos1, a.text, a.note ?? ''])
const listOf = x => Array.isArray(x) ? x : []

// Öffnet das Buch erst, wenn wirklich etwas umzurechnen ist
function locator(bookId) {
  let opening
  const chapters = new Map()
  const open = async () => {
    const blob = await getFile(bookId)
    if (!blob) return null
    const [{ makeBook }, CFI, { SectionProgress }] = await Promise.all([
      import('../../vendor/foliate-js/view.js'),
      import('../../vendor/foliate-js/epubcfi.js'),
      import('../../vendor/foliate-js/progress.js'),
    ])
    const book = await makeBook(new File([blob], 'book.epub', { type: 'application/epub+zip' }))
    return { book, CFI, sizes: new SectionProgress(book.sections, 1500, 1600) }
  }
  const chapter = async (b, index) => {
    if (!chapters.has(index)) {
      const doc = await b.book.sections[index]?.createDocument?.()
      chapters.set(index, doc ? { doc, flatDoc: flatten(doc) } : null)
    }
    return chapters.get(index)
  }
  const result = (b, index, { flatDoc }, range, at) => ({
    cfi: b.CFI.joinIndir(b.book.sections[index].cfi ?? b.CFI.fake.fromIndex(index), b.CFI.fromRange(range)),
    fraction: b.sizes.getProgress(index, flatDoc.map.length ? at / flatDoc.map.length : 0).fraction,
    text: range.toString().replace(/\s+/g, ' ').trim(),
  })

  return {
    async highlight(a) {
      const b = await (opening ??= open())
      if (!b) return null
      const xp = parseXPointer(a.pos0)
      const n = b.book.sections.length
      // zuerst das genannte Kapitel, dann die Nachbarn, dann der Rest
      const start = xp?.index ?? 0
      const order = [...Array(n).keys()].sort((x, y) => Math.abs(x - start) - Math.abs(y - start))
      for (const index of order) {
        const c = await chapter(b, index)
        if (!c) continue
        const near = xp && index === xp.index ? flatIndex(c.doc, c.flatDoc, resolveXPointer(c.doc, xp)) : null
        const hit = findText(c.doc, c.flatDoc, a.text, near)
        if (hit) return result(b, index, c, hit.range, hit.at)
      }
      // Text in KOReader von Hand geändert → der Stelle selbst vertrauen
      const xe = parseXPointer(a.pos1)
      if (xp && xe && xp.index === xe.index) {
        const c = await chapter(b, xp.index)
        const s = c && resolveXPointer(c.doc, xp), e = c && resolveXPointer(c.doc, xe)
        if (s?.exact && e?.exact) {
          const range = c.doc.createRange()
          range.setStart(s.node, s.offset)
          range.setEnd(e.node, e.offset)
          // nur, wenn die Stelle dem Text wenigstens ähnelt
          const got = words(range.toString()), want = [...words(a.text)]
          if (!range.collapsed && want.filter(w => got.has(w)).length >= want.length / 2)
            return result(b, xp.index, c, range, flatIndex(c.doc, c.flatDoc, s))
        }
      }
      return null
    },
    async position(pos) {
      const b = await (opening ??= open())
      const xp = parseXPointer(pos)
      const c = b && xp && await chapter(b, xp.index)
      if (!c) return null
      const p = resolveXPointer(c.doc, xp)
      const range = c.doc.createRange()
      range.setStart(p.node, p.offset)
      return result(b, xp.index, c, range, flatIndex(c.doc, c.flatDoc, p))
    },
    close() { opening?.then(b => b?.book.destroy?.()).catch(() => {}) },
  }
}

// Ein Buch übernehmen. Schreibt Markierungen in die Datenbank und den Lesestand
// in entry.progress. → { changed (entry), localChanged, missing }
export async function applyKoreader({ files, book, key, entry, tombs, localProgress }) {
  const out = { changed: false, localChanged: false, missing: 0 }
  const found = matchKoreader(files, book, key)
  if (!found.length) return out
  const loc = locator(book.id)
  const missing = load()
  try {
    for (const { file, data, exact } of found) {
      for (const a of listOf(data.highlights)) {
        if (!a?.datetime || !squash(a.text)) continue
        const id = hlId(file, a), sig = sigOf(a), note = a.note ?? ''
        const remote = entry.highlights?.[id]
        if (remote?.deleted || tombs[id]) continue          // in der App gelöscht → bleibt weg
        const local = await getHighlight(id)
        if (local?.ko?.sig === sig || remote?.ko?.sig === sig) continue
        if (missing[id] === sig) { out.missing++; continue }

        const old = remote && remote.updatedAt > (local?.updatedAt ?? 0) ? remote : local
        const at = await loc.highlight(a)
        if (!at) { missing[id] = sig; out.missing++; continue }
        delete missing[id]
        const cats = getCategoryData().list
        const cat = cats.find(c => c.id === 'other') ?? cats.at(-1)
        const created = a.created ?? Date.now()
        await putHighlight({
          reaction: '', catId: cat?.id,
          ...old,
          id, bookId: book.id,
          cfi: at.cfi, text: at.text.slice(0, 2000), fraction: at.fraction,
          chapter: a.chapter ?? old?.chapter ?? '',
          // Notiz nur übernehmen, wenn sie sich auf dem Kindle geändert hat
          note: old && old.ko?.note === note ? old.note : note,
          ko: { sig, note, color: a.color ?? null },
          createdAt: old?.createdAt ?? created,
          updatedAt: old ? Date.now() : (a.updated ?? created),
        })
        out.localChanged = true
      }

      // Lesestand: nur, wenn er neuer ist als alles, was die App kennt
      const p = data.progress
      if (p?.updated > Math.max(entry.progress?.updatedAt ?? 0, localProgress?.updatedAt ?? 0)) {
        const at = exact ? await loc.position(p.pos).catch(() => null) : null
        entry.progress = {
          fraction: at?.fraction ?? p.percent ?? 0,
          chapter: '',
          ...(at ? { cfi: at.cfi, file: book.fileKey ?? key } : {}),
          updatedAt: p.updated,
          deviceId: `ko-${file.deviceId}`,
          device: file.device ?? 'KOReader',
        }
        out.changed = true
      }
    }
  } finally {
    save(missing)
    loc.close()
  }
  return out
}

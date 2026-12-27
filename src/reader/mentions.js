// Personen und Orte im Text wiederfinden.
//
// Ein Name muss nur EINMAL markiert werden (Kategorie „Personen“, „Orte“ …).
// Danach kennt die App ihn: im Text wird jede Stelle in der Farbe der Kategorie markiert,
// und die Übersicht zeigt alle Erwähnungen – aber nur bis zum Lesestand.
import { groupKey } from '../services/highlights.js'
import { listBooks, getFile, listHighlights } from '../db/db.js'
import { listImages } from '../services/bookImages.js'
import { seriesNumber } from '../services/bookMeta.js'

const BLOCK = 'p, li, blockquote, h1, h2, h3, h4, h5, h6, dd, dt, td, th, figcaption, div, section, body'
const LETTER = /[\p{L}\p{N}]/u

// Text eines Kapitels in Absätze zerlegen (immer gleich nummeriert)
export function blocksOf(doc) {
  const out = []
  if (!doc?.body) return out
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  let last = null
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement
    if (!parent || parent.closest('script, style, rt')) continue
    const el = parent.closest(BLOCK)
    if (!last || last.el !== el) out.push(last = { el, nodes: [], text: '' })
    last.nodes.push({ node: n, start: last.text.length })
    last.text += n.data
  }
  return out
}
function rangeIn(doc, block, start, end) {
  const at = (pos, isEnd) => {
    const hit = [...block.nodes].reverse().find(x => isEnd ? x.start < pos : x.start <= pos) ?? block.nodes[0]
    return [hit.node, Math.min(pos - hit.start, hit.node.data.length)]
  }
  const r = doc.createRange()
  r.setStart(...at(start)); r.setEnd(...at(end, true))
  return r
}
// Wo im Kapitel liegt dieser Punkt? → { block, offset }
export function pointIn(blocks, node, offset) {
  for (let b = 0; b < blocks.length; b++) {
    const hit = blocks[b].nodes.find(x => x.node === node)
    if (hit) return { block: b, offset: hit.start + offset }
  }
  // Punkt liegt zwischen den Texten: erster Absatz dahinter
  try {
    const r = node.ownerDocument.createRange(); r.setStart(node, offset)
    const b = blocks.findIndex(x => r.comparePoint(x.nodes[0].node, 0) >= 0)
    return { block: b < 0 ? blocks.length : b, offset: 0 }
  } catch { return { block: 0, offset: 0 } }
}

// ---- Namen ----
export const cleanName = t => (t ?? '').replace(/\u00AD/g, '').replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
// Kurzer Name/Begriff (wird überall markiert) – oder eine längere Textstelle?
export const isTerm = (h, cat) => !!cat?.group && usable(cleanName(h.text))
const usable = n => n.length > 1 && n.length <= 60
export const entityId = (catId, text) => `${catId}:${groupKey(cleanName(text))}`

// highlights: [{ ...h }] aus diesem Buch und früheren Bänden der Reihe
export function buildEntities(highlights, categories) {
  const map = new Map()
  for (const h of highlights) {
    const cat = categories.find(c => c.id === h.catId)
    const label = cleanName(h.text)
    if (!cat?.group || !usable(label)) continue
    const id = entityId(cat.id, label)
    const e = map.get(id) ?? { id, key: groupKey(label), catId: cat.id, cat, label, names: new Set(), aliases: [], groups: [], notes: [], highlights: [] }
    e.names.add(label)
    for (const a of h.aliases ?? []) { const n = cleanName(a); if (usable(n)) { e.names.add(n); if (!e.aliases.includes(n)) e.aliases.push(n) } }
    for (const g of h.groups ?? []) if (!e.groups.includes(g)) e.groups.push(g)
    for (const n of h.notes ?? []) e.notes.push({ ...n, h })
    if (h.portrait) e.portrait = h.portrait
    e.highlights.push(h)
    map.set(id, e)
  }
  return map
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// unsichtbare Trennstriche und Zeilenumbrüche im Namen erlauben, „Annas“ / „Anna’s“ auch
const namePattern = n => [...n].map(c => /\s/.test(c) ? '\\s+' : esc(c)).join('\\u00AD?')
export function buildMatcher(entities) {
  const names = [...entities].flatMap(e => [...e.names].map(n => [n, e.id])).sort((a, b) => b[0].length - a[0].length)
  if (!names.length) return () => []
  const re = new RegExp(names.map(([n]) => `(${namePattern(n)})`).join('|'), 'gu')
  return text => {
    const out = []
    re.lastIndex = 0
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const start = m.index
      let end = start + m[0].length
      const tail = /^[’']?s(?![\p{L}\p{N}])/u.exec(text.slice(end, end + 3))
      const ok = !(start > 0 && LETTER.test(text[start - 1])) && (tail || !LETTER.test(text[end] ?? ' '))
      if (!ok) { re.lastIndex = start + 1; continue }
      out.push({ start, end, id: names[m.slice(1).findIndex(x => x !== undefined)][1] })
    }
    return out
  }
}

// Alle Namen im gerade gezeigten Kapitel → [{ range, id }]
export function namesInDoc(doc, matcher) {
  return blocksOf(doc).flatMap(b => matcher(b.text).map(m => ({ id: m.id, range: rangeIn(doc, b, m.start, m.end) })))
}

// ---- Stellen im ganzen Buch ----
let segmenter = null
try { segmenter = new Intl.Segmenter('de', { granularity: 'sentence' }) } catch { /* ältere Geräte */ }
export function sentenceAt(text, start, end) {
  let from = 0, to = text.length
  if (segmenter) {
    for (const s of segmenter.segment(text)) {
      const e = s.index + s.segment.length
      if (s.index <= start) from = s.index
      if (e >= end) { to = e; break }
    }
  } else {
    from = Math.max(0, text.slice(0, start).search(/[^.!?…]*$/))
    const next = text.slice(end).search(/[.!?…]/)
    if (next >= 0) to = end + next + 1
  }
  if (start - from > 160) from = text.indexOf(' ', start - 140) + 1
  if (to - end > 180) to = Math.max(end, text.lastIndexOf(' ', end + 170))
  const clean = t => t.replace(/\u00AD/g, '').replace(/\s+/g, ' ')
  return { pre: clean(text.slice(from, start)).trimStart(), match: clean(text.slice(start, end)), post: clean(text.slice(end, to)).trimEnd() }
}

// Kapitelname je Abschnitt (letzter Eintrag im Inhaltsverzeichnis davor)
export async function sectionLabels(book) {
  const starts = []
  const walk = async items => {
    for (const it of items ?? []) {
      try { const r = await book.resolveHref(it.href); if (r?.index != null) starts.push([r.index, (it.label ?? '').trim()]) } catch { /* egal */ }
      await walk(it.subitems)
    }
  }
  await walk(book.toc)
  const labels = []
  let cur = ''
  for (let i = 0; i < book.sections.length; i++) {
    cur = starts.find(([k]) => k === i)?.[1] || cur
    labels.push(cur)
  }
  return labels
}

// Merkt sich die Texte der Kapitel, solange das Buch offen ist
export function textIndex(book) {
  const cache = new Map()
  let labels
  const texts = i => {
    if (!cache.has(i)) cache.set(i, (async () => {
      const s = book.sections[i]
      if (!s?.createDocument || s.linear === 'no') return []
      try { return blocksOf(await s.createDocument()).map(b => b.text) } catch { return [] }
    })())
    return cache.get(i)
  }
  return {
    // limit: { index, block, offset } – alles danach wäre ein Spoiler; null = ganzes Buch
    async find(entity, limit = null, isAlive = () => true) {
      const match = buildMatcher([entity])
      labels ??= await sectionLabels(book)
      const chapters = []
      const last = limit ? Math.min(limit.index, book.sections.length - 1) : book.sections.length - 1
      for (let i = 0; i <= last; i++) {
        if (!isAlive()) return null
        const blocks = await texts(i)
        const items = []
        blocks.forEach((text, b) => {
          if (limit && i === limit.index && b > limit.block) return
          for (const m of match(text)) {
            if (limit && i === limit.index && b === limit.block && m.end > limit.offset) continue
            items.push({ index: i, block: b, start: m.start, end: m.end, ...sentenceAt(text, m.start, m.end) })
          }
        })
        if (!items.length) continue
        const prev = chapters.at(-1)
        if (prev && prev.label === labels[i]) prev.items.push(...items)
        else chapters.push({ label: labels[i] || `Abschnitt ${i + 1}`, items })
      }
      return chapters
    },
    // Wer steht oft im selben Absatz? (nur bis zum Lesestand) → [{ id, n }]
    async together(entity, entities, limit, isAlive = () => true) {
      const mine = buildMatcher([entity]), all = buildMatcher(entities)
      const n = new Map()
      for (let i = 0; i <= Math.min(limit.index, book.sections.length - 1); i++) {
        if (!isAlive()) return null
        ;(await texts(i)).forEach((text, b) => {
          if (i === limit.index && b >= limit.block) return
          if (!mine(text).length) return
          for (const id of new Set(all(text).map(m => m.id))) if (id !== entity.id) n.set(id, (n.get(id) ?? 0) + 1)
        })
      }
      return [...n].map(([id, k]) => ({ id, n: k })).filter(x => x.n > 1).sort((a, b) => b.n - a.n)
    },
    // Bekannte Namen im Kapitel → { label, cast: [{ e, count }], partial }
    // at: gezeigter Abschnitt (nie hinter dem Lesestand), full: auch der Rest des Kapitels,
    // chapters: so viele Kapitel rückwärts zusammenfassen
    async cast(entities, limit, { at, full = false, chapters = 1 } = {}) {
      labels ??= await sectionLabels(book)
      if (!entities.length) return { label: labels[Math.min(at ?? limit.index, limit.index)], partial: false, cast: [] }
      const byId = new Map(entities.map(e => [e.id, { e, count: 0 }]))
      const match = buildMatcher(entities)
      const cur = Math.min(at ?? limit.index, limit.index)
      let from = cur, seen = 1
      while (from > 0 && (labels[from - 1] === labels[from] || seen < chapters)) { if (labels[from - 1] !== labels[from]) seen++; from-- }
      let to = cur
      while (to + 1 < labels.length && labels[to + 1] === labels[cur]) to++
      for (let i = from; i <= to; i++) (await texts(i)).forEach((text, b) => {
        for (const m of match(text)) {
          const after = i > limit.index || (i === limit.index && (b > limit.block || (b === limit.block && m.end > limit.offset)))
          if (!after || full) byId.get(m.id).count++
        }
      })
      return { label: labels[cur], partial: to >= limit.index, cast: [...byId.values()].filter(x => x.count).sort((a, b) => b.count - a.count) }
    },
    // Die letzten Zeichen vor einer Stelle (am Satzanfang beginnend)
    async textBefore(limit, max) {
      let out = ''
      for (let i = limit.index; i >= 0 && out.length < max; i--) {
        const blocks = await texts(i)
        const parts = blocks.slice(0, i === limit.index ? limit.block + 1 : undefined)
          .map((t, b) => i === limit.index && b === limit.block ? t.slice(0, limit.offset) : t)
        out = `${parts.join(' ')} ${out}`
      }
      out = out.replace(/\u00AD/g, '').replace(/\s+/g, ' ').trim()
      if (out.length <= max) return out
      const cut = out.slice(-max)
      const start = cut.search(/[.!?…]["“”»«’]?\s/)
      return start >= 0 && start < max / 2 ? cut.slice(start + 1).replace(/^["“”»«’]?\s+/, '') : cut.slice(cut.indexOf(' ') + 1)
    },
    async cfiOf(view, item) {
      const doc = await book.sections[item.index].createDocument()
      const b = blocksOf(doc)[item.block]
      return view.getCFI(item.index, rangeIn(doc, b, item.start, item.end))
    },
  }
}

// ---- Frühere Bände derselben Reihe ----
export async function earlierBooks(book, all) {
  if (!book?.series) return []
  const n = seriesNumber(book)
  if (!Number.isFinite(n)) return []
  const same = (all ?? await listBooks()).filter(b => b.id !== book.id && b.type === 'epub' && b.series === book.series
    && seriesNumber(b) < n && (!b.private || book.private))
  return same.sort((a, b) => seriesNumber(a) - seriesNumber(b))
}
// Markierungen und Bilder der früheren Bände, mit dem Buch dabei
export async function earlierNotes(book) {
  const books = await earlierBooks(book)
  const tag = (list, b) => list.map(x => ({ ...x, fromBook: { id: b.id, title: b.title, seriesIndex: b.seriesIndex } }))
  const [hls, imgs] = await Promise.all([
    Promise.all(books.map(async b => tag(await listHighlights(b.id), b))),
    Promise.all(books.map(async b => tag(await listImages(b.id), b))),
  ])
  return { books, highlights: hls.flat(), images: imgs.flat() }
}
export async function openEarlier(b) {
  const blob = await getFile(b.id)
  if (!blob) return null
  const { makeBook } = await import('../vendor/foliate-js/view.js')
  const book = await makeBook(new File([blob], b.fileName || 'book.epub', { type: 'application/epub+zip' }))
  return textIndex(book)
}

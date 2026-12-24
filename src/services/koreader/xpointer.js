// KOReader merkt sich Stellen als „XPointer“, z. B.
//   /body/DocFragment[5]/body/div/p[12]/text()[2].34
// = 5. Kapiteldatei, 12. Absatz, 2. Textstück, Zeichen 34.
// Hier wird daraus eine Stelle im Buch. Weil KOReader Leerzeichen anders zählt,
// entscheidet bei Markierungen der Text; der XPointer sagt nur, welches
// Vorkommen gemeint ist.

const IGNORE = /[\s\u00ad\u200b\ufeff]/     // Leerzeichen, weiche Trennzeichen

export const squash = s => [...(s ?? '')].filter(c => !IGNORE.test(c)).join('')

export function parseXPointer(xp) {
  const m = /^\/body(?:\[\d+\])?\/DocFragment(?:\[(\d+)\])?(.*)$/.exec(xp ?? '')
  if (!m) return null
  let path = m[2], offset = 0
  const o = /\.(\d+)$/.exec(path)
  if (o) { offset = Number(o[1]); path = path.slice(0, o.index) }
  const steps = path.split('/').filter(Boolean).map(s => {
    const [, name, n] = /^(.+?)(?:\[(\d+)\])?$/.exec(s)
    return { name: name.toLowerCase(), n: Number(n ?? 1) }
  })
  return { index: Number(m[1] ?? 1) - 1, steps, offset }
}

// → { node, offset, exact } – exact=false, wenn nur ein Teil des Pfads passt
export function resolveXPointer(doc, { steps, offset }) {
  let node = doc.documentElement
  for (const { name, n } of steps) {
    if (name === 'text()') {
      const texts = [...node.childNodes].filter(c => (c.nodeType === 3 || c.nodeType === 4) && c.nodeValue.trim())
      const t = texts[n - 1]
      if (!t) return { node, offset: 0, exact: false }
      return { node: t, offset: rawOffset(t, offset), exact: true }
    }
    const next = [...node.children].filter(c => c.localName.toLowerCase() === name)[n - 1]
    if (!next) return { node, offset: 0, exact: false }
    node = next
  }
  return { node, offset: Math.min(offset, node.childNodes.length), exact: true }
}

// KOReader zählt mehrere Leerzeichen/Umbrüche als eines
function rawOffset(textNode, offset) {
  const t = textNode.nodeValue
  let i = 0, seen = 0
  const atBlockStart = !textNode.previousSibling
  if (atBlockStart) while (i < t.length && /[ \t\r\n]/.test(t[i])) i++
  for (; i < t.length && seen < offset; seen++) {
    if (/[ \t\r\n]/.test(t[i])) while (i < t.length && /[ \t\r\n]/.test(t[i])) i++
    else i++
  }
  return i
}

// Text eines Kapitels ohne Leerzeichen, mit Rückweg zu Knoten und Zeichen
export function flatten(doc) {
  const walker = doc.createTreeWalker(doc.body ?? doc.documentElement, 4 /* SHOW_TEXT */)
  const map = []
  const parts = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const skip = /^(script|style)$/i.test(n.parentElement?.localName ?? '')
    const t = n.nodeValue
    if (skip) continue
    for (let i = 0; i < t.length; i++) if (!IGNORE.test(t[i])) { map.push([n, i]); parts.push(t[i]) }
  }
  return { flat: parts.join(''), map }
}

// Position einer Stelle im geglätteten Text
export function flatIndex(doc, { map }, { node, offset }) {
  const point = doc.createRange()
  point.setStart(node, offset)
  let lo = 0, hi = map.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (point.comparePoint(map[mid][0], map[mid][1]) < 0) lo = mid + 1
    else hi = mid
  }
  return lo
}

// Markierten Text finden → { range, at } oder null. near = erwartete Position.
export function findText(doc, flatDoc, text, near) {
  const want = squash(text)
  if (!want) return null
  const { flat, map } = flatDoc
  let best = -1
  for (let i = flat.indexOf(want); i >= 0; i = flat.indexOf(want, i + 1))
    if (best < 0 || (near != null && Math.abs(i - near) < Math.abs(best - near))) best = i
  if (best < 0) return null
  const range = doc.createRange()
  range.setStart(...map[best])
  const [endNode, endOffset] = map[best + want.length - 1]
  range.setEnd(endNode, endOffset + 1)
  return { range, at: best }
}

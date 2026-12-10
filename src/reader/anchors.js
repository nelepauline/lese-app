// Stellen im Buch auch dann wiederfinden, wenn die Datei eine andere ist.
//
// Positionen, Markierungen und Lesezeichen werden als „CFI“ gespeichert – eine
// Art Adresse: „Kapitel 25, Absatz 44, Zeichen 228“. Tauscht man die Datei
// (z. B. Original-EPUB → Storyteller-Version, die jeden Satz neu verpackt),
// stimmen Absätze meist noch, die Zeichen-Angaben darin aber nicht mehr.
// Darum: Markierungen werden über ihren Text wiedergefunden, Positionen landen
// notfalls am Anfang des richtigen Absatzes.

const norm = s => (s ?? '').replace(/\s+/g, ' ').trim()

// CFI ohne die Angaben innerhalb des Absatzes (nur Kapitel + Absatz)
//   epubcfi(/6/78!/4/4[ch25]/88/1:228)            → epubcfi(/6/78!/4/4[ch25]/88)
//   epubcfi(/6/78!/4/4[ch25],/88/1:228,/104/1:449) → epubcfi(/6/78!/4/4[ch25]/88)
export function blockCfi(cfi) {
  const m = /^epubcfi\((.*)\)$/.exec(cfi ?? '')
  if (!m) return null
  const [parent, start = ''] = m[1].split(',')
  const [pkg, inner = ''] = (parent + start).split('!')
  const kept = []
  for (const step of inner.match(/\/\d+(\[[^\]]*\])?/g) ?? []) {
    if (parseInt(step.slice(1), 10) % 2) break   // ungerade = Text, ab hier weglassen
    kept.push(step)
  }
  return `epubcfi(${pkg}!${kept.join('')})`
}

// Zeichen-Angabe des Anfangs (für „welches Vorkommen ist gemeint?“)
function startOffset(cfi) {
  const m = /^epubcfi\((.*)\)$/.exec(cfi ?? '')
  const start = m?.[1].split(',')[1] ?? m?.[1] ?? ''
  const o = /:(\d+)/.exec(start)
  return o ? Number(o[1]) : 0
}

// Text in einem Bereich suchen (Leerzeichen egal). Gibt eine Range zurück.
function findIn(root, text, near = 0) {
  const doc = root.ownerDocument ?? root
  const want = norm(text)
  if (!want || !root) return null
  // alle Textstücke mit ihrer Position im zusammengesetzten Text
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */)
  const map = []   // [index im normalisierten Text, Knoten, Offset im Knoten]
  let flat = '', lastSpace = true
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.nodeValue
    for (let i = 0; i < t.length; i++) {
      const c = /\s/.test(t[i]) ? ' ' : t[i]
      if (c === ' ' && lastSpace) continue
      map.push([n, i])
      flat += c
      lastSpace = c === ' '
    }
  }
  let best = -1
  for (let i = flat.indexOf(want); i >= 0; i = flat.indexOf(want, i + 1))
    if (best < 0 || Math.abs(i - near) < Math.abs(best - near)) best = i
  if (best < 0) return null
  const [sNode, sOff] = map[best]
  const [eNode, eOff] = map[best + want.length - 1]
  const range = doc.createRange()
  range.setStart(sNode, sOff)
  range.setEnd(eNode, eOff + 1)
  return range
}

const usable = r => r && typeof r.toString === 'function' && r.startContainer?.isConnected !== false

// Ersatz für view.resolveCFI: dieselbe Adresse, aber mit Rückfall.
//  hintFor(cfi) → erwarteter Text (bei Markierungen) oder null
//  blockOnly(cfi) → true, wenn die Stelle aus einer anderen Datei stammt
export function robustResolver(original, { hintFor, blockOnly }) {
  return cfi => {
    const hint = hintFor?.(cfi)
    const useBlock = !hint && blockOnly?.(cfi)
    const base = original(useBlock ? (blockCfi(cfi) ?? cfi) : cfi)
    if (!base || typeof base.anchor !== 'function') return base
    return {
      ...base,
      anchor: doc => {
        let range = null
        try { range = base.anchor(doc) } catch { range = null }
        if (!hint) {
          if (usable(range)) return range
          // Adresse passt nicht zur Datei → Anfang des Absatzes
          try { return original(blockCfi(cfi)).anchor(doc) } catch { return doc.body }
        }
        // Markierung: stimmt der Text noch?
        if (usable(range) && norm(range.toString()) === norm(hint)) return range
        // sonst im Absatz suchen, dann im ganzen Kapitel
        let block = null
        try { block = original(blockCfi(cfi)).anchor(doc) } catch { block = null }
        const blockEl = block?.nodeType === 1 ? block : block?.startContainer?.nodeType === 1 ? block.startContainer : block?.startContainer?.parentElement
        const found = (blockEl && findIn(blockEl, hint, startOffset(cfi))) || findIn(doc.body, hint)
        if (found) return found
        // nicht gefunden: nichts markieren (leere Stelle am Absatzanfang)
        const r = doc.createRange()
        r.setStart(blockEl ?? doc.body, 0)
        return r
      },
    }
  }
}

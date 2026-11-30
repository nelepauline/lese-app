// Nachschlagen: markierten Text erklären (Wikipedia), übersetzen und bei Google suchen.
// Es wird nur der markierte Text an Wikipedia bzw. den Übersetzungsdienst geschickt.
import { useEffect, useState } from 'react'
import Sheet from '../components/Sheet.jsx'
import { navigate } from '../lib/router.js'
import { addVocab, findVocab, sentenceAround } from '../services/vocab.js'

const short = lang => (lang || '').toLowerCase().split(/[-_]/)[0]

// Wikipedia-Zusammenfassung (erst Deutsch, dann Sprache des Buchs)
async function wikiSummary(text, lang) {
  const langs = [...new Set(['de', short(lang) || 'en', 'en'])]
  for (const l of langs) {
    try {
      const res = await fetch(`https://${l}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(text.replace(/ /g, '_'))}?redirect=true`)
      if (!res.ok) continue
      const j = await res.json()
      if (j.type === 'disambiguation' || !j.extract) continue
      return { title: j.title, extract: j.extract, url: j.content_urls?.mobile?.page ?? j.content_urls?.desktop?.page, lang: l }
    } catch { /* nächste Sprache */ }
  }
  return null
}

// Übersetzung über MyMemory (kostenlos, ohne Anmeldung)
async function translate(text, from, to) {
  const res = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}&langpair=${from}|${to}`)
  if (!res.ok) throw new Error('Übersetzung gerade nicht erreichbar.')
  const j = await res.json()
  const t = j.responseData?.translatedText
  if (!t || /INVALID|MYMEMORY WARNING/i.test(t)) throw new Error('Übersetzung gerade nicht möglich.')
  return t
}

export default function LookupSheet({ text, lang, context = '', bookId = null, bookTitle = '', onClose }) {
  const clean = text.trim().replace(/\s+/g, ' ').replace(/^[„“"'»«(]+|[.,;:!?„“"'»«)]+$/g, '')
  const from = short(lang) || 'en'
  const to = from === 'de' ? 'en' : 'de'
  const words = clean.split(' ').length
  const [wiki, setWiki] = useState(undefined)     // undefined = lädt, null = nichts gefunden
  const [trans, setTrans] = useState(undefined)
  const [transErr, setTransErr] = useState(null)
  const [saved, setSaved] = useState(() => !!findVocab(clean, from))
  const saveVocab = () => {
    addVocab({ word: clean, translation: trans || '', context: sentenceAround(context, clean), lang: from, bookId, bookTitle })
    setSaved(true)
  }

  useEffect(() => {
    let alive = true
    if (words <= 5) wikiSummary(clean, lang).then(w => alive && setWiki(w))
    else setWiki(null)
    translate(clean, from, to).then(t => alive && setTrans(t)).catch(e => alive && (setTrans(null), setTransErr(e.message)))
    return () => { alive = false }
  }, [clean]) // eslint-disable-line react-hooks/exhaustive-deps

  const open = url => window.open(url, '_blank', 'noopener')

  return (
    <Sheet title="Nachschlagen" onClose={onClose}>
      <div className="lookup">
        <p className="lookup-term">{clean.length > 160 ? clean.slice(0, 160) + ' …' : clean}</p>

        <section>
          <h3>Übersetzung <span className="muted small">({from.toUpperCase()} → {to.toUpperCase()})</span></h3>
          {trans === undefined && <p className="muted small">Übersetze …</p>}
          {trans && <p>{trans}</p>}
          {transErr && <p className="muted small">{transErr}</p>}
        </section>

        {words <= 5 && (
          <section>
            <h3>Wikipedia</h3>
            {wiki === undefined && <p className="muted small">Suche …</p>}
            {wiki === null && <p className="muted small">Kein passender Artikel gefunden.</p>}
            {wiki && (
              <>
                <p><b>{wiki.title}</b> – {wiki.extract.length > 420 ? wiki.extract.slice(0, 420).replace(/\s\S*$/, '') + ' …' : wiki.extract}</p>
                {wiki.url && <button className="link-btn" onClick={() => open(wiki.url)}>Ganzen Artikel öffnen</button>}
              </>
            )}
          </section>
        )}

        {words <= 6 && (
          saved ? (
            <div className="vocab-saved">
              <span>✓ In deinen Vokabeln</span>
              <button className="link-btn" onClick={() => { onClose(); navigate('/vocab') }}>Vokabeln öffnen</button>
            </div>
          ) : (
            <button className="btn btn-primary vocab-add" onClick={saveVocab} disabled={trans === undefined}>
              ＋ Zu Vokabeln hinzufügen
            </button>
          )
        )}

        <div className="lookup-actions">
          <button className="btn" onClick={() => open(`https://www.google.com/search?q=${encodeURIComponent(clean)}`)}>Google-Suche</button>
          <button className="btn" onClick={() => open(`https://translate.google.com/?sl=${from}&tl=${to}&text=${encodeURIComponent(clean)}&op=translate`)}>Google Übersetzer</button>
        </div>
      </div>
    </Sheet>
  )
}

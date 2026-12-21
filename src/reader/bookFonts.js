// Mitgelieferte Schrift für Legasthenie: OpenDyslexic (freie Lizenz SIL OFL 1.1, opendyslexic.org).
// Der Browser lädt sie erst, wenn sie benutzt wird; der Service Worker hält sie offline bereit.
import regular from '@fontsource/opendyslexic/files/opendyslexic-latin-400-normal.woff2?url'
import italic from '@fontsource/opendyslexic/files/opendyslexic-latin-400-italic.woff2?url'
import bold from '@fontsource/opendyslexic/files/opendyslexic-latin-700-normal.woff2?url'
import boldItalic from '@fontsource/opendyslexic/files/opendyslexic-latin-700-italic.woff2?url'

const FACES = [[regular, 400, 'normal'], [italic, 400, 'italic'], [bold, 700, 'normal'], [boldItalic, 700, 'italic']]
const cssFor = urls => FACES.map(([, weight, style], i) => `@font-face {
  font-family: OpenDyslexic; font-weight: ${weight}; font-style: ${style}; font-display: swap;
  src: url("${urls[i]}") format("woff2");
}`).join('\n')

// für die App selbst (Vorschau in den Leseeinstellungen)
export const dyslexicFontCss = cssFor(FACES.map(([url]) => url))

// Für die Buchseiten: Die App lädt die Dateien (auch offline) und gibt sie als blob:-Adresse
// weiter – die Buchseiten sind eigene Dokumente und kämen offline evtl. nicht selbst heran.
let bookCssText = null, loading = null
export const dyslexicBookCss = () => bookCssText ?? ''
export const isDyslexicReady = () => !!bookCssText
export function loadDyslexic() {
  return loading ??= Promise.all(FACES.map(async ([url]) => {
    const res = await fetch(url)
    if (!res.ok) throw new Error('Schrift nicht geladen')
    return URL.createObjectURL(await res.blob())
  })).then(urls => { bookCssText = cssFor(urls) }).catch(err => { loading = null; throw err })
}

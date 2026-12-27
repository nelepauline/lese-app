// Leseeinstellungen: Theme, Schrift, Größe, Zeilenabstand, Ränder, Blocksatz, Blättern/Scrollen
import Sheet from '../components/Sheet.jsx'
import { dyslexicFontCss } from './bookFonts.js'
import { useSettings, updateSettings, useSystemDark, activeScheme, THEMES, FONTS, MARGINS } from '../settings/settings.js'
import { AMBIENTS, AMBIENT_VOLUMES, setAmbient } from '../services/ambient.js'

function Choice({ options, value, onChange, render }) {
  return (
    <div className="segmented">
      {options.map(([key, label]) => (
        <button key={String(key)} className={value === key ? 'active' : ''} onClick={() => onChange(key)}>
          {render ? render(key, label) : label}
        </button>
      ))}
    </div>
  )
}

export default function SettingsPanel({ onClose }) {
  const s = useSettings()
  const set = changes => updateSettings(changes)
  const clampSize = n => Math.min(200, Math.max(70, n))
  const scheme = activeScheme(s, useSystemDark())
  const pageOptions = [['scheme', { label: 'Passend', ...scheme.page }], ...Object.entries(THEMES)]

  // Blocksatz reißt mit der Legasthenie-Schrift große Lücken → Flattersatz; danach wieder wie vorher
  const chooseFont = key => {
    if (key === s.font) return
    if (key === 'dyslexic') set({ font: key, justify: false, justifyBefore: s.justify })
    else set({ font: key, ...(s.font === 'dyslexic' ? { justify: s.justifyBefore ?? s.justify } : {}) })
  }

  const fullscreen = async () => {
    try { document.fullscreenElement ? await document.exitFullscreen() : await document.documentElement.requestFullscreen() } catch { alert('Dieses Gerät erlaubt das Vollbild hier nicht.') }
  }
  return (
    <Sheet title="Darstellung" onClose={onClose}>
      <div className="settings">
        <label>Seitenfarbe</label>
        <div className="theme-row">
          {pageOptions.map(([key, t]) => (
            <button key={key} className={`theme-swatch ${s.theme === key ? 'active' : ''}`}
              style={{ background: t.bg, color: t.fg }} onClick={() => set({ theme: key })}>
              {t.label}
            </button>
          ))}
        </div>
        {s.theme === 'scheme' && <p className="muted small">Passend zum Farbschema „{scheme.label}“ – änderbar in der Bibliothek unter „Ansicht“.</p>}

        <label>Schrift</label>
        <style>{dyslexicFontCss}</style>
        <div className="font-grid">
          {Object.entries(FONTS).map(([key, f]) => (
            <button key={key} className={`${s.font === key ? 'active' : ''} ${f.wide ? 'wide' : ''}`}
              style={{ fontFamily: f.css ?? 'inherit' }} onClick={() => chooseFont(key)}>
              {f.label}
            </button>
          ))}
        </div>

        <label>Schriftgröße</label>
        <div className="stepper">
          <button onClick={() => set({ fontSize: clampSize(s.fontSize - 10) })} aria-label="Kleiner"><span style={{ fontSize: 14 }}>A</span></button>
          <span>{s.fontSize} %</span>
          <button onClick={() => set({ fontSize: clampSize(s.fontSize + 10) })} aria-label="Größer"><span style={{ fontSize: 22 }}>A</span></button>
        </div>

        <label>Zeilenabstand</label>
        <Choice value={s.lineHeight} onChange={v => set({ lineHeight: v })}
          options={[[1.3, 'Eng'], [1.5, 'Normal'], [1.75, 'Weit'], [2, 'Sehr weit']]} />

        <label>Seitenränder</label>
        <Choice value={s.margin} onChange={v => set({ margin: v })}
          options={Object.entries(MARGINS).map(([k, m]) => [k, m.label])} />

        {s.flow === 'scrolled' && (
          <label className="check">
            <input type="checkbox" checked={s.readingLine !== false} onChange={e => set({ readingLine: e.target.checked })} />
            Lese-Linie (beim Scrollen)
          </label>
        )}
        {s.flow === 'scrolled' && s.readingLine !== false && (
          <div className="line-height-setting">
            <div className="line-height-label"><span>Höhe der Lese-Linie</span><b>{s.readingLineHeight ?? 75} %</b></div>
            <input type="range" className="slider" min="20" max="90" step="5" value={s.readingLineHeight ?? 75}
              style={{ '--p': `${(((s.readingLineHeight ?? 75) - 20) / 70) * 100}%` }}
              onChange={e => set({ readingLineHeight: Number(e.target.value) })} aria-label="Höhe der Lese-Linie" />
            <div className="line-height-scale muted small"><span>weiter unten</span><span>weiter oben</span></div>
          </div>
        )}

        <label>Ausrichtung</label>
        <Choice value={s.justify} onChange={v => set({ justify: v })}
          options={[[true, 'Blocksatz'], [false, 'Flattersatz']]} />

        <label>Lesemodus</label>
        <Choice value={s.flow} onChange={v => set({ flow: v })}
          options={[['paginated', 'Blättern'], ['scrolled', 'Scrollen']]} />

        <label className="check">
          <input type="checkbox" checked={s.nameMarks !== false} onChange={e => set({ nameMarks: e.target.checked })} />
          Bekannte Personen, Orte und Lore überall farbig markieren
        </label>

        <label className="check">
          <input type="checkbox" checked={s.fullPage !== false} onChange={e => set({ fullPage: e.target.checked })} />
          Ganze Seite zum Lesen (Leiste oben nur beim Antippen)
        </label>
        {document.fullscreenEnabled && !navigator.standalone && <button className="btn" onClick={fullscreen}>Vollbild an/aus</button>}

        <label>Hintergrund-Geräusch</label>
        {/* direkt beim Antippen starten – das iPhone erlaubt Ton nur nach einer Berührung */}
        <Choice value={s.ambient ?? 'off'} onChange={v => { set({ ambient: v }); setAmbient(v, s.ambientVolume) }} options={AMBIENTS} />
        {s.ambient && s.ambient !== 'off' && (
          <Choice value={s.ambientVolume ?? 'mid'} onChange={v => { set({ ambientVolume: v }); setAmbient(s.ambient, v) }} options={AMBIENT_VOLUMES} />
        )}
      </div>
    </Sheet>
  )
}

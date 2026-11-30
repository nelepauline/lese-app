// "Ansicht": Darstellung der Bibliothek (Raster, Liste, Regal), Cover-Größe,
// Sortierung und Farbschema der App.
import Sheet from '../components/Sheet.jsx'
import Icon from '../components/Icon.jsx'
import { isLightsSeason } from './Lights.jsx'
import { useSettings, updateSettings, useSystemDark, SCHEMES, LIGHT_SCHEMES, DARK_SCHEMES } from '../settings/settings.js'

export const LAYOUTS = [
  ['grid', 'Raster', 'grid'],
  ['list', 'Liste', 'list'],
  ['shelf', 'Regal', 'shelf'],
]
export const SIZES = [
  ['xs', 'Winzig'],
  ['small', 'Klein'],
  ['medium', 'Mittel'],
  ['large', 'Groß'],
  ['xl', 'Sehr groß'],
]
const CAPTIONS = [['full', 'Titel & Autor/in'], ['title', 'Nur Titel'], ['none', 'Nichts']]
const APPEARANCES = [
  ['auto', 'Automatisch'],
  ['light', 'Hell'],
  ['dark', 'Dunkel'],
]

export default function ViewPanel({ view, onChange, sort, sorts, onSort, onSort2, groups, groupSorts, woods, formats, onClose }) {
  const s = useSettings()
  const systemDark = useSystemDark()
  const darkNow = s.appearance === 'dark' || (s.appearance === 'auto' && systemDark)

  return (
    <Sheet title="Ansicht" onClose={onClose}>
      <div className="settings">
        <label>Zeigen</label>
        <div className="segmented">
          {formats.map(([key, label]) => (
            <button key={key} className={(view.format ?? 'all') === key ? 'active' : ''} onClick={() => onChange({ format: key })}>{label}</button>
          ))}
        </div>

        <label>Darstellung</label>
        <div className="layout-options">
          {LAYOUTS.map(([key, label, icon]) => (
            <button key={key} className={view.layout === key ? 'active' : ''} aria-pressed={view.layout === key}
              onClick={() => onChange({ layout: key })}>
              <Icon name={icon} size={26} />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {view.layout !== 'list' && (
          <>
            <label>Cover-Größe</label>
            <div className="size-options">
              {SIZES.map(([key, label], i) => (
                <button key={key} className={view.size === key ? 'active' : ''} onClick={() => onChange({ size: key })} aria-label={label} title={label}>
                  <span className="size-icon" style={{ '--n': 5 - i }}>{Array.from({ length: [6, 4, 3, 2, 1][i] }, (_, j) => <i key={j} />)}</span>
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </>
        )}

        {view.layout === 'grid' && (
          <>
            <label>Unter dem Cover</label>
            <div className="segmented">
              {CAPTIONS.map(([key, label]) => (
                <button key={key} className={view.caption === key ? 'active' : ''} onClick={() => onChange({ caption: key })}>{label}</button>
              ))}
            </div>
          </>
        )}

        <label className="check">
          <input type="checkbox" checked={view.showProgress} onChange={e => onChange({ showProgress: e.target.checked })} />
          Lesefortschritt anzeigen
        </label>

        {view.layout === 'shelf' && (
          <>
            <label>Regal-Holz</label>
            <div className="wood-options">
              {Object.entries(woods).map(([key, w]) => (
                <button key={key} className={view.wood === key ? 'active' : ''} onClick={() => onChange({ wood: key })}>
                  <span className="wood-swatch" style={w.top ? { background: `linear-gradient(${w.top} 0 40%, ${w.front} 40%)` } : undefined} />
                  <span>{w.label}</span>
                </button>
              ))}
            </div>
            <label className="check">
              <input type="checkbox" checked={view.plants} onChange={e => onChange({ plants: e.target.checked })} />
              Pflanzen im Regal
            </label>
          </>
        )}

        <label>Gruppieren</label>
        <div className="segmented">
          {groups.map(([key, label]) => (
            <button key={key} className={view.groupBy === key ? 'active' : ''} onClick={() => onChange({ groupBy: key })}>{label}</button>
          ))}
        </div>

        {view.groupBy !== 'none' && (
          <>
            <label>Gruppen sortieren</label>
            <div className="segmented">
              {groupSorts.map(([key, label]) => (
                <button key={key} className={view.groupSort === key ? 'active' : ''} onClick={() => onChange({ groupSort: key })}>{label}</button>
              ))}
            </div>
          </>
        )}

        <label>{view.groupBy !== 'none' ? 'Bücher sortieren' : 'Sortieren'} – 1. nach</label>
        <div className="sort-options">
          {sorts.map(([key, label]) => (
            <button key={key} className={sort === key ? 'active' : ''} onClick={() => onSort(key)}>{label}</button>
          ))}
        </div>

        <label>2. dann nach</label>
        <div className="sort-options">
          {[['none', 'Nichts'], ...sorts.filter(([key]) => key !== sort)].map(([key, label]) => (
            <button key={key} className={(view.sort2 ?? 'none') === key ? 'active' : ''} onClick={() => onSort2(key)}>{label}</button>
          ))}
        </div>

        {isLightsSeason() && (
          <label className="check">
            <input type="checkbox" checked={s.lights !== false} onChange={e => updateSettings({ lights: e.target.checked })} />
            Lichterkette (im Dezember)
          </label>
        )}

        <label>Hell oder dunkel</label>
        <div className="segmented">
          {APPEARANCES.map(([key, label]) => (
            <button key={key} className={s.appearance === key ? 'active' : ''} onClick={() => updateSettings({ appearance: key })}>{label}</button>
          ))}
        </div>
        {s.appearance === 'auto' && <p className="muted small">Folgt dem Gerät: tagsüber hell, abends dunkel (wie in den iPhone-Einstellungen).</p>}

        <label>Farbschema hell</label>
        <SchemePicker keys={LIGHT_SCHEMES} value={s.lightScheme} onPick={k => updateSettings({ lightScheme: k, ...(s.appearance === 'dark' ? { appearance: 'light' } : {}) })} active={!darkNow} />
        <label>Farbschema dunkel</label>
        <SchemePicker keys={DARK_SCHEMES} value={s.darkScheme} onPick={k => updateSettings({ darkScheme: k, ...(s.appearance === 'light' ? { appearance: 'dark' } : {}) })} active={darkNow} />
      </div>
    </Sheet>
  )
}

function SchemePicker({ keys, value, onPick, active }) {
  return (
    <div className={`scheme-grid ${active ? '' : 'inactive'}`}>
      {keys.map(k => {
        const sc = SCHEMES[k]
        return (
          <button key={k} className={`scheme-card ${value === k ? 'active' : ''}`} onClick={() => onPick(k)}
            style={{ background: sc.bg, color: sc.fg, borderColor: value === k ? sc.accent : sc.line }} aria-pressed={value === k}>
            <span className="scheme-dots">
              <i style={{ background: sc.accent }} /><i style={{ background: sc.surface2 }} /><i style={{ background: sc.shelfTop }} />
            </span>
            <span>{sc.label}</span>
          </button>
        )
      })}
    </div>
  )
}

// Übersicht: Streak, Tagesziel, letzte 7 Tage, Kalender, Zahlen, meistgelesene Bücher.
import { useMemo, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { navigate } from '../lib/router.js'
import { useStats, dayKey } from '../services/stats.js'
import { useSyncState } from '../services/sync/sync.js'

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']

// 3720 Sek. → "1 Std. 2 Min.", 300 → "5 Min."
export function duration(sec, short = false) {
  const m = Math.round((sec ?? 0) / 60)
  if (m < 60) return short ? `${m} Min.` : `${m} Min.`
  const h = Math.floor(m / 60), r = m % 60
  return short ? `${(m / 60).toFixed(m < 600 ? 1 : 0).replace('.', ',')} Std.` : `${h} Std.${r ? ` ${r} Min.` : ''}`
}
const total = d => (d?.read ?? 0) + (d?.listen ?? 0)
const addDays = (date, n) => { const d = new Date(date); d.setDate(d.getDate() + n); return d }

export default function StatsScreen() {
  const s = useStats()
  const sync = useSyncState()
  const goalSec = s.goal * 60
  const todaySec = total(s.today)
  const ring = Math.min(1, todaySec / goalSec)

  return (
    <div className="stats">
      <header className="stats-header">
        <button className="icon-btn" onClick={() => navigate('/')} aria-label="Zur Bibliothek"><Icon name="back" /></button>
        <h1>Übersicht</h1>
      </header>

      <section className="stats-hero">
        <div className="streak-card">
          <Icon name="flame" size={30} className={s.streak ? 'flame-on' : 'flame-off'} />
          <div>
            <div className="streak-num">{s.streak} {s.streak === 1 ? 'Tag' : 'Tage'}</div>
            <div className="muted small">
              {s.streak ? 'in Folge' : 'Noch kein Streak'}
              {!s.metToday && s.streak > 0 ? ' · heute noch offen' : ''}
            </div>
            {s.longest > 0 && <div className="muted small">Längster Streak: {s.longest} {s.longest === 1 ? 'Tag' : 'Tage'}</div>}
          </div>
        </div>
        <div className="goal-card">
          <div className="goal-ring" style={{ '--p': ring }} role="img"
            aria-label={`Heute ${duration(todaySec)} von ${s.goal} Minuten Tagesziel`}>
            <div>
              <b>{Math.floor(todaySec / 60)}</b>
              <span>/ {s.goal} Min.</span>
            </div>
          </div>
          <div className="muted small goal-label">{s.metToday ? 'Tagesziel erreicht ✓' : 'heute'}</div>
        </div>
      </section>

      <WeekChart days={s.days} goalSec={goalSec} />
      <WeekTimeline sessions={s.sessions} />
      <Calendar days={s.days} goalSec={goalSec} />

      <section className="stats-card">
        <h2>Zahlen</h2>
        <table className="stats-table">
          <thead><tr><th></th><th>Lesen</th><th>Hören</th><th>Gesamt</th></tr></thead>
          <tbody>
            {[['Heute', s.today], ['Diese Woche', s.week], ['Dieser Monat', s.month], ['Insgesamt', s.all]].map(([label, v]) => (
              <tr key={label}><th>{label}</th><td>{duration(v.read, true)}</td><td>{duration(v.listen, true)}</td><td><b>{duration(total(v), true)}</b></td></tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">An {s.activeDays} {s.activeDays === 1 ? 'Tag' : 'Tagen'} gelesen oder gehört.</p>
      </section>

      <BookHistory sessions={s.sessions} totals={s.bookTotals} />


      <p className="muted small stats-foot">
        {sync.connected ? 'Zeiten von allen Geräten zusammengezählt (über den Geräte-Abgleich).'
          : 'Nur dieses Gerät. Mit dem Geräte-Abgleich werden die Zeiten aller Geräte zusammengezählt.'}
        {' '}Lesen zählt, solange du blätterst oder scrollst; Hören, solange das Hörbuch läuft.
      </p>
    </div>
  )
}

// Letzte 7 Tage als gestapelte Balken (Lesen / Hören) mit Ziellinie
function WeekChart({ days, goalSec }) {
  const [hover, setHover] = useState(null)
  const list = useMemo(() => Array.from({ length: 7 }, (_, i) => {
    const d = addDays(new Date(), i - 6)
    const k = dayKey(d)
    return { key: k, label: i === 6 ? 'Heute' : WEEKDAYS[d.getDay()], ...(days[k] ?? { read: 0, listen: 0 }) }
  }), [days])
  const max = Math.max(goalSec * 1.25, ...list.map(total), 60)
  const H = 140

  return (
    <section className="stats-card">
      <div className="card-head">
        <h2>Letzte 7 Tage</h2>
        <div className="legend">
          <span><i className="sw sw-read" />Lesen</span>
          <span><i className="sw sw-listen" />Hören</span>
        </div>
      </div>
      <div className="week-chart" style={{ height: H + 24 }} onMouseLeave={() => setHover(null)}>
        <div className="goal-line" style={{ bottom: 24 + (goalSec / max) * H }}><span>Ziel</span></div>
        {list.map(d => {
          const rh = (d.read / max) * H, lh = (d.listen / max) * H
          return (
            <button key={d.key} className={`week-col ${hover === d.key ? 'hover' : ''}`}
              onMouseEnter={() => setHover(d.key)} onFocus={() => setHover(d.key)} onClick={() => setHover(h => h === d.key ? null : d.key)}
              aria-label={`${d.label}: Lesen ${duration(d.read)}, Hören ${duration(d.listen)}`}>
              <div className="week-stack" style={{ height: H }}>
                {lh > 0.5 && <span className="seg seg-listen" style={{ height: Math.max(lh, 3) }} />}
                {rh > 0.5 && <span className="seg seg-read" style={{ height: Math.max(rh, 3) }} />}
              </div>
              <span className="week-label">{d.label}</span>
              {hover === d.key && (
                <span className="tip" role="tooltip">
                  <b>{d.label}</b><br />Lesen {duration(d.read)}<br />Hören {duration(d.listen)}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </section>
  )
}

// Kalender der letzten 18 Wochen: je dunkler, desto mehr Zeit; Ring = Ziel erreicht
function Calendar({ days, goalSec }) {
  const [hover, setHover] = useState(null)
  const weeks = 18
  const cells = useMemo(() => {
    const today = new Date()
    const end = addDays(today, 6 - ((today.getDay() + 6) % 7)) // Sonntag dieser Woche
    const start = addDays(end, -(weeks * 7) + 1)
    return Array.from({ length: weeks * 7 }, (_, i) => {
      const d = addDays(start, i)
      const k = dayKey(d)
      return { key: k, date: d, future: d > today, sec: total(days[k]) }
    })
  }, [days])
  const level = sec => !sec ? 0 : sec < goalSec * 0.5 ? 1 : sec < goalSec ? 2 : sec < goalSec * 2 ? 3 : 4
  const hovered = cells.find(c => c.key === hover)

  return (
    <section className="stats-card">
      <div className="card-head">
        <h2>Kalender</h2>
        <span className="muted small">
          {hovered ? `${hovered.date.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })}: ${duration(hovered.sec)}` : 'letzte 18 Wochen'}
        </span>
      </div>
      <div className="calendar" style={{ gridTemplateColumns: `repeat(${weeks}, 1fr)` }} onMouseLeave={() => setHover(null)}>
        {cells.map(c => (
          <span key={c.key} className={`cal-cell l${c.future ? 'x' : level(c.sec)}`}
            onMouseEnter={() => setHover(c.key)} onClick={() => setHover(c.key)}
            title={`${c.date.toLocaleDateString('de-DE')}: ${duration(c.sec)}`} />
        ))}
      </div>
      <div className="cal-legend muted small">
        weniger <span className="cal-cell l0" /><span className="cal-cell l1" /><span className="cal-cell l2" /><span className="cal-cell l3" /><span className="cal-cell l4" /> mehr
        <span className="cal-note">· ab dem dritten Feld ist das Tagesziel erreicht</span>
      </div>
    </section>
  )
}

// ---- Wochenansicht: wann am Tag gelesen/gehört wurde, Farbe = Buch ----
// Geprüfte Kategorie-Farben (in fester Reihenfolge), Rest = "Andere" in Grau
const BOOK_COLORS = {
  light: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300'],
  dark: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#0ca30c'],
}
const DAY_NAMES = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const hhmm = t => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
const mondayOf = d => { const m = new Date(d); m.setHours(0, 0, 0, 0); m.setDate(m.getDate() - ((m.getDay() + 6) % 7)); return m }

function WeekTimeline({ sessions }) {
  const [offset, setOffset] = useState(0)   // 0 = diese Woche, -1 = letzte …
  const [tip, setTip] = useState(null)
  const dark = document.documentElement.dataset.theme === 'dark'
  const start = addDays(mondayOf(new Date()), offset * 7)
  const end = addDays(start, 7)

  // Zeiträume dieser Woche, an Tagesgrenzen geteilt
  const pieces = useMemo(() => {
    const out = []
    for (const x of sessions) {
      if (x.e <= start.getTime() || x.s >= end.getTime()) continue
      for (let d = 0; d < 7; d++) {
        const ds = addDays(start, d).getTime(), de = addDays(start, d + 1).getTime()
        const s = Math.max(x.s, ds), e = Math.min(x.e, de)
        if (e - s >= 30_000) out.push({ ...x, day: d, from: (s - ds) / 864e5, to: (e - ds) / 864e5, s, e })
      }
    }
    return out
  }, [sessions, start.getTime()]) // eslint-disable-line react-hooks/exhaustive-deps

  // Farbe je Buch: nach Lesezeit in dieser Woche; feste Farbe pro Titel innerhalb der Woche
  const books = useMemo(() => {
    const m = new Map()
    for (const p of pieces) m.set(p.t, (m.get(p.t) ?? 0) + (p.e - p.s) / 1000)
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([title, sec], i) => ({ title, sec, color: i < 6 ? BOOK_COLORS[dark ? 'dark' : 'light'][i] : null }))
  }, [pieces, dark])
  const colorOf = t => books.find(b => b.title === t)?.color ?? 'var(--muted)'

  // Stundenbereich: mind. 6–24 Uhr, sonst so weit wie nötig
  const minH = Math.min(6, ...pieces.map(p => Math.floor(p.from * 24)))
  const maxH = Math.max(24, ...pieces.map(p => Math.ceil(p.to * 24)))
  const H = 300, span = maxH - minH
  const y = frac => ((frac * 24 - minH) / span) * H
  const label = `${start.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })} – ${addDays(start, 6).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}`

  return (
    <section className="stats-card">
      <div className="card-head">
        <h2>Wann gelesen</h2>
        <div className="week-nav">
          <button className="icon-btn small" onClick={() => setOffset(o => o - 1)} aria-label="Vorige Woche"><Icon name="back" size={16} /></button>
          <span className="muted small">{offset === 0 ? 'Diese Woche' : label}</span>
          <button className="icon-btn small" onClick={() => setOffset(o => Math.min(0, o + 1))} disabled={offset === 0} aria-label="Nächste Woche"><Icon name="back" size={16} style={{ transform: 'scaleX(-1)' }} /></button>
        </div>
      </div>
      <div className="timeline" onMouseLeave={() => setTip(null)}>
        <div className="timeline-hours" style={{ height: H }}>
          {Array.from({ length: Math.floor(span / 3) + 1 }, (_, i) => minH + i * 3).filter(h => h <= maxH).map(h => (
            <span key={h} style={{ top: ((h - minH) / span) * H }}>{String(h % 24).padStart(2, '0')}</span>
          ))}
        </div>
        {DAY_NAMES.map((name, d) => {
          const isToday = offset === 0 && d === (new Date().getDay() + 6) % 7
          return (
            <div key={d} className="timeline-day">
              <div className={`timeline-col ${isToday ? 'today' : ''}`} style={{ height: H }}>
                {Array.from({ length: Math.floor(span / 3) + 1 }, (_, i) => (
                  <i key={i} className="timeline-grid" style={{ top: (i * 3 / span) * H }} />
                ))}
                {pieces.filter(p => p.day === d).map((p, i) => (
                  <button key={i} className="timeline-block" style={{ top: y(p.from), height: Math.max(3, y(p.to) - y(p.from)), background: colorOf(p.t) }}
                    onMouseEnter={() => setTip({ p, d })} onFocus={() => setTip({ p, d })} onClick={() => setTip(t => t?.p === p ? null : { p, d })}
                    aria-label={`${name}: ${p.t || 'Buch'}, ${hhmm(p.s)}–${hhmm(p.e)}`} />
                ))}
              </div>
              <span className={`timeline-label ${isToday ? 'today' : ''}`}>{name}</span>
            </div>
          )
        })}
      </div>
      {tip && (
        <p className="timeline-tip small">
          <i className="sw" style={{ background: colorOf(tip.p.t) }} /> <b>{tip.p.t || 'Buch'}</b> · {DAY_NAMES[tip.d]} {hhmm(tip.p.s)}–{hhmm(tip.p.e)}
          {' '}({duration((tip.p.e - tip.p.s) / 1000)}, {tip.p.k === 'listen' ? 'gehört' : 'gelesen'})
        </p>
      )}
      {books.length ? (
        <ul className="timeline-legend">
          {books.slice(0, 6).map(b => (
            <li key={b.title}><i className="sw" style={{ background: b.color }} /><span className="tl-title">{b.title || 'Buch'}</span><span className="muted">{duration(b.sec)}</span></li>
          ))}
          {books.length > 6 && <li><i className="sw" style={{ background: 'var(--muted)' }} /><span className="tl-title">Andere</span><span className="muted">{duration(books.slice(6).reduce((n, b) => n + b.sec, 0))}</span></li>}
        </ul>
      ) : <p className="muted small">In dieser Woche noch nichts gelesen oder gehört.</p>}
      <p className="muted small">Uhrzeiten werden seit diesem Update aufgezeichnet.</p>
    </section>
  )
}

// ---- Bücher-Verlauf: wann welches Buch gelesen wurde ----
function BookHistory({ sessions, totals }) {
  const list = useMemo(() => {
    const m = new Map()
    for (const x of sessions) {
      const t = x.t || 'Buch'
      const o = m.get(t) ?? { title: t, first: x.s, last: x.e, days: new Set(), kind: new Set(), sesSec: 0 }
      o.first = Math.min(o.first, x.s); o.last = Math.max(o.last, x.e); o.sesSec += (x.e - x.s) / 1000
      o.days.add(dayKey(new Date(x.s))); o.kind.add(x.k)
      m.set(t, o)
    }
    // Bücher mit Gesamtzeit, aber (noch) ohne Zeiträume auch zeigen
    for (const b of totals) if (!m.has(b.title)) m.set(b.title, { title: b.title, first: null, last: null, days: new Set(), kind: new Set([b.type === 'audiobook' ? 'listen' : 'read']) })
    return [...m.values()]
      .map(o => ({ ...o, sec: Math.max(o.sesSec ?? 0, (() => { const t = totals.find(b => b.title === o.title); return t ? total(t) : 0 })()) }))
      .sort((a, b) => (b.last ?? 0) - (a.last ?? 0) || b.sec - a.sec)
  }, [sessions, totals])
  if (!list.length) return null
  const fmt = t => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })
  const max = Math.max(...list.map(b => b.sec), 1)
  return (
    <section className="stats-card">
      <h2>Bücher</h2>
      <ol className="top-books">
        {list.map(b => (
          <li key={b.title}>
            <div className="top-book-head">
              <span className="top-book-title">{b.kind.has('listen') && !b.kind.has('read') && <Icon name="headphones" size={14} />} {b.title}</span>
              <span className="muted small">{duration(b.sec)}</span>
            </div>
            <div className="top-book-bar"><span style={{ width: `${(b.sec / max) * 100}%` }} /></div>
            <div className="muted small book-when">
              {b.last ? <>zuletzt {fmt(b.last)}{b.first && dayKey(new Date(b.first)) !== dayKey(new Date(b.last)) ? ` · seit ${fmt(b.first)}` : ''} · an {b.days.size} {b.days.size === 1 ? 'Tag' : 'Tagen'}</> : 'vor der Zeit-Aufzeichnung gelesen'}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

// „Deine Lesezeit“: heute und Streak, Monat mit Covern, Woche, Bücher, gelesene Bücher im Regal.
// Uhrzeiten, Kalender und Summen sind unter „Mehr Zahlen“ eingeklappt.
import { useEffect, useMemo, useState } from 'react'
import { paceSummary } from '../services/pace.js'
import { useVocab, isDue } from '../services/vocab.js'
import Icon from '../components/Icon.jsx'
import { navigate } from '../lib/router.js'
import { useStats, dayKey } from '../services/stats.js'
import { listBooks } from '../db/db.js'
import { useSyncState } from '../services/sync/sync.js'
import { useHardcover, readBooksCached, refreshReadBooks, refreshReadingDays } from '../services/hardcover/hardcover.js'
import { buildReadShelf } from '../services/hardcover/readShelf.js'
import { usePrivate } from '../services/privateMode.js'
import Cover from '../components/Cover.jsx'
import Sheet from '../components/Sheet.jsx'
import Plant from '../library/Plant.jsx'
import ReadSheet from '../library/ReadSheet.jsx'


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
  const stats = useStats()
  // Private Bücher erscheinen nur, wenn das private Regal gerade offen ist
  const priv = usePrivate()
  const [privateBooks, setPrivateBooks] = useState({ ids: new Set(), titles: new Set() })
  useEffect(() => {
    listBooks().then(bs => { const p = bs.filter(b => b.private); setPrivateBooks({ ids: new Set(p.map(b => b.id)), titles: new Set(p.map(b => b.title)) }) })
  }, [])
  const isPrivate = x => privateBooks.ids.has(x.b) || privateBooks.titles.has(x.t ?? x.title)
  const s = priv.unlocked ? stats : {
    ...stats,
    sessions: stats.sessions.filter(x => !isPrivate(x)),
    bookTotals: stats.bookTotals.filter(b => !isPrivate(b)),
    topBooks: stats.topBooks.filter(b => !isPrivate(b)),
  }
  useEffect(() => { refreshReadingDays() }, [])
  // Lesetage von Hardcover sind geschätzt: „ca.“ davor, und keine Uhrzeiten
  const todayEst = s.sessions.some(x => x.est && dayKey(new Date(x.s)) === dayKey())
  const goalSec = s.goal * 60
  const todaySec = total(s.today)
  const ring = Math.min(1, todaySec / goalSec)
  const left = Math.max(1, Math.ceil((goalSec - todaySec) / 60))

  return (
    <div className="stats">
      <header className="stats-header">
        <button className="icon-btn" onClick={() => navigate('/')} aria-label="Zur Bibliothek"><Icon name="back" /></button>
        <h1>Deine Lesezeit</h1>
      </header>

      <section className="stats-card today-card">
        <div className="today-main">
          <div className="goal-ring" style={{ '--p': ring }} role="img"
            aria-label={`Heute ${duration(todaySec)} von ${s.goal} Minuten Tagesziel`}>
            <div><b>{Math.floor(todaySec / 60)}</b></div>
          </div>
          <div>
            <h2>{s.metToday ? 'Tagesziel erreicht' : `Noch ${left} ${left === 1 ? 'Minute' : 'Minuten'}`}</h2>
            <div className="muted small">{s.metToday ? `heute ${todayEst ? 'ca. ' : ''}${duration(todaySec)} (Ziel: ${s.goal} Min.)` : `bis zum Tagesziel (${s.goal} Min.)`}</div>
          </div>
        </div>
        <div className="today-streak">
          <span><Icon name="flame" size={20} className={s.streak ? 'flame-on' : 'flame-off'} /> {s.streak
            ? <><b>{s.streak} {s.streak === 1 ? 'Tag' : 'Tage'}</b> <span className="muted small">in Folge</span></>
            : <span className="muted small">Noch keine Tage in Folge</span>}</span>
          {s.longest > 0 && <span className="muted small">Rekord: {s.longest}</span>}
        </div>
      </section>

      <MonthCovers sessions={s.sessions} days={s.days} goalSec={goalSec} />
      <WeekChart days={s.days} goalSec={goalSec} />
      <BookHistory sessions={qualifying(s.sessions, goalSec)} allSessions={s.sessions} totals={s.bookTotals} goalSec={goalSec} />
      <VocabCard />

      <details className="stats-card stats-more">
        <summary>
          <span><h2>Mehr Zahlen</h2><span className="muted small">Uhrzeiten, 18 Wochen, Summen, Lesetempo</span></span>
          <Icon name="chevron" size={18} />
        </summary>
        <WeekTimeline sessions={qualifying(s.sessions.filter(x => !x.est), goalSec)} />
        <Calendar days={s.days} goalSec={goalSec} />
        <section className="stats-card">
          <h2>Summen</h2>
          <table className="stats-table">
            <thead><tr><th></th><th>Lesen</th><th>Hören</th><th>Gesamt</th></tr></thead>
            <tbody>
              {[['Heute', s.today], ['Diese Woche', s.week], ['Dieser Monat', s.month], ['Insgesamt', s.all]].map(([label, v]) => (
                <tr key={label}><th>{label}</th><td>{duration(v.read, true)}</td><td>{duration(v.listen, true)}</td><td><b>{duration(total(v), true)}</b></td></tr>
              ))}
            </tbody>
          </table>
          <PaceLine />
        </section>
      </details>

      <ReadShelf showPrivate={priv.unlocked} />
    </div>
  )
}

// Diese Woche (Mo–So) als gestapelte Balken (Lesen / Hören) mit Ziellinie
function WeekChart({ days, goalSec }) {
  const [hover, setHover] = useState(null)
  const list = useMemo(() => Array.from({ length: 7 }, (_, i) => {
    const d = addDays(mondayOf(new Date()), i)
    const k = dayKey(d)
    // Tage unter dem Tagesziel erscheinen nirgends in der Statistik
    return { key: k, label: DAY_NAMES[i], today: k === dayKey(), ...(total(days[k]) >= goalSec ? days[k] : { read: 0, listen: 0 }) }
  }), [days, goalSec])
  const sum = list.reduce((n, d) => n + total(d), 0)
  const max = Math.max(goalSec * 1.25, ...list.map(total), 60)
  const H = 100

  return (
    <section className="stats-card">
      <div className="card-head">
        <h2>Diese Woche</h2>
        <span className="card-value">{sum ? duration(sum, true) : ''}</span>
      </div>
      {!sum && <p className="muted small">Noch kein Tag mit erreichtem Tagesziel.</p>}
      {sum > 0 && <><div className="week-chart" style={{ height: H + 24 }} onMouseLeave={() => setHover(null)}>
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
              <span className={`week-label ${d.today ? 'today' : ''}`}>{d.label}</span>
              {hover === d.key && (
                <span className="tip" role="tooltip">
                  <b>{d.label}</b><br />Lesen {duration(d.read)}<br />Hören {duration(d.listen)}
                </span>
              )}
            </button>
          )
        })}
      </div>
      <div className="legend">
        <span><i className="sw sw-read" />Lesen</span>
        <span><i className="sw sw-listen" />Hören</span>
      </div>
      </>}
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
  // nur Tage mit erreichtem Tagesziel – je mehr, desto kräftiger
  const level = sec => sec < goalSec ? 0 : sec < goalSec * 2 ? 1 : sec < goalSec * 4 ? 2 : sec < goalSec * 8 ? 3 : 4
  const met = c => c.sec >= goalSec ? duration(c.sec) : 'Ziel nicht erreicht'
  const hovered = cells.find(c => c.key === hover)

  return (
    <section className="stats-card">
      <div className="card-head">
        <h2>Kalender</h2>
        <span className="muted small">
          {hovered ? `${hovered.date.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })}: ${met(hovered)}` : 'letzte 18 Wochen'}
        </span>
      </div>
      <div className="calendar" style={{ gridTemplateColumns: `repeat(${weeks}, 1fr)` }} onMouseLeave={() => setHover(null)}>
        {cells.map(c => (
          <span key={c.key} className={`cal-cell l${c.future ? 'x' : level(c.sec)}`}
            onMouseEnter={() => setHover(c.key)} onClick={() => setHover(c.key)}
            title={`${c.date.toLocaleDateString('de-DE')}: ${met(c)}`} />
        ))}
      </div>
      <div className="cal-legend muted small">
        Ziel erreicht <span className="cal-cell l1" /><span className="cal-cell l2" /><span className="cal-cell l3" /><span className="cal-cell l4" /> mehr
      </div>
    </section>
  )
}

// Kurzes Reintippen weglassen: nur Zeiträume von Büchern, in denen an dem Tag
// insgesamt mindestens so lange gelesen/gehört wurde wie das Tagesziel
function qualifying(sessions, goalSec) {
  const sum = new Map()
  const key = x => `${dayKey(new Date(x.s))}|${x.b ?? x.t}`
  for (const x of sessions) sum.set(key(x), (sum.get(key(x)) ?? 0) + (x.e - x.s) / 1000)
  return sessions.filter(x => sum.get(key(x)) >= goalSec)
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
      ) : null}
    </section>
  )
}

// ---- Bücher-Verlauf: wann welches Buch gelesen wurde ----
function BookHistory({ sessions, allSessions, totals, goalSec }) {
  const { resolve } = useBookGroups()
  const [all, setAll] = useState(false)
  const allTitles = useMemo(() => new Set(allSessions.map(x => x.t)), [allSessions])
  const list = useMemo(() => {
    const m = new Map()
    for (const x of sessions) {
      const t = x.t || 'Buch'
      const o = m.get(t) ?? { title: t, id: x.b, first: x.s, last: x.e, days: new Set(), kind: new Set(), sesSec: 0, est: false }
      o.first = Math.min(o.first, x.s); o.last = Math.max(o.last, x.e); o.sesSec += (x.e - x.s) / 1000
      o.days.add(dayKey(new Date(x.s))); o.kind.add(x.k); o.est ||= !!x.est
      m.set(t, o)
    }
    // Bücher mit Gesamtzeit, aber (noch) ohne Zeiträume auch zeigen – nur, wenn es mehr war als kurzes Reintippen
    for (const b of totals) if (!m.has(b.title) && total(b) >= goalSec && !allTitles.has(b.title)) m.set(b.title, { title: b.title, first: null, last: null, days: new Set(), kind: new Set([b.type === 'audiobook' ? 'listen' : 'read']) })
    return [...m.values()]
      .map(o => ({ ...o, sec: Math.max(o.sesSec ?? 0, (() => { const t = totals.find(b => b.title === o.title); return t ? total(t) : 0 })()) }))
      .sort((a, b) => (b.last ?? 0) - (a.last ?? 0) || b.sec - a.sec)
  }, [sessions, totals, allTitles, goalSec])
  if (!list.length) return null
  const fmt = t => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })
  const max = Math.max(...list.map(b => b.sec), 1)
  return (
    <section className="stats-card">
      <h2>Bücher</h2>
      <ol className="top-books">
        {(all ? list : list.slice(0, 5)).map(b => (
          <li key={b.title}>
            <span className="top-book-cover"><Cover book={resolve({ b: b.id, t: b.title }).book} /></span>
            <div className="top-book-info">
              <span className="top-book-title">{b.title}</span>
              <span className="muted small">
                {b.est ? 'ca. ' : ''}{duration(b.sec)}{b.days.size ? ` an ${b.days.size} ${b.days.size === 1 ? 'Tag' : 'Tagen'} · zuletzt ${fmt(b.last)}` : ''}
              </span>
              <div className="top-book-bar"><span style={{ width: `${(b.sec / max) * 100}%` }} /></div>
            </div>
          </li>
        ))}
      </ol>
      {list.length > 5 && <button className="btn small top-books-more" onClick={() => setAll(a => !a)}>{all ? 'Weniger anzeigen' : `Alle ${list.length} Bücher anzeigen`}</button>}
    </section>
  )
}

// ---- Monatskalender mit Covern: an welchen Tagen welches Buch ----
// Normales Monatsraster; alle Cover gleich groß, mehrere stehen hintereinander (das meistgelesene vorn rechts).
// Buchpaare (E-Book + Hörbuch) zählen als ein Buch.
function useBookGroups() {
  const [books, setBooks] = useState([])
  const { covers } = useStats()   // Cover echter Bücher von Hardcover
  useEffect(() => { listBooks().then(setBooks) }, [])
  return useMemo(() => {
    const bySync = new Map(books.filter(b => b.syncKey).map(b => [b.syncKey, b]))
    const byId = new Map(books.map(b => [b.id, b]))
    const byTitle = new Map(books.map(b => [b.title, b]))
    // Gruppe je Buch: bei Buchpaaren gemeinsamer Schlüssel, Cover vom E-Book
    const groupOf = b => {
      const partner = b.pair?.partnerKey ? bySync.get(b.pair.partnerKey) : null
      if (!partner) return { key: b.syncKey || b.id, book: b }
      const key = [b.syncKey, partner.syncKey].sort().join('|')
      return { key, book: b.type === 'epub' ? b : partner }
    }
    const resolve = x => {
      const b = byId.get(x.b) ?? byTitle.get(x.t)
      return b ? groupOf(b) : { key: 't:' + (x.t || '?'), book: { id: 't:' + x.t, title: x.t || 'Buch', ...covers[x.t] } }
    }
    return { resolve }
  }, [books, covers])
}

function MonthCovers({ sessions, days: dayTotals, goalSec }) {
  const [offset, setOffset] = useState(0)
  const [openDay, setOpenDay] = useState(null)
  const { resolve } = useBookGroups()
  const first = new Date(); first.setHours(0, 0, 0, 0); first.setDate(1); first.setMonth(first.getMonth() + offset)
  const nextMonth = new Date(first); nextMonth.setMonth(first.getMonth() + 1)

  // je Tag: Bücher mit Lese- und Hörzeit
  const days = useMemo(() => {
    const out = new Map() // dayKey → Map(groupKey → { book, read, listen })
    for (const x of sessions) {
      if (x.e <= first.getTime() || x.s >= nextMonth.getTime()) continue
      const g = resolve(x)
      for (let t = new Date(x.s).setHours(0, 0, 0, 0); t < x.e; t = addDays(new Date(t), 1).getTime()) {
        const s = Math.max(x.s, t), e = Math.min(x.e, addDays(new Date(t), 1).getTime())
        if (e <= s) continue
        const k = dayKey(new Date(t))
        const m = out.get(k) ?? new Map()
        const o = m.get(g.key) ?? { book: g.book, read: 0, listen: 0, est: false }
        o[x.k === 'listen' ? 'listen' : 'read'] += (e - s) / 1000
        o.est ||= !!x.est
        m.set(g.key, o)
        out.set(k, m)
      }
    }
    return out
  }, [sessions, first.getTime(), resolve]) // eslint-disable-line react-hooks/exhaustive-deps

  const lead = (first.getDay() + 6) % 7
  const count = Math.round((nextMonth - first) / 864e5)
  const cells = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, i) => addDays(first, i))]
  const todayKey = dayKey()
  // Bücher, in denen an dem Tag mindestens so lange gelesen wurde wie das Tagesziel –
  // wurde das Ziel nur mit mehreren Büchern zusammen erreicht: das meistgelesene
  const entries = k => {
    const all = [...(days.get(k)?.values() ?? [])].sort((a, b) => (b.read + b.listen) - (a.read + a.listen))
    const enough = all.filter(e => e.read + e.listen >= goalSec)
    return enough.length ? enough : all.slice(0, 1)
  }
  const monthName = first.toLocaleDateString('de-DE', first.getFullYear() === new Date().getFullYear() ? { month: 'long' } : { month: 'long', year: 'numeric' })
  const readDays = cells.filter(d => d && total(dayTotals[dayKey(d)]) >= goalSec).length

  return (
    <section className="stats-card">
      <div className="card-head">
        <h2>{monthName}</h2>
        <div className="week-nav">
          <button className="icon-btn small" onClick={() => setOffset(o => o - 1)} aria-label="Voriger Monat"><Icon name="back" size={16} /></button>
          <span className="muted small">{readDays} {readDays === 1 ? 'Lesetag' : 'Lesetage'}</span>
          <button className="icon-btn small" onClick={() => setOffset(o => Math.min(0, o + 1))} disabled={offset === 0} aria-label="Nächster Monat"><Icon name="back" size={16} style={{ transform: 'scaleX(-1)' }} /></button>
        </div>
      </div>
      <div className="month-grid">
        {DAY_NAMES.map(d => <span key={d} className="month-wd" aria-hidden="true">{d}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={'x' + i} />
          const k = dayKey(d)
          const list = total(dayTotals[k]) >= goalSec ? entries(k) : []
          return (
            <button key={k} className={`month-day ${k === todayKey ? 'today' : ''}`} disabled={!list.length} onClick={() => setOpenDay(k)}
              aria-label={`${d.getDate()}.${list.length ? ': ' + list.map(e => e.book.title).join(', ') : ''}`}>
              <span className="month-num">{d.getDate()}</span>
              <span className="month-books">
                {list.slice(0, 3).reverse().map(e => <span key={e.book.id} className="month-book-cover"><Cover book={e.book} /></span>)}
              </span>
            </button>
          )
        })}
      </div>
      {openDay && (
        <Sheet title={new Date(openDay + 'T12:00').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })} onClose={() => setOpenDay(null)}>
          <ul className="day-books">
            {entries(openDay).map(e => (
              <li key={e.book.id}>
                <span className="day-cover"><Cover book={e.book} /></span>
                <span className="day-info">
                  <b>{e.book.title}</b>
                  <span className="muted small">{[e.read >= 30 && `Gelesen ${e.est ? 'ca. ' : ''}${duration(e.read)}${e.est ? ' (Seiten von Hardcover)' : ''}`, e.listen >= 30 && `Gehört ${duration(e.listen)}`].filter(Boolean).join(' · ') || duration(e.read + e.listen)}</span>
                </span>
                <span className="day-total">{e.est ? 'ca. ' : ''}{duration(e.read + e.listen)}</span>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </section>
  )
}

// ---- „Gelesen“ (selbst markiert, in der App oder auf Hardcover): ein Bücherschrank mit einem Fach pro Monat ----
const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']

function ReadShelf({ showPrivate }) {
  const thisYear = new Date().getFullYear()
  const [year, setYear] = useState(thisYear)
  const [open, setOpen] = useState(null)       // Buch: Übersicht der Markierungen
  const [month, setMonth] = useState(null)     // Fach mit mehreren Büchern: Liste
  const [data, setData] = useState(null)
  const { dataVersion } = useSyncState()
  // Gelesene Bücher von Hardcover: erst der gespeicherte Stand, dann der neue
  const { signedIn, error: hcError } = useHardcover()
  const [hcBooks, setHcBooks] = useState(readBooksCached)
  useEffect(() => {
    let alive = true
    setHcBooks(readBooksCached())
    refreshReadBooks().then(list => { if (alive && list) setHcBooks(list) })
    return () => { alive = false }
  }, [signedIn])
  useEffect(() => {
    let alive = true
    listBooks().then(books => { if (alive) setData(buildReadShelf(books, hcBooks, showPrivate)) })
    return () => { alive = false }
  }, [showPrivate, dataVersion, hcBooks])
  if (!data) return null
  const inYear = data.list.filter(x => new Date(x.at).getFullYear() === year).sort((a, b) => a.at - b.at)
  const minYear = Math.min(thisYear, ...data.list.map(x => new Date(x.at).getFullYear()))
  const months = MONTHS.map((_, m) => inYear.filter(x => new Date(x.at).getMonth() === m))
  // Datei auf diesem Gerät? (beim Buchpaar reicht eines von beiden)
  const local = open && [open, open.partner].find(b => b && b.fileStored !== false)

  return (
    <section className="stats-card read-shelf">
      <div className="card-head">
        <h2>Gelesen {year}</h2>
        <div className="week-nav">
          {minYear < thisYear && <>
            <button className="icon-btn small" onClick={() => setYear(y => y - 1)} disabled={year <= minYear} aria-label="Voriges Jahr"><Icon name="back" size={16} /></button>
            <button className="icon-btn small" onClick={() => setYear(y => y + 1)} disabled={year >= thisYear} aria-label="Nächstes Jahr"><Icon name="back" size={16} style={{ transform: 'scaleX(-1)' }} /></button>
          </>}
          <span className="read-count">{inYear.length}</span>
        </div>
      </div>
      <div className="bookcase">
        {months.map((list, m) => (
          <button key={m} className="bookcase-box" disabled={!list.length}
            onClick={() => list.length === 1 ? setOpen(list[0].book) : setMonth(m)}
            aria-label={`${MONTHS[m]}: ${list.length ? list.map(x => x.book.title).join(', ') : 'keine Bücher'}`}>
            <span className="bookcase-books">
              {list.length
                ? list.map(x => <span key={x.key} className="bookcase-book"><Cover book={x.book} /></span>)
                : <span className="bookcase-plant" aria-hidden="true"><Plant seed={year * 12 + m * 7} /></span>}
            </span>
            <span className="bookcase-label">{MONTHS[m]}</span>
          </button>
        ))}
      </div>
      <p className="muted small">{inYear.length ? 'Fach antippen: deine Bücher und Markierungen' : 'Noch kein Buch als gelesen markiert. Das geht in der Bibliothek beim Buch über „…“ → „Gelesen“ oder bei Hardcover.'}</p>
      {data.undated > 0 && <p className="muted small">{data.undated === 1 ? '1 gelesenes Buch hat' : `${data.undated} gelesene Bücher haben`} bei Hardcover kein Lesedatum und {data.undated === 1 ? 'fehlt' : 'fehlen'} deshalb hier. Trag es dort nach, dann {data.undated === 1 ? 'erscheint es' : 'erscheinen sie'} im Schrank.</p>}
      {signedIn && hcError && <p className="muted small">{hcError}</p>}
      {month != null && !open && (
        <Sheet title={`${MONTHS[month]} ${year}`} onClose={() => setMonth(null)}>
          <ul className="day-books">
            {months[month].map(x => (
              <li key={x.key}>
                <button className="month-book" onClick={() => setOpen(x.book)}>
                  <span className="day-cover"><Cover book={x.book} /></span>
                  <span className="day-info"><b>{x.book.title}</b><span className="muted small">{x.book.author}</span></span>
                  <span className="muted small">{new Date(x.at).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}</span>
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
      {open && (
        <ReadSheet book={open} loaded={!!local} onClose={() => setOpen(null)}
          onOpen={local ? () => navigate(local.type === 'audiobook' ? `/listen/${local.id}` : `/read/${local.id}`) : null} />
      )}
    </section>
  )
}

// Eigenes Lesetempo (E-Books), gemessen beim Umblättern
function PaceLine() {
  const p = paceSummary()
  return (
    <p className="pace-line">
      <span>Lesetempo</span>
      {p ? <b>ca. {p.pagesPerHour} Seiten pro Stunde</b> : <span className="muted small">wird noch gemessen …</span>}
    </p>
  )
}

// Vokabeln: wie viele sind fällig? (nur sichtbar, wenn es welche gibt)
function VocabCard() {
  const all = useVocab()
  if (!all.length) return null
  const due = all.filter(v => isDue(v)).length
  return (
    <button className="stats-card vocab-card" onClick={() => navigate('/vocab')}>
      <span>
        <b>Vokabeln</b>
        <span className="muted small">{due ? `${due} zum Wiederholen` : 'alles wiederholt 🎉'} · {all.length} insgesamt</span>
      </span>
      <span className={`btn small ${due ? 'btn-primary' : ''}`}>{due ? 'Üben' : 'Ansehen'}</span>
    </button>
  )
}

// „Nur hören“ bei Büchern zum Mitlesen (Storyteller): große Hörbuch-Ansicht
// mit Cover, Kapitel, 30 Sek. vor/zurück, Geschwindigkeit und Sleep-Timer.
// Darunter läuft das Buch unsichtbar mit – zurück im Text ist man genau beim
// Satz, der gerade gesprochen wird.
import { useEffect, useState } from 'react'
import Icon from '../components/Icon.jsx'
import Cover from '../components/Cover.jsx'
import { CarView } from '../player/CarMode.jsx'
import { RateSheet, SleepSheet, sleepLabelOf } from './ReadaloudBar.jsx'

const clock = s => {
  s = Math.max(0, Math.round(s || 0))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

export default function ListenView({ loading, book, ra, playing, rate, sleep, chapter, sentence, fraction,
  onToggle, onRate, onSleep, onChapters, onPrevChapter, onNextChapter, onMark, onText, onBack }) {
  const [panel, setPanel] = useState(null)        // 'rate' | 'sleep'
  const [time, setTime] = useState({ pos: 0, dur: 0 })
  const [scrub, setScrub] = useState(null)
  const [car, setCar] = useState(false)           // Autofahr-Modus

  // Zeit im Kapitel 2× pro Sekunde neu anzeigen (nur solange die Ansicht offen ist)
  useEffect(() => {
    const tick = () => { if (ra && document.visibilityState === 'visible') setTime(ra.chapterTime()) }
    tick()
    const t = setInterval(tick, 500)
    return () => clearInterval(t)
  }, [ra])

  const pos = scrub ?? time.pos
  const commit = () => { if (scrub != null) { ra?.seekChapter(scrub); setScrub(null) } }

  return (
    <div className="player listen-view" role="dialog" aria-label="Hören">
      <header className="player-top">
        <button className="icon-btn" onClick={onBack} aria-label="Zur Bibliothek"><Icon name="back" /></button>
        <span className="player-top-title">Hören</span>
        <button className="icon-btn" onClick={() => setCar(true)} aria-label="Autofahr-Modus" title="Autofahr-Modus"><Icon name="car" /></button>
        <button className="btn listen-text-btn" onClick={onText} title="Im Text mitlesen">
          <Icon name="book" size={16} /> Mitlesen
        </button>
      </header>

      <div className="player-body">
        <div className="player-cover"><Cover book={book} /></div>

        <div className="player-info">
          <h1>{book?.title}</h1>
          {book?.author && <p className="muted">{book.author}</p>}
          {chapter && <p className="player-chapter">{chapter}</p>}
        </div>

        {(loading || sentence) && <p className="listen-sentence" role={loading ? 'status' : undefined}>{loading ? 'Ton für dieses Kapitel wird geladen …' : sentence}</p>}

        <div className="player-scrub">
          <input type="range" className="slider" min="0" max={time.dur || 1} step="1" value={pos}
            style={{ '--p': `${time.dur ? Math.min(100, (pos / time.dur) * 100) : 0}%` }}
            aria-label="Position im Kapitel"
            onChange={e => setScrub(parseFloat(e.target.value))}
            onPointerUp={commit} onKeyUp={commit} onTouchEnd={commit} />
          <div className="player-times">
            <span>{clock(pos)}</span>
            <span>-{clock(time.dur - pos)}</span>
          </div>
          <p className="player-total muted">{Math.round((fraction ?? 0) * 100)} % im Buch</p>
        </div>

        <div className="player-controls">
          <button className="icon-btn" onClick={onPrevChapter} aria-label="Kapitelanfang / voriges Kapitel"><Icon name="prevChapter" size={24} /></button>
          <button className="icon-btn big" onClick={() => ra?.seekBy(-30)} aria-label="30 Sekunden zurück"><Icon name="back30" size={36} /></button>
          <button className={`play-btn ${loading ? 'is-loading' : ''}`} aria-busy={!!loading} onClick={onToggle} aria-label={playing ? 'Pause' : 'Abspielen'}>
            <Icon name={playing ? 'pause' : 'play'} size={34} />
          </button>
          <button className="icon-btn big" onClick={() => ra?.seekBy(30)} aria-label="30 Sekunden vor"><Icon name="fwd30" size={36} /></button>
          <button className="icon-btn" onClick={onNextChapter} aria-label="Nächstes Kapitel"><Icon name="nextChapter" size={24} /></button>
        </div>

        <div className="player-extras">
          <button className="btn" onClick={() => setPanel('rate')}>{rate.toLocaleString('de-DE')}×</button>
          <button className={`btn ${sleep ? 'btn-active' : ''}`} onClick={() => setPanel('sleep')}>
            <Icon name="moon" size={16} /> {sleepLabelOf(sleep) ?? 'Sleep-Timer'}
          </button>
          <button className="btn" onClick={onChapters}><Icon name="list" size={16} /> Kapitel</button>
        </div>
      </div>

      {car && <CarView title={chapter || book?.title} remaining={(time.dur - time.pos) / (rate || 1)} position={time.pos} playing={playing}
        onToggle={onToggle} onSkip={d => ra?.seekBy(d)} onPrev={onPrevChapter} onNext={onNextChapter} onMark={onMark} onClose={() => setCar(false)} />}
      {panel === 'rate' && <RateSheet rate={rate} onRate={onRate} onClose={() => setPanel(null)} />}
      {panel === 'sleep' && <SleepSheet sleep={sleep} onSleep={onSleep} onClose={() => setPanel(null)} />}
    </div>
  )
}

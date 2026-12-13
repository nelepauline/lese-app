// Hinweise oben in der Bibliothek: „Neue Version bereit“ und „Was ist neu“.
import { useEffect, useState } from 'react'
import { unseenNews, markNewsSeen, CURRENT } from '../news.js'
import { useUpdateReady } from '../services/appUpdate.js'
import { useAudio } from '../player/AudioProvider.jsx'

export function NewsList({ news, showVersion }) {
  return news.map(n => (
    <div key={n.version}>
      {showVersion && <b className="small">Version {n.version}</b>}
      <ul className="news-list">{n.items.map(t => <li key={t}>{t}</li>)}</ul>
    </div>
  ))
}

export default function NewsCard({ isNew }) {
  const ready = useUpdateReady()
  const audio = useAudio()
  const [news, setNews] = useState(unseenNews)
  // Ganz neue Bibliothek: es gibt nichts, womit man vergleichen könnte
  useEffect(() => { if (isNew) { markNewsSeen(); setNews([]) } }, [isNew])

  if (ready) {
    return (
      <div className="notice news-card" role="status">
        <b>Neue Version bereit</b>
        <span className="small">{audio.playing ? 'Das Hörbuch hält beim Neustart kurz an. Deine Stelle bleibt gespeichert.' : 'Einmal neu starten, dann ist sie da.'}</span>
        <button className="btn btn-primary" onClick={() => { audio.pause?.(); setTimeout(() => location.reload(), 300) }}>Neu starten</button>
      </div>
    )
  }
  if (!news.length || isNew) return null
  return (
    <div className="notice news-card">
      <b>Was ist neu{news.length === 1 ? ` in Version ${CURRENT.version}` : ''}</b>
      <NewsList news={news} showVersion={news.length > 1} />
      <button className="btn" onClick={() => { markNewsSeen(); setNews([]) }}>Verstanden</button>
    </div>
  )
}

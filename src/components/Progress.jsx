// Ladeanzeige: sagt, was gerade passiert. Der Balken zeigt Schritte, die
// wirklich fertig sind. Wo die App den Stand nicht kennt, läuft er nur durch.
import { useEffect, useState } from 'react'

export default function Progress({ title, text, done, total, slowHint, className = '' }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    setSlow(false)
    if (!slowHint) return
    const t = setTimeout(() => setSlow(true), 6000)
    return () => clearTimeout(t)
  }, [slowHint, title, text])
  const known = total > 1
  return (
    <div className={`progress-box ${className}`} role="status" aria-live="polite">
      {title && <b className="progress-title">{title}</b>}
      <span className="small">{text}</span>
      <div className={`progress-track ${known ? '' : 'running'}`}><i style={known ? { width: `${Math.max(4, (done / total) * 100)}%` } : undefined} /></div>
      {slow && <span className="muted small">{slowHint}</span>}
    </div>
  )
}

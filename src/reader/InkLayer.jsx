// Zeichnen auf der Buchseite: durchsichtige Ebene über dem Text.
// Nur der Apple Pencil zeichnet. Mit dem Finger wischen = blättern.
// Die Leiste steht am Rand, links oder rechts.
import { useEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { pathOf, strokeEl } from '../services/inks.js'

const COLORS = ['#1f1f1f', '#d9534f', '#2a78d6', '#2f9e57', '#e0a100', '#8b5cc7']
const PEN_KEY = 'lese-app:pen'
const load = () => { try { return { color: COLORS[1], tool: 'pen', ...JSON.parse(localStorage.getItem(PEN_KEY)) } } catch { return { color: COLORS[1], tool: 'pen' } } }
const REST = 400       // ms nach einem Strich: Berührung ist wohl der Handballen

export default function InkLayer({ dark, onStroke, onErase, onUndo, onTurn, onDone }) {
  const [pen, setPen] = useState(load)
  const penRef = useRef(pen)
  penRef.current = pen
  const [hint, setHint] = useState(false)      // mit dem Finger getippt
  const layer = useRef(), svg = useRef()
  const cbs = useRef({})
  cbs.current = { onStroke, onErase, onTurn }
  const set = p => setPen(v => { const n = { ...v, ...p }; try { localStorage.setItem(PEN_KEY, JSON.stringify(n)) } catch { /* egal */ } return n })

  useEffect(() => {
    const el = layer.current
    let cur = null, swipe = null, lastPen = -Infinity, hintTimer
    const styleNow = () => {
      const p = penRef.current
      return p.tool === 'marker' ? { c: p.color, w: 18, m: true } : { c: p.color, w: 2.2 }
    }
    const down = e => {
      if (e.button > 0) return
      if (e.pointerType !== 'pen') {
        if (!cur && !swipe && e.timeStamp - lastPen > REST) swipe = { id: e.pointerId, x: e.clientX, y: e.clientY }
        return
      }
      if (cur) return
      swipe = null        // Hand liegt schon auf: nicht blättern
      setHint(false)
      e.preventDefault()
      try { el.setPointerCapture(e.pointerId) } catch { /* egal */ }
      cur = { id: e.pointerId, erase: penRef.current.tool === 'eraser', pts: [e.clientX, e.clientY], style: styleNow() }
      if (cur.erase) { cbs.current.onErase(e.clientX, e.clientY); return }
      cur.el = strokeEl(cur.style, pathOf(cur.pts))
      svg.current.append(cur.el)
    }
    const move = e => {
      if (e.pointerId !== cur?.id) return
      e.preventDefault()
      const events = e.getCoalescedEvents?.() ?? []
      for (const x of events.length ? events : [e]) {
        if (cur.erase) { cbs.current.onErase(x.clientX, x.clientY); continue }
        if (Math.hypot(x.clientX - cur.pts.at(-2), x.clientY - cur.pts.at(-1)) >= 1.2) cur.pts.push(x.clientX, x.clientY)
      }
      cur.el?.setAttribute('d', pathOf(cur.pts))
    }
    const up = async e => {
      if (e.pointerId === swipe?.id) {
        const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y
        swipe = null
        if (e.type === 'pointerup' && Math.max(Math.abs(dx), Math.abs(dy)) > 50) cbs.current.onTurn(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : -1) : (dy < 0 ? 1 : -1))
        else if (e.type === 'pointerup') { setHint(true); clearTimeout(hintTimer); hintTimer = setTimeout(() => setHint(false), 2500) }
        return
      }
      if (e.pointerId !== cur?.id) return
      const done = cur
      cur = null
      lastPen = e.timeStamp
      if (done.erase) return
      // erst wegnehmen, wenn die gespeicherte Linie gezeichnet ist (kein Flackern)
      try { if (e.type === 'pointerup') await cbs.current.onStroke(done.pts, done.style) } finally { done.el.remove() }
    }
    const block = e => e.preventDefault()    // kein Scrollen, Markieren oder Kritzeln-Erkennen
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('touchstart', block, { passive: false })
    el.addEventListener('touchmove', block, { passive: false })
    return () => {
      clearTimeout(hintTimer)
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up)
      el.removeEventListener('touchstart', block); el.removeEventListener('touchmove', block)
    }
  }, [])

  const Tool = ({ id, label, children }) => (
    <button className={`ink-tool ${pen.tool === id ? 'active' : ''}`} onClick={() => set({ tool: id })} aria-label={label} title={label} aria-pressed={pen.tool === id}>{children}</button>
  )
  return (
    <>
      <div className="ink-layer" ref={layer}><svg ref={svg} aria-hidden="true" /></div>
      {hint && <div className="ink-hint" role="status">Zeichnen geht nur mit dem Apple Pencil. Wischen blättert.</div>}
      <div className={`ink-bar ${pen.side === 'right' ? 'ink-right' : ''}`} role="toolbar" aria-label="Zeichnen">
        <button className="ink-tool" onClick={() => onTurn(-1)} aria-label="Zurückblättern"><Icon name="back" size={18} /></button>
        {Tool({ id: 'pen', label: 'Stift', children: <Icon name="pen" size={20} /> })}
        {Tool({ id: 'marker', label: 'Textmarker', children: <Icon name="marker" size={20} /> })}
        {Tool({ id: 'eraser', label: 'Radierer', children: <Icon name="eraser" size={20} /> })}
        <span className="ink-colors">
          {COLORS.map((c, i) => {
            const real = i === 0 && dark ? '#e8e4dc' : c    // Schwarz wird auf dunkler Seite hell
            return <button key={c} className={pen.color === real ? 'active' : ''} style={{ background: real }} aria-label={`Farbe ${i + 1}`} onClick={() => set({ color: real, ...(pen.tool === 'eraser' ? { tool: 'pen' } : {}) })} />
          })}
        </span>
        <button className="ink-tool" onClick={onUndo} aria-label="Letzten Strich zurücknehmen" title="Rückgängig"><Icon name="undo" size={20} /></button>
        <button className="ink-tool" onClick={() => onTurn(1)} aria-label="Weiterblättern"><Icon name="chevron" size={18} /></button>
        <button className="ink-tool" onClick={() => set({ side: pen.side === 'right' ? 'left' : 'right' })} aria-label={`Leiste nach ${pen.side === 'right' ? 'links' : 'rechts'}`} title="Seite wechseln"><Icon name="swap" size={20} /></button>
        <button className="hl-done" onClick={onDone} aria-label="Zeichnen beenden"><Icon name="check" size={22} /></button>
      </div>
    </>
  )
}

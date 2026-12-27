// Bild mit den Fingern bewegen und vergrößern – flüssig, weil beim Ziehen nur
// eine Verschiebung geändert wird (das Bild wird nicht jedes Mal neu berechnet).
// Zwei Finger, Doppeltippen, Trackpad oder zoomBy() über die Knöpfe.
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'

const MAX = 10
export default forwardRef(function ZoomImage({ url, alt, overlay, placing, onPoint, onError }, ref) {
  const box = useRef(), img = useRef()
  const cb = useRef({})
  cb.current = { placing, onPoint }
  const api = useRef({})
  useImperativeHandle(ref, () => ({ zoomBy: f => api.current.zoomBy?.(f), reset: () => api.current.reset?.() }), [])

  useEffect(() => {
    const el = box.current, pic = img.current
    let W = 0, H = 0, w = 0, h = 0          // Rahmen und eingepasstes Bild
    let s = 1, x = 0, y = 0, frame = 0, anim = 0, rest = 0
    const pointers = new Map()
    let gesture = null, moved = false, lastTap = null, speed = null

    const clamp = () => {
      s = Math.min(MAX, Math.max(1, s))
      const bw = w * s, bh = h * s
      x = bw <= W ? (W - bw) / 2 : Math.min(0, Math.max(W - bw, x))
      y = bh <= H ? (H - bh) / 2 : Math.min(0, Math.max(H - bh, y))
    }
    const paint = () => {
      frame = 0
      pic.style.transform = `translate(${x}px, ${y}px) scale(${s})`
      el.style.setProperty('--x', `${x}px`); el.style.setProperty('--y', `${y}px`)
      el.style.setProperty('--w', `${w * s}px`); el.style.setProperty('--h', `${h * s}px`)
    }
    const draw = () => {
      clamp()
      pic.style.willChange = 'transform'
      clearTimeout(rest)
      rest = setTimeout(() => { pic.style.willChange = '' }, 250)   // danach wieder gestochen scharf
      frame ||= requestAnimationFrame(paint)
    }
    const fit = () => {
      if (!pic.naturalWidth && !pic.width) return
      const nw = pic.naturalWidth || 1000, nh = pic.naturalHeight || 1000
      const cx = w ? (W / 2 - x) / (w * s) : .5, cy = h ? (H / 2 - y) / (h * s) : .5
      W = el.clientWidth; H = el.clientHeight
      const f = Math.min(W / nw, H / nh)
      w = nw * f; h = nh * f
      pic.style.width = `${w}px`; pic.style.height = `${h}px`
      x = W / 2 - cx * w * s; y = H / 2 - cy * h * s
      pic.style.visibility = 'visible'
      draw()
    }
    // Stelle unter den Fingern bleibt unter den Fingern
    const zoomAt = (z, px, py) => {
      z = Math.min(MAX, Math.max(1, z))
      x = px - (px - x) * z / s; y = py - (py - y) * z / s; s = z
      draw()
    }
    const stop = () => { cancelAnimationFrame(anim); anim = 0 }
    const animate = (z, px, py) => {
      stop()
      const from = s, t0 = performance.now()
      const step = t => {
        const p = Math.min(1, Math.max(0, (t - t0) / 220))
        zoomAt(from * (z / from) ** (1 - (1 - p) ** 3), px, py)
        if (p < 1) anim = requestAnimationFrame(step)
      }
      anim = requestAnimationFrame(step)
    }
    api.current = { zoomBy: f => animate(s * f, W / 2, H / 2), reset: () => animate(1, W / 2, H / 2) }

    const at = e => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
    const mid = () => { const [a, b] = [...pointers.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) } }
    const begin = () => {
      gesture = pointers.size === 2 ? { ...mid(), two: true } : pointers.size === 1 ? { ...[...pointers.values()][0] } : null
    }
    const down = e => {
      if (e.button > 0 || e.target.closest('.map-pin')) return
      stop()
      if (!pointers.size) { moved = false; speed = { vx: 0, vy: 0, t: e.timeStamp } }
      pointers.set(e.pointerId, at(e))
      try { el.setPointerCapture(e.pointerId) } catch { /* egal */ }
      if (pointers.size > 1) moved = true
      begin()
    }
    const move = e => {
      if (!pointers.has(e.pointerId) || !gesture) return
      const p = at(e)
      if (pointers.size === 1 && !moved && Math.hypot(p.x - gesture.x, p.y - gesture.y) < 7) return
      moved = true
      pointers.set(e.pointerId, p)
      if (pointers.size === 2) {
        const m = mid()
        x += m.x - gesture.x; y += m.y - gesture.y
        zoomAt(s * m.d / gesture.d, m.x, m.y)
        gesture = { ...m, two: true }
      } else if (pointers.size === 1) {
        const dx = p.x - gesture.x, dy = p.y - gesture.y, dt = Math.max(1, e.timeStamp - speed.t)
        speed = { vx: .7 * dx / dt + .3 * speed.vx, vy: .7 * dy / dt + .3 * speed.vy, t: e.timeStamp }
        x += dx; y += dy; gesture = p
        draw()
      }
    }
    const up = e => {
      if (!pointers.delete(e.pointerId)) return
      if (pointers.size) { speed = { vx: 0, vy: 0, t: e.timeStamp }; begin(); return }
      gesture = null
      const p = at(e)
      if (e.type === 'pointercancel') return
      if (!moved) {
        if (cb.current.placing) {
          const fx = (p.x - x) / (w * s), fy = (p.y - y) / (h * s)
          if (fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1) cb.current.onPoint?.({ x: fx, y: fy })
        } else if (lastTap && e.timeStamp - lastTap.t < 350 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 40) {
          lastTap = null
          animate(s > 1.4 ? 1 : 2.8, p.x, p.y)
        } else lastTap = { ...p, t: e.timeStamp }
        return
      }
      // Schwung nach dem Loslassen
      if (s > 1 && e.timeStamp - speed.t < 60 && Math.hypot(speed.vx, speed.vy) > .1) {
        let { vx, vy } = speed, t0 = performance.now()
        const glide = t => {
          const dt = Math.min(40, Math.max(0, t - t0)); t0 = t
          x += vx * dt; y += vy * dt
          const f = .996 ** dt; vx *= f; vy *= f
          draw()
          if (Math.hypot(vx, vy) > .02) anim = requestAnimationFrame(glide)
        }
        anim = requestAnimationFrame(glide)
      }
    }
    const wheel = e => {
      e.preventDefault(); stop()
      const p = at(e)
      if (e.ctrlKey || e.metaKey) zoomAt(s * Math.exp(-e.deltaY / 100), p.x, p.y)
      else { x -= e.deltaX; y -= e.deltaY; draw() }
    }
    const block = e => e.preventDefault()   // Safari: nicht die ganze Seite vergrößern
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('gesturestart', block)
    pic.addEventListener('load', fit)
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    if (pic.complete) fit()
    return () => {
      stop(); cancelAnimationFrame(frame); clearTimeout(rest); ro.disconnect()
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel); el.removeEventListener('gesturestart', block)
      pic.removeEventListener('load', fit)
    }
  }, [])

  return (
    <div className={`zoom-box ${placing ? 'placing' : ''}`} ref={box}>
      <img ref={img} src={url || undefined} alt={alt} draggable="false" onError={onError} />
      {overlay}
    </div>
  )
})

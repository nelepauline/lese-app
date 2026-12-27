// Zeitraum an Mitternacht (Ortszeit) teilen → [{ day: 'JJJJ-MM-TT', sec }]
export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export function splitDays(s, e) {
  const out = []
  while (s < e) {
    const next = new Date(s); next.setHours(24, 0, 0, 0)
    const end = Math.min(e, next.getTime())
    out.push({ day: dayKey(new Date(s)), sec: (end - s) / 1000 })
    s = end
  }
  return out
}

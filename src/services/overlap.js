// Gleichzeitige Lesezeit nur einmal zählen: Läuft auf zwei Geräten zur selben
// Zeit ein Buch (z. B. du am Kindle, jemand anderes am iPad), zählt die Zeit
// nur auf dem ersten Gerät der Liste. Der Kindle steht immer vorn.
//   devices: [{ id, days, sessions }] → gleiche Form, ohne die doppelte Zeit
import { splitDays } from './days.js'

export function withoutOverlap(devices) {
  const order = [...devices].sort((a, b) => b.id.startsWith('ko-') - a.id.startsWith('ko-'))
  let taken = []    // schon gezählte Zeiträume [von, bis], sortiert
  return order.map(dev => {
    const real = (dev.sessions ?? []).filter(x => !x.est)
    if (!taken.length || !real.length) {
      taken = merge([...taken, ...real.map(x => [x.s, x.e])])
      return dev
    }
    const days = { ...dev.days }
    const sessions = []
    for (const x of dev.sessions) {
      if (x.est) { sessions.push(x); continue }
      const free = subtract([x.s, x.e], taken)
      for (const [s, e] of free) if (e - s >= 1000) sessions.push({ ...x, s, e })
      const cut = subtract([x.s, x.e], free)
      for (const [s, e] of cut) for (const p of splitDays(s, e)) {
        const d = days[p.day]
        if (d) days[p.day] = { ...d, [x.k]: Math.max(0, (d[x.k] ?? 0) - p.sec) }
      }
    }
    taken = merge([...taken, ...real.map(x => [x.s, x.e])])
    return { ...dev, days, sessions }
  })
}

const merge = list => {
  const out = []
  for (const [s, e] of list.sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1)
    if (last && s <= last[1]) last[1] = Math.max(last[1], e)
    else out.push([s, e])
  }
  return out
}
function subtract([s, e], blocks) {
  const out = []
  let from = s
  // nur Blöcke, die hineinragen (Liste ist sortiert → ab der ersten passenden Stelle)
  let lo = 0, hi = blocks.length
  while (lo < hi) { const m = (lo + hi) >> 1; if (blocks[m][1] <= s) lo = m + 1; else hi = m }
  for (let i = lo; i < blocks.length && blocks[i][0] < e; i++) {
    if (blocks[i][0] > from) out.push([from, blocks[i][0]])
    from = Math.max(from, blocks[i][1])
  }
  if (from < e) out.push([from, e])
  return out
}

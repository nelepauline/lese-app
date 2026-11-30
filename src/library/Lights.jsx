// Lichterkette oben in der Bibliothek – nur im Dezember.
// Die Lämpchen funkeln sanft (bei "Bewegung reduzieren" leuchten sie ruhig).
const COLORS = ['#f6c177', '#f28fad', '#8fd3c8', '#a8c5f0', '#c9a7eb']

export const isLightsSeason = (d = new Date()) => d.getMonth() === 11

export default function Lights({ width }) {
  if (!width) return null
  const swag = width < 500 ? 95 : 130           // Breite eines Bogens
  const count = Math.max(2, Math.round(width / swag))
  const w = width / count, sag = 13, top = 4
  // Draht: Bögen von Haken zu Haken
  let d = `M 0 ${top}`
  for (let i = 0; i < count; i++) d += ` Q ${i * w + w / 2} ${top + sag * 2} ${(i + 1) * w} ${top}`
  // Lämpchen: je Bogen 3 Stück, auf der Kurve
  const bulbs = []
  for (let i = 0; i < count; i++) {
    for (const t of [0.25, 0.5, 0.75]) {
      const x = i * w + t * w
      const y = top + 2 * (1 - t) * t * sag * 2      // quadratische Kurve
      bulbs.push({ x, y, c: COLORS[bulbs.length % COLORS.length], delay: ((bulbs.length * 7) % 11) * 0.37 })
    }
  }
  return (
    <svg className="lights" width={width} height={top + sag + 26} viewBox={`0 0 ${width} ${top + sag + 26}`} aria-hidden="true">
      <path d={d} className="lights-wire" fill="none" />
      {bulbs.map((b, i) => (
        <g key={i} transform={`translate(${b.x} ${b.y})`}>
          <rect x="-2.5" y="-1" width="5" height="5" rx="1" className="lights-cap" />
          <ellipse cx="0" cy="10" rx="4.6" ry="6.6" fill={b.c} className="lights-bulb" style={{ animationDelay: `${b.delay}s`, color: b.c }} />
        </g>
      ))}
    </svg>
  )
}

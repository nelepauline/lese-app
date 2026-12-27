// Karten-Knopf im Reader: alle Karten des Buchs (und früherer Bände) im Vollbild.
import { useState } from 'react'
import { SavedImageViewer, useBlobUrls } from './ImageLinks.jsx'

const LAST = 'lese-app:last-map'
export default function MapViewer({ maps, targets, onChanged, onClose, onGoTo }) {
  const urls = useBlobUrls(maps)
  const [id, setId] = useState(() => { try { return sessionStorage.getItem(LAST) } catch { return null } })
  const cur = maps.find(m => m.id === id) ?? maps[0]
  if (!cur) return null
  const choose = m => { setId(m.id); try { sessionStorage.setItem(LAST, m.id) } catch { /* egal */ } }
  return (
    <SavedImageViewer key={cur.id} image={cur} url={urls.get(cur.id)} targets={targets} onClose={onClose} onChanged={onChanged} onGoTo={onGoTo}
      images={maps.length > 1 && (
        <div className="map-strip">
          {maps.map(m => (
            <button key={m.id} className={m.id === cur.id ? 'active' : ''} onClick={() => choose(m)}>
              <img src={urls.get(m.id)} alt="" /><span>{m.name}</span>
            </button>
          ))}
        </div>
      )} />
  )
}

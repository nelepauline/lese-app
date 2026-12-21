import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './styles/app.css'
import { migrateArchive } from './db/db.js'
import { initSync } from './services/sync/sync.js'
import { initAppUpdate } from './services/appUpdate.js'
import { initCloud } from './services/cloud/cloudLibrary.js'
import { scheduleSync } from './services/sync/sync.js'
import { initHardcover, setDeviceSyncHook } from './services/hardcover/hardcover.js'

initAppUpdate()
initCloud()
setDeviceSyncHook(() => scheduleSync(3000))
initHardcover()

// Erst altes „Archiv“ auf „Gelesen“ umstellen, dann anzeigen und abgleichen
migrateArchive().catch(err => console.warn('Archiv umstellen', err)).finally(() => {
  initSync()
  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
})

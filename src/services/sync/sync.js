// Abgleich zwischen Geräten (Etappe 3) über einen privaten GitHub-Gist.
//
// Was abgeglichen wird:
//  - Lese-/Hörposition je Buch: die neueste gewinnt. Ist ein anderes Gerät
//    weiter, wird beim Öffnen gefragt (checkForNewerPosition).
//  - Lesezeichen: werden zusammengeführt; gelöschte werden als "gelöscht"
//    vermerkt, damit sie nicht von einem anderen Gerät zurückkommen.
//  - Selbst bearbeitete Angaben (Titel, Autor/in, Serie, Band) und eigene
//    Cover: die neueste Änderung gewinnt. Cover liegen in einem zweiten Gist.
//  - Markierungen (mit Reaktion und Notiz): je Markierung gewinnt die neueste
//    Änderung; gelöschte werden vermerkt. Eigene Bilder: Angaben in der
//    Hauptdatei, das Bild selbst im zweiten Gist.
//  - Markier-Kategorien und Tagesziel: die neueste Änderung gewinnt.
//  - Lese-/Hörzeit: jedes Gerät schreibt nur seinen eigenen Eintrag.
//  - KOReader (Kindle): legt eine eigene Datei daneben, siehe services/koreader/.
//
// Ablauf: gelesen wird beim Start, beim Zurückkehren in die App und beim
// Öffnen eines Buchs. Geschrieben wird gesammelt (höchstens alle 30 Sek.)
// und sofort, wenn die App in den Hintergrund geht.
import { useSyncExternalStore } from 'react'
import {
  listBooks, getAllProgress, listBookmarks, addBookmark, deleteBookmark, getBook, getProgress, newId, updateBook, getCover, putCover,
  listHighlights, putHighlight, deleteHighlight, listImages, putImage, listInks, putInk, deleteInk, deleteImage, putBook, deleteBook,
} from '../../db/db.js'
import { getCategoryData, applyRemoteCategories } from '../highlights.js'
import { mergeRemoteVocab } from '../vocab.js'
import { viewsForSync, applyRemoteViews } from '../views.js'
import { hardcoverStats, localStatsForSync, goalForSync, applyRemoteStats, setStatsSyncHook } from '../stats.js'
import { registerSyncTarget } from '../progress.js'
import { applyKoreader } from '../koreader/koreader.js'
import { setKindleProgress, kindleStats } from '../koreader/kindle.js'
import { bookKey } from './fingerprint.js'
import * as gist from './githubGist.js'

const CONF_KEY = 'lese-app:sync'            // { token, gistId, login }
const DEVICE_KEY = 'lese-app:device'        // { id, name }
const TOMB_KEY = 'lese-app:sync-deleted'    // { lesezeichenId: zeitpunkt }
const LAST_KEY = 'lese-app:sync-last'
const REMOVED_KEY = 'lese-app:removed-books'  // { syncKey: zeitpunkt } – ganz gelöschte Bücher (auch woanders ausblenden)
const HIDDEN_KEY = 'lese-app:hidden-remote'   // [syncKey] – Bücher anderer Geräte, die hier nicht angezeigt werden sollen

// Buch ganz gelöscht → vermerken (dann verschwindet es auch als Hinweis auf anderen Geräten)
export function noteBookRemoved(book) {
  if (!book?.syncKey) return
  if (book.remoteOnly) {
    // nur der Hinweis auf ein Buch eines anderen Geräts → hier nicht mehr zeigen
    const h = new Set(load(HIDDEN_KEY, [])); h.add(book.syncKey); save(HIDDEN_KEY, [...h])
    return
  }
  const r = load(REMOVED_KEY, {}); r[book.syncKey] = Date.now(); save(REMOVED_KEY, r)
  scheduleSync(2000)
}

const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback } }
const save = (key, v) => { try { v == null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(v)) } catch { /* egal */ } }

// ---- Gerät ----
export function guessDeviceName() {
  const ua = navigator.userAgent
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad'
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/Macintosh/.test(ua)) return 'Mac'
  return 'Gerät'
}
function device() {
  let d = load(DEVICE_KEY, null)
  if (!d?.id) { d = { id: newId(), name: guessDeviceName() }; save(DEVICE_KEY, d) }
  return d
}

// ---- Zustand für die Oberfläche ----
let conf = load(CONF_KEY, null)
let state = {
  connected: !!conf?.token,
  login: conf?.login ?? null,
  deviceName: device().name,
  syncing: false,
  lastSyncAt: load(LAST_KEY, 0),
  error: null,
  koreader: [],     // verbundene KOReader-Geräte { id, name, at }
  koMissing: 0,     // Kindle-Markierungen, deren Text im Buch nicht gefunden wurde
  dataVersion: 0,   // zählt hoch, wenn der Abgleich Bücher auf diesem Gerät geändert hat
}
const listeners = new Set()
function setState(patch) {
  state = { ...state, ...patch }
  listeners.forEach(l => l())
}
const subscribe = cb => { listeners.add(cb); return () => listeners.delete(cb) }
export const useSyncState = () => useSyncExternalStore(subscribe, () => state)

// ---- Abgleich ----
let cache = null           // zuletzt von GitHub gelesener Stand
const held = new Set()     // Bücher, deren Position gerade nicht hochgeladen wird (Rückfrage offen)
let chain = Promise.resolve()
let timer = null, dueAt = 0

export function syncNow() {
  if (!conf?.token) return Promise.resolve(false)
  const run = chain.then(doSync)
  chain = run.catch(() => {})
  return run
}

const BACKGROUND_SYNC = 5 * 60_000

// Abgleich vormerken. Ein bereits früher geplanter Termin bleibt bestehen.
export function scheduleSync(delay = 30_000) {
  if (!conf?.token) return
  if (document.visibilityState === 'hidden') delay = 0 // App geht in den Hintergrund → sofort
  const at = Date.now() + delay
  if (timer && dueAt <= at) return
  clearTimeout(timer)
  dueAt = at
  timer = setTimeout(() => { timer = null; syncNow().catch(() => {}) }, delay)
}

async function doSync() {
  clearTimeout(timer); timer = null
  setState({ syncing: true })
  try {
    let remote, koreader
    try {
      ({ data: remote, koreader } = await gist.read(conf.token, conf.gistId))
    } catch (err) {
      if (err.code !== 'notfound') throw err
      conf = { ...conf, gistId: await gist.findOrCreate(conf.token) }
      save(CONF_KEY, conf)
      ({ data: remote, koreader } = await gist.read(conf.token, conf.gistId))
    }
    const tombs = load(TOMB_KEY, {})
    const { changed, localChanged } = await merge(remote, tombs, koreader)
    if (changed) await gist.write(conf.token, conf.gistId, remote)
    if (localChanged) setState({ dataVersion: state.dataVersion + 1 })
    // nur die verarbeiteten Löschvermerke entfernen
    const rest = load(TOMB_KEY, {})
    for (const id of Object.keys(tombs)) delete rest[id]
    save(TOMB_KEY, rest)
    cache = remote
    const now = Date.now()
    save(LAST_KEY, now)
    setState({ syncing: false, lastSyncAt: now, error: null })
    return true
  } catch (err) {
    console.warn('Abgleich fehlgeschlagen', err)
    setState({ syncing: false, error: err.message || String(err) })
    throw err
  }
}

function samePlace(a, b) {
  if (!a || !b) return false
  if (a.position != null || b.position != null) return Math.abs((a.position ?? 0) - (b.position ?? 0)) < 1
  return a.cfi === b.cfi
}

const META = ['title', 'author', 'series', 'seriesIndex']
const readFields = r => ({ read: !!r.value, readDate: r.date ?? undefined, readChangedAt: r.at })
const pick = (obj, keys) => Object.fromEntries(keys.map(k => [k, obj?.[k] ?? '']))

// Angaben zu einem Bild (ohne den Inhalt)
const imageInfo = i => ({
  name: i.name, kind: i.kind ?? '', links: i.links ?? [], pins: i.pins ?? [], scene: i.scene ?? null, sceneSeen: !!i.sceneSeen, ...(i.from ? { from: i.from } : {}),
  createdAt: i.createdAt, updatedAt: i.updatedAt,
})

const blobToDataUrl = blob => new Promise((res, rej) => {
  const r = new FileReader()
  r.onload = () => res(r.result)
  r.onerror = () => rej(r.error)
  r.readAsDataURL(blob)
})
const dataUrlToBlob = async url => (await fetch(url)).blob()

async function merge(remote, tombs, koreader = []) {
  let koMissing = 0
  const kindle = {}
  remote.app = 'lesezeit'
  remote.version = 1
  remote.books ??= {}
  const me = device()
  const [books, progress] = await Promise.all([listBooks(), getAllProgress()])
  let changed = false, localChanged = false
  const coverUploads = {}, coverDownloads = []
  const mediaUploads = {}, imageDownloads = []
  let newHere = false

  // Kategorien: die neuere Liste gewinnt
  const cats = getCategoryData()
  if (cats.updatedAt > (remote.categories?.updatedAt ?? 0)) { remote.categories = cats; changed = true }
  else if (applyRemoteCategories(remote.categories)) localChanged = true

  // Ansicht der Bibliothek (je Reiter): die neuere gewinnt
  {
    const lv = viewsForSync()
    if (lv.at > (remote.views?.at ?? 0)) { remote.views = lv; changed = true }
    else if (applyRemoteViews(remote.views)) localChanged = true
  }

  // Vokabeln: je Vokabel gewinnt die neuere Änderung
  {
    const v = mergeRemoteVocab(remote.vocab ?? {})
    if (v.remoteChanged) { remote.vocab = v.merged; changed = true }
    if (v.localChanged) localChanged = true
  }

  // Lese-/Hörzeit: nur den eigenen Eintrag schreiben
  remote.stats ??= { devices: {} }
  remote.stats.devices ??= {}
  const mine = { name: me.name, ...localStatsForSync() }
  if (JSON.stringify(remote.stats.devices[me.id]) !== JSON.stringify(mine)) { remote.stats.devices[me.id] = mine; changed = true }
  // Lesetage von Hardcover: der neuere Stand gilt für alle Geräte
  const hc = hardcoverStats()
  if (hc && hc.at > (remote.stats.devices.hc?.at ?? 0)) { remote.stats.devices.hc = hc; changed = true }
  const goal = goalForSync()
  if (goal.updatedAt > (remote.stats.goal?.updatedAt ?? 0)) { remote.stats.goal = goal; changed = true }
  // Lesezeit vom Kindle zählt wie ein weiteres Gerät
  applyRemoteStats({ ...remote.stats.devices, ...kindleStats(koreader, books) }, me.id, remote.stats.goal)

  for (const book of books) {
    const key = await bookKey(book)
    if (!key) continue
    let entry = remote.books[key]
    if (!entry) {
      entry = remote.books[key] = { title: book.title, author: book.author ?? '', type: book.type, bookmarks: {} }
      changed = true
    }
    entry.bookmarks ??= {}

    // Welche Geräte haben dieses Buch mit Datei? (für die Hinweise auf den anderen Geräten)
    const hasFile = book.fileStored !== false && !book.remoteOnly
    entry.devices ??= {}
    if (hasFile && entry.devices[me.id] !== me.name) { entry.devices[me.id] = me.name; changed = true }
    if (!hasFile && entry.devices[me.id]) { delete entry.devices[me.id]; changed = true }
    if (hasFile && entry.removed && (book.addedAt ?? 0) > entry.removed) { delete entry.removed; changed = true }
    // „Nur ins Regal gestellt“ (ohne Datei): auch auf den anderen Geräten anzeigen
    // (gelesene Bücher auch – sonst verschwänden sie, sobald überall der Speicher frei ist)
    if ((book.listOnly || book.read) && !entry.listed) { entry.listed = true; changed = true }
    if (book.remoteOnly) {
      const names = Object.entries(entry.devices).filter(([id]) => id !== me.id).map(([, n]) => n)
      // Kein Gerät hat die Datei mehr, aber das Buch steht noch im Regal → als „Nicht geladen“ behalten
      if (!entry.removed && !names.length && entry.listed) { await updateBook(book.id, { remoteOnly: false, remoteDevices: undefined, listOnly: true }); localChanged = true }
      else if (entry.removed || !names.length) { await deleteBook(book.id); localChanged = true; continue }
      else if (JSON.stringify(names) !== JSON.stringify(book.remoteDevices)) { await updateBook(book.id, { remoteDevices: names }); localChanged = true }
    }

    // Bearbeitete Angaben: die neuere Änderung gewinnt
    const lm = book.metaEditedAt ?? 0, rm = entry.meta
    if (lm && (!rm || lm > rm.updatedAt)) {
      entry.meta = { ...pick(book, META), updatedAt: lm, deviceId: me.id }
      entry.title = book.title; entry.author = book.author ?? ''
      changed = true
    } else if (rm && rm.updatedAt > lm) {
      await updateBook(book.id, { ...pick(rm, META), metaEditedAt: rm.updatedAt })
      localChanged = true
    }

    // Privat-Markierung: die neuere Änderung gewinnt (damit private Bücher auch
    // auf anderen Geräten nur im privaten Regal auftauchen)
    if (book.privateAt && (!entry.privateAt || book.privateAt > entry.privateAt)) { entry.private = !!book.private; entry.privateAt = book.privateAt; changed = true }
    else if (entry.privateAt > (book.privateAt ?? 0)) { await updateBook(book.id, { private: !!entry.private, privateAt: entry.privateAt }); localChanged = true }

    // Regal (Lese ich / Will ich lesen / Pausiert): die neuere Änderung gewinnt.
    if (book.shelfAt && (!entry.shelf || book.shelfAt > entry.shelf.at)) { entry.shelf = { value: book.shelf, at: book.shelfAt }; changed = true }
    else if (entry.shelf?.at > (book.shelfAt ?? 0)) { await updateBook(book.id, { shelf: entry.shelf.value, shelfAt: entry.shelf.at }); localChanged = true }

    // Als gelesen markiert: die neuere Änderung gewinnt
    if (book.readChangedAt && book.readChangedAt > (entry.read?.at ?? 0)) { entry.read = { value: !!book.read, date: book.readDate ?? null, at: book.readChangedAt }; changed = true }
    else if (entry.read?.at > (book.readChangedAt ?? 0)) { await updateBook(book.id, readFields(entry.read)); localChanged = true }

    // Beendet-Datum: das früheste gewinnt
    if (book.finishedAt && (!entry.finishedAt || book.finishedAt < entry.finishedAt)) { entry.finishedAt = book.finishedAt; changed = true }
    else if (entry.finishedAt && entry.finishedAt !== book.finishedAt && (!book.finishedAt || entry.finishedAt < book.finishedAt)) {
      await updateBook(book.id, { finishedAt: entry.finishedAt }); localChanged = true
    }

    // Buchpaar (E-Book ↔ Hörbuch): die neuere Verbindung gewinnt
    const lpair = book.pair, rpair = entry.pair
    if (lpair?.linkedAt && (!rpair || lpair.linkedAt > rpair.linkedAt)) { entry.pair = lpair; changed = true }
    else if (rpair?.linkedAt && rpair.linkedAt > (lpair?.linkedAt ?? 0)) { await updateBook(book.id, { pair: rpair }); localChanged = true }

    // Hardcover-Verknüpfung: die neuere gewinnt
    const lh = book.hardcover, rh = entry.hardcover
    if (lh?.linkedAt && (!rh || lh.linkedAt > rh.linkedAt)) { entry.hardcover = lh; changed = true }
    else if (rh?.linkedAt && rh.linkedAt > (lh?.linkedAt ?? 0)) { await updateBook(book.id, { hardcover: rh }); localChanged = true }

    // Cover für die anderen Geräte bereitstellen (klein, nur einmal)
    const lc = book.coverEditedAt ?? 0, rc = entry.cover?.updatedAt ?? 0
    if (!entry.cover && (hasFile || book.listOnly) && !lc) {
      const blob = await getCover(book.id)
      if (blob) {
        coverUploads[`${key}.txt`] = await blobToDataUrl(blob)
        entry.cover = { updatedAt: 1, deviceId: me.id, shared: true }
        changed = true
      }
    } else if (lc > rc) {
      // Eigenes Cover: die neuere Änderung gewinnt
      const blob = await getCover(book.id)
      if (blob) {
        coverUploads[`${key}.txt`] = await blobToDataUrl(blob)
        entry.cover = { updatedAt: lc, deviceId: me.id }
        changed = true
      }
    } else if (rc > lc && (!entry.cover?.shared || book.remoteOnly)) {
      coverDownloads.push({ book, key, updatedAt: rc })
    }

    // Markierungen und Lesestand aus KOReader (Kindle) übernehmen
    if (koreader.length && hasFile && book.type === 'epub') {
      try {
        const ko = await applyKoreader({ files: koreader, book, key, entry, tombs, localProgress: progress[book.id] })
        if (ko.changed) changed = true
        if (ko.localChanged) localChanged = true
        koMissing += ko.missing
      } catch (err) {
        console.warn('KOReader: Buch konnte nicht übernommen werden', book.title, err)
      }
    }

    // Position: die neuere gewinnt
    const lp = progress[book.id], rp = entry.progress
    if (lp && !held.has(key) && (!rp || lp.updatedAt > rp.updatedAt) && !samePlace(lp, rp)) {
      entry.progress = {
        fraction: lp.fraction ?? 0,
        chapter: lp.chapter ?? '',
        ...(lp.cfi ? { cfi: lp.cfi } : {}),
        ...(lp.file ? { file: lp.file } : {}),   // aus welcher Datei die Stelle stammt
        ...(lp.position != null ? { position: lp.position } : {}),
        updatedAt: lp.updatedAt,
        deviceId: me.id,
        device: me.name,
      }
      changed = true
    }

    // Zuletzt auf dem Kindle gelesen → Stand in der Bibliothek zeigen
    const now = entry.progress
    if (now?.deviceId?.startsWith('ko-') && now.updatedAt > (lp?.updatedAt ?? 0))
      kindle[book.id] = { fraction: now.fraction, chapter: '', updatedAt: now.updatedAt, device: now.device }

    // Markierungen: je Markierung gewinnt die neuere Änderung
    entry.highlights ??= {}
    const hls = await listHighlights(book.id)
    const hlIds = new Set(hls.map(h => h.id))
    for (const h of hls) {
      const r = entry.highlights[h.id]
      if (r?.deleted) { await deleteHighlight(h.id); localChanged = true }
      else if (!r || h.updatedAt > r.updatedAt) {
        const { id: _id, bookId: _b, ...data } = h
        entry.highlights[h.id] = data
        changed = true
      } else if (r.updatedAt > h.updatedAt) {
        await putHighlight({ ...r, id: h.id, bookId: book.id }); localChanged = true
      }
    }
    for (const [hid, r] of Object.entries(entry.highlights)) {
      if (r.deleted || hlIds.has(hid)) continue
      if (tombs[hid]) { entry.highlights[hid] = { deleted: tombs[hid] }; changed = true }
      else { await putHighlight({ ...r, id: hid, bookId: book.id }); localChanged = true }
    }

    // Zeichnungen: wie Markierungen, die neuere Änderung gewinnt
    const inks = await listInks(book.id)
    if (inks.length || entry.inks) {
      entry.inks ??= {}
      const have = new Set(inks.map(i => i.id))
      for (const ink of inks) {
        const r = entry.inks[ink.id]
        if (r?.deleted) { await deleteInk(ink.id); localChanged = true }
        else if (!r || ink.updatedAt > r.updatedAt) {
          const { id: _id, bookId: _b, ...data } = ink
          entry.inks[ink.id] = data; changed = true
        } else if (r.updatedAt > ink.updatedAt) { await putInk({ ...r, id: ink.id, bookId: book.id }); localChanged = true }
      }
      for (const [iid, r] of Object.entries(entry.inks)) {
        if (r.deleted || have.has(iid)) continue
        if (tombs[iid]) { entry.inks[iid] = { deleted: tombs[iid] }; changed = true }
        else { await putInk({ ...r, id: iid, bookId: book.id }); localChanged = true }
      }
    }

    // Eigene Bilder: Angaben hier, Bild-Inhalt im zweiten Gist
    entry.images ??= {}
    const imgs = await listImages(book.id)
    const imgIds = new Set(imgs.map(i => i.id))
    for (const img of imgs) {
      const r = entry.images[img.id]
      if (r?.deleted) { await deleteImage(img.id); localChanged = true }
      else if (!r) {
        mediaUploads[`img-${img.id}.txt`] = await blobToDataUrl(img.blob)
        entry.images[img.id] = imageInfo(img)
        changed = true
      } else if (img.updatedAt > r.updatedAt) {
        entry.images[img.id] = { ...r, ...imageInfo(img) }; changed = true
      } else if (r.updatedAt > img.updatedAt) {
        await putImage({ ...img, ...imageInfo(r) }); localChanged = true
      }
    }
    for (const [iid, r] of Object.entries(entry.images)) {
      if (r.deleted || imgIds.has(iid)) continue
      if (tombs[iid]) {
        entry.images[iid] = { deleted: tombs[iid] }
        mediaUploads[`img-${iid}.txt`] = null // Bild im Gist löschen
        changed = true
      } else imageDownloads.push({ id: iid, bookId: book.id, ...r })
    }

    // Lesezeichen zusammenführen
    const local = await listBookmarks(book.id)
    const localIds = new Set(local.map(b => b.id))
    for (const bm of local) {
      const r = entry.bookmarks[bm.id]
      if (r?.deleted) await deleteBookmark(bm.id)
      else if (!r) {
        entry.bookmarks[bm.id] = {
          cfi: bm.cfi, label: bm.label ?? '', excerpt: bm.excerpt ?? '',
          fraction: bm.fraction ?? 0, createdAt: bm.createdAt,
          ...(bm.kind ? { kind: bm.kind } : {}),
          ...(bm.level ? { level: bm.level } : {}),
        }
        changed = true
      }
    }
    for (const [id, r] of Object.entries(entry.bookmarks)) {
      if (r.deleted || localIds.has(id)) continue
      if (tombs[id]) { entry.bookmarks[id] = { deleted: tombs[id] }; changed = true }
      else await addBookmark({ id, bookId: book.id, ...r })
    }
  }

  if (setKindleProgress(kindle)) localChanged = true

  // Ganz gelöschte Bücher vermerken
  const removed = load(REMOVED_KEY, {})
  for (const [key, at] of Object.entries(removed)) {
    if (remote.books[key] && !(remote.books[key].removed >= at)) { remote.books[key].removed = at; changed = true }
  }
  save(REMOVED_KEY, {})

  // Bücher, die nur auf anderen Geräten liegen → hier ausgegraut als Hinweis anlegen
  const localKeys = new Set(books.map(b => b.syncKey).filter(Boolean))
  const hidden = new Set(load(HIDDEN_KEY, []))
  for (const [key, entry] of Object.entries(remote.books)) {
    if (localKeys.has(key) || hidden.has(key) || entry.removed) continue
    const names = Object.entries(entry.devices ?? {}).filter(([id]) => id !== me.id).map(([, n]) => n)
    if (!names.length && !entry.listed) continue
    const book = {
      id: newId(), syncKey: key, type: entry.type ?? 'epub',
      title: entry.meta?.title || entry.title || 'Buch', author: entry.meta?.author ?? entry.author ?? '',
      series: entry.meta?.series ?? '', seriesIndex: entry.meta?.seriesIndex ?? '',
      fileStored: false, source: 'local',
      ...(names.length ? { remoteOnly: true, remoteDevices: names } : { listOnly: true }),
      private: !!entry.private, privateAt: entry.privateAt,
      shelf: entry.shelf?.value, shelfAt: entry.shelf?.at,
      ...(entry.read ? readFields(entry.read) : {}),
      addedAt: Date.now(), lastOpenedAt: 0,
    }
    await putBook(book)
    newHere = true
    if (entry.cover?.updatedAt) coverDownloads.push({ book, key, updatedAt: entry.cover.updatedAt })
    localChanged = true
  }

  // Cover und Bilder hochladen (vor der Hauptdatei, damit nie auf ein fehlendes Bild verwiesen wird)
  const uploads = { ...coverUploads, ...mediaUploads }
  if (Object.keys(uploads).length) {
    remote.coversGist ||= await gist.createCoversGist(conf.token)
    await gist.writeFiles(conf.token, remote.coversGist, uploads)
  }
  // Neuere Cover und neue Bilder von anderen Geräten holen
  if ((coverDownloads.length || imageDownloads.length) && remote.coversGist) {
    try {
      const files = await gist.readFiles(conf.token, remote.coversGist)
      for (const img of imageDownloads) {
        const url = files[`img-${img.id}.txt`]
        if (!url?.startsWith('data:image/')) continue
        await putImage({ id: img.id, bookId: img.bookId, blob: await dataUrlToBlob(url), ...imageInfo(img) })
        localChanged = true
      }
      for (const { book, key, updatedAt } of coverDownloads) {
        const url = files[`${key}.txt`]
        if (!url?.startsWith('data:image/')) continue
        await putCover(book.id, await dataUrlToBlob(url))
        await updateBook(book.id, { coverEditedAt: updatedAt })
        localChanged = true
      }
    } catch (err) {
      console.warn('Cover konnten nicht geladen werden', err)
    }
  }
  // Neue Bücher: Position und Markierungen kommen beim nächsten Abgleich → gleich hinterher
  if (newHere) scheduleSync(3000)
  setState({ koreader: koreader.map(f => ({ id: f.deviceId, name: f.device ?? 'KOReader', at: f.updatedAt })), koMissing })
  return { changed, localChanged }
}

// ---- Beim Öffnen eines Buchs: war ein anderes Gerät weiter? ----
// baseline = lokaler Stand vor dem Öffnen (undefined → wird gelesen).
// Ergebnis: null oder { remote, release }. release() muss aufgerufen werden,
// sobald entschieden ist (oder das Buch geschlossen wird).
export async function checkForNewerPosition(bookId, baseline) {
  if (!conf?.token) return null
  const book = await getBook(bookId)
  const key = book && await bookKey(book)
  if (!key) return null

  held.add(key)
  const release = () => { if (held.delete(key)) scheduleSync(2000) }
  try {
    await Promise.race([syncNow(), new Promise((_, rej) => setTimeout(() => rej(new Error('Zeitüberschreitung')), 10_000))])
  } catch {
    release()
    return null
  }
  const rp = cache?.books?.[key]?.progress
  const local = baseline === undefined ? await getProgress(bookId) : baseline
  const differs = !local ? true
    : rp?.position != null ? Math.abs((local.position ?? 0) - rp.position) >= 15
    : Math.abs((local.fraction ?? 0) - (rp?.fraction ?? 0)) >= 0.001
  const newer = rp && rp.deviceId !== device().id
    && rp.updatedAt > (local?.updatedAt ?? 0)
    && !samePlace(local, rp) && differs
  if (!newer) { release(); return null }
  return { remote: rp, release }
}

// Lesezeichen/Markierung/Bild gelöscht → vermerken, damit es auch auf anderen
// Geräten verschwindet (die IDs sind eindeutig, daher eine gemeinsame Liste)
export function noteDeleted(id) {
  return noteBookmarkDeleted(id)
}
export function noteBookmarkDeleted(id) {
  if (!conf?.token) return
  const t = load(TOMB_KEY, {})
  t[id] = Date.now()
  save(TOMB_KEY, t)
  scheduleSync(2000)
}

// ---- Verbinden / Trennen ----
export async function connect(token, deviceName) {
  token = token.trim()
  const login = await gist.whoami(token)
  const gistId = await gist.findOrCreate(token)
  conf = { token, gistId, login }
  save(CONF_KEY, conf)
  renameDevice(deviceName)
  setState({ connected: true, login, error: null })
  await syncNow()
}

export function disconnect() {
  clearTimeout(timer); timer = null
  conf = null
  cache = null
  save(CONF_KEY, null)
  save(TOMB_KEY, null)
  save(LAST_KEY, null)
  setState({ connected: false, login: null, lastSyncAt: 0, error: null, koreader: [], koMissing: 0 })
}

export function renameDevice(name) {
  const d = device()
  d.name = name?.trim() || guessDeviceName()
  save(DEVICE_KEY, d)
  setState({ deviceName: d.name })
}

// ---- Start (einmal in main.jsx) ----
let started = false
export function initSync() {
  if (started) return
  started = true
  // Jede gespeicherte Position (Reader & Player) plant einen Abgleich ein
  // (Akku sparen: beim Lesen/Hören nur alle 5 Min. – beim Verlassen des Buchs
  //  oder der App wird sowieso sofort abgeglichen)
  registerSyncTarget({ push: async () => scheduleSync(BACKGROUND_SYNC) })
  setStatsSyncHook(() => scheduleSync(BACKGROUND_SYNC))
  document.addEventListener('visibilitychange', () => {
    if (!conf?.token) return
    // zurück in der App: abgleichen – aber nicht bei jedem kurzen Wechsel (höchstens jede Minute)
    if (document.visibilityState === 'visible') { if (Date.now() - (state.lastSyncAt || 0) > 60_000) syncNow().catch(() => {}) }
    else if (timer) syncNow().catch(() => {}) // offene Änderungen sofort hochladen
  })
  addEventListener('pagehide', () => { if (timer) syncNow().catch(() => {}) })
  if (conf?.token) syncNow().catch(() => {})
}

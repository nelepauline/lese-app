# Lesezeit – To-do für später

Notizen für die nächsten Änderungen. Erledigtes einfach abhaken (`[x]`).

## Offen

- [ ] **KOReader (Kindle) verbinden** – am 21.12.2026 erst mal zurückgestellt
  Lesestand zwischen Lesezeit und KOReader abgleichen.
  - Der offizielle Server `sync.koreader.rocks` hat im Quellcode keine Freigabe für Web-Apps (CORS)
    → eigener kleiner Vermittler (z. B. Cloudflare Worker, kostenloses Konto nötig), der dieselbe
    Schnittstelle spricht: `/users/create`, `/users/auth`, `/syncs/progress`. In KOReader als
    eigenen Server eintragen.
  - Buch erkennen: MD5 über je 1024 Bytes an den Stellen 256, 1024, 4096 … (`util.partialMD5`) –
    braucht dieselbe Datei; für Storyteller-Versionen Zuordnung von Hand
  - Position: `percentage` plus XPointer (`/body/DocFragment[n]/…`, n = Kapiteldatei ab 1) ↔ CFI,
    sonst nach Prozent. Markierungen kommen nicht mit.

- [x] **Markieren: Kategorie-Leiste größer machen** – erledigt: großes Feld von unten mit Farbflächen
  Die Leiste mit den Kategorien (erscheint, wenn man Text markiert) soll größere, besser
  treffbare Farb-Knöpfe bekommen. Sie darf dafür mehr Platz auf dem Bildschirm einnehmen,
  z. B. zweizeilig oder als kleines Fenster von unten statt einer schmalen Leiste.
  - Betrifft: `src/reader/HighlightBar.jsx`, Styles `.hl-bar`, `.hl-chip` in `src/styles/app.css`
  - Idee: große runde Farbflächen mit Namen darunter, Reaktionen gleich in derselben Ansicht

- [x] **Tippen in die Bildschirmmitte blättert auf dem iPhone trotzdem weiter** – laut Rückmeldung inzwischen behoben
  In der Vorschau am Mac blendet ein Tipp in die Mitte nur die Leisten ein/aus – auf dem
  echten iPhone wird aber immer noch geblättert. Ursache auf dem Gerät suchen.
  - Betrifft: Tipp-Bereiche in `src/reader/Reader.jsx` (`attachPageHandlers`), Wischen in
    `src/vendor/foliate-js/paginator.js` (`#onTouchStart/#onTouchMove/#onTouchEnd`)
  - Verdacht: Auf dem iPhone löst ein Tipp zusätzlich die Wisch-Erkennung aus (kleine
    Fingerbewegung) oder die Position des Tipps wird im iframe anders berechnet
    (z. B. Seitenversatz bei Blättern). Am Gerät mit Safari-Webinspektor (Mac → Safari →
    Entwickler → iPhone) prüfen, welche Koordinaten ankommen.

- [x] **Lesezeichen zwischen zwei Zeilen setzen** – erledigt: „🔖 Lesezeichen“ in der Markier-Leiste, Linie mit Bändchen
  Ein genaues Lesezeichen, das man zwischen zwei Zeilen platziert – als sichtbare Linie bzw.
  kleines Bändchen im Text –, damit man beim Weiterlesen genau weiß, wo man war (nicht nur
  „auf dieser Seite“).
  - Idee: lange auf eine Zeile drücken → „Lesezeichen hier“; im Text erscheint eine dezente
    Linie mit Bändchen am Rand; beim Öffnen des Buchs dorthin springen und kurz aufleuchten
  - Speichern als genaue Position (CFI) wie die Markierungen; über den Geräte-Abgleich
    mitschicken
  - Betrifft: `src/reader/Reader.jsx`, Lesezeichen in `src/db/db.js`, Zeichnen über das
    Overlay von foliate-js (wie die Markierungen)

- [ ] **Storyteller-Dateien abspielen (wortgenaues Lesen + Hören)**
  EPUBs mit eingebautem Ton („Media Overlays“, z. B. von Storyteller erstellt) abspielen und den
  gerade gesprochenen Satz im Text mitmarkieren. foliate-js bringt die Grundlage mit
  (`MediaOverlay` in `src/vendor/foliate-js/view.js`). Bis dahin: Buchpaar (kapitelgenau).

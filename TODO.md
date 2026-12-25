# Lesezeit – To-do für später

Notizen für die nächsten Änderungen. Erledigtes einfach abhaken (`[x]`).

## Offen

- [ ] **KOReader (Kindle) verbinden** – Schritt 1 gebaut am 24.12.2026
  Eigene KOReader-Erweiterung (`koreader/lesezeit.koplugin`), schreibt in eine eigene Datei im
  Abgleich-Gist; übernommen wird sie in `src/services/koreader/`. Kein eigener Server nötig.
  - [x] Schritt 1: Kindle → App (Markierungen, Notizen, Lesestand)
  - [x] Lesefortschritt in der Bibliothek, Lesezeit in der Statistik (Hardcover macht das Plugin in KOReader)
  - [ ] Auf dem echten Kindle testen
  - [ ] Schritt 2: App → Kindle (CFI in XPointer umrechnen, zur Sicherheit Text suchen)
  - [ ] Schritt 3: Farben ↔ Kategorien, Gelöschtes auf beiden Seiten entfernen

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

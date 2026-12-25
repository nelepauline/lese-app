# Lesezeit – E-Books & Hörbücher

Eine schlanke Web-App (PWA) zum Lesen von EPUBs und Hören von M4B-Hörbüchern.
Läuft auf iPhone, iPad und Mac, speichert alles lokal und funktioniert offline.

---

## 1. App auf dem Mac starten (zum Ausprobieren und Entwickeln)

Öffne das Programm **Terminal** (Spotlight: `⌘ + Leertaste`, „Terminal“ tippen).

In den Projektordner wechseln (`cd` = „change directory“):

```bash
cd ~/Documents/lese-app
```

Nur beim allerersten Mal (oder wenn sich Pakete ändern) – lädt die benötigten Bausteine:

```bash
npm install
```

App starten:

```bash
npm run dev
```

Im Terminal erscheint dann z. B. `Local: http://localhost:5173/`. Diese Adresse in Safari öffnen.
Beenden: im Terminal `Ctrl + C` drücken.

Zum Testen liegen im Ordner `testdaten/` ein kleines Test-EPUB und ein Test-Hörbuch.

### Auf iPhone/iPad im WLAN ausprobieren
Während `npm run dev` läuft, zeigt das Terminal auch eine Zeile `Network: http://192.168.…:5173/`.
Diese Adresse auf dem iPhone in Safari eingeben (Mac und iPhone im selben WLAN).
*Hinweis:* So läuft die App, aber **Offline-Modus und Installation** funktionieren erst mit der
Online-Version (die braucht eine sichere `https://`-Adresse, siehe unten).

---

## 2. Kostenlos online stellen

Vorher einmal die fertige Version bauen – das erzeugt den Ordner `dist/`:

```bash
npm run build
```

### Variante A: Netlify Drop (am einfachsten, ohne Konto-Einrichtung von Git)
1. <https://app.netlify.com/drop> öffnen (kostenloses Konto anlegen).
2. Den Ordner `dist` aus dem Finder auf die Seite ziehen.
3. Fertig – du bekommst eine Adresse wie `https://irgendwas.netlify.app`.
Bei Änderungen: neu bauen und den `dist`-Ordner erneut hochziehen.

### Variante B: GitHub Pages (automatisch bei jeder Änderung)
Die Datei `.github/workflows/deploy.yml` ist schon vorbereitet.
1. Kostenloses Konto auf <https://github.com> anlegen und ein neues Repository erstellen
   (z. B. `lese-app`).
2. Projekt hochladen (Claude kann dir dabei helfen).
3. Im Repository: **Settings → Pages → Source: „GitHub Actions“** auswählen.
4. Nach ein bis zwei Minuten ist die App unter `https://<dein-name>.github.io/lese-app/` erreichbar.

### Variante C: Vercel
Auf <https://vercel.com> mit GitHub anmelden, das Repository importieren – Vercel erkennt
Vite automatisch (Build-Befehl `npm run build`, Ausgabeordner `dist`).

---

## 3. Auf den Homebildschirm legen (iPhone/iPad)
1. Die Online-Adresse in **Safari** öffnen.
2. Teilen-Symbol (Quadrat mit Pfeil) → **„Zum Home-Bildschirm“**.
3. Ab jetzt startet die App wie eine normale App – auch ohne Internet.

Wichtig: Jedes Gerät hat seine **eigene** Bibliothek. Bücher müssen pro Gerät einmal
hinzugefügt werden. Lesepositionen und Lesezeichen lassen sich aber abgleichen (siehe 4.).

---

## Bücher bearbeiten
Unter jedem Buch in der Bibliothek auf **„…“** tippen: Dort lassen sich Titel, Autor/in, Serie,
Band-Nummer und Cover ändern (die Datei selbst bleibt unverändert). Über **Sortieren → Serie**
stehen die Bände einer Serie der Reihe nach unter einer Überschrift. Löschen geht ebenfalls dort.

Das Symbol rechts neben dem Filter öffnet **Ansicht**: Raster, Liste oder Regal (mit kleinen
Zimmerpflanzen), Cover-Größe, Sortieren und das **Farbschema** (Hell/Dunkel/Automatisch,
je sechs bzw. fünf Pastell-Schemata). Im Reader gibt es bei „Seitenfarbe“ zusätzlich
„Passend“ – die Buchseite übernimmt dann das Farbschema.

## Markieren, Notizbuch und Bilder
- **Markieren:** Im Buch Text auswählen (lange drücken und ziehen) → unten eine Kategorie
  antippen (z. B. Personen, Orte, Lore & Wissen, Zitate). Danach kann man gleich eine
  Reaktion vergeben (😢 😮 🤯 😍 😂 😠) oder eine Notiz schreiben.
- Tippen auf eine Markierung öffnet sie: Kategorie ändern, Reaktion, Notiz, „Im Buch suchen“, löschen.
- **Notizbuch** (Symbol oben im Reader): alle Markierungen nach Kategorie. Bei Personen und
  Orten werden gleiche Namen zusammengefasst, mit allen Stellen. Außerdem Lesezeichen und
  **Bilder** (z. B. eine Karte) mit Zoom.
- **Kategorien** lassen sich im Notizbuch anlegen, umbenennen, umfärben und sortieren.
- Nach einem Sprung (Link, Inhaltsverzeichnis, Suche) erscheint unten links **„Zurück“**.

## Hörbücher: Markieren und Autofahr-Modus
- **Markieren** im Player merkt sich die aktuelle Stelle (3 Sekunden zurück). Kategorie,
  Reaktion, Stichwort (z. B. ein Name) und Notiz sind wie bei E-Books möglich; das
  Notizbuch-Symbol oben zeigt alle Markierungen und Bilder.
- **Autofahr-Modus** (Auto-Symbol oben): große Knöpfe, dunkel, der Bildschirm bleibt an.
  „Merken“ speichert die Stelle mit einem Tipp.

## Buchpaar: Lesen und Hören abwechseln
Unter „…“ → Buch bearbeiten → **Buchpaar** ein E-Book mit dem passenden Hörbuch verbinden.
Dann gibt es im Reader oben einen Kopfhörer-Knopf („Weiterhören“) und im Player einen
Buch-Knopf („Weiterlesen“). Die Position wird über die Kapitel umgerechnet (gleiche Kapitel
werden an ihren Namen erkannt, z. B. „Erstes Kapitel“ ↔ „Kapitel 1“) – genau auf etwa eine
halbe Seite. Öffnest du ein Buch, in dessen Partner du weiter warst, bietet die App den Sprung an.

## Regale: Lese ich, Will ich lesen, Archiv
Oben in der Bibliothek gibt es die Reiter „Lese ich“, „Will ich lesen“ und „Archiv“ (nur, wenn
etwas drin ist). Jeder Reiter hat seine eigene Ansicht; Sortierung u. a. „Nächstes zuerst“
(je Serie das nächste ungelesene Buch vorn).
Verschieben: beim Buch „…“ → **Regal**, oder ein Buch **lange drücken** (Mac: Rechtsklick oder ⌘-Klick) → weitere antippen → „→ Will ich lesen“ usw.
Der Filter Alle/Bücher/Hörbücher ist im Ansicht-Fenster unter „Zeigen“.

## Bücher auf anderen Geräten
Mit dem Geräte-Abgleich erscheinen Bücher, die nur auf einem anderen Gerät liegen, ausgegraut
mit „Auf Mac“ o. Ä. (Titel, Autor/in und kleines Cover kommen über den privaten Gist – die
Buchdatei nicht). Tippen → Datei auswählen; oder über „Hinzufügen“, sie wird automatisch zugeordnet.

## Lesezeichen und Lese-Linie
- Doppeltippen (Mac: Doppelklick) auf ein Wort setzt die Lesezeichen-Linie über diese Zeile.
- Im Scroll-Modus markiert eine dezente graue Lese-Linie die Bildschirmmitte (abschaltbar unter „Aa“).
- Beim Markieren erscheint das Kategorie-Feld erst, wenn die Markierung fertig ist.

## Archivieren
„…“ → Buch bearbeiten → **Archivieren** löscht nur die Datei (Speicher frei). Cover, Position,
Lesezeichen, Markierungen, Notizen, Bilder und Statistik bleiben – im Filter „Archiv“.
Zum Weiterlesen die Datei einfach wieder hinzufügen.

## Einstellungen
Das Zahnrad in der Bibliothek öffnet die Einstellungen: Tagesziel für den Streak (Minuten),
Geräte-Abgleich, Hardcover und Datensicherung.

## Übersicht und Streak
Das Flammen-Symbol in der Bibliothek zeigt den Streak und öffnet die Übersicht: Tagesziel-Ring,
letzte 7 Tage, „Wann gelesen“ (Wochenansicht mit Uhrzeiten, Farbe = Buch), Kalender, Zahlen
und welches Buch wann gelesen wurde. Lesen zählt, solange
geblättert oder gescrollt wird, Hören, solange das Hörbuch läuft.

## Datensicherung (z. B. für ein neues App-Icon)
iOS übernimmt ein neues App-Icon erst, wenn man die App neu zum Home-Bildschirm hinzufügt –
und löscht dabei ihre Daten. Deshalb vorher sichern:
1. Zahnrad → **Datensicherung** → „Sicherung erstellen“ → im Teilen-Menü „In Dateien sichern“.
   Enthalten: Bücher-Angaben, Cover, Positionen, Lesezeichen, Markierungen, Notizen, Bilder,
   Statistik, Gerät und alle Einstellungen (Reader, Farbschema, Ansicht) – mit Häkchen auch die
   Anmeldungen für Geräte-Abgleich und Hardcover (dann die Datei privat aufbewahren).
   Nicht enthalten: die Buchdateien.
2. App vom Home-Bildschirm löschen, Seite in Safari öffnen, neu „Zum Home-Bildschirm“.
3. Zahnrad → „Wiederherstellen“ → die Sicherungsdatei wählen.
4. Bücher zeigen „Datei fehlt“: über „Hinzufügen“ die Dateien wieder auswählen (auch mehrere
   auf einmal) – sie werden automatisch dem richtigen Buch zugeordnet. Oder auf ein Buch tippen.
5. Mit Anmeldungen in der Sicherung sind Abgleich und Hardcover sofort wieder verbunden,
   sonst einmal neu verbinden.

## 4. Geräte abgleichen (über GitHub)
Auf **jedem** Gerät einmal einrichten:
1. In der Bibliothek oben auf das **Zahnrad** (zwei Pfeile im Kreis) tippen.
2. Einen Namen für das Gerät eingeben (z. B. „iPhone“).
3. **„GitHub öffnen“** → bei *Expiration* „No expiration“ wählen → ganz unten **Generate token**
   → den Schlüssel (beginnt mit `ghp_`) kopieren.
4. Zurück in die App, Schlüssel einfügen, **Verbinden**.

Danach werden Positionen, Lesezeichen, Markierungen mit Notizen, Bilder, Kategorien,
Lesezeit/Streak und selbst bearbeitete Buch-Angaben (Titel, Autor/in, Serie, Band,
eigenes Cover) automatisch abgeglichen. Öffnest du ein Buch, das auf
einem anderen Gerät an einer anderen Stelle ist, fragt die App, ob du dorthin springen möchtest.

- Gespeichert wird in einem privaten Gist in deinem GitHub-Konto
  („Lesezeit – Synchronisation“, bitte nicht löschen). Die Bücher selbst werden **nicht** hochgeladen.
- Dasselbe Buch wird auf allen Geräten an der Datei erkannt – also überall dieselbe Datei verwenden.
- Eigene Cover und Bilder liegen in einem zweiten privaten Gist („Lesezeit – eigene Cover“).
- Kindle mit KOReader verbinden: siehe [koreader/ANLEITUNG.md](koreader/ANLEITUNG.md).
- Schlüssel verloren oder abgelaufen? Einfach einen neuen erstellen und neu verbinden.

---

## Hardcover (Fortschritt, Zitate, Momente)
Lesezeit meldet deinen Fortschritt an [Hardcover](https://hardcover.app) – während des Lesens
höchstens einmal pro Minute und **sofort, wenn du ein Buch verlässt, die App in den Hintergrund
geht oder ein Hörbuch pausierst**, **nur für Bücher, die dort auf „Lese ich“ stehen**.
Zitate (Kategorie „Zitate“) und Momente (Markierungen mit Reaktion) landen im Lesetagebuch,
sichtbar nur für Follower. Ändern oder Löschen der Markierung ändert bzw. löscht auch den Eintrag.

**Einmalig einrichten (Developer App):**
1. https://hardcover.app/account/developer-apps/new öffnen.
2. Application Type: **Single-page app**, Name: z. B. „Lesezeit“.
3. OAuth Redirect URI: `https://nelepauline.github.io/lese-app/`
   (zum Testen am Mac zusätzlich `http://localhost/`).
4. Scopes: `read:me:content`, `read:catalog`, `read:library`, `write:library` und
   `read:journal` (für Seiten echter Bücher in Kalender und Streak).
5. Die **Client ID** in `src/config.js` bei `HARDCOVER_CLIENT_ID` eintragen (nicht geheim).

Danach in der App: Zahnrad → „Mit Hardcover anmelden“. Beim ersten Öffnen eines Buchs
schlägt die App das passende Hardcover-Buch vor; ändern/lösen geht unter „…“ → Buch bearbeiten.

## 5. Dropbox-Ordner als Bibliothek
In der Bibliothek auf das **Wolken-Symbol** tippen → **Mit Dropbox anmelden** → Ordner auswählen.
Alle EPUBs und M4B-Hörbücher darin (auch in Unterordnern) erscheinen in der Bibliothek, mit
Wolke und Dateigröße. Ein Tipp auf ein Buch lädt es herunter und öffnet es. Das durchgestrichene
Download-Symbol entfernt die Kopie vom Gerät; das Buch bleibt in Dropbox, Position und
Lesezeichen bleiben erhalten.

- Die App darf in Dropbox nur **lesen** (nie ändern oder löschen).
- Man bleibt angemeldet. Heruntergeladene Bücher funktionieren immer, auch offline.

**Einmalige Einrichtung (App bei Dropbox anlegen):**
1. <https://www.dropbox.com/developers/apps> öffnen → **Create app**.
2. **Scoped access** und **Full Dropbox** wählen, einen Namen vergeben (z. B. `Lesezeit-Bücher`;
   muss bei Dropbox einmalig sein).
3. Reiter **Permissions**: Häkchen bei `files.metadata.read` und `files.content.read` → unten **Submit**.
4. Reiter **Settings** → *Redirect URIs*: `https://nelepauline.github.io/lese-app/` eintragen → **Add**
   (optional zusätzlich `http://localhost:5173/`).
5. Den **App key** (nicht das App secret!) in `src/config.js` bei `DROPBOX_APP_KEY` eintragen.

---

## Projektstruktur

```
src/
  App.jsx                 Hauptkomponente, wählt die Ansicht
  main.jsx                Startpunkt
  db/db.js                Lokaler Speicher (IndexedDB): Bücher, Cover, Fortschritt, Lesezeichen
  services/
    importer.js           Dateien importieren und auswerten
    cloud/                Dropbox: Anmeldung, Ordner lesen, Herunterladen
    progress.js           Fortschritt speichern (meldet Änderungen an den Abgleich)
    sync/                 Abgleich zwischen Geräten über einen GitHub-Gist
    koreader/             Markierungen und Lesestand aus KOReader übernehmen
  formats/
    epub/epubInfo.js      Titel/Autor/Cover aus EPUBs lesen
    m4b/mp4.js            Kapitel/Titel/Cover aus M4B-Dateien lesen
  library/Library.jsx     Bibliothek
  reader/                 EPUB-Reader (Inhalt, Suche, Lesezeichen, Einstellungen)
  player/                 Hörbuch-Player, Mini-Player, Sperrbildschirm-Steuerung
  settings/settings.js    Einstellungen (Theme, Schrift, Geschwindigkeit …)
  components/             Kleine wiederverwendbare Bausteine (Icons, Fenster, Cover)
  vendor/foliate-js/      EPUB-Engine (eingebunden, siehe VENDOR.md)
public/icons/             App-Icons (neu erzeugen mit `npm run icons`)
```

### Vorbereitung für spätere Etappen
- **Synchronisierte Bücher (Storyteller):** Beim Import wird erkannt, ob ein EPUB Media Overlays
  enthält (`hasMediaOverlay`). foliate-js bringt die Abspiel-Logik bereits mit.
- **Hardcover:** Alles läuft über `saveProgress()` in `services/progress.js`. Dort meldet sich
  schon der Geräte-Abgleich mit `registerSyncTarget()` an; Hardcover kommt genauso dazu.
- **Abgleich testen ohne echtes GitHub:** Mit `VITE_GITHUB_API=<adresse> npm run dev` spricht die
  App mit einem Nachbau der GitHub-API statt mit GitHub.

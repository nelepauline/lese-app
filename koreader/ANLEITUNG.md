# Lesezeit auf dem Kindle (KOReader)

Überträgt Markierungen, Notizen und Lesestand von EPUB-Büchern sowie deine Lesezeit aus KOReader in die App Lesezeit.
Bisher nur in diese Richtung: Kindle → App. An deinen Markierungen auf dem Kindle wird nichts geändert.

## Einmal einrichten
1. In der App muss „Geräte abgleichen“ schon mit GitHub verbunden sein.
2. Bei GitHub einen **eigenen Schlüssel für den Kindle** erstellen (nur das Häkchen **gist**):
   <https://github.com/settings/tokens/new?scopes=gist&description=Lesezeit%20(Kindle)>
3. Kindle per USB anschließen und den Ordner `lesezeit.koplugin` nach `koreader/plugins/` kopieren.
4. Am Computer im kopierten Ordner **auf dem Kindle** eine reine Textdatei `token.txt` anlegen, in der
   nur der Schlüssel steht. (Oder den Schlüssel später in KOReader eintippen.)
   KOReader übernimmt ihn beim nächsten Start und löscht die Datei.
5. Kindle auswerfen und KOReader neu starten.

## Benutzen
- Im Buch oben tippen → Werkzeuge → **Lesezeit** → **Jetzt übertragen**.
- Ist WLAN an, wird auch beim Schließen eines Buchs und beim Ausschalten übertragen.
  Ohne WLAN merkt sich die Erweiterung alles und holt es nach.
- In der App erscheint alles beim nächsten Abgleich – auf einem Gerät, das die Buchdatei hat.

## Neue Version der Erweiterung
Den Ordner `lesezeit.koplugin` auf dem Kindle durch den neuen ersetzen und KOReader neu starten.
Der Schlüssel bleibt gespeichert.

## Gut zu wissen
- Die Lesezeit kommt aus der Lesestatistik von KOReader (Werkzeuge → Lesestatistik, muss eingeschaltet sein).
  Übertragen werden die Zeiten **aller** Bücher dort, mit Titel. Im Kalender erscheint höchstens das letzte Jahr.
- An Hardcover wird vom Kindle-Stand nichts geschickt.
- Am besten liegt auf Kindle und in der App **dieselbe EPUB-Datei**. Sonst wird über Titel und
  Autor/in zugeordnet und der markierte Text gesucht.
- Markierungen landen in der Kategorie „Einfach markiert“. Was du in der App änderst oder löschst, bleibt so.
- Auf dem Kindle gelöschte Markierungen bleiben in der App vorerst stehen.
- Der Schlüssel liegt lesbar auf dem Kindle. Kindle verloren? Schlüssel bei GitHub löschen.

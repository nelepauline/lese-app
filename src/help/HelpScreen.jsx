// Hilfe: alle Funktionen kurz erklärt.
// WICHTIG: Bei jeder neuen oder geänderten Funktion hier mit aktualisieren!
// (Das private Regal wird bewusst nicht erklärt – es ist absichtlich versteckt.)
import { useState } from 'react'
import Icon from '../components/Icon.jsx'
import { navigate } from '../lib/router.js'

// Jeder Abschnitt: Titel, Emoji und Einträge [Was, Wie]
const SECTIONS = [
  {
    title: 'Bücher hinzufügen', icon: '➕', items: [
      ['Bücher & Hörbücher', '„Hinzufügen“ → „Bücher & Hörbücher“ und EPUB- oder M4B-Dateien auswählen (auch mehrere). Sie werden auf diesem Gerät gespeichert und landen bei „Will ich lesen“.'],
      ['Schon gelesene Bücher', '„Hinzufügen“ → „Schon gelesene Bücher“: Die Bücher landen gleich bei „Gelesen“. Das Lesedatum kommt von Hardcover. Steht dort keins, bleibt es leer, und das Buch zählt in keiner Statistik.'],
      ['Nur ins Regal stellen', '„Hinzufügen“ → „Nur ins Regal stellen“: Titel, Cover, Länge und Kapitel werden übernommen, die Datei aber nicht gespeichert (spart Speicher). Das Buch zeigt „Nicht geladen“.'],
      ['Datei später laden', 'Bei „Nicht geladen“ oder „Datei fehlt“ einfach aufs Cover tippen und dieselbe Datei wählen – Position, Markierungen und Statistik bleiben.'],
      ['Bücher zum Mitlesen (Storyteller)', 'Readaloud-EPUBs von Storyteller (Buch mit eingebautem Ton) ganz normal über „Bücher & Hörbücher“ hinzufügen. Sie sind groß (oft 200–400 MB) – am besten am Mac hinzufügen oder mit WLAN.'],
      ['Storyteller-Version für ein Buch, das schon da ist', 'Damit Position, Markierungen und Statistik bleiben: beim Buch „…“ → „Speicher freigeben“, dann aufs Cover tippen und die Storyteller-Datei wählen (die Frage „scheint nicht … zu sein“ mit OK bestätigen). Markierungen werden über ihren Text wiedergefunden, die Position landet am richtigen Absatz. Auf jedem Gerät so austauschen.'],
      ['Anzeige beim Laden', 'Beim Hinzufügen und Öffnen steht da, was gerade passiert. Bei mehreren Dateien füllt sich der Balken mit jeder fertigen Datei. Bei großen Büchern die App offen lassen, bis „Fertig“ erscheint. Lädt beim Mitlesen oder Hören noch der Ton, dreht sich ein Ring um den Play-Knopf.'],
      ['Buch doppelt?', 'Steht dasselbe Buch zweimal da (einmal „Nicht geladen“, einmal mit neuer Datei): bei einem der beiden „…“ → „Zusammenführen“. Das alte Buch behält Position, Markierungen und Notizen und bekommt die neue Datei. „Verbinden“ (Buchpaar) ist nur für E-Book + Hörbuch.'],
      ['Zeit beim Mitlesen', 'Solange vorgelesen wird (Mitlesen oder Nur hören), zählt die Zeit als Hören – auch bei gesperrtem Bildschirm.'],
      ['Tipp', 'Viele Hörbücher am besten am Mac einsortieren – am iPhone kopiert iOS jede Datei erst komplett, das dauert.'],
      ['Deine Originale', 'Die App speichert eine eigene Kopie. Löschen in der App löscht nie deine Originaldatei.'],
    ],
  },
  {
    title: 'Bibliothek & Regale', icon: '📚', items: [
      ['Regale', '„Lese ich“, „Will ich lesen“, „Pausiert“ und „Gelesen“ (die letzten beiden erscheinen, sobald etwas darin ist).'],
      ['Buch pausieren', 'Beim Buch „…“ → Regal → „Pausiert“ (oder in der Auswahl). Es steht dann im eigenen Reiter „Pausiert“ und nicht mehr oben bei „Weiterlesen“. Deine Stelle bleibt gespeichert. Zum Weitermachen wieder ins Regal „Lese ich“ verschieben. Gilt auf allen Geräten.'],
      ['Mehrere Bücher auswählen', 'Ein Buch lange drücken (am Mac: Rechtsklick oder ⌘-Klick), dann weitere antippen. „Alle auswählen“ wählt den ganzen Reiter.'],
      ['Verschieben', 'In der Auswahl unten „→ Will ich lesen“, „→ Gelesen“ usw. – oder beim Buch „…“ → Regal.'],
      ['Als gelesen markieren', 'Beim Buch „…“ → Regal → „Gelesen“ (oder in der Auswahl). Das gilt über „Geräte abgleichen“ auf allen Geräten. Die Datei bleibt, bis du auf dem jeweiligen Gerät „Speicher freigeben“ wählst. Zurück geht es genauso: anderes Regal wählen.'],
      ['Gelesenes Buch ansehen', 'Ein Buch bei „Gelesen“ antippen: Übersicht aller Markierungen und Notizen, auch ohne Datei. Von dort kannst du das Buch öffnen, die Datei wieder laden oder den Speicher freigeben.'],
      ['Speicher freigeben', 'Auswahl → „Speicher freigeben“ (oder „…“ → „Speicher freigeben“): Datei löschen, das Buch bleibt in seinem Regal als „Nicht geladen“.'],
      ['Bearbeiten „…“', 'Oben rechts am Cover (Liste: in der Zeile). Oben: Regal, Buchpaar und „Speicher freigeben“. Darunter zum Aufklappen: „Titel, Cover und Serie ändern“, „Hardcover“ und „Löschen“. Ist ein Buch doppelt, steht das ganz oben.'],
      ['Weiterlesen', 'Oben in der Bibliothek steht das Buch, in dem du zuletzt mindestens eine Minute gelesen oder gehört hast, auch am Kindle. Kurz hineinschauen zählt nicht. Antippen öffnet es an deiner Stelle.'],
      ['Bücher von Hardcover', 'Was du bei Hardcover gerade liest oder gelesen hast, steht auch bei „Lese ich“ und „Gelesen“, mit dem Zeichen „Hardcover“. Diese Bücher liegen nicht als Datei in der App.'],
      ['Reihen und fehlende Bände', 'Bei „Will ich lesen“ ergänzt die App fehlende Serie, Band und Autor:in von Hardcover. Nach Serie gruppiert erscheinen fehlende Bände als leere Cover. Fehlen mehr als acht, steht dort stattdessen ein kurzer Text, wie viele Bände es gibt und welche fehlen. Über „…“ neben dem Namen der Reihe: als Cover, nur als Text oder nicht zeigen. Weicht etwas ab, erscheint „Angaben prüfen“. Gezählt wird die Originalreihe – deutsche Ausgaben sind manchmal in mehr Bände geteilt.'],
      ['Leseecke', 'Mit einem dunklen Farbschema (z. B. Mokka) und „Ansicht“ → Regal wird die Bibliothek zur gemütlichen Leseecke.'],
      ['Zeichen am Cover', 'Oben links: 🎧 Hörbuch, 📖🎧 E-Book + Hörbuch (Buchpaar), Buch mit Schallwellen = Buch zum Mitlesen (Storyteller, mit eingebautem Ton). Blass und durchgestrichen = gibt es, ist aber auf diesem Gerät nicht geladen (z. B. beim Buchpaar nur das Hörbuch). Unten: „Nicht geladen“, „Auf Mac“ (liegt auf einem anderen Gerät) oder „Datei fehlt“.'],
      ['Buchpaar', 'E-Book und Hörbuch desselben Buchs verbinden („…“ → Buchpaar). Sie erscheinen als ein Cover und du kannst kapitelgenau zwischen Lesen und Hören wechseln.'],
    ],
  },
  {
    title: 'Ansicht & Sortieren', icon: '🎨', items: [
      ['Ansicht', 'Knopf neben den Reitern: Raster, Regal oder Liste, Cover-Größe, was unter dem Cover steht, Lesefortschritt, Holz, Pflanzen. Jeder Reiter merkt sich seine eigene Ansicht – auf allen Geräten.'],
      ['Sortieren in zwei Stufen', 'Nacheinander antippen: zuerst = ①, danach = ② (zählt bei Gleichstand). Nochmal antippen entfernt.'],
      ['Gruppieren', 'Nach Serie oder Autor/in. „Gruppen sortieren“ z. B. ① Lese gerade, ② A–Z: Serien, in denen du gerade liest, stehen oben (auch wenn das Buch in einem anderen Regal ist). „Einzelbände“ immer unten.'],
      ['Pflanze', 'Im Regal steht eine Pflanze – antippen tauscht sie aus. Bei jedem App-Start steht sie woanders.'],
      ['Farben', 'Hell/Dunkel/Automatisch und pastellige Farbschemata für beides.'],
      ['Lichterkette', 'Im Dezember oben in der Bibliothek – in der Ansicht abschaltbar.'],
    ],
  },
  {
    title: 'Lesen', icon: '📖', items: [
      ['Blättern', 'Am linken/rechten Rand tippen oder wischen. Mitte antippen blendet die Leisten ein und aus.'],
      ['Lesezeichen', 'Doppelt tippen setzt ein Lesezeichen (oder das Lesezeichen-Symbol oben rechts). Liegt eins auf der Seite, ist das Symbol ausgefüllt. Antippen entfernt es.'],
      ['Markieren', 'Text markieren und loslassen → Kategorie antippen, fertig. Im selben Feld kannst du ein Emoji vergeben oder eine Notiz schreiben. Das Feld bleibt offen, bis du den Haken antippst.'],
      ['Personen, Orte und Lore', 'Einen Namen oder Begriff (z. B. „Bringer der Leere“) einmal markieren. Danach ist er im ganzen Buch in der Farbe der Kategorie markiert, auch in den Kapiteln davor. Längere Sätze bleiben einzelne Markierungen. Einstellbar je Kategorie: Wissensbuch → „Kategorien bearbeiten“ → „Überall im Text markieren“.'],
      ['Karte zu einer Person', 'Farbigen Namen antippen: Bild, deine Notizen, Gruppen, Verbindungen und wer oft zusammen vorkommt. „Erwähnungen“ zeigt jede Stelle bis zu deinem Lesestand, also ohne Spoiler. Bei Reihen auch aus früheren Bänden (gleiche Serie, Band eingetragen, Buch geladen). „Name und Markierungen ändern“ verbindet Spitznamen und Titel.'],
      ['Linien-Lesezeichen', 'Text markieren → „🔖 Lesezeichen“: setzt ein Lesezeichen genau an diese Zeile.'],
      ['Kopieren', 'Text markieren → „📋 Kopieren“. (Das Menü von iPhone/iPad erscheint im Buch nicht – alles läuft über die eigene Leiste.)'],
      ['Nachschlagen', 'Text markieren → „🔎 Nachschlagen“: Übersetzung, Wikipedia, Google-Suche – und „Zu Vokabeln hinzufügen“.'],
      ['Beziehungen', 'In der Übersicht einer Person „+ Beziehung“ antippen, z. B. „Schwester von“, und die andere Person wählen. Die Verbindung steht dann bei beiden.'],
      ['Wissensbuch', 'Heft-Symbol oben: Personen, Orte und Lore als Karten mit Bild, dazu Zitate & Notizen (nur einfache Markierungen), Kapitel und Bilder in der Reihenfolge des Buchs. Auch bei Hörbüchern und unter „Gelesen“.'],
      ['Ein Buch steht doppelt bei „Gelesen“', 'Die App erkennt meistens selbst, dass ein Buch von Hardcover und deine Datei dasselbe sind. Klappt das nicht: das Buch ohne Datei antippen → „Mit Buch zusammenführen …“ → deine Datei wählen. Es bleibt ein Eintrag mit deinen Markierungen und dem Lesedatum von Hardcover. Mit „Wieder trennen“ machst du es rückgängig.'],
      ['Wissen aus früheren Bänden', 'Du liest Band 3 und hast 1 und 2 schon gelesen? Im Buch: Wissensbuch → „Frühere Bände“ → bei jedem Band „EPUB hinzufügen“ oder ein Buch aus der Bibliothek wählen. Danach zeigen die Karten auch Textstellen, Notizen und Bilder von dort. Beim Markieren steht dabei, ob ein Name schon früher vorkam.'],
      ['Gruppen', 'Wissensbuch → „+ Gruppe“: Namen eingeben (z. B. „Brücke Vier“) und alle antippen, die dazugehören. Geht auch direkt beim Markieren und auf der Karte.'],
      ['Verbinden', 'Auf einer Karte „+ Verbinden“ und Personen, Orte oder Lore antippen, auch mehrere. Dazu passt z. B. „Schwester von“. Die Verbindung steht dann auf beiden Karten.'],
      ['Wer kommt hier vor?', 'Wissensbuch → „Kapitel“: alle markierten Personen und Orte aus diesem Kapitel bis zu deiner Stelle, mit Bild. Antippen öffnet die Karte.'],
      ['Was bisher geschah', 'Nach drei Tagen Pause fragt die App beim Öffnen, ob du einen Rückblick möchtest: wer zuletzt dabei war, deine letzten Markierungen und die letzten Zeilen. Sonst: Wissensbuch → „Kapitel“.'],
      ['Bilder aus dem Buch', 'Jedes Bild im Buch antippen: Es öffnet sich groß, mit zwei Fingern oder doppeltem Tippen kommst du näher heran. Behalten: „Speichern“ → „Bild speichern“ oder „Als Karte speichern“. Eigene Bilder: Wissensbuch → „Bilder“.'],
      ['Bilder zuordnen', 'Beim gespeicherten Bild „Bearbeiten“ → „Zuordnen“ und Person, Ort oder Lore antippen. Das Bild steht dann auf der Karte.'],
      ['Fanart zu einer Szene', 'Bild speichern, dann Wissensbuch → „Bilder“ → „Bild hinzufügen“. Bild öffnen → „Bearbeiten“ → „Kapitel“ und z. B. Kapitel 34 wählen. Es bleibt verdeckt, bis du das Kapitel gelesen hast. Danach zeigt die App es dir von selbst.'],
      ['Karten', 'Sobald ein Bild als Karte gespeichert ist, erscheint oben ein Karten-Symbol. Es öffnet alle Karten im Vollbild mit Zoom, auch die aus früheren Bänden.'],
      ['Stecknadeln', 'Karte öffnen → „Bearbeiten“ → „Stecknadel“ → auf die Karte tippen und einen markierten Ort wählen oder selbst einen Namen schreiben. Schon gesetzte Orte stehen nicht mehr in der Auswahl. Die Stecknadel führt zur Textstelle.'],
      ['Zeichnen', 'Stift-Symbol oben: mit dem Apple Pencil auf die Seite zeichnen. Der Finger zeichnet nicht, ein Wisch blättert. Die Leiste mit Stift, Textmarker, Radierer, Farben und Rückgängig steht am Rand. Mit dem Doppelpfeil über dem Haken wandert sie auf die andere Seite. Die Zeichnung hängt am Wort und bleibt dort, wenn du die Schrift änderst.'],
      ['Suche', 'Lupe oben: im ganzen Buch suchen.'],
      ['Zurück nach Links', 'Nach einem Sprung (Inhalt, Suche, Link) bringt dich „Zurück“ wieder an die alte Stelle.'],
      ['Restzeit', 'Unten: wie lange noch im Kapitel und im ganzen Buch – nach deinem eigenen Lesetempo.'],
      ['Schrift für Legasthenie', 'Im Buch „Aa“ → Schrift → „Legasthenie (OpenDyslexic)“: Buchstaben mit schwerem unterem Rand, die sich schlechter verwechseln lassen. Der Text wird dabei auf Flattersatz gestellt, damit keine großen Lücken entstehen. Funktioniert auch offline. Tipp: dazu den Zeilenabstand vergrößern.'],
      ['Scrollen zwischen Kapiteln', 'Im Scroll-Modus am Ende weiterziehen = nächstes Kapitel, am Anfang nach unten ziehen = voriges. Oder auf „Voriges Kapitel“ tippen (bei eingeblendeten Leisten).'],
      ['Ganze Seite', 'Buchseite antippen: Die Leiste oben verschwindet, der Text nutzt den Platz. Nochmal antippen holt sie zurück. Abschalten: „Aa“ → „Ganze Seite zum Lesen“. Uhr und Akku lässt das iPad bei Web-Apps immer stehen.'],
      ['Balken unten', 'Der Balken zeigt, wie weit du im Kapitel bist, und lässt sich darin verschieben. Die Prozentzahl daneben gilt für das ganze Buch.'],
      ['Kapitel wechseln', 'Die kleinen Pfeile ganz unten links und rechts springen ein Kapitel zurück oder vor. Mitten im Kapitel bringt dich der linke Pfeil erst an den Kapitelanfang.'],
      ['Darstellung „Aa“', 'Schrift, Größe, Zeilenabstand, Ränder, Seitenfarbe (auch „Passend“ zum Farbschema), Blättern oder Scrollen, Lese-Linie beim Scrollen (Höhe mit dem Regler einstellbar, z. B. 75 % = oberes Viertel).'],
      ['Hintergrund-Geräusch', '„Aa“ → ganz unten: Regen, Kamin, Meer oder Rauschen, leise bis laut. Läuft nur, solange das Buch offen ist.'],
      ['Lesen, Mitlesen, Hören', 'Bei Büchern mit eingebautem Ton (z. B. von Storyteller) gibt es drei Arten: nur lesen wie immer – ▶ oben = Mitlesen (der gesprochene Satz wird markiert, die Seite blättert von selbst) – 🎧 oben = nur hören mit großer Hörbuch-Ansicht (z. B. im Auto).'],
      ['Mitlesen', 'Startet beim ersten Satz der aktuellen Seite. Einen Satz antippen → ab dort weiterlesen (z. B. wenn du kurz nicht zugehört hast). Leiste unten: Satz zurück / vor, Pause, Geschwindigkeit (1×), Sleep-Timer (Mond), 🎧 = zur Hör-Ansicht, ✕ = beenden.'],
      ['Nur hören', 'Cover, Kapitel, 30 Sek. vor/zurück, Kapitel vor/zurück, Kapitelliste, Geschwindigkeit, Sleep-Timer. „Mitlesen“ oben rechts bringt dich genau zum Satz, der gerade läuft. Läuft auch bei gesperrtem Bildschirm, aber nur solange das Buch offen ist. Das Auto-Symbol oben zeigt riesige Knöpfe und „Merken“.'],
      ['Pause am Sperrbildschirm oder im Auto', 'Nach einer Pause kannst du 30 Minuten lang am Sperrbildschirm, im Auto oder mit den AirPods weiterhören, egal wo du pausiert hast. Danach musst du die App kurz öffnen. Hakt es trotzdem: Einstellungen → „Hör-Protokoll“ zeigt, was zuletzt passiert ist. Die Tasten für vor und zurück am Lenkrad springen 30 Sekunden.'],
      ['Zum Hörbuch wechseln', 'Beim Buchpaar: Kopfhörer-Symbol oben – das Hörbuch startet an derselben Stelle.'],
    ],
  },
  {
    title: 'Hören', icon: '🎧', items: [
      ['Bedienung', '30 Sekunden vor/zurück, Kapitel, Geschwindigkeit. Läuft auch bei gesperrtem Bildschirm (Steuerung im Sperrbildschirm).'],
      ['Pause mit AirPods', 'Nach dem Pausieren bleibt die App 30 Minuten „wach“, so geht Weiterspielen direkt über die AirPods, das Auto oder den Sperrbildschirm. Spielst du in der Pause etwas in einer anderen App ab, musst du Lesezeit danach kurz öffnen.'],
      ['Sleep-Timer', 'Mond-Knopf: 5–90 Minuten oder „Ende des Kapitels“.'],
      ['Markieren', '„Markieren“ merkt die aktuelle Stelle (etwas zurück, damit der Moment nicht verpasst ist) – mit Kategorie und Notiz.'],
      ['Auto-Modus', 'Auto-Symbol: riesige Knöpfe für unterwegs.'],
      ['Zum E-Book wechseln', 'Beim Buchpaar: „Im E-Book weiterlesen“ springt ins passende Kapitel.'],
    ],
  },
  {
    title: 'Vokabeln', icon: '🌱', items: [
      ['Sammeln', 'Beim Lesen ein Wort markieren → „🔎 Nachschlagen“ → „Zu Vokabeln hinzufügen“. Gespeichert werden Übersetzung und der Satz aus dem Buch.'],
      ['Üben', 'Deine Lesezeit (Flamme) → „Vokabeln“ → „Üben“: Karte antippen zum Aufdecken, dann „Gewusst“ oder „Nochmal“.'],
      ['Karteikasten', '„Gewusst“ schiebt die Karte ein Fach weiter (wieder dran nach 1, 3, 7, 16, 35 Tagen), „Nochmal“ zurück an den Anfang. Die Punkte zeigen, wie gut du sie kannst.'],
      ['Übersetzung ändern', 'In der Vokabel-Liste auf die Übersetzung tippen.'],
    ],
  },
  {
    title: 'Statistik', icon: '📊', items: [
      ['Deine Lesezeit', 'Flammen-Knopf in der Bibliothek: heute und Tage in Folge, der Monat mit Covern, diese Woche und deine Bücher. „Mehr Zahlen“ aufklappen für Uhrzeiten, die letzten 18 Wochen, Summen und Lesetempo.'],
      ['Monatskalender', 'An jedem Tag mit erreichtem Tagesziel steht das Buch, das du gelesen oder gehört hast. Mehrere Bücher stehen hintereinander, das meistgelesene vorn. Tag antippen zeigt alle mit den Zeiten.'],
      ['Zwei Geräte gleichzeitig', 'Wird auf zwei Geräten zur selben Zeit gelesen, zählt die Zeit nur einmal. Der Kindle hat Vorrang.'],
      ['Echte Bücher', 'Trag bei Hardcover ein, bis zu welcher Seite du gelesen hast. Die Seiten zählen an dem Tag, den du dort einstellst – auch nachträglich, bis zu einem halben Jahr zurück. Weil Hardcover keine Minuten kennt, schätzt die App die Zeit aus deinem Lesetempo („ca.“). Einmal nötig: Einstellungen → Hardcover → „Erlaubnis geben“. Was auf dem Kindle oder in der App schon gemessen wurde, zählt nicht doppelt.'],
      ['Bücherschrank', 'Ganz unten stehen die Bücher, die du selbst als gelesen markiert hast – in der App oder bei Hardcover (dafür in den Einstellungen anmelden) –, mit einem Fach pro Monat. Steht ein Buch bei Hardcover als gelesen, zählt das Datum von dort. Für 2026 zählen nur die Bücher und Daten von Hardcover, solange du dort angemeldet bist. Bücher ohne Lesedatum können nicht einsortiert werden. Fach antippen zeigt deine Bücher und Markierungen. In leeren Monaten steht eine Pflanze.'],
      ['Tagesziel', 'In den Einstellungen änderbar. Ein Tag zählt für den Streak, wenn du so lange gelesen oder gehört hast. Tage und Bücher unter dem Ziel erscheinen nicht in den Ansichten der Statistik; in den Summen unter „Mehr Zahlen“ zählt jede Minute.'],
      ['Lesetempo', 'Wird beim Umblättern gemessen (Seiten pro Stunde) – steht bei „Zahlen“.'],
      ['Alle Geräte', 'Die Lesezeit aller Geräte wird zusammengezählt, auch vom Kindle mit KOReader (dort muss die Lesestatistik eingeschaltet sein).'],
    ],
  },
  {
    title: 'Geräte, Hardcover & Sicherung', icon: '🔄', items: [
      ['Geräte abgleichen', 'Einstellungen → mit GitHub verbinden. Abgeglichen werden Position, Lesezeichen, Markierungen, Bilder, Cover, Regale, „Gelesen“, Ansicht, Vokabeln, Statistik. Bücher anderer Geräte erscheinen ausgegraut („Auf Mac“).'],
      ['Wann wird abgeglichen?', 'Beim Öffnen der App, beim Verlassen eines Buchs oder der App – und beim Lesen alle paar Minuten.'],
      ['Kindle mit KOReader', 'Mit der Lesezeit-Erweiterung für KOReader kommen Markierungen, Notizen, Lesefortschritt und Lesezeit vom Kindle in die App (bisher nur in diese Richtung). Auf dem Kindle: Werkzeuge → „Lesezeit“ → „Jetzt übertragen“. Die Markierungen stehen bei „Einfach markiert“. Am besten auf beiden dieselbe EPUB-Datei verwenden. In der App Geändertes oder Gelöschtes bleibt so; auf dem Kindle Gelöschtes bleibt in der App stehen.'],
      ['Fortschritt vom Kindle', 'Hast du zuletzt auf dem Kindle gelesen, zeigt die Bibliothek diesen Stand. Beim Öffnen fragt die App, ob du dorthin springen möchtest. An Hardcover schickt Lesezeit den Kindle-Stand nicht – das macht das Hardcover-Plugin in KOReader.'],
      ['Hardcover', 'Einstellungen → Hardcover verbinden, beim Buch „…“ → „Hardcover“ verknüpfen. Fortschritt wird beim Verlassen des Buchs (bzw. Pause im Hörbuch) gesendet, beim Lesen alle 10 Min. Zitate und Momente nur für Follower.'],
      ['Datensicherung', 'Einstellungen → „Sicherung erstellen“ (ohne Buchdateien, auf Wunsch mit Anmeldungen) und „Wiederherstellen“.'],
      ['Speicherplatz', 'Einstellungen zeigt, wie viel Platz Hörbücher, E-Books und Cover belegen, zusammengezählt aus den gespeicherten Dateien.'],
    ],
  },
  {
    title: 'Updates', icon: '✨', items: [
      ['Neue Version', 'Neue Versionen lädt die App von selbst. Liegt eine bereit, steht in der Bibliothek „Neue Version bereit“ → „Neu starten“. Erscheint nichts: App ganz schließen (am iPhone nach oben wegwischen) und neu öffnen, falls nötig zweimal.'],
      ['Was ist neu', 'Nach einem Update zeigt die Bibliothek kurz, was sich geändert hat. Mit „Verstanden“ verschwindet es. Nachlesen: Einstellungen ganz unten → „Version …“. Dort siehst du auch, ob alle Geräte dieselbe Version haben.'],
    ],
  },
]

export default function HelpScreen() {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const sections = SECTIONS.map(s => ({
    ...s,
    items: q ? s.items.filter(([a, b]) => `${a} ${b} ${s.title}`.toLowerCase().includes(q)) : s.items,
  })).filter(s => s.items.length)

  return (
    <div className="stats help-page">
      <header className="stats-header">
        <button className="icon-btn" onClick={() => history.length > 1 ? history.back() : navigate('/settings')} aria-label="Zurück"><Icon name="back" /></button>
        <h1>Hilfe</h1>
      </header>

      <input className="input help-search" type="search" placeholder="Suchen, z. B. Lesezeichen" value={query}
        onChange={e => setQuery(e.target.value)} aria-label="Hilfe durchsuchen" />

      {sections.map(s => (
        <details key={s.title} className="stats-card help-section" open={!!q}>
          <summary><span className="help-icon">{s.icon}</span>{s.title}</summary>
          <dl>
            {s.items.map(([a, b]) => (
              <div key={a} className="help-item"><dt>{a}</dt><dd>{b}</dd></div>
            ))}
          </dl>
        </details>
      ))}
      {!sections.length && <p className="muted">Nichts gefunden.</p>}
    </div>
  )
}

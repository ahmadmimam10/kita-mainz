# Kitabedarfsplan Mainz

Offene Auswertung des Kindertagesstättenbedarfsplans 2026 der Landeshauptstadt Mainz:
Plätze, Bedarf und Versorgung bis 2030 für die Gesamtstadt, 15 Stadtteile und 127 Einrichtungen –
mit Karten, Erreichbarkeitsanalyse, Szenario-Simulator und KI-Assistent.

Die Seite ist ein statischer Export (Next.js) und läuft auf GitHub Pages. Es gibt keine Anmeldung,
keine Datenbank und keinen Verwaltungsbereich; alle Zahlen liegen als Dateien im Repository.

## Aufbau

| Ordner | Inhalt |
| --- | --- |
| `src/app` | Seiten (Übersicht, Mainz gesamt, Stadtteile, Einrichtungen, Maßnahmen, Erreichbarkeit, Simulator) |
| `src/views`, `src/components` | Ansichten und Bausteine (Karten, Diagramme, Assistent) |
| `src/data` | Daten des Bedarfsplans (Planreihen, Einrichtungen, Adressen, Schulen, Sozialräume) |
| `public/data` | Stadtteilgrenzen, vorberechnete ÖPNV-Erreichbarkeit, Schulwege |
| `public/downloads` | Bedarfsplan als PDF und Datentabelle als Excel |
| `worker` | Kleiner Hilfsdienst (Cloudflare Worker) für KI-Assistent und Erreichbarkeit |
| `scripts` | Datenprüfung und Tests |

## Lokal starten

```bash
npm install
npm run dev          # http://localhost:3000
```

Prüfen und bauen:

```bash
npm run typecheck
npm test
npm run audit:data   # prüft Summen, Verknüpfungen und Koordinaten der Daten
npm run build        # statischer Export nach ./out
```

## Veröffentlichen

Jeder Push auf `main` baut die Seite und veröffentlicht sie über GitHub Pages
(`.github/workflows/deploy.yml`). In den Repository-Einstellungen muss unter
*Settings → Pages → Source* „GitHub Actions“ gewählt sein.

## KI-Assistent und Erreichbarkeit

Beide Funktionen brauchen Schlüssel von Drittanbietern (DeepSeek, Geoapify). Damit die Schlüssel
nicht öffentlich auf der Seite stehen, laufen die Anfragen über einen kleinen Hilfsdienst bei
Cloudflare (kostenloser Tarif genügt). Ohne den Dienst funktioniert die Seite vollständig –
Assistent und Erreichbarkeitsberechnung zeigen dann den Hinweis „noch nicht eingerichtet“.

1. Dienst veröffentlichen

   ```bash
   npx wrangler login
   npm run worker:deploy
   ```

   Die Ausgabe nennt die Adresse des Dienstes, z. B. `https://kita-mainz-api.<name>.workers.dev`.

2. Schlüssel hinterlegen (die Eingabe erfolgt verdeckt im Terminal)

   ```bash
   npx wrangler secret put DEEPSEEK_API_KEY --config worker/wrangler.toml
   npx wrangler secret put GEOAPIFY_API_KEY --config worker/wrangler.toml
   ```

3. Adresse des Dienstes im Repository eintragen:
   *Settings → Secrets and variables → Actions → Variables* → `NEXT_PUBLIC_API_BASE`.
   Danach die Seite neu veröffentlichen (Actions → „Seite veröffentlichen“ → *Run workflow*).

Welche Seiten den Dienst verwenden dürfen, steht in `worker/wrangler.toml` (`ALLOWED_ORIGINS`).

## Daten und Quellen

- Kindertagesstättenbedarfsplan 2026 der Landeshauptstadt Mainz (Kapazitätsstand 31.12.2025,
  Maßnahmenstand 01.04.2026)
- Kartenoptiken (in jeder Karte wählbar): OpenStreetMap-Mitwirkende (Hell, Farbig), basemap.de und
  TopPlusOpen des BKG (Amtlich, Schlicht), Luftbilder des Landes Rheinland-Pfalz (LVermGeoRP) und – für
  die rechte Rheinseite – der Hessischen Verwaltung für Bodenmanagement und Geoinformation
- Geokodierung, Routen und Erreichbarkeitsflächen: Geoapify
- Stadtteilgrenzen: OpenStreetMap-Mitwirkende; Sozialräume: Zusammenfassung der Stadtteile
- Grundschulbezirke: `public/data/grundschulbezirke.geojson`, 22 Flächen. Quelle der Grenzen ist die
  Bekanntmachung des Schulamts „Anmeldung der Schulneulinge“ im Amtsblatt der Stadt Mainz Nr. 01 vom
  09.01.2026 (S. 6–9). Sie beschreibt 8 Bezirke als Stadtteil und 14 als Abfolge von Straßen, Bahnlinien
  und Gemarkungsgrenzen. `node scripts/build-catchments.mjs` zeichnet diese Beschreibungen auf dem
  Straßen- und Schienennetz von OpenStreetMap nach, setzt sie zu einer lückenlosen Aufteilung der Stadt
  zusammen und prüft das Ergebnis: Alle 126 zugeordneten Kitas und alle 22 Grundschulen liegen im
  beschriebenen Bezirk. Es ist keine amtliche Geometrie; maßgeblich im Einzelfall ist die Auskunft des
  Schulamts. Stellen, an denen der Text ausgelegt werden musste, stehen in der Datei unter `hinweise`.
  Ändert die Stadt die Bezirke, werden die Straßenfolgen im Skript angepasst und die Datei neu erzeugt.

## Zeichnungen

Jede Seite mit Seitenkopf-Bild trägt eine **Stadtansicht**: eine breite, flache Zeichnung wie der Aufriss auf
einem Planblatt (feine Tuschelinie, wenige Farbflächen in den Farben der Seite). Sie steht rechts unten auf der
Trennlinie des Seitenkopfs – die Linie ist ihr Boden – und läuft nach links ins Papier aus. Es gibt eine
Ansicht für „Mainz gesamt“, Maßnahmen, Simulator und je eine für die 15 Stadtteile (die Rheinfront, die
Stilvorlage aller Ansichten, steht seit dem Stadtmodell auf keiner Seite mehr). In den Stadtteil-Listen steht als kleines Zeichen ein Ausschnitt derselben Zeichnung.

Die Zeichnungen sind KI-erzeugt: Nano Banana 2.1 (Google) über fal.ai. Die Rheinfront ist die Vorlage, alle
anderen wurden mit ihr als Stilreferenz erzeugt, damit Strich und Farben zusammenpassen. Sie zeigen typische
Motive, keine genauen Abbilder der Orte, und stehen nur auf den Seiten, nicht in Karten und Exporten.

Jede Ansicht ist schon so gezeichnet, dass sie von links nach rechts entsteht: links feiner Strich und niedrige
Häuser, dann zarte Farbe, rechts das Bauwerk in voller Farbe. Auf der Seite zieht sie sich über die ganze Breite
des Seitenkopfs. Der Text steht oben; darunter bleibt ein Streifen frei, in dem die niedrigen Häuser links stehen.
Rechts vom Text steht die Zeichnung in voller Farbe, hinter dem Text wird sie nach links stetig zarter und läuft
am Rand ins Papier aus (`globals.css`, `.pagehead-art`). Wo die volle Farbe beginnt, bestimmt
`src/components/page-art.tsx` aus dem Text, den die Zeichnung wirklich berühren würde – Zeilen, hinter denen nur
Himmel ist, zählen nicht.

Die Originale (PNG auf Weiß) liegen in `.cache/ansichten/` und sind nicht im Repository.
`node scripts/build-ansichten.mjs` schneidet sie zu, macht den weißen Grund durchsichtig und schreibt
`public/images/ansicht/<name>.webp` (2000 px), `<name>-1100.webp`, `klein/<name>.webp` (Listenzeichen) und
die Maße nach `src/data/ansichten.json`. Das Foto in der Fußzeile (`public/images/ahmed-imam.jpg`) ist kein
KI-Bild.

## Stadtmodell der Startseite

Die Startseite besteht aus einem einzigen Bild: Mainz als Modell in Schrägsicht
(Geometrie in `src/lib/city-model.ts`, Bewegung in `src/components/city-model.tsx`, Gestaltung in
`src/styles/city-model.css`). Jeder Stadtteil ist ein Block in seinem
wirklichen Umriss; **Höhe und Farbe** zeigen den Versorgungsgrad des gewählten Jahres (Gesamt, U2 oder Ü2) –
bewusst verhalten: Die Blöcke unterscheiden sich nur um wenige Einheiten in der Höhe, die Deckflächen sind fast
papierfarben, nur die Wände tragen einen blassen Ton. Man sieht die Versorgung, sie bestimmt das Blatt aber
nicht. Auf der Farbskala der Legende markiert ein feiner Strich mit „Mainz“ und Prozentzahl den Wert für die
ganze Stadt; er folgt Jahr und Auswahl.
Auf jedem Block steht nur sein Bauwerk und direkt links daneben ein schlanker verzinkter Mast mit zwei
**Straßenschildern in Mainzer Art**, zurückhaltend gezeichnet: oben der Name, darunter auf einem kleineren Schild der
Versorgungsgrad, gedecktes
Blau mit weißer Schrift und haarfeiner weißer Randlinie. Alle Schilder hängen hoch oben am Mast und zur selben Seite
(links, vom Bauwerk weg); der Mast steht auf einer kleinen runden Fußplatte mit weichem Schatten. Sonst steht nichts
auf den Blöcken – keine Häuschen, Bäume oder Schiffe –, damit das Blatt ruhig bleibt. Ein Klick auf Block oder Schild führt zum Stadtteil; unter dem Zeiger wächst der Block ein Stück und zeigt Plätze, Kinder und Saldo. Beim Jahreswechsel
wachsen oder sinken die Blöcke, und wo sich der Wert ändert, dreht sich das Zahlschild einmal ganz um den Mast und
kommt mit der neuen Zahl wieder nach vorn. Titel und Fließtext gibt es auf dieser Seite nicht – alles Weitere steht auf den
anderen Seiten.

Das Modell wird **beim Bauen der Seite** gerechnet (`build()` in `src/lib/city-model.ts`, aufgerufen in
`src/app/page.tsx`) und steht fertig im ausgelieferten HTML: Die Karte erscheint mit dem ersten Bild, auch bevor
ein Skript geladen ist. Im Browser wird nur noch bewegt. Gezeichnet wird mit **exakter Verdeckung**: Eine Wand
reicht nur von der Höhe des Nachbarblocks davor bis zur eigenen Höhe; steht kurz davor ein Block, dessen Höhe
dazwischen liegt, wird die Wand dort geteilt. Wände, Bodenfugen und Deckflächen werden Höhenstufe für Höhenstufe
von unten nach oben gelegt (`massMarkup()`), so verdeckt an jedem Übergang das Richtige – wie in einem
3D-Programm. Nachgeprüft mit Sichtstrahlen für alle Jahre, alle drei Werte, jeden angehobenen Block und die
Zwischenstände der Bewegung. Vorgerechnete Bilder (etwa aus Blender) wurden bewusst nicht verwendet: Das Modell
bliebe dann stehen, statt beim Jahreswechsel zu wachsen und auf den Zeiger zu reagieren, und die Seite würde
schwerer.

Den Platz der Schilder sucht das Modell beim Bauen selbst (`build()`): Der Mast steht direkt links neben dem
Bauwerk, knapp vor dessen linkem Fuß; ist dort kein Platz, rückt er ein Stück, notfalls auf die rechte Seite (dann
hängen die Schilder zwischen Mast und Bauwerk). Er steht auf dem eigenen Block, mit Abstand zum Rand, und Mast und
Schilder stehen bei keinem Jahr und keiner Auswahl vor oder hinter einem Bauwerk, einem Schatten oder einem anderen
Schild. Wo ein Nachbarbauwerk im Weg war, sind Bauwerke in der Tabelle `PLACE` ein Stück verrückt (Oberstadt,
Drais, Lerchenberg); heute stehen alle 15 Schilder links. Ein langer Name bricht in zwei Zeilen um
(Hartenberg/Münchfeld). Die Länge der Schilder ergibt sich aus Zeichenbreiten von Big Shoulders, die im Browser
gemessen wurden (`GLYPH`); das untere Schild ist so lang wie die längste Zahl, die es je zeigt, und bleibt beim
Jahreswechsel gleich. Die Schilder sind klein gehalten (Schrift 7 Einheiten auf dem 1200 Einheiten breiten Plan); das
Zahlschild ist noch einmal kleiner, 70 % des Namensschilds in Höhe, Schrift und Innenabstand, wie ein Zusatzschild.
Wird die Karte klein gezeigt (Handy, Tablet, kleiner Laptop), wächst das ganze Schild samt Mast um seinen Fuß bis auf
das 1,5-Fache, damit die Schrift etwa 7,5 px groß bleibt und das Schild seine Gestalt behält; Platz dafür hält schon
die Suche frei.

Ändert sich ein Wert (Jahr oder Altersgruppe), **dreht sich das Zahlschild einmal um den Mast**: Es schwenkt nach
vorn, zeigt in der Mitte der Drehung seine schlichte blaue Rückseite, läuft hinter Mast und Bauwerk herum und kommt
mit der neuen Zahl wieder nach vorn – 0,9 s, sanft an- und auslaufend, von West nach Ost um bis zu 0,18 s versetzt,
sodass eine Drehung in einen Schritt der Jahreswiedergabe passt. Gerechnet ist die Drehung in derselben Schrägsicht
wie das Modell: eine Scherung der Schildebene um die Mastachse (zur Seite um cos, in die Tiefe um sin mal der
Tiefenstauchung). Damit das Schild in der hinteren Hälfte hinter Mast und Bauwerk verschwindet und in der vorderen
davor steht, liegt es zweimal im Bild, einmal vor und einmal hinter dem Bauwerk; das Skript zeigt je nach Stellung
das richtige. Die Zahl wechselt, solange das Schild nicht nach vorn zeigt. Ändert sich der Wert während der Drehung
noch einmal, dreht es sich danach erneut. Ohne erwünschte Bewegung („Bewegung reduzieren“), gleich nach dem Laden (die
Seite stellt dann nur das zuletzt gewählte Jahr wieder her) und wenn die Seite im Hintergrund läuft, steht die neue
Zahl sofort da.

Die Projektion ist gerechnet, nicht gezeichnet: Der Plan wird um 14° gedreht und in der Tiefe gestaucht,
Senkrechte bleiben senkrecht. Der Rhein ist ein blaues Band entlang der äußeren Ufer von Mombach bis Laubenheim,
mit zwei feinen Strömungslinien; das andere Ufer bleibt leer. Die
Blöcke stehen von Anfang an fertig da und kommen beim Laden nur ein Stück herauf, samt Bauwerk, Schild und
Schatten als ein Stück; sonst wird nur beim Jahreswechsel und unter dem Zeiger bewegt. Auf schmalen
Bildschirmen behält das Modell eine lesbare Größe und lässt sich seitlich schieben.

Die 15 Bauwerke sind KI-erzeugt (Nano Banana 2.1 über fal.ai), alle nach einem Stil- und Winkelblatt: gleiche
Schrägsicht wie das Modell, Licht von links oben, feine Tuschelinie, lasierte Flächen, weißer Grund ohne Sockel.
Sie zeigen typische Motive, keine genauen Abbilder – und mit Absicht nicht überall die Kirche: Industriehalle
(Mombach), Kunsthalle am Zollhafen (Neustadt), Dom (Altstadt), Hochhäuser (Hartenberg/Münchfeld), Rathaus
(Gonsenheim), Zitadelle (Oberstadt), Stadion (Bretzenheim), Flugplatz (Finthen), Obsthof (Drais), Sendezentrum
(Lerchenberg), Wallfahrtskirche (Marienborn), Hofreite (Hechtsheim), Zementwerk (Weisenau), Weingut (Laubenheim),
Windräder (Ebersheim).

Damit nichts schwebt, liest das Skript aus jeder Zeichnung die **Standlinie** – ihre Unterkante am Boden – und
schreibt sie mit ins Verzeichnis; wo die Unterkante steiler springt, als eine Bodenkante laufen kann (überhängender
Turm, Tragfläche), endet die Linie. Das Modell zieht daraus eine feine dunkle Fuge und einen kurzen, weichen
Schlagschatten, der genau an der Unterkante beginnt und nach rechts fällt. Mit derselben Linie prüft es den
Standort: Jedes Bauwerk muss mit allen Punkten seiner Standlinie auf dem eigenen Block
stehen – ein Bauwerk rückt dafür von der gewünschten Lage zur nächsten passenden Stelle und wird notfalls kleiner. Die Originale liegen in `.cache/modell/quelle/` (nicht im
Repository). `node scripts/build-modell.mjs` stellt sie frei – Weiß wird nur vom Bildrand her durchsichtig,
helle Wände im Inneren bleiben – und schreibt `public/images/modell/<name>.webp` sowie Maße und Standlinien nach
`src/data/modell.json`. Lage und Größe einzelner Bauwerke auf ihrem Block stehen in der Tabelle `PLACE`
im Baustein.

## Luftbild

Links des Rheins kommt das Luftbild direkt vom Dienst des Landes Rheinland-Pfalz. Der hessische Dienst
(rechts des Rheins) braucht rund eine Sekunde je Kachel; seine Bilder liegen deshalb bis Zoom 16 als fertige
Kacheln in `public/luftbild-hessen/` (rund 1.700 Dateien, 24 MB; Verzeichnis in
`src/data/luftbild-hessen.json`). `node scripts/build-luftbild-hessen.mjs` holt sie neu ab. Erst ab
Zoom 17 und weit außerhalb von Mainz wird der hessische Dienst direkt gefragt.

## Logo und Zeichensprache

**Zeichen:** Baublöcke im Stadtraster um einen roten Standort. Je weiter ein Block entfernt ist – gezählt in
Blöcken entlang der Straßen –, desto kleiner ist er gezeichnet; nach vier Blöcken endet das Zeichen. So entsteht
die Raute, die eine Erreichbarkeitsfläche in einem Straßenraster hat. Rastermaß 6 px; der rote Standort füllt sein
Feld (6 px), die Blöcke werden in Zweierschritten kleiner (4, 4, 2, 2). Weil alle Maße gerade sind, liegt jede Kante
auf einem ganzen Pixel. Im Seitenkopf und in der Fußzeile wird das Zeichen im Dokument gezeichnet
(`src/components/zeichen.tsx`), `node scripts/build-logo.mjs` schreibt nach derselben Regel
`public/zeichen.svg`, `public/favicon.svg` und `public/favicon.png` (Kern des Zeichens auf Papiergrund).

**Zeichensprache** (`src/styles/raster.css`): Die Seite ist ein gesetztes Planwerk – Linien, ruhige
Flächen, keine Rundungen. Das Raster des Zeichens ist nirgends Schmuck oder Textur. Aus ihm kommen genau drei kleine
Zeichen mit fester Bedeutung:

- *Standort*: Ein rotes 6-px-Quadrat heißt „hier“ oder „gewählt“ – aktive Seite in der Navigation, gewähltes
  Planungsjahr, gewählte Tabellenzeile, Treffer in der Suche, Ausgangspunkt auf der Karte (auch im Export). Rot hat
  sonst nur seine Bedeutung in den Daten (Unterversorgung).
- *Richtung*: Drei Quadrate (2 · 4 · 6 px) sind der Weiter-Pfeil an Verweisen – sonst nirgends.
- *Punktraster*: Feine Punkte heißen „geplant, noch nicht da“ – Prognosejahre in den Diagrammen und auf der
  Jahresleiste, fehlende Plätze bis zur 100-%-Marke im Versorgungsbalken.

Alles andere bleibt Linie und Fläche: Balken als ruhige Fläche auf einer feinen Skalenlinie, das Foto in der
Fußzeile als schlichtes Quadrat.

**Schrift:** Überschriften und große Zahlen in Big Shoulders (schmale Grotesk nach Art von Planköpfen und
Stadtschildern; `--font-display`), Text und Tabellen in IBM Plex Sans. Die Exporte (PDF, Word) behalten ihre
eingebetteten Schriften.

**Bewegung** folgt einem Gedanken: In Ruhe ist die Seite ein Planwerk; wo der Zeiger steht, zeigt sie ihr Raster –
nach der Regel des Zeichens: Vom Zeiger als Standort aus ändert sich das Maß der Felder mit der Entfernung
(entlang der Straßen gezählt, daher die Raute). Alles läuft weich und kurz, nie in Stufen; bei „Bewegung
reduzieren“ und ohne Skript bleibt die Seite still. Die gemeinsamen Werkzeuge stehen in `src/lib/raster-fx.ts`.

- *Zeichen*: baut sich beim Laden vom Kern nach außen auf; beim Überfahren läuft eine Welle denselben Weg.
- *Stadtansicht* (`src/components/page-art.tsx`): entsteht beim Laden von rechts, vom Bauwerk aus, nach links –
  vor ihrer Kante stehen kurz die Baublöcke, aus denen sie wird. Unter dem Zeiger zerfällt die Zeichnung selbst in
  Kacheln (sie wird nicht ausgeblendet): Die mittlere Kachel rückt leicht näher, die um sie weichen zurück und
  kommen wellenförmig auf ihr Maß zurück; weiter weg bleibt das Bild unverändert. Ein Klick schickt eine solche
  Welle durch das ganze Bild.
- *Foto in der Fußzeile* (`src/components/portrait.tsx`): Das Foto selbst steht immer da, scharf und ganz; die
  Leinwand darüber ist in Ruhe leer. Bis es ins Blickfeld kommt, ist es gedämpft grau. Taucht es beim Blättern auf,
  kommen Licht und Farbe vom roten Standort in der Mitte aus, Feld für Feld. Zeiger, Klick oder Tastatur schicken
  danach einen schmalen Lichtschein durch das Foto, von der berührten Stelle aus. Zerlegt oder verschoben wird das
  Foto nie; kann die Leinwand nicht zeichnen, bleibt es einfach farbig stehen.
- *Knöpfe* (`src/components/raster-buttons.tsx`, einmal im Layout): Ein Knopf füllt sich von der Stelle aus, an
  der der Zeiger ihn betritt, als Welle aus Blöcken, und zieht sich zur Austrittsstelle zurück. Ein Druck auf
  einen Knopf oder Schalter schickt einen leisen Ring aus Quadraten vom Druckpunkt nach außen.
- *Auswahlmenüs und Trefferlisten* (`raster.css`): Ein Menü rollt von der Kante seines Felds nach unten ab, seine
  Zeilen rücken kurz nacheinander von links ein. Die gewählte Zeile trägt den roten Standort, die Zeile unter dem
  Zeiger ein kleines Quadrat. Die Auswahlfelder nutzen dafür das gestaltbare Auswahlmenü des Browsers
  (`appearance: base-select`, Chrome und Edge); in anderen Browsern bleibt das Menü des Systems.
- *Marker und Balken*: Der rote Marker gleitet in der Navigation zur neuen Seite und auf der Jahresleiste zum
  gewählten Jahr. Balken wachsen aus der Skala, ein neu gesetzter Startpunkt auf der Karte meldet sich mit zwei
  leisen Wellen.

## Karten und Exporte

Jede Karte hat rechts ein Ebenen-Fenster (Stadtteilgrenzen, Sozialräume, Grundschulbezirke, Grundschulen,
weiterführende Schulen, Kitas, Kita-Namen, Kartenoptik). Alle Grenzen sind reine Linien in eigener Farbe.
Was auf der Karte ein- oder ausgeschaltet ist, gilt auch für den Export.

Das Mausrad zoomt die Karte, sobald der Zeiger darüber steht – ohne Klick; außerhalb der Karte scrollt die
Seite. Wer die Seite scrollt und dabei mit dem Zeiger über eine Karte gerät, scrollt weiter, bis das Rad kurz
ruht (`watchWheel` in `map-frame.tsx`).

**Karte exportieren** (Knopf an jeder Karte, `src/components/maps/map-export.tsx`):

- Format: PDF, Word, Bild (PNG) oder GeoJSON; Papier A4/A3, Hoch- oder Querformat, Titel und Untertitel
- Ausschnitt: auf den Inhalt zugeschnitten oder wie auf dem Bildschirm
- Beschriftung: Namen, nur Nummern oder keine; Tabelle bei der Karte, auf eigener Seite oder ohne
- In Word sind die Namensschilder verschiebbare Textfelder mit Führungslinie, die Tabellen echte Tabellen.
- Namensschilder: Jedes Schild steht direkt am Punkt oder ist mit einer Linie verbunden; in dichten Gruppen
  stehen die Schilder bündig in Spalten links und rechts der Gruppe. Bei mehr als 60 Punkten im Ausschnitt
  zeigt die Karte Nummern statt Namen (Nummer = Zeile der Tabelle); ein Hinweis unter der Karte sagt das dazu.
- Der Kartengrund wird für den Export 1,5-fach größer aufgebaut als die Zeichenfläche, damit er scharf bleibt
  (rund 250 dpi auf A4).

**Bericht erstellen** (Seite „Einrichtungen“, `src/components/export/`): gegliedert nach Stadtteil,
Sozialraum, Grundschulbezirk oder Träger, für einzelne oder alle Gebiete, je Gebiet ein Abschnitt oder
alle zusammen auf einer Karte – mit Deckblatt, Übersicht, Kennzahlen, Karte und Tabelle, als PDF oder Word.
Alle Abschnitte eines Berichts haben denselben Seitenaufbau (der Abschnitt mit dem größten Platzbedarf gibt
ihn vor). Das Gebiet des Abschnitts bleibt auf der Karte klar, die Umgebung wird grau abgeblendet
(abschaltbar: „Umgebung des Gebiets abblenden“).

PDF und Word entstehen aus demselben Seitenplan (`report-model.ts`); gezeichnet wird in
`map-paint.ts` (Punkte, Schilder, Legende), `sheet-run.ts` (Kartenexport), `report-maps.ts`
(Berichtskarten), `report-pdf.ts` und `report-word.ts`.

Word sieht aus wie das PDF: `report-word.ts` setzt jede Seite nach demselben Plan – gleiche Maße, gleiche
Umbrüche (Textbreiten werden wie im PDF gemessen), dieselben Schriften (IBM Plex Sans und Source Serif 4 sind
in die Word-Datei eingebettet, `report-fonts.ts`). Texte und Tabellen bleiben dabei echte Word-Elemente, die
Namensschilder Textfelder; ihre Führungslinien sind dort ausgespart, wo sie einen anderen Punkt kreuzen.
Geprüft wird durch Umwandeln der Word-Datei in PDF und Vergleich der Textpositionen mit dem PDF-Export
(Abweichung unter 0,1 mm).

Die Seite ist ein inoffizielles Auswertungswerkzeug und ersetzt nicht den beschlossenen Bedarfsplan.

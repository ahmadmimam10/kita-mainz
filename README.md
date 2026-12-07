# Kita-Bedarfsplan Mainz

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
Ansicht für die Startseite (Rheinfront), „Mainz gesamt“, Maßnahmen, Simulator und je eine für die
15 Stadtteile. In den Stadtteil-Listen steht als kleines Zeichen ein Ausschnitt derselben Zeichnung.

Die Zeichnungen sind KI-erzeugt: Nano Banana 2.1 (Google) über fal.ai. Die Rheinfront ist die Vorlage, alle
anderen wurden mit ihr als Stilreferenz erzeugt, damit Strich und Farben zusammenpassen. Sie zeigen typische
Motive, keine genauen Abbilder der Orte, und stehen nur auf den Seiten, nicht in Karten und Exporten.

Die Originale (PNG auf Weiß) liegen in `.cache/ansichten/` und sind nicht im Repository.
`node scripts/build-ansichten.mjs` schneidet sie zu, macht den weißen Grund durchsichtig und schreibt
`public/images/ansicht/<name>.webp` (2000 px), `<name>-1100.webp`, `klein/<name>.webp` (Listenzeichen) und
die Maße nach `src/data/ansichten.json`. Das Foto in der Fußzeile (`public/images/ahmed-imam.jpg`) ist kein
KI-Bild.

## Luftbild

Links des Rheins kommt das Luftbild direkt vom Dienst des Landes Rheinland-Pfalz. Der hessische Dienst
(rechts des Rheins) braucht rund eine Sekunde je Kachel; seine Bilder liegen deshalb bis Zoom 16 als fertige
Kacheln in `public/luftbild-hessen/` (rund 1.700 Dateien, 24 MB; Verzeichnis in
`src/data/luftbild-hessen.json`). `node scripts/build-luftbild-hessen.mjs` holt sie neu ab. Erst ab
Zoom 17 und weit außerhalb von Mainz wird der hessische Dienst direkt gefragt.

## Logo

`public/zeichen.webp` (Seitenkopf) und `public/favicon.png` – ein kleines Haus mit Baum und Rutsche in
derselben Zeichenart wie die Stadtansichten, ebenfalls KI-erzeugt und von `scripts/build-ansichten.mjs` aus
`.cache/zeichen.png` aufbereitet.

## Karten und Exporte

Jede Karte hat rechts ein Ebenen-Fenster (Stadtteilgrenzen, Sozialräume, Grundschulbezirke, Grundschulen,
weiterführende Schulen, Kitas, Kita-Namen, Kartenoptik). Alle Grenzen sind reine Linien in eigener Farbe.
Was auf der Karte ein- oder ausgeschaltet ist, gilt auch für den Export.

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

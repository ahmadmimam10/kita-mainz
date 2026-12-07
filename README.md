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
  TopPlusOpen des BKG (Amtlich, Schlicht), Luftbilder des Landes Rheinland-Pfalz (LVermGeoRP)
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

## Karten und Exporte

Jede Karte hat rechts ein Ebenen-Fenster (Stadtteilgrenzen, Sozialräume, Grundschulbezirke, Grundschulen,
weiterführende Schulen, Kitas, Kartenoptik) und einen Export: Bild (PNG), Word-Dokument mit Karte und
bearbeitbaren Tabellen sowie GeoJSON mit den gezeigten Flächen und Punkten. Die Bausteine dafür stehen in
`src/lib/export-tools.ts`.

Die Seite ist ein inoffizielles Auswertungswerkzeug und ersetzt nicht den beschlossenen Bedarfsplan.

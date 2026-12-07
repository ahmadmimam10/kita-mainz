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
- Kartengrund: © OpenStreetMap-Mitwirkende
- Geokodierung, Routen und Erreichbarkeitsflächen: Geoapify
- Grundschulbezirke: Kartendienst der Landeshauptstadt Mainz

Die Seite ist ein inoffizielles Auswertungswerkzeug und ersetzt nicht den beschlossenen Bedarfsplan.

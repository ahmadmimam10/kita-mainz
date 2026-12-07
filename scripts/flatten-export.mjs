// Nach dem statischen Export: Next.js legt die Teilstücke für das Vorladen von Seiten
// in Unterordnern ab (…/__next.simulator/__PAGE__.txt), der Browser fragt sie aber mit
// Punkten an (…/__next.simulator.__PAGE__.txt). Ein einfacher Dateiserver wie GitHub Pages
// kann das nicht umschreiben – deshalb werden die Dateien hier zusätzlich flach abgelegt.
import { copyFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const out = new URL("../out/", import.meta.url);
let copied = 0;

async function flatten(directory, target, prefix) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const source = join(directory, entry.name);
    if (entry.isDirectory()) await flatten(source, target, `${prefix}.${entry.name}`);
    else {
      await copyFile(source, join(target, `${prefix}.${entry.name}`));
      copied += 1;
    }
  }
}

async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === "_next") continue;
    const path = join(directory, entry.name);
    if (entry.name.startsWith("__next.")) await flatten(path, directory, entry.name);
    else await walk(path);
  }
}

await walk(decodeURIComponent(out.pathname).replace(/^\/([A-Za-z]:)/, "$1"));
console.log(`Export nachbearbeitet: ${copied} Vorlade-Dateien flach abgelegt.`);

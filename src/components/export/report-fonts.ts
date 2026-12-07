/**
 * Schriften der Exporte: dieselben drei Dateien für PDF (eingebettet über jsPDF) und Word (im Dokument eingebettet).
 * Sie werden einmal je Sitzung geladen; schlägt das fehl, greifen in beiden Formaten Standardschriften.
 */
import { asset } from "@/lib/paths";

export const FONT_FILES = [
  { file: "IBMPlexSans-Regular.ttf", family: "IBM Plex Sans" },
  { file: "IBMPlexSans-SemiBold.ttf", family: "IBM Plex Sans SemiBold" },
  { file: "SourceSerif4-SemiBold.ttf", family: "Source Serif 4 SemiBold" },
] as const;

let cache: Promise<ArrayBuffer[] | null> | null = null;

export function loadFontBytes() {
  if (!cache) {
    cache = Promise.all(FONT_FILES.map(async ({ file }) => {
      const response = await fetch(asset(`/fonts/${file}`));
      if (!response.ok) throw new Error(file);
      return response.arrayBuffer();
    })).catch(() => { cache = null; return null; });
  }
  return cache;
}

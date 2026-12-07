/** Basis-Pfad der Seite (auf GitHub Pages "/<Repository-Name>", lokal leer). */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** Adresse des kleinen Hilfsdienstes für KI-Assistent und Erreichbarkeit (Cloudflare Worker). */
export const API_BASE = (process.env.NEXT_PUBLIC_API_BASE ?? "").replace(/\/+$/, "");

/** Pfad zu einer Datei aus /public – berücksichtigt den Basis-Pfad. */
export function asset(path: string) {
  return `${BASE_PATH}${path.startsWith("/") ? path : `/${path}`}`;
}

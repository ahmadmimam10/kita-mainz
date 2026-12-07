import { API_BASE } from "./paths";

export const apiConfigured = Boolean(API_BASE);

export type Place = { formatted: string; lat: number; lng: number };
export type TravelMode = "walk" | "transit";
export type Isoline = GeoJSON.FeatureCollection & { modeUsed: "walk" | "approximated_transit" };
export type Route = {
  distanceMeters: number;
  durationSeconds: number;
  geojson: GeoJSON.FeatureCollection;
  modeUsed: "walk" | "transit" | "approximated_transit";
};
export type ChatMessage = { role: "user" | "assistant"; content: string };
export type ServiceStatus = { assistant: boolean; geo: boolean };

export class ApiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  if (!API_BASE) throw new ApiError("Diese Funktion ist noch nicht eingerichtet.", "NOT_CONFIGURED");
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if ((error as Error)?.name === "AbortError") throw error;
    throw new ApiError("Der Dienst ist gerade nicht erreichbar. Bitte Internetverbindung prüfen und erneut versuchen.");
  }
  const payload = await response.json().catch(() => ({})) as T & { error?: string; code?: string };
  if (!response.ok) throw new ApiError(payload.error || "Die Anfrage ist fehlgeschlagen.", payload.code);
  return payload;
}

let statusPromise: Promise<ServiceStatus> | null = null;

/** Prüft einmal pro Seitenaufruf, welche Schlüssel im Hilfsdienst hinterlegt sind. */
export function serviceStatus(): Promise<ServiceStatus> {
  if (!API_BASE) return Promise.resolve({ assistant: false, geo: false });
  if (!statusPromise) {
    statusPromise = fetch(`${API_BASE}/health`)
      .then((response) => response.json() as Promise<ServiceStatus>)
      .then((status) => ({ assistant: Boolean(status.assistant), geo: Boolean(status.geo) }))
      .catch(() => { statusPromise = null; return { assistant: false, geo: false }; });
  }
  return statusPromise;
}

export const geo = {
  geocode: (text: string) => post<Place>("/geo", { op: "geocode", text }),
  reverse: (lat: number, lng: number) => post<Place>("/geo", { op: "reverse", lat, lng }),
  autocomplete: (text: string, signal?: AbortSignal) =>
    post<{ results: Place[] }>("/geo", { op: "autocomplete", text }, signal).then((payload) => payload.results),
  isoline: (point: { lat: number; lng: number }, minutes: number, mode: TravelMode) =>
    post<Isoline>("/geo", { op: "isoline", lat: point.lat, lng: point.lng, minutes, mode }),
  route: (from: { lat: number; lng: number }, to: { lat: number; lng: number }, mode: TravelMode) =>
    post<Route>("/geo", { op: "route", from, to, mode }),
};

export function askAssistant(messages: ChatMessage[], planningYear: number) {
  return post<{ answer: string; remaining?: number }>("/assistant", { messages, planningYear, website: "" });
}

/** Führt Aufgaben mit begrenzter Gleichzeitigkeit aus und meldet den Fortschritt. */
export async function mapLimited<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>,
  onProgress?: (done: number) => void,
) {
  const results = new Array<PromiseSettledResult<R>>(items.length);
  let cursor = 0;
  let done = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      try {
        results[index] = { status: "fulfilled", value: await mapper(items[index]) };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
      done += 1;
      onProgress?.(done);
    }
  }));
  return results;
}

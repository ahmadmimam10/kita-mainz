"use client";

import { useState } from "react";
import { asset } from "@/lib/paths";
import { Icon } from "./icons";

export type ExcelRow = Record<string, string | number | null | undefined>;

function safeName(value: string) {
  return value
    .toLocaleLowerCase("de")
    .replaceAll("ä", "ae").replaceAll("ö", "oe").replaceAll("ü", "ue").replaceAll("ß", "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function buildWorksheet(XLSX: typeof import("xlsx"), rows: ExcelRow[]) {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const headers = rows.length ? Object.keys(rows[0]) : [];
  worksheet["!cols"] = headers.map((header) => ({
    wch: Math.min(42, Math.max(header.length + 2, ...rows.map((row) => String(row[header] ?? "").length + 2))),
  }));
  if (worksheet["!ref"]) worksheet["!autofilter"] = { ref: worksheet["!ref"] };
  return worksheet;
}

export type ExcelSheet = { name: string; rows: ExcelRow[] };

export async function downloadWorkbook(fileName: string, sheets: ExcelSheet[]) {
  const XLSX = await import("xlsx");
  const workbook = XLSX.utils.book_new();
  for (const sheet of sheets) {
    XLSX.utils.book_append_sheet(workbook, buildWorksheet(XLSX, sheet.rows), sheet.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
  }
  XLSX.writeFile(workbook, `${safeName(fileName)}.xlsx`, { compression: true });
}

export function ExcelExportButton({
  fileName,
  rows,
  sheets,
  sheetName = "Daten",
  label = "Als Excel speichern",
  small = false,
}: {
  fileName: string;
  rows?: ExcelRow[];
  /** Mehrere Tabellenblätter; hat Vorrang vor `rows`. */
  sheets?: ExcelSheet[];
  sheetName?: string;
  label?: string;
  small?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const all = sheets ?? [{ name: sheetName, rows: rows ?? [] }];
  const empty = all.every((sheet) => sheet.rows.length === 0);

  async function download() {
    setBusy(true);
    setError("");
    try {
      await downloadWorkbook(fileName, all.filter((sheet) => sheet.rows.length > 0));
    } catch {
      setError("Die Excel-Datei konnte nicht erstellt werden.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="export-action">
      <button className={`btn${small ? " btn-small" : ""}${busy ? " btn-busy" : ""}`} disabled={empty || busy} onClick={() => void download()} type="button">
        <Icon name="sheet" />{label}
      </button>
      {error && <small role="alert">{error}</small>}
    </span>
  );
}

type WalkingItem = {
  facilityAddress: string;
  key: string;
  nearestPrimarySchool: string;
  schoolAddress: string;
  walkingDistanceMeters: number;
  walkingMinutes: number;
};

type ClusterItem = {
  address: string;
  institution: string;
  institutionType: "Kita" | "Grundschule" | "Weiterführende Schule" | "Hochschulstandort";
  nearestPrimarySchool: string;
  schoolAddress: string;
  walkingDistanceMeters: number;
  walkingMinutes: number;
  walkingSeconds: number;
};

/**
 * Export der Einrichtungsliste. Ergänzt je Kita die nächste Grundschule mit Fußweg
 * (vorberechnet, liegt als Datei bei) und ein zweites Blatt „Cluster“.
 */
export function FacilityExcelExportButton({
  fileName,
  rows,
  sheetName = "Einrichtungen",
  label = "Auswahl als Excel speichern",
}: {
  fileName: string;
  rows: ExcelRow[];
  sheetName?: string;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(asset("/data/schulwege.json"));
      if (!response.ok) throw new Error("Die Schulweg-Daten konnten nicht geladen werden.");
      const payload = await response.json() as { clusterItems: ClusterItem[]; items: WalkingItem[] };
      const byFacility = new Map(payload.items.map((item) => [item.key, item]));
      const byAddress = new Map(payload.items.map((item) => [item.facilityAddress, item]));
      const enriched = rows.map((row) => {
        const walking = byFacility.get(`${String(row.Stadtteil ?? "")}::${String(row.Einrichtung ?? "")}`)
          ?? byAddress.get(String(row.Adresse ?? ""));
        const { Einrichtung, Adresse, ...remaining } = row;
        return {
          Einrichtung,
          Adresse,
          "Nächste Grundschule": walking?.nearestPrimarySchool ?? "",
          "Adresse der Grundschule": walking?.schoolAddress ?? "",
          "Fußweg Schule → Kita (Minuten)": walking?.walkingMinutes ?? "",
          "Fußwegstrecke (Meter)": walking?.walkingDistanceMeters ?? "",
          ...remaining,
        };
      });
      const order: Record<ClusterItem["institutionType"], number> = {
        Grundschule: 0, Kita: 1, "Weiterführende Schule": 2, Hochschulstandort: 3,
      };
      const cluster = payload.clusterItems
        .slice()
        .sort((first, second) =>
          first.nearestPrimarySchool.localeCompare(second.nearestPrimarySchool, "de")
          || first.walkingSeconds - second.walkingSeconds
          || order[first.institutionType] - order[second.institutionType]
          || first.institution.localeCompare(second.institution, "de"))
        .map((item) => ({
          Einrichtung: item.institution,
          Adresse: item.address,
          "Nächste Grundschule": item.nearestPrimarySchool,
          "Adresse der Grundschule": item.schoolAddress,
          "Fußweg Grundschule → Einrichtung (Minuten)": item.walkingMinutes,
          Einrichtungsart: item.institutionType,
          "Fußwegstrecke (Meter)": item.walkingDistanceMeters,
        }));
      await downloadWorkbook(fileName, [{ name: sheetName, rows: enriched }, { name: "Cluster", rows: cluster }]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Die Excel-Datei konnte nicht erstellt werden.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="export-action">
      <button className={`btn${busy ? " btn-busy" : ""}`} disabled={!rows.length || busy} onClick={() => void download()} type="button">
        <Icon name="sheet" />{label}
      </button>
      {error && <small role="alert">{error}</small>}
    </span>
  );
}

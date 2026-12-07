"use client";

import type * as Leaflet from "leaflet";
import { useState } from "react";
import { loadDistrictBoundaries, loadSocialRoomBoundaries } from "@/lib/boundaries";
import { addressFor, dashboard, type Facility, type FacilityAddress } from "@/lib/data";
import { API_BASE } from "@/lib/paths";
import { CATCHMENT_WMS, catchmentFor, catchmentNames, escapeHtml, primarySchools } from "@/lib/schools";
import { SOCIAL_ROOMS, socialRoomForDistrict } from "@/lib/social-rooms";
import { Icon } from "../icons";
import "@/styles/map-export.css";

type Mapped = { address: FacilityAddress; facility: Facility };
type ExportKind = "social" | "district" | "catchment";
type Paper = "a3" | "a4";
type Group = {
  boundary?: GeoJSON.Feature | GeoJSON.FeatureCollection;
  facilities: Mapped[];
  school?: { lat: number; lng: number };
  title: string;
};

const exportLabels: Record<ExportKind, string> = {
  social: "Kitas nach Sozialräumen",
  district: "Kitas nach Stadtteilen",
  catchment: "Kitas nach Grundschulbezirken",
};
const exportHints: Record<ExportKind, string> = {
  social: `${SOCIAL_ROOMS.length + 1} Seiten`,
  district: `${dashboard.districts.length + 1} Seiten`,
  catchment: "eine Seite je Bezirk",
};

const paperLayouts: Record<Paper, { footerY: number; imageWidth: number; margin: number; imageY: number; pageWidth: number; titleSize: number }> = {
  a3: { footerY: 287, imageWidth: 380, margin: 20, imageY: 22.5, pageWidth: 420, titleSize: 17 },
  a4: { footerY: 200, imageWidth: 257, margin: 20, imageY: 22.5, pageWidth: 297, titleSize: 13.5 },
};

type Box = { bottom: number; left: number; right: number; top: number };

function overlap(first: Box, second: Box, padding = 3) {
  const width = Math.max(0, Math.min(first.right + padding, second.right) - Math.max(first.left - padding, second.left));
  const height = Math.max(0, Math.min(first.bottom + padding, second.bottom) - Math.max(first.top - padding, second.top));
  return width * height;
}

/** Setzt die Namensschilder so, dass sie weder einander noch die Punkte verdecken, und zieht Hinweislinien. */
function placeLabels(map: Leaflet.Map, layer: HTMLElement, facilities: Mapped[], markerRadius: number) {
  layer.replaceChildren();
  if (!facilities.length) return;
  const size = map.getSize();
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${size.x} ${size.y}`);
  layer.appendChild(svg);

  const entries = facilities.map(({ address, facility }, index) => {
    const point = map.latLngToContainerPoint([address.lat, address.lng]);
    const label = document.createElement("div");
    label.className = "pdfmap-label";
    const number = document.createElement("b");
    number.textContent = `${index + 1}`;
    const name = document.createElement("span");
    name.textContent = facility.name;
    label.append(number, name);
    layer.appendChild(label);
    const neighbours = facilities.filter(({ address: other }) =>
      point.distanceTo(map.latLngToContainerPoint([other.lat, other.lng])) < 75).length;
    return { height: label.offsetHeight, label, neighbours, point, width: label.offsetWidth };
  }).sort((first, second) => second.neighbours - first.neighbours);

  const markers = entries.map(({ point }) => ({
    bottom: point.y + markerRadius + 1, left: point.x - markerRadius - 1,
    right: point.x + markerRadius + 1, top: point.y - markerRadius - 1,
  }));
  const placed: Box[] = [];
  const angles = [0, Math.PI, -Math.PI / 2, Math.PI / 2, -Math.PI / 4, Math.PI / 4, -3 * Math.PI / 4, 3 * Math.PI / 4];

  for (const entry of entries) {
    let best: { box: Box; score: number } | null = null;
    search: for (const radius of [16, 28, 44, 62, 84, 110, 140, 174]) {
      for (const angle of angles) {
        const horizontal = Math.cos(angle);
        const vertical = Math.sin(angle);
        const left = entry.point.x + horizontal * radius - (horizontal < -0.25 ? entry.width : horizontal > 0.25 ? 0 : entry.width / 2);
        const top = entry.point.y + vertical * radius - (vertical < -0.25 ? entry.height : vertical > 0.25 ? 0 : entry.height / 2);
        const box = { bottom: top + entry.height, left, right: left + entry.width, top };
        const outside = Math.max(0, 5 - box.left) + Math.max(0, box.right - size.x + 5)
          + Math.max(0, 5 - box.top) + Math.max(0, box.bottom - size.y + 25);
        const score = outside * 10_000
          + placed.reduce((sum, other) => sum + overlap(box, other), 0) * 120
          + markers.reduce((sum, marker) => sum + overlap(box, marker, 1), 0) * 35
          + radius;
        if (!best || score < best.score) best = { box, score };
        if (score === radius) break search;
      }
    }
    if (!best) continue;
    entry.label.style.left = `${best.box.left}px`;
    entry.label.style.top = `${best.box.top}px`;
    entry.label.style.visibility = "visible";
    placed.push(best.box);

    const targetX = Math.max(best.box.left, Math.min(entry.point.x, best.box.right));
    const targetY = Math.max(best.box.top, Math.min(entry.point.y, best.box.bottom));
    const deltaX = targetX - entry.point.x;
    const deltaY = targetY - entry.point.y;
    const distance = Math.max(1, Math.hypot(deltaX, deltaY));
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", String(entry.point.x + (deltaX / distance) * markerRadius));
    line.setAttribute("y1", String(entry.point.y + (deltaY / distance) * markerRadius));
    line.setAttribute("x2", String(targetX));
    line.setAttribute("y2", String(targetY));
    svg.appendChild(line);
  }
}

async function tilesLoaded(tileLayer: Leaflet.TileLayer) {
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    tileLayer.once("load", finish);
    window.setTimeout(finish, 2800);
  });
  await new Promise((resolve) => window.setTimeout(resolve, 220));
}

/** Amtliche Bezirksgrenzen für den Druck – nur über den Hilfsdienst, weil der Browser fremde Bilder sonst nicht in ein PDF übernehmen darf. */
async function catchmentImageForPrint() {
  if (!API_BASE) return null;
  try {
    const response = await fetch(`${API_BASE}/map/schulbezirke`);
    if (!response.ok || !(response.headers.get("content-type") ?? "").startsWith("image/")) return null;
    return URL.createObjectURL(await response.blob());
  } catch {
    return null;
  }
}

/** Druckfertige Kartenmappen (PDF, Querformat): eine Übersichtsseite und je Gebiet eine Seite mit nummerierten Kitas. */
export function MapPdfExport() {
  const [activeKind, setActiveKind] = useState<ExportKind | null>(null);
  const [paper, setPaper] = useState<Paper>("a3");
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function exportPdf(kind: ExportKind) {
    setActiveKind(kind);
    setError("");
    setNotice("");
    setProgress("Kartendaten werden vorbereitet …");
    let stage: HTMLDivElement | null = null;
    let map: Leaflet.Map | null = null;
    let catchmentImage: string | null = null;
    try {
      const [L, html2canvasModule, jsPdfModule, districtCollection, socialCollection] = await Promise.all([
        import("leaflet"), import("html2canvas"), import("jspdf"), loadDistrictBoundaries(), loadSocialRoomBoundaries(),
      ]);
      const html2canvas = html2canvasModule.default;
      const layout = paperLayouts[paper];
      const markerSize = paper === "a4" ? 24 : 20;
      const markerRadius = markerSize / 2;
      const mapped = dashboard.facilities.flatMap((facility) => {
        const address = addressFor(facility);
        return address ? [{ facility, address }] : [];
      });

      const featureName = (feature: GeoJSON.Feature) => String(feature.properties?.name ?? "");
      let groups: Group[];
      if (kind === "social") {
        groups = SOCIAL_ROOMS.map((room) => ({
          boundary: socialCollection.features.find((feature) => featureName(feature) === room.name),
          facilities: mapped.filter(({ facility }) => socialRoomForDistrict(facility.district)?.id === room.id),
          title: room.name,
        }));
      } else if (kind === "district") {
        groups = districtCollection.features.map((feature) => ({
          boundary: feature,
          facilities: mapped.filter(({ facility }) => facility.district === featureName(feature)),
          title: featureName(feature),
        })).sort((first, second) => first.title.localeCompare(second.title, "de"));
      } else {
        catchmentImage = await catchmentImageForPrint();
        if (!catchmentImage) {
          setNotice("Die amtlichen Bezirksgrenzen sind zurzeit nicht abrufbar. Die Mappe zeigt je Bezirk die zugeordneten Kitas und die Grundschule, aber keine Grenzlinien.");
        }
        groups = catchmentNames.filter((name) => name !== "Außerhalb Mainzer Grundschulbezirke").map((name) => {
          const matches = mapped.filter(({ facility }) => catchmentFor(facility)?.schoolCatchment === name);
          const schoolId = matches.length ? catchmentFor(matches[0].facility)?.schoolId : null;
          const school = primarySchools.find((item) => item.id === schoolId);
          return { facilities: matches, school: school ? { lat: school.lat, lng: school.lng } : undefined, title: name };
        });
      }
      const pages: Group[] = [{
        boundary: kind === "social" ? socialCollection : kind === "district" ? districtCollection : undefined,
        facilities: mapped,
        title: `Gesamtstadt Mainz · ${exportLabels[kind]}`,
      }, ...groups];

      stage = document.createElement("div");
      stage.className = `pdfmap-stage pdfmap-${paper}`;
      stage.innerHTML = `
        <div class="pdfmap-content">
          <div class="pdfmap-map"><div class="pdfmap-labels"></div></div>
          <aside class="pdfmap-list"></aside>
        </div>
        <div class="pdfmap-footer"><span><i></i>Kita</span>${kind === "catchment" ? '<span><i class="school"></i>Grundschule</span>' : ""}<b></b></div>`;
      document.body.appendChild(stage);
      const mapElement = stage.querySelector<HTMLDivElement>(".pdfmap-map")!;
      const listElement = stage.querySelector<HTMLElement>(".pdfmap-list")!;
      const footerText = stage.querySelector<HTMLElement>(".pdfmap-footer b")!;
      const labelLayer = stage.querySelector<HTMLElement>(".pdfmap-labels")!;

      map = L.map(mapElement, {
        attributionControl: true, fadeAnimation: false, markerZoomAnimation: false,
        scrollWheelZoom: false, zoomAnimation: false, zoomControl: false,
      }).setView([49.9929, 8.2473], 12);
      map.attributionControl.setPrefix(false);
      const tileLayer = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "© OpenStreetMap", crossOrigin: true, detectRetina: true, maxZoom: 19,
      }).addTo(map);
      const pdf = new jsPdfModule.jsPDF({ compress: true, format: paper, orientation: "landscape", unit: "mm" });

      for (let index = 0; index < pages.length; index += 1) {
        const page = pages[index];
        setProgress(`Seite ${index + 1} von ${pages.length}: ${page.title}`);
        const current = map;
        current.eachLayer((layer) => { if (layer !== tileLayer) layer.remove(); });
        labelLayer.replaceChildren();

        const focus = L.latLngBounds([]);
        if (page.boundary) {
          const renderer = L.canvas({ padding: 0.35 });
          const colour = kind === "social" ? "#5b4a9c" : "#15181b";
          const casing = L.geoJSON(page.boundary, { style: { color: "#ffffff", fillOpacity: 0, opacity: 0.96, renderer, weight: 8 } }).addTo(current);
          L.geoJSON(page.boundary, { style: { color: colour, fillColor: colour, fillOpacity: 0.07, opacity: 1, renderer, weight: 3.5 } }).addTo(current);
          focus.extend(casing.getBounds());
        }
        if (kind === "catchment" && catchmentImage) {
          L.imageOverlay(catchmentImage, CATCHMENT_WMS.bounds, { interactive: false, opacity: 0.85 }).addTo(current);
        }

        const sorted = page.facilities.slice().sort((first, second) => first.facility.name.localeCompare(second.facility.name, "de"));
        sorted.forEach(({ address }, position) => {
          L.marker([address.lat, address.lng], {
            icon: L.divIcon({
              className: "pdfmap-marker",
              html: `<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="9"></circle><text dominant-baseline="central" text-anchor="middle" x="10" y="10">${position + 1}</text></svg>`,
              iconAnchor: [markerRadius, markerRadius],
              iconSize: [markerSize, markerSize],
            }),
          }).addTo(current);
          focus.extend([address.lat, address.lng]);
        });
        if (page.school) {
          L.marker([page.school.lat, page.school.lng], {
            icon: L.divIcon({ className: "pdfmap-school", html: "<span></span>", iconAnchor: [9, 9], iconSize: [18, 18] }),
          }).addTo(current);
          focus.extend([page.school.lat, page.school.lng]);
        }

        listElement.innerHTML = index === 0
          ? `<h3>Gesamtübersicht</h3><p>${page.facilities.length} Kitas. Die vollständigen Namen stehen auf den folgenden Gebietsseiten.</p>`
          : `<h3>${escapeHtml(page.title)}</h3><ol>${sorted.map(({ facility }) => `<li>${escapeHtml(facility.name)}</li>`).join("")}</ol>`;
        footerText.textContent = `${page.facilities.length} Kitas · Kapazitätsstand ${dashboard.meta.capacityDate}`;
        if (focus.isValid()) current.fitBounds(focus.pad(index === 0 ? 0.03 : 0.11), { animate: false, maxZoom: 16 });
        current.invalidateSize(false);
        await tilesLoaded(tileLayer);
        if (index > 0) placeLabels(current, labelLayer, sorted, markerRadius);

        const canvas = await html2canvas(stage, { allowTaint: false, backgroundColor: "#ffffff", imageTimeout: 10_000, logging: false, scale: 2, useCORS: true });
        if (index > 0) pdf.addPage(paper, "landscape");
        pdf.setFillColor(179, 18, 28);
        pdf.rect(layout.margin, 8.5, 1.6, 8, "F");
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(layout.titleSize);
        pdf.setTextColor(21, 24, 27);
        pdf.text(page.title, layout.margin + 5, 15, { maxWidth: layout.pageWidth - layout.margin * 2 - 5 });
        pdf.setDrawColor(21, 24, 27);
        pdf.setLineWidth(0.3);
        pdf.line(layout.margin, 19, layout.pageWidth - layout.margin, 19);
        pdf.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", layout.margin, layout.imageY, layout.imageWidth, (canvas.height / canvas.width) * layout.imageWidth, undefined, "MEDIUM");
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(8);
        pdf.setTextColor(106, 111, 118);
        pdf.text(`Kita-Bedarfsplan Mainz ${dashboard.meta.title.match(/\d{4}/)?.[0] ?? ""} · Kartenbasis © OpenStreetMap-Mitwirkende`, layout.margin, layout.footerY);
        pdf.text(`Seite ${index + 1} von ${pages.length}`, layout.pageWidth - layout.margin, layout.footerY, { align: "right" });
      }

      setProgress("PDF wird gespeichert …");
      pdf.save(`${exportLabels[kind].replaceAll(" ", "-")}-Mainz-${paper.toUpperCase()}.pdf`);
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? `Die Kartenmappe konnte nicht erstellt werden: ${caught.message}` : "Die Kartenmappe konnte nicht erstellt werden.");
    } finally {
      map?.remove();
      stage?.remove();
      if (catchmentImage) URL.revokeObjectURL(catchmentImage);
      setActiveKind(null);
      setProgress("");
    }
  }

  return (
    <section aria-labelledby="pdf-titel" className="panel pdfexport">
      <div className="pdfexport-intro">
        <h2 id="pdf-titel">Kartenmappen zum Drucken</h2>
        <p>
          PDF im Querformat: eine Übersichtsseite für ganz Mainz und je Gebiet eine Seite mit nummerierten Standorten und
          Namensliste. Enthält immer alle {dashboard.facilities.length} Einrichtungen, unabhängig vom Filter.
        </p>
      </div>
      <div className="pdfexport-controls">
        <div className="field">
          <span>Papierformat</span>
          <div aria-label="Papierformat" className="seg" role="group">
            <button aria-pressed={paper === "a3"} disabled={activeKind !== null} onClick={() => setPaper("a3")} type="button">A3 quer</button>
            <button aria-pressed={paper === "a4"} disabled={activeKind !== null} onClick={() => setPaper("a4")} type="button">A4 quer</button>
          </div>
        </div>
        <div className="pdfexport-buttons">
          {(Object.keys(exportLabels) as ExportKind[]).map((kind) => (
            <button className={`btn${activeKind === kind ? " btn-busy" : ""}`} disabled={activeKind !== null} key={kind} onClick={() => void exportPdf(kind)} type="button">
              <Icon name="pdf" />
              <span>{exportLabels[kind]}<small>{exportHints[kind]}</small></span>
            </button>
          ))}
        </div>
      </div>
      {progress && <p aria-live="polite" className="pdfexport-status">{progress}</p>}
      {notice && <p className="note warn" role="status"><span>{notice}</span></p>}
      {error && <p className="note error" role="alert"><span>{error}</span></p>}
    </section>
  );
}

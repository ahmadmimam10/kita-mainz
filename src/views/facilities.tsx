"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { FacilityExcelExportButton } from "@/components/excel-export";
import { ReportBuilder } from "@/components/export/report-builder";
import { Icon } from "@/components/icons";
import { FacilityMap, formatHours, type MappedFacility } from "@/components/maps/facility-map";
import { PageHead } from "@/components/page-head";
import { compareValues, SortHeader, useSort } from "@/components/sort";
import { addressFor, dashboard, districtPath, type Facility, facilityKey, googleMapsUrl, operatorLabel } from "@/lib/data";
import { num } from "@/lib/format";
import { catchmentFor, catchmentNames, shortSchoolName } from "@/lib/schools";
import { SOCIAL_ROOMS, socialRoomForDistrict } from "@/lib/social-rooms";
import "@/styles/pages.css";
import "@/styles/facilities.css";

type ViewMode = "liste" | "karte";

const OPERATOR_FILTERS = [
  { value: "", label: "Alle Träger" },
  { value: "Städtisch", label: "Städtisch" },
  { value: "frei", label: "Alle freien Träger" },
  { value: "Katholisch", label: "Katholisch" },
  { value: "Evangelisch", label: "Evangelisch" },
  { value: "Freier/sonstiger Träger", label: "Sonstige freie Träger" },
];

const normalize = (value: string) => value.toLocaleLowerCase("de").normalize("NFD").replace(/[̀-ͯ]/g, "");

export function FacilitiesView() {
  const params = useSearchParams();
  const [query, setQuery] = useState(() => params.get("suche") ?? "");
  const [district, setDistrict] = useState(() => {
    const requested = params.get("stadtteil") ?? "";
    return dashboard.districts.some((item) => item.name === requested) ? requested : "";
  });
  const [room, setRoom] = useState("");
  const [operator, setOperator] = useState("");
  const [catchment, setCatchment] = useState("");
  const [mode, setMode] = useState<ViewMode>(() => (params.get("ansicht") === "karte" || params.get("stadtteil") ? "karte" : "liste"));
  const [sort, toggleSort] = useSort({ field: "name", direction: "asc" });
  const [focus, setFocus] = useState<{ key: string; tick: number } | null>(null);
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);

  // Suchbegriff aus der Kopfzeile (…/einrichtungen/?suche=…) auch bei bereits geöffneter Seite übernehmen
  const searchParam = params.get("suche");
  useEffect(() => { if (searchParam !== null) setQuery(searchParam); }, [searchParam]);

  const filtered = useMemo(() => {
    const value = normalize(query.trim());
    return dashboard.facilities.filter((facility) => {
      if (value && !normalize(`${facility.name} ${addressFor(facility)?.address ?? ""}`).includes(value)) return false;
      if (district && facility.district !== district) return false;
      if (room && socialRoomForDistrict(facility.district)?.id !== room) return false;
      if (catchment && catchmentFor(facility)?.schoolCatchment !== catchment) return false;
      if (operator === "frei") return facility.operator !== "Städtisch";
      return !operator || facility.operator === operator;
    });
  }, [catchment, district, operator, query, room]);

  const sorted = useMemo(() => {
    const direction = sort.direction === "asc" ? 1 : -1;
    const pick = (facility: Facility): string | number => ({
      name: facility.name,
      address: addressFor(facility)?.address ?? "",
      district: `${facility.district} ${facility.operator}`,
      catchment: catchmentFor(facility)?.schoolCatchment ?? "",
      u2_7h: facility.u2_7h, u2_9h: facility.u2_9h, ue2_7h: facility.ue2_7h, ue2_9h: facility.ue2_9h,
      ue6: facility.ue6, total: facility.total, hours: facility.hours,
    })[sort.field] ?? facility.name;
    return filtered.slice().sort((first, second) => compareValues(pick(first), pick(second)) * direction);
  }, [filtered, sort]);

  const mapped = useMemo<MappedFacility[]>(() => filtered
    .flatMap((facility) => {
      const address = addressFor(facility);
      return address ? [{ facility, address }] : [];
    })
    .sort((first, second) => first.facility.name.localeCompare(second.facility.name, "de")), [filtered]);

  const totals = useMemo(() => filtered.reduce((sum, facility) => ({
    u2: sum.u2 + facility.u2_7h + facility.u2_9h,
    ue2: sum.ue2 + facility.ue2_7h + facility.ue2_9h,
    u2_7h: sum.u2_7h + facility.u2_7h,
    u2_9h: sum.u2_9h + facility.u2_9h,
    ue2_7h: sum.ue2_7h + facility.ue2_7h,
    ue2_9h: sum.ue2_9h + facility.ue2_9h,
    ue6: sum.ue6 + facility.ue6,
    total: sum.total + facility.total,
  }), { u2: 0, ue2: 0, u2_7h: 0, u2_9h: 0, ue2_7h: 0, ue2_9h: 0, ue6: 0, total: 0 }), [filtered]);

  const filtersActive = Boolean(query.trim() || district || room || operator || catchment);

  function reset() {
    setQuery(""); setDistrict(""); setRoom(""); setOperator(""); setCatchment("");
  }

  function showOnMap(facility: Facility) {
    const key = facilityKey(facility);
    setMode("karte");
    setSelectedKey(key);
    setFocus((current) => ({ key, tick: (current?.tick ?? 0) + 1 }));
    window.requestAnimationFrame(() => viewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  function selectFromMap(key: string) {
    setSelectedKey(key);
    const row = listRef.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
    row?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  const exportRows = sorted.map((facility) => ({
    Einrichtung: facility.name,
    Adresse: addressFor(facility)?.address ?? "",
    Stadtteil: facility.district,
    Sozialraum: socialRoomForDistrict(facility.district)?.short ?? "",
    Träger: operatorLabel(facility.operator),
    Grundschulbezirk: catchmentFor(facility)?.schoolCatchment ?? "Nicht zugeordnet",
    "U2 · 7h": facility.u2_7h,
    "U2 · 9h": facility.u2_9h,
    "Ü2 · 7h": facility.ue2_7h,
    "Ü2 · 9h": facility.ue2_9h,
    "Ü6": facility.ue6,
    Gesamt: facility.total,
    Öffnungszeit: facility.hours,
  }));

  return (
    <div className="shell page">
      <PageHead
        art="einrichtungen"
        aside={<FacilityExcelExportButton fileName={filtersActive ? "Einrichtungen-Auswahl" : "Einrichtungen"} label={filtersActive ? "Auswahl als Excel speichern" : "Als Excel speichern"} rows={exportRows} />}
        facts={[{ label: "Kapazitätsstand", value: dashboard.meta.capacityDate }]}
        lead={(
          <>
            Alle Kindertagesstätten in Mainz mit genehmigten Plätzen nach Altersgruppe und Betreuungsumfang, Träger,
            Öffnungszeit und Grundschulbezirk – als Liste und auf der Karte.
          </>
        )}
        title={`${dashboard.facilities.length} Einrichtungen`}
      />

      <div className="toolbar facility-filters reveal" style={{ "--i": 1 } as React.CSSProperties}>
        <label className="field grow">
          <span>Suche</span>
          <div className="input-group">
            <Icon name="search" />
            <input onChange={(event) => setQuery(event.target.value)} placeholder="Name oder Straße" type="search" value={query} />
          </div>
        </label>
        <label className="field">
          <span>Stadtteil</span>
          <select className="select" onChange={(event) => setDistrict(event.target.value)} value={district}>
            <option value="">Alle Stadtteile</option>
            {dashboard.districts.map((item) => <option key={item.name}>{item.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Sozialraum</span>
          <select className="select" onChange={(event) => setRoom(event.target.value)} value={room}>
            <option value="">Alle Sozialräume</option>
            {SOCIAL_ROOMS.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Träger</span>
          <select className="select" onChange={(event) => setOperator(event.target.value)} value={operator}>
            {OPERATOR_FILTERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Grundschulbezirk</span>
          <select className="select" onChange={(event) => setCatchment(event.target.value)} value={catchment}>
            <option value="">Alle Grundschulbezirke</option>
            {catchmentNames.map((name) => <option key={name} value={name}>{shortSchoolName(name)}</option>)}
          </select>
        </label>
        <button className="btn btn-quiet" disabled={!filtersActive} onClick={reset} type="button"><Icon name="reset" />Zurücksetzen</button>
      </div>

      <div className="figure-strip reveal" style={{ "--i": 2 } as React.CSSProperties}>
        <div><span>Einrichtungen</span><strong>{num(filtered.length)}</strong><small>{filtersActive ? `von ${dashboard.facilities.length} in der Auswahl` : "in ganz Mainz"}</small></div>
        <div><span>U2-Plätze</span><strong>{num(totals.u2)}</strong><small>ab 7 und ab 9 Stunden</small></div>
        <div><span>Ü2-Plätze</span><strong>{num(totals.ue2)}</strong><small>ab 7 und ab 9 Stunden</small></div>
        <div><span>Ü6-Plätze</span><strong>{num(totals.ue6)}</strong><small>Hort</small></div>
        <div><span>Plätze insgesamt</span><strong>{num(totals.total)}</strong><small>alle Altersgruppen</small></div>
      </div>

      <div className="facility-view" ref={viewRef}>
        <div className="facility-view-head">
          <div aria-label="Darstellung" className="seg" role="tablist">
            <button aria-selected={mode === "liste"} onClick={() => setMode("liste")} role="tab" type="button">Liste</button>
            <button aria-selected={mode === "karte"} onClick={() => setMode("karte")} role="tab" type="button"><Icon name="pin" />Karte</button>
          </div>
          <p className="section-note">
            {mode === "liste"
              ? "Spaltenüberschrift anklicken zum Sortieren. Das Kartensymbol zeigt die Kita auf der Karte."
              : "Punkt oder Listeneintrag anklicken für Einzelheiten. Über das Ebenen-Symbol rechts lassen sich Grenzen und Schulen einblenden."}
          </p>
        </div>

        {mode === "liste" && (
          <div className="table-wrap">
            <table className="data facility-table">
              <caption className="sr-only">Einrichtungen und genehmigte Plätze</caption>
              <thead>
                <tr>
                  <SortHeader field="name" label="Einrichtung" onSort={toggleSort} sort={sort} />
                  <SortHeader className="left" field="address" label="Adresse" onSort={toggleSort} sort={sort} />
                  <SortHeader className="left" field="district" label="Stadtteil · Träger" onSort={toggleSort} sort={sort} />
                  <SortHeader className="left" field="catchment" label="Grundschulbezirk" onSort={toggleSort} sort={sort} />
                  <SortHeader field="u2_7h" label="U2 · 7 h" onSort={toggleSort} sort={sort} />
                  <SortHeader field="u2_9h" label="U2 · 9 h" onSort={toggleSort} sort={sort} />
                  <SortHeader field="ue2_7h" label="Ü2 · 7 h" onSort={toggleSort} sort={sort} />
                  <SortHeader field="ue2_9h" label="Ü2 · 9 h" onSort={toggleSort} sort={sort} />
                  <SortHeader field="ue6" label="Ü6" onSort={toggleSort} sort={sort} />
                  <SortHeader field="total" label="Gesamt" onSort={toggleSort} sort={sort} />
                  <SortHeader field="hours" label="Öffnungszeit" onSort={toggleSort} sort={sort} />
                  <th scope="col"><span className="sr-only">Karte</span></th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((facility) => {
                  const address = addressFor(facility);
                  const facilityCatchment = catchmentFor(facility);
                  return (
                    <tr key={facilityKey(facility)}>
                      <th scope="row">{facility.name}</th>
                      <td className="left">
                        {address
                          ? <a className="linkish" href={googleMapsUrl(address.address)} rel="noreferrer" target="_blank" title="In Google Maps öffnen">{address.street}</a>
                          : "–"}
                        {address && <small>{address.postcode} {address.city}</small>}
                      </td>
                      <td className="left"><Link className="linkish" href={districtPath(facility.district)}>{facility.district}</Link><small>{operatorLabel(facility.operator)}</small></td>
                      <td className="left muted">{facilityCatchment ? shortSchoolName(facilityCatchment.schoolCatchment) : "–"}</td>
                      <td>{facility.u2_7h || "–"}</td>
                      <td>{facility.u2_9h || "–"}</td>
                      <td>{facility.ue2_7h || "–"}</td>
                      <td>{facility.ue2_9h || "–"}</td>
                      <td>{facility.ue6 || "–"}</td>
                      <td><b>{num(facility.total)}</b></td>
                      <td>{formatHours(facility.hours)}</td>
                      <td>
                        {address && (
                          <button aria-label={`${facility.name} auf der Karte zeigen`} className="row-action" onClick={() => showOnMap(facility)} title="Auf der Karte zeigen" type="button">
                            <Icon name="pin" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {sorted.length > 0 && (
                <tfoot>
                  <tr>
                    <th scope="row">Summe</th>
                    <td className="left" colSpan={3}>
                      {num(sorted.length)} {sorted.length === 1 ? "Einrichtung" : "Einrichtungen"}
                      {filtersActive ? ` in der Auswahl (von ${dashboard.facilities.length})` : " in ganz Mainz"}
                    </td>
                    <td>{num(totals.u2_7h)}</td>
                    <td>{num(totals.u2_9h)}</td>
                    <td>{num(totals.ue2_7h)}</td>
                    <td>{num(totals.ue2_9h)}</td>
                    <td>{num(totals.ue6)}</td>
                    <td><b>{num(totals.total)}</b></td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
            {!sorted.length && <p className="empty">Keine Einrichtung passt zu dieser Auswahl. <button className="linkish" onClick={reset} type="button">Filter zurücksetzen</button></p>}
          </div>
        )}

        {mode === "karte" && (
          <div className="facility-mapview">
            <FacilityMap focus={focus} hoverKey={hoverKey} items={mapped} onHover={setHoverKey} onSelect={selectFromMap} />
            <aside aria-label="Einrichtungen der Auswahl" className="facility-side">
              <header><strong>{mapped.length} {mapped.length === 1 ? "Einrichtung" : "Einrichtungen"}</strong><span>Plätze</span></header>
              <ol ref={listRef}>
                {mapped.map(({ facility }) => {
                  const key = facilityKey(facility);
                  return (
                    <li data-key={key} key={key}>
                      <button
                        aria-current={selectedKey === key}
                        data-hover={hoverKey === key}
                        onBlur={() => setHoverKey(null)}
                        onClick={() => { setSelectedKey(key); setFocus((current) => ({ key, tick: (current?.tick ?? 0) + 1 })); }}
                        onFocus={() => setHoverKey(key)}
                        onMouseEnter={() => setHoverKey(key)}
                        onMouseLeave={() => setHoverKey(null)}
                        type="button"
                      >
                        <span><strong>{facility.name}</strong><small>{facility.district} · {operatorLabel(facility.operator)}</small></span>
                        <b>{num(facility.total)}</b>
                      </button>
                    </li>
                  );
                })}
              </ol>
              {!mapped.length && <p className="empty">Keine Einrichtung in dieser Auswahl.</p>}
              {mapped.length > 0 && (
                <footer>
                  <span>Summe · U2 {num(totals.u2)} · Ü2 {num(totals.ue2)} · Ü6 {num(totals.ue6)}</span>
                  <b>{num(totals.total)}</b>
                </footer>
              )}
            </aside>
          </div>
        )}
      </div>

      <ReportBuilder facilities={filtered} filters={{ query, district, room, operator, catchment }} />

      <p className="section-note">
        Adressen und Koordinaten: geprüfter Stand der Einrichtungsliste. Schulstandorte: Schuladressen der Stadt Mainz und
        Geoportal Rheinland-Pfalz. Grundschulbezirke: Zuordnung der Kitas nach den Schulbezirken der Stadt Mainz; Grenzen auf der Karte nachgezeichnet nach der Bekanntmachung im Amtsblatt Nr. 01/2026, maßgeblich im Einzelfall ist die Auskunft des Schulamts. Sozialräume: Zusammenfassung
        der 15 Stadtteile. Kartengrundlagen je nach gewählter Optik: © OpenStreetMap-Mitwirkende, GeoBasis-DE / BKG, GeoBasis-DE / LVermGeoRP.
      </p>
    </div>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { dashboard, districtPath, operatorLabel } from "@/lib/data";
import { num } from "@/lib/format";
import { Icon } from "./icons";
import { useApp } from "./providers";

type Result = { href: string; kind: "Seite" | "Stadtteil" | "Kita"; title: string; subtitle: string };

const pages: Result[] = [
  { href: "/", kind: "Seite", title: "Übersicht", subtitle: "Kennzahlen und Versorgungskarte" },
  { href: "/mainz/", kind: "Seite", title: "Mainz gesamt", subtitle: "Entwicklung der Gesamtstadt bis 2030" },
  { href: "/stadtteile/", kind: "Seite", title: "Stadtteile", subtitle: "Alle 15 Stadtteile im Vergleich" },
  { href: "/einrichtungen/", kind: "Seite", title: "Einrichtungen", subtitle: "Kitas, Plätze und Karte" },
  { href: "/massnahmen/", kind: "Seite", title: "Maßnahmen", subtitle: "Geplante Veränderungen 2026 bis 2030" },
  { href: "/erreichbarkeit/", kind: "Seite", title: "Erreichbarkeit", subtitle: "Wege zu Kitas zu Fuß und mit Bus und Bahn" },
  { href: "/simulator/", kind: "Seite", title: "Simulator", subtitle: "Eigene Szenarien durchrechnen" },
];

const normalize = (value: string) => value.toLocaleLowerCase("de").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function SiteSearch() {
  const router = useRouter();
  const { openAssistant } = useApp();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const value = normalize(query.trim());
    if (value.length < 2) return [] as Result[];
    const matches = (text: string) => normalize(text).includes(value);
    const starts = (text: string) => normalize(text).startsWith(value);
    const rank = (first: Result, second: Result) => Number(starts(second.title)) - Number(starts(first.title));
    const districts = dashboard.districts
      .filter((district) => matches(district.name))
      .map((district): Result => ({
        href: districtPath(district.name), kind: "Stadtteil", title: district.name,
        subtitle: `${district.facilityCount} Einrichtungen`,
      }));
    const facilities = dashboard.facilities
      .filter((facility) => matches(`${facility.name} ${facility.district} ${facility.operator}`))
      .map((facility): Result => ({
        href: `/einrichtungen/?suche=${encodeURIComponent(facility.name)}`, kind: "Kita", title: facility.name,
        subtitle: `${facility.district} · ${operatorLabel(facility.operator)} · ${num(facility.total)} Plätze`,
      }))
      .sort(rank);
    return [...pages.filter((page) => matches(`${page.title} ${page.subtitle}`)), ...districts.sort(rank), ...facilities].slice(0, 9);
  }, [query]);

  useEffect(() => { setActive(0); }, [query]);

  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if (event.key === "/" && !typing && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const trimmed = query.trim();
  const showPanel = open && trimmed.length >= 2;
  // Der letzte Eintrag ist immer „Assistent fragen“.
  const lastIndex = results.length;

  function go(result: Result) {
    setOpen(false);
    setQuery("");
    inputRef.current?.blur();
    router.push(result.href);
  }

  function ask() {
    openAssistant(trimmed);
    setOpen(false);
    setQuery("");
    inputRef.current?.blur();
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") { setOpen(false); inputRef.current?.blur(); return; }
    if (!showPanel) return;
    if (event.key === "ArrowDown") { event.preventDefault(); setActive((index) => (index >= lastIndex ? 0 : index + 1)); }
    if (event.key === "ArrowUp") { event.preventDefault(); setActive((index) => (index <= 0 ? lastIndex : index - 1)); }
    if (event.key === "Enter") {
      event.preventDefault();
      if (active < results.length) go(results[active]);
      else ask();
    }
  }

  return (
    <div className="search" ref={rootRef} role="search">
      <div className="search-field">
        <Icon name="search" size={17} />
        <input
          aria-autocomplete="list"
          aria-controls="suchergebnisse"
          aria-expanded={showPanel}
          aria-label="Kita, Stadtteil oder Seite suchen"
          autoComplete="off"
          onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="Kita, Stadtteil oder Frage …"
          ref={inputRef}
          role="combobox"
          spellCheck={false}
          value={query}
        />
        {query
          ? <button aria-label="Suche leeren" className="search-clear" onClick={() => { setQuery(""); inputRef.current?.focus(); }} type="button">×</button>
          : <kbd aria-hidden="true">/</kbd>}
      </div>
      {showPanel && (
        <div className="search-results" id="suchergebnisse" role="listbox">
          {results.length === 0 && <p className="search-empty">Kein direkter Treffer für „{trimmed}“.</p>}
          {results.map((result, index) => (
            <button
              aria-selected={index === active}
              className="search-item"
              data-active={index === active}
              key={`${result.kind}-${result.href}`}
              onClick={() => go(result)}
              onMouseEnter={() => setActive(index)}
              role="option"
              type="button"
            >
              <span className="search-item-kind">{result.kind}</span>
              <span className="search-item-text"><strong>{result.title}</strong><small>{result.subtitle}</small></span>
              <span aria-hidden="true" className="search-item-arrow">→</span>
            </button>
          ))}
          <div className="search-ask">
            <button
              aria-selected={active === lastIndex}
              className="search-item"
              data-active={active === lastIndex}
              onClick={ask}
              onMouseEnter={() => setActive(lastIndex)}
              role="option"
              type="button"
            >
              <span className="search-item-kind">Assistent</span>
              <span className="search-item-text"><strong>„{trimmed}“ als Frage stellen</strong><small>Der KI-Assistent antwortet aus den Daten des Bedarfsplans</small></span>
              <span aria-hidden="true" className="search-item-arrow">→</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

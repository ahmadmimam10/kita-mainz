"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ApiError, type Place } from "@/lib/api";
import { primarySchools, type School } from "@/lib/schools";
import { Icon } from "../icons";
import { kitas, routing, type Kita } from "./shared";

export type Suggestion<T> = { id: string; kind?: string; title: string; subtitle?: string; value: T };

/**
 * Eingabefeld mit Vorschlagsliste. `local` liefert Treffer sofort, `remote` (optional) nach kurzer Tipp-Pause.
 * Bedienung: Pfeiltasten wählen, Enter übernimmt, Esc schließt. Ohne markierten Vorschlag sendet Enter das Formular ab.
 */
export function SuggestField<T>({
  label,
  value,
  onChange,
  onPick,
  local,
  remote,
  placeholder,
  hint,
  busy = false,
  icon = "search",
  openOnFocus = false,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  onPick: (suggestion: Suggestion<T>) => void;
  local: (query: string) => Suggestion<T>[];
  remote?: (query: string, signal: AbortSignal) => Promise<Suggestion<T>[]>;
  placeholder?: string;
  hint?: React.ReactNode;
  busy?: boolean;
  icon?: "search" | "pin";
  /** Liste schon beim Hineinklicken zeigen (für Auswahlfelder mit fester Liste) */
  openOnFocus?: boolean;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const remoteOff = useRef(false);
  const [typed, setTyped] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [remoteItems, setRemoteItems] = useState<Suggestion<T>[]>([]);
  const [searching, setSearching] = useState(false);

  // Nur selbst getippter Text filtert; ein übernommener Wert zeigt beim erneuten Öffnen wieder die ganze Liste.
  const query = typed === value ? value.trim() : "";
  const localItems = open && (query.length > 0 || openOnFocus) ? local(query) : [];
  const items = [...localItems, ...(query.length >= 3 ? remoteItems : [])];
  const visible = open && (items.length > 0 || searching);

  useEffect(() => {
    if (!remote || remoteOff.current || !open || query.length < 3) {
      setRemoteItems([]);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(() => {
      remote(query, controller.signal)
        .then((found) => { setRemoteItems(found); setSearching(false); })
        .catch((error: unknown) => {
          if ((error as Error)?.name === "AbortError") return;
          // Fehlt der Dienst, bleiben die sofortigen Vorschläge; weitere Versuche wären zwecklos.
          if (error instanceof ApiError && error.code === "NOT_CONFIGURED") remoteOff.current = true;
          setRemoteItems([]);
          setSearching(false);
        });
    }, 260);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [open, query, remote]);

  useEffect(() => { setActive(-1); }, [query, remoteItems]);

  useEffect(() => {
    if (active < 0) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function pick(item: Suggestion<T>) {
    setTyped(null);
    setOpen(false);
    setRemoteItems([]);
    onPick(item);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) { setOpen(true); return; }
      if (!items.length) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => (current + step + items.length + (current < 0 && step < 0 ? 1 : 0)) % items.length);
    } else if (event.key === "Enter") {
      if (visible && active >= 0 && items[active]) {
        event.preventDefault();
        pick(items[active]);
      } else {
        setOpen(false);
      }
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
    }
  }

  return (
    <div className="field reach-suggest">
      <label htmlFor={id}>{label}</label>
      <div className="input-group">
        <Icon name={icon} />
        <input
          aria-activedescendant={visible && active >= 0 ? `${id}-option-${active}` : undefined}
          aria-autocomplete="list"
          aria-controls={`${id}-list`}
          aria-expanded={visible}
          autoComplete="off"
          id={id}
          onBlur={() => setOpen(false)}
          onChange={(event) => { setTyped(event.target.value); onChange(event.target.value); setOpen(true); }}
          onClick={() => setOpen(true)}
          onFocus={(event) => { if (openOnFocus) { setOpen(true); event.target.select(); } }}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          ref={inputRef}
          role="combobox"
          spellCheck={false}
          type="text"
          value={value}
        />
        {busy && <i aria-hidden="true" className="reach-spinner" />}
        {value && !busy && (
          <button
            aria-label="Eingabe löschen"
            className="reach-clear"
            onClick={() => { setTyped(""); onChange(""); inputRef.current?.focus(); }}
            type="button"
          >
            <Icon name="close" size={14} />
          </button>
        )}
      </div>
      {visible && (
        <ul className="search-results reach-suggest-list" id={`${id}-list`} ref={listRef} role="listbox">
          {items.map((item, index) => (
            <li aria-selected={index === active} id={`${id}-option-${index}`} key={item.id} role="option">
              <button
                className="search-item"
                data-active={index === active}
                data-index={index}
                onClick={() => pick(item)}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                tabIndex={-1}
                type="button"
              >
                {item.kind && <span className="search-item-kind">{item.kind}</span>}
                <span className="search-item-text">
                  <strong>{item.title}</strong>
                  {item.subtitle && <small>{item.subtitle}</small>}
                </span>
              </button>
            </li>
          ))}
          {searching && <li className="reach-suggest-wait" role="presentation">Adressen werden gesucht …</li>}
        </ul>
      )}
      {hint && <small>{hint}</small>}
    </div>
  );
}

// ---------------------------------------------------------------- Adresse (Schulen sofort, Adressen über den Dienst)

export type AddressPick = { lat: number; lng: number; label: string; school?: string };

const fold = (text: string) => text.toLocaleLowerCase("de").replaceAll("ß", "ss");

function schoolSuggestions(query: string): Suggestion<AddressPick>[] {
  const needle = fold(query);
  if (needle.length < 2) return [];
  return primarySchools
    .filter((school: School) => fold(`${school.officialName} ${school.address}`).includes(needle))
    .slice(0, 5)
    .map((school) => ({
      id: `school-${school.id}`,
      kind: "Grundschule",
      title: school.officialName,
      subtitle: school.address,
      value: { lat: school.lat, lng: school.lng, label: school.address, school: school.officialName },
    }));
}

function addressSuggestions(query: string, signal: AbortSignal): Promise<Suggestion<AddressPick>[]> {
  return routing.autocomplete(query, signal).then((places: Place[]) => places.map((place, index) => {
    const [first, ...rest] = place.formatted.split(", ");
    return {
      id: `place-${index}-${place.lat}-${place.lng}`,
      kind: "Adresse",
      title: first,
      subtitle: rest.join(", "),
      value: { lat: place.lat, lng: place.lng, label: place.formatted },
    };
  }));
}

export function AddressField({
  label,
  value,
  onChange,
  onPick,
  busy,
  hint,
  placeholder = "Straße und Hausnummer oder Grundschule",
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  onPick: (pick: AddressPick) => void;
  busy?: boolean;
  hint?: React.ReactNode;
  placeholder?: string;
}) {
  return (
    <SuggestField
      busy={busy}
      hint={hint}
      icon="pin"
      label={label}
      local={schoolSuggestions}
      onChange={onChange}
      onPick={(suggestion) => onPick(suggestion.value)}
      placeholder={placeholder}
      remote={addressSuggestions}
      value={value}
    />
  );
}

// ---------------------------------------------------------------- Kita-Auswahl

function kitaSuggestions(query: string): Suggestion<Kita>[] {
  const needle = fold(query);
  return kitas
    .filter((kita) => !needle || fold(`${kita.name} ${kita.district} ${kita.address} ${kita.operator}`).includes(needle))
    .map((kita) => ({ id: kita.key, title: kita.name, subtitle: `${kita.district} · ${kita.address}`, value: kita }));
}

export function KitaField({ value, onChange, onPick, hint }: {
  value: string;
  onChange: (text: string) => void;
  onPick: (kita: Kita) => void;
  hint?: React.ReactNode;
}) {
  return (
    <SuggestField
      hint={hint}
      label="Kita"
      local={kitaSuggestions}
      onChange={onChange}
      onPick={(suggestion) => onPick(suggestion.value)}
      openOnFocus
      placeholder="Name, Stadtteil oder Straße"
      value={value}
    />
  );
}

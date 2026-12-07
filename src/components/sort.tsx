"use client";

import { useCallback, useState } from "react";

export type SortState = { field: string; direction: "asc" | "desc" };

export function useSort(initial: SortState) {
  const [sort, setSort] = useState(initial);
  const toggle = useCallback((field: string) => {
    setSort((current) => ({
      field,
      direction: current.field === field && current.direction === "asc" ? "desc" : "asc",
    }));
  }, []);
  return [sort, toggle] as const;
}

export function compareValues(first: string | number, second: string | number) {
  return typeof first === "string" ? first.localeCompare(String(second), "de", { numeric: true }) : Number(first) - Number(second);
}

export function SortHeader({
  sort,
  field,
  label,
  onSort,
  className,
  title,
}: {
  sort: SortState;
  field: string;
  label: React.ReactNode;
  onSort: (field: string) => void;
  className?: string;
  title?: string;
}) {
  const selected = sort.field === field;
  return (
    <th aria-sort={selected ? (sort.direction === "asc" ? "ascending" : "descending") : "none"} className={className} scope="col">
      <button className="sort" onClick={() => onSort(field)} title={title ?? "Sortieren"} type="button">
        {label}<i aria-hidden="true">{selected ? "▲" : "↕"}</i>
      </button>
    </th>
  );
}

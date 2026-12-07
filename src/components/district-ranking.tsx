"use client";

import Link from "next/link";
import { useLayoutEffect, useMemo, useRef } from "react";
import { dashboard, districtPath, supplyAt } from "@/lib/data";
import { pct, signed } from "@/lib/format";
import { type Metric } from "@/lib/supply";
import { SCALE_MAX } from "./kpi";

/** Rangliste der Stadtteile, schwächste Versorgung zuerst. Zeilen gleiten beim Jahreswechsel an ihren neuen Platz. */
export function DistrictRanking({
  yearIndex,
  metric,
  hovered,
  onHover,
}: {
  yearIndex: number;
  metric: Metric;
  hovered: string | null;
  onHover: (name: string | null) => void;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const positions = useRef(new Map<string, number>());

  const rows = useMemo(() => dashboard.districts
    .map((district) => {
      const supply = supplyAt(district, yearIndex);
      const balance = metric === "u2" ? supply.u2Balance : metric === "ue2" ? supply.ue2Balance : supply.balance;
      return { name: district.name, rate: supply[metric], balance };
    })
    .sort((first, second) => first.rate - second.rate), [metric, yearIndex]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const item of Array.from(list.children) as HTMLElement[]) {
      const key = item.dataset.key ?? "";
      const top = item.offsetTop;
      const before = positions.current.get(key);
      positions.current.set(key, top);
      if (before !== undefined && before !== top && !still) {
        item.animate(
          [{ transform: `translateY(${before - top}px)` }, { transform: "none" }],
          { duration: 560, easing: "cubic-bezier(0.22, 0.8, 0.24, 1)" },
        );
      }
    }
  }, [rows]);

  return (
    <ol className="ranking" onMouseLeave={() => onHover(null)} ref={listRef}>
      {rows.map((row, index) => (
        <li data-active={hovered === row.name} data-key={row.name} key={row.name}>
          <Link
            href={districtPath(row.name)}
            onBlur={() => onHover(null)}
            onFocus={() => onHover(row.name)}
            onMouseEnter={() => onHover(row.name)}
          >
            <span className="ranking-rank">{index + 1}</span>
            <span className="ranking-name">{row.name}</span>
            <span aria-hidden="true" className="ranking-bar gauge">
              <b className={row.rate < 100 ? "short" : undefined} style={{ "--w": `${Math.min(100, (row.rate / SCALE_MAX) * 100)}%` } as React.CSSProperties} />
            </span>
            <span className={`ranking-rate ${row.rate < 100 ? "negative" : "positive"}`}>{pct(row.rate)}</span>
            <span className="ranking-balance">{signed(row.balance)}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { dashboard, districtPath, supplyAt } from "@/lib/data";
import { num, pct, signed } from "@/lib/format";
import { type Metric, METRIC_LABEL, SUPPLY_BINS, supplyColor } from "@/lib/supply";
import { useDistrictShapes } from "./use-district-shapes";
import "@/styles/choropleth.css";

const WIDTH = 560;
const HEIGHT = 590;
const districtByName = new Map(dashboard.districts.map((district) => [district.name, district]));

function Label({ name, x, y }: { name: string; x: number; y: number }) {
  const [first, second] = name.includes("/") ? name.split("/") : [name];
  return (
    <text className="choro-label" textAnchor="middle" x={x} y={second ? y - 5 : y + 4}>
      {second ? <><tspan x={x}>{first}/</tspan><tspan dy="12" x={x}>{second}</tspan></> : first}
    </text>
  );
}

export function Choropleth({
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
  const router = useRouter();
  const { shapes, failed } = useDistrictShapes(WIDTH, HEIGHT);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [pointer, setPointer] = useState<{ left: number; top: number } | null>(null);

  function place(clientX: number, clientY: number) {
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const width = 232;
    const height = 196;
    setPointer({
      left: Math.max(6, Math.min(clientX - bounds.left + 16, bounds.width - width - 6)),
      top: Math.max(6, Math.min(clientY - bounds.top + 16, bounds.height - height - 6)),
    });
  }

  const tipDistrict = hovered && pointer ? districtByName.get(hovered) : undefined;
  const tip = tipDistrict ? supplyAt(tipDistrict, yearIndex) : null;
  // Der hervorgehobene Stadtteil wird zuletzt gezeichnet, damit sein Rand nicht verdeckt wird.
  const ordered = shapes ? [...shapes].sort((first, second) => Number(first.name === hovered) - Number(second.name === hovered)) : [];

  return (
    <div className="choro">
      <div className="choro-canvas" ref={canvasRef}>
        {!shapes && <p className="choro-status">{failed ? "Die Stadtteilgrenzen konnten nicht geladen werden." : "Karte wird geladen …"}</p>}
        <svg
          aria-label={`Karte der 15 Mainzer Stadtteile, eingefärbt nach Versorgungsgrad ${METRIC_LABEL[metric]}`}
          role="group"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        >
          {ordered.map((shape) => {
            const district = districtByName.get(shape.name);
            if (!district) return null;
            const rate = supplyAt(district, yearIndex)[metric];
            return (
              <path
                aria-label={`${shape.name}: Versorgungsgrad ${METRIC_LABEL[metric]} ${pct(rate)}. Details öffnen`}
                className="choro-shape"
                d={shape.path}
                data-active={hovered === shape.name}
                data-dimmed={Boolean(hovered) && hovered !== shape.name}
                key={shape.name}
                onBlur={() => { onHover(null); setPointer(null); }}
                onClick={() => router.push(districtPath(shape.name))}
                onFocus={(event) => {
                  const bounds = event.currentTarget.getBoundingClientRect();
                  onHover(shape.name);
                  place(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") { event.preventDefault(); router.push(districtPath(shape.name)); }
                }}
                onMouseEnter={(event) => { onHover(shape.name); place(event.clientX, event.clientY); }}
                onMouseLeave={() => { onHover(null); setPointer(null); }}
                onMouseMove={(event) => place(event.clientX, event.clientY)}
                role="link"
                style={{ fill: supplyColor(rate) }}
                tabIndex={0}
              />
            );
          })}
          <g aria-hidden="true">
            {shapes?.map((shape) => <Label key={shape.name} name={shape.name} x={shape.cx} y={shape.cy} />)}
          </g>
        </svg>
        {tipDistrict && tip && pointer && (
          <div className="choro-tip" role="status" style={pointer}>
            <strong>{tipDistrict.name}</strong>
            <dl>
              <div><dt>Versorgung gesamt</dt><dd className={tip.total < 100 ? "low" : "high"}>{pct(tip.total)}</dd></div>
              <div><dt>U2</dt><dd className={tip.u2 < 100 ? "low" : "high"}>{pct(tip.u2)}</dd></div>
              <div><dt>Ü2</dt><dd className={tip.ue2 < 100 ? "low" : "high"}>{pct(tip.ue2)}</dd></div>
              <div><dt>Plätze / Bedarf</dt><dd>{num(tip.places)} / {num(tip.demand)}</dd></div>
              <div><dt>Saldo</dt><dd>{signed(tip.balance)}</dd></div>
            </dl>
            <small>{tipDistrict.facilityCount} Einrichtungen · Klick öffnet den Stadtteil</small>
          </div>
        )}
      </div>
      <div aria-label="Legende Versorgungsgrad" className="choro-legend">
        <div className="choro-scale">
          {SUPPLY_BINS.map((bin) => <span key={bin.label}><i style={{ background: bin.color }} />{bin.label}</span>)}
        </div>
        <p>Plätze im Verhältnis zum Bedarf. Unter 100 % fehlen Plätze.</p>
      </div>
    </div>
  );
}

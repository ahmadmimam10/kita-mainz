"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { num } from "@/lib/format";

export type ChartSeries = {
  name: string;
  color: string;
  values: (number | null)[];
  dashed?: boolean;
  /** Fläche bis zur Grundlinie zart einfärben */
  area?: boolean;
};

function niceTicks(min: number, max: number, count = 5) {
  const span = max - min || 1;
  const rough = span / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rough) ?? rough;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let value = start; value <= end + step / 2; value += step) ticks.push(Number(value.toFixed(6)));
  return ticks;
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/**
 * Liniendiagramm mit direkter Beschriftung der Endwerte, Mauszeiger-Lesehilfe
 * und optionaler Bezugslinie (z. B. 100 %).
 */
export function LineChart({
  labels,
  series,
  format = num,
  height = 300,
  refLine,
  activeIndex,
  onSelect,
  forecastFrom,
  zeroBased = false,
  ariaLabel,
}: {
  labels: (string | number)[];
  series: ChartSeries[];
  format?: (value: number) => string;
  height?: number;
  refLine?: { value: number; label: string };
  /** hervorgehobener Punkt (z. B. gewähltes Planungsjahr) */
  activeIndex?: number;
  onSelect?: (index: number) => void;
  /** Index, ab dem die Werte Prognosen sind */
  forecastFrom?: number;
  zeroBased?: boolean;
  ariaLabel: string;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const clipId = useId();
  const rasterId = `${clipId}-raster`;

  const layout = useMemo(() => {
    const values = series.flatMap((item) => item.values).filter((value): value is number => value !== null && Number.isFinite(value));
    if (refLine) values.push(refLine.value);
    const rawMin = zeroBased ? 0 : Math.min(...values);
    const rawMax = Math.max(...values);
    const pad = (rawMax - rawMin || 1) * 0.12;
    const ticks = niceTicks(zeroBased ? 0 : rawMin - pad, rawMax + pad);
    const min = ticks[0];
    const max = ticks[ticks.length - 1];
    const tickWidth = Math.max(...ticks.map((tick) => format(tick).length)) * 6.6 + 14;
    const endWidth = Math.max(...values.map((value) => format(value).length)) * 6.9 + 14;
    const left = Math.max(40, tickWidth);
    const right = Math.max(28, endWidth);
    const top = 14;
    const bottom = 30;
    const plotWidth = Math.max(10, width - left - right);
    const plotHeight = height - top - bottom;
    const x = (index: number) => left + (labels.length === 1 ? plotWidth / 2 : (index / (labels.length - 1)) * plotWidth);
    const y = (value: number) => top + (1 - (value - min) / (max - min || 1)) * plotHeight;
    return { ticks, left, right, top, bottom, plotWidth, plotHeight, x, y, min };
  }, [format, height, labels.length, refLine, series, width, zeroBased]);

  const { x, y } = layout;
  const shown = hover ?? activeIndex ?? null;

  // Endbeschriftungen dürfen sich nicht überdecken.
  const endLabels = useMemo(() => {
    const items = series
      .map((item) => {
        const lastIndex = item.values.findLastIndex((value) => value !== null);
        const value = lastIndex >= 0 ? item.values[lastIndex] : null;
        return value === null ? null : { name: item.name, color: item.color, value, index: lastIndex, y: y(value) };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((first, second) => first.y - second.y);
    for (let index = 1; index < items.length; index += 1) {
      if (items[index].y - items[index - 1].y < 14) items[index].y = items[index - 1].y + 14;
    }
    return items;
  }, [series, y]);

  const path = (values: (number | null)[]) => {
    let started = false;
    return values.map((value, index) => {
      if (value === null) { started = false; return ""; }
      const command = started ? "L" : "M";
      started = true;
      return `${command}${x(index).toFixed(1)},${y(value).toFixed(1)}`;
    }).join("");
  };

  const labelEvery = width && labels.length > 1 && layout.plotWidth / (labels.length - 1) < 44 ? 2 : 1;

  function indexFromEvent(event: React.PointerEvent<SVGRectElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - bounds.left) / bounds.width;
    return Math.max(0, Math.min(labels.length - 1, Math.round(ratio * (labels.length - 1))));
  }

  const tipLeft = hover === null ? 0 : x(hover);
  const tipRight = hover !== null && tipLeft > width * 0.6;

  return (
    <div className="chart" ref={ref}>
      <div className="chart-legend">
        <div>
          {series.map((item) => (
            <span key={item.name} style={{ color: item.color }}>
              <i className={item.dashed ? "dashed" : undefined} /><span style={{ color: "var(--ink-2)" }}>{item.name}</span>
            </span>
          ))}
        </div>
      </div>
      {width > 0 && (
        <svg aria-label={ariaLabel} height={height} role="img" viewBox={`0 0 ${width} ${height}`} width={width}>
          <defs>
            {/* Prognosejahre: Punktraster = „geplant, noch nicht da“ (raster.css) */}
            <pattern height="6" id={rasterId} patternUnits="userSpaceOnUse" width="6" x={layout.left} y={layout.top}>
              <rect fill="var(--faint)" height="1" shapeRendering="crispEdges" width="1" x="3" y="3" />
            </pattern>
            <clipPath id={clipId}><rect height={layout.plotHeight + 8} width={layout.plotWidth + 8} x={layout.left - 4} y={layout.top - 4} /></clipPath>
          </defs>
          {layout.ticks.map((tick) => (
            <g key={tick}>
              <line className="grid-line" x1={layout.left} x2={layout.left + layout.plotWidth} y1={y(tick)} y2={y(tick)} />
              <text className="axis-label" textAnchor="end" x={layout.left - 8} y={y(tick) + 4}>{format(tick)}</text>
            </g>
          ))}
          {forecastFrom !== undefined && forecastFrom > 0 && forecastFrom < labels.length && (
            <g>
              <rect fill={`url(#${rasterId})`} height={Math.round(layout.plotHeight / 6) * 6} opacity="0.7" width={Math.round((layout.left + layout.plotWidth - x(forecastFrom - 0.5)) / 6) * 6} x={layout.left + Math.round((x(forecastFrom - 0.5) - layout.left) / 6) * 6} y={layout.top} />
              <text className="axis-label chart-forecast" x={layout.left + Math.round((x(forecastFrom - 0.5) - layout.left) / 6) * 6 + 2} y={layout.top - 4}>Prognose</text>
            </g>
          )}
          {labels.map((label, index) => (index % labelEvery === 0 || index === labels.length - 1) && (
            <text
              className="axis-label"
              key={String(label)}
              style={index === shown ? { fill: "var(--ink)", fontWeight: 600 } : undefined}
              textAnchor="middle"
              x={x(index)}
              y={height - 9}
            >{label}</text>
          ))}
          {refLine && (
            <g>
              <line className="ref-line" x1={layout.left} x2={layout.left + layout.plotWidth} y1={y(refLine.value)} y2={y(refLine.value)} />
              <text className="ref-label" x={layout.left + 4} y={y(refLine.value) - 6}>{refLine.label}</text>
            </g>
          )}
          {shown !== null && <line className="hover-guide" x1={x(shown)} x2={x(shown)} y1={layout.top} y2={layout.top + layout.plotHeight} />}
          <g clipPath={`url(#${clipId})`}>
            {series.map((item) => item.area && (
              <path
                d={`${path(item.values)}L${x(item.values.length - 1).toFixed(1)},${y(layout.min).toFixed(1)}L${x(0).toFixed(1)},${y(layout.min).toFixed(1)}Z`}
                fill={item.color}
                key={`area-${item.name}`}
                fillOpacity="0.07"
                style={{ animation: "fade 0.8s 0.5s both" }}
              />
            ))}
            {series.map((item) => (
              <path
                className={`series ${item.dashed ? "dashed" : "draw"}`}
                d={path(item.values)}
                key={item.name}
                pathLength={item.dashed ? undefined : 1}
                stroke={item.color}
              />
            ))}
          </g>
          {shown !== null && series.map((item) => {
            const value = item.values[shown];
            return value === null || value === undefined ? null : (
              <rect
                className="point"
                height={hover === null ? 8 : 10}
                key={item.name}
                stroke={item.color}
                style={{ animation: "none" }}
                width={hover === null ? 8 : 10}
                x={Math.round(x(shown)) - (hover === null ? 4 : 5)}
                y={Math.round(y(value)) - (hover === null ? 4 : 5)}
              />
            );
          })}
          {endLabels.map((item) => (
            <text className="value-label" fill={item.color} key={item.name} x={x(item.index) + 8} y={item.y + 4}>{format(item.value)}</text>
          ))}
          <rect
            className="hit"
            height={layout.plotHeight + layout.bottom}
            onClick={(event) => onSelect?.(indexFromEvent(event as unknown as React.PointerEvent<SVGRectElement>))}
            onPointerLeave={() => setHover(null)}
            onPointerMove={(event) => setHover(indexFromEvent(event))}
            style={{ cursor: onSelect ? "pointer" : "crosshair" }}
            width={layout.plotWidth + 24}
            x={layout.left - 12}
            y={layout.top}
          />
        </svg>
      )}
      {hover !== null && width > 0 && (
        <div className="chart-tip" style={{ top: 34, ...(tipRight ? { right: width - tipLeft + 14 } : { left: tipLeft + 14 }) }}>
          <strong>{labels[hover]}</strong>
          {series.map((item) => {
            const value = item.values[hover];
            return value === null || value === undefined ? null : (
              <span key={item.name}><i style={{ background: item.color }} />{item.name}<b>{format(value)}</b></span>
            );
          })}
        </div>
      )}
      {!width && <div style={{ height }} />}
    </div>
  );
}

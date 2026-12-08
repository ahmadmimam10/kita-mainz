"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { at, HEIGHT, heightFor, LIFT, line, massMarkup, type Model, RIVER, SHIPS, SIZES, stand, type Thing, TILT, WIDTH } from "@/lib/city-model";
import { dashboard, districtPath, districtSlug, supplyAt } from "@/lib/data";
import { num, pct, signed } from "@/lib/format";
import { asset } from "@/lib/paths";
import { type Metric, METRIC_LABEL, supplyColor } from "@/lib/supply";
import "@/styles/city-model.css";

const districtByName = new Map(dashboard.districts.map((district) => [district.name, district]));
const rateOf = (name: string, yearIndex: number, metric: Metric) => {
  const district = districtByName.get(name);
  return district ? supplyAt(district, yearIndex)[metric] : 100;
};
const ease = (t: number) => 1 - (1 - t) ** 3;
type Tween = { from: number; to: number; start: number; duration: number };
const heightAt = (tween: Tween, time: number) => (tween.duration <= 0 ? tween.to : tween.from + (tween.to - tween.from) * ease(Math.max(0, Math.min(1, (time - tween.start) / tween.duration))));

/**
 * Mainz als Planmodell: Jeder Stadtteil ist ein Block auf dem Plan. Seine Höhe zeigt den Versorgungsgrad des
 * gewählten Jahres, seine Farbe dasselbe in den Stufen der Karte; darauf steht das Bauwerk des Stadtteils,
 * gezeichnet in derselben Schrägsicht wie das Modell.
 *
 * Das Modell selbst entsteht beim Bauen der Seite (src/lib/city-model.ts) und steht fertig im HTML – die Karte ist
 * da, bevor ein Skript läuft. Im Browser wird nur bewegt: beim Jahreswechsel wachsen oder sinken die Blöcke, unter
 * dem Zeiger wächst einer ein Stück. Jeder Schritt wird mit richtiger Verdeckung neu gezeichnet.
 */
export function CityModel({ model, yearIndex, metric }: { model: Model; yearIndex: number; metric: Metric }) {
  const router = useRouter();
  const { blocks } = model;
  const [hovered, setHovered] = useState(-1);
  const [sailing, setSailing] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const massRef = useRef<SVGGElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);

  const base = useMemo(() => blocks.map((block) => heightFor(rateOf(block.name, yearIndex, metric))), [blocks, metric, yearIndex]);
  const tones = useMemo(() => blocks.map((block) => supplyColor(rateOf(block.name, yearIndex, metric))), [blocks, metric, yearIndex]);
  const target = useMemo(() => base.map((height, index) => height + (index === hovered ? LIFT : 0)), [base, hovered]);
  // Der erste Stand steht so im ausgelieferten HTML; danach zeichnet nur noch die Bewegung unten neu
  const [first] = useState(() => ({ heights: base, markup: massMarkup(model, base, tones) }));
  const motion = useRef({ tweens: first.heights.map((height): Tween => ({ from: height, to: height, start: 0, duration: 0 })), base: first.heights, frame: 0, timer: 0 });

  // Die Schiffe fahren nur, wenn Bewegung erwünscht ist; sonst liegen sie still auf dem Fluss
  useEffect(() => { setSailing(!window.matchMedia("(prefers-reduced-motion: reduce)").matches); }, []);

  // Höhen gleiten zum neuen Ziel: Jahreswechsel in gut einer halben Sekunde, Anheben unter dem Zeiger schneller.
  // Jeder Schritt zeichnet die Blöcke neu und verschiebt Bauwerk, Beiwerk und Schrift mit ihrem Block.
  useLayoutEffect(() => {
    const svg = svgRef.current;
    const mass = massRef.current;
    if (!svg || !mass) return;
    const state = motion.current;
    const rises = blocks.map((_, index) => [...svg.querySelectorAll<SVGGraphicsElement>(`[data-rise="${index}"]`)]);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const now = performance.now();
    state.tweens = state.tweens.map((tween, index) => {
      if (tween.to === target[index]) return tween;
      const grows = Math.abs(base[index] - state.base[index]) > 0.001;
      return { from: heightAt(tween, now), to: target[index], start: now, duration: calm ? 0 : grows ? 620 : 360 };
    });
    state.base = base;
    const draw = (time: number) => {
      const heights = state.tweens.map((tween) => heightAt(tween, time));
      mass.innerHTML = massMarkup(model, heights, tones, hovered);
      rises.forEach((parts, index) => parts.forEach((part) => part.setAttribute("transform", `translate(0 ${(-heights[index]).toFixed(2)})`)));
      return state.tweens.some((tween) => time - tween.start < tween.duration);
    };
    const step = (time: number) => { if (draw(time)) state.frame = requestAnimationFrame(step); };
    cancelAnimationFrame(state.frame);
    window.clearTimeout(state.timer);
    if (draw(now)) {
      state.frame = requestAnimationFrame(step);
      // Läuft die Seite im Hintergrund, bleiben Bildschritte aus – dann steht der Endstand trotzdem nach einer Sekunde da
      state.timer = window.setTimeout(() => { cancelAnimationFrame(state.frame); draw(now + 5000); }, 1000);
    }
    return () => { cancelAnimationFrame(state.frame); window.clearTimeout(state.timer); };
  }, [base, blocks, hovered, model, target, tones]);

  // Schmale Bildschirme: Das Modell ist breiter als das Fenster und beginnt in der Mitte, nicht am linken Rand
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (frame && frame.scrollWidth > frame.clientWidth) frame.scrollLeft = (frame.scrollWidth - frame.clientWidth) * 0.42;
  }, []);

  // Alles, was auf den Blöcken steht, von hinten nach vorn: Bauwerke, Beiwerk und Bäume, je mit Standlinie und Schatten
  const standing = useMemo(() => blocks.flatMap((block, index) => [
    { block: index, main: true, thing: { ...block.mark, kind: districtSlug(block.name) } as Thing },
    ...block.trees.map((thing) => ({ block: index, main: false, thing })),
  ]).map((item) => ({ ...item, ...stand(item.thing) })).sort((first, second) => first.thing.y + first.thing.h - (second.thing.y + second.thing.h)), [blocks]);

  const pick = (element: EventTarget | null) => {
    const found = element instanceof Element ? element.closest("[data-block]") : null;
    return found ? Number(found.getAttribute("data-block")) : -1;
  };
  const open = (index: number) => { if (blocks[index]) router.push(districtPath(blocks[index].name)); };
  const raised = (index: number) => `translate(0 ${(-first.heights[index]).toFixed(2)})`;
  const tipBlock = blocks[hovered];
  const tipDistrict = tipBlock ? districtByName.get(tipBlock.name) : undefined;
  const tip = tipDistrict ? supplyAt(tipDistrict, yearIndex) : null;
  const north = model.north;

  return (
    <div className="model" ref={frameRef}>
      <svg aria-label={`Stadtmodell der 15 Mainzer Stadtteile mit Versorgungsgrad ${METRIC_LABEL[metric]}`} ref={svgRef} role="group" viewBox={`0 0 ${WIDTH} ${HEIGHT}`}>
        <defs>
          {model.river && (
            <linearGradient gradientUnits="userSpaceOnUse" id="model-flow" x1={model.river.from[0]} x2={model.river.to[0]} y1={model.river.from[1]} y2={model.river.to[1]}>
              <stop offset="0" stopColor="#fff" stopOpacity="0" />
              <stop offset="0.16" stopColor="#fff" />
              <stop offset="0.84" stopColor="#fff" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
          )}
          <mask id="model-fade" maskUnits="userSpaceOnUse" x="-200" y="-200" width={WIDTH + 400} height={HEIGHT + 400}>
            {model.river && <path d={model.river.band} fill="none" stroke="url(#model-flow)" strokeLinecap="butt" strokeLinejoin="round" strokeWidth={RIVER * 3} />}
          </mask>
          <filter id="model-near" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.5" /></filter>
          {/* Grundfläche jedes Stadtteils, einmal abgelegt: Deckfläche, Schatten und Tastaturziel verweisen darauf */}
          {blocks.map((block, index) => <path d={`${line(block.ring)}Z`} id={`model-top-${index}`} key={block.name} />)}
        </defs>
        {model.river && (
          <g aria-hidden="true" className="model-river" mask="url(#model-fade)">
            <path className="model-water" d={model.river.band} strokeWidth={RIVER} />
            <path className="model-flow" d={model.river.flow[0]} />
            <path className="model-flow" d={model.river.flow[1]} strokeDashoffset="46" />
            <path className="model-bank" d={model.river.bank} />
            {SHIPS.map((ship, index) => {
              const size = SIZES[ship.kind];
              if (!size) return null;
              const height = (ship.w * size[1]) / size[0];
              const rest = model.river?.ships[index] ?? [0, 0];
              return (
                <g className="model-ship" key={ship.kind} transform={sailing ? undefined : `translate(${at(rest)})`}>
                  <image height={height} href={asset(`/images/modell/${ship.kind}.webp`)} transform={`translate(0 ${ship.lane}) rotate(${TILT})`} width={ship.w} x={-ship.w / 2} y={-height / 2} />
                  {sailing && (
                    <>
                      <animateMotion calcMode="linear" dur={`${ship.seconds}s`} keyPoints={`${ship.from};${ship.to}`} keyTimes="0;1" repeatCount="indefinite"><mpath href="#model-course" /></animateMotion>
                      <animate attributeName="opacity" dur={`${ship.seconds}s`} keyTimes="0;0.07;0.93;1" repeatCount="indefinite" values="0;1;1;0" />
                    </>
                  )}
                </g>
              );
            })}
            <path d={model.river.band} fill="none" id="model-course" />
            <text className="model-rivername" dy="-5"><textPath href="#model-course" startOffset="56%">Rhein</textPath></text>
          </g>
        )}
        <g className="model-city">
          <g aria-hidden="true" className="model-ground">
            {blocks.map((block, index) => <use href={`#model-top-${index}`} key={block.name} />)}
          </g>
          {/* Die Blöcke: fertig gezeichnet für den ersten Stand, danach von der Bewegung oben neu geschrieben */}
          <g
            aria-hidden="true"
            className="model-mass"
            dangerouslySetInnerHTML={{ __html: first.markup }}
            onClick={(event) => open(pick(event.target))}
            onPointerLeave={() => setHovered(-1)}
            onPointerMove={(event) => {
              if (event.pointerType === "touch") return;
              const index = pick(event.target);
              if (index !== hovered) setHovered(index);
            }}
            ref={massRef}
          />
          {/* Bauwerke und Beschriftung liegen über allen Blöcken, damit kein vorderer Block sie verdeckt */}
          <g aria-hidden="true">
            {standing.map((item, order) => (
              <g className="model-over" data-rise={item.block} key={order} transform={raised(item.block)}>
                <path className="model-shade" d={item.shade} filter="url(#model-near)" />
                <path className="model-foot" d={item.foot} />
                <image
                  className={item.main ? "model-mark" : "model-extra"}
                  height={item.thing.h}
                  href={asset(`/images/modell/${item.thing.kind}.webp`)}
                  preserveAspectRatio="xMidYMax meet"
                  width={item.thing.w}
                  x={item.thing.x}
                  y={item.thing.y}
                />
              </g>
            ))}
          </g>
          <g aria-hidden="true">
            {blocks.map((block, index) => {
              const [head, tail] = block.name.split("/");
              return (
                <g className="model-over" data-rise={index} key={block.name} transform={raised(index)}>
                  <text className="model-name" textAnchor="middle" x={block.label[0]} y={block.label[1]}>
                    {tail ? <><tspan x={block.label[0]}>{head}/</tspan><tspan dy="11.5" x={block.label[0]}>{tail}</tspan></> : head}
                  </text>
                  <text className="model-rate" textAnchor="middle" x={block.label[0]} y={block.label[1] + (tail ? 25 : 13.5)}>{pct(rateOf(block.name, yearIndex, metric))}</text>
                </g>
              );
            })}
          </g>
          {/* Tastatur: je Stadtteil ein unsichtbares Ziel in Form seiner Deckfläche; den Fokus zeigt eine rote Umrandung */}
          <g className="model-keys">
            {blocks.map((block, index) => (
              <use
                aria-label={`${block.name}: Versorgungsgrad ${METRIC_LABEL[metric]} ${pct(rateOf(block.name, yearIndex, metric))}. Details öffnen`}
                className="model-key"
                data-rise={index}
                href={`#model-top-${index}`}
                key={block.name}
                onBlur={() => setHovered(-1)}
                onFocus={() => setHovered(index)}
                onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(index); } }}
                role="link"
                tabIndex={0}
                transform={raised(index)}
              />
            ))}
          </g>
        </g>
        <g aria-hidden="true" className="model-north" transform={`translate(46 ${HEIGHT - 128})`}>
          <path d={`M${(-north[0] * 16).toFixed(1)},${(-north[1] * 16).toFixed(1)}L${(north[0] * 22).toFixed(1)},${(north[1] * 22).toFixed(1)}`} />
          <path d={`M${(north[0] * 22 - north[0] * 7 + north[1] * 3.4).toFixed(1)},${(north[1] * 22 - north[1] * 7 - north[0] * 3.4).toFixed(1)}L${(north[0] * 22).toFixed(1)},${(north[1] * 22).toFixed(1)}L${(north[0] * 22 - north[0] * 7 - north[1] * 3.4).toFixed(1)},${(north[1] * 22 - north[1] * 7 + north[0] * 3.4).toFixed(1)}`} />
          <text textAnchor="middle" x={north[0] * 34} y={north[1] * 34 + 3.5}>N</text>
        </g>
      </svg>
      {tipBlock && tipDistrict && tip && (
        <div className="model-tip" role="status" style={{ left: `${((tipBlock.mark.x + tipBlock.mark.w / 2) / WIDTH) * 100}%`, top: `${((tipBlock.mark.y - target[hovered]) / HEIGHT) * 100}%` }}>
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
  );
}

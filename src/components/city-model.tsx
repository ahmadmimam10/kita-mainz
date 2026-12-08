"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DEPTH, HEIGHT, heightFor, LIFT, line, massMarkup, type Model, rateOf, RIVER, SIGN, type Sign, signParts, stand, type Thing, WIDTH } from "@/lib/city-model";
import { dashboard, districtPath, districtSlug, supplyAt } from "@/lib/data";
import { num, pct, signed } from "@/lib/format";
import { asset } from "@/lib/paths";
import { type Metric, METRIC_LABEL, supplyColor } from "@/lib/supply";
import "@/styles/city-model.css";

const districtByName = new Map(dashboard.districts.map((district) => [district.name, district]));
const ease = (t: number) => 1 - (1 - t) ** 3;
type Tween = { from: number; to: number; start: number; duration: number };
const heightAt = (tween: Tween, time: number) => (tween.duration <= 0 ? tween.to : tween.from + (tween.to - tween.from) * ease(Math.max(0, Math.min(1, (time - tween.start) / tween.duration))));
/**
 * Zahlschild: Ändert sich der Wert, dreht es sich einmal ganz um den Mast – in SPIN.duration ms, sanft an- und
 * auslaufend, von West nach Ost um bis zu SPIN.wave ms versetzt. Eine Drehung passt so in einen Schritt der
 * Jahreswiedergabe (1150 ms).
 */
const SPIN = { duration: 900, wave: 180 };
const swing = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;
type Spin = { start: number; swapped: boolean };
/** Feinheiten des Schilds (Fußplatte, Schellen, Randlinie, Ecken) sind für Schriftgröße 8 bemessen und wachsen mit ihr */
const u = SIGN.size / 8;
/** Abgeleitete Maße auf drei Stellen: hält die Zahlen im ausgelieferten SVG kurz */
const r = (value: number) => Math.round(value * 1000) / 1000;
/** Was auf den Blöcken steht: Bauwerk, Mast mit Namensschild und das Zahlschild – dieses zweimal, hinter und vor dem Bauwerk */
type Standing =
  | { kind: "mark"; block: number; base: number; thing: Thing; shade: string; foot: string }
  | { kind: "sign" | "back" | "front"; block: number; base: number; sign: Sign };

/**
 * Mainz als Planmodell: Jeder Stadtteil ist ein Block auf dem Plan. Seine Höhe zeigt den Versorgungsgrad des
 * gewählten Jahres, seine Farbe dasselbe in den Stufen der Karte; darauf steht das Bauwerk des Stadtteils,
 * gezeichnet in derselben Schrägsicht wie das Modell, und direkt daneben ein Mast mit zwei blauen Mainzer
 * Straßenschildern: oben der Name, darunter der Versorgungsgrad. Sonst steht nichts auf den Blöcken. Ändert sich der
 * Wert, dreht sich das untere Schild einmal um den Mast und kommt mit der neuen Zahl wieder nach vorn.
 *
 * Das Modell selbst entsteht beim Bauen der Seite (src/lib/city-model.ts) und steht fertig im HTML – die Karte ist
 * da, bevor ein Skript läuft. Im Browser wird nur bewegt: beim Jahreswechsel wachsen oder sinken die Blöcke, unter
 * dem Zeiger wächst einer ein Stück. Jeder Schritt wird mit richtiger Verdeckung neu gezeichnet.
 */
export function CityModel({ model, yearIndex, metric }: { model: Model; yearIndex: number; metric: Metric }) {
  const router = useRouter();
  const { blocks } = model;
  const [hovered, setHovered] = useState(-1);
  const svgRef = useRef<SVGSVGElement>(null);
  const massRef = useRef<SVGGElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);

  const base = useMemo(() => blocks.map((block) => heightFor(rateOf(block.name, yearIndex, metric))), [blocks, metric, yearIndex]);
  const tones = useMemo(() => blocks.map((block) => supplyColor(rateOf(block.name, yearIndex, metric))), [blocks, metric, yearIndex]);
  const rates = useMemo(() => blocks.map((block) => pct(rateOf(block.name, yearIndex, metric))), [blocks, metric, yearIndex]);
  // Die Zahlschilder zeigen zuerst den Stand aus dem HTML; neue Zahlen schreibt danach nur die Drehung unten hinein
  const [plates] = useState(rates);
  const turning = useRef({ shown: plates.slice(), goal: plates, runs: new Map<number, Spin>(), frame: 0, timer: 0, last: 0, born: 0 });
  const target = useMemo(() => base.map((height, index) => height + (index === hovered ? LIFT : 0)), [base, hovered]);
  // Der erste Stand steht so im ausgelieferten HTML; danach zeichnet nur noch die Bewegung unten neu
  const [first] = useState(() => ({ heights: base, markup: massMarkup(model, base, tones) }));
  const motion = useRef({ tweens: first.heights.map((height): Tween => ({ from: height, to: height, start: 0, duration: 0 })), base: first.heights, frame: 0, timer: 0 });

  // Die Straßenschilder sollen auf jedem Bildschirm lesbar bleiben: Wird die Karte klein gezeigt, wächst jedes Schild
  // samt Mast um seinen Fuß (höchstens bis SIGN.grow), sodass seine Schrift SIGN.read Pixel groß bleibt.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const fit = () => {
      const scale = svg.clientWidth / WIDTH;
      if (scale > 0) svg.style.setProperty("--sign-scale", Math.max(1, Math.min(SIGN.grow, SIGN.read / (SIGN.size * scale))).toFixed(3));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  // Höhen gleiten zum neuen Ziel: Jahreswechsel in gut einer halben Sekunde, Anheben unter dem Zeiger schneller.
  // Jeder Schritt zeichnet die Blöcke neu und verschiebt Bauwerk und Schild mit ihrem Block.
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

  // Neuer Wert: Das Zahlschild dreht sich einmal ganz um den Mast. Es schwenkt nach vorn, zeigt in der Mitte der
  // Drehung seine schlichte Rückseite und kommt von hinten mit der neuen Zahl wieder nach vorn. Gezeichnet wird die
  // Drehung als Scherung der Schildebene um die Mastachse, in der Schrägsicht des Modells. Ohne erwünschte Bewegung
  // steht die neue Zahl sofort da, ebenso gleich nach dem Laden (die Seite stellt dann nur das zuletzt gewählte Jahr
  // wieder her) und wenn sie im Hintergrund läuft.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const state = turning.current;
    state.goal = rates;
    const copies = blocks.map((_, index) => [...svg.querySelectorAll<SVGGElement>(`.model-turn[data-turn="${index}"]`)]);
    const write = (index: number) => {
      const text = state.goal[index];
      copies[index].forEach((group) => group.querySelectorAll("tspan").forEach((tspan) => {
        if (tspan.firstChild) tspan.firstChild.nodeValue = text;
        else tspan.textContent = text;
      }));
      state.shown[index] = text;
    };
    const pose = (index: number, angle: number) => {
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const still = angle <= 0 || angle >= 2 * Math.PI;
      copies[index].forEach((group) => {
        const shade = group.querySelector<SVGElement>(".model-turn-shade");
        if (still) {
          group.removeAttribute("transform");
          group.removeAttribute("data-back");
          group.style.visibility = "";
          if (shade) shade.style.opacity = "";
          return;
        }
        // Das Schild liegt links der Mastachse (x < 0). Um angle gedreht, rückt ein Punkt auf x·cos zur Seite und um
        // x·sin in die Tiefe, die das Modell auf DEPTH staucht: nach vorn heißt auf dem Blatt nach unten.
        group.setAttribute("transform", `matrix(${cos.toFixed(4)} ${(-sin * DEPTH).toFixed(4)} 0 1 0 0)`);
        group.toggleAttribute("data-back", cos < 0);
        group.style.visibility = (group.dataset.copy === "front") === sin >= 0 ? "visible" : "hidden";
        if (shade) shade.style.opacity = ((1 - Math.abs(cos)) * 0.3).toFixed(3);
      });
    };
    const finish = () => {
      cancelAnimationFrame(state.frame);
      window.clearTimeout(state.timer);
      state.runs.forEach((_, index) => { write(index); pose(index, 0); });
      state.runs.clear();
    };
    const step = (time: number) => {
      state.last = time;
      state.runs.forEach((run, index) => {
        const t = (time - run.start) / SPIN.duration;
        if (t < 0) {
          // Noch nicht an der Reihe, und der Wert ist schon wieder der gezeigte: keine Drehung
          if (state.goal[index] === state.shown[index]) state.runs.delete(index);
          return;
        }
        const angle = t >= 1 ? 2 * Math.PI : 2 * Math.PI * swing(t);
        // Die Zahl wechselt, sobald das Schild nicht mehr nach vorn zeigt
        if (!run.swapped && angle >= Math.PI / 2) {
          write(index);
          run.swapped = true;
        }
        pose(index, angle);
        if (t < 1) return;
        // Hat sich der Wert während der Drehung noch einmal geändert, dreht es sich gleich noch einmal
        if (state.goal[index] !== state.shown[index]) state.runs.set(index, { start: time, swapped: false });
        else state.runs.delete(index);
      });
      if (state.runs.size) state.frame = requestAnimationFrame(step);
    };
    const now = performance.now();
    state.born ||= now;
    const calm = now - state.born < 400 || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    blocks.forEach((block, index) => {
      if (rates[index] === state.shown[index] || state.runs.has(index)) return;
      if (calm) write(index);
      else state.runs.set(index, { start: now + (block.sign.x / WIDTH) * SPIN.wave, swapped: false });
    });
    cancelAnimationFrame(state.frame);
    window.clearTimeout(state.timer);
    if (state.runs.size) {
      state.last = now;
      state.frame = requestAnimationFrame(step);
      // Bleiben die Bildschritte aus (Seite im Hintergrund), steht die neue Zahl trotzdem kurz darauf da
      const watch = () => {
        if (!state.runs.size) return;
        if (performance.now() - state.last > 400) finish();
        else state.timer = window.setTimeout(watch, 400);
      };
      state.timer = window.setTimeout(watch, SPIN.duration + SPIN.wave + 200);
    }
    return () => {
      cancelAnimationFrame(state.frame);
      window.clearTimeout(state.timer);
    };
  }, [blocks, rates]);

  // Schmale Bildschirme: Das Modell ist breiter als das Fenster und beginnt in der Mitte, nicht am linken Rand
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (frame && frame.scrollWidth > frame.clientWidth) frame.scrollLeft = (frame.scrollWidth - frame.clientWidth) * 0.42;
  }, []);

  // Was auf den Blöcken steht, von hinten nach vorn: je Stadtteil sein Bauwerk mit Standlinie und Schatten und daneben
  // das Straßenschild – sonst nichts. Das Zahlschild liegt zweimal vor: Dreht es sich, steht es in der einen Hälfte der
  // Drehung hinter Mast und Bauwerk, in der anderen davor.
  const standing = useMemo(() => {
    const items = blocks.flatMap((block, index): Standing[] => {
      const thing: Thing = { ...block.mark, kind: districtSlug(block.name) };
      const foot = thing.y + thing.h;
      const { sign } = block;
      return [
        { kind: "mark", block: index, base: foot, thing, ...stand(thing) },
        { kind: "sign", block: index, base: sign.y, sign },
        { kind: "back", block: index, base: Math.min(sign.y, foot) - 0.01, sign },
        { kind: "front", block: index, base: Math.max(sign.y, foot) + 0.01, sign },
      ];
    });
    return items.sort((first, second) => first.base - second.base);
  }, [blocks]);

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
          <filter id="model-soft" x="-60%" y="-120%" width="220%" height="340%"><feGaussianBlur stdDeviation="0.65" /></filter>
          {/* verzinkter Stahl: Licht von links */}
          <linearGradient id="model-zinc" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#eef0f1" />
            <stop offset="0.42" stopColor="#c4c9cd" />
            <stop offset="1" stopColor="#8c9399" />
          </linearGradient>
          {/* Grundfläche jedes Stadtteils, einmal abgelegt: Deckfläche, Schatten und Tastaturziel verweisen darauf */}
          {blocks.map((block, index) => <path d={`${line(block.ring)}Z`} id={`model-top-${index}`} key={block.name} />)}
        </defs>
        {model.river && (
          <g aria-hidden="true" className="model-river" mask="url(#model-fade)">
            <path className="model-water" d={model.river.band} strokeWidth={RIVER} />
            <path className="model-flow" d={model.river.flow[0]} />
            <path className="model-flow" d={model.river.flow[1]} strokeDashoffset="46" />
            <path className="model-bank" d={model.river.bank} />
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
          {/* Bauwerke und Schilder liegen über allen Blöcken, damit kein vorderer Block sie anschneidet.
              Die Schilder nehmen den Zeiger an wie ihr Block: Überfahren hebt ihn an, ein Klick öffnet den Stadtteil. */}
          <g
            aria-hidden="true"
            onClick={(event) => { const index = pick(event.target); if (index >= 0) open(index); }}
            onPointerLeave={() => setHovered(-1)}
            onPointerMove={(event) => {
              if (event.pointerType === "touch") return;
              const index = pick(event.target);
              if (index >= 0 && index !== hovered) setHovered(index);
            }}
          >
            {standing.map((item, order) => item.kind !== "mark" ? (
              <g className="model-over model-sign" data-block={item.block} data-rise={item.block} key={order} transform={raised(item.block)}>
                {item.kind === "sign" ? <StreetSign sign={item.sign} /> : <TurningPlate block={item.block} copy={item.kind} sign={item.sign} text={plates[item.block]} />}
              </g>
            ) : (
              <g className="model-over" data-rise={item.block} key={order} transform={raised(item.block)}>
                <path className="model-shade" d={item.shade} filter="url(#model-near)" />
                <path className="model-foot" d={item.foot} />
                <image
                  className="model-mark"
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

/**
 * Mast mit zwei Straßenschildern in Mainzer Art, zurückhaltend gezeichnet: oben der Name, darunter der
 * Versorgungsgrad, gedecktes Blau mit weißer Schrift und haarfeiner weißer Randlinie, an kleinen Schellen hoch oben am
 * schlanken verzinkten Mast. Am Fuß steht der Mast auf einer kleinen runden Fußplatte mit weichem Schatten nach rechts,
 * wie die Bauwerke. Das Zahlschild zeichnet TurningPlate, weil es sich drehen kann. Das ganze Schild liegt in einer
 * Gruppe, die auf kleinen Bildschirmen um den Fuß wächst.
 */
function StreetSign({ sign }: { sign: Sign }) {
  const parts = signParts(sign);
  const [poleX, poleY, poleW, poleH] = parts.pole;
  // Je Schild zwei Schellen am Mast, beim kleineren Zahlschild entsprechend näher beisammen
  const clamps = ([[parts.name, 1], [parts.rate, SIGN.small]] as const).flatMap(([[, y, , h], k]) => [r(y + 1.3 * u * k), r(y + h - 1.85 * u * k)]);
  const band = { width: r(poleW + 0.5 * u), x: r(poleX - 0.25 * u) };
  return (
    <g transform={`translate(${sign.x} ${sign.y})`}>
      <g className="model-sign-body">
        <ellipse className="model-sign-shade" cx={r(1.5 * u)} cy={r(0.35 * u)} filter="url(#model-soft)" rx={r(3.1 * u)} ry={r(1.05 * u)} />
        <ellipse className="model-sign-base" rx={r(1.45 * u)} ry={r(0.58 * u)} />
        <rect className="model-pole" height={poleH} width={poleW} x={poleX} y={poleY} />
        <rect className="model-cap" height={r(u)} rx={r(0.4 * u)} width={band.width} x={band.x} y={r(poleY - 0.55 * u)} />
        {clamps.map((y) => <rect className="model-clamp" height={r(0.55 * u)} key={y} rx={r(0.2 * u)} width={band.width} x={band.x} y={y} />)}
        <Plate box={parts.name} lines={sign.lines} />
      </g>
    </g>
  );
}

/**
 * Das Zahlschild am Mast, in einer Gruppe, die das Skript zum Drehen schert. copy „front“ ist das Schild, wie es
 * steht, und die Hälfte der Drehung vor dem Mast; „back“ zeigt sich nur in der Hälfte dahinter. Die Fläche
 * model-turn-shade dunkelt das Schild ab, je schräger es steht.
 */
function TurningPlate({ sign, block, copy, text }: { sign: Sign; block: number; copy: "back" | "front"; text: string }) {
  const parts = signParts(sign);
  const [x, y, w, h] = parts.rate;
  return (
    <g transform={`translate(${sign.x} ${sign.y})`}>
      <g className="model-sign-body">
        <g className="model-turn" data-copy={copy} data-turn={block}>
          <Plate box={parts.rate} lines={[text]} scale={SIGN.small} />
          <rect className="model-turn-shade" height={h} rx={r(0.7 * u * SIGN.small)} width={w} x={x} y={y} />
        </g>
      </g>
    </g>
  );
}

/** Ein Schild: Emaille, Randlinie und Schrift; scale verkleinert alles für das Zahlschild */
function Plate({ box: [x, y, w, h], lines, scale = 1 }: { box: [number, number, number, number]; lines: string[]; scale?: number }) {
  const rim = r(0.8 * u * scale);
  const size = r(SIGN.size * scale);
  // Grundlinie der ersten Zeile: Versalhöhe (0,8 em) und Zeilenabstände stehen zusammen mittig im Schild
  const first = h / 2 + size * 0.4 - (SIGN.pitch * (lines.length - 1)) / 2;
  return (
    <g className={scale < 1 ? "model-plate model-plate-small" : "model-plate"} transform={`translate(${x} ${y})`}>
      <rect className="model-enamel" height={h} rx={r(0.7 * u * scale)} width={w} />
      <rect className="model-rim" height={r(h - rim * 2)} rx={r(0.35 * u * scale)} width={r(w - rim * 2)} x={rim} y={rim} />
      <text className="model-plate-text" fontSize={size}>
        {lines.map((line, index) => <tspan key={index} x={r(w / 2)} y={r(first + index * SIGN.pitch)}>{line}</tspan>)}
      </text>
    </g>
  );
}

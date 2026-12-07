import { num, pct, signed } from "@/lib/format";
import { AnimatedNumber } from "./animated-number";

/** Obergrenze der Balkenskala in Prozent; die 100-%-Marke sitzt bei 100 / SCALE_MAX. */
export const SCALE_MAX = 130;

export function SupplyBar({ rate, label }: { rate: number; label?: string }) {
  const fill = Math.min(100, (rate / SCALE_MAX) * 100);
  const mark = (100 / SCALE_MAX) * 100;
  return (
    <div className="supplybar-wrap">
      <div aria-label={label ?? `Versorgungsgrad ${pct(rate)}`} className="supplybar gauge gauge-large" role="img">
        <b className={rate < 100 ? "short" : undefined} style={{ "--w": `${fill}%` } as React.CSSProperties} />
        {/* was bis zur 100-%-Marke fehlt */}
        <i className="gauge-gap" style={{ left: `${fill}%`, width: `${Math.max(0, mark - fill)}%` }} />
        <div className="supplybar-mark" style={{ left: `${mark}%` }} />
      </div>
    </div>
  );
}

export function Meter({ rate }: { rate: number }) {
  return (
    <span className="meter">
      <i aria-hidden="true" className="gauge"><b className={rate < 100 ? "short" : undefined} style={{ "--w": `${Math.min(100, (rate / SCALE_MAX) * 100)}%` } as React.CSSProperties} /></i>
      <span className={`rate ${rate < 100 ? "negative" : "positive"}`}>{pct(rate)}</span>
    </span>
  );
}

/** Kennzahlenblock einer Altersgruppe: Bedarf, Plätze, Versorgungsgrad mit Balken. */
export function AgeGroupKpis({
  tag,
  title,
  hint,
  demandLabel,
  demand,
  places,
  year,
}: {
  tag: "U2" | "Ü2";
  title: string;
  hint: string;
  demandLabel: string;
  demand: number;
  places: number;
  year: number;
}) {
  const rate = (places / demand) * 100;
  const balance = places - demand;
  return (
    <section aria-label={`${title}, ${year}`} className="kpi-group">
      <header>
        <span className={`tag ${tag === "U2" ? "tag-u2" : "tag-ue2"}`}>{tag}</span>
        <h2>{title}</h2>
        <p>{hint}</p>
      </header>
      <div className="kpi-row">
        <div className="kpi">
          <span className="kpi-label">{demandLabel}</span>
          <strong className="kpi-value"><AnimatedNumber value={demand} /></strong>
          <span className="kpi-note">{year === 2025 ? "Stand 2025" : `Prognose ${year}`}</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Plätze</span>
          <strong className="kpi-value"><AnimatedNumber value={places} /></strong>
          <span className="kpi-note">
            <b className={balance < 0 ? "negative" : "positive"}>{signed(balance)}</b> {balance < 0 ? "fehlen" : "über Bedarf"}
          </span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Versorgungsgrad</span>
          <strong className={`kpi-value ${rate < 100 ? "negative" : "positive"}`}><AnimatedNumber format={pct} value={rate} /></strong>
          <span className="kpi-note">{num(places)} von {num(demand)}</span>
        </div>
      </div>
      <SupplyBar rate={rate} />
    </section>
  );
}

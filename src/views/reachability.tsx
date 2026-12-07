"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { PageHead } from "@/components/page-head";
import { AddressSearch } from "@/components/reachability/address-search";
import { KitaAnalysis } from "@/components/reachability/kita-analysis";
import { kitaByKey, kitas } from "@/components/reachability/shared";
import { TransitGrid } from "@/components/reachability/transit-grid";
import { num } from "@/lib/format";
import { primarySchools } from "@/lib/schools";
import "@/styles/pages.css";
import "@/styles/reachability.css";

type Tab = "adresse" | "kita" | "raster";

const TABS: { key: Tab; label: string; hint: string }[] = [
  { key: "adresse", label: "Von einer Adresse", hint: "Erreichbare Kitas – für eine oder mehrere Flächen" },
  { key: "kita", label: "Rund um eine Kita", hint: "Einzugsbereich und Wege zu einer Kita" },
  { key: "raster", label: "Stadtweites Raster", hint: "Erreichbare Plätze in ganz Mainz" },
];

const isTab = (value: string | null): value is Tab => TABS.some((tab) => tab.key === value);

export function ReachabilityView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const kitaParam = params.get("kita");
  const presetKita = kitaParam && kitaByKey.has(kitaParam) ? kitaParam : null;
  const viewParam = params.get("ansicht");
  const tab: Tab = isTab(viewParam) ? viewParam : presetKita ? "kita" : "adresse";

  // Ein Reiter wird beim ersten Öffnen aufgebaut und bleibt danach erhalten – Eingaben gehen beim Wechseln nicht verloren.
  const [opened, setOpened] = useState<ReadonlySet<Tab>>(() => new Set([tab]));
  useEffect(() => {
    setOpened((current) => (current.has(tab) ? current : new Set(current).add(tab)));
  }, [tab]);

  function show(next: Tab) {
    const query = new URLSearchParams(params.toString());
    // Mit vorgewählter Kita (?kita=) führt die Adresse ohne ?ansicht= zum Kita-Reiter – dann die Ansicht ausdrücklich nennen.
    if (next === "adresse" && !query.has("kita")) query.delete("ansicht"); else query.set("ansicht", next);
    const text = query.toString();
    router.replace(text ? `${pathname}?${text}` : pathname, { scroll: false });
  }

  return (
    <div className="shell page">
      <PageHead
        art="erreichbarkeit"
        facts={[
          { label: "Kita-Standorte", value: num(kitas.length) },
          { label: "Grundschulen", value: num(primarySchools.length) },
        ]}
        lead="Welche Kitas liegen in Reichweite – zu Fuß oder mit Bus und Bahn? Adresse eintippen oder einfach in die Karte klicken; mehrere Flächen lassen sich nebeneinander oder als Gesamtfläche zeigen."
        title="Erreichbarkeit"
      />

      <nav aria-label="Ansichten" className="reach-tabs reveal" style={{ "--i": 1 } as React.CSSProperties}>
        {TABS.map((item) => (
          <button aria-pressed={tab === item.key} key={item.key} onClick={() => show(item.key)} type="button">
            <strong>{item.label}</strong>
            <span>{item.hint}</span>
          </button>
        ))}
      </nav>

      <div className="reveal" style={{ "--i": 2 } as React.CSSProperties}>
        {opened.has("adresse") && <div hidden={tab !== "adresse"}><AddressSearch /></div>}
        {opened.has("kita") && <div hidden={tab !== "kita"}><KitaAnalysis initialKita={presetKita} /></div>}
        {opened.has("raster") && <div hidden={tab !== "raster"}><TransitGrid /></div>}
      </div>

      <section className="reach-notes reveal" style={{ "--i": 3 } as React.CSSProperties}>
        <h2>Gut zu wissen</h2>
        <dl>
          <div>
            <dt>Was die Fläche zeigt</dt>
            <dd>Eine berechnete Fläche entlang des Wegenetzes – kein Kreis. Sie ist eine Annäherung an die Wirklichkeit, etwa ohne Ampelzeiten.</dd>
          </div>
          <div>
            <dt>Bus und Bahn</dt>
            <dd>Flächen für Bus und Bahn sind eine Näherung aus Linien- und Wegenetz und nicht fahrplangenau. Wege berücksichtigen keinen Echtzeit-Fahrplan.</dd>
          </div>
          <div>
            <dt>Ihre Adresse</dt>
            <dd>Eine eingegebene Adresse oder ein angeklickter Punkt wird nur für die Berechnung an den Kartendienst Geoapify übermittelt und hier nicht gespeichert.</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}

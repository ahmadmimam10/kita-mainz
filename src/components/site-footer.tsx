import Link from "next/link";
import { content, dashboard } from "@/lib/data";
import { asset } from "@/lib/paths";

export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="shell footer-inner">
        <div className="footer-brand">
          <strong>{content.title} {content.edition}</strong>
          <span>{content.subtitle}</span>
        </div>
        <div>
          <p>{content.footer}</p>
          <p>
            {content.disclaimer} Kapazitätsstand {dashboard.meta.capacityDate}, Maßnahmenstand {dashboard.meta.measuresDate}.
            Stadtteilgrenzen und Kartenbasis: © OpenStreetMap-Mitwirkende (ODbL).
          </p>
        </div>
        <nav aria-label="Weitere Links">
          <a download href={asset("/downloads/kita-bedarfsplan-mainz-2026.pdf")}>Bedarfsplan als PDF</a>
          <a download href={asset("/downloads/kita-bedarf-mainz-2026.xlsx")}>Daten als Excel</a>
          <Link href="/simulator/">Szenarien simulieren</Link>
        </nav>
      </div>
    </footer>
  );
}

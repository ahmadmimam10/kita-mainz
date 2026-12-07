"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { content, dashboard } from "@/lib/data";
import { asset } from "@/lib/paths";
import { Icon } from "./icons";
import { SiteSearch } from "./site-search";
import { Zeichen } from "./zeichen";

const links = [
  { href: "/", label: "Übersicht", match: (path: string) => path === "/" },
  { href: "/mainz/", label: "Mainz gesamt", match: (path: string) => path.startsWith("/mainz") },
  { href: "/stadtteile/", label: "Stadtteile", match: (path: string) => path.startsWith("/stadtteil") },
  { href: "/einrichtungen/", label: "Einrichtungen", match: (path: string) => path.startsWith("/einrichtungen") },
  { href: "/massnahmen/", label: "Maßnahmen", match: (path: string) => path.startsWith("/massnahmen") },
  { href: "/erreichbarkeit/", label: "Erreichbarkeit", match: (path: string) => path.startsWith("/erreichbarkeit") },
  { href: "/simulator/", label: "Simulator", match: (path: string) => path.startsWith("/simulator") },
];

export function SiteHeader() {
  const pathname = usePathname() ?? "/";
  const activeIndex = links.findIndex((link) => link.match(pathname));
  const navRef = useRef<HTMLDivElement>(null);

  // Lage des Markers unter der aktiven Seite messen (auch nach Schriftwechsel und Größenänderung)
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const place = () => {
      const current = nav.querySelector<HTMLElement>('a[aria-current="page"]');
      nav.style.setProperty("--mark-on", current ? "1" : "0");
      if (current) nav.style.setProperty("--mark-x", `${current.offsetLeft + 12}px`);
      nav.dataset.ready = "";
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(nav);
    document.fonts?.ready.then(place).catch(() => {});
    return () => observer.disconnect();
  }, [activeIndex]);

  return (
    <>
      <header className="masthead">
        <div className="shell masthead-top">
          <Link aria-label={`${content.title} – zur Übersicht`} className="brand" href="/">
            <Zeichen className="brand-mark" />
            <span className="brand-text">
              <span className="brand-name">{content.title}</span>
              <span className="brand-sub">Planungsstand {content.edition} · Prognose bis {dashboard.meta.forecastTo}</span>
            </span>
          </Link>
          <SiteSearch />
          <dl className="masthead-facts">
            <div><span>Kapazitäten</span><strong>{dashboard.meta.capacityDate}</strong></div>
            <div><span>Maßnahmen</span><strong>{dashboard.meta.measuresDate}</strong></div>
          </dl>
        </div>
      </header>
      <div className="mainnav-wrap">
        <nav aria-label="Hauptnavigation" className="shell mainnav">
          <div className="mainnav-links" ref={navRef}>
            {links.map((link, index) => (
              <Link
                aria-current={index === activeIndex ? "page" : undefined}
                href={link.href}
                key={link.href}
              >
                {link.label}
              </Link>
            ))}
          </div>
          <div className="mainnav-actions">
            <a download href={asset("/downloads/kita-bedarfsplan-mainz-2026.pdf")} title="Bedarfsplan als PDF herunterladen">
              <Icon name="pdf" /><span>Bedarfsplan (PDF)</span>
            </a>
            <a download href={asset("/downloads/kita-bedarf-mainz-2026.xlsx")} title="Alle Daten als Excel-Datei herunterladen">
              <Icon name="sheet" /><span>Daten (Excel)</span>
            </a>
          </div>
        </nav>
      </div>
    </>
  );
}

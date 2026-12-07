"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { content, dashboard } from "@/lib/data";
import { asset } from "@/lib/paths";
import { Icon } from "./icons";
import { SiteSearch } from "./site-search";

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
  const listRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);
  const activeIndex = links.findIndex((link) => link.match(pathname));

  const moveTo = useCallback((index: number) => {
    const element = listRef.current?.querySelectorAll<HTMLAnchorElement>("a")[index];
    if (!element) { setIndicator(null); return; }
    setIndicator({ left: element.offsetLeft + 12, width: element.offsetWidth - 24 });
  }, []);

  useEffect(() => {
    moveTo(activeIndex);
    const onResize = () => moveTo(activeIndex);
    window.addEventListener("resize", onResize);
    // Schriften verändern die Breiten nach dem Laden noch einmal.
    void document.fonts?.ready.then(() => moveTo(activeIndex));
    return () => window.removeEventListener("resize", onResize);
  }, [activeIndex, moveTo]);

  return (
    <>
      <header className="masthead">
        <div className="shell masthead-top">
          <Link aria-label={`${content.title} – zur Übersicht`} className="brand" href="/">
            <svg aria-hidden="true" className="brand-mark" viewBox="0 0 32 32">
              <rect height="32" rx="3" width="32" />
              <path d="M9 7.5v17M9 16.5l11.5-9M12.6 13.7 21.5 24.5" fill="none" stroke="#fff" strokeLinecap="square" strokeWidth="3.2" />
            </svg>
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
          <div className="mainnav-links" onMouseLeave={() => moveTo(activeIndex)} ref={listRef}>
            {links.map((link, index) => (
              <Link
                aria-current={index === activeIndex ? "page" : undefined}
                href={link.href}
                key={link.href}
                onFocus={() => moveTo(index)}
                onMouseEnter={() => moveTo(index)}
              >
                {link.label}
              </Link>
            ))}
            <span
              aria-hidden="true"
              className="mainnav-indicator"
              style={indicator
                ? { transform: `translateX(${indicator.left}px)`, width: indicator.width, opacity: 1 }
                : { opacity: 0, width: 0 }}
            />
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

import Link from "next/link";
import { content, dashboard } from "@/lib/data";
import { asset } from "@/lib/paths";

const AUTHOR = "Ahmed Imam";
const GITHUB = "https://github.com/ahmadmimam10";
const LINKEDIN = "https://www.linkedin.com/in/ahmadmimam10/";
const SOURCE = "https://github.com/ahmadmimam10/kita-mainz";

export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="shell footer-who">
        <a aria-label={`${AUTHOR} auf GitHub`} className="footer-ring" href={GITHUB} rel="author noopener" target="_blank">
          <svg aria-hidden="true" viewBox="0 0 200 200">
            <defs><path d="M100 100m-82 0a82 82 0 1 1 164 0a82 82 0 1 1 -164 0" id="footer-kreis" /></defs>
            <text><textPath href="#footer-kreis" textLength="506">Ein Projekt von {AUTHOR} · {content.title} · </textPath></text>
          </svg>
          <img alt={AUTHOR} height={128} loading="lazy" src={asset("/images/ahmed-imam.jpg")} width={128} />
        </a>
        <div className="footer-who-text">
          <p className="footer-who-lead">Ein Projekt von</p>
          <h2>{AUTHOR}</h2>
          <p className="footer-links">
            <a href={LINKEDIN} rel="author noopener" target="_blank">LinkedIn</a>
            <a href={GITHUB} rel="author noopener" target="_blank">GitHub-Profil</a>
            <a href={SOURCE} rel="noopener" target="_blank">Quellcode</a>
          </p>
          <p className="footer-private">
            Privates Projekt – keine amtliche Veröffentlichung der Landeshauptstadt Mainz. Alle Angaben ohne Gewähr.
          </p>
        </div>
      </div>
      <div className="shell footer-inner">
        <div className="footer-brand">
          <strong>{content.title} {content.edition}</strong>
          <span>{content.subtitle}</span>
        </div>
        <div>
          <p>{content.footer}</p>
          <p>
            {content.disclaimer} Kapazitätsstand {dashboard.meta.capacityDate}, Maßnahmenstand {dashboard.meta.measuresDate}.
            Stadtteilgrenzen und Kartenbasis: © OpenStreetMap-Mitwirkende (ODbL). Die Illustrationen sind KI-erzeugt.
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

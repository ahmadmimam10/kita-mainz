import Link from "next/link";
import { Zeichen } from "@/components/zeichen";

export default function NotFound() {
  return (
    <div className="shell page">
      <header className="pagehead reveal">
        <div>
          <Zeichen className="notfound-mark" />
          <p className="pagehead-kicker">Fehler 404</p>
          <h1>Diese Seite gibt es nicht.</h1>
          <p className="pagehead-lead">
            Die Adresse ist falsch geschrieben oder die Seite wurde verschoben. Über die Suche oben finden Sie jede Kita und jeden Stadtteil.
          </p>
        </div>
      </header>
      <p><Link className="arrow-link" href="/">Zur Übersicht</Link></p>
    </div>
  );
}

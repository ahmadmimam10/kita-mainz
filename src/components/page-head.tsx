import Link from "next/link";
import ansichten from "@/data/ansichten.json";
import { asset } from "@/lib/paths";

const SIZES = ansichten as Record<string, number[]>;

type Crumb = { label: string; href?: string };

export function PageHead({
  crumbs,
  title,
  lead,
  facts,
  aside,
  art,
}: {
  crumbs?: Crumb[];
  title: React.ReactNode;
  lead?: React.ReactNode;
  facts?: { label: string; value: React.ReactNode }[];
  aside?: React.ReactNode;
  /** Stadtansicht, die unten auf der Linie des Seitenkopfs steht (Name unter public/images/ansicht, rein schmückend) */
  art?: string;
}) {
  return (
    <header className="pagehead reveal" data-art={art && SIZES[art] ? "" : undefined}>
      <div className="pagehead-main">
        <div>
        {crumbs && crumbs.length > 0 && (
          <p className="pagehead-kicker">
            {crumbs.map((crumb, index) => (
              <span key={crumb.label} style={{ display: "contents" }}>
                {index > 0 && <i aria-hidden="true" />}
                {crumb.href ? <Link href={crumb.href}>{crumb.label}</Link> : <span>{crumb.label}</span>}
              </span>
            ))}
          </p>
        )}
        <h1>{title}</h1>
        {lead && <p className="pagehead-lead">{lead}</p>}
        </div>
      </div>
      {(facts || aside) && (
        <div className="pagehead-aside">
          {facts && (
            <dl className="pagehead-facts">
              {facts.map((fact) => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}
            </dl>
          )}
          {aside}
        </div>
      )}
      {art && SIZES[art] && (
        <img
          alt=""
          className="pagehead-art"
          height={SIZES[art][1]}
          sizes="(max-width: 860px) 640px, 84vw"
          src={asset(`/images/ansicht/${art}.webp`)}
          srcSet={`${asset(`/images/ansicht/${art}-1100.webp`)} 1100w, ${asset(`/images/ansicht/${art}.webp`)} 2000w`}
          width={SIZES[art][0]}
        />
      )}
    </header>
  );
}

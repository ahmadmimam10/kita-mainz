import Link from "next/link";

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
  /** kleines Zeichen links neben dem Titel (rein schmückend) */
  art?: string;
}) {
  return (
    <header className="pagehead reveal">
      <div className="pagehead-main">
        {art && <img alt="" className="pagehead-art" height={116} src={art} width={116} />}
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
    </header>
  );
}

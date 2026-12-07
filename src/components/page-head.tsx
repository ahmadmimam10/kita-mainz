import Link from "next/link";

type Crumb = { label: string; href?: string };

export function PageHead({
  crumbs,
  title,
  lead,
  facts,
  aside,
}: {
  crumbs?: Crumb[];
  title: React.ReactNode;
  lead?: React.ReactNode;
  facts?: { label: string; value: React.ReactNode }[];
  aside?: React.ReactNode;
}) {
  return (
    <header className="pagehead reveal">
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

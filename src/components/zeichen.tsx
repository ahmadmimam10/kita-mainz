/**
 * Zeichen der Seite: Baublöcke im Stadtraster um einen roten Standort.
 *
 * Rastermaß 6 px. Der Standort füllt sein Feld (6 px), die Blöcke werden mit der Entfernung – gezählt in Blöcken
 * entlang der Straßen – in Zweierschritten kleiner: 4, 4, 2, 2. Weil Feld und Kanten gerade sind, liegt jede
 * Kante auf einem ganzen Pixel; mit crispEdges bleibt das Zeichen auch bei skalierten Bildschirmen scharf.
 * Dieselbe Regel steht in scripts/build-logo.mjs (Favicon und Dateien unter public/).
 */
export const RASTER = 6;

/** Kantenlänge eines Blocks in Entfernung d vom Standort */
export function blockEdge(distance: number) {
  return RASTER - 2 * Math.ceil(distance / 2);
}

export function Zeichen({
  cells = 7,
  reach = 4,
  inverse = false,
  className,
}: {
  cells?: number;
  reach?: number;
  /** helle Blöcke für dunklen Grund (Fußzeile) */
  inverse?: boolean;
  className?: string;
}) {
  const side = cells * RASTER;
  const mid = (cells - 1) / 2;
  const blocks: { x: number; y: number; edge: number; core: boolean; distance: number }[] = [];
  for (let row = 0; row < cells; row += 1) {
    for (let col = 0; col < cells; col += 1) {
      const distance = Math.abs(col - mid) + Math.abs(row - mid);
      if (distance > reach) continue;
      const edge = blockEdge(distance);
      const inset = (RASTER - edge) / 2;
      blocks.push({ x: col * RASTER + inset, y: row * RASTER + inset, edge, core: distance === 0, distance });
    }
  }
  return (
    <svg aria-hidden="true" className={className} height={side} shapeRendering="crispEdges" viewBox={`0 0 ${side} ${side}`} width={side}>
      {blocks.map((block) => (
        <rect
          fill={block.core ? "var(--red)" : inverse ? "var(--paper)" : "var(--ink)"}
          height={block.edge}
          key={`${block.x}-${block.y}`}
          style={{ "--d": block.distance } as React.CSSProperties}
          width={block.edge}
          x={block.x}
          y={block.y}
        />
      ))}
    </svg>
  );
}

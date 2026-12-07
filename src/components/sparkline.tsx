/** Kleiner Verlauf des Versorgungsgrads mit 100-%-Linie. */
export function Sparkline({ values, activeIndex, label }: { values: number[]; activeIndex?: number; label: string }) {
  const width = 92;
  const height = 26;
  const min = Math.min(...values, 100) - 4;
  const max = Math.max(...values, 100) + 4;
  const x = (index: number) => 3 + (index / (values.length - 1)) * (width - 6);
  const y = (value: number) => 3 + (1 - (value - min) / (max - min)) * (height - 6);
  const last = values[values.length - 1];
  const color = last < 100 ? "var(--red)" : "var(--rhein)";
  return (
    <svg aria-label={label} className="sparkline" height={height} role="img" viewBox={`0 0 ${width} ${height}`} width={width}>
      <line stroke="var(--ink)" strokeDasharray="2 3" strokeWidth="1" x1="0" x2={width} y1={y(100)} y2={y(100)} opacity="0.45" />
      <polyline fill="none" points={values.map((value, index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(" ")} stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
      {activeIndex !== undefined && <circle cx={x(activeIndex)} cy={y(values[activeIndex])} fill="#fff" r="2.8" stroke={color} strokeWidth="1.6" style={{ transition: "cx 0.5s var(--ease), cy 0.5s var(--ease)" }} />}
    </svg>
  );
}

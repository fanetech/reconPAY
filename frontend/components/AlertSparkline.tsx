interface Point {
  timestamp: string;
  value: number;
}

/**
 * Mini-graphique SVG d'une série de canal avec sa bande de normalité.
 * Le dernier point (anormal) est mis en évidence.
 */
export function AlertSparkline({
  series,
  lower,
  upper,
}: {
  series: Point[];
  lower: number;
  upper: number;
}) {
  if (!series || series.length < 2) return null;

  const w = 320;
  const h = 80;
  const values = series.map((p) => p.value);
  const min = Math.min(...values, lower);
  const max = Math.max(...values, upper);
  const range = max - min || 1;

  const x = (i: number) => (i / (series.length - 1)) * w;
  const y = (v: number) => h - ((v - min) / range) * h;

  const path = series
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`)
    .join(' ');

  const bandTop = y(upper);
  const bandHeight = y(lower) - y(upper);

  return (
    <svg width={w} height={h} className="overflow-visible">
      {/* Bande de normalité */}
      <rect
        x={0}
        y={bandTop}
        width={w}
        height={bandHeight}
        fill="rgba(34,197,94,0.12)"
      />
      {/* Série */}
      <path d={path} fill="none" stroke="#60a5fa" strokeWidth={1.5} />
      {/* Dernier point */}
      <circle
        cx={x(series.length - 1)}
        cy={y(values[values.length - 1])}
        r={3}
        fill="#f87171"
      />
    </svg>
  );
}

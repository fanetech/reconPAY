interface Point {
  timestamp: string;
  value: number;
}

/** Mini-graphique d'une série de canal avec sa bande de normalité. */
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

  const w = 280;
  const h = 72;
  const values = series.map((p) => p.value);
  const min = Math.min(...values, lower);
  const max = Math.max(...values, upper);
  const range = max - min || 1;

  const x = (i: number) => (i / (series.length - 1)) * w;
  const y = (v: number) => h - ((v - min) / range) * h;

  const path = series
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`)
    .join(' ');

  return (
    <svg width={w} height={h} className="shrink-0">
      <rect
        x={0}
        y={y(upper)}
        width={w}
        height={Math.max(0, y(lower) - y(upper))}
        fill="hsl(var(--success) / 0.15)"
      />
      <path d={path} fill="none" stroke="hsl(var(--chart-1))" strokeWidth={1.5} />
      <circle
        cx={x(series.length - 1)}
        cy={y(values[values.length - 1])}
        r={3.5}
        fill="hsl(var(--destructive))"
      />
    </svg>
  );
}

// Small SVG charts in the DESIGN.md style (ink strokes, flat fills, no gradients), no chart library.
// Every chart is role="img" with a text summary for screen readers.
import type { ReactNode } from "react";

export const CHART_COLORS = ["hsl(var(--primary))", "#FBBF24", "#4ADE80", "#7DD3FC", "#C4B5FD", "#FB923C", "#F87171", "#A3A3A3"];

export function Donut({ parts, size = 132, label, center }: { parts: Array<{ label: string; value: number; color?: string }>; size?: number; label: string; center?: ReactNode }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const r = 15.915, c = 2 * Math.PI * r;
  let offset = 0;
  return <div className="relative inline-flex shrink-0" style={{ width: size, height: size }} role="img" aria-label={label}>
    <svg viewBox="0 0 42 42" width={size} height={size} aria-hidden="true">
      <circle cx="21" cy="21" r={r} fill="hsl(var(--card))" stroke="hsl(var(--foreground))" strokeWidth="7.5" />
      <circle cx="21" cy="21" r={r} fill="none" stroke="hsl(var(--card))" strokeWidth="5" />
      {total > 0 && parts.map((p, i) => {
        const len = (p.value / total) * c;
        const el = <circle key={p.label} cx="21" cy="21" r={r} fill="none" stroke={p.color ?? CHART_COLORS[i % CHART_COLORS.length]} strokeWidth="5"
          strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 21 21)" />;
        offset += len; return el;
      })}
    </svg>
    {center && <div className="absolute inset-0 flex flex-col items-center justify-center text-center leading-tight">{center}</div>}
  </div>;
}

export function Legend({ parts }: { parts: Array<{ label: string; value: number | string; color?: string }> }) {
  return <ul className="space-y-1 text-sm">{parts.map((p, i) => <li key={p.label} className="flex items-center gap-2">
    <span className="h-3 w-3 shrink-0 border-2 border-foreground" style={{ background: p.color ?? CHART_COLORS[i % CHART_COLORS.length] }} aria-hidden="true" />
    <span className="min-w-0 flex-1 truncate">{p.label}</span><span className="font-mono text-xs">{p.value}</span></li>)}</ul>;
}

type Point = { x: number; y: number };
/** Rating line with an optional target line, and the target's deadline as a day number like the points. */
export function LineChart({ points, label, target, deadline, range, height = 220, yLabel }: {
  points: Array<{ x: number; y: number; title?: string }>; label: string; target?: number | null; deadline?: number | null;
  /** likely range: widens from the last rating at day `from` to `low`-`high` at day `x` */ range?: { from: number; x: number; low: number; high: number } | null; height?: number; yLabel?: (y: number) => string;
}) {
  const W = 640, H = height, P = { l: 44, r: 14, t: 14, b: 26 };
  if (!points.length) return <p className="text-sm text-muted-foreground">No data yet.</p>;
  const xs = points.map(p => p.x);
  const ys = [...points.map(p => p.y), ...(target ? [target] : []), ...(range ? [range.low, range.high] : [])];
  const x0 = Math.min(...xs), x1 = Math.max(...xs, x0 + 1, ...(deadline ? [deadline] : []), ...(range ? [range.x] : []));
  const y0 = Math.floor((Math.min(...ys) - 50) / 100) * 100, y1 = Math.ceil((Math.max(...ys) + 50) / 100) * 100;
  const sx = (x: number) => P.l + ((x - x0) / (x1 - x0)) * (W - P.l - P.r);
  const sy = (y: number) => P.t + (1 - (y - y0) / Math.max(1, y1 - y0)) * (H - P.t - P.b);
  const path = (pts: Point[]) => pts.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ");
  const ticks = Array.from({ length: 5 }, (_, i) => Math.round(y0 + ((y1 - y0) * i) / 4));
  return <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label}>
    {ticks.map(t => <g key={t}><line x1={P.l} x2={W - P.r} y1={sy(t)} y2={sy(t)} stroke="hsl(var(--foreground))" strokeOpacity="0.12" />
      <text x={P.l - 6} y={sy(t) + 4} textAnchor="end" className="fill-muted-foreground font-mono text-[10px]">{yLabel ? yLabel(t) : t}</text></g>)}
    {range && <g><path d={`M${sx(range.from)},${sy(points[points.length - 1].y)}L${sx(range.x)},${sy(range.high)}L${sx(range.x)},${sy(range.low)}Z`} fill="#FBBF24" fillOpacity="0.55" stroke="hsl(var(--foreground))" strokeWidth="1.5" strokeLinejoin="round" />
      <text x={sx(range.x) - 4} y={sy(range.high) - 5} textAnchor="end" className="fill-foreground font-mono text-[11px] font-bold">{range.high}</text>
      <text x={sx(range.x) - 4} y={sy(range.low) + 13} textAnchor="end" className="fill-foreground font-mono text-[11px] font-bold">{range.low}</text></g>}
    {target && <g><line x1={P.l} x2={W - P.r} y1={sy(target)} y2={sy(target)} stroke="var(--error-text)" strokeWidth="2" strokeDasharray="6 5" />
      <text x={P.l + 4} y={sy(target) - 5} className="fill-[var(--error-text)] font-mono text-[11px] font-bold">TARGET {target}</text></g>}
    {deadline && deadline >= x0 && <g><line x1={sx(deadline)} x2={sx(deadline)} y1={P.t} y2={H - P.b} stroke="var(--error-text)" strokeWidth="2" strokeDasharray="2 4" />
      <text x={sx(deadline)} y={H - 8} textAnchor="end" className="fill-[var(--error-text)] font-mono text-[11px] font-bold">DEADLINE</text></g>}
    <path d={path(points)} fill="none" stroke="hsl(var(--foreground))" strokeWidth="3" strokeLinejoin="round" />
    {points.map((p, i) => <circle key={i} cx={sx(p.x)} cy={sy(p.y)} r={i === points.length - 1 ? 5 : 2.5} fill={i === points.length - 1 ? "hsl(var(--primary))" : "hsl(var(--foreground))"}
      stroke="hsl(var(--foreground))" strokeWidth="1.5">{p.title && <title>{p.title}</title>}</circle>)}
  </svg>;
}

/** Vertical bars, e.g. problems per day or solves per rating band. */
export function Bars({ data, label, height = 140, color = "hsl(var(--primary))", every = 1 }: { data: Array<{ label: string; value: number; title?: string }>; label: string; height?: number; color?: string; every?: number }) {
  const max = Math.max(1, ...data.map(d => d.value));
  return <div role="img" aria-label={label} className="space-y-1">
    <div className="flex items-end gap-[3px] border-b-2 border-foreground" style={{ height }}>
      {data.map(d => <div key={d.label} className="flex-1" title={d.title ?? `${d.label}: ${d.value}`}>
        <div className="border-2 border-b-0 border-foreground" style={{ height: d.value ? `${Math.max(6, (d.value / max) * (height - 4))}px` : 0, background: color }} />
      </div>)}
    </div>
    <div className="flex gap-[3px] font-mono text-[10px] text-muted-foreground" aria-hidden="true">
      {data.map((d, i) => <span key={d.label} className="flex-1 overflow-hidden text-center">{i % every === 0 ? d.label : ""}</span>)}
    </div>
  </div>;
}

/** Horizontal meter rows: label, filled bar, value. */
export function Meters({ rows, label }: { rows: Array<{ label: string; value: number; max: number; text: string; color?: string }>; label: string }) {
  return <ul className="space-y-2.5" aria-label={label}>{rows.map(r => <li key={r.label} className="space-y-1">
    <div className="flex items-baseline justify-between gap-2 text-sm"><span className="truncate font-semibold">{r.label}</span><span className="shrink-0 font-mono text-xs">{r.text}</span></div>
    <div className="h-3 border-2 border-foreground bg-card"><div className="h-full" style={{ width: `${Math.max(2, Math.min(100, (r.value / Math.max(1, r.max)) * 100))}%`, background: r.color ?? "#FBBF24" }} /></div>
  </li>)}</ul>;
}

export function Stat({ value, label, tone }: { value: ReactNode; label: string; tone?: string }) {
  return <div className="border-[3px] border-foreground bg-card p-4 shadow-hard">
    <p className="font-mono text-3xl font-bold leading-none sm:text-4xl" style={tone ? { color: tone } : undefined}>{value}</p>
    <p className="mt-2 font-mono text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
  </div>;
}

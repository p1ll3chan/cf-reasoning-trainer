// S3 dashboard banner: a small pixel-art crew (three coders hopping in turn, a streak flame and stars)
// with a power quote that types itself out and changes every few seconds. Pure SVG + CSS, no assets.
// Respects prefers-reduced-motion: the scene holds still and the quote appears whole.
import { useEffect, useState } from "react";

export const POWER_QUOTES = [
  "The right way of consistency is together.",
  "One problem a day beats ten on Sunday.",
  "Wrong answer is just data. Submit again.",
  "Streaks are built on the days you don't feel like it.",
  "Read it twice, think once more, then code.",
  "Every red coder was once grey.",
  "Upsolve today what beat you yesterday.",
  "We climb faster as a team.",
];

// 12x12 pixel sprites: "." empty, "k" ink, "p" accent, "s" skin, "w" white, "a" amber, "o" orange, "y" yellow.
const CODER = [
  "....kkkk....",
  "...kkkkkk...",
  "...kssssk...",
  "...kskssk...",
  "...kssssk...",
  "....kkkk....",
  "..pppppppp..",
  ".p.pppppp.p.",
  ".s.pppppp.s.",
  "...kk..kk...",
  "...kk..kk...",
  "..kkk..kkk..",
];
const FLAME_A = ["....o.......", "....oo......", "...ooo..o...", "...oaoo.o...", "..ooaaooo...", "..oaayaoo...", "..oayyyao...", "..oayyyao...", "...oayao....", "....ooo.....", "............", "............"];
const FLAME_B = [".......o....", "......oo....", "...o..ooo...", "...o.ooao...", "...ooaaoo...", "...ooayaao..", "...oayyyao..", "...oayyyao..", "....oayao...", ".....ooo....", "............", "............"];
const COLORS: Record<string, string> = { k: "#111111", p: "hsl(var(--primary))", s: "#F5C9A0", w: "#FFFFFF", a: "#FBBF24", o: "#F97316", y: "#FDE68A" };

function Sprite({ rows, x, y, size, className, style }: { rows: string[]; x: number; y: number; size: number; className?: string; style?: React.CSSProperties }) {
  return <g transform={`translate(${x} ${y})`} className={className} style={style}>
    {rows.flatMap((row, r) => [...row].map((ch, c) => ch === "." ? null : <rect key={`${r}-${c}`} x={c * size} y={r * size} width={size} height={size} fill={COLORS[ch]} />))}
  </g>;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => { const m = window.matchMedia?.("(prefers-reduced-motion: reduce)"); if (!m) return; const on = () => setReduced(m.matches); m.addEventListener("change", on); return () => m.removeEventListener("change", on); }, []);
  return reduced;
}

export function PixelQuotes() {
  const reduced = useReducedMotion();
  const [i, setI] = useState(() => new Date().getDate() % POWER_QUOTES.length);
  const [typed, setTyped] = useState(reduced ? POWER_QUOTES[i].length : 0);
  const quote = POWER_QUOTES[i];
  useEffect(() => {
    if (reduced) { setTyped(quote.length); return; }
    setTyped(0);
    const type = setInterval(() => setTyped(n => { if (n >= quote.length) { clearInterval(type); return n; } return n + 1; }), 38);
    return () => clearInterval(type);
  }, [quote, reduced]);
  useEffect(() => { const t = setInterval(() => setI(n => (n + 1) % POWER_QUOTES.length), 9000); return () => clearInterval(t); }, []);
  const px = 4;
  return <section aria-label="Daily motivation" className="pixel-banner relative overflow-hidden border-[3px] border-foreground bg-foreground text-background shadow-hard">
    <div className="flex flex-col items-stretch gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
      <svg viewBox="0 0 220 64" className="pixel-scene h-20 w-full shrink-0 sm:h-24 sm:w-72" role="img" aria-label="Three pixel coders hopping beside a streak flame" shapeRendering="crispEdges">
        {[[18, 6], [70, 18], [140, 10], [196, 24], [110, 4]].map(([x, y], k) => <rect key={k} x={x} y={y} width={3} height={3} fill="#FDE68A" className="pixel-star" style={{ animationDelay: `${k * 0.4}s` }} />)}
        <rect x={0} y={60} width={220} height={4} fill="hsl(var(--primary))" />
        {[0, 1, 2].map(k => <Sprite key={k} rows={CODER} x={12 + k * 52} y={12} size={px} className="pixel-hop" style={{ animationDelay: `${k * 0.22}s` }} />)}
        <Sprite rows={FLAME_A} x={168} y={14} size={px} className="pixel-flame-a" />
        <Sprite rows={FLAME_B} x={168} y={14} size={px} className="pixel-flame-b" />
      </svg>
      <figure className="min-w-0 flex-1 space-y-2">
        <blockquote className="min-h-[3.5rem] font-mono text-base font-bold leading-snug sm:text-lg" aria-live="off">
          <span aria-hidden="true">{quote.slice(0, typed)}</span><span className="sr-only">{quote}</span>
          <span className="pixel-caret ml-0.5 inline-block h-[1em] w-[0.55em] translate-y-[0.15em] bg-primary" aria-hidden="true" />
        </blockquote>
        <figcaption className="flex items-center gap-2 font-mono text-[11px] uppercase text-background/70">
          <span>// let's go cpteam</span>
          <button type="button" onClick={() => setI(n => (n + 1) % POWER_QUOTES.length)} className="ml-auto border-2 border-background px-2 py-0.5 font-bold text-background hover:bg-background hover:text-foreground">Next quote</button>
        </figcaption>
      </figure>
    </div>
  </section>;
}

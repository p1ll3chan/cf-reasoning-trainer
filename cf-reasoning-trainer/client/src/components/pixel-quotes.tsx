// S3 dashboard banner: a small pixel-art crew (three coders hopping in turn beside a streak flame, under the stars) with a
// power quote that types itself out and changes every few seconds. "Next quote" makes the whole crew cheer. Pure SVG + CSS.
// Holds still for prefers-reduced-motion, unless the reader presses Play; that choice is kept in this browser.
import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";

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

// 12x12 pixel sprites: "." empty, "h" hair, "e" eye, "p" accent, "s" skin, "j" jeans, "a" amber, "o" orange, "y" yellow.
const HEAD = ["....hhhh....", "...hhhhhh...", "...hssssh...", "...hesseh..."];
const LEGS = ["...jj..jj...", "...jj..jj...", "..jjj..jjj.."];
const ARMS_DOWN = [...HEAD, "...hssssh...", "....ssss....", "..pppppppp..", ".p.pppppp.p.", ".s.pppppp.s.", ...LEGS];
const ARMS_UP = [...HEAD, ".s.hssssh.s.", ".p..ssss..p.", ".pppppppppp.", "...pppppp...", "...pppppp...", ...LEGS];
const HAIR = ["#B45309", "#FDE68A", "#C4B5FD"];
const FLAME_A = ["....o.......", "....oo......", "...ooo..o...", "...oaoo.o...", "..ooaaooo...", "..oaayaoo...", "..oayyyao...", "..oayyyao...", "...oayao....", "....ooo.....", "............", "............"];
const FLAME_B = [".......o....", "......oo....", "...o..ooo...", "...o.ooao...", "...ooaaoo...", "...ooayaao..", "...oayyyao..", "...oayyyao..", "....oayao...", ".....ooo....", "............", "............"];
const COLORS: Record<string, string> = { e: "#111111", j: "#7DD3FC", p: "hsl(var(--primary))", s: "#F5C9A0", a: "#FBBF24", o: "#F97316", y: "#FDE68A" };

function Sprite({ rows, className, hair }: { rows: string[]; className?: string; hair?: string }) {
  return <g className={className}>
    {rows.flatMap((row, r) => [...row].map((ch, c) => ch === "." ? null : <rect key={`${r}-${c}`} x={c * PX} y={r * PX} width={PX} height={PX} fill={ch === "h" ? hair : COLORS[ch]} />))}
  </g>;
}
const PX = 4;

/** The outer group holds the place and the inner one moves: a CSS transform replaces the transform attribute on the same element. */
function Coder({ k }: { k: number }) {
  return <g transform={`translate(${12 + k * 52} 12)`} style={{ "--turn": `${k * 0.25}s` } as React.CSSProperties}>
    <g className="pixel-hop">
      <Sprite rows={ARMS_DOWN} hair={HAIR[k]} className="pixel-arms-down" />
      <Sprite rows={ARMS_UP} hair={HAIR[k]} className="pixel-arms-up" />
      <g className="pixel-eyelids" fill={COLORS.s}><rect x={4 * PX} y={3 * PX} width={PX} height={PX} /><rect x={7 * PX} y={3 * PX} width={PX} height={PX} /></g>
    </g>
  </g>;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => { const m = window.matchMedia?.("(prefers-reduced-motion: reduce)"); if (!m) return; const on = () => setReduced(m.matches); m.addEventListener("change", on); return () => m.removeEventListener("change", on); }, []);
  return reduced;
}

const MOTION_KEY = "pixel-motion";
function savedMotion(): boolean | null {
  try { const v = window.localStorage.getItem(MOTION_KEY); return v === null ? null : v === "on"; } catch { return null; }
}

export function PixelQuotes() {
  const reduced = useReducedMotion();
  const [chosen, setChosen] = useState(savedMotion);
  const playing = chosen ?? !reduced;
  const [i, setI] = useState(() => new Date().getDate() % POWER_QUOTES.length);
  const [typed, setTyped] = useState(playing ? 0 : POWER_QUOTES[i].length);
  const [cheering, setCheering] = useState(false);
  const quote = POWER_QUOTES[i];
  const next = () => setI(n => (n + 1) % POWER_QUOTES.length);
  const toggle = () => {
    setChosen(!playing);
    try { window.localStorage.setItem(MOTION_KEY, playing ? "off" : "on"); } catch { /* storage is blocked: lasts until the page closes */ }
  };
  useEffect(() => {
    if (!playing) { setTyped(quote.length); return; }
    setTyped(0);
    const type = setInterval(() => setTyped(n => { if (n >= quote.length) { clearInterval(type); return n; } return n + 1; }), 38);
    const change = setTimeout(next, 9000);
    return () => { clearInterval(type); clearTimeout(change); };
  }, [quote, playing]);
  useEffect(() => { if (!cheering) return; const t = setTimeout(() => setCheering(false), 1200); return () => clearTimeout(t); }, [cheering]);
  return <section aria-label="Daily motivation" className={`ink-panel relative overflow-hidden border-[3px] border-foreground bg-foreground text-background shadow-hard ${playing ? "pixel-play" : ""} ${cheering ? "pixel-cheer" : ""}`}>
    <div className="flex flex-col items-stretch gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
      <svg viewBox="0 0 220 64" className="h-20 w-full shrink-0 sm:h-24 sm:w-72" role="img" aria-label="Three pixel coders beside a streak flame" shapeRendering="crispEdges">
        {[[18, 6], [70, 18], [140, 10], [196, 24], [110, 4]].map(([x, y], k) => <rect key={k} x={x} y={y} width={3} height={3} fill="#FDE68A" className="pixel-star" style={{ animationDelay: `${k * 0.4}s` }} />)}
        <g className="pixel-shooting" fill="#FDE68A"><rect x={0} y={0} width={3} height={3} /><rect x={-4} y={-2} width={3} height={2} opacity={0.6} /><rect x={-8} y={-4} width={3} height={2} opacity={0.3} /></g>
        <rect x={0} y={60} width={220} height={4} fill="hsl(var(--primary))" />
        {[0, 1, 2].map(k => <Coder key={k} k={k} />)}
        <g transform="translate(168 14)"><g className="pixel-fire">
          <Sprite rows={FLAME_A} className="pixel-flame-a" />
          <Sprite rows={FLAME_B} className="pixel-flame-b" />
        </g></g>
        {[178, 190, 198].map((x, k) => <rect key={x} x={x} y={24} width={3} height={3} fill={k === 1 ? COLORS.a : COLORS.o} className="pixel-ember" style={{ animationDelay: `${k * 0.7}s` }} />)}
      </svg>
      <figure className="min-w-0 flex-1 space-y-2">
        <blockquote className="min-h-[3.5rem] font-mono text-base font-bold leading-snug sm:text-lg" aria-live="off">
          <span aria-hidden="true">{quote.slice(0, typed)}</span><span className="sr-only">{quote}</span>
          <span className="pixel-caret ml-0.5 inline-block h-[1em] w-[0.55em] translate-y-[0.15em] bg-primary" aria-hidden="true" />
        </blockquote>
        <figcaption className="flex items-center gap-2 font-mono text-[11px] uppercase text-background/70">
          <span>// mycpteam</span>
          <button type="button" onClick={toggle} className="ml-auto inline-flex min-h-11 items-center gap-1.5 border-2 border-background px-3 font-bold text-background hover:bg-background hover:text-foreground">
            {playing ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}{playing ? "Pause" : "Play"}<span className="sr-only"> animation</span></button>
          <button type="button" onClick={() => { next(); setCheering(true); }} className="min-h-11 border-2 border-background px-3 font-bold text-background hover:bg-background hover:text-foreground">Next quote</button>
        </figcaption>
      </figure>
    </div>
  </section>;
}

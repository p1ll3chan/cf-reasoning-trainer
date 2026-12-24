// League shields and badges (club leaderboard and the student's own Home). Drawn as flat SVG, always named in text too.
import { CalendarCheck, CalendarDays, Compass, Flame, Globe, Lock, type LucideIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { BADGES, LEAGUES, POINTS, earnedBadges, nextBadge, rankFor, statsScore, type Badge, type BadgeId, type League, type LeagueId, type PracticeStats, type Rank } from "@shared/leagues";

// One emblem per league, on a 24x24 grid in the middle of the shield. It gains points as the leagues go up.
const EMBLEM: Record<LeagueId, string> = {
  bronze: "M12 6 L18 16 H6 Z",
  silver: "M12 5 L19 12 L12 19 L5 12 Z",
  gold: "M12 4 L14.4 9.3 L20 9.9 L15.8 13.7 L17 19.3 L12 16.4 L7 19.3 L8.2 13.7 L4 9.9 L9.6 9.3 Z",
  platinum: "M12 4 L19 8 V16 L12 20 L5 16 V8 Z",
  diamond: "M7 5 H17 L21 10 L12 20 L3 10 Z",
  crown: "M4 18 V7 L8.5 11 L12 5 L15.5 11 L20 7 V18 Z",
  champion: "M6 4 H18 V9 A6 6 0 0 1 13.5 14.8 V17 H17 V20 H7 V17 H10.5 V14.8 A6 6 0 0 1 6 9 Z M2 5 H5 V10 H2 Z M19 5 H22 V10 H19 Z",
};
/** Decorative: the caller writes the league's name next to it. The pips below the emblem count the division: one for III, three for I. */
export function Shield({ league, division = null, className = "h-11 w-10", locked = false }: { league: League; division?: Rank["division"]; className?: string; locked?: boolean }) {
  const pips = division ? { III: 1, II: 2, I: 3 }[division] : 0;
  return <svg viewBox="0 0 40 46" className={`shrink-0 ${className}`} aria-hidden="true">
    <path d="M2 2 H38 V28 L20 44 L2 28 Z" fill={locked ? "hsl(var(--background))" : league.color} stroke="hsl(var(--foreground))" strokeWidth="3" strokeLinejoin="miter" />
    <g transform="translate(8 4)"><path d={EMBLEM[league.id]} fill={locked ? "none" : "#111111"} stroke={locked ? "hsl(var(--foreground))" : "none"} strokeWidth="1.5" /></g>
    {Array.from({ length: pips }, (_, i) => <rect key={i} x={20 - (pips * 6 - 2) / 2 + i * 6} y="31" width="4" height="4" fill="#111111" />)}
  </svg>;
}

const ICON: Record<BadgeId, LucideIcon> = { "streak-7": Flame, "streak-30": Flame, "streak-100": Flame, regular: CalendarDays, always: CalendarCheck, explorer: Compass, "all-rounder": Globe };
export function BadgeMark({ badge }: { badge: Badge }) {
  const Icon = ICON[badge.id];
  return <span title={`${badge.name}: ${badge.how}`} className="inline-flex items-center gap-1 border-2 border-foreground bg-card px-1 py-0.5 font-mono text-[11px] font-bold uppercase text-foreground"><Icon className="h-3 w-3" aria-hidden="true" />{badge.name}</span>;
}

function Bar({ rank }: { rank: Rank }) {
  return <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(rank.progress * 100)} aria-label={rank.next ? `Progress to ${rank.next.label}` : "Top league"} className="h-4 border-2 border-foreground bg-background">
    <div className="h-full" style={{ width: `${Math.max(2, rank.progress * 100)}%`, backgroundColor: rank.league.color }} /></div>;
}
/** A person's own league, how far the next step is, and their badges. */
export function MyLeague({ stats }: { stats: PracticeStats | undefined }) {
  if (!stats) return <Skeleton className="h-28" />;
  const rank = rankFor(statsScore(stats)), earned = earnedBadges(stats), next = nextBadge(stats);
  return <div className="space-y-4">
    <div className="flex items-center gap-4"><Shield league={rank?.league ?? LEAGUES[0]} division={rank?.division} locked={!rank} className="h-20 w-[4.4rem]" />
      <div className="min-w-0 flex-1 space-y-1.5"><p className="font-display text-2xl font-extrabold uppercase leading-none sm:text-3xl">{rank?.label ?? "No league yet"}</p>
        {rank ? <><Bar rank={rank} /><p className="font-mono text-xs">{rank.next ? `${rank.score} points · ${rank.next.at - rank.score} to ${rank.next.label}` : `${rank.score} points · top league`}</p></>
          : <p className="text-sm">Solve one problem or tick one sheet item to enter {LEAGUES[0].name}.</p>}</div></div>
    <ul aria-label="Badges" className="flex flex-wrap gap-2">{earned.map(b => <li key={b.id}><BadgeMark badge={b} /></li>)}
      {next && <li className="inline-flex items-center gap-1 border-2 border-dashed border-foreground px-1 py-0.5 font-mono text-[11px]"><Lock className="h-3 w-3" aria-hidden="true" /><span><strong className="uppercase">{next.name}</strong> {next.have}/{next.goal} · {next.how}</span></li>}</ul>
  </div>;
}

export function LeagueRules() {
  return <details className="text-sm"><summary className="flex min-h-11 cursor-pointer items-center font-semibold underline decoration-primary decoration-2 underline-offset-4">How leagues work</summary>
    <div className="space-y-3 pt-1">
      <p>You get {POINTS.day} points for each day you practised in the last 30, {POINTS.streakDay} for each day of your current streak and {POINTS.topic} for each topic you solved. Your Codeforces rating doesn't count.</p>
      <p>Leagues follow your last 30 days, so you can move down after a break and climb back by practising. Bronze to Crown have three steps: III, II, then I.</p>
      <ul className="grid gap-x-4 gap-y-1.5 [grid-template-columns:repeat(auto-fill,minmax(9.5rem,1fr))]">{LEAGUES.map(l => <li key={l.id} className="flex items-center gap-2"><Shield league={l} className="h-8 w-7" /><span><strong>{l.name}</strong> <span className="font-mono text-xs">from {l.from}</span></span></li>)}</ul>
      <ul aria-label="All badges" className="space-y-1.5">{BADGES.map(b => <li key={b.id} className="flex flex-wrap items-center gap-2"><BadgeMark badge={b} /><span>{b.how}</span></li>)}</ul>
    </div></details>;
}

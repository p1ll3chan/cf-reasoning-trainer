// "Am I on track?" at the top of Progress: the answer, whether it is improving, then what to do next.
// The estimate describes similar Codeforces users, so nothing here says that more practice will change it.
import { useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Block } from "@/components/home-sections";
import { getJson, send, shortDate } from "@/lib/clubs";
import { oddsText, periodText } from "@/lib/goal-odds";
import { topicNote, useSkillProfile } from "@/lib/player";
import { tenths, trackStatus, type GoalTrack, type TrackStatus } from "@shared/progress";
import { SET_LEVELS, setRange, type SetLevel } from "@shared/practice";

export function useGoalTrack(userId: number) {
  return useQuery({ queryKey: ["/api/training/track", userId], staleTime: 0, queryFn: ({ signal }) => getJson<GoalTrack | null>("/api/training/track", signal) });
}

const ANSWER: Record<TrackStatus, { title: string; tone: string }> = {
  on_track: { title: "On track", tone: "bg-success text-[#111111]" }, reached: { title: "Target reached", tone: "bg-success text-[#111111]" },
  stretch: { title: "Possible, but a stretch", tone: "bg-highlight text-[#111111]" }, unlikely: { title: "Unlikely by this date", tone: "bg-card" },
  too_far: { title: "Too far to estimate", tone: "bg-card" }, past: { title: "Your deadline has passed", tone: "bg-card" }, unknown: { title: "No estimate yet", tone: "bg-card" },
};
const change = (track: GoalTrack) => {
  if (!track.start || track.odds.status !== "ok") return null;
  const before = tenths(track.start.chance), after = tenths(track.odds.chance);
  return `${oddsText(track.start.chance)} when you set this goal, ${after === before ? "and the same now" : `${oddsText(track.odds.chance).toLowerCase()} now`}.`;
};

/** Pure, so the landing page can show the same panel with sample data. */
export function TrackAnswer({ track, sample = false }: { track: GoalTrack; sample?: boolean }) {
  const status = trackStatus(track.odds), answer = ANSWER[status], o = track.odds, trend = change(track);
  const link = (text: string) => sample ? null : <Link href="/settings" className="inline-flex min-h-11 items-center font-bold underline decoration-2 underline-offset-4">{text}</Link>;
  return <section aria-label="Are you on track" className={`space-y-4 border-[3px] border-foreground p-5 shadow-hard-lg sm:p-7 ${answer.tone}`}>
    <p className="font-mono text-xs font-bold uppercase tracking-wide">{track.target} by {shortDate(track.deadline)}</p>
    <h2 className="font-display text-3xl font-extrabold uppercase leading-none sm:text-5xl">{answer.title}</h2>
    {o.status === "ok" ? <>
      <div className="flex max-w-md gap-1" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <span key={i} className={`h-6 flex-1 border-2 border-current ${i < tenths(o.chance) ? "bg-current" : ""}`} />)}</div>
      <p className="max-w-2xl text-lg"><strong>{oddsText(o.chance)}</strong> Codeforces users rated about {o.rating}, who compete about as often as you, reached {o.target} within {periodText(o.days)}.</p>
      {trend && <p className="font-semibold">{trend}</p>}
      {status === "unlikely" && <Suggestions track={track} />}
      <p className="max-w-2xl text-xs">Based on past contests. It doesn't know how much you practise, and it isn't a promise.{o.capped && " Your date is later than the six months it covers."}</p>
    </> : <p className="max-w-2xl text-lg">{status === "reached" ? `You're at ${track.target} or above. Time for a new target.` : status === "past" ? "Pick a new date to see where you stand."
        : status === "too_far" ? "This target is more than 800 points above your rating. A closer one gives you something to aim at now."
        : o.status === "unrated" ? "After your first rated contest, you'll see here how often people like you reach this target." : "This needs a rated contest from the last six months. Enter one and your answer appears here."}</p>}
    {status === "too_far" && <Suggestions track={track} />}
    {status !== "on_track" && status !== "unknown" && link(status === "reached" ? "Raise your target" : "Change your goal")}
  </section>;
}
function Suggestions({ track }: { track: GoalTrack }) {
  if (!track.closer && !track.later) return null;
  return <div className="max-w-2xl border-2 border-dashed border-foreground p-3 text-sm"><p className="font-bold">Goals more people like you reached</p><ul className="mt-1 space-y-1">
    {track.closer && <li><strong className="font-mono">{track.closer.target}</strong> by the same date: {oddsText(track.closer.chance).toLowerCase()}</li>}
    {track.later && <li><strong className="font-mono">{track.target}</strong> by {shortDate(track.later.deadline)}: {oddsText(track.later.chance).toLowerCase()}</li>}</ul></div>;
}

function PracticeSet({ tag, skill, level }: { tag: string; skill: number; level: SetLevel }) {
  const [, navigate] = useLocation(); const client = useQueryClient();
  const { low, high } = setRange(skill, level);
  const make = useMutation({ mutationFn: () => send<{ id: number }>("POST", "/api/practice/focus-sets", { tags: [tag], count: 10, low, high }),
    onSuccess: async set => { await client.invalidateQueries({ queryKey: ["/api/sheets"] }); navigate(`/sheets/${set.id}`); } });
  return <div className="shrink-0 text-right"><Button size="sm" variant="outline" className="min-h-11" disabled={make.isPending} onClick={() => make.mutate()} aria-label={`Get 10 ${tag} problems rated ${low} to ${high}`}>{make.isPending ? "Making…" : "Get 10 problems"}</Button>
    <p className="mt-1 font-mono text-xs text-muted-foreground">{low === high ? `rated ${low}` : `rated ${low}-${high}`}</p>
    {make.isError && <p role="alert" className="mt-1 max-w-48 text-xs text-destructive">{(make.error as Error).message}</p>}</div>;
}

export function NextSteps({ userId, track }: { userId: number; track: GoalTrack }) {
  const skill = useSkillProfile(userId), d = track.days; const [level, setLevel] = useState<SetLevel>("stretch");
  const row = "grid grid-cols-[5.5rem_1fr] items-center gap-3 py-3";
  return <div className="grid items-start gap-6 lg:grid-cols-2">
    <Block title="Your effort"><div className="divide-y-2 divide-foreground border-y-2 border-foreground">
      <div className={row}><p className="font-mono text-3xl font-bold">{d.kept}/{d.planned}</p><p><strong className="block">planned days practised</strong>
        <span className="text-sm text-muted-foreground">since {shortDate(d.since)}{d.extra ? `, plus ${d.extra} extra day${d.extra === 1 ? "" : "s"}` : ""}</span></p></div>
      <div className={row}><p className="font-mono text-3xl font-bold">{track.contests30}</p><p><strong className="block">rated contest{track.contests30 === 1 ? "" : "s"} in 30 days</strong>
        <span className="text-sm text-muted-foreground">{track.contests30 ? "Your rating only moves in these." : "Your rating can't move without one."} <Link href="/dashboard" className="text-primary">Upcoming contests</Link></span></p></div>
    </div></Block>
    <Block title="Work on next" failed={skill.isError} retry={() => void skill.refetch()}>
      {skill.isLoading ? <Skeleton className="h-32" /> : !skill.data?.weakest.length ? <p className="text-sm text-muted-foreground">Solve a few problems on different topics and your weakest ones show up here.</p>
        : <><div role="group" aria-label="Difficulty" className="flex flex-wrap gap-2">{SET_LEVELS.map(l => <button key={l.id} type="button" aria-pressed={level === l.id} onClick={() => setLevel(l.id)}
            className={`min-h-11 flex-1 border-2 border-foreground px-3 text-xs font-bold uppercase ${level === l.id ? "bg-foreground text-background" : "bg-background"}`}>{l.label}</button>)}</div>
          <ul className="divide-y-2 divide-foreground border-y-2 border-foreground">{skill.data.weakest.map(t => <li key={t.tag} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0"><p className="font-bold">{t.tag}</p><p className="font-mono text-xs text-muted-foreground">{topicNote(t)}</p></div><PracticeSet tag={t.tag} skill={t.skill} level={level} /></li>)}</ul></>}
    </Block>
  </div>;
}

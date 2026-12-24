// T1: how often similar Codeforces users reached this target by this date (docs/TARGET_MODEL_EVAL.md).
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { oddsText, periodText } from "@/lib/goal-odds";
import { apiRequest } from "@/lib/queryClient";
import { goalOddsQuery, type GoalOdds } from "@shared/training";

const NOTES: Record<Exclude<GoalOdds["status"], "ok">, string> = {
  unrated: "After your first rated contest, you'll see here how often people like you reach this target.",
  inactive: "This estimate needs a rated contest from the last six months.",
  reached: "You're already at this rating or above.",
  too_far: "This target is more than 800 points above your rating, further than the estimate covers.",
  past: "Pick a later date to see an estimate.",
};

/** The estimate alone, for a page that brings its own box. */
export function GoalOddsText({ userId, target, deadline }: { userId: number; target: number; deadline: string }) {
  const odds = useQuery<GoalOdds>({ queryKey: ["/api/training/goal-odds", userId, target, deadline], staleTime: 5 * 60_000,
    queryFn: async () => (await apiRequest("GET", `/api/training/goal-odds?target=${target}&deadline=${deadline}`)).json() });
  const d = odds.data;
  if (odds.isError) return <p className="text-sm">Couldn't load this estimate. <button type="button" className="font-semibold underline" onClick={() => void odds.refetch()}>Retry</button></p>;
  if (!d) return <p className="text-sm">Checking how often this target is reached…</p>;
  if (d.status !== "ok") return <p className="text-sm">{NOTES[d.status]}</p>;
  return <><p className="text-lg font-bold">{oddsText(d.chance)} reached it</p>
    <p className="text-sm">Codeforces users rated about {d.rating}, who compete about as often as you, touched {d.target} within {periodText(d.days)}.{d.capped && " Your date is later than that; the estimate covers six months at most."}</p>
    <p className="mt-1 text-xs">Based on past contests. It doesn't know how much you practise.</p></>;
}

/** For the goal form: follows the fields as they change. */
export function GoalOddsPanel({ userId, target, deadline }: { userId: number; target: number; deadline: string }) {
  const [asked, setAsked] = useState({ target, deadline });
  useEffect(() => { const timer = setTimeout(() => setAsked({ target, deadline }), 400); return () => clearTimeout(timer); }, [target, deadline]);
  if (!goalOddsQuery.safeParse(asked).success) return null;
  return <div className="border-[3px] border-foreground bg-highlight p-4" role="status" aria-label="How often this target is reached"><GoalOddsText userId={userId} {...asked} /></div>;
}

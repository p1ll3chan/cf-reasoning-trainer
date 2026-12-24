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

export function GoalOddsPanel({ userId, target, deadline }: { userId: number; target: number; deadline: string }) {
  const [asked, setAsked] = useState({ target, deadline });
  useEffect(() => { const timer = setTimeout(() => setAsked({ target, deadline }), 400); return () => clearTimeout(timer); }, [target, deadline]);
  const valid = goalOddsQuery.safeParse(asked).success;
  const odds = useQuery<GoalOdds>({ queryKey: ["/api/training/goal-odds", userId, asked.target, asked.deadline], enabled: valid, staleTime: 5 * 60_000,
    queryFn: async () => (await apiRequest("GET", `/api/training/goal-odds?target=${asked.target}&deadline=${asked.deadline}`)).json() });
  if (!valid || odds.isError) return null;
  const d = odds.data;
  return <div className="border-[3px] border-foreground bg-highlight p-4" role="status" aria-label="How often this target is reached">
    {!d ? <p className="text-sm">Checking how often this target is reached…</p>
      : d.status !== "ok" ? <p className="text-sm">{NOTES[d.status]}</p>
      : <><p className="text-lg font-bold">{oddsText(d.chance)} reached it</p>
        <p className="text-sm">Codeforces users rated about {d.rating}, who compete about as often as you, touched {d.target} within {periodText(d.days)}.{d.capped && " Your date is later than that; the estimate covers six months at most."}</p>
        <p className="mt-1 text-xs">Based on past contests. It doesn't know how much you practise.</p></>}
  </div>;
}

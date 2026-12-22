// C7 D62: what a club lead sees about the other members. Who practised this week and how much, assignment
// completion and shared-sheet ticks. No ratings, handles, submissions or coach requests (those are for mentors).
import { useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { browserTimeZone } from "@/lib/player";
import { getJson, type Activity, type MyClub } from "@/lib/clubs";

export function ClubActivity({ club }: { club: Pick<MyClub, "id" | "name"> }) {
  const tz = browserTimeZone();
  const q = useQuery({ queryKey: [`/api/clubs/${club.id}/activity`, tz], refetchInterval: 5 * 60_000,
    queryFn: ({ signal }) => getJson<Activity>(`/api/clubs/${club.id}/activity?tz=${encodeURIComponent(tz)}`, signal) });
  return <section aria-labelledby={`activity-${club.id}`} className="space-y-4 border-[3px] border-foreground bg-card p-4 shadow-hard-lg sm:p-6">
    <div><h2 id={`activity-${club.id}`} className="flex items-center gap-2 font-display text-2xl font-extrabold uppercase"><Users className="h-5 w-5" aria-hidden="true" />Club activity</h2>
      <p className="club-sub">{club.name} · this week · you're a club lead</p></div>
    {q.isLoading ? <Skeleton className="h-48" /> : q.isError || !q.data ? <p role="alert" className="text-sm">Couldn't load club activity. <button type="button" className="text-primary underline" onClick={() => void q.refetch()}>Try again</button></p> : <>
      <div className="grid grid-cols-3 gap-3">
        {[[`${q.data.totals.activeThisWeek}/${q.data.totals.students}`, "practised this week"], [String(q.data.totals.solved7), "problems solved"], [String(q.data.totals.students), "members"]].map(([v, l]) =>
          <div key={l} className="border-[3px] border-foreground bg-background p-3 shadow-hard"><p className="font-mono text-3xl font-bold leading-none">{v}</p><p className="mt-2 font-mono text-[11px] font-bold uppercase">{l}</p></div>)}
      </div>
      <div className="overflow-x-auto"><table className="w-full min-w-[32rem] border-collapse text-sm">
        <caption className="sr-only">Members of {club.name}: days practised, problems solved, sheet ticks and assignments this week</caption>
        <thead><tr className="border-b-[3px] border-foreground text-left font-mono text-[11px] uppercase">
          <th scope="col" className="py-2 pr-3">Member</th><th scope="col" className="py-2 pr-3">Days practised</th><th scope="col" className="py-2 pr-3">Solved</th>
          <th scope="col" className="py-2 pr-3">Sheet ticks</th><th scope="col" className="py-2">Assignments done</th></tr></thead>
        <tbody>{q.data.students.map(s => <tr key={s.userId} className="border-b-2 border-foreground/20">
          <th scope="row" className="py-2.5 pr-3 text-left font-semibold">{s.name}{s.lead && <span className="ml-1.5 border-2 border-foreground bg-highlight px-1 font-mono text-[10px] font-bold uppercase">Lead</span>}</th>
          <td className="py-2.5 pr-3"><div className="flex items-center gap-2"><div className="flex gap-0.5" aria-hidden="true">{Array.from({ length: 7 }, (_, i) =>
            <span key={i} className={`h-4 w-2.5 border-2 border-foreground ${i < s.activeDays7 ? "bg-success" : "bg-background"}`} />)}</div><span className="font-mono text-xs">{s.activeDays7}/7</span></div></td>
          <td className="py-2.5 pr-3 font-mono">{s.solved7}</td><td className="py-2.5 pr-3 font-mono">{s.sheetTicks7}</td>
          <td className="py-2.5 font-mono">{s.assignmentsTotal ? `${s.assignmentsDone}/${s.assignmentsTotal}` : "—"}</td>
        </tr>)}</tbody>
      </table></div>
      <p className="font-mono text-[11px] text-muted-foreground">Leads see who's practising, not ratings, handles or submissions. Encourage, don't compare.</p>
    </>}
  </section>;
}

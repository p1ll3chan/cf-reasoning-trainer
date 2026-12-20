import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { CalendarDays, ListChecks } from "lucide-react";
import { PageHeading, StateCard } from "@/components/page-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PracticeWorkspace } from "@/components/workspace";
import { useAuth } from "@/hooks/use-auth";
import { useCatalog } from "@/lib/codeforces";
import { useTrainingOverview } from "@/lib/training";
import { apiRequest } from "@/lib/queryClient";

export default function TodaysTraining() {
  const { user } = useAuth();
  const cache = useQueryClient();
  const training = useTrainingOverview(user!.id);
  const catalog = useCatalog(user!.id);
  const [minutes, setMinutes] = useState(30);
  const invalidate = () => cache.invalidateQueries({ queryKey: ["/api/training/overview", user!.id] });
  const plan = useMutation({ mutationFn: async () => { await apiRequest("POST", "/api/training/plan"); }, onSuccess: invalidate });
  const override = useMutation({ mutationFn: async (input: { minutes: number; kind: "break" | "recovery" | "custom" }) => {
    await apiRequest("PUT", "/api/training/day", { day: training.data!.today!.day, ...input });
  }, onSuccess: invalidate });
  function submitAvailability(event: FormEvent) { event.preventDefault(); override.mutate({ minutes, kind: minutes < (training.data?.goal?.dailyMinutes ?? 60) ? "recovery" : "custom" }); }
  const data = training.data;
  const assignments = data?.today?.assignments.filter(a => !["postponed", "rescheduled"].includes(a.status)) ?? [];
  const firstOpen = assignments.find(a => ["thinking", "implementing", "paused_thinking", "paused_implementing"].includes(a.status)) ?? assignments.find(a => a.status === "pending") ?? assignments[0];
  const [chosen, setChosen] = useState<number | null>(null);
  const selected = assignments.find(a => a.id === chosen) ?? firstOpen;
  const [adjusting, setAdjusting] = useState(false);
  return <div className="space-y-5">
    <PageHeading eyebrow="Daily practice" title="Today's Training" description="Read the problem, think, code, test on the samples and take notes, all in one place." />
    {training.isLoading && <p role="status">Loading today's training…</p>}
    {training.isError && <p role="alert">Unable to load your training plan. <Button variant="outline" onClick={() => void training.refetch()}>Retry</Button></p>}
    {data && !data.goal && <StateCard icon={<CalendarDays className="h-5 w-5" />} title="Set a rating goal first" description="Choose your deadline, preferred days and available minutes in Training Settings."><Link href="/settings" className="text-sm font-semibold text-primary hover:underline">Open Training Settings</Link></StateCard>}
    {data?.goal && !data.profile && <StateCard icon={<CalendarDays className="h-5 w-5" />} title="Connect Codeforces history" description="The planner needs your current public rating and attempts before it can select problems."><Link href="/settings" className="text-sm font-semibold text-primary hover:underline">Connect a handle</Link></StateCard>}
    {data?.goal && data.today && <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-[3px] border-foreground bg-card px-4 py-3 shadow-hard">
        <p className="font-mono text-sm"><strong>{data.today.day}</strong> · {data.today.capacityMinutes} min available · {data.today.reservedMinutes} planned · {data.today.recordedTodayMinutes} done · band {data.today.band}</p>
        <div className="ml-auto flex flex-wrap gap-2">
          {data.profile && <Button size="sm" disabled={plan.isPending} onClick={() => plan.mutate()}>{plan.isPending ? "Planning…" : data.today.generated ? "Recheck plan" : "Build today's plan"}</Button>}
          <Button size="sm" variant="outline" aria-expanded={adjusting} onClick={() => setAdjusting(v => !v)}>Adjust today</Button>
        </div>
        {plan.isError && <p role="alert" className="basis-full text-sm text-destructive">{plan.error.message}</p>}
        {data.today.overCapacity && <p role="alert" className="basis-full text-sm text-destructive">Today's recorded or already-started work exceeds the new availability. No additional tasks will be scheduled.</p>}
        {adjusting && <div className="basis-full space-y-3 border-t-2 border-foreground pt-3">
          <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={override.isPending} onClick={() => override.mutate({ minutes: 0, kind: "break" })}>Take a break</Button>
            <Button variant="outline" size="sm" disabled={override.isPending} onClick={() => override.mutate({ minutes: Math.min(30, data.goal!.dailyMinutes), kind: "recovery" })}>Recovery day</Button></div>
          <form onSubmit={submitAvailability} className="flex flex-wrap items-end gap-2"><div className="space-y-1"><Label htmlFor="today-minutes">Available minutes today</Label><Input id="today-minutes" type="number" min={0} max={600} value={minutes} onChange={event => setMinutes(Number(event.target.value))} /></div><Button type="submit" size="sm" disabled={override.isPending || minutes < 0 || minutes > 600}>Set availability</Button></form>
          {data.today.override && <p className="text-sm">Today's override: {data.today.override.kind} ({data.today.override.minutes} min).</p>}
          {override.isError && <p role="alert" className="text-sm text-destructive">{override.error.message}</p>}
        </div>}
      </div>
      {data.today.capacityMinutes === 0 && <StateCard icon={<CalendarDays className="h-5 w-5" />} title="Rest day" description="No essential work is scheduled. Set available minutes under Adjust today if you choose to train." />}
      {data.today.generated && data.today.capacityMinutes > 0 && assignments.length === 0 && <StateCard icon={<ListChecks className="h-5 w-5" />} title="No eligible assignment today" description={`The catalog may have no fresh unsolved problem in your current band, or today's workload was completed or postponed.${catalog.data ? ` ${catalog.data.eligible} rated problems are in the catalog.` : ""}`} />}
      {assignments.length > 0 && selected && <>
        <nav aria-label="Ordered daily assignments" className="flex gap-2 overflow-x-auto pb-1">
          {assignments.map((a, i) => { const on = a.id === selected.id; const done = a.status === "completed";
            return <button key={a.id} type="button" aria-current={on ? "true" : undefined} onClick={() => setChosen(a.id)}
              className={`press min-w-48 shrink-0 border-[3px] border-foreground px-3 py-2 text-left ${on ? "bg-primary shadow-hard" : done ? "bg-success" : "bg-card"}`}>
              <span className="block font-mono text-[10px] font-bold uppercase">#{i + 1} · {a.purpose} · {a.rating}</span>
              <span className="block truncate font-semibold">{a.name}</span>
              <span className="block font-mono text-[10px] uppercase">{done ? (a.outcome ?? "done") : a.status.replace("_", " ")} · {a.plannedMinutes} min</span></button>; })}
        </nav>
        {selected.reason && <p className="text-sm"><strong>Why this problem:</strong> {selected.reason}</p>}
        <PracticeWorkspace key={selected.id} problemKey={selected.problemKey} assignment={selected} userId={user!.id} serverNow={data.serverNow} />
      </>}
    </>}
  </div>;
}

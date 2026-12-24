// C6: learning resources for the whole club or one student, on the mentor home. Rule picks are free;
// "Rank with AI" asks the server's OpenRouter step to order and explain them (catalog entries only).
import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, CalendarClock, ExternalLink, Sparkles } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/queryClient";
import { getJson } from "@/lib/clubs";
import type { Resource } from "@shared/resources";

type Pick = { id: string; reason: string };
export type ClubRecommendations = {
  scope: "student" | "club"; studentId: number | null; level: string; rating: number | null; window: number;
  focus: Array<{ tag: string; tried: number; solved: number; reason: string }>;
  picks: Pick[]; practice: Array<{ tag: string; from: number; to: number; url: string }>;
  contests: Array<{ id: number; name: string; startAt: string; url: string }>;
  resources: Record<string, Resource>;
  ai: { summary: string; picks: Pick[]; model: string; createdAt: string; cached: boolean } | null;
  aiAvailable: boolean; aiOffReason: string | null;
};

const KIND: Record<string, string> = { book: "Book", guide: "Guide", course: "Course", practice: "Practice set", video: "Videos", visualizer: "Visualiser" };
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function PickCard({ r, reason }: { r: Resource; reason: string }) {
  return <li className="border-[3px] border-foreground bg-card p-3 shadow-hard">
    <div className="flex items-start justify-between gap-2">
      <a href={r.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline-offset-4 hover:underline">{r.title}<ExternalLink className="ml-1 inline h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a>
      <span className="shrink-0 border-2 border-foreground bg-background px-1.5 font-mono text-[10px] font-bold uppercase">{KIND[r.kind] ?? r.kind}{r.free ? " · free" : ""}</span>
    </div>
    <p className="font-mono text-[11px] text-muted-foreground">{r.by}</p>
    <p className="mt-1.5 text-sm">{reason}</p>
  </li>;
}

/** With `fixedStudent` (the student profile page) the selector is hidden and the panel is about that student. */
export function ClubResources({ clubId, students, fixedStudent }: { clubId: number; students: Array<{ userId: number; name: string }>; fixedStudent?: number }) {
  const [chosen, setStudent] = useState<number | null>(null);
  const student = fixedStudent ?? chosen;
  const qc = useQueryClient();
  const key = [`/api/clubs/${clubId}/resources`, student];
  const q = useQuery({ queryKey: key,
    queryFn: ({ signal }) => getJson<ClubRecommendations>(`/api/clubs/${clubId}/resources${student === null ? "" : `?student=${student}`}`, signal) });
  const rank = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/clubs/${clubId}/resources/rank`, { student })).json() as Promise<ClubRecommendations>,
    onSuccess: data => qc.setQueryData(key, data),
  });
  const d = q.data, who = student === null ? "the club" : students.find(s => s.userId === student)?.name ?? "this student";
  const shown = d?.ai ? d.ai.picks : d?.picks ?? [];

  return <section aria-labelledby={`resources-${clubId}`} className="space-y-3 border-t-[3px] border-foreground pt-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h3 id={`resources-${clubId}`} className="flex items-center gap-2 font-display text-xl font-extrabold uppercase"><BookOpen className="h-5 w-5" aria-hidden="true" />Resources</h3>
        <p className="club-sub">what to study next, from Codeforces results</p></div>
      {fixedStudent === undefined && <label className="flex items-center gap-2 text-sm font-semibold">For
        <select value={student ?? ""} onChange={e => { rank.reset(); setStudent(e.target.value ? Number(e.target.value) : null); }}
          className="h-10 border-[3px] border-foreground bg-background px-2 font-semibold">
          <option value="">Whole club</option>
          {students.map(s => <option key={s.userId} value={s.userId}>{s.name}</option>)}
        </select></label>}
    </div>

    {q.isLoading ? <Skeleton className="h-40" /> : q.isError || !d ? <p role="alert" className="text-sm">Couldn't load resources. <button type="button" className="text-primary underline" onClick={() => void q.refetch()}>Try again</button></p> : <>
      {d.focus.length > 0 && <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] font-bold uppercase">Focus for {who}</span>
        {d.focus.map(f => <span key={f.tag} className="border-2 border-foreground bg-highlight px-2 py-0.5 text-sm font-semibold">{f.tag}
          <span className="ml-1 font-mono text-[11px] font-normal">{f.tried ? `${f.solved}/${f.tried} solved` : "not practised yet"}</span></span>)}
      </div>}

      {d.ai && <div className="border-[3px] border-foreground bg-primary/15 p-3">
        <p className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase"><Sparkles className="h-3.5 w-3.5" aria-hidden="true" />AI summary</p>
        <p className="mt-1 text-sm">{d.ai.summary}</p>
      </div>}

      {shown.length ? <ul className="grid gap-3 md:grid-cols-2">{shown.map(p => d.resources[p.id] && <PickCard key={p.id} r={d.resources[p.id]} reason={p.reason} />)}</ul>
        : <p className="text-sm text-muted-foreground">No matching resources yet. They appear once {who === "the club" ? "students have" : "this student has"} some Codeforces submissions.</p>}

      <div className="flex flex-wrap items-center gap-3">
        {d.ai ? <p className="font-mono text-[11px] text-muted-foreground">Ranked by AI ({d.ai.model}){d.ai.cached ? " · saved" : ""} · picks come only from the curated catalog</p>
          : d.aiAvailable && shown.length ? <button type="button" disabled={rank.isPending} onClick={() => rank.mutate()}
              className="press inline-flex min-h-10 items-center gap-2 border-[3px] border-foreground bg-primary px-4 font-semibold shadow-hard disabled:opacity-60">
              <Sparkles className="h-4 w-4" aria-hidden="true" />{rank.isPending ? "Ranking…" : "Rank with AI"}</button>
          : <p className="font-mono text-[11px] text-muted-foreground">Rule-based picks{d.aiOffReason ? ` · ${d.aiOffReason}` : ""}</p>}
        {rank.isError && <p role="alert" className="text-sm text-destructive">{rank.error.message}</p>}
      </div>

      {(d.practice.length > 0 || d.contests.length > 0) && <div className="grid gap-4 md:grid-cols-2">
        {d.practice.length > 0 && <div><p className="font-mono text-[11px] font-bold uppercase">Practise on Codeforces</p>
          <ul className="mt-1.5 space-y-1 text-sm">{d.practice.map(p => <li key={p.tag}><a href={p.url} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-4 hover:underline">{p.tag}, rated {p.from}–{p.to}</a></li>)}</ul></div>}
        {d.contests.length > 0 && <div><p className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase"><CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />Upcoming contests</p>
          <ul className="mt-1.5 space-y-1 text-sm">{d.contests.map(c => <li key={c.id}><a href={c.url} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-4 hover:underline">{c.name}</a> <span className="font-mono text-[11px] text-muted-foreground">{when(c.startAt)}</span></li>)}</ul></div>}
      </div>}
      <p className="font-mono text-[11px] text-muted-foreground">Based on Codeforces submissions in the last 180 days. The AI step sees only anonymous numbers, never names or handles.</p>
      {fixedStudent === undefined && <p className="text-sm">These picks come from a fixed list. To share your own links with students, use the <Link href={`/clubs/${clubId}?tab=library`} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">club library</Link>.</p>}
    </>}
  </section>;
}

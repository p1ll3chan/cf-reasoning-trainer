// C7 D63: one student's progress, for the club's owners and mentors. Only what the sharing page lists as
// shared with mentors (Codeforces rating, history and submissions; club assignments; shared-sheet progress).
// The private skill model, daily plan and streak are not here. A student who leaves the club disappears (404).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { ArrowLeft, ExternalLink, Star } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { LineChart, Meters, Stat } from "@/components/charts";
import { ClubResources } from "@/components/club-resources";
import { getJson, refreshClubs, send, shortDate, type ClubDetail, type Summary } from "@/lib/clubs";
import { ApiError } from "@/lib/queryClient";
import { rankOf } from "@/lib/player";

const VERDICT: Record<string, string> = { OK: "Accepted", WRONG_ANSWER: "Wrong answer", TIME_LIMIT_EXCEEDED: "Time limit", RUNTIME_ERROR: "Runtime error",
  MEMORY_LIMIT_EXCEEDED: "Memory limit", COMPILATION_ERROR: "Compile error" };

export default function StudentProfilePage() {
  const { clubId: rawClub, userId: rawUser } = useParams<{ clubId: string; userId: string }>();
  const clubId = Number(rawClub), userId = Number(rawUser);
  const qc = useQueryClient();
  const club = useQuery({ queryKey: [`/api/clubs/${clubId}`], queryFn: ({ signal }) => getJson<ClubDetail>(`/api/clubs/${clubId}`, signal) });
  const q = useQuery({ queryKey: [`/api/clubs/${clubId}/students/${userId}/summary`], retry: false,
    queryFn: ({ signal }) => getJson<Summary>(`/api/clubs/${clubId}/students/${userId}/summary`, signal) });
  const lead = useMutation({ mutationFn: (value: boolean) => send("PUT", `/api/clubs/${clubId}/members/${userId}/lead`, { lead: value }),
    onSuccess: () => refreshClubs(qc) });

  const back = <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Back to {club.data?.name ?? "the club"}</Link>;
  if (q.isLoading) return <div className="space-y-4">{back}<Skeleton className="h-40" /><Skeleton className="h-64" /></div>;
  if (q.isError || !q.data) {
    const gone = q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 403);
    return <div className="space-y-4">{back}<p role="alert" className="border-[3px] border-foreground bg-card p-4">
      {gone ? "This student isn't in the club any more, or you can't see their progress." : "Couldn't load this student."}
      {!gone && <button type="button" className="ml-2 text-primary underline" onClick={() => void q.refetch()}>Try again</button>}</p></div>;
  }
  const { student: s, ratingHistory, recentSubmissions, topics, solved180, assignments, sheets } = q.data;
  const rank = rankOf(s.rating);
  const points = ratingHistory.map(h => ({ x: Date.parse(h.at), y: h.rating, title: `${h.contestName}: ${h.rating}` }));
  const rated = topics.filter(t => t.tried > 0);

  return <div className="space-y-6">
    {back}
    <section aria-label="Student" className="space-y-4 border-[3px] border-foreground bg-card p-5 shadow-hard-lg sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <h1 className="page-title max-w-full normal-case">{s.name}</h1>
          <p className="club-sub">@{s.username} · in {club.data?.name ?? "the club"} since {shortDate(s.joinedAt)}</p>
          <p className="flex flex-wrap items-center gap-2">
            {s.handle ? <a href={`https://codeforces.com/profile/${encodeURIComponent(s.handle)}`} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-bold underline-offset-4 hover:underline"><span className="h-3 w-3 border-2 border-foreground" style={{ background: rank.color }} aria-hidden="true" />{s.handle}<ExternalLink className="ml-1 inline h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only"> (Codeforces profile, opens in a new tab)</span></a>
              : <span className="text-sm text-muted-foreground">No Codeforces handle connected yet</span>}
            {s.handle && <span className="font-mono text-xs">{rank.name}</span>}
            {s.lead && <span className="inline-flex items-center gap-1 border-2 border-foreground bg-highlight px-1.5 font-mono text-[11px] font-bold uppercase"><Star className="h-3 w-3" aria-hidden="true" />Club lead</span>}
          </p>
        </div>
        {club.data && club.data.role !== "student" && <button type="button" disabled={lead.isPending} onClick={() => lead.mutate(!s.lead)}
          className="press inline-flex min-h-11 items-center gap-2 border-[3px] border-foreground bg-background px-4 font-semibold shadow-hard disabled:opacity-60">
          <Star className="h-4 w-4" aria-hidden="true" />{s.lead ? "Remove club lead" : "Make club lead"}</button>}
      </div>
      {lead.isError && <p role="alert" className="text-sm text-destructive">{lead.error.message}</p>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat value={s.rating ?? "—"} label="rating" tone={s.rating !== null ? rank.color : undefined} />
        <Stat value={s.maxRating ?? "—"} label="best rating" />
        <Stat value={`${assignments.done}/${assignments.total}`} label={`assignments done${assignments.overdue ? ` · ${assignments.overdue} overdue` : ""}`} />
        <Stat value={solved180} label="problems solved · 180 days" />
      </div>
    </section>

    <div className="grid gap-6 lg:grid-cols-2">
      <section aria-labelledby="rating-h" className="space-y-3 border-[3px] border-foreground bg-card p-4 shadow-hard">
        <h2 id="rating-h" className="font-display text-xl font-extrabold uppercase">Rating history</h2>
        <LineChart points={points} label={`${s.name}'s Codeforces rating over time`} yLabel={y => String(Math.round(y))} />
        {s.lastSyncedAt && <p className="font-mono text-[11px] text-muted-foreground">Codeforces data synced {shortDate(s.lastSyncedAt)}</p>}
      </section>
      <section aria-labelledby="topics-h" className="space-y-3 border-[3px] border-foreground bg-card p-4 shadow-hard">
        <h2 id="topics-h" className="font-display text-xl font-extrabold uppercase">Topics · last 180 days</h2>
        {rated.length ? <Meters label="Problems solved out of tried, per Codeforces topic" rows={rated.map(t => ({ label: t.tag, value: t.solved, max: t.tried,
          text: `${t.solved}/${t.tried} solved`, color: t.solved / t.tried < 0.65 && t.tried >= 3 ? "#F87171" : "#4ADE80" }))} />
          : <p className="text-sm text-muted-foreground">No Codeforces submissions in the last 180 days.</p>}
        <p className="font-mono text-[11px] text-muted-foreground">Red: under 65% solved after 3+ problems.</p>
      </section>
    </div>

    <div className="grid gap-6 lg:grid-cols-2">
      <section aria-labelledby="subs-h" className="space-y-3 border-[3px] border-foreground bg-card p-4 shadow-hard">
        <h2 id="subs-h" className="font-display text-xl font-extrabold uppercase">Recent submissions</h2>
        {recentSubmissions.length ? <ul className="divide-y-2 divide-foreground/15 text-sm">{recentSubmissions.slice(0, 12).map((r, i) => <li key={i} className="flex items-center justify-between gap-3 py-2">
          <span className="min-w-0 truncate">{r.problemName}{r.problemRating ? <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">{r.problemRating}</span> : null}
            <span className="block font-mono text-[11px] text-muted-foreground">{shortDate(r.at)}</span></span>
          <span className={`shrink-0 border-2 border-foreground px-1.5 font-mono text-[11px] font-bold ${r.verdict === "OK" ? "bg-success" : "bg-background"}`}>{VERDICT[r.verdict ?? ""] ?? r.verdict ?? "Pending"}</span>
        </li>)}</ul> : <p className="text-sm text-muted-foreground">No submissions imported yet.</p>}
      </section>
      <section aria-labelledby="sheets-h" className="space-y-3 border-[3px] border-foreground bg-card p-4 shadow-hard">
        <h2 id="sheets-h" className="font-display text-xl font-extrabold uppercase">Club sheets</h2>
        {sheets.length ? <Meters label="Progress on sheets shared with the club" rows={sheets.map(sh => ({ label: sh.title, value: sh.done, max: sh.total, text: `${sh.done}/${sh.total}` }))} />
          : <p className="text-sm text-muted-foreground">No sheets are shared with this club yet.</p>}
      </section>
    </div>

    <div className="border-[3px] border-foreground bg-card p-4 shadow-hard"><ClubResources clubId={clubId} students={[{ userId, name: s.name }]} fixedStudent={userId} /></div>
    <p className="font-mono text-[11px] text-muted-foreground">Shown because {s.name} is in your club: Codeforces rating and submissions, club assignments and shared-sheet progress. Their daily plan, skill numbers, journal and practice streak stay private.</p>
  </div>;
}

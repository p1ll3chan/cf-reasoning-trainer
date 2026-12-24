import { MentorHome } from "@/components/mentor-home";
import { ClubActivity } from "@/components/club-activity";
import { Block, ClubNewsBlock, LeagueBlock, PostToRead, TodayProblems, UnfinishedProblems, UpcomingContests, WeekBlock, WinsBlock, useHome } from "@/components/home-sections";
import { PixelQuotes } from "@/components/pixel-quotes";
import { useCoachNotifications } from "@/components/coach-requests";
// The focused dashboard (U1 D48, D51, state matrix, D58): where you stand, one next action, then why.
// Each block loads and fails on its own; copy follows DESIGN.md "effort yes, promises no".
import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useCfProfile, type CfProfile } from "@/lib/codeforces";
import { useTrainingOverview } from "@/lib/training";
import { apiRequest } from "@/lib/queryClient";
import { getJson, shortDate, type Assignment, type MyClub } from "@/lib/clubs";
import type { Consistency, SheetSummary } from "@/lib/sheets";
import { browserTimeZone, nextAction, rankOf, ratingSummary, useSkillProfile, type NextAction } from "@/lib/player";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ProgressBar } from "@/pages/sheets";

function refreshAll(client: ReturnType<typeof useQueryClient>) {
  return client.invalidateQueries({ predicate: q => typeof q.queryKey[0] === "string" && /^\/api\/(codeforces|training|sheets)/.test(q.queryKey[0]) });
}

function Sparkline({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const min = Math.min(...points), max = Math.max(...points), span = Math.max(1, max - min);
  const path = points.map((p, i) => `${(i / (points.length - 1)) * 100},${36 - ((p - min) / span) * 32 - 2}`).join(" ");
  return <svg viewBox="0 0 100 36" preserveAspectRatio="none" className="h-12 w-full" aria-hidden="true">
    <polyline points={path} fill="none" stroke="hsl(var(--foreground))" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    <circle cx="100" cy={36 - ((points[points.length - 1] - min) / span) * 32 - 2} r="3" fill="hsl(var(--primary))" stroke="hsl(var(--foreground))" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
  </svg>;
}

function ActionButton({ action, profile }: { action: NextAction; profile: CfProfile | null | undefined }) {
  const client = useQueryClient();
  const plan = useMutation({ mutationFn: () => apiRequest("POST", "/api/training/plan"), onSuccess: () => refreshAll(client) });
  const sync = useMutation({ mutationFn: () => apiRequest("POST", "/api/codeforces/sync", { handle: profile?.handle }), onSuccess: () => refreshAll(client) });
  const cls = "press inline-flex min-h-14 w-full items-center justify-center border-[3px] border-foreground bg-primary px-6 text-sm font-bold uppercase tracking-[0.03em] shadow-hard sm:w-auto";
  const error = (plan.error ?? sync.error) as Error | null;
  let control: ReactNode = null;
  if (action.kind === "plan") control = <button type="button" className={cls} disabled={plan.isPending} onClick={() => plan.mutate()}>{plan.isPending ? "Planning…" : action.label}</button>;
  else if (action.kind === "retry-sync") control = <button type="button" className={cls} disabled={sync.isPending} onClick={() => sync.mutate()}>{sync.isPending ? "Syncing…" : action.label}</button>;
  else if (action.kind === "set-goal") control = <Link href="/settings" className={cls}>{action.label}</Link>;
  else if (action.kind === "empty") control = <Link href="/today" className={cls}>{action.label}</Link>;
  else if (action.kind === "resume" || action.kind === "start" || action.kind === "done") control = <Link href="/today" className={action.kind === "done" ? cls.replace("bg-primary", "bg-success") : cls}>{action.kind === "done" ? (action.extraTag ? `Extra ${action.extraTag} problem` : "Open today") : action.label}</Link>;
  return <div className="space-y-1.5">{control}
    <p className="font-mono text-xs text-muted-foreground">{action.kind === "done" ? action.label : action.detail}</p>
    {error && <p role="alert" className="text-sm font-semibold text-destructive">{error.message}</p>}</div>;
}

function ConnectHandle() {
  const client = useQueryClient(); const [handle, setHandle] = useState("");
  const sync = useMutation({ mutationFn: () => apiRequest("POST", "/api/codeforces/sync", { handle: handle.trim() }), onSuccess: () => refreshAll(client) });
  return <form className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-end" onSubmit={(e: FormEvent) => { e.preventDefault(); if (handle.trim()) sync.mutate(); }}>
    <div className="flex-1 space-y-1"><label htmlFor="hero-handle" className="text-sm font-semibold">Your Codeforces handle</label>
      <Input id="hero-handle" value={handle} onChange={e => setHandle(e.target.value)} placeholder="tourist" autoComplete="off" className="font-mono" /></div>
    <Button type="submit" className="min-h-11" disabled={sync.isPending || !handle.trim()}>{sync.isPending ? "Importing…" : "Connect"}</Button>
    {sync.isError && <p role="alert" className="text-sm font-semibold text-destructive sm:basis-full">{(sync.error as Error).message}</p>}
  </form>;
}

// S2: the weekly digest for coaches and unread coach replies for students, as one line each.
function CoachUpdates() {
  const n = useCoachNotifications();
  if (!n.data || (!n.data.coachDigest && !n.data.newReplies)) return null;
  return <div className="flex flex-wrap gap-3">
    {n.data.coachDigest > 0 && <Link href="/clubs" className="press inline-flex min-h-11 items-center gap-2 border-[3px] border-foreground bg-highlight px-4 font-semibold shadow-hard">
      Weekly digest: {n.data.coachDigest} student request{n.data.coachDigest === 1 ? "" : "s"} waiting</Link>}
    {n.data.newReplies > 0 && <Link href="/clubs" className="press inline-flex min-h-11 items-center gap-2 border-[3px] border-foreground bg-primary px-4 font-semibold shadow-hard">
      Your coach replied to {n.data.newReplies} request{n.data.newReplies === 1 ? "" : "s"}</Link>}
  </div>;
}

// C7 D64: faculty land on their clubs; students on their own practice. Both are /dashboard.
export default function Dashboard() {
  const { user } = useAuth();
  return user!.accountType === "faculty" ? <FacultyHome /> : <StudentDashboard />;
}

function FacultyHome() {
  const { user } = useAuth();
  const clubs = useQuery({ queryKey: ["/api/clubs"], queryFn: ({ signal }) => getJson<MyClub[]>("/api/clubs", signal) });
  const staff = clubs.data?.filter(c => c.role === "owner" || c.role === "mentor") ?? [];
  return <div className="space-y-6">
    <section aria-label="Faculty workspace" className="space-y-2 border-[3px] border-foreground bg-card p-5 shadow-hard-lg sm:p-7">
      <h1 className="page-title max-w-full">Welcome, <span className="normal-case">{user!.name}</span></h1>
      <p className="club-sub">faculty workspace · open a student's name to see their progress</p>
    </section>
    {clubs.isLoading ? <Skeleton className="h-72" /> : clubs.isError ? <p role="alert">Couldn't load your clubs. <button type="button" className="text-primary underline" onClick={() => void clubs.refetch()}>Try again</button></p>
      : staff.length ? <MentorHome clubs={staff} />
      : <section className="space-y-3 border-[3px] border-foreground bg-card p-6 shadow-hard"><h2 className="font-display text-2xl font-extrabold uppercase">Start your first club</h2>
          <p>Create a club, then share its invite code with your students. Mentors join with a mentor code you create on the club page.</p>
          <Link href="/clubs" className="press inline-flex min-h-11 items-center border-[3px] border-foreground bg-primary px-5 font-bold uppercase shadow-hard">Create a club</Link></section>}
  </div>;
}

function StudentDashboard() {
  const { user } = useAuth();
  const profile = useCfProfile(user!.id);
  const training = useTrainingOverview(user!.id);
  const skill = useSkillProfile(user!.id);
  const tz = browserTimeZone();
  const consistency = useQuery({ queryKey: ["/api/sheets/consistency", tz], queryFn: ({ signal }) => getJson<Consistency>(`/api/sheets/consistency?tz=${encodeURIComponent(tz)}`, signal) });
  const sheets = useQuery({ queryKey: ["/api/sheets"], queryFn: ({ signal }) => getJson<SheetSummary[]>("/api/sheets", signal) });
  const clubs = useQuery({ queryKey: ["/api/clubs"], queryFn: ({ signal }) => getJson<MyClub[]>("/api/clubs", signal) });
  const studentClub = clubs.data?.find(c => c.role === "student");
  const leadClubs = clubs.data?.filter(c => c.role === "student" && c.lead) ?? [];
  const staffClubs = clubs.data?.filter(c => c.role === "owner" || c.role === "mentor") ?? [];
  const clubWork = useQuery({ queryKey: [`/api/clubs/${studentClub?.id}/assignments`], enabled: !!studentClub,
    queryFn: ({ signal }) => getJson<{ assignments: Assignment[] }>(`/api/clubs/${studentClub!.id}/assignments`, signal) });

  const home = useHome();

  const p = profile.data, o = training.data, goal = o?.goal ?? null;
  const handle = p?.handle ?? null;
  // C5: a mentor who doesn't practise on Codeforces gets their club first, not a "connect your handle" wall.
  const mentorOnly = staffClubs.length > 0 && !profile.isLoading && !p;
  const rating = p?.rating ?? null;
  const rank = rankOf(rating);
  const weakest = skill.data?.weakest ?? [];
  const action = nextAction(profile.isLoading ? undefined : p, o, weakest[0]?.tag ?? null);
  const history = [...(p?.ratingHistory ?? [])].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  const reached = goal && rating !== null && rating >= goal.targetRating;
  const deadlinePassed = goal && o?.today && o.today.day > goal.deadline;
  const streak = consistency.data?.streak ?? 0;
  const subline = [rating !== null ? `${rating}` : "unrated", goal ? `→ ${goal.targetRating} by ${shortDate(goal.deadline)}` : null, `${streak}d streak`].filter(Boolean).join(" · ");

  return <div className="space-y-6">
    <section aria-label="Your status" className="space-y-5 border-[3px] border-foreground bg-card p-5 shadow-hard-lg sm:p-7">
      <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0 flex-1 space-y-3">
          <h1 className="page-title max-w-full">Welcome, <span className="normal-case">{handle ?? user!.name}</span></h1>
          {profile.isLoading ? <Skeleton className="h-5 w-64" />
            : <p className="club-sub">{p ? subline : mentorOnly ? "here's how your club is doing today" : "connect your codeforces handle to start"}
              {p && <span className="ml-2 font-bold" style={{ color: rank.color }}>{rank.name}</span>}</p>}
          {p && !p.historyComplete && <span className="inline-block border-2 border-foreground bg-highlight px-2 py-0.5 font-mono text-[11px] font-bold uppercase">partial history</span>}
          {p?.lastError && <p className="text-sm text-destructive">Numbers may be out of date: the last sync didn't finish.</p>}
          {reached && <p className="font-semibold">You've reached your target of {goal!.targetRating}. <Link href="/settings" className="text-primary">Raise your target</Link></p>}
          {deadlinePassed && !reached && <p className="font-semibold">Your deadline has passed. <Link href="/settings" className="text-primary">Set a new deadline</Link></p>}
        </div>
        <div className="w-full xl:w-auto xl:max-w-xs">
          {profile.isLoading || training.isLoading ? <Skeleton className="h-14 w-60" />
            : action.kind === "connect" ? (mentorOnly ? <details className="text-sm"><summary className="cursor-pointer font-semibold">Practising too? Connect your handle</summary><div className="pt-3"><ConnectHandle /></div></details> : <ConnectHandle />) : action.kind === "rest"
              ? <div className="border-[3px] border-foreground bg-background px-5 py-3"><p className="font-display text-xl font-extrabold uppercase">{action.label}</p><p className="font-mono text-xs">{action.detail}</p></div>
              : <ActionButton action={action} profile={p} />}
        </div>
      </div>
    </section>

    {staffClubs.length > 0 && <MentorHome clubs={staffClubs} />}
    {leadClubs.map(c => <ClubActivity key={c.id} club={c} />)}
    <PixelQuotes />
    <CoachUpdates />

    {/* Next first: today's problems and the contests to join, then how it is going, then what else is new. */}
    <div className={`grid items-start gap-6 ${p !== null ? "lg:grid-cols-2" : ""}`}>
      {p !== null && <TodayProblems training={o} failed={training.isError} retry={() => void training.refetch()} />}
      <UpcomingContests home={home} clubId={clubs.data?.[0]?.id ?? null} />
    </div>

    {p !== null && <div className="grid gap-6 md:grid-cols-3">
      <Block title="Rating" failed={profile.isError} retry={() => void profile.refetch()}>
        {profile.isLoading ? <Skeleton className="h-24" /> : rating === null
          ? <div className="space-y-1"><p className="font-mono text-4xl font-bold sm:text-5xl">UNRATED</p><p className="text-sm text-muted-foreground">Your first rated contest starts your rating line.</p></div>
          : <div className="space-y-2" role="img" aria-label={ratingSummary(history)}>
            <p className="font-mono text-4xl font-bold sm:text-5xl" style={{ color: rank.color }}>{rating}</p>
            <Sparkline points={history.slice(-12).map(h => h.newRating)} />
            {goal && !reached && <div className="space-y-1"><div className="h-3 border-2 border-foreground bg-card"><div className="h-full bg-primary" style={{ width: `${Math.max(2, Math.min(100, (rating / goal.targetRating) * 100))}%` }} /></div>
              <p className="font-mono text-xs text-muted-foreground">{goal.targetRating - rating} to {goal.targetRating}</p></div>}
            {!goal && <Link href="/settings" className="text-sm text-primary">Set target</Link>}
          </div>}
      </Block>

      <Block title="Focus on" failed={skill.isError} retry={() => void skill.refetch()}>
        {skill.isLoading ? <Skeleton className="h-24" /> : !weakest.length
          ? <p className="text-sm text-muted-foreground">Not enough evidence yet. Solve a few problems on different topics and your weakest ones show up here.</p>
          : <ul className="space-y-3">{weakest.map(t => {
              const ref = skill.data!.overall, width = Math.max(8, Math.min(100, 50 + (t.skill - ref) / 8));
              return <li key={t.tag} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2"><span className="font-semibold">{t.tag}</span>
                  <span className="font-mono text-xs">{t.skill}{t.evidence === "estimated" ? " · estimated" : ` · ${t.attempts} tries`}</span></div>
                <div className="h-2.5 border-2 border-foreground bg-card"><div className="h-full bg-highlight" style={{ width: `${width}%` }} /></div>
              </li>; })}
            <li><Link href="/today" className="text-sm text-primary">Practise {weakest[0].tag}</Link></li></ul>}
      </Block>

      <Block title="Consistency" failed={consistency.isError} retry={() => void consistency.refetch()}>
        {consistency.isLoading ? <Skeleton className="h-24" /> : <div className="space-y-3">
          <div className="flex items-baseline gap-2"><p className="font-mono text-4xl font-bold sm:text-5xl">{streak}</p><p className="font-mono text-xs font-bold uppercase">day streak</p>
            <Tooltip><TooltipTrigger asChild><button type="button" aria-label="How the streak counts" className="ml-auto inline-flex h-8 w-8 items-center justify-center"><Info className="h-4 w-4" aria-hidden="true" /></button></TooltipTrigger>
              <TooltipContent className="max-w-60">A day counts when you first solve a Codeforces problem or tick off a sheet item. Re-solves don't count. Days follow {consistency.data?.timeZone}.</TooltipContent></Tooltip></div>
          {streak === 0 && <p className="text-sm text-muted-foreground">Solve one problem today to start a streak.</p>}
          <div className="flex gap-1.5" role="img" aria-label={`Last 7 days: ${consistency.data?.heatmap.slice(-7).filter(d => d.count > 0).length ?? 0} practice days`}>
            {consistency.data?.heatmap.slice(-7).map(d => <span key={d.day} title={`${d.day}: ${d.count}`} className={`h-7 flex-1 border-2 border-foreground ${d.count ? "bg-success" : "bg-card"}`} />)}
          </div>
          <Link href="/sheets" className="text-sm text-primary">See your 26 weeks</Link>
        </div>}
      </Block>
    </div>}

    {(p || (home.data?.practice.activeDays30 ?? 0) > 0) && <LeagueBlock home={home} />}
    {p && <div className="grid items-start gap-6 md:grid-cols-2 lg:grid-cols-3">
      <UnfinishedProblems home={home} /><WeekBlock home={home} /><WinsBlock home={home} />
    </div>}

    <div className="grid items-start gap-6 md:grid-cols-2">
      {!!clubs.data?.length && <ClubNewsBlock home={home} severalClubs={clubs.data.length > 1} />}
      {studentClub && <Block title={studentClub.name} failed={clubWork.isError} retry={() => void clubWork.refetch()}>
        {(() => { const next = clubWork.data?.assignments.filter(a => !a.done).sort((a, b) => (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999"))[0];
          return clubWork.isLoading ? <Skeleton className="h-12" /> : next
            ? <div className="flex items-center justify-between gap-3"><div className="min-w-0"><p className="truncate font-semibold">{next.problemName}</p>
                <p className="font-mono text-xs text-muted-foreground">{next.dueOn ? `due ${shortDate(next.dueOn)}` : "no due date"}{next.mentorName ? ` · from ${next.mentorName}` : ""}</p></div>
                <Link href={`/clubs/${studentClub.id}`} className="shrink-0 text-sm text-primary">Open club</Link></div>
            : <p className="text-sm text-muted-foreground">No open club assignments. <Link href={`/clubs/${studentClub.id}`} className="text-primary">Open club</Link></p>; })()}
      </Block>}
      {(() => { const top = sheets.data?.filter(s => s.done < s.total).sort((a, b) => b.done / b.total - a.done / a.total)[0];
        return top && !(mentorOnly && top.done === 0) ? <Block title="Keep going"><div className="space-y-2"><Link href={`/sheets/${top.id}`} className="font-semibold text-primary">{top.title}</Link>
          <ProgressBar done={top.done} total={top.total} label={top.title} /></div></Block>
          : !studentClub && !mentorOnly ? <Block title="Next steps"><p className="text-sm">Bring your practice together: <Link href="/sheets" className="text-primary">upload a problem sheet</Link> or <Link href="/clubs" className="text-primary">join your club</Link>.</p></Block> : null; })()}
    </div>
    <PostToRead />
  </div>;
}

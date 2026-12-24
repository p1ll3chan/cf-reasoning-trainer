// C5 mentor home: "how is my club doing today" for owners and mentors, on the dashboard.
// Only data the sharing page lists as shared with mentors (server/clubs/service.ts overview()).
import { clubPath } from "@/lib/navigation";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Inbox } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { getJson, shortDate, type MyClub } from "@/lib/clubs";
import { ClubResources } from "@/components/club-resources";

type Day = { submissions: number; solved: number; ticks: number };
export type OverviewStudent = { userId: number; lead: boolean; username: string; name: string; handle: string | null; rating: number | null; open: number; overdue: number;
  today: Day; last7: Array<{ day: string; active: boolean }>; activeDays7: number; lastActive: string | null; idleDays: number | null;
  ratingChange30: number | null; waitingRequests: number };
export type ClubOverview = { timeZone: string; today: string; students: OverviewStudent[];
  totals: { students: number; practisedToday: number; solvedToday: number; idle3: number; overdue: number; waitingRequests: number } };

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** Why a student needs a look today, most urgent first. Pure, so it is unit-tested. */
export function attention(s: OverviewStudent): string[] {
  const out: string[] = [];
  if (s.idleDays === null) out.push("no practice in the last 60 days");
  else if (s.idleDays >= 3) out.push(`no practice for ${s.idleDays} days`);
  if (s.overdue > 0) out.push(`${s.overdue} overdue assignment${s.overdue === 1 ? "" : "s"}`);
  if (s.ratingChange30 !== null && s.ratingChange30 <= -40) out.push(`rating down ${-s.ratingChange30} in 30 days`);
  if (s.waitingRequests > 0) out.push(`${s.waitingRequests} request${s.waitingRequests === 1 ? "" : "s"} waiting`);
  if (!s.handle) out.push("no Codeforces handle yet");
  return out;
}

function Stat({ label, value, tone = "bg-card", href }: { label: string; value: string; tone?: string; href?: string }) {
  const body = <><p className="font-mono text-3xl font-bold leading-none sm:text-4xl">{value}</p><p className="mt-2 font-mono text-[11px] font-bold uppercase">{label}</p></>;
  const cls = `block border-[3px] border-foreground p-3 shadow-hard ${tone}`;
  return href ? <Link href={href} className={`${cls} press`}>{body}</Link> : <div className={cls}>{body}</div>;
}

function TodayCell({ d }: { d: Day }) {
  if (!d.submissions && !d.ticks) return <span className="font-mono text-xs text-muted-foreground">—</span>;
  const parts = [d.solved ? `${d.solved} solved` : d.submissions ? `${d.submissions} tried` : "", d.ticks ? `${d.ticks} sheet` : ""].filter(Boolean);
  return <span className="inline-block border-2 border-foreground bg-success px-1.5 font-mono text-[11px] font-bold">{parts.join(" · ")}</span>;
}

function ClubToday({ club }: { club: MyClub }) {
  const tz = browserZone();
  const q = useQuery({ queryKey: [`/api/clubs/${club.id}/overview`, tz], refetchInterval: 5 * 60_000,
    queryFn: ({ signal }) => getJson<ClubOverview>(`/api/clubs/${club.id}/overview?tz=${encodeURIComponent(tz)}`, signal) });
  if (q.isLoading) return <Skeleton className="h-72" />;
  if (q.isError || !q.data) return <p role="alert" className="border-[3px] border-foreground bg-card p-4">Couldn't load {club.name}. <button type="button" className="text-primary underline" onClick={() => void q.refetch()}>Try again</button></p>;
  const { totals, students } = q.data;
  const flagged = students.map(s => ({ s, why: attention(s) })).filter(x => x.why.length).sort((a, b) => b.why.length - a.why.length);
  const order = [...students].sort((a, b) => (b.today.submissions + b.today.ticks > 0 ? 1 : 0) - (a.today.submissions + a.today.ticks > 0 ? 1 : 0) || (a.idleDays ?? 99) - (b.idleDays ?? 99));
  return <section aria-labelledby={`club-today-${club.id}`} className="space-y-4 border-[3px] border-foreground bg-card p-4 shadow-hard-lg sm:p-6">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 id={`club-today-${club.id}`} className="font-display text-2xl font-extrabold uppercase sm:text-3xl">{club.name}</h2>
        <p className="club-sub">today · {shortDate(q.data.today)} · {totals.students} student{totals.students === 1 ? "" : "s"}</p></div>
      <Link href={`/clubs/${club.id}`} className="text-sm font-semibold text-primary">Open club</Link>
    </div>
    {!students.length ? <p className="text-sm">No students yet. <Link href={clubPath(club.id, "invites")} className="text-primary">Create an invite code</Link> and share it with your club.</p> : <>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Stat label="practised today" value={`${totals.practisedToday}/${totals.students}`} tone={totals.practisedToday ? "bg-success" : "bg-card"} />
      <Stat label="problems solved today" value={String(totals.solvedToday)} />
      <Stat label="idle 3+ days" value={String(totals.idle3)} tone={totals.idle3 ? "bg-highlight" : "bg-card"} />
      <Stat label="overdue assignments" value={String(totals.overdue)} tone={totals.overdue ? "bg-highlight" : "bg-card"} />
      <Stat label="requests waiting" value={String(totals.waitingRequests)} tone={totals.waitingRequests ? "bg-primary" : "bg-card"} href={clubPath(club.id, "requests")} />
    </div>
    {flagged.length > 0 && <div className="space-y-2" aria-label="Needs a look today">
      <p className="flex items-center gap-2 font-mono text-xs font-bold uppercase"><AlertTriangle className="h-4 w-4" aria-hidden="true" />Needs a look today</p>
      <ul className="flex flex-wrap gap-2">{flagged.map(({ s, why }) => <li key={s.userId} className="border-2 border-foreground bg-highlight px-2.5 py-1.5 text-sm">
        <Link href={`/clubs/${club.id}/students/${s.userId}`} className="font-semibold text-primary underline-offset-4 hover:underline">{s.name}</Link>: {why.join(", ")}</li>)}</ul>
    </div>}
    <div className="overflow-x-auto">
      <table className="w-full min-w-[40rem] border-collapse text-sm">
        <caption className="sr-only">Students in {club.name}: activity today and this week, rating and assignments</caption>
        <thead><tr className="border-b-[3px] border-foreground text-left font-mono text-[11px] uppercase">
          <th scope="col" className="py-2 pr-3">Student</th><th scope="col" className="py-2 pr-3">Today</th><th scope="col" className="py-2 pr-3">Last 7 days</th>
          <th scope="col" className="py-2 pr-3">Rating · 30 days</th><th scope="col" className="py-2 pr-3">Assignments</th><th scope="col" className="py-2">Last active</th></tr></thead>
        <tbody>{order.map(s => <tr key={s.userId} className="border-b-2 border-foreground/20 align-middle">
          <th scope="row" className="py-2.5 pr-3 text-left font-semibold"><Link href={`/clubs/${club.id}/students/${s.userId}`} className="text-primary underline-offset-4 hover:underline">{s.name}</Link>
            {s.lead && <span className="ml-1.5 border-2 border-foreground bg-highlight px-1 font-mono text-[10px] font-bold uppercase">Lead</span>}
            {s.handle && <span className="block font-mono text-[11px] font-normal text-muted-foreground">{s.handle}</span>}</th>
          <td className="py-2.5 pr-3"><TodayCell d={s.today} /></td>
          <td className="py-2.5 pr-3"><div className="flex gap-1" role="img" aria-label={`${s.activeDays7} of the last 7 days active`}>
            {s.last7.map(d => <span key={d.day} title={d.day} className={`h-5 w-4 border-2 border-foreground ${d.active ? "bg-success" : "bg-background"}`} />)}</div></td>
          <td className="py-2.5 pr-3 font-mono">{s.rating ?? "unrated"}{s.ratingChange30 !== null && s.ratingChange30 !== 0 &&
            <span className={`ml-1.5 inline-flex items-center text-xs font-bold ${s.ratingChange30 > 0 ? "text-foreground" : "text-destructive"}`}>
              {s.ratingChange30 > 0 ? <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />}
              {s.ratingChange30 > 0 ? "+" : ""}{s.ratingChange30}</span>}</td>
          <td className="py-2.5 pr-3 font-mono text-xs">{s.open} open{s.overdue ? <span className="ml-1 border-2 border-foreground bg-highlight px-1 font-bold">{s.overdue} overdue</span> : null}
            {s.waitingRequests > 0 && <span className="ml-1 inline-flex items-center gap-0.5 border-2 border-foreground bg-primary px-1 font-bold"><Inbox className="h-3 w-3" aria-hidden="true" />{s.waitingRequests}</span>}</td>
          <td className="py-2.5 font-mono text-xs">{s.idleDays === null ? "60+ days ago" : s.idleDays === 0 ? "today" : s.idleDays === 1 ? "yesterday" : `${s.idleDays} days ago`}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className="font-mono text-[11px] text-muted-foreground">A practice day = a problem solved for the first time on Codeforces, or a tick on a sheet shared with this club, in your time zone ({q.data.timeZone}). Students' private streaks and daily plans are not shown.</p>
    <ClubResources clubId={club.id} students={students.map(s => ({ userId: s.userId, name: s.name }))} />
    </>}
  </section>;
}

export function MentorHome({ clubs }: { clubs: MyClub[] }) {
  return <div className="space-y-6">{clubs.map(c => <ClubToday key={c.id} club={c} />)}</div>;
}

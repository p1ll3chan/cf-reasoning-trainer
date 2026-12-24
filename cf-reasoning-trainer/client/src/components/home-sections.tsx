// Sections of the student Home page: today's problems, contests, unfinished problems, the week, club news, wins and one post.
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BookOpen, CalendarDays, Check, ExternalLink, Library, ListChecks, Trophy } from "lucide-react";
import { Link } from "wouter";
import { LeagueRules, MyLeague } from "@/components/league";
import { PostCard } from "@/components/post-card";
import { Skeleton } from "@/components/ui/skeleton";
import { getJson, minutesAgo } from "@/lib/clubs";
import { clubPath, type ClubSectionId } from "@/lib/navigation";
import { browserTimeZone } from "@/lib/player";
import type { TrainingOverview } from "@/lib/training";
import { postToRead, type BlogFeed } from "@shared/blogs";
import { KIND_LABEL } from "@shared/calendar";
import { countdown, type ClubNews, type HomeContest, type HomeFeed, type HomeWeek, type HomeWin, type NewsKind } from "@shared/home";

export function Block({ title, children, retry, failed, className = "" }: { title: string; children: ReactNode; retry?: () => void; failed?: boolean; className?: string }) {
  return <section aria-label={title} className={`min-w-0 space-y-3 border-[3px] border-foreground bg-card p-5 shadow-hard ${className}`}>
    <h2 className="font-mono text-xs font-bold uppercase tracking-wide text-muted-foreground">{title}</h2>
    {failed ? <p role="alert" className="text-sm">Couldn't load this. <button type="button" className="text-primary" onClick={retry}>Retry</button></p> : children}
  </section>;
}

export function useHome() {
  const tz = browserTimeZone();
  return useQuery({ queryKey: ["/api/home", tz], queryFn: ({ signal }) => getJson<HomeFeed>(`/api/home?tz=${encodeURIComponent(tz)}`, signal),
    // The very first visit may arrive before the contest sites have been read.
    refetchInterval: q => q.state.data?.contestsLoading ? 3000 : 5 * 60_000 });
}
type HomeQuery = ReturnType<typeof useHome>;
const loading = <Skeleton className="h-28" />;
const problemHref = (key: string) => `/practice/${encodeURIComponent(key)}`;
const row = "flex min-h-14 items-center gap-3 py-2.5";
const list = "divide-y-2 divide-foreground border-y-2 border-foreground";

export function TodayProblems({ training, failed, retry }: { training: TrainingOverview | undefined; failed: boolean; retry: () => void }) {
  const today = training?.today, items = today?.assignments.filter(a => !["postponed", "rescheduled"].includes(a.status)) ?? [];
  const done = items.filter(a => a.status === "completed").length;
  return <Block title={items.length ? `Today's problems · ${done} of ${items.length} done` : "Today's problems"} failed={failed} retry={retry}>
    {!training ? loading : !training.goal ? <p className="text-sm">Set a target rating to get a few problems for each day. <Link href="/settings" className="text-primary">Set your target</Link></p>
      : today?.capacityMinutes === 0 ? <p className="text-sm">Today is a rest day.</p>
      : !items.length ? <p className="text-sm">{today?.generated ? "No problems fit today's plan yet." : "Today's plan isn't built yet."} <Link href="/today" className="text-primary">Open Today</Link></p>
      : <><ol className={list}>{items.map(a => { const finished = a.status === "completed";
          return <li key={a.id} className={row}>
            <span aria-hidden="true" className={`flex h-7 w-7 shrink-0 items-center justify-center border-2 border-foreground ${finished ? "bg-success" : "bg-background"}`}>{finished && <Check className="h-4 w-4" />}</span>
            <span className="min-w-0 flex-1"><span className="block break-words font-semibold">{a.name}</span>
              <span className="font-mono text-xs text-muted-foreground">{a.rating} · {a.plannedMinutes} min · {finished ? a.outcome ?? "done" : a.status === "pending" ? "not started" : a.status === "unfinished" ? "unfinished" : "in progress"}</span></span></li>; })}</ol>
        <Link href="/today" className="inline-flex min-h-11 items-center text-sm text-primary">Open Today</Link></>}
  </Block>;
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  return now;
}
const startTime = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const contestLink = "inline-flex min-h-11 shrink-0 items-center gap-1.5 border-2 border-foreground bg-background px-3 text-xs font-bold uppercase hover:bg-accent focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-ring";
export function UpcomingContests({ home, clubId }: { home: HomeQuery; clubId: number | null }) {
  const now = useNow(), contests = home.data?.contests.filter(c => Date.parse(c.endsAt) > now) ?? [];
  return <Block title="Upcoming contests" failed={home.isError} retry={() => void home.refetch()}>
    {!home.data ? loading : <>
      {contests.length > 0 && <ul className={list}>{contests.map(c => <ContestRow key={c.id} contest={c} now={now} />)}</ul>}
      {!contests.length && <p role="status" className="text-sm">{home.data.contestsLoading ? "Loading contests from Codeforces, AtCoder, CodeChef and LeetCode…" : "No contests are listed right now."}</p>}
      {clubId !== null && <Link href={clubPath(clubId, "calendar")} className="inline-flex min-h-11 items-center text-sm text-primary">See the full calendar</Link>}</>}
  </Block>;
}
function ContestRow({ contest: c, now }: { contest: HomeContest; now: number }) {
  const live = Date.parse(c.startsAt) <= now;
  return <li className={`${row} flex-wrap sm:flex-nowrap`}>
    <span className="min-w-0 flex-1 basis-full sm:basis-48"><span className="block break-words font-semibold">{c.title}</span>
      <span className="font-mono text-xs text-muted-foreground">{c.clubName ?? KIND_LABEL[c.kind]} · {startTime(c.startsAt)}</span></span>
    <span className={`shrink-0 border-2 border-foreground px-1.5 py-0.5 font-mono text-xs font-bold ${live ? "bg-success" : "bg-highlight"}`}>{countdown(c.startsAt, now)}</span>
    {c.url ? <a href={c.url} target="_blank" rel="noopener noreferrer" className={contestLink} aria-label={`${live ? "Open" : "Register for"} ${c.title} (opens in a new tab)`}>{live ? "Open" : "Register"}<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /></a>
      : <Link href={clubPath(c.clubId!, "contests")} className={contestLink} aria-label={`Open ${c.title}`}>Open</Link>}
  </li>;
}

export function LeagueBlock({ home }: { home: HomeQuery }) {
  return <Block title="Your league" failed={home.isError} retry={() => void home.refetch()}><MyLeague stats={home.data?.practice} /><LeagueRules /></Block>;
}

export function UnfinishedProblems({ home }: { home: HomeQuery }) {
  return <Block title="Problems to finish" failed={home.isError} retry={() => void home.refetch()}>
    {!home.data ? loading : !home.data.unfinished.length ? <p className="text-sm text-muted-foreground">Nothing left over. Problems you try in a contest but don't solve show up here.</p>
      : <><p className="text-sm">You tried these in a contest and haven't solved them yet.</p>
        <ul className={list}>{home.data.unfinished.map(p => <li key={p.problemKey} className={row}>
          <span className="min-w-0 flex-1"><Link href={problemHref(p.problemKey)} className="break-words text-primary">{p.name}</Link>
            <span className="block break-words font-mono text-xs text-muted-foreground">{p.rating ?? "unrated"} · {p.tries} {p.tries === 1 ? "try" : "tries"}{p.contest ? ` · ${p.contest}` : ""}</span></span></li>)}</ul></>}
  </Block>;
}

function change(now: number, before: number) { return now === before ? "same as before" : `${Math.abs(now - before)} ${now > before ? "more" : "fewer"}`; }
export function WeekBlock({ home }: { home: HomeQuery }) {
  const stats: Array<[keyof HomeWeek, string]> = [["solved", "problems solved"], ["days", "days practised"], ["minutes", "minutes on the timer"]];
  return <Block title="Last 7 days" failed={home.isError} retry={() => void home.refetch()}>
    {!home.data ? loading : <><dl className={list}>{stats.map(([key, label]) => <div key={key} className="flex min-h-14 items-center gap-3 py-2">
        <dd className="w-20 shrink-0 font-mono text-3xl font-bold">{home.data!.week[key]}</dd>
        <dt className="min-w-0 text-sm font-semibold">{label}<span className="block font-mono text-xs font-normal text-muted-foreground">{change(home.data!.week[key], home.data!.previousWeek[key])}</span></dt></div>)}</dl>
      <p className="text-xs text-muted-foreground">Compared with the 7 days before.</p></>}
  </Block>;
}

const NEWS: Record<NewsKind, { label: string; tab: ClubSectionId; icon: typeof Check }> = { assignment: { label: "New assignment", tab: "mine", icon: ListChecks }, contest: { label: "New club contest", tab: "contests", icon: Trophy },
  event: { label: "New event", tab: "calendar", icon: CalendarDays }, link: { label: "New in the library", tab: "library", icon: Library } };
export function ClubNewsBlock({ home, severalClubs }: { home: HomeQuery; severalClubs: boolean }) {
  return <Block title="Club news" failed={home.isError} retry={() => void home.refetch()}>
    {!home.data ? loading : !home.data.news.length ? <p className="text-sm text-muted-foreground">Nothing new in the last two weeks.</p>
      : <ul className={list}>{home.data.news.map((n: ClubNews) => { const { label, tab, icon: Icon } = NEWS[n.kind];
          return <li key={n.id} className={row}><Icon className="h-5 w-5 shrink-0" aria-hidden="true" /><span className="min-w-0 flex-1"><Link href={clubPath(n.clubId, tab)} className="break-words text-primary">{n.title}</Link>
            <span className="block break-words font-mono text-xs text-muted-foreground">{label} · {minutesAgo(n.at)}{severalClubs ? ` · ${n.clubName}` : ""}</span></span></li>; })}</ul>}
  </Block>;
}

function win(w: HomeWin): { title: ReactNode; detail: string } {
  if (w.kind === "rating") return { title: `New best rating: ${w.rating}`, detail: w.contest };
  if (w.kind === "sheet") return { title: <Link href={`/sheets/${w.sheetId}`} className="text-primary">{w.title}</Link>, detail: "sheet finished" };
  return { title: <Link href={problemHref(w.problemKey)} className="text-primary">{w.name}</Link>, detail: `hardest solve · ${w.rating}` };
}
export function WinsBlock({ home }: { home: HomeQuery }) {
  return <Block title="Wins this month" failed={home.isError} retry={() => void home.refetch()}>
    {!home.data ? loading : !home.data.wins.length ? <p className="text-sm text-muted-foreground">Your hardest solve, a new best rating and finished sheets show up here.</p>
      : <ul className={list}>{home.data.wins.map(w => { const { title, detail } = win(w);
          return <li key={w.kind} className={row}><Trophy className="h-5 w-5 shrink-0" aria-hidden="true" /><span className="min-w-0 flex-1 break-words font-semibold">{title}
            <span className="block break-words font-mono text-xs font-normal text-muted-foreground">{detail} · {minutesAgo(w.at)}</span></span></li>; })}</ul>}
  </Block>;
}

/** One blog post, algorithms first. Hidden when there is none, so Home never shows an empty reading section. */
export function PostToRead() {
  const blogs = useQuery({ queryKey: ["/api/blogs"], queryFn: ({ signal }) => getJson<BlogFeed>("/api/blogs", signal) });
  const post = postToRead(blogs.data?.posts ?? []);
  if (!post) return null;
  return <section aria-label="One post to read" className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-x-4"><h2 className="flex items-center gap-2 text-2xl"><BookOpen className="h-5 w-5" aria-hidden="true" />One post to read</h2>
      <Link href="/blogs" className="inline-flex min-h-11 items-center gap-1 text-sm text-primary">All posts<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link></div>
    <PostCard post={post} wide /></section>;
}

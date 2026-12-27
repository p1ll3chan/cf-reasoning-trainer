// U5 club world: chat, the consistency leaderboard, Blitz 1v1 races and club contests.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Crown, Flame, MessageSquare, Plus, Send, Swords, Timer, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { getJson, send } from "@/lib/clubs";
import { useIsFaculty } from "@/hooks/use-auth";
import { rankOf } from "@/lib/player";
import { BadgeMark, LeagueRules, Shield } from "@/components/league";
import { LEAGUES, rankFor, topBadges } from "@shared/leagues";
import { TRAINING_RATING_RANGE } from "@shared/ratings";
import type { ClubOnline } from "@shared/practice";

type Message = { id: number; body: string; createdAt: string; userId: number | null; name: string; role: string | null; mine: boolean };
type Board = { me: { on: boolean }; hidden: number; rows: Array<{ userId: number; name: string; handle: string | null; role: string; me: boolean; streak: number; activeDays30: number; solved30: number; tags30: number; topTags: string[]; score: number }> };
type Player = { userId: number; name: string; handle: string | null; rating: number | null };
type Match = { id: number; rating: number; minutes: number; status: string; problemKey: string | null; problemName: string | null; problemUrl: string | null; startedAt: string | null; endsAt: string | null;
  challengerId: number; opponentId: number; winnerId: number | null; challengerName: string; opponentName: string; createdAt: string };
type ContestRow = { id: number; title: string; startsAt: string; durationMinutes: number; problems: number; createdBy: string | null };
type ContestDetail = { id: number; title: string; startsAt: string; durationMinutes: number; started: boolean;
  problems: Array<{ key: string; letter: string; name?: string; url?: string | null; rating?: number | null }>;
  standings: Array<{ userId: number; name: string; handle: string | null; solved: number; penalty: number; cells: Array<{ problemKey: string; solvedAtMinute: number | null; wrongBefore: number }> }> };

const base = (clubId: number) => `/api/clubs/${clubId}/world`;
const errText = (e: unknown) => (e as Error | null)?.message ?? null;
function Box({ title, icon, children, className = "", dark = false }: { title: string; icon?: React.ReactNode; children: React.ReactNode; className?: string; dark?: boolean }) {
  return <section aria-label={title} className={`min-w-0 border-[3px] border-foreground shadow-hard ${dark ? "ink-panel bg-foreground text-background" : "bg-card"} ${className}`}>
    <h2 className={`flex items-center gap-2 border-b-[3px] px-4 py-2 font-mono text-xs font-bold uppercase tracking-wide ${dark ? "border-background/30" : "border-foreground"}`}>{icon}{title}</h2>
    <div className="p-4">{children}</div></section>;
}
function clock(ms: number) { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }
function useNow(ms = 1000) { const [now, setNow] = useState(Date.now()); useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]); return now; }

function useOnline(clubId: number) {
  return useQuery({ queryKey: [`${base(clubId)}/online`], refetchInterval: 60_000, queryFn: ({ signal }) => getJson<ClubOnline>(`${base(clubId)}/online`, signal) });
}
const Dot = () => <span aria-hidden="true" className="inline-block h-2.5 w-2.5 shrink-0 border-2 border-foreground bg-success" />;
/** Who's around, above the chat. Only people who turned it on are listed. */
export function OnlineNow({ clubId }: { clubId: number }) {
  const client = useQueryClient(), data = useOnline(clubId);
  const share = useMutation({ mutationFn: (on: boolean) => send("PUT", `${base(clubId)}/online/me`, { on }), onSuccess: () => client.invalidateQueries({ queryKey: [`${base(clubId)}/online`] }) });
  if (data.isLoading) return <Skeleton className="h-16" />;
  if (!data.data) return null;
  const { sharing, online } = data.data;
  return <section aria-label="Online now" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-[3px] border-foreground bg-card px-4 py-2.5 shadow-hard">
    <div className="min-w-0 flex-1 basis-60"><h2 className="font-mono text-xs font-bold uppercase tracking-wide">Online now</h2>
      {online.length ? <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">{online.map(p => <li key={p.userId} className="flex min-w-0 items-center gap-1.5"><Dot /><span className="min-w-0 break-words font-semibold">{p.name}</span>{p.role !== "student" && <span className="font-mono text-xs text-muted-foreground">{p.role}</span>}</li>)}</ul>
        : <p className="mt-1 text-sm text-muted-foreground">Nobody else is showing as online.</p>}</div>
    <div className="shrink-0"><Button size="sm" variant="outline" className="min-h-11" aria-pressed={sharing} disabled={share.isPending} onClick={() => share.mutate(!sharing)}>{sharing ? "Stop showing me" : "Show me as online"}</Button></div>
    <p className="basis-full text-xs text-muted-foreground">{sharing ? "This club can see your name here while you're using the site." : "You're hidden. If you turn this on, only this club sees you."}</p>
    {share.isError && <p role="alert" className="basis-full text-sm text-destructive">{errText(share.error)}</p>}
  </section>;
}

/** A lively chat is checked every 5 seconds; a quiet one less often. */
export function chatPollMs(messages: Array<{ createdAt: string }> | undefined, now = Date.now()) {
  const last = messages?.at(-1), quiet = last ? now - new Date(last.createdAt).getTime() : Infinity;
  return quiet < 3 * 60_000 ? 5000 : quiet < 30 * 60_000 ? 15_000 : 30_000;
}
export function ClubChat({ clubId }: { clubId: number }) {
  const client = useQueryClient();
  const key = [`${base(clubId)}/messages`];
  const messages = useQuery<Message[]>({ queryKey: key, refetchInterval: q => chatPollMs(q.state.data), queryFn: async ({ signal }) => {
    // Only what's new is fetched. The last few are asked for again, since two messages sent at once can land out of order.
    const have = client.getQueryData<Message[]>(key) ?? [], after = have.at(-6)?.id ?? 0;
    const fresh = await getJson<Message[]>(`${base(clubId)}/messages?after=${after}`, signal);
    return [...have.filter(m => m.id <= after), ...fresh].slice(-100);
  } });
  const [body, setBody] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const post = useMutation({ mutationFn: () => send("POST", `${base(clubId)}/messages`, { body }), onSuccess: async () => { setBody(""); await client.invalidateQueries({ queryKey: key }); } });
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [messages.data?.at(-1)?.id]);
  return <Box title="Club chat" icon={<MessageSquare className="h-4 w-4" aria-hidden="true" />} className="flex flex-col">
    <ol ref={list} className="h-80 space-y-2 overflow-y-auto pr-1" aria-live="polite" aria-label="Messages">
      {messages.isLoading && <li><Skeleton className="h-12" /></li>}
      {messages.data?.length === 0 && <li className="text-sm text-muted-foreground">No messages yet. Say hi to your club.</li>}
      {messages.data?.map(m => <li key={m.id} className={`flex ${m.mine ? "justify-end" : ""}`}>
        <div className={`max-w-[85%] border-2 border-foreground px-3 py-1.5 ${m.mine ? "bg-primary" : m.role && m.role !== "student" ? "bg-highlight" : "bg-background"}`}>
          <p className="font-mono text-[10px] font-bold uppercase">{m.mine ? "You" : m.name}{m.role && m.role !== "student" ? ` · ${m.role}` : ""} · {new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>
          <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p></div></li>)}
    </ol>
    <form className="mt-3 flex gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); if (body.trim()) post.mutate(); }}>
      <Input value={body} onChange={e => setBody(e.target.value)} maxLength={1000} placeholder="Message your club" aria-label="Message" />
      <Button type="submit" disabled={post.isPending || !body.trim()} aria-label="Send"><Send className="h-4 w-4" aria-hidden="true" /></Button>
    </form>
    {post.isError && <p role="alert" className="mt-1 text-sm text-destructive">{errText(post.error)}</p>}
  </Box>;
}

function BoardRow({ row: r, place }: { row: Board["rows"][number]; place: number }) {
  const rank = rankFor(r.score), badges = topBadges(r);
  return <li className={`flex items-start gap-2 border-2 border-foreground p-2 ${r.me ? "bg-primary/25" : "bg-background"}`}>
    <span className="w-6 shrink-0 pt-2 text-center font-display text-xl font-extrabold leading-none">{place === 1 ? <Crown className="mx-auto h-5 w-5" aria-label="First" /> : place}</span>
    <Shield league={rank?.league ?? LEAGUES[0]} division={rank?.division} locked={!rank} />
    <span className="min-w-0 flex-1 space-y-1"><span className="block truncate font-semibold leading-tight">{r.name}{r.me ? " (you)" : ""}</span>
      <span className="block font-mono text-xs"><strong className="uppercase">{rank?.label ?? "No league yet"}</strong> · {r.score} pts</span>
      <span className="block font-mono text-[11px] text-muted-foreground">{r.activeDays30}/30 days · {r.tags30} {r.tags30 === 1 ? "topic" : "topics"}</span>
      {badges.length > 0 && <span className="flex flex-wrap gap-1 pt-0.5">{badges.map(x => <BadgeMark key={x.id} badge={x} />)}</span>}</span>
    <span className="flex shrink-0 items-center gap-1 pt-1 font-mono text-sm font-bold"><Flame className="h-4 w-4 text-[#F97316]" aria-hidden="true" />{r.streak}<span className="sr-only"> day streak</span></span></li>;
}

export function Leaderboard({ clubId }: { clubId: number }) {
  const faculty = useIsFaculty();
  const client = useQueryClient();
  const key = [`${base(clubId)}/leaderboard`];
  const board = useQuery({ queryKey: key, queryFn: ({ signal }) => getJson<Board>(`${base(clubId)}/leaderboard`, signal) });
  const toggle = useMutation({ mutationFn: (on: boolean) => send("PUT", `${base(clubId)}/leaderboard/me`, { on }),
    onSuccess: () => client.invalidateQueries({ predicate: q => typeof q.queryKey[0] === "string" && q.queryKey[0].startsWith(base(clubId)) }) });
  const b = board.data;
  return <Box title="Consistency leaderboard" icon={<Trophy className="h-4 w-4" aria-hidden="true" />}>
    {board.isLoading ? <Skeleton className="h-48" /> : board.isError ? <p role="alert">{errText(board.error)}</p> : b && <div className="space-y-3">
      <div><p className="text-xs text-muted-foreground">Ranked by active days, streak and topic spread over the last 30 days, never by rating.</p><LeagueRules /></div>
      {/* Faculty watch the board; one who joined earlier can still leave it. */}
      {(!faculty || b.me.on) && <div className="flex items-center justify-between gap-3 border-2 border-foreground bg-background p-2 text-sm">
        <span>{b.me.on ? "You're on the board and can be challenged to Blitz." : "Join to show your league, badges and streak here and take Blitz challenges."}</span>
        <Button size="sm" variant={b.me.on ? "outline" : "default"} disabled={toggle.isPending} onClick={() => toggle.mutate(!b.me.on)}>{b.me.on ? "Leave board" : "Join board"}</Button>
      </div>}
      {b.rows.length === 0 ? <p className="text-sm text-muted-foreground">Nobody has joined yet.{faculty ? " Students choose to join." : " Be the first."}</p>
        : <ol className="space-y-2">{b.rows.map((r, i) => <BoardRow key={r.userId} row={r} place={i + 1} />)}</ol>}
      {b.hidden > 0 && <p className="font-mono text-[11px] text-muted-foreground">{b.hidden} member{b.hidden === 1 ? "" : "s"} not on the board.</p>}
    </div>}
  </Box>;
}

export function BlitzTab({ clubId, userId }: { clubId: number; userId: number }) {
  const client = useQueryClient();
  const now = useNow();
  const key = [`${base(clubId)}/blitz`];
  const matches = useQuery<Match[]>({ queryKey: key, refetchInterval: q => q.state.data?.some(m => m.status === "pending" || m.status === "active") ? 10_000 : 30_000, queryFn: ({ signal }) => getJson<Match[]>(`${base(clubId)}/blitz`, signal) });
  const players = useQuery({ queryKey: [`${base(clubId)}/players`], queryFn: ({ signal }) => getJson<Player[]>(`${base(clubId)}/players`, signal) });
  const around = new Set(useOnline(clubId).data?.online.map(p => p.userId));
  const opponents = [...players.data ?? []].sort((a, b) => Number(around.has(b.userId)) - Number(around.has(a.userId)));
  const [opponentId, setOpponent] = useState<number | null>(null);
  const [rating, setRating] = useState(1200); const [minutes, setMinutes] = useState(30);
  const refresh = () => client.invalidateQueries({ queryKey: key });
  const challenge = useMutation({ mutationFn: () => send("POST", `${base(clubId)}/blitz`, { opponentId, rating, minutes }), onSuccess: refresh });
  const answer = useMutation({ mutationFn: (v: { id: number; accept: boolean }) => send("POST", `${base(clubId)}/blitz/${v.id}/answer`, { accept: v.accept }), onSuccess: refresh });
  const check = useMutation({ mutationFn: (id: number) => send<{ syncFailed?: boolean }>("POST", `${base(clubId)}/blitz/${id}/check`), onSuccess: refresh });
  const name = (m: Match, id: number | null) => id === m.challengerId ? m.challengerName : id === m.opponentId ? m.opponentName : "";
  return <div className="grid gap-6 xl:grid-cols-[minmax(0,22rem)_1fr]">
    <Box title="Start a race" icon={<Swords className="h-4 w-4" aria-hidden="true" />} dark>
      <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (opponentId) challenge.mutate(); }}>
        <p className="text-sm text-background/80">Same random problem for both of you, one you've never tried. First accepted on Codeforces inside the time wins.</p>
        <div className="space-y-1.5"><Label htmlFor="blitz-opponent" className="text-background">Opponent</Label>
          <select id="blitz-opponent" value={opponentId ?? ""} onChange={e => setOpponent(e.target.value ? Number(e.target.value) : null)} className="h-11 w-full border-2 border-background bg-foreground px-2 text-background">
            <option value="">Pick a member</option>{opponents.map(p => <option key={p.userId} value={p.userId}>{p.name}{p.rating ? ` (${p.rating})` : ""}{around.has(p.userId) ? " · online" : ""}</option>)}</select>
          {players.data?.length === 0 && <p className="text-xs text-background/70">Only members on the leaderboard can be challenged. Nobody else has joined yet.</p>}</div>
        <div className="space-y-1.5"><p className="text-sm font-semibold">Problem rating <span className="font-mono">{rating}</span></p>
          <input type="range" min={TRAINING_RATING_RANGE[0]} max={2400} step={100} value={rating} onChange={e => setRating(Number(e.target.value))} className="w-full accent-[hsl(var(--primary))]" aria-label="Problem rating" /></div>
        <div className="flex flex-wrap gap-2">{[15, 30, 45, 60].map(m => <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)}
          className={`min-h-11 border-2 border-background px-3 font-mono text-sm font-bold ${minutes === m ? "bg-primary text-foreground" : ""}`}>{m} min</button>)}</div>
        <Button type="submit" className="w-full" disabled={!opponentId || challenge.isPending}>{challenge.isPending ? "Sending…" : "Send challenge"}</Button>
        {challenge.isError && <p role="alert" className="text-sm text-[#FCA5A5]">{errText(challenge.error)}</p>}
      </form>
    </Box>
    <Box title="Races" icon={<Timer className="h-4 w-4" aria-hidden="true" />}>
      {matches.isLoading ? <Skeleton className="h-40" /> : !matches.data?.length ? <p className="text-sm text-muted-foreground">No races yet. Challenge someone to start the first one.</p>
        : <ul className="space-y-3">{matches.data.map(m => {
          const mine = m.challengerId === userId || m.opponentId === userId; const left = m.endsAt ? Date.parse(m.endsAt) - now : 0;
          return <li key={m.id} className={`space-y-2 border-[3px] border-foreground p-3 ${m.status === "active" ? "bg-highlight" : "bg-background"}`}>
            <div className="flex flex-wrap items-center gap-2"><p className="flex-1 font-semibold">{m.challengerName} <span className="font-mono text-xs">vs</span> {m.opponentName}</p>
              <span className="font-mono text-xs">{m.rating} · {m.minutes} min</span>
              <span className="border-2 border-foreground bg-card px-1.5 font-mono text-[10px] font-bold uppercase">{m.status}</span></div>
            {m.status === "pending" && m.opponentId === userId && <div className="flex gap-2"><Button size="sm" onClick={() => answer.mutate({ id: m.id, accept: true })} disabled={answer.isPending}>Accept and start</Button>
              <Button size="sm" variant="outline" onClick={() => answer.mutate({ id: m.id, accept: false })} disabled={answer.isPending}>Decline</Button></div>}
            {m.status === "pending" && m.challengerId === userId && <div className="flex items-center gap-3 text-sm"><span className="text-muted-foreground">Waiting for {m.opponentName} to accept.</span>
              <button type="button" className="text-primary" onClick={() => answer.mutate({ id: m.id, accept: false })}>Cancel</button></div>}
            {m.status === "active" && <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-2xl font-bold" aria-label="Time left">{left > 0 ? clock(left) : "0:00"}</span>
              {m.problemUrl && <a href={m.problemUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary">{m.problemName}</a>}
              {mine && m.problemKey && <Link href={`/practice/${encodeURIComponent(m.problemKey)}`} className="text-sm underline">Open workspace</Link>}
              <Button size="sm" variant="outline" className="ml-auto" disabled={check.isPending} onClick={() => check.mutate(m.id)}>{check.isPending ? "Checking Codeforces…" : "I submitted, check"}</Button></div>}
            {m.status === "finished" && <p className="text-sm">{m.winnerId ? <><Trophy className="mr-1 inline h-4 w-4" aria-hidden="true" /><strong>{name(m, m.winnerId)}</strong> won{m.problemName ? ` on ${m.problemName}` : ""}.</> : "Time ran out with no accepted solution."}</p>}
          </li>; })}</ul>}
      {(answer.isError || check.isError) && <p role="alert" className="mt-2 text-sm text-destructive">{errText(answer.error ?? check.error)}</p>}
      {check.data?.syncFailed && <p className="mt-2 text-sm">Codeforces didn't answer for one of you. Try again in a minute.</p>}
    </Box>
  </div>;
}

export function ContestsTab({ clubId }: { clubId: number }) {
  const client = useQueryClient();
  const list = useQuery({ queryKey: [`${base(clubId)}/contests`], queryFn: ({ signal }) => getJson<{ canCreate: boolean; contests: ContestRow[] }>(`${base(clubId)}/contests`, signal) });
  const [open, setOpen] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ title: "", start: "", duration: 120, problems: "" });
  const create = useMutation({ mutationFn: () => send<{ id: number }>("POST", `${base(clubId)}/contests`, { title: form.title, startsAt: new Date(form.start).toISOString(), durationMinutes: form.duration,
    problems: form.problems.split(/[\n,]+/).map(s => s.trim()).filter(Boolean) }),
    onSuccess: async r => { setCreating(false); setForm({ title: "", start: "", duration: 120, problems: "" }); await client.invalidateQueries({ queryKey: [`${base(clubId)}/contests`] }); setOpen(r.id); } });
  const now = useNow(30000);
  const selected = open ?? list.data?.contests[0]?.id ?? null;
  return <div className={`grid gap-6 ${selected ? "xl:grid-cols-[minmax(0,20rem)_1fr]" : ""}`}>
    <div className="space-y-4">
      {list.data?.canCreate && (creating
        ? <Box title="New contest" icon={<Plus className="h-4 w-4" aria-hidden="true" />}><form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); create.mutate(); }}>
            <div className="space-y-1"><Label htmlFor="ct-title">Name</Label><Input id="ct-title" value={form.title} maxLength={120} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="Friday practice round" /></div>
            <div className="space-y-1"><Label htmlFor="ct-start">Starts</Label><Input id="ct-start" type="datetime-local" value={form.start} onChange={e => setForm({ ...form, start: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="ct-dur">Length (minutes)</Label><Input id="ct-dur" type="number" min={15} max={600} value={form.duration} onChange={e => setForm({ ...form, duration: Number(e.target.value) })} /></div>
            <div className="space-y-1"><Label htmlFor="ct-problems">Problems, one per line</Label>
              <textarea id="ct-problems" rows={5} value={form.problems} onChange={e => setForm({ ...form, problems: e.target.value })} placeholder={"1850C\nhttps://codeforces.com/problemset/problem/1915/E"}
                className="w-full border-2 border-foreground bg-background p-2 font-mono text-xs" /></div>
            {create.isError && <p role="alert" className="text-sm text-destructive">{errText(create.error)}</p>}
            <div className="flex gap-2"><Button type="submit" disabled={create.isPending || !form.title || !form.start || !form.problems.trim()}>{create.isPending ? "Creating…" : "Create contest"}</Button>
              <Button type="button" variant="outline" onClick={() => setCreating(false)}>Cancel</Button></div>
          </form></Box>
        : <Button className="w-full" onClick={() => setCreating(true)}><Plus className="mr-1 h-4 w-4" aria-hidden="true" />New contest</Button>)}
      <Box title="Contests" icon={<Trophy className="h-4 w-4" aria-hidden="true" />}>
        {list.isLoading ? <Skeleton className="h-24" /> : !list.data?.contests.length ? <p className="text-sm text-muted-foreground">{list.data?.canCreate ? "No contests yet. Create one from Codeforces problems." : "No contests yet. Your mentors can create one."}</p>
          : <ul className="space-y-2">{list.data.contests.map(c => { const start = Date.parse(c.startsAt), end = start + c.durationMinutes * 60000;
            const state = now < start ? "upcoming" : now < end ? "live" : "ended";
            return <li key={c.id}><button type="button" onClick={() => setOpen(c.id)} aria-current={selected === c.id ? "true" : undefined}
              className={`w-full border-2 border-foreground px-3 py-2 text-left ${selected === c.id ? "bg-primary" : "bg-background"}`}>
              <span className="block font-semibold">{c.title}</span>
              <span className="block font-mono text-[10px] uppercase">{state} · {new Date(c.startsAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · {c.problems} problems</span></button></li>; })}</ul>}
      </Box>
    </div>
    {selected && <ContestView clubId={clubId} contestId={selected} />}
  </div>;
}

/** Problems are revealed at the start, so a waiting page asks again right then instead of up to 30 seconds later. */
export function contestPollMs(d: { started: boolean; startsAt: string } | undefined, now = Date.now()) {
  return d && !d.started ? Math.min(30_000, Math.max(1000, Date.parse(d.startsAt) - now + 300)) : 30_000;
}
function ContestView({ clubId, contestId }: { clubId: number; contestId: number }) {
  const faculty = useIsFaculty();
  const client = useQueryClient();
  const key = [`${base(clubId)}/contests/${contestId}`];
  const detail = useQuery<ContestDetail>({ queryKey: key, refetchInterval: q => contestPollMs(q.state.data), queryFn: ({ signal }) => getJson<ContestDetail>(`${base(clubId)}/contests/${contestId}`, signal) });
  const refresh = useMutation({ mutationFn: () => send<ContestDetail>("POST", `${base(clubId)}/contests/${contestId}/refresh`), onSuccess: d => client.setQueryData(key, d) });
  const now = useNow();
  const d = detail.data;
  if (detail.isLoading) return <Skeleton className="h-64" />;
  if (!d) return <p role="alert">{errText(detail.error) ?? "Contest not found"}</p>;
  const start = Date.parse(d.startsAt), end = start + d.durationMinutes * 60000;
  return <Box title={d.title} icon={<Trophy className="h-4 w-4" aria-hidden="true" />}>
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="font-mono text-3xl font-bold">{now < start ? `starts in ${clock(start - now)}` : now < end ? clock(end - now) : "ended"}</p>
        {d.started && !faculty && <Button size="sm" variant="outline" className="ml-auto" disabled={refresh.isPending} onClick={() => refresh.mutate()}>{refresh.isPending ? "Syncing…" : "Sync my submissions"}</Button>}
      </div>
      {!d.started ? <p className="text-sm">{d.problems.length} problems, revealed at the start. Solve them on Codeforces; standings come from your accepted submissions.</p>
        : <ul className="grid gap-2 sm:grid-cols-2">{d.problems.map(p => <li key={p.key} className="flex items-center gap-2 border-2 border-foreground bg-background px-2 py-1.5">
          <span className="font-display text-lg font-extrabold">{p.letter}</span>
          <a href={p.url ?? "#"} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate font-semibold text-primary">{p.name}</a>
          {!faculty && <Link href={`/practice/${encodeURIComponent(p.key)}`} className="text-xs underline">workspace</Link>}</li>)}</ul>}
      {d.started && <div className="overflow-x-auto"><table className="w-full border-collapse text-sm">
        <thead><tr className="bg-foreground text-background"><th className="p-2 text-left">#</th><th className="p-2 text-left">Member</th><th className="p-2">Solved</th><th className="p-2">Penalty</th>
          {d.problems.map(p => <th key={p.key} className="p-2">{p.letter}</th>)}</tr></thead>
        <tbody>{d.standings.length === 0 ? <tr><td colSpan={4 + d.problems.length} className="p-3 text-muted-foreground">No submissions yet. Results appear after members sync.</td></tr>
          : d.standings.map((r, i) => <tr key={r.userId} className="border-b-2 border-foreground">
            <td className="p-2 font-bold">{i + 1}</td><td className="p-2"><span className="font-semibold" style={{ color: r.handle ? undefined : undefined }}>{r.name}</span>{r.handle && <span className="ml-1 font-mono text-[10px]">{r.handle}</span>}</td>
            <td className="p-2 text-center font-mono font-bold">{r.solved}</td><td className="p-2 text-center font-mono">{r.penalty}</td>
            {r.cells.map(c => <td key={c.problemKey} className={`p-2 text-center font-mono text-xs ${c.solvedAtMinute !== null ? "bg-success" : c.wrongBefore ? "on-color bg-[#FCA5A5]" : ""}`}>
              {c.solvedAtMinute !== null ? `+${c.wrongBefore || ""} ${c.solvedAtMinute}'` : c.wrongBefore ? `-${c.wrongBefore}` : ""}</td>)}</tr>)}</tbody>
      </table></div>}
      {refresh.isError && <p role="alert" className="text-sm text-destructive">{errText(refresh.error)}</p>}
    </div>
  </Box>;
}

export function rankColor(rating: number | null) { return rankOf(rating).color; }

// S2 coach requests UI. Students: "Ask your coach" (workspace and club page) and their own requests.
// Coaches: the club inbox, split into this week's digest and requests arriving with the next one.
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Inbox, Lightbulb, MessageSquareReply, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getJson, send, shortDate, type MyClub } from "@/lib/clubs";

export type CoachRequest = { id: number; clubId: number; clubName: string; kind: "suggestion" | "request"; problemKey: string | null; problemName: string | null; body: string;
  reply: string | null; repliedAt: string | null; createdAt: string; studentSeenAt: string | null; studentName: string; studentId: number; repliedByName: string | null; inDigest?: boolean };
export type CoachNotifications = { coachDigest: number; newReplies: number; weekStart: string };

export const useCoachNotifications = (enabled = true) => useQuery({ queryKey: ["/api/coach/notifications"], enabled, refetchInterval: 5 * 60_000,
  queryFn: ({ signal }) => getJson<CoachNotifications>("/api/coach/notifications", signal) });
const refresh = (client: ReturnType<typeof useQueryClient>) => client.invalidateQueries({ predicate: q => typeof q.queryKey[0] === "string" && (q.queryKey[0].startsWith("/api/coach") || q.queryKey[0].includes("/coach-requests")) });
const problemHref = (key: string) => `/practice/${encodeURIComponent(key)}`;

function Kind({ kind }: { kind: CoachRequest["kind"] }) {
  return <span className={`border-2 border-foreground px-1.5 font-mono text-[10px] font-bold uppercase ${kind === "request" ? "bg-highlight" : "on-color bg-[#BAE6FD]"}`}>{kind}</span>;
}

function MyRequests({ clubId }: { clubId?: number }) {
  const client = useQueryClient();
  const list = useQuery({ queryKey: ["/api/coach/requests"], queryFn: ({ signal }) => getJson<CoachRequest[]>("/api/coach/requests", signal) });
  const seen = useMutation({ mutationFn: () => send("POST", "/api/coach/requests/seen"), onSuccess: () => client.invalidateQueries({ queryKey: ["/api/coach/notifications"] }) });
  const unseen = list.data?.some(r => r.reply && !r.studentSeenAt);
  useEffect(() => { if (unseen && !seen.isPending) seen.mutate(); }, [unseen]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = (list.data ?? []).filter(r => !clubId || r.clubId === clubId);
  if (list.isLoading) return <Skeleton className="h-24" />;
  if (!rows.length) return <p className="text-sm text-muted-foreground">No requests yet.</p>;
  return <ul className="space-y-2">{rows.map(r => <li key={r.id} className={`space-y-1.5 border-2 border-foreground p-2.5 ${r.reply && !r.studentSeenAt ? "bg-primary/20" : "bg-background"}`}>
    <div className="flex flex-wrap items-center gap-2 text-xs"><Kind kind={r.kind} /><span className="font-mono">{shortDate(r.createdAt)}</span>
      {!clubId && <span className="font-mono">· {r.clubName}</span>}
      {r.problemKey && <Link href={problemHref(r.problemKey)} className="underline">{r.problemName ?? r.problemKey}</Link>}</div>
    <p className="whitespace-pre-wrap break-words text-sm">{r.body}</p>
    {r.reply ? <div className="border-l-4 border-primary bg-card px-2 py-1.5">
      <p className="font-mono text-[10px] font-bold uppercase">{r.repliedByName ?? "Coach"} replied · {shortDate(r.repliedAt!)}</p>
      <p className="whitespace-pre-wrap break-words text-sm">{r.reply}</p></div>
      : <p className="font-mono text-[11px] text-muted-foreground">{weekEnd(r.createdAt) > new Date() ? `Reaches your coaches in the digest on ${shortDate(weekEnd(r.createdAt).toISOString())}.` : `In your coaches' digest since ${shortDate(weekEnd(r.createdAt).toISOString())}; waiting for a reply.`}</p>}
  </li>)}</ul>;
}
function weekEnd(iso: string) {
  const d = new Date(iso); const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7) + 7); return day;
}

/** Student form plus their requests. Used in the workspace (with the problem attached) and the club page. */
export function AskCoach({ problemKey, clubId }: { problemKey?: string; clubId?: number }) {
  const client = useQueryClient();
  const clubs = useQuery({ queryKey: ["/api/clubs"], queryFn: ({ signal }) => getJson<MyClub[]>("/api/clubs", signal) });
  const [chosen, setChosen] = useState<number | null>(clubId ?? null);
  const [kind, setKind] = useState<CoachRequest["kind"]>("request");
  const [body, setBody] = useState("");
  const [attach, setAttach] = useState(true);
  useEffect(() => { if (!chosen && clubs.data?.length) setChosen((clubs.data.find(c => c.role === "student") ?? clubs.data[0]).id); }, [clubs.data, chosen]);
  const submit = useMutation({ mutationFn: () => send("POST", "/api/coach/requests", { clubId: chosen, kind, body, ...(problemKey && attach ? { problemKey } : {}) }),
    onSuccess: async () => { setBody(""); await refresh(client); } });
  if (clubs.isLoading) return <Skeleton className="h-40" />;
  if (!clubs.data?.length) return <div className="space-y-2 text-sm"><p>Your coach is in your club. Join a club with an invite code to send requests.</p><Link href="/clubs" className="font-semibold text-primary underline">Go to clubs</Link></div>;
  return <div className="space-y-4">
    <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (chosen && body.trim().length >= 5) submit.mutate(); }}>
      <p className="text-sm">Ask for a topic, a problem set, an explanation, or suggest something. Coaches get requests in a weekly digest every Monday and reply here.</p>
      {!clubId && clubs.data.length > 1 && <label className="block space-y-1 text-sm font-semibold">Club
        <select value={chosen ?? ""} onChange={e => setChosen(Number(e.target.value))} className="h-11 w-full border-2 border-foreground bg-card px-2 font-normal">
          {clubs.data.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
      <div className="flex gap-2" role="radiogroup" aria-label="Kind">
        {(["request", "suggestion"] as const).map(k => <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
          className={`min-h-10 flex-1 border-2 border-foreground font-mono text-xs font-bold uppercase ${kind === k ? "bg-primary shadow-hard" : "bg-card"}`}>{k}</button>)}
      </div>
      <textarea value={body} onChange={e => setBody(e.target.value)} maxLength={2000} rows={4} aria-label="Your message to the coach"
        placeholder={kind === "request" ? "e.g. Could you set us a week of graph problems around 1400?" : "e.g. A Friday Blitz night would keep us going."}
        className="w-full border-2 border-foreground bg-background p-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary" />
      {problemKey && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={attach} onChange={e => setAttach(e.target.checked)} className="h-4 w-4" />Attach this problem</label>}
      {submit.isError && <p role="alert" className="text-sm text-destructive">{(submit.error as Error).message}</p>}
      {submit.isSuccess && <p role="status" className="text-sm">Sent. It reaches your coaches in Monday's digest.</p>}
      <Button type="submit" disabled={submit.isPending || body.trim().length < 5 || !chosen}><Send className="mr-1 h-4 w-4" aria-hidden="true" />{submit.isPending ? "Sending…" : "Send to coach"}</Button>
    </form>
    <div className="space-y-2"><p className="font-mono text-xs font-bold uppercase">Your requests</p><MyRequests clubId={clubId} /></div>
  </div>;
}

function ReplyForm({ clubId, request }: { clubId: number; request: CoachRequest }) {
  const client = useQueryClient();
  const [text, setText] = useState("");
  const reply = useMutation({ mutationFn: () => send("POST", `/api/clubs/${clubId}/coach-requests/${request.id}/reply`, { reply: text }), onSuccess: () => refresh(client) });
  return <form className="space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); if (text.trim()) reply.mutate(); }}>
    <textarea value={text} onChange={e => setText(e.target.value)} rows={3} maxLength={4000} aria-label={`Reply to ${request.studentName}`} placeholder="Your answer, a set of problems, or a plan…"
      className="w-full border-2 border-foreground bg-background p-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary" />
    {reply.isError && <p role="alert" className="text-sm text-destructive">{(reply.error as Error).message}</p>}
    <Button size="sm" type="submit" disabled={reply.isPending || !text.trim()}><MessageSquareReply className="mr-1 h-4 w-4" aria-hidden="true" />{reply.isPending ? "Sending…" : "Reply"}</Button>
  </form>;
}

/** Coaches' inbox for one club. */
export function CoachInbox({ clubId }: { clubId: number }) {
  const inbox = useQuery({ queryKey: [`/api/clubs/${clubId}/coach-requests`], queryFn: ({ signal }) => getJson<{ weekStart: string; rows: CoachRequest[] }>(`/api/clubs/${clubId}/coach-requests`, signal) });
  if (inbox.isLoading) return <Skeleton className="h-48" />;
  if (inbox.isError || !inbox.data) return <p role="alert">Couldn't load requests.</p>;
  const open = inbox.data.rows.filter(r => !r.reply), digest = open.filter(r => r.inDigest), upcoming = open.filter(r => !r.inDigest), answered = inbox.data.rows.filter(r => r.reply);
  const card = (r: CoachRequest, withReply: boolean) => <li key={r.id} className="space-y-2 border-2 border-foreground bg-card p-3">
    <div className="flex flex-wrap items-center gap-2 text-xs"><Kind kind={r.kind} /><span className="font-semibold">{r.studentName}</span><span className="font-mono">{shortDate(r.createdAt)}</span>
      {r.problemKey && <Link href={problemHref(r.problemKey)} className="underline">{r.problemName ?? r.problemKey}</Link>}</div>
    <p className="whitespace-pre-wrap break-words text-sm">{r.body}</p>
    {withReply ? <ReplyForm clubId={clubId} request={r} /> : r.reply && <p className="border-l-4 border-primary pl-2 text-sm"><span className="font-mono text-[10px] font-bold uppercase">{r.repliedByName ?? "Coach"}:</span> {r.reply}</p>}
  </li>;
  return <div className="space-y-6">
    <section className="space-y-3 border-[3px] border-foreground bg-highlight p-4 shadow-hard" aria-labelledby="digest">
      <h2 id="digest" className="flex items-center gap-2 font-display text-xl font-extrabold uppercase"><Inbox className="h-5 w-5" aria-hidden="true" />Weekly digest</h2>
      <p className="text-sm">Requests from weeks that have ended (weeks close Monday 00:00 UTC). {digest.length ? `${digest.length} waiting for a reply.` : "All answered."}</p>
      {digest.length > 0 && <ul className="space-y-2">{digest.map(r => card(r, true))}</ul>}
    </section>
    {upcoming.length > 0 && <section className="space-y-3" aria-labelledby="upcoming">
      <h2 id="upcoming" className="flex items-center gap-2 text-xl"><Lightbulb className="h-5 w-5" aria-hidden="true" />Arriving in next Monday's digest</h2>
      <p className="text-sm text-muted-foreground">You can answer early.</p>
      <ul className="space-y-2">{upcoming.map(r => card(r, true))}</ul></section>}
    {answered.length > 0 && <section className="space-y-3" aria-labelledby="answered"><h2 id="answered" className="text-xl">Answered</h2><ul className="space-y-2">{answered.slice(0, 30).map(r => card(r, false))}</ul></section>}
    {!inbox.data.rows.length && <p className="text-sm text-muted-foreground">No requests from students yet.</p>}
  </div>;
}

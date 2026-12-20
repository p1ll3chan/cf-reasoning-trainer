import { Bars, LineChart } from "@/components/charts";
import { useAnalytics } from "@/lib/practice";
import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpenText, ChartNoAxesCombined } from "lucide-react";
import { PageHeading, StateCard } from "@/components/page-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest } from "@/lib/queryClient";
import { noteInputSchema, noteSchema, type NoteInput } from "@shared/contracts";
import { useToast } from "@/hooks/use-toast";
import { useCfProfile } from "@/lib/codeforces";
import { Link } from "wouter";
import { useTrainingOverview } from "@/lib/training";

function ProgressCharts({ userId }: { userId: number }) {
  const analytics = useAnalytics(userId);
  const a = analytics.data;
  if (analytics.isLoading) return <Skeleton className="h-72" />;
  if (analytics.isError) return <p role="alert">Couldn't load your charts. <Button variant="outline" onClick={() => void analytics.refetch()}>Retry</Button></p>;
  if (!a) return null;
  const DAY = 86_400_000;
  const points = a.history.map(h => ({ x: Date.parse(h.at) / DAY, y: h.rating, title: `${h.contest}: ${h.rating}` }));
  const p = a.projection;
  const projection = p && a.deadline ? { x: Date.parse(`${a.deadline}T00:00:00Z`) / DAY, expected: p.expected, low: p.low, high: p.high } : null;
  const reach = p?.reachDays != null ? new Date(Date.now() + p.reachDays * DAY).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : null;
  return <section aria-label="Rating trend and projection" className="space-y-6">
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="min-w-0 space-y-3 border-[3px] border-foreground bg-card p-5 shadow-hard xl:col-span-2">
        <h2 className="font-mono text-xs font-bold uppercase tracking-wide text-muted-foreground">Rating, target and projection</h2>
        {points.length ? <LineChart points={points} target={a.target} projection={projection}
          label={`Rating over ${points.length} contests, now ${a.rating ?? "unrated"}${a.target ? `, target ${a.target}` : ""}${p ? `, trend points to about ${p.expected} by the deadline` : ""}`} />
          : <p className="text-sm text-muted-foreground">Your rating line starts after your first rated contest.</p>}
        <p className="text-xs text-muted-foreground"><span className="mr-3 inline-flex items-center gap-1"><span className="h-0.5 w-5 bg-foreground" />your rating</span>
          {a.target && <span className="mr-3 inline-flex items-center gap-1"><span className="h-0.5 w-5 border-t-2 border-dashed border-[#B91C1C]" />target</span>}
          {projection && <span className="inline-flex items-center gap-1"><span className="h-3 w-5 bg-[#FBBF24]/60" />likely range if the trend holds</span>}</p>
      </div>
      <div className="min-w-0 space-y-3 border-[3px] border-foreground bg-highlight p-5 shadow-hard">
        <h2 className="font-mono text-xs font-bold uppercase tracking-wide">Where your trend points</h2>
        {!a.target ? <p className="text-sm">Set a target in <Link href="/settings" className="font-semibold underline">Settings</Link> to see a projection.</p>
          : !p ? <p className="text-sm">A projection needs at least two rated contests. Each contest you enter makes it sharper.</p>
          : <><p className="font-mono text-5xl font-bold leading-none">{p.expected}</p>
            <p className="text-sm">by {a.deadline} ({p.days} days), likely between <strong>{p.low}</strong> and <strong>{p.high}</strong>.</p>
            <p className="text-sm font-semibold">{p.expected >= a.target ? `On this trend you reach ${a.target}.` : reach ? `At this pace you'd reach ${a.target} around ${reach}.` : `This trend is flat or falling; ${a.target} needs a change of pace.`}</p>
            <p className="font-mono text-[11px] leading-relaxed">{p.basis}</p></>}
      </div>
    </div>
    <div className="min-w-0 space-y-3 border-[3px] border-foreground bg-card p-5 shadow-hard">
      <h2 className="font-mono text-xs font-bold uppercase tracking-wide text-muted-foreground">Last 30 days · {a.last30.solved} solved on {a.last30.activeDays} days</h2>
      <Bars data={a.daily.map(d => ({ label: d.day.slice(8), value: d.solved, title: `${d.day}: ${d.solved} solved, ${d.tried} tried` }))} every={5}
        label={`Problems solved per day over the last 30 days: ${a.last30.solved} in total`} color="#4ADE80" />
    </div>
  </section>;
}

export default function ProgressHistory() {
  const { user } = useAuth();
  const profile = useCfProfile(user!.id);
  const training = useTrainingOverview(user!.id);
  const [trainingBefore, setTrainingBefore] = useState<number | null>(null);
  const [trainingPrevious, setTrainingPrevious] = useState<(number | null)[]>([]);
  const trainingHistory = useQuery({ queryKey: ["/api/training/history", user!.id, trainingBefore], enabled: !!training.data?.goal,
    queryFn: async ({ signal }) => await (await apiRequest("GET", `/api/training/history?limit=50${trainingBefore ? `&beforeId=${trainingBefore}` : ""}`, undefined, signal)).json() as
      { assignment: { id: number; day: string; rating: number; status: string; outcome: string | null; independent: boolean | null;
        thinkingMs: number; pausedMs: number; implementationMs: number; hintUsed: boolean; editorialUsed: boolean; observation: string | null }; name: string; url: string | null }[] });
  const client = useQueryClient();
  const { toast } = useToast();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [submissionBefore, setSubmissionBefore] = useState<number | null>(null);
  const [previousPages, setPreviousPages] = useState<(number | null)[]>([]);
  const submissionPage = useQuery({ queryKey: ["/api/codeforces/submissions", user!.id, submissionBefore], enabled: !!profile.data,
    queryFn: async ({ signal }) => await (await apiRequest("GET", `/api/codeforces/submissions?limit=50${submissionBefore ? `&before=${submissionBefore}` : ""}`, undefined, signal)).json() as
      { id: number; problemName: string; problemRating: number | null; verdict: string | null; participantType: string; createdAt: string; problemContestId: number | null; problemIndex: string }[] });
  const key = ["/api/notes", user!.id];
  const notes = useQuery({ queryKey: key, queryFn: async ({ signal }) => noteSchema.array().parse(await (await apiRequest("GET", "/api/notes", undefined, signal)).json()) });
  const onError = (error: Error) => toast({ title: "Unable to save changes", description: error.message, variant: "destructive" });
  const create = useMutation({ mutationFn: (input: NoteInput) => apiRequest("POST", "/api/notes", input), onSuccess: async () => { setTitle(""); setBody(""); await client.invalidateQueries({ queryKey: key }); }, onError });
  const remove = useMutation({ mutationFn: (id: number) => apiRequest("DELETE", `/api/notes/${id}`), onSuccess: () => client.invalidateQueries({ queryKey: key }), onError });
  function submit(event: FormEvent) { event.preventDefault(); const input = noteInputSchema.safeParse({ title, body }); if (input.success) create.mutate(input.data); }

  return <div className="space-y-8">
    <PageHeading eyebrow="Your record" title="Progress and History" description="Public Codeforces results, your own timed training attempts and a private practice journal. Judge results and self-reported practice are shown separately." />
    {profile.isLoading && <p role="status">Loading Codeforces history…</p>}
    {profile.isError && <p role="alert">Could not load Codeforces history. <Button variant="outline" onClick={() => void profile.refetch()}>Retry</Button></p>}
    {profile.data === null && <StateCard icon={<ChartNoAxesCombined className="h-5 w-5" />} title="No imported Codeforces history" description="Connect a public handle in Training Settings to import ratings, contests and submissions. Journal entries below are personal notes."><Link href="/settings" className="text-sm font-semibold text-primary hover:underline">Connect a handle</Link></StateCard>}
    {profile.data && <ProgressCharts userId={user!.id} />}
    {profile.data && <section className="grid gap-4 lg:grid-cols-2"><Card><CardHeader><CardTitle>Rated contests</CardTitle><CardDescription>{profile.data.ratingHistory.length} official rating changes</CardDescription></CardHeader><CardContent className="space-y-3 text-sm">{profile.data.ratingHistory.length === 0 && <p>No rated contest history is available.</p>}{profile.data.ratingHistory.slice(0, 15).map(item => <div key={item.contestId} className="border-b pb-2"><span className="font-medium">{item.contestName}</span><p className="text-muted-foreground">{new Date(item.updatedAt).toLocaleDateString()} · Rank {item.rank} · {item.oldRating} → {item.newRating}</p></div>)}</CardContent></Card><Card><CardHeader><CardTitle>Recent submissions</CardTitle><CardDescription>Public submission history, including repeated attempts and unsolved problems</CardDescription></CardHeader><CardContent className="space-y-3 text-sm">{profile.data.recentSubmissions.length === 0 && <p>No public submissions were returned.</p>}{profile.data.recentSubmissions.map(item => <div key={item.id} className="border-b pb-2"><div className="font-medium">{item.problemUrl ? <a href={item.problemUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">{item.problemName}</a> : item.problemName}</div><p className="text-muted-foreground">{item.problemRating ?? "Unrated"} · {item.verdict ?? "Pending"} · {item.participantType} · {new Date(item.createdAt).toLocaleString()}</p></div>)}</CardContent></Card><Card className="lg:col-span-2"><CardHeader><CardTitle>Contest participation</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">{profile.data.contestParticipation.length === 0 && <p>No contest participation is available.</p>}{profile.data.contestParticipation.slice(0, 20).map(item => <p key={`${item.contestId}:${item.participantType}`}><span className="font-medium">{item.name ?? `Contest ${item.contestId}`}</span> · {item.participantType} · {item.submissions} submissions · {item.accepted} accepted{item.rated ? " · rated event" : ""}{item.firstAcceptedFromContestStartSeconds !== null ? ` · first acceptance ${Math.floor(item.firstAcceptedFromContestStartSeconds / 60)} min after contest start` : ""}</p>)}<p className="text-muted-foreground">Time from contest start is not exact problem thinking time. Acceptance does not prove independent solving.</p></CardContent></Card></section>}
    {profile.data && <Card><CardHeader><CardTitle>All submissions</CardTitle><CardDescription>Browse the stored public history in pages of 50, including ratings outside the training range.</CardDescription></CardHeader><CardContent className="space-y-3 text-sm">{submissionPage.isLoading && <p role="status">Loading submissions…</p>}{submissionPage.isError && <p role="alert">Could not load submissions. <Button variant="outline" onClick={() => void submissionPage.refetch()}>Retry</Button></p>}{submissionPage.data?.length === 0 && <p>No submissions on this page.</p>}{submissionPage.data?.map(item => <div key={item.id} className="border-b pb-2"><span className="font-medium">{item.problemName}</span><p className="text-muted-foreground">{item.problemRating ?? "Unrated"} · {item.verdict ?? "Pending"} · {item.participantType} · {new Date(item.createdAt).toLocaleString()}</p></div>)}<div className="flex gap-2"><Button variant="outline" disabled={previousPages.length === 0} onClick={() => { setSubmissionBefore(previousPages[previousPages.length - 1]); setPreviousPages(previousPages.slice(0, -1)); }}>Previous</Button><Button variant="outline" disabled={!submissionPage.data || submissionPage.data.length < 50} onClick={() => { setPreviousPages([...previousPages, submissionBefore]); setSubmissionBefore(submissionPage.data![submissionPage.data!.length - 1].id); }}>Next</Button></div></CardContent></Card>}
    {training.isLoading && <p role="status">Loading practice progress…</p>}
    {training.isError && <p role="alert">Could not load practice progress. <Button variant="outline" onClick={() => void training.refetch()}>Retry</Button></p>}
    {training.data?.goal && training.data.progress && <Card><CardHeader><CardTitle>Independent practice by difficulty band</CardTitle><CardDescription>Heuristic advancement needs at least three distinct independent solves in a band, a 70% success rate, and a median recorded active-time ratio at or below 90% of planned time. These are self-reports, not verified independent solves.</CardDescription></CardHeader><CardContent className="grid gap-2 text-sm sm:grid-cols-3">{[...new Set([...training.data.progress.bandStats.map(value => value.band), training.data.progress.currentTrainingBand])].sort((a, b) => a - b).map(band => { const item = training.data!.progress!.bandStats.find(value => value.band === band); return <div key={band} className="border-2 border-foreground bg-card p-3"><strong>{band}</strong><p className="text-muted-foreground">{item?.independentSolved ?? 0} independent of {item?.attempted ?? 0} attempted · {item?.readyToAdvance ? "advancement evidence met" : "building evidence"}</p></div>; })}</CardContent></Card>}
    {training.data?.goal && <Card><CardHeader><CardTitle>Recorded training attempts</CardTitle><CardDescription>Personal timer records and self-reported outcomes; separate from Codeforces judge submissions.</CardDescription></CardHeader><CardContent className="space-y-3 text-sm">{trainingHistory.isLoading && <p role="status">Loading training attempts…</p>}{trainingHistory.isError && <p role="alert">Could not load training attempts. <Button variant="outline" onClick={() => void trainingHistory.refetch()}>Retry</Button></p>}{trainingHistory.data?.length === 0 && <p>No recorded assignments yet. Generate a session in Today's Training.</p>}{trainingHistory.data?.map(({ assignment, name, url }) => <div key={assignment.id} className="border-b pb-2"><span className="font-medium">{url ? <a href={url} target="_blank" rel="noreferrer" className="text-primary hover:underline">{name}</a> : name}</span><p className="text-muted-foreground">{assignment.day} · {assignment.rating} · {assignment.status} · {assignment.outcome ?? "no outcome"} · {Math.round(assignment.thinkingMs / 60000)} min thinking · {Math.round(assignment.implementationMs / 60000)} min implementing · {Math.round(assignment.pausedMs / 60000)} min paused{assignment.outcome === "solved" ? assignment.independent ? " · self-reported independent" : " · not independent" : ""}</p>{assignment.observation && <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{assignment.observation}</p>}</div>)}<div className="flex gap-2"><Button variant="outline" disabled={trainingPrevious.length === 0} onClick={() => { setTrainingBefore(trainingPrevious[trainingPrevious.length - 1]); setTrainingPrevious(trainingPrevious.slice(0, -1)); }}>Previous</Button><Button variant="outline" disabled={!trainingHistory.data || trainingHistory.data.length < 50} onClick={() => { setTrainingPrevious([...trainingPrevious, trainingBefore]); setTrainingBefore(trainingHistory.data![trainingHistory.data!.length - 1].assignment.id); }}>Next</Button></div></CardContent></Card>}
    <Card className=""><CardHeader><CardTitle className="flex items-center gap-2 text-xl"><BookOpenText className="h-5 w-5 text-primary" aria-hidden="true" />Private practice journal</CardTitle><CardDescription>Capture what you learned on your own. Only your account can access these notes; up to 100 recent entries are shown.</CardDescription></CardHeader><CardContent>
      <form onSubmit={submit} className="space-y-4"><div className="space-y-2"><Label htmlFor="note-title">Title</Label><Input id="note-title" value={title} onChange={event => setTitle(event.target.value)} maxLength={100} required /></div><div className="space-y-2"><Label htmlFor="note-body">Reflection</Label><Textarea id="note-body" value={body} onChange={event => setBody(event.target.value)} maxLength={2000} /></div><Button type="submit" disabled={create.isPending || !title.trim()}>{create.isPending ? "Saving…" : "Save note"}</Button></form>
      <div className="mt-8 space-y-3" aria-live="polite">
        {notes.isLoading && <><span className="sr-only">Loading notes</span><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></>}
        {notes.isError && <div role="alert" className="space-y-3"><p className="text-sm">Unable to load your notes.</p><Button variant="outline" onClick={() => void notes.refetch()}>Retry</Button></div>}
        {notes.data?.length === 0 && <p className="border-2 border-dashed border-foreground bg-card p-6 text-sm text-muted-foreground">No journal entries yet. Add a reflection after your next practice session.</p>}
        {notes.data?.map(note => <article key={note.id} className="flex flex-col justify-between gap-3 border-2 border-foreground bg-card p-4 sm:flex-row sm:items-start"><div className="min-w-0"><h3 className="break-words font-semibold">{note.title}</h3><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">{note.body}</p></div><Button variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate(note.id)} aria-label={`Delete ${note.title}`}>Delete</Button></article>)}
      </div>
    </CardContent></Card>
  </div>;
}

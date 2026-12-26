// Progress opens with one answer: is the student on track for their target? The long lists wait in their own tabs.
import { Bars, LineChart } from "@/components/charts";
import { NextSteps, TrackAnswer, useGoalTrack } from "@/components/progress-track";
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
import { Link, useLocation, useSearch } from "wouter";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTrainingOverview } from "@/lib/training";

type ProfileQuery = ReturnType<typeof useCfProfile>;

function ProgressCharts({ userId }: { userId: number }) {
  const analytics = useAnalytics(userId);
  const a = analytics.data;
  if (analytics.isLoading) return <Skeleton className="h-72" />;
  if (analytics.isError) return <p role="alert">Couldn't load your charts. <Button variant="outline" onClick={() => void analytics.refetch()}>Retry</Button></p>;
  if (!a) return null;
  const DAY = 86_400_000;
  const points = a.history.map(h => ({ x: Date.parse(h.at) / DAY, y: h.rating, title: `${h.contest}: ${h.rating}` }));
  const deadline = a.target && a.deadline ? Date.parse(a.deadline) / DAY : null;
  const today = Date.now() / DAY, range = a.likely && { from: today, x: today + a.likely.days, low: a.likely.low, high: a.likely.high };
  return <>
    <section aria-label="Rating and target" className="min-w-0 space-y-3 border-[3px] border-foreground bg-card p-5 shadow-hard">
      <h2 className="font-mono text-xs font-bold uppercase tracking-wide text-muted-foreground">Rating and target</h2>
      {points.length ? <LineChart points={points} target={a.target} deadline={deadline} range={range}
        label={`Rating over ${points.length} contests, now ${a.rating ?? "unrated"}${a.target ? `, target ${a.target} by ${a.deadline}` : ""}${a.likely ? `, likely ${a.likely.low} to ${a.likely.high} in ${a.likely.days} days` : ""}`} />
        : <p className="text-sm text-muted-foreground">Your rating line starts after your first rated contest.</p>}
      {a.likely && <p className="text-sm">In {a.likely.days} days, 8 in 10 people like you were between about <strong>{a.likely.low}</strong> and <strong>{a.likely.high}</strong>. This is for people who entered at least one rated contest in that time. It's based on past contests and isn't a promise.</p>}
    </section>
    <section aria-label="Last 30 days" className="min-w-0 space-y-3 border-[3px] border-foreground bg-card p-5 shadow-hard">
      <h2 className="font-mono text-xs font-bold uppercase tracking-wide text-muted-foreground">Last 30 days · {a.last30.solved} solved on {a.last30.activeDays} days</h2>
      <Bars data={a.daily.map(d => ({ label: d.day.slice(8), value: d.solved, title: `${d.day}: ${d.solved} solved, ${d.tried} tried` }))} every={5}
        label={`Problems solved per day over the last 30 days: ${a.last30.solved} in total`} color="#4ADE80" />
    </section>
  </>;
}

function Overview({ userId, profile }: { userId: number; profile: ProfileQuery }) {
  const track = useGoalTrack(userId);
  if (profile.isLoading) return <p role="status">Loading Codeforces history…</p>;
  if (profile.isError) return <p role="alert">Could not load Codeforces history. <Button variant="outline" onClick={() => void profile.refetch()}>Retry</Button></p>;
  if (!profile.data) return <StateCard icon={<ChartNoAxesCombined className="h-5 w-5" />} title="No imported Codeforces history" description="Connect your public Codeforces handle to see whether you're on track for a target rating."><Link href="/settings" className="text-sm font-semibold text-primary hover:underline">Connect a handle</Link></StateCard>;
  return <div className="space-y-6">
    {track.isLoading ? <Skeleton className="h-64" /> : track.isError ? <p role="alert">Couldn't check your target. <Button variant="outline" onClick={() => void track.refetch()}>Retry</Button></p>
      : track.data ? <><TrackAnswer track={track.data} /><NextSteps userId={userId} track={track.data} /></>
      : <StateCard icon={<ChartNoAxesCombined className="h-5 w-5" />} title="No target yet" description="Set a target rating and a date to see whether you're on track."><Link href="/settings" className="text-sm font-semibold text-primary hover:underline">Set your target</Link></StateCard>}
    <ProgressCharts userId={userId} />
  </div>;
}

function History({ userId, profile }: { userId: number; profile: ProfileQuery }) {
  const training = useTrainingOverview(userId);
  const [trainingBefore, setTrainingBefore] = useState<number | null>(null);
  const [trainingPrevious, setTrainingPrevious] = useState<(number | null)[]>([]);
  const trainingHistory = useQuery({ queryKey: ["/api/training/history", userId, trainingBefore], enabled: !!training.data?.goal,
    queryFn: async ({ signal }) => await (await apiRequest("GET", `/api/training/history?limit=50${trainingBefore ? `&beforeId=${trainingBefore}` : ""}`, undefined, signal)).json() as
      { assignment: { id: number; day: string; rating: number; status: string; outcome: string | null; independent: boolean | null;
        thinkingMs: number; pausedMs: number; implementationMs: number; hintUsed: boolean; editorialUsed: boolean; observation: string | null }; name: string; url: string | null }[] });
  const [submissionBefore, setSubmissionBefore] = useState<number | null>(null);
  const [previousPages, setPreviousPages] = useState<(number | null)[]>([]);
  const submissionPage = useQuery({ queryKey: ["/api/codeforces/submissions", userId, submissionBefore], enabled: !!profile.data,
    queryFn: async ({ signal }) => await (await apiRequest("GET", `/api/codeforces/submissions?limit=50${submissionBefore ? `&before=${submissionBefore}` : ""}`, undefined, signal)).json() as
      { id: number; problemName: string; problemRating: number | null; verdict: string | null; participantType: string; createdAt: string; problemContestId: number | null; problemIndex: string }[] });
  return <div className="space-y-8">
    {profile.data === null && <p>No Codeforces handle is connected yet. <Link href="/settings" className="text-primary">Connect a handle</Link></p>}
    {profile.data && <section className="grid gap-4 lg:grid-cols-2"><Card><CardHeader><CardTitle>Rated contests</CardTitle><CardDescription>{profile.data.ratingHistory.length} official rating changes</CardDescription></CardHeader><CardContent className="space-y-3 text-sm">{profile.data.ratingHistory.length === 0 && <p>No rated contest history is available.</p>}{profile.data.ratingHistory.slice(0, 15).map(item => <div key={item.contestId} className="border-b pb-2"><span className="font-medium">{item.contestName}</span><p className="text-muted-foreground">{new Date(item.updatedAt).toLocaleDateString()} · Rank {item.rank} · {item.oldRating} → {item.newRating}</p></div>)}</CardContent></Card><Card><CardHeader><CardTitle>Recent submissions</CardTitle><CardDescription>Public submission history, including repeated attempts and unsolved problems</CardDescription></CardHeader><CardContent className="space-y-3 text-sm">{profile.data.recentSubmissions.length === 0 && <p>No public submissions were returned.</p>}{profile.data.recentSubmissions.map(item => <div key={item.id} className="border-b pb-2"><div className="font-medium">{item.problemUrl ? <a href={item.problemUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">{item.problemName}</a> : item.problemName}</div><p className="text-muted-foreground">{item.problemRating ?? "Unrated"} · {item.verdict ?? "Pending"} · {item.participantType} · {new Date(item.createdAt).toLocaleString()}</p></div>)}</CardContent></Card><Card className="lg:col-span-2"><CardHeader><CardTitle>Contest participation</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">{profile.data.contestParticipation.length === 0 && <p>No contest participation is available.</p>}{profile.data.contestParticipation.slice(0, 20).map(item => <p key={`${item.contestId}:${item.participantType}`}><span className="font-medium">{item.name ?? `Contest ${item.contestId}`}</span> · {item.participantType} · {item.submissions} submissions · {item.accepted} accepted{item.rated ? " · rated event" : ""}{item.firstAcceptedFromContestStartSeconds !== null ? ` · first acceptance ${Math.floor(item.firstAcceptedFromContestStartSeconds / 60)} min after contest start` : ""}</p>)}<p className="text-muted-foreground">Time from contest start is not exact problem thinking time. Acceptance does not prove independent solving.</p></CardContent></Card></section>}
    {profile.data && <Card><CardHeader><CardTitle>All submissions</CardTitle><CardDescription>Browse the stored public history in pages of 50, including ratings outside the training range.</CardDescription></CardHeader><CardContent className="space-y-3 text-sm">{submissionPage.isLoading && <p role="status">Loading submissions…</p>}{submissionPage.isError && <p role="alert">Could not load submissions. <Button variant="outline" onClick={() => void submissionPage.refetch()}>Retry</Button></p>}{submissionPage.data?.length === 0 && <p>No submissions on this page.</p>}{submissionPage.data?.map(item => <div key={item.id} className="border-b pb-2"><span className="font-medium">{item.problemName}</span><p className="text-muted-foreground">{item.problemRating ?? "Unrated"} · {item.verdict ?? "Pending"} · {item.participantType} · {new Date(item.createdAt).toLocaleString()}</p></div>)}<div className="flex gap-2"><Button variant="outline" disabled={previousPages.length === 0} onClick={() => { setSubmissionBefore(previousPages[previousPages.length - 1]); setPreviousPages(previousPages.slice(0, -1)); }}>Previous</Button><Button variant="outline" disabled={!submissionPage.data || submissionPage.data.length < 50} onClick={() => { setPreviousPages([...previousPages, submissionBefore]); setSubmissionBefore(submissionPage.data![submissionPage.data!.length - 1].id); }}>Next</Button></div></CardContent></Card>}
    {training.isLoading && <p role="status">Loading practice progress…</p>}
    {training.isError && <p role="alert">Could not load practice progress. <Button variant="outline" onClick={() => void training.refetch()}>Retry</Button></p>}
    {training.data?.goal && training.data.progress && <Card><CardHeader><CardTitle>Independent practice by difficulty band</CardTitle><CardDescription>Heuristic advancement needs at least three distinct independent solves in a band, a 70% success rate, and a median recorded active-time ratio at or below 90% of planned time. These are self-reports, not verified independent solves.</CardDescription></CardHeader><CardContent className="grid gap-2 text-sm sm:grid-cols-3">{[...new Set([...training.data.progress.bandStats.map(value => value.band), training.data.progress.currentTrainingBand])].sort((a, b) => a - b).map(band => { const item = training.data!.progress!.bandStats.find(value => value.band === band); return <div key={band} className="border-2 border-foreground bg-card p-3"><strong>{band}</strong><p className="text-muted-foreground">{item?.independentSolved ?? 0} independent of {item?.attempted ?? 0} attempted · {item?.readyToAdvance ? "advancement evidence met" : "building evidence"}</p></div>; })}</CardContent></Card>}
    {training.data?.goal && <Card><CardHeader><CardTitle>Recorded training attempts</CardTitle><CardDescription>Personal timer records and self-reported outcomes; separate from Codeforces judge submissions.</CardDescription></CardHeader><CardContent className="space-y-3 text-sm">{trainingHistory.isLoading && <p role="status">Loading training attempts…</p>}{trainingHistory.isError && <p role="alert">Could not load training attempts. <Button variant="outline" onClick={() => void trainingHistory.refetch()}>Retry</Button></p>}{trainingHistory.data?.length === 0 && <p>No recorded assignments yet. Generate a session in Today's Training.</p>}{trainingHistory.data?.map(({ assignment, name, url }) => <div key={assignment.id} className="border-b pb-2"><span className="font-medium">{url ? <a href={url} target="_blank" rel="noreferrer" className="text-primary hover:underline">{name}</a> : name}</span><p className="text-muted-foreground">{assignment.day} · {assignment.rating} · {assignment.status} · {assignment.outcome ?? "no outcome"} · {Math.round(assignment.thinkingMs / 60000)} min thinking · {Math.round(assignment.implementationMs / 60000)} min implementing · {Math.round(assignment.pausedMs / 60000)} min paused{assignment.outcome === "solved" ? assignment.independent ? " · self-reported independent" : " · not independent" : ""}</p>{assignment.observation && <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{assignment.observation}</p>}</div>)}<div className="flex gap-2"><Button variant="outline" disabled={trainingPrevious.length === 0} onClick={() => { setTrainingBefore(trainingPrevious[trainingPrevious.length - 1]); setTrainingPrevious(trainingPrevious.slice(0, -1)); }}>Previous</Button><Button variant="outline" disabled={!trainingHistory.data || trainingHistory.data.length < 50} onClick={() => { setTrainingPrevious([...trainingPrevious, trainingBefore]); setTrainingBefore(trainingHistory.data![trainingHistory.data!.length - 1].assignment.id); }}>Next</Button></div></CardContent></Card>}
  </div>;
}

function Journal({ userId }: { userId: number }) {
  const client = useQueryClient();
  const { toast } = useToast();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const key = ["/api/notes", userId];
  const notes = useQuery({ queryKey: key, queryFn: async ({ signal }) => noteSchema.array().parse(await (await apiRequest("GET", "/api/notes", undefined, signal)).json()) });
  const onError = (error: Error) => toast({ title: "Unable to save changes", description: error.message, variant: "destructive" });
  const create = useMutation({ mutationFn: (input: NoteInput) => apiRequest("POST", "/api/notes", input), onSuccess: async () => { setTitle(""); setBody(""); await client.invalidateQueries({ queryKey: key }); }, onError });
  const remove = useMutation({ mutationFn: (id: number) => apiRequest("DELETE", `/api/notes/${id}`), onSuccess: () => client.invalidateQueries({ queryKey: key }), onError });
  function submit(event: FormEvent) { event.preventDefault(); const input = noteInputSchema.safeParse({ title, body }); if (input.success) create.mutate(input.data); }

  return <Card><CardHeader><CardTitle className="flex items-center gap-2 text-xl"><BookOpenText className="h-5 w-5 text-primary" aria-hidden="true" />Private practice journal</CardTitle><CardDescription>Capture what you learned on your own. Only your account can access these notes; up to 100 recent entries are shown.</CardDescription></CardHeader><CardContent>
      <form onSubmit={submit} className="space-y-4"><div className="space-y-2"><Label htmlFor="note-title">Title</Label><Input id="note-title" value={title} onChange={event => setTitle(event.target.value)} maxLength={100} required /></div><div className="space-y-2"><Label htmlFor="note-body">Reflection</Label><Textarea id="note-body" value={body} onChange={event => setBody(event.target.value)} maxLength={2000} /></div><Button type="submit" disabled={create.isPending || !title.trim()}>{create.isPending ? "Saving…" : "Save note"}</Button></form>
      <div className="mt-8 space-y-3" aria-live="polite">
        {notes.isLoading && <><span className="sr-only">Loading notes</span><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></>}
        {notes.isError && <div role="alert" className="space-y-3"><p className="text-sm">Unable to load your notes.</p><Button variant="outline" onClick={() => void notes.refetch()}>Retry</Button></div>}
        {notes.data?.length === 0 && <p className="border-2 border-dashed border-foreground bg-card p-6 text-sm text-muted-foreground">No journal entries yet. Add a reflection after your next practice session.</p>}
        {notes.data?.map(note => <article key={note.id} className="flex flex-col justify-between gap-3 border-2 border-foreground bg-card p-4 sm:flex-row sm:items-start"><div className="min-w-0"><h3 className="break-words font-semibold">{note.title}</h3><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">{note.body}</p></div><Button variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate(note.id)} aria-label={`Delete ${note.title}`}>Delete</Button></article>)}
      </div>
    </CardContent></Card>;
}

const TABS = [["overview", "Overview"], ["history", "History"], ["journal", "Journal"]] as const;
export default function ProgressHistory() {
  const { user } = useAuth();
  const profile = useCfProfile(user!.id);
  const [, navigate] = useLocation(); const asked = new URLSearchParams(useSearch()).get("tab");
  const tab = TABS.find(([id]) => id === asked)?.[0] ?? "overview";
  return <div className="space-y-6">
    <PageHeading eyebrow="only you can see this page" title="Progress" description="Where you stand on your target, and what to work on next." />
    <Tabs value={tab} onValueChange={next => navigate(next === "overview" ? "/progress" : `/progress?tab=${next}`, { replace: true })}>
      <TabsList aria-label="Progress">{TABS.map(([id, label]) => <TabsTrigger key={id} value={id}>{label}</TabsTrigger>)}</TabsList>
      <TabsContent value="overview" className="mt-6"><Overview userId={user!.id} profile={profile} /></TabsContent>
      <TabsContent value="history" className="mt-6"><History userId={user!.id} profile={profile} /></TabsContent>
      <TabsContent value="journal" className="mt-6"><Journal userId={user!.id} /></TabsContent>
    </Tabs>
  </div>;
}

import { AskCoach, CoachInbox, useCoachNotifications } from "@/components/coach-requests";
import { BlitzTab, ClubChat, ContestsTab, Leaderboard } from "@/components/club-world";
// /clubs/:id — role-first club page (docs/CLUB_PLATFORM_PLAN.md D20-D32).
import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth, useIsFaculty } from "@/hooks/use-auth";
import { ClubCalendarTab } from "@/components/club-calendar";
import { ClubLibraryTab } from "@/components/club-library";
import { ClubActivity } from "@/components/club-activity";
import { getJson, minutesAgo, refreshClubs, roleLabel, send, shortDate,
  type Assignment, type ClubDetail, type Comment, type Invite, type Member, type StudentRow, type Summary } from "@/lib/clubs";
import { parseProblemRef, type ClubRole } from "@shared/clubs";
import type { ClubSheet, SheetProgress } from "@/lib/sheets";
import { ProgressBar } from "@/pages/sheets";

const err = (error: unknown) => (error as Error | null)?.message;
// Same rule as the server's overdue count: due before today (local date).
const isOverdue = (dueOn: string) => dueOn < new Date().toLocaleDateString("en-CA");
function useClubQuery<T>(url: string, enabled = true) {
  return useQuery({ queryKey: [url], queryFn: ({ signal }) => getJson<T>(url, signal), enabled });
}
function Problem({ a }: { a: Pick<Assignment, "problemName" | "problemRating" | "url" | "problemKey"> }) {
  const label = <>{a.problemName}{a.problemRating ? <span className="text-muted-foreground"> · {a.problemRating}</span> : null}</>;
  return a.url ? <a href={a.url} target="_blank" rel="noreferrer" className="font-medium text-primary underline-offset-4 hover:underline">{label}</a> : <span className="font-medium">{label}</span>;
}

// ---- comment thread (D32): inline, oldest first, draft kept across refetches ----------------
function Thread({ clubId, assignmentId }: { clubId: number; assignmentId: number }) {
  const client = useQueryClient(); const url = `/api/clubs/${clubId}/assignments/${assignmentId}/comments`;
  const thread = useClubQuery<Comment[]>(url);
  const [draft, setDraft] = useState("");
  const post = useMutation({ mutationFn: () => send("POST", url, { body: draft }),
    onSuccess: async () => { setDraft(""); await client.invalidateQueries({ queryKey: [url] }); await refreshClubs(client); } });
  return <div className="space-y-3 border-t bg-muted/30 px-4 py-3">
    {thread.isLoading ? <Skeleton className="h-10" /> : thread.isError ? <p role="alert">Couldn't load comments.</p>
      : !thread.data?.length ? <p className="text-sm text-muted-foreground">No comments yet.</p>
      : <ol className="space-y-2">{thread.data.map(c => <li key={c.id} className="text-sm">
          <p><span className="font-medium">{c.authorName}</span> <span className="text-muted-foreground">@{c.authorUsername} · {new Date(c.createdAt).toLocaleString()}</span></p>
          <p className="whitespace-pre-wrap">{c.body}</p></li>)}</ol>}
    <form onSubmit={e => { e.preventDefault(); if (draft.trim()) post.mutate(); }} className="space-y-2">
      <Label htmlFor={`reply-${assignmentId}`} className="sr-only">Reply</Label>
      <Textarea id={`reply-${assignmentId}`} value={draft} onChange={e => setDraft(e.target.value)} maxLength={2000} rows={2} placeholder="Write a reply"
        aria-describedby={post.isError ? `reply-error-${assignmentId}` : undefined} />
      <div className="flex items-center gap-3"><Button type="submit" size="sm" disabled={!draft.trim() || post.isPending}>{post.isPending ? "Sending…" : "Send"}</Button>
        {post.isError && <p id={`reply-error-${assignmentId}`} role="alert" className="text-sm text-destructive">Couldn't send. Try again.</p>}</div>
    </form>
  </div>;
}

// ---- assignments (D17, D30) ---------------------------------------------------------------
function AssignForm({ clubId, students }: { clubId: number; students: StudentRow[] }) {
  const client = useQueryClient(); const { toast } = useToast();
  const [query, setQuery] = useState(""); const [target, setTarget] = useState("all"); const [dueOn, setDueOn] = useState(""); const [note, setNote] = useState("");
  const ref = parseProblemRef(query);
  const lookup = useQuery({ queryKey: [`/api/clubs/${clubId}/problems/lookup`, query.trim()], enabled: !!ref,
    queryFn: ({ signal }) => getJson<{ key: string; name: string; rating: number | null }>(`/api/clubs/${clubId}/problems/lookup?q=${encodeURIComponent(query.trim())}`, signal) });
  const count = target === "all" ? students.length : 1;
  const assign = useMutation({ mutationFn: () => send<{ assigned: number }>("POST", `/api/clubs/${clubId}/assignments`,
      { problemKey: lookup.data!.key, students: target === "all" ? "all" : [Number(target)], ...(dueOn ? { dueOn } : {}), ...(note.trim() ? { note } : {}) }),
    onSuccess: async ({ assigned }) => { setQuery(""); setNote(""); setDueOn(""); toast({ title: `Assigned to ${assigned} ${assigned === 1 ? "student" : "students"}` }); await refreshClubs(client); } });
  return <form onSubmit={e => { e.preventDefault(); if (lookup.data) assign.mutate(); }} className="grid gap-3 border-2 border-foreground bg-card p-4 md:grid-cols-2" aria-labelledby="assign-heading">
    <h3 id="assign-heading" className="font-semibold md:col-span-2">Assign a problem</h3>
    <div className="space-y-1"><Label htmlFor="problem">Problem</Label>
      <Input id="problem" value={query} onChange={e => setQuery(e.target.value)} placeholder="1850C or a Codeforces link" aria-describedby="problem-status" />
      <p id="problem-status" className="min-h-5 text-sm text-muted-foreground" aria-live="polite">
        {!query.trim() ? "" : !ref ? "Enter a problem like 1850C or paste its link" : lookup.isLoading ? "Looking it up…"
          : lookup.isError ? err(lookup.error) : lookup.data ? `${lookup.data.name}${lookup.data.rating ? `, ${lookup.data.rating}` : ""}` : ""}</p></div>
    <div className="space-y-1"><Label htmlFor="assign-for">For</Label>
      <Select value={target} onValueChange={setTarget}><SelectTrigger id="assign-for"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="all">All students ({students.length})</SelectItem>
          {students.map(s => <SelectItem key={s.userId} value={String(s.userId)}>{s.name} (@{s.username})</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-1"><Label htmlFor="due-on">Due date (optional)</Label><Input id="due-on" type="date" value={dueOn} onChange={e => setDueOn(e.target.value)} /></div>
    <div className="space-y-1"><Label htmlFor="assign-note">Note (optional)</Label><Input id="assign-note" value={note} onChange={e => setNote(e.target.value)} maxLength={500} /></div>
    <div className="flex flex-wrap items-center gap-3 md:col-span-2">
      <Button type="submit" disabled={!lookup.data || !count || assign.isPending}>{`Assign to ${count} ${count === 1 ? "student" : "students"}`}</Button>
      {!students.length && <p className="text-sm text-muted-foreground">No students yet. Share an invite code first.</p>}
      {assign.isError && <p role="alert" className="text-sm text-destructive">{err(assign.error)}</p>}</div>
  </form>;
}

function AssignmentList({ clubId, role }: { clubId: number; role: ClubRole }) {
  const client = useQueryClient(); const url = `/api/clubs/${clubId}/assignments`;
  const data = useClubQuery<{ assignments: Assignment[]; lastSyncedAt: string | null }>(url);
  const [open, setOpen] = useState<number | null>(null);
  const toggle = useMutation({ mutationFn: (a: Assignment) => send("PATCH", `${url}/${a.id}`, { done: !a.done }), onSuccess: () => refreshClubs(client) });
  if (data.isLoading) return <div className="space-y-2"><Skeleton className="h-14" /><Skeleton className="h-14" /></div>;
  if (data.isError) return <p role="alert">Couldn't load assignments. <button type="button" className="text-primary underline-offset-4 hover:underline" onClick={() => void data.refetch()}>Try again</button></p>;
  const items = data.data!.assignments;
  return <div className="space-y-2">
    {role === "student" && <p className="text-sm text-muted-foreground">Solved on Codeforces? It's marked done after your next sync{data.data!.lastSyncedAt ? ` (last synced ${minutesAgo(data.data!.lastSyncedAt)})` : ""}.</p>}
    {!items.length ? <p className="border-2 border-dashed border-foreground bg-card p-6 text-muted-foreground">{role === "student" ? "No assignments yet." : "No assignments yet. Assign a problem above."}</p>
      : <ul className="divide-y-2 divide-foreground border-[3px] border-foreground bg-card shadow-hard">{items.map(a => <li key={a.id}>
          <div className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2">
            {role === "student" && <label className="-ml-3 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
              <input type="checkbox" checked={a.done} disabled={a.autoDone || toggle.isPending} onChange={() => toggle.mutate(a)}
                className="h-5 w-5 accent-primary" aria-label={`Mark ${a.problemName} ${a.done ? "not done" : "done"}`} /></label>}
            <div className="min-w-0 flex-1"><p><Problem a={a} />{role !== "student" && <span className="text-muted-foreground"> · {a.studentName}</span>}</p>
              <p className="text-sm text-muted-foreground">{a.done ? (a.autoDone ? "Done · solved on Codeforces" : "Done") : a.dueOn ? (isOverdue(a.dueOn) ? <span className="font-medium text-destructive">Overdue · was due {shortDate(a.dueOn)}</span> : `Due ${shortDate(a.dueOn)}`) : "No due date"}{a.note ? ` · ${a.note}` : ""}</p></div>
            <Button variant="ghost" size="sm" className="min-h-11" aria-expanded={open === a.id} aria-controls={`thread-${a.id}`} onClick={() => setOpen(open === a.id ? null : a.id)}>
              Comments{a.hasNew && <Badge variant="secondary" className="ml-2">new</Badge>}</Button>
          </div>
          {open === a.id && <div id={`thread-${a.id}`}><Thread clubId={clubId} assignmentId={a.id} /></div>}
        </li>)}</ul>}
  </div>;
}

// ---- students and the summary (D14, D20, D26) ---------------------------------------------
function SummaryPanel({ clubId, userId }: { clubId: number; userId: number }) {
  const data = useClubQuery<Summary>(`/api/clubs/${clubId}/students/${userId}/summary`);
  if (data.isLoading) return <Skeleton className="h-32" />;
  if (data.isError) return <p role="alert" className="text-muted-foreground">{err(data.error)}</p>;
  const { student, ratingHistory, recentSubmissions } = data.data!;
  return <section aria-label={`${student.name} summary`} className="space-y-3 border-[3px] border-foreground bg-card p-4 shadow-hard">
    <h3 className="font-semibold">{student.name} <span className="font-normal text-muted-foreground">@{student.username}</span></h3>
    {!student.handle ? <p className="text-muted-foreground">No Codeforces handle connected yet.</p> : <>
      <p>Rating <span className="font-semibold tabular-nums">{student.rating ?? "unrated"}</span>{student.maxRating ? <span className="text-muted-foreground"> · max {student.maxRating}</span> : null}
        <span className="text-muted-foreground"> · {student.handle}{student.lastSyncedAt ? ` · synced ${minutesAgo(student.lastSyncedAt)}` : ""}</span></p>
      {ratingHistory.length > 0 && <p className="text-sm text-muted-foreground">Last contests: {ratingHistory.slice(-5).map(r => `${r.rating}`).join(" → ")}</p>}
      <div><h4 className="text-sm font-medium">Recent submissions</h4>
        {!recentSubmissions.length ? <p className="text-sm text-muted-foreground">None imported yet.</p>
          : <ul className="text-sm">{recentSubmissions.slice(0, 10).map((s, i) => <li key={i} className="flex justify-between gap-3 border-b py-1 last:border-0">
              <span className="truncate">{s.problemName}{s.problemRating ? ` (${s.problemRating})` : ""}</span>
              <span className={s.verdict === "OK" ? "text-primary" : "text-muted-foreground"}>{s.verdict === "OK" ? "Accepted" : s.verdict ?? "—"}</span></li>)}</ul>}</div></>}
  </section>;
}

function StudentsTab({ clubId, isOwner }: { clubId: number; isOwner: boolean }) {
  const data = useClubQuery<StudentRow[]>(`/api/clubs/${clubId}/students`);
  const client = useQueryClient();
  // C7 D61: staff make a student club lead; leads see the club activity view.
  const lead = useMutation({ mutationFn: (s: StudentRow) => send("PUT", `/api/clubs/${clubId}/members/${s.userId}/lead`, { lead: !s.lead }), onSuccess: () => refreshClubs(client) });
  const [selected, setSelected] = useState<number | null>(null);
  if (data.isLoading) return <Skeleton className="h-40" />;
  if (data.isError) return <p role="alert">Couldn't load students. <button type="button" className="text-primary underline-offset-4 hover:underline" onClick={() => void data.refetch()}>Try again</button></p>;
  const rows = data.data!;
  if (!rows.length) return <p className="border-2 border-dashed border-foreground bg-card p-6 text-muted-foreground">{isOwner ? "No students yet. Share an invite code from the Invite codes tab." : "No students yet."}</p>;
  const choose = (id: number) => setSelected(selected === id ? null : id);
  return <div className="space-y-4">
    {lead.isError && <p role="alert" className="text-sm text-destructive">{err(lead.error)}</p>}
    <Table className="hidden md:table"><TableHeader><TableRow><TableHead>Student</TableHead><TableHead>Rating</TableHead><TableHead>Open</TableHead><TableHead>Overdue</TableHead><TableHead>Club lead</TableHead><TableHead><span className="sr-only">Profile</span></TableHead></TableRow></TableHeader>
      <TableBody>{rows.map(s => <TableRow key={s.userId} data-state={selected === s.userId ? "selected" : undefined}>
        <TableCell><button type="button" className="text-left font-medium text-primary underline-offset-4 hover:underline" aria-expanded={selected === s.userId} onClick={() => choose(s.userId)}>{s.name}</button>
          <span className="block text-xs text-muted-foreground">@{s.username}</span></TableCell>
        <TableCell className="tabular-nums">{s.hasHandle ? s.rating ?? "unrated" : "No Codeforces handle"}</TableCell>
        <TableCell className="tabular-nums">{s.open}</TableCell><TableCell className="tabular-nums">{s.overdue ? <Badge variant="destructive">{s.overdue} overdue</Badge> : "0"}</TableCell>
        <TableCell><label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-[hsl(var(--primary))]" checked={s.lead}
          disabled={lead.isPending} onChange={() => lead.mutate(s)} aria-label={`${s.name} is club lead`} />{s.lead ? "Lead" : ""}</label></TableCell>
        <TableCell><Link href={`/clubs/${clubId}/students/${s.userId}`} className="font-semibold text-primary underline-offset-4 hover:underline">Open profile</Link></TableCell>
      </TableRow>)}</TableBody></Table>
    <ul className="divide-y-2 divide-foreground border-[3px] border-foreground bg-card shadow-hard md:hidden">{rows.map(s => <li key={s.userId}>
      <button type="button" className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2 text-left" aria-expanded={selected === s.userId} onClick={() => choose(s.userId)}>
        <span><span className="block font-medium">{s.name}</span><span className="block text-sm text-muted-foreground">{s.hasHandle ? s.rating ?? "unrated" : "No handle"} · {s.open} open</span></span>
        {s.overdue ? <Badge variant="destructive">{s.overdue} overdue</Badge> : null}</button>
      <div className="flex items-center justify-between gap-3 px-4 pb-3"><Link href={`/clubs/${clubId}/students/${s.userId}`} className="inline-flex min-h-11 items-center font-semibold text-primary">Open profile</Link>
        <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={s.lead} disabled={lead.isPending} onChange={() => lead.mutate(s)} />Club lead</label></div></li>)}</ul>
    {selected && <SummaryPanel clubId={clubId} userId={selected} />}
  </div>;
}

// ---- members (owner, D16, D29) --------------------------------------------------------------
type Pending = { kind: "role"; member: Member; role: ClubRole } | { kind: "remove"; member: Member } | null;
function MembersTab({ club }: { club: ClubDetail }) {
  const client = useQueryClient(); const [, navigate] = useLocation(); const { user } = useAuth();
  const data = useClubQuery<Member[]>(`/api/clubs/${club.id}/members`);
  const [pending, setPending] = useState<Pending>(null); const [deleting, setDeleting] = useState(false); const [confirmName, setConfirmName] = useState("");
  const act = useMutation({ mutationFn: (p: NonNullable<Pending>) => p.kind === "role"
      ? send("PATCH", `/api/clubs/${club.id}/members/${p.member.userId}`, { role: p.role }) : send("DELETE", `/api/clubs/${club.id}/members/${p.member.userId}`),
    onSuccess: async () => { setPending(null); await refreshClubs(client); } });
  const remove = useMutation({ mutationFn: () => send("DELETE", `/api/clubs/${club.id}`, { confirmName }), onSuccess: async () => { await refreshClubs(client); navigate("/clubs"); } });
  if (data.isLoading) return <Skeleton className="h-40" />;
  if (data.isError) return <p role="alert">Couldn't load members.</p>;
  const consequence = (p: NonNullable<Pending>) => p.kind === "remove"
    ? `Remove ${p.member.name}? Their assignments and comments stay in the club, hidden until they rejoin.`
    : p.role === "owner" ? `Make ${p.member.name} an owner? Owners can manage codes, roles and delete the club.`
    : p.role === "mentor" ? `Make ${p.member.name} a mentor? Mentors see every student's Codeforces data in this club.`
    : `Make ${p.member.name} a student? They stop seeing other students' data.`;
  return <div className="space-y-6">
    <ul className="divide-y-2 divide-foreground border-[3px] border-foreground bg-card shadow-hard">{data.data!.map(m => <li key={m.userId} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2">
      <div className="min-w-0"><p className="truncate font-medium">{m.name} {m.userId === user?.id && <span className="text-muted-foreground">(you)</span>}</p>
        <p className="text-sm text-muted-foreground">@{m.username} · {m.rating ?? "no rating"}</p></div>
      <div className="flex items-center gap-2"><Badge variant={m.role}>{roleLabel[m.role]}</Badge>
        {m.userId !== user?.id && <DropdownMenu><DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label={`Actions for ${m.name}`}><MoreHorizontal aria-hidden /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {(m.role === "student" ? [] : (["owner", "mentor"] as const).filter(r => r !== m.role)).map(role => <DropdownMenuItem key={role} onSelect={() => setPending({ kind: "role", member: m, role })}>Make {roleLabel[role].toLowerCase()}</DropdownMenuItem>)}
            <DropdownMenuItem className="text-destructive" onSelect={() => setPending({ kind: "remove", member: m })}>Remove from club</DropdownMenuItem>
          </DropdownMenuContent></DropdownMenu>}</div></li>)}</ul>
    <section aria-labelledby="danger-heading" className="space-y-2 border-[3px] border-destructive bg-card p-4">
      <h3 id="danger-heading" className="font-semibold">Delete club</h3>
      <p className="text-sm text-muted-foreground">Deletes every club assignment, comment and invite code. Members' own Codeforces and training data is not touched.</p>
      <Button variant="outline" className="border-destructive text-destructive" onClick={() => setDeleting(true)}>Delete club…</Button></section>
    <AlertDialog open={!!pending} onOpenChange={open => { if (!open) setPending(null); }}>
      <AlertDialogContent><AlertDialogTitle>{pending?.kind === "remove" ? "Remove member" : "Change role"}</AlertDialogTitle>
        <AlertDialogDescription>{pending && consequence(pending)}</AlertDialogDescription>
        {act.isError && <p role="alert" className="text-sm text-destructive">{err(act.error)}</p>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={e => { e.preventDefault(); if (pending) act.mutate(pending); }}>{pending?.kind === "remove" ? "Remove" : "Change role"}</AlertDialogAction></div>
      </AlertDialogContent></AlertDialog>
    <AlertDialog open={deleting} onOpenChange={open => { setDeleting(open); if (!open) setConfirmName(""); }}>
      <AlertDialogContent><AlertDialogTitle>Delete {club.name}?</AlertDialogTitle>
        <AlertDialogDescription>This deletes every club assignment, comment and invite code and can't be undone. Type the club's name to confirm.</AlertDialogDescription>
        <Label htmlFor="confirm-name" className="sr-only">Club name</Label><Input id="confirm-name" value={confirmName} onChange={e => setConfirmName(e.target.value)} autoComplete="off" />
        {remove.isError && <p role="alert" className="text-sm text-destructive">{err(remove.error)}</p>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={confirmName.trim() !== club.name || remove.isPending} onClick={e => { e.preventDefault(); remove.mutate(); }}>Delete club</AlertDialogAction></div>
      </AlertDialogContent></AlertDialog>
  </div>;
}

// ---- invite codes (D13, D28) -----------------------------------------------------------------
function InvitesTab({ clubId }: { clubId: number }) {
  const client = useQueryClient(); const url = `/api/clubs/${clubId}/invites`;
  const data = useClubQuery<{ invites: Invite[]; active: number; limit: number }>(url);
  const [expiry, setExpiry] = useState("never"); const [revealed, setRevealed] = useState<{ code: string; role: "student" | "mentor" } | null>(null); const [copied, setCopied] = useState("");
  const [kind, setKind] = useState<"student" | "mentor">("student");
  const create = useMutation({ mutationFn: () => send<{ code: string; role: "student" | "mentor" }>("POST", url, { role: kind, ...(expiry === "never" ? {} : { expiresInDays: Number(expiry) }) }),
    onSuccess: async made => { setRevealed(made); setCopied(""); await client.invalidateQueries({ queryKey: [url] }); } });
  const revoke = useMutation({ mutationFn: (id: number) => send("DELETE", `${url}/${id}`), onSuccess: () => client.invalidateQueries({ queryKey: [url] }) });
  const copy = async (text: string, what: string) => { try { await navigator.clipboard.writeText(text); setCopied(what); } catch { setCopied("failed"); } };
  const atLimit = (data.data?.active ?? 0) >= (data.data?.limit ?? 10);
  return <div className="space-y-4">
    <div className="flex flex-wrap items-end gap-3">
      <div className="space-y-1"><Label htmlFor="code-kind">Code for</Label>
        <Select value={kind} onValueChange={v => setKind(v as "student" | "mentor")}><SelectTrigger id="code-kind" className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="student">Students</SelectItem><SelectItem value="mentor">Mentors (faculty)</SelectItem></SelectContent></Select></div>
      <div className="space-y-1"><Label htmlFor="code-expiry">Code expires</Label>
        <Select value={expiry} onValueChange={setExpiry}><SelectTrigger id="code-expiry" className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="never">Never</SelectItem><SelectItem value="7">In 7 days</SelectItem><SelectItem value="30">In 30 days</SelectItem></SelectContent></Select></div>
      <Button onClick={() => create.mutate()} disabled={atLimit || create.isPending}>New code</Button>
      {data.data && <p className="text-sm text-muted-foreground">{data.data.active} of {data.data.limit} active{atLimit ? ". Revoke one first." : ""}</p>}
      {create.isError && <p role="alert" className="text-sm text-destructive">{err(create.error)}</p>}
    </div>
    {revealed && <section aria-label="New invite code" className="space-y-2 border-[3px] border-foreground bg-highlight shadow-hard p-4">
      <p className="font-mono text-2xl tracking-widest">{revealed.code}</p>
      <p className="text-sm">{revealed.role === "mentor" ? "Mentor code: only faculty accounts can use it, and they join as mentors who see every student's progress. Share it only with staff." : "Student code."} You won't see this code again. Copy it now.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void copy(revealed.code, "code")}>Copy code</Button>
        <Button variant="outline" onClick={() => void copy(revealed.role === "mentor"
          ? `Mentor our CP club: sign in on the Faculty page, open Manage clubs, choose "Join with a code" and enter ${revealed.code}`
          : `Join our CP club: sign in as a student, open Clubs, choose "Join with a code" and enter ${revealed.code}`, "message")}>Copy invite message</Button>
        <Button onClick={() => setRevealed(null)}>Done</Button></div>
      <p role="status" aria-live="polite" className="text-sm text-muted-foreground">{copied === "failed" ? "Couldn't copy. Select the code and copy it." : copied ? "Copied" : ""}</p>
    </section>}
    {data.isLoading ? <Skeleton className="h-24" /> : data.isError ? <p role="alert">Couldn't load codes.</p>
      : !data.data!.invites.length ? <p className="text-muted-foreground">No codes yet. Create one and share it with your students.</p>
      : <ul className="divide-y-2 divide-foreground border-[3px] border-foreground bg-card shadow-hard">{data.data!.invites.map(i => <li key={i.id} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2">
          <div><p className="text-sm"><span className="mr-1.5 border-2 border-foreground px-1 font-mono text-[10px] font-bold uppercase">{i.role === "mentor" ? "Mentor" : "Student"}</span>Created {shortDate(i.createdAt)}{i.createdByName ? ` by ${i.createdByName}` : ""}</p>
            <p className="text-sm text-muted-foreground">{i.revokedAt ? "Revoked" : !i.active ? "Expired" : i.expiresAt ? `Expires ${shortDate(i.expiresAt)}` : "Never expires"}</p></div>
          {i.active ? <Button variant="outline" size="sm" className="min-h-11" disabled={revoke.isPending} onClick={() => revoke.mutate(i.id)}>Revoke</Button>
            : <Badge>{i.revokedAt ? "Revoked" : "Expired"}</Badge>}</li>)}</ul>}
  </div>;
}

// Sheets shared with this club (C3 D39): everyone sees their own progress; staff can open each student's.
function SheetsTab({ clubId, staff }: { clubId: number; staff: boolean }) {
  const data = useQuery({ queryKey: [`/api/clubs/${clubId}/sheets`], queryFn: ({ signal }) => getJson<ClubSheet[]>(`/api/clubs/${clubId}/sheets`, signal) });
  const [open, setOpen] = useState<number | null>(null);
  const progress = useQuery({ queryKey: [`/api/clubs/${clubId}/sheets/${open}/progress`], enabled: staff && open !== null,
    queryFn: ({ signal }) => getJson<SheetProgress>(`/api/clubs/${clubId}/sheets/${open}/progress`, signal) });
  if (data.isLoading) return <Skeleton className="h-24" />;
  if (data.isError) return <p role="alert">Couldn't load club sheets.</p>;
  if (!data.data?.length) return <p className="border-2 border-dashed border-foreground bg-card p-6 text-muted-foreground">{staff
    ? <>No sheets shared yet. <Link href="/sheets" className="text-primary underline">Upload one</Link> and tag this club.</> : "Your mentors haven't shared a sheet yet."}</p>;
  return <div className="space-y-4">
    <ul className="divide-y-2 divide-foreground border-[3px] border-foreground bg-card shadow-hard">{data.data.map(s => <li key={s.id} className="grid gap-3 px-4 py-3 sm:grid-cols-[1fr_12rem_auto] sm:items-center">
      <span><Link href={`/sheets/${s.id}`} className="font-semibold text-primary">{s.title}</Link><span className="block text-xs text-muted-foreground">by {s.ownerName}</span></span>
      {staff ? <span className="font-mono text-xs text-muted-foreground">{s.total} problems</span> : <ProgressBar done={s.done} total={s.total} label={`${s.title}, your progress`} />}
      {staff && <Button variant="outline" size="sm" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>{open === s.id ? "Hide students" : "Students"}</Button>}
    </li>)}</ul>
    {staff && open !== null && <section aria-label="Student progress on this sheet" className="border-[3px] border-foreground bg-card p-4 shadow-hard">
      {progress.isLoading ? <Skeleton className="h-20" /> : progress.isError ? <p role="alert">Couldn't load student progress.</p>
        : !progress.data?.students.length ? <p className="text-muted-foreground">No students in this club yet.</p>
        : <Table><TableHeader><TableRow><TableHead>Student</TableHead><TableHead>Done</TableHead></TableRow></TableHeader>
          <TableBody>{progress.data.students.map(st => <TableRow key={st.userId}><TableCell><b>{st.name}</b><span className="block font-mono text-xs text-muted-foreground">@{st.username}</span></TableCell>
            <TableCell className="w-48"><ProgressBar done={st.done} total={st.total} label={st.name} /></TableCell></TableRow>)}</TableBody></Table>}
    </section>}
  </div>;
}

export default function ClubPage() {
  const params = useParams<{ id: string }>(); const clubId = Number(params.id);
  const client = useQueryClient(); const [, navigate] = useLocation();
  const club = useClubQuery<ClubDetail>(`/api/clubs/${clubId}`, Number.isInteger(clubId) && clubId > 0);
  const students = useClubQuery<StudentRow[]>(`/api/clubs/${clubId}/students`, !!club.data && club.data.role !== "student");
  const [leaving, setLeaving] = useState(false);
  const leave = useMutation({ mutationFn: () => send("POST", `/api/clubs/${clubId}/leave`), onSuccess: async () => { await refreshClubs(client); navigate("/clubs"); } });
  const [tab, setTab] = useState<string>("");
  useEffect(() => { if (club.data && !tab) setTab(new URLSearchParams(window.location.search).get("tab") === "library" ? "library" : "home"); }, [club.data, tab]);
  const { user } = useAuth(); const faculty = useIsFaculty();
  const notes = useCoachNotifications();
  if (club.isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-72" /><Skeleton className="h-64" /></div>;
  if (club.isError || !club.data) return <div className="space-y-3"><p role="alert">{err(club.error) ?? "Club not found"}</p><Link href="/clubs" className="text-primary underline-offset-4 hover:underline">Back to clubs</Link></div>;
  const c = club.data; const staff = c.role !== "student"; const lastOwner = c.role === "owner" && c.ownerCount <= 1;
  return <div className="space-y-6">
    {/* U5: the club is its own world, so it opens with its own banner rather than the app's page heading. */}
    <header className="hero-ink -mx-4 flex flex-col gap-4 border-y-[3px] border-foreground px-4 py-6 text-background sm:mx-0 sm:border-[3px] sm:px-6 sm:shadow-hard-lg md:flex-row md:items-end md:justify-between">
      <div className="min-w-0 space-y-2"><p className="text-sm"><Link href="/clubs" className="inline-flex min-h-11 items-center font-mono text-xs uppercase text-background/80 underline-offset-4 hover:underline"><ArrowLeft className="mr-1 h-3.5 w-3.5" aria-hidden="true" />All clubs</Link></p>
        <h1 className="page-title">{c.name}</h1>
        <p className="pt-2 font-mono text-sm text-background/80">// {c.memberCount} members · you are {c.role === "owner" ? "an owner" : `a ${c.role}`}</p></div>
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        {c.role === "student" && <Link href="/clubs/sharing" className="inline-flex min-h-11 items-center whitespace-nowrap text-sm text-background underline underline-offset-4">Who can see my data</Link>}
        <span title={lastOwner ? "Make another member owner first, or delete the club" : undefined}>
          <Button variant="outline" className="min-h-11 text-foreground" disabled={lastOwner} onClick={() => setLeaving(true)}>Leave club</Button></span>
      </div>
    </header>
    {lastOwner && <p className="text-sm text-muted-foreground">You're the only owner. Make another member owner before you can leave, or delete the club.</p>}
    <Tabs value={tab} onValueChange={setTab}>
      <div className="overflow-x-auto"><TabsList className="h-auto [&>button]:min-h-11">
        <TabsTrigger value="home">Club home</TabsTrigger>
        <TabsTrigger value="calendar">Calendar</TabsTrigger>
        {!faculty && <TabsTrigger value="blitz">Blitz</TabsTrigger>}
        <TabsTrigger value="contests">Contests</TabsTrigger>
        {!staff && <TabsTrigger value="mine">My assignments</TabsTrigger>}
        {staff && <TabsTrigger value="students">Students</TabsTrigger>}
        {staff && <TabsTrigger value="assignments">Assignments</TabsTrigger>}
        {staff ? <TabsTrigger value="requests">Requests{(notes.data?.coachDigest ?? 0) > 0 ? ` (${notes.data!.coachDigest})` : ""}</TabsTrigger> : <TabsTrigger value="ask">Ask coach</TabsTrigger>}
        <TabsTrigger value="sheets">Sheets</TabsTrigger>
        <TabsTrigger value="library">Library</TabsTrigger>
        {c.role === "owner" && <TabsTrigger value="members">Members</TabsTrigger>}
        {c.role === "owner" && <TabsTrigger value="invites">Invite codes</TabsTrigger>}
      </TabsList></div>
      {c.lead && tab !== "calendar" && tab !== "library" && <div className="pt-4"><ClubActivity club={c} /></div>}
      <TabsContent value="home" className="pt-4"><div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]"><ClubChat clubId={clubId} /><Leaderboard clubId={clubId} /></div></TabsContent>
      <TabsContent value="calendar" className="pt-4"><ClubCalendarTab clubId={clubId} openContests={() => setTab("contests")} /></TabsContent>
      {!faculty && <TabsContent value="blitz" className="pt-4"><BlitzTab clubId={clubId} userId={user!.id} /></TabsContent>}
      <TabsContent value="contests" className="pt-4"><ContestsTab clubId={clubId} /></TabsContent>
      <TabsContent value="requests" className="pt-4">{staff && <CoachInbox clubId={clubId} />}</TabsContent>
      <TabsContent value="ask" className="pt-4"><div className="max-w-2xl border-[3px] border-foreground bg-card p-4 shadow-hard"><AskCoach clubId={clubId} /></div></TabsContent>
      <TabsContent value="sheets" className="pt-4"><SheetsTab clubId={clubId} staff={staff} /></TabsContent>
      <TabsContent value="library" className="pt-4"><ClubLibraryTab clubId={clubId} /></TabsContent>
      {!staff && <TabsContent value="mine" className="pt-4"><AssignmentList clubId={clubId} role={c.role} /></TabsContent>}
      {staff && <TabsContent value="students" className="pt-4"><StudentsTab clubId={clubId} isOwner={c.role === "owner"} /></TabsContent>}
      {staff && <TabsContent value="assignments" className="space-y-4 pt-4"><AssignForm clubId={clubId} students={students.data ?? []} /><AssignmentList clubId={clubId} role={c.role} /></TabsContent>}
      {c.role === "owner" && <TabsContent value="members" className="pt-4"><MembersTab club={c} /></TabsContent>}
      {c.role === "owner" && <TabsContent value="invites" className="pt-4"><InvitesTab clubId={clubId} /></TabsContent>}
    </Tabs>
    <AlertDialog open={leaving} onOpenChange={setLeaving}>
      <AlertDialogContent><AlertDialogTitle>Leave {c.name}?</AlertDialogTitle>
        <AlertDialogDescription>{c.role === "student" ? "Its mentors stop seeing your Codeforces data. Your assignments and comments stay hidden in the club, and come back if you rejoin." : "You'll stop seeing this club's students and assignments."}</AlertDialogDescription>
        {leave.isError && <p role="alert" className="text-sm text-destructive">{err(leave.error)}</p>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={e => { e.preventDefault(); leave.mutate(); }}>Leave club</AlertDialogAction></div>
      </AlertDialogContent></AlertDialog>
  </div>;
}

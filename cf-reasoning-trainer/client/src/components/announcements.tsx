// C13 club announcements: the block at the top of a club's home, and the notices for new ones on the Home page.
import { useEffect, useId, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Megaphone, Pencil, Plus, Trash2 } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { getJson, send, shortDate } from "@/lib/clubs";
import { clubPath } from "@/lib/navigation";
import { ANNOUNCEMENT_LIMITS, linkParts, splitAnnouncements, type Announcement, type ClubAnnouncements, type UnreadAnnouncement } from "@shared/announcements";

const UNREAD = "/api/clubs/announcements/unread";
export const useUnreadAnnouncements = (enabled = true) => useQuery({ queryKey: [UNREAD], enabled, refetchInterval: 5 * 60_000,
  queryFn: ({ signal }) => getJson<UnreadAnnouncement[]>(UNREAD, signal) });

const NOTICES = 3;
/** New announcements, on the student and faculty Home pages. Opening the club marks them as read. */
export function AnnouncementNotices() {
  const unread = useUnreadAnnouncements().data ?? [];
  if (!unread.length) return null;
  return <section aria-label="New announcements" className="border-[3px] border-foreground bg-highlight shadow-hard"><ul className="divide-y-2 divide-foreground">
    {unread.slice(0, NOTICES).map(a => <li key={a.id}><Link href={clubPath(a.clubId)} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:underline">
      <Megaphone className="h-5 w-5 shrink-0" aria-hidden="true" /><span className="min-w-0"><span className="block break-words font-semibold">{a.title}</span>
        <span className="block break-words font-mono text-xs">New announcement · {a.clubName}</span></span></Link></li>)}
    {unread.length > NOTICES && <li><Link href="/clubs" className="flex min-h-11 items-center px-4 text-sm font-semibold underline underline-offset-4">{unread.length - NOTICES} more in your clubs</Link></li>}
  </ul></section>;
}

type Draft = { id: number | null; title: string; body: string; day: string };
const EMPTY: Draft = { id: null, title: "", body: "", day: "" };
/** The local calendar day of a moment, as a date field wants it. */
const localDay = (at: Date) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
const endOfDay = (day: string) => day ? new Date(`${day}T23:59:59`).toISOString() : null;
const actionClass = "inline-flex min-h-11 items-center gap-1.5 border-2 border-foreground bg-background px-3 text-xs font-bold uppercase hover:bg-muted";

function AnnouncementForm({ api, initial, onDone }: { api: string; initial: Draft; onDone: () => void }) {
  const uid = useId(), client = useQueryClient(), [d, setD] = useState(initial);
  const set = (patch: Partial<Draft>) => setD({ ...d, ...patch });
  const save = useMutation({ mutationFn: () => send(d.id ? "PUT" : "POST", d.id ? `${api}/${d.id}` : api, { title: d.title, body: d.body, topUntil: endOfDay(d.day) }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: [api] }); onDone(); } });
  return <form aria-label={d.id ? "Edit announcement" : "New announcement"} className="max-w-2xl space-y-3.5" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
    <div className="space-y-1"><Label htmlFor={`${uid}-title`}>Title</Label><Input id={`${uid}-title`} autoFocus required maxLength={ANNOUNCEMENT_LIMITS.title} value={d.title} onChange={e => set({ title: e.target.value })} placeholder="Contest Saturday, 6 pm" /></div>
    <div className="space-y-1"><Label htmlFor={`${uid}-body`}>Details (optional)</Label><Textarea id={`${uid}-body`} rows={4} maxLength={ANNOUNCEMENT_LIMITS.body} value={d.body} onChange={e => set({ body: e.target.value })} placeholder="Lab 3. Bring your laptop." /></div>
    <div className="space-y-1"><Label htmlFor={`${uid}-day`}>Keep at the top until (optional)</Label><Input id={`${uid}-day`} type="date" className="max-w-52" min={d.id ? undefined : localDay(new Date())} value={d.day} onChange={e => set({ day: e.target.value })} aria-describedby={`${uid}-help`} />
      <p id={`${uid}-help`} className="text-sm text-muted-foreground">After this day it moves to earlier announcements. {d.id ? "Members aren't notified again about an edit." : "Everyone in the club is notified in the app when you post."}</p></div>
    {save.isError && <p role="alert" className="text-sm text-destructive">{(save.error as Error).message}</p>}
    <div className="flex flex-wrap gap-2"><Button type="submit" className="min-h-11" disabled={save.isPending || !d.title.trim()}>{save.isPending ? "Saving…" : d.id ? "Save changes" : "Post announcement"}</Button>
      <Button type="button" variant="outline" className="min-h-11" onClick={onDone}>Cancel</Button></div>
  </form>;
}

export function Announcements({ clubId }: { clubId: number }) {
  const api = `/api/clubs/${clubId}/announcements`, client = useQueryClient();
  const data = useQuery({ queryKey: [api], refetchInterval: 5 * 60_000, queryFn: ({ signal }) => getJson<ClubAnnouncements>(api, signal) });
  const [draft, setDraft] = useState<Draft | null>(null), [deleting, setDeleting] = useState<Announcement | null>(null);
  const remove = useMutation({ mutationFn: (id: number) => send("DELETE", `${api}/${id}`), onSuccess: async () => { setDeleting(null); await client.invalidateQueries({ queryKey: [api] }); } });
  // Shown means read. The list itself is left alone, so the "New" labels stay for this visit.
  const seen = useMutation({ mutationFn: (id: number) => send("POST", `${api}/seen`, { id }), onSuccess: () => client.invalidateQueries({ queryKey: [UNREAD] }) });
  const newest = data.data?.items.find(a => a.isNew)?.id ?? 0;
  useEffect(() => { if (newest) seen.mutate(newest); }, [newest]); // eslint-disable-line react-hooks/exhaustive-deps
  if (data.isLoading) return <Skeleton className="h-24" />;
  if (!data.data) return <p role="alert">Couldn't load announcements. <button type="button" className="min-h-11 text-primary underline" onClick={() => void data.refetch()}>Try again</button></p>;
  const { canEdit, items } = data.data, { top, earlier } = splitAnnouncements(items, Date.now());
  if (!canEdit && !items.length) return null;
  const row = (a: Announcement) => <li key={a.id} className="space-y-2 py-3.5">
    {draft?.id === a.id ? <AnnouncementForm api={api} initial={draft} onDone={() => setDraft(null)} /> : <>
      <h3 className="break-words text-lg font-bold leading-snug">{a.isNew && <span className="mr-2 inline-block border-2 border-foreground bg-primary px-1.5 align-middle font-mono text-[11px] font-bold uppercase">New</span>}{a.title}</h3>
      {a.body && <p className="max-w-prose whitespace-pre-wrap break-words text-sm">{linkParts(a.body).map((p, i) => p.url ? <a key={i} href={p.url} target="_blank" rel="noopener noreferrer" className="break-all text-primary underline underline-offset-4">{p.text}</a> : p.text)}</p>}
      <p className="break-words font-mono text-xs text-muted-foreground">{shortDate(a.createdAt)}{a.postedBy ? ` · ${a.postedBy}` : ""}{a.edited ? " · edited" : ""}{canEdit && a.topUntil && top.includes(a) ? ` · on top until ${shortDate(a.topUntil)}` : ""}</p>
      {canEdit && <div className="flex flex-wrap gap-2">
        <button type="button" className={actionClass} aria-label={`Edit ${a.title}`} onClick={() => setDraft({ id: a.id, title: a.title, body: a.body ?? "", day: a.topUntil ? localDay(new Date(a.topUntil)) : "" })}><Pencil className="h-4 w-4" aria-hidden="true" />Edit</button>
        <button type="button" className={actionClass} aria-label={`Delete ${a.title}`} onClick={() => { remove.reset(); setDeleting(a); }}><Trash2 className="h-4 w-4" aria-hidden="true" />Delete</button></div>}</>}
  </li>;
  return <section aria-labelledby="announcements" className="border-[3px] border-foreground bg-card p-4 shadow-hard sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="announcements" className="flex items-center gap-2 text-2xl"><Megaphone className="h-5 w-5" aria-hidden="true" />Announcements</h2>
      {canEdit && !draft && <Button className="min-h-11" onClick={() => setDraft(EMPTY)}><Plus className="mr-1 h-4 w-4" aria-hidden="true" />New announcement</Button>}</div>
    {draft && draft.id === null && <div className="mt-3 border-t-2 border-foreground pt-4"><AnnouncementForm api={api} initial={draft} onDone={() => setDraft(null)} /></div>}
    {top.length > 0 ? <ul className="mt-3 divide-y-2 divide-foreground border-t-2 border-foreground">{top.map(row)}</ul>
      : !draft && <p className="mt-2 text-sm text-muted-foreground">{canEdit ? "Nothing at the top right now. Post one, such as a contest time or a room change, and everyone in the club is notified." : "Nothing new right now."}</p>}
    {earlier.length > 0 && <details className="border-t-2 border-foreground"><summary className="min-h-11 cursor-pointer py-2.5 text-sm font-semibold">Earlier announcements ({earlier.length})</summary>
      <ul className="divide-y-2 divide-foreground border-t-2 border-foreground">{earlier.map(row)}</ul></details>}
    <AlertDialog open={!!deleting} onOpenChange={open => { if (!open) setDeleting(null); }}><AlertDialogContent>
      <AlertDialogTitle>Delete this announcement?</AlertDialogTitle>
      <AlertDialogDescription>"{deleting?.title}" is removed for everyone in the club. This can't be undone.</AlertDialogDescription>
      {remove.isError && <p role="alert" className="text-sm text-destructive">{(remove.error as Error).message}</p>}
      <div className="flex flex-wrap justify-end gap-2"><AlertDialogCancel>Keep it</AlertDialogCancel>
        <AlertDialogAction disabled={remove.isPending} onClick={e => { e.preventDefault(); if (deleting) remove.mutate(deleting.id); }}>{remove.isPending ? "Deleting…" : "Delete announcement"}</AlertDialogAction></div>
    </AlertDialogContent></AlertDialog>
  </section>;
}

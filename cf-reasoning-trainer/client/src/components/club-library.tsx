// C10 club library: links the club's staff and leads share. Everyone in the club can open them.
import { useId, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { getJson, send, shortDate } from "@/lib/clubs";
import { clubPath } from "@/lib/navigation";
import { RESOURCES, type Resource } from "@shared/resources";
import { LIBRARY_LIMITS, filterLinks, focusFirst, libraryTopics, linkSite, suggestionLink, type ClubLibrary, type ClubLink } from "@shared/library";

type Draft = { id: number | null; title: string; url: string; topic: string; note: string };
const EMPTY: Draft = { id: null, title: "", url: "", topic: "", note: "" };
const actionClass = "inline-flex min-h-11 items-center gap-1.5 border-2 border-foreground bg-background px-3 text-xs font-bold uppercase hover:bg-muted";

function LinkForm({ api, initial, topics, onDone }: { api: string; initial: Draft; topics: string[]; onDone: () => void }) {
  const uid = useId(); // several clubs can each have a form open on the mentor home
  const [d, setD] = useState(initial), client = useQueryClient();
  const set = (patch: Partial<Draft>) => setD({ ...d, ...patch });
  const save = useMutation({ mutationFn: () => send(d.id ? "PUT" : "POST", d.id ? `${api}/${d.id}` : api, { title: d.title, url: d.url, topic: d.topic, note: d.note }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: [api] }); onDone(); } });
  return <form aria-label={d.id ? "Edit link" : "New link"} className="max-w-2xl space-y-3.5 border-[3px] border-foreground bg-card p-4 shadow-hard" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
    <h3 className="font-display text-xl font-extrabold uppercase">{d.id ? "Edit link" : "New link"}</h3>
    <div className="space-y-1"><Label htmlFor={`${uid}-url`}>Link</Label><Input id={`${uid}-url`} type="url" autoFocus required maxLength={2000} value={d.url} onChange={e => set({ url: e.target.value })} placeholder="https://drive.google.com/…" aria-describedby={`${uid}-url-help`} />
      <p id={`${uid}-url-help`} className="text-sm text-muted-foreground">For a PDF or slides, paste a Google Drive link. In Drive, make sure your students are allowed to open it.</p></div>
    <div className="space-y-1"><Label htmlFor={`${uid}-title`}>Title</Label><Input id={`${uid}-title`} required maxLength={LIBRARY_LIMITS.title} value={d.title} onChange={e => set({ title: e.target.value })} placeholder="Segment tree notes" /></div>
    <div className="space-y-1"><Label htmlFor={`${uid}-topic`}>Topic (optional)</Label><Input id={`${uid}-topic`} list={`${uid}-topics`} maxLength={LIBRARY_LIMITS.topic} value={d.topic} onChange={e => set({ topic: e.target.value })} placeholder="Data structures" />
      <datalist id={`${uid}-topics`}>{topics.map(t => <option key={t} value={t} />)}</datalist></div>
    <div className="space-y-1"><Label htmlFor={`${uid}-note`}>Note (optional)</Label><Textarea id={`${uid}-note`} rows={2} maxLength={LIBRARY_LIMITS.note} value={d.note} onChange={e => set({ note: e.target.value })} placeholder="Read this before Friday's session" /></div>
    {save.isError && <p role="alert" className="text-sm text-destructive">{(save.error as Error).message}</p>}
    <div className="flex flex-wrap gap-2"><Button type="submit" className="min-h-11" disabled={save.isPending || !d.title.trim() || !d.url.trim()}>{save.isPending ? "Saving…" : d.id ? "Save changes" : "Add to library"}</Button>
      <Button type="button" variant="outline" className="min-h-11" onClick={onDone}>Cancel</Button></div>
  </form>;
}

const libraryApi = (clubId: number) => `/api/clubs/${clubId}/library`;
function useLibrary(clubId: number) {
  const api = libraryApi(clubId);
  return useQuery({ queryKey: [api], queryFn: ({ signal }) => getJson<ClubLibrary>(api, signal) });
}

const KIND: Record<Resource["kind"], string> = { book: "Book", guide: "Guide", course: "Course", practice: "Practice set", video: "Videos", visualizer: "Visualiser" };
/** A built-in resource that an editor can put in the library with one click. */
export function SuggestionCard({ clubId, r, reason, focus }: { clubId: number; r: Resource; reason: string; focus?: string[] }) {
  const api = libraryApi(clubId), client = useQueryClient(), library = useLibrary(clubId), link = suggestionLink(r, focus);
  const add = useMutation({ mutationFn: () => send("POST", api, link), onSettled: () => client.invalidateQueries({ queryKey: [api] }) });
  const saved = library.data?.links.some(l => l.url === link.url);
  return <li className="flex min-w-0 flex-col gap-1.5 border-[3px] border-foreground bg-card p-3 shadow-hard">
    <a href={r.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-primary underline-offset-4 hover:underline"><span className="min-w-0 break-words">{r.title}<ExternalLink className="ml-1 inline h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></span></a>
    <p className="flex flex-wrap items-center gap-2 font-mono text-[11px]"><span className="border-2 border-foreground bg-background px-1.5 font-bold uppercase">{KIND[r.kind]}{r.free ? " · free" : ""}</span><span className="text-muted-foreground">{r.by}</span></p>
    <p className="text-sm">{reason}</p>
    {library.data?.canEdit && <div className="mt-auto pt-1">{saved ? <p role="status" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold"><Check className="h-4 w-4" aria-hidden="true" />In your library</p>
      : <button type="button" className={actionClass} aria-label={`Add ${r.title} to the library`} disabled={add.isPending} onClick={() => add.mutate()}><Plus className="h-4 w-4" aria-hidden="true" />{add.isPending ? "Adding…" : "Add to library"}</button>}</div>}
    {add.isError && !saved && <p role="alert" className="text-sm text-destructive">{(add.error as Error).message}</p>}
  </li>;
}

const PREVIEW = 4;
/** The whole library, or with `focus` a short editable list of the club's links, those about the focus topics first. */
export function ClubLibraryTab({ clubId, focus }: { clubId: number; focus?: string[] }) {
  const api = libraryApi(clubId), client = useQueryClient(), data = useLibrary(clubId);
  const [draft, setDraft] = useState<Draft | null>(null), [deleting, setDeleting] = useState<ClubLink | null>(null);
  const [picked, setPicked] = useState<string | null>(null), [search, setSearch] = useState("");
  const remove = useMutation({ mutationFn: (id: number) => send("DELETE", `${api}/${id}`), onSuccess: async () => { setDeleting(null); await client.invalidateQueries({ queryKey: [api] }); } });
  if (data.isLoading) return <Skeleton className="h-64" />;
  if (!data.data) return <p role="alert">Couldn't load the library. <button type="button" className="min-h-11 text-primary underline" onClick={() => void data.refetch()}>Try again</button></p>;
  const { canEdit, links } = data.data, topics = libraryTopics(links), searchable = !focus && links.length > 5;
  // The last link of the chosen topic may have just been deleted or moved.
  const topic = topics.find(t => t.toLowerCase() === picked?.toLowerCase()) ?? null, shown = focus ? focusFirst(links, focus).slice(0, PREVIEW) : filterLinks(links, topic, searchable ? search : "");
  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="text-sm text-muted-foreground">{canEdit ? "Notes, slides and videos you share with the club" : "Notes, slides and videos from your mentors and club leads"}</p></div>
      {canEdit && !draft && <Button className="min-h-11" onClick={() => setDraft(EMPTY)}><Plus className="mr-1 h-4 w-4" aria-hidden="true" />Add link</Button>}
    </div>
    {draft && <LinkForm key={draft.id ?? "new"} api={api} initial={draft} topics={topics} onDone={() => setDraft(null)} />}
    {links.length === 0 ? !draft && <p className="border-2 border-dashed border-foreground bg-card p-6 text-muted-foreground">{canEdit ? "No links yet. Add the first one, such as a video, an article or notes on Google Drive." : "Your mentors haven't added any links yet."}</p> : <>
      {searchable && <div className="max-w-md space-y-1"><Label htmlFor="lib-search">Search the library</Label><Input id="lib-search" type="search" value={search} onChange={e => setSearch(e.target.value)} /></div>}
      {!focus && topics.length > 0 && <div role="group" aria-label="Topic" className="flex flex-wrap gap-2">{[null, ...topics].map(t =>
        <button key={t ?? ""} type="button" aria-pressed={topic === t} onClick={() => setPicked(t)} className={`min-h-11 max-w-full break-words border-2 border-foreground px-3 text-xs font-bold uppercase ${topic === t ? "bg-foreground text-background" : "bg-background"}`}>{t ?? "All"}</button>)}</div>}
      {shown.length === 0 ? <p role="status" className="text-muted-foreground">No links match your search.</p>
        : <ul className="grid gap-4 md:grid-cols-2">{shown.map(l => <li key={l.id} className="flex min-w-0 flex-col gap-2 border-[3px] border-foreground bg-card p-4 shadow-hard">
          <a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center break-words font-semibold text-primary underline-offset-4 hover:underline"><span className="min-w-0 break-words">{l.title}<ExternalLink className="ml-1 inline h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></span></a>
          <p className="flex flex-wrap items-center gap-2 font-mono text-xs"><span className="min-w-0 break-all">{linkSite(l.url)}</span>{l.topic && <span className="min-w-0 break-words border-2 border-foreground bg-background px-1.5 text-[11px] font-bold uppercase">{l.topic}</span>}</p>
          {l.note && <p className="whitespace-pre-wrap break-words text-sm">{l.note}</p>}
          <p className="text-xs text-muted-foreground">Added {shortDate(l.createdAt)}{l.addedBy ? ` by ${l.addedBy}` : ""}</p>
          {canEdit && <div className="mt-auto flex flex-wrap gap-2 pt-1">
            <button type="button" className={actionClass} aria-label={`Edit ${l.title}`} onClick={() => setDraft({ id: l.id, title: l.title, url: l.url, topic: l.topic ?? "", note: l.note ?? "" })}><Pencil className="h-4 w-4" aria-hidden="true" />Edit</button>
            <button type="button" className={actionClass} aria-label={`Delete ${l.title}`} onClick={() => { remove.reset(); setDeleting(l); }}><Trash2 className="h-4 w-4" aria-hidden="true" />Delete</button></div>}
        </li>)}</ul>}
      {focus && links.length > shown.length && <Link href={clubPath(clubId, "library")} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline underline-offset-4">See all {links.length} links</Link>}
    </>}
    {!focus && canEdit && <details className="border-t-[3px] border-foreground pt-2">
      <summary className="min-h-11 cursor-pointer py-2.5 font-semibold">Suggestions to add ({RESOURCES.length})</summary>
      <p className="pb-4 text-sm text-muted-foreground">Well-known books, courses and guides. Students see one here only after you add it.</p>
      <ul className="grid gap-4 md:grid-cols-2">{RESOURCES.map(r => <SuggestionCard key={r.id} clubId={clubId} r={r} reason={r.note} />)}</ul>
    </details>}
    <AlertDialog open={!!deleting} onOpenChange={open => { if (!open) setDeleting(null); }}><AlertDialogContent>
      <AlertDialogTitle>Delete this link?</AlertDialogTitle>
      <AlertDialogDescription>"{deleting?.title}" is removed for everyone in the club. The page or file it points to isn't touched.</AlertDialogDescription>
      {remove.isError && <p role="alert" className="text-sm text-destructive">{(remove.error as Error).message}</p>}
      <div className="flex flex-wrap justify-end gap-2"><AlertDialogCancel>Keep it</AlertDialogCancel>
        <AlertDialogAction disabled={remove.isPending} onClick={e => { e.preventDefault(); if (deleting) remove.mutate(deleting.id); }}>{remove.isPending ? "Deleting…" : "Delete link"}</AlertDialogAction></div>
    </AlertDialogContent></AlertDialog>
  </div>;
}
